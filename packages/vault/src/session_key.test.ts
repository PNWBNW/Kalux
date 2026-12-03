// The key an open account holds: on every way in, one that cannot be read out of the browser.
import { describe, expect, it } from "vitest";
import { exportAccount, importAccount } from "./account_file";
import { unlockAccount, unlockAll } from "./accounts";
import { vaultContext } from "./context";
import { nonceOf } from "./head";
import { startSession, storedHead } from "./open";
import { rememberSession, resumeSession } from "./remember";
import { isSessionKey, newDataKey } from "./sealed";
import { VaultSession, sessionKey } from "./session";
import { addKeySlot, addRecoveryKey, resetWithRecoveryKey, unlockWithKeySlot } from "./slots";
import { ALICE, makeDevice, mustCreate } from "./test_support";

const NEXT = "velvet anchor museum thirty";

function expectSessionKey(session: VaultSession, how: string): void {
  const key = sessionKey(session);
  expect(key.extractable, how).toBe(false);
  expect(key.type, how).toBe("secret");
  expect(key.algorithm, how).toMatchObject({ name: "AES-GCM", length: 256 });
  expect([...key.usages].sort(), how).toEqual(["decrypt", "encrypt"]);
  expect(isSessionKey(key), how).toBe(true);
}

describe("the key of an open account", () => {
  it("cannot be read out, whichever way the account was opened", async () => {
    const { ctx } = makeDevice();
    const created = await mustCreate(ctx);
    expectSessionKey(created, "create");
    await created.write("profile", { name: "Alice" });
    const material = crypto.getRandomValues(new Uint8Array(32));
    expect(await addKeySlot(ctx, ALICE, "wallet", material)).toEqual({ ok: true });
    const added = await addRecoveryKey(ctx, ALICE);
    if (!added.ok) throw new Error("no recovery key");
    const file = await exportAccount(ctx, created);

    const unlocked = await unlockAccount(ctx, ALICE);
    if (!unlocked.ok) throw new Error("unlock failed");
    expectSessionKey(unlocked.session, "unlock");

    const all = await unlockAll(ctx, ALICE);
    if (!all.ok) throw new Error("unlockAll failed");
    expect(all.sessions).toHaveLength(1);
    expectSessionKey(all.sessions[0]!, "unlockAll");

    const bySlot = await unlockWithKeySlot(ctx, { username: "alice", role: "worker", label: "wallet", material });
    if (!bySlot.ok) throw new Error("key slot failed");
    expectSessionKey(bySlot.session, "an added slot");

    expect((await rememberSession(ctx, unlocked.session)).ok).toBe(true);
    const resumed = await resumeSession(ctx);
    if (!resumed) throw new Error("resume failed");
    expectSessionKey(resumed.session, "stay logged in");

    const byPassphrase = await importAccount(makeDevice().ctx, { file, ...ALICE });
    if (!byPassphrase.ok) throw new Error("import failed");
    expectSessionKey(byPassphrase.session, "a saved account opened with the passphrase");

    const byCode = await importAccount(makeDevice().ctx, { file, username: "alice", role: "worker", recoveryCode: added.code });
    if (!byCode.ok) throw new Error("import by recovery key failed");
    expectSessionKey(byCode.session, "a saved account opened with the recovery key");

    // A saved account whose slot is made again at more rounds on the way in.
    const { store } = makeDevice();
    const raised = await importAccount(vaultContext({ store }), { file, ...ALICE });
    if (!raised.ok) throw new Error("import with more rounds failed");
    expectSessionKey(raised.session, "a saved account whose slot was made again");

    const reset = await resetWithRecoveryKey(ctx, { username: "alice", role: "worker", code: added.code, newPassphrase: NEXT });
    if (!reset.ok) throw new Error("reset failed");
    expectSessionKey(reset.session, "a reset with the recovery key");

    for (const session of [created, unlocked.session, bySlot.session, resumed.session, reset.session]) {
      await expect(crypto.subtle.exportKey("raw", sessionKey(session))).rejects.toBeDefined();
      expect(await session.read("profile")).toEqual({ name: "Alice" });
    }
  }, 60_000);

  it("is refused when it could be read out: no session can be made on such a key", async () => {
    const { ctx } = makeDevice();
    const session = await mustCreate(ctx);
    const good = sessionKey(session);
    const found = await storedHead(ctx, session.id, good);
    if (!found) throw new Error("no head");
    const start = { ctx, id: session.id, head: found.head, headNonce: nonceOf(found.row), loginAt: ctx.now() };
    expect(new VaultSession({ ...start, key: good }).locked).toBe(false);

    const extractable = await newDataKey();
    const wrapOnly = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
    const short = await crypto.subtle.generateKey({ name: "AES-GCM", length: 128 }, false, ["encrypt", "decrypt"]);
    const other = await crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    for (const key of [extractable, wrapOnly, short, other, null, {}, "key"] as CryptoKey[]) {
      expect(isSessionKey(key)).toBe(false);
      expect(() => new VaultSession({ ...start, key })).toThrowError(expect.objectContaining({ name: "VaultError", code: "BAD_VALUE" }));
      await expect(startSession(ctx, session.id, key, ctx.now())).rejects.toMatchObject({ code: "BAD_VALUE" });
    }
    // Refused for the key alone, before the account is looked at: also where there is no account.
    await expect(startSession(ctx, `kalux:acct:v1:${"0".repeat(32)}`, extractable, ctx.now())).rejects.toMatchObject({ code: "BAD_VALUE" });
    // The message says nothing of the key.
    const error = await startSession(ctx, session.id, extractable, ctx.now()).catch((e: unknown) => e as Error);
    expect((error as Error).message).toBe("An open account's key must be one that cannot be read out");
  });
});
