// Create, unlock, lock, change the passphrase, delete.
import { afterEach, describe, expect, it, vi } from "vitest";
import { vaultIdFor } from "./account_id";
import { changePassphrase, createAccount, deleteAccount, unlockAccount, unlockAll } from "./accounts";
import { vaultContext } from "./context";
import { VaultError } from "./errors";
import { rememberSession, resumeSession } from "./remember";
import { IndexedDbStore } from "./store_indexeddb";
import { ALICE, BOB, anotherTab, contextOn, flipBase64, flipBit, makeDevice, mustCreate, rawPut, rawRows, rawStore } from "./test_support";

afterEach(() => vi.restoreAllMocks());

const NO_MATCH = { ok: false, reason: "NO_MATCH" };

describe("creating an account", () => {
  it("makes an empty account, opens it, and stores one record and one head", async () => {
    const { ctx, factory, clock } = makeDevice();
    const session = await mustCreate(ctx, { ...ALICE, username: "  Alice " });
    expect(session.username).toBe("alice");
    expect(session.role).toBe("worker");
    expect(session.id).toBe(await vaultIdFor("worker", "alice"));
    expect(session.loginAt).toBe(clock.now());
    expect(session.locked).toBe(false);
    expect(await session.list()).toEqual([]);

    const rows = await rawRows(factory);
    expect(rows.map((r) => r.store).sort()).toEqual(["accounts", "blobs"]);
    const record = rows.find((r) => r.store === "accounts")!.value;
    expect(record).toMatchObject({ format: "kalux-vault", version: 1, id: session.id, rev: 0 });
    expect(Object.keys(record.slots as object)).toEqual(["passphrase"]);
  });

  it("derives the passphrase's key with 600,000 rounds unless told otherwise", async () => {
    const { store, factory } = makeDevice();
    const made = await createAccount(vaultContext({ store }), ALICE);
    expect(made.ok).toBe(true);
    const record = (await rawStore(factory, "accounts"))[0]!.value as { slots: { passphrase: { kdf: unknown } } };
    expect(record.slots.passphrase.kdf).toMatchObject({ name: "PBKDF2-SHA256", iterations: 600_000 });
    expect((await unlockAccount(vaultContext({ store }), ALICE)).ok).toBe(true);
  });

  it("refuses a username that is not one", async () => {
    const { ctx, factory } = makeDevice();
    expect(await createAccount(ctx, { ...ALICE, username: "a b" })).toEqual({ ok: false, reason: "BAD_USERNAME" });
    expect(await rawStore(factory, "accounts")).toEqual([]);
  });

  it("refuses a weak passphrase and says what is wrong with it", async () => {
    const { ctx, factory } = makeDevice();
    for (const passphrase of ["short", "Password123!", "alice alice alice!", "aaaaaaaaaaaaaa"]) {
      const made = await createAccount(ctx, { ...ALICE, passphrase });
      expect(made, passphrase).toMatchObject({ ok: false, reason: "WEAK_PASSPHRASE" });
      if (!made.ok && made.reason === "WEAK_PASSPHRASE") expect(made.problems.length).toBeGreaterThan(0);
    }
    expect(await rawStore(factory, "accounts")).toEqual([]);
  });

  it("refuses a second account of the same role under the same username, and leaves the first alone", async () => {
    const { ctx } = makeDevice();
    const first = await mustCreate(ctx, ALICE);
    await first.write("profile", { name: "the first" });
    expect(await createAccount(ctx, { ...ALICE, passphrase: "window marble copper eleven" })).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "EXISTS" });
    expect(await first.read("profile")).toEqual({ name: "the first" });
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
  });

  it("gives every account its own data key and salt", async () => {
    const { ctx, factory } = makeDevice();
    await mustCreate(ctx, ALICE);
    await mustCreate(ctx, { ...ALICE, role: "customer" });
    const slots = (await rawStore(factory, "accounts")).map((r) => (r.value as { slots: { passphrase: { kdf: { salt: string }; wrapped: { data: string } } } }).slots.passphrase);
    expect(slots).toHaveLength(2);
    expect(slots[0]!.kdf.salt).not.toBe(slots[1]!.kdf.salt);
    expect(slots[0]!.wrapped.data).not.toBe(slots[1]!.wrapped.data);
  });
});

describe("lock and reopen", () => {
  it("a locked session reads and writes nothing", async () => {
    const { ctx } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    session.lock();
    expect(session.locked).toBe(true);
    await expect(session.read("profile")).rejects.toMatchObject({ name: "VaultError", code: "LOCKED" });
    await expect(session.write("profile", { name: "x" })).rejects.toMatchObject({ code: "LOCKED" });
    await expect(session.list()).rejects.toMatchObject({ code: "LOCKED" });
    await expect(session.transaction((tx) => tx.list())).rejects.toMatchObject({ code: "LOCKED" });
  });

  it("the account opens again with the same username, role and passphrase, after the app is closed", async () => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx);
    await session.write("profile", { name: "Alice", skills: ["joinery", "tiling"] });
    await session.writeBytes("avatar", new Uint8Array([1, 2, 3, 250]));
    session.lock();

    // The app opened again: a new connection to the same database, nothing kept in memory.
    const reopened = await unlockAccount(contextOn(new IndexedDbStore(device.factory), device.clock), { ...ALICE, username: "ALICE " });
    expect(reopened.ok).toBe(true);
    if (!reopened.ok) return;
    expect(await reopened.session.read("profile")).toEqual({ name: "Alice", skills: ["joinery", "tiling"] });
    expect(await reopened.session.readBytes("avatar")).toEqual(new Uint8Array([1, 2, 3, 250]));
    expect(await reopened.session.list()).toEqual(["avatar", "profile"]);
  });

  it("treats passphrases that look the same as the same", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx, { ...ALICE, passphrase: "café lantern river ninth" });
    expect((await unlockAccount(ctx, { ...ALICE, passphrase: "café lantern river ninth" })).ok).toBe(true);
  });
});

describe("a failed unlock", () => {
  it("says the same for a wrong passphrase, a wrong username, a wrong role and no account at all", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx);
    const answers = [
      await unlockAccount(ctx, { ...ALICE, passphrase: "copper lantern river tenth" }),
      await unlockAccount(ctx, { ...ALICE, passphrase: "Copper lantern river ninth" }),
      await unlockAccount(ctx, { ...ALICE, passphrase: `${ALICE.passphrase} ` }),
      await unlockAccount(ctx, { ...ALICE, passphrase: "" }),
      await unlockAccount(ctx, { ...ALICE, username: "alice2" }),
      await unlockAccount(ctx, { ...ALICE, username: "bob" }),
      await unlockAccount(ctx, { ...ALICE, role: "customer" }),
      await unlockAccount(ctx, { ...ALICE, role: "business" }),
      await unlockAccount(ctx, { ...ALICE, username: "not a username" }),
      await unlockAccount(makeDevice().ctx, ALICE),
    ];
    for (const answer of answers) expect(answer).toEqual(NO_MATCH);
    // The typed result carries nothing else: no message, no hint of which part was wrong.
    for (const answer of answers) expect(Object.keys(answer).sort()).toEqual(["ok", "reason"]);
  });

  it("a username and passphrase that open one account do not open another's", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx, ALICE);
    await mustCreate(ctx, BOB);
    expect(await unlockAccount(ctx, { ...ALICE, passphrase: BOB.passphrase })).toEqual(NO_MATCH);
    expect(await unlockAccount(ctx, { ...BOB, passphrase: ALICE.passphrase })).toEqual(NO_MATCH);
  });

  it("costs a key derivation even when there is no such account", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx);
    const derive = vi.spyOn(crypto.subtle, "deriveBits");
    expect(await unlockAccount(ctx, { ...ALICE, username: "nobody-here" })).toEqual(NO_MATCH);
    expect(derive).toHaveBeenCalledTimes(1);
    expect(derive.mock.calls[0]![0]).toMatchObject({ name: "PBKDF2", iterations: ctx.iterations });
    expect(await unlockAccount(ctx, { ...ALICE, username: "x" })).toEqual(NO_MATCH);
    expect(derive).toHaveBeenCalledTimes(2);
  });

  it("is NO_MATCH when the key slot was changed, bit by bit or in its rounds", async () => {
    const { ctx, factory } = makeDevice();
    await mustCreate(ctx);
    const record = (await rawStore(factory, "accounts"))[0]!.value as { slots: { passphrase: { kdf: { salt: string; iterations: number }; wrapped: { nonce: string; data: string } } } };
    const slot = record.slots.passphrase;
    const changes: ((s: typeof slot) => void)[] = [
      (s) => (s.kdf.salt = flipBase64(s.kdf.salt, 0)),
      (s) => (s.kdf.salt = flipBase64(s.kdf.salt, 127)),
      (s) => (s.kdf.iterations += 1),
      (s) => (s.wrapped.nonce = flipBase64(s.wrapped.nonce, 5)),
      (s) => (s.wrapped.nonce = flipBase64(s.wrapped.nonce, 95)),
      (s) => (s.wrapped.data = flipBase64(s.wrapped.data, 0)),
      (s) => (s.wrapped.data = flipBase64(s.wrapped.data, 200)),
      (s) => (s.wrapped.data = flipBase64(s.wrapped.data, 383)),
    ];
    for (const change of changes) {
      const copy = structuredClone(record);
      change(copy.slots.passphrase);
      await rawPut(factory, "accounts", copy);
      expect(await unlockAccount(ctx, ALICE)).toEqual(NO_MATCH);
    }
    await rawPut(factory, "accounts", record);
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
  });

  it("is NO_MATCH when what is stored is not an account record of this app", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    const record = (await rawStore(factory, "accounts"))[0]!.value;
    for (const broken of [
      { ...record, format: "other-vault" },
      { ...record, version: 2 },
      { ...record, slots: {} },
      { ...record, rev: -1 },
      { id: session.id },
    ]) {
      await rawPut(factory, "accounts", broken);
      expect(await unlockAccount(ctx, ALICE)).toEqual(NO_MATCH);
    }
  });

  it("is DAMAGED, and only once the passphrase has opened the key, when the head was changed", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    const head = (await rawStore(factory, "blobs")).find((r) => r.value.row === "head")!.value as { nonce: Uint8Array; data: Uint8Array };
    for (const change of [
      { ...head, data: flipBit(head.data, 0) },
      { ...head, data: flipBit(head.data, head.data.length * 8 - 1) },
      { ...head, data: flipBit(head.data, head.data.length * 4) },
      { ...head, nonce: flipBit(head.nonce, 0) },
      { ...head, nonce: flipBit(head.nonce, 95) },
      { ...head, v: 2 },
      { ...head, data: head.data.slice(0, 8) },
    ]) {
      await rawPut(factory, "blobs", change);
      expect(await unlockAccount(ctx, ALICE)).toEqual({ ok: false, reason: "DAMAGED" });
      // Without the passphrase the answer is still the one answer.
      expect(await unlockAccount(ctx, { ...ALICE, passphrase: "copper lantern river tenth" })).toEqual(NO_MATCH);
    }
    await rawPut(factory, "blobs", head);
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
  });

  it("does not open an account copied under another account's id, even with the same username and passphrase", async () => {
    const { ctx, factory } = makeDevice();
    const worker = await mustCreate(ctx, ALICE);
    await worker.write("profile", { name: "Alice the worker" });
    const customerId = await vaultIdFor("customer", "alice");
    // Someone with the storage in hand copies the worker account, slot and rows, to the id of
    // alice's customer account. The secret is the same, so only the binding to the id stops it.
    for (const row of await rawRows(factory)) {
      if (row.store === "accounts") await rawPut(factory, "accounts", { ...row.value, id: customerId });
      if (row.store === "blobs") await rawPut(factory, "blobs", { ...row.value, vaultId: customerId, key: `${customerId}/${String(row.value.row)}` });
    }
    expect(await unlockAccount(ctx, { ...ALICE, role: "customer" })).toEqual(NO_MATCH);
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
  });
});

describe("unlocking every account of a username", () => {
  it("opens a person's worker and customer accounts with one passphrase", async () => {
    const { ctx } = makeDevice();
    await (await mustCreate(ctx, ALICE)).write("profile", "worker side");
    await (await mustCreate(ctx, { ...ALICE, role: "customer" })).write("profile", "customer side");
    const opened = await unlockAll(ctx, { username: "Alice", passphrase: ALICE.passphrase });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.sessions.map((s) => s.role)).toEqual(["worker", "customer"]);
    expect(opened.damaged).toEqual([]);
    expect(await Promise.all(opened.sessions.map((s) => s.read("profile")))).toEqual(["worker side", "customer side"]);
  });

  it("opens only the accounts the passphrase opens, and says NO_MATCH when it opens none", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx, ALICE);
    await mustCreate(ctx, { ...ALICE, role: "customer", passphrase: "velvet anchor museum thirty" });
    const opened = await unlockAll(ctx, { username: "alice", passphrase: ALICE.passphrase });
    expect(opened.ok && opened.sessions.map((s) => s.role)).toEqual(["worker"]);
    expect(await unlockAll(ctx, { username: "alice", passphrase: "nothing opens with this one" })).toEqual(NO_MATCH);
    expect(await unlockAll(ctx, { username: "nobody", passphrase: ALICE.passphrase })).toEqual(NO_MATCH);
    expect(await unlockAll(ctx, { username: "not a username", passphrase: ALICE.passphrase })).toEqual(NO_MATCH);
  });

  it("runs one key derivation per role whether or not an account is there", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx, ALICE);
    const bits = vi.spyOn(crypto.subtle, "deriveBits");
    const keys = vi.spyOn(crypto.subtle, "deriveKey");
    await unlockAll(ctx, { username: "alice", passphrase: ALICE.passphrase });
    expect(bits.mock.calls.length + keys.mock.calls.length).toBe(3);
    bits.mockClear();
    keys.mockClear();
    await unlockAll(ctx, { username: "nobody", passphrase: ALICE.passphrase });
    expect(bits.mock.calls.length + keys.mock.calls.length).toBe(3);
  });
});

describe("changing the passphrase", () => {
  const NEXT = "velvet anchor museum thirty";

  it("keeps the data, opens with the new passphrase, and the old one stops working", async () => {
    const { ctx } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    expect(await changePassphrase(ctx, ALICE, NEXT)).toEqual({ ok: true });

    expect(await unlockAccount(ctx, ALICE)).toEqual(NO_MATCH);
    const reopened = await unlockAccount(ctx, { ...ALICE, passphrase: NEXT });
    expect(reopened.ok).toBe(true);
    if (reopened.ok) expect(await reopened.session.read("profile")).toEqual({ name: "Alice" });
    // A session that was open stays open: it holds the data key, which did not change.
    expect(await session.read("profile")).toEqual({ name: "Alice" });
    await session.write("profile", { name: "Alice", city: "Leeds" });
  });

  it("wraps the key again and seals no data again", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    const before = await rawRows(factory);
    await changePassphrase(ctx, ALICE, NEXT);
    const after = await rawRows(factory);
    expect(after.filter((r) => r.store === "blobs")).toEqual(before.filter((r) => r.store === "blobs"));
    const slotOf = (rows: typeof before) => (rows.find((r) => r.store === "accounts")!.value as { rev: number; slots: { passphrase: { kdf: { salt: string }; wrapped: unknown } } });
    expect(slotOf(after).rev).toBe(slotOf(before).rev + 1);
    expect(slotOf(after).slots.passphrase.kdf.salt).not.toBe(slotOf(before).slots.passphrase.kdf.salt);
    expect(slotOf(after).slots.passphrase.wrapped).not.toEqual(slotOf(before).slots.passphrase.wrapped);
  });

  it("needs the current passphrase, and a new one that meets the rules", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx);
    expect(await changePassphrase(ctx, { ...ALICE, passphrase: "copper lantern river tenth" }, NEXT)).toEqual(NO_MATCH);
    expect(await changePassphrase(ctx, { ...ALICE, username: "nobody" }, NEXT)).toEqual(NO_MATCH);
    expect(await changePassphrase(ctx, ALICE, "short")).toMatchObject({ ok: false, reason: "WEAK_PASSPHRASE" });
    expect(await changePassphrase(ctx, ALICE, "alice lantern river!")).toMatchObject({ ok: false, reason: "WEAK_PASSPHRASE" });
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
    expect(await unlockAccount(ctx, { ...ALICE, passphrase: NEXT })).toEqual(NO_MATCH);
  });

  it("never lowers the rounds a slot was made with", async () => {
    const { store, factory, ctx } = makeDevice();
    await createAccount(vaultContext({ store, iterations: 5000 }), ALICE);
    await changePassphrase(ctx, ALICE, NEXT); // this context would use 1,000
    const record = (await rawStore(factory, "accounts"))[0]!.value as { slots: { passphrase: { kdf: { iterations: number } } } };
    expect(record.slots.passphrase.kdf.iterations).toBe(5000);
  });

  it("two changes at once do not both land on the same record", async () => {
    const device = makeDevice();
    await mustCreate(device.ctx);
    const results = await Promise.allSettled([changePassphrase(device.ctx, ALICE, NEXT), changePassphrase(anotherTab(device), ALICE, "window marble copper eleven")]);
    // Two tabs with no lock between them: one change is stored, the other is refused whole.
    const stored = results.filter((r) => r.status === "fulfilled" && r.value.ok);
    const refused = results.filter((r) => r.status === "rejected");
    expect(stored).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect((refused[0] as PromiseRejectedResult).reason).toBeInstanceOf(VaultError);
    expect((refused[0] as PromiseRejectedResult).reason).toMatchObject({ code: "BUSY" });
    const opens = await Promise.all([NEXT, "window marble copper eleven"].map((passphrase) => unlockAccount(device.ctx, { ...ALICE, passphrase })));
    expect(opens.filter((o) => o.ok)).toHaveLength(1);
  });
});

describe("deleting an account", () => {
  it("needs the passphrase and removes nothing without it", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    const before = await rawRows(factory);
    expect(await deleteAccount(ctx, { ...ALICE, passphrase: "copper lantern river tenth" })).toEqual(NO_MATCH);
    expect(await deleteAccount(ctx, { ...ALICE, username: "nobody" })).toEqual(NO_MATCH);
    expect(await deleteAccount(ctx, { ...ALICE, role: "customer" })).toEqual(NO_MATCH);
    expect(await rawRows(factory)).toEqual(before);
  });

  it("removes the key slots, every row and the remembered session, and leaves other accounts alone", async () => {
    const { ctx, factory } = makeDevice();
    const alice = await mustCreate(ctx, ALICE);
    await alice.write("profile", { name: "Alice" });
    await alice.write("drafts", ["one", "two"]);
    await rememberSession(ctx, alice);
    const bob = await mustCreate(ctx, BOB);
    await bob.write("profile", { name: "Bob" });

    expect(await deleteAccount(ctx, ALICE)).toEqual({ ok: true });
    const left = await rawRows(factory);
    expect(left.filter((r) => r.store === "session")).toEqual([]);
    expect(left.every((r) => JSON.stringify(r.key).includes(bob.id))).toBe(true);
    expect(left.some((r) => JSON.stringify([r.key, r.value.id, r.value.vaultId]).includes(alice.id))).toBe(false);

    expect(await unlockAccount(ctx, ALICE)).toEqual(NO_MATCH);
    expect(await resumeSession(ctx)).toBeNull();
    await expect(alice.read("profile")).rejects.toMatchObject({ code: "MISSING" });
    await expect(alice.write("profile", {})).rejects.toMatchObject({ code: "MISSING" });
    expect(await bob.read("profile")).toEqual({ name: "Bob" });
  });

  it("leaves another account's remembered session alone", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx, ALICE);
    const bob = await mustCreate(ctx, BOB);
    await rememberSession(ctx, bob);
    await deleteAccount(ctx, ALICE);
    expect((await resumeSession(ctx))?.session.username).toBe("bob");
  });

  it("the same username can start again with a new account, which the old passphrase does not open", async () => {
    const { ctx } = makeDevice();
    await (await mustCreate(ctx)).write("profile", "the old one");
    await deleteAccount(ctx, ALICE);
    const again = await mustCreate(ctx, { ...ALICE, passphrase: "velvet anchor museum thirty" });
    expect(await again.read("profile")).toBeUndefined();
    expect(await unlockAccount(ctx, ALICE)).toEqual(NO_MATCH);
  });
});
