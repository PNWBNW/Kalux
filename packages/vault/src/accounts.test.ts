// Create, unlock, lock, change the passphrase, delete.
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Role, vaultIdFor } from "./account_id";
import { exportAccount, importAccount } from "./account_file";
import { changePassphrase, changeSlots, createAccount, deleteAccount, removeUnreadableAccount, rolesHeld, unlockAccount, unlockAll } from "./accounts";
import { VaultError } from "./errors";
import * as api from "./index";
import { createSerialiser } from "./locks";
import { MAX_REV, nextRev, parseAccountRecord, storableRecord } from "./record";
import { rememberSession, resumeSession } from "./remember";
import { addRecoveryKey, resetWithRecoveryKey } from "./slots";
import { IndexedDbStore } from "./store_indexeddb";
import { ALICE, BOB, TEST_ITERATIONS, anotherTab, contextOn, flipBase64, flipBit, makeDevice, mustCreate, rawPut, rawRows, rawStore } from "./test_support";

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

  it("refuses a role that is not one, and stores nothing for it", async () => {
    const { ctx, factory } = makeDevice();
    const odd = { ...ALICE, role: "admin" as Role };
    await expect(createAccount(ctx, odd)).rejects.toMatchObject({ name: "VaultError", code: "BAD_VALUE" });
    // Nothing was left behind to block a second try or the real account.
    await expect(createAccount(ctx, odd)).rejects.toMatchObject({ code: "BAD_VALUE" });
    expect(await rolesHeld(ctx, "alice")).toEqual([]);
    expect((await createAccount(ctx, ALICE)).ok).toBe(true);
    expect((await rawRows(factory)).map((r) => r.store).sort()).toEqual(["accounts", "blobs"]);

    for (const role of ["admin", "", "Worker", "worker ", "__proto__", undefined, null, 1] as unknown as Role[]) {
      await expect(vaultIdFor(role, "alice"), String(role)).rejects.toMatchObject({ code: "BAD_VALUE" });
      await expect(unlockAccount(ctx, { ...ALICE, role })).rejects.toMatchObject({ code: "BAD_VALUE" });
      await expect(deleteAccount(ctx, { ...ALICE, role })).rejects.toMatchObject({ code: "BAD_VALUE" });
      await expect(changePassphrase(ctx, { ...ALICE, role }, "velvet anchor museum thirty")).rejects.toMatchObject({ code: "BAD_VALUE" });
    }
    expect((await rawRows(factory)).map((r) => r.store).sort()).toEqual(["accounts", "blobs"]);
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
    expect(derive.mock.calls[0]![0]).toMatchObject({ name: "PBKDF2", iterations: TEST_ITERATIONS });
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
      { ...record, version: 0 },
      // A later version whose slot this version can check: NO_MATCH only without the passphrase (newer_version.test.ts).
      { ...record, version: 2, slots: {} },
      { ...record, slots: {} },
      { ...record, rev: -1 },
      { ...record, rev: 1.5 },
      { ...record, rev: MAX_REV + 1 },
      { ...record, rev: Number.MAX_SAFE_INTEGER },
      { ...record, rev: "0" },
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
      // A whole number above this version's says a newer version wrote it: NEWER_VERSION (newer_version.test.ts).
      { ...head, v: 0 },
      { ...head, v: 1.5 },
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
    const { store, factory, ctx, clock } = makeDevice();
    await createAccount(contextOn(store, clock, 5000), ALICE);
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

describe("the rounds of the passphrase's key", () => {
  const NEXT = "velvet anchor museum thirty";
  type Stored = { id: string; slots: { passphrase: { kdf: { iterations: number } } } };
  const stored = async (factory: IDBFactory): Promise<Stored[]> => (await rawStore(factory, "accounts")).map((r) => r.value as Stored);

  it("are 600,000 for every context an app can make, whatever it asks for", async () => {
    expect(api.KDF_ITERATIONS).toBe(600_000);
    const { store, factory } = makeDevice();
    // The option is gone from the type; a caller that passes it anyway, or writes a context out by hand, changes nothing.
    const asked = api.vaultContext({ store, iterations: 1 } as api.VaultOptions);
    const byHand = { store, now: () => Date.now(), serialise: createSerialiser(undefined), iterations: 1, rounds: 1, kdfRounds: 1 } as api.VaultContext;
    expect(Object.keys(asked).sort()).toEqual(["now", "serialise", "store"]);

    const contexts = [api.vaultContext({ store }), asked, byHand];
    for (const [i, ctx] of contexts.entries()) {
      const made = await api.createAccount(ctx, { ...ALICE, username: `rounds-${i}` });
      expect(made.ok).toBe(true);
    }
    const records = await stored(factory);
    expect(records).toHaveLength(3);
    for (const record of records) expect(record.slots.passphrase.kdf.iterations).toBe(600_000);

    // The same holds for every later slot, and for the derivation run when there was nothing to try.
    const who = { ...ALICE, username: "rounds-2" };
    const id = await vaultIdFor("worker", "rounds-2");
    const roundsNow = async () => (await stored(factory)).find((r) => r.id === id)!.slots.passphrase.kdf.iterations;
    expect(await api.changePassphrase(byHand, who, NEXT)).toEqual({ ok: true });
    expect(await roundsNow()).toBe(600_000);
    const added = await api.addRecoveryKey(byHand, { ...who, passphrase: NEXT });
    if (!added.ok) throw new Error("no recovery key");
    expect((await api.resetWithRecoveryKey(byHand, { username: "rounds-2", role: "worker", code: added.code, newPassphrase: ALICE.passphrase })).ok).toBe(true);
    expect(await roundsNow()).toBe(600_000);
    const derive = vi.spyOn(crypto.subtle, "deriveBits");
    expect(await api.unlockAccount(byHand, { ...ALICE, username: "nobody-here" })).toEqual(NO_MATCH);
    expect(derive.mock.calls.map((call) => (call[0] as Pbkdf2Params).iterations)).toEqual([600_000]);
  }, 120_000);

  it("can be lowered only by this package's own tests, through a door the public entry does not have", () => {
    expect(Object.keys(api).filter((name) => /rounds|iterations/i.test(name))).toEqual(["KDF_ITERATIONS"]);
    expect("iterations" in contextOn(makeDevice().store)).toBe(false);
  });

  it("are raised to 600,000 when a slot made with fewer has its passphrase changed", async () => {
    const { ctx, store, factory } = makeDevice();
    await mustCreate(ctx); // 1,000 rounds: a slot only a test, or a file made by hand, can hold
    expect((await stored(factory))[0]!.slots.passphrase.kdf.iterations).toBe(TEST_ITERATIONS);
    expect(await changePassphrase(api.vaultContext({ store }), ALICE, NEXT)).toEqual({ ok: true });
    expect((await stored(factory))[0]!.slots.passphrase.kdf.iterations).toBe(600_000);
    expect((await unlockAccount(ctx, { ...ALICE, passphrase: NEXT })).ok).toBe(true);
  }, 60_000);
});

describe("a failed change or delete", () => {
  it("costs a key derivation when there is no such account, as a failed unlock does", async () => {
    const { ctx, factory } = makeDevice();
    await mustCreate(ctx);
    const before = await rawRows(factory);
    const derive = vi.spyOn(crypto.subtle, "deriveBits");
    const rounds = () => derive.mock.calls.map((call) => (call[0] as Pbkdf2Params).iterations);

    expect(await deleteAccount(ctx, { ...ALICE, username: "nobody-here" })).toEqual(NO_MATCH);
    expect(await deleteAccount(ctx, { ...ALICE, username: "x" })).toEqual(NO_MATCH);
    expect(rounds()).toEqual([TEST_ITERATIONS, TEST_ITERATIONS]);

    expect(await changePassphrase(ctx, { ...ALICE, username: "nobody-here" }, "velvet anchor museum thirty")).toEqual(NO_MATCH);
    expect(await changePassphrase(ctx, { ...ALICE, username: "x" }, "velvet anchor museum thirty")).toEqual(NO_MATCH);
    expect(await addRecoveryKey(ctx, { ...ALICE, role: "customer" })).toEqual(NO_MATCH);
    expect(rounds()).toHaveLength(5);

    // With an account there, the wrong passphrase costs the real derivation and no decoy.
    expect(await deleteAccount(ctx, { ...ALICE, passphrase: "copper lantern river tenth" })).toEqual(NO_MATCH);
    expect(await changePassphrase(ctx, { ...ALICE, passphrase: "copper lantern river tenth" }, "velvet anchor museum thirty")).toEqual(NO_MATCH);
    expect(rounds()).toHaveLength(5);
    expect(await rawRows(factory)).toEqual(before);
  });
});

describe("the record's revision", () => {
  const NEXT = "velvet anchor museum thirty";

  it("goes up by one, and starts again from 0 at its limit", () => {
    expect(nextRev(0)).toBe(1);
    expect(nextRev(41)).toBe(42);
    expect(nextRev(MAX_REV - 1)).toBe(MAX_REV);
    expect(nextRev(MAX_REV)).toBe(0);
    expect(MAX_REV).toBeLessThan(Number.MAX_SAFE_INTEGER);
  });

  it("at its limit still lets the slots change: no stored revision locks an account out", async () => {
    const { ctx, factory } = makeDevice();
    await mustCreate(ctx);
    const record = (await rawStore(factory, "accounts"))[0]!.value;
    // Someone with the storage in hand writes the highest revision this app reads.
    await rawPut(factory, "accounts", { ...record, rev: MAX_REV });
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
    expect(await changePassphrase(ctx, ALICE, NEXT)).toEqual({ ok: true });
    const after = (await rawStore(factory, "accounts"))[0]!.value as { rev: number };
    expect(after.rev).toBe(0);
    expect(parseAccountRecord(after)).not.toBeNull();
    expect((await unlockAccount(ctx, { ...ALICE, passphrase: NEXT })).ok).toBe(true);
    expect(await unlockAccount(ctx, ALICE)).toEqual(NO_MATCH);
    expect(await changePassphrase(ctx, { ...ALICE, passphrase: NEXT }, ALICE.passphrase)).toEqual({ ok: true });
    expect(((await rawStore(factory, "accounts"))[0]!.value as { rev: number }).rev).toBe(1);
  });

  it("is never stored in a record this app could not read back", async () => {
    const { ctx, factory } = makeDevice();
    await mustCreate(ctx);
    const good = parseAccountRecord((await rawStore(factory, "accounts"))[0]!.value)!;
    expect(storableRecord(good)).toEqual(good);
    for (const rev of [MAX_REV + 1, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1, -1, 0.5, Number.NaN]) {
      expect(() => storableRecord({ ...good, rev }), String(rev)).toThrowError(expect.objectContaining({ code: "DAMAGED" }));
    }
    expect(() => storableRecord({ ...good, slots: {} as never })).toThrowError(expect.objectContaining({ code: "DAMAGED" }));
  });

  it("a change to the slots that would not read back stores nothing", async () => {
    const { ctx, factory } = makeDevice();
    await mustCreate(ctx);
    const before = await rawRows(factory);
    const broken = changeSlots(ctx, ALICE, async (record) => ({ ...record.slots, passphrase: { ...record.slots.passphrase, kdf: { ...record.slots.passphrase.kdf, salt: "AAAA" } } }));
    await expect(broken).rejects.toMatchObject({ name: "VaultError", code: "DAMAGED" });
    const unlabelled = changeSlots(ctx, ALICE, async (record) => ({ ...record.slots, external: { "Not A Label": record.slots.passphrase as never } }));
    await expect(unlabelled).rejects.toMatchObject({ code: "DAMAGED" });
    expect(await rawRows(factory)).toEqual(before);
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
  });
});

describe("an account record this app cannot read", () => {
  const unreadable = async (change: (record: Record<string, unknown>) => Record<string, unknown>) => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx);
    await session.write("profile", { name: "Alice" });
    const file = await exportAccount(device.ctx, session);
    await rememberSession(device.ctx, session);
    const record = (await rawStore(device.factory, "accounts"))[0]!.value;
    await rawPut(device.factory, "accounts", change(record));
    return { ...device, session, file, record };
  };

  it("has one state: unlock finds no match, creating says UNREADABLE, and it can be removed to start again", async () => {
    const { ctx, factory } = await unreadable((record) => ({ ...record, rev: Number.MAX_SAFE_INTEGER }));
    expect(await unlockAccount(ctx, ALICE)).toEqual(NO_MATCH);
    expect(await deleteAccount(ctx, ALICE)).toEqual(NO_MATCH);
    expect(await rolesHeld(ctx, "alice")).toEqual(["worker"]);
    expect(await createAccount(ctx, ALICE)).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "UNREADABLE" });
    // It still counts for the role rule: what is there may be a real account.
    expect(await createAccount(ctx, { ...ALICE, role: "business" })).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "PERSON_USERNAME" });

    expect(await removeUnreadableAccount(ctx, { username: " Alice ", role: "worker" })).toEqual({ ok: true });
    expect(await rawRows(factory)).toEqual([]); // the record, its rows and the remembered session
    expect(await rolesHeld(ctx, "alice")).toEqual([]);
    expect(await removeUnreadableAccount(ctx, { username: "alice", role: "worker" })).toEqual({ ok: false, reason: "NOTHING_UNREADABLE" });
    const again = await createAccount(ctx, ALICE);
    expect(again.ok).toBe(true);
    if (again.ok) expect(await again.session.list()).toEqual([]);
  });

  it("is what a second create is told for every way a record can be unreadable", async () => {
    const changes: ((record: Record<string, unknown>) => Record<string, unknown>)[] = [
      (record) => ({ ...record, format: "other-vault" }),
      (record) => ({ ...record, slots: {} }),
      (record) => ({ ...record, rev: -1 }),
      (record) => ({ id: record.id }),
      (record) => ({ ...record, version: 0 }),
    ];
    for (const change of changes) {
      const { ctx } = await unreadable(change);
      expect(await createAccount(ctx, ALICE)).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "UNREADABLE" });
      expect(await removeUnreadableAccount(ctx, { username: "alice", role: "worker" })).toEqual({ ok: true });
      expect((await createAccount(ctx, ALICE)).ok).toBe(true);
    }
  });

  it("is left alone when a newer version of this app wrote it", async () => {
    const { ctx, factory, record } = await unreadable((r) => ({ ...r, version: 2 }));
    const before = await rawRows(factory);
    // The passphrase opens its slot, so the person is told why (newer_version.test.ts); anyone else gets NO_MATCH.
    expect(await unlockAccount(ctx, ALICE)).toEqual({ ok: false, reason: "NEWER_VERSION" });
    expect(await unlockAccount(ctx, { ...ALICE, passphrase: "copper lantern river tenth" })).toEqual(NO_MATCH);
    expect(await createAccount(ctx, ALICE)).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "UNREADABLE" });
    expect(await removeUnreadableAccount(ctx, { username: "alice", role: "worker" })).toEqual({ ok: false, reason: "NEWER_VERSION" });
    expect(await rawRows(factory)).toEqual(before);
    // Put back as it was, it opens: nothing of it was touched.
    await rawPut(factory, "accounts", record);
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
  });

  it("removes nothing that this app can read, that is not there, or under a name that is not one", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    const before = await rawRows(factory);
    for (const who of [
      { username: "alice", role: "worker" as const },
      { username: "alice", role: "customer" as const },
      { username: "nobody-here", role: "worker" as const },
      { username: "a b", role: "worker" as const },
    ]) {
      expect(await removeUnreadableAccount(ctx, who)).toEqual({ ok: false, reason: "NOTHING_UNREADABLE" });
    }
    await expect(removeUnreadableAccount(ctx, { username: "alice", role: "admin" as Role })).rejects.toMatchObject({ code: "BAD_VALUE" });
    expect(await rawRows(factory)).toEqual(before);
    expect(await session.read("profile")).toEqual({ name: "Alice" });
  });

  it("gives way, data kept, to a saved file of the account opened with replace", async () => {
    const { ctx, file } = await unreadable((record) => ({ ...record, slots: {} }));
    expect(await importAccount(ctx, { file, ...ALICE })).toEqual({ ok: false, reason: "EXISTS" });
    const back = await importAccount(ctx, { file, ...ALICE }, { replace: true });
    expect(back.ok && (await back.session.read("profile"))).toEqual({ name: "Alice" });
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
    expect(await removeUnreadableAccount(ctx, { username: "alice", role: "worker" })).toEqual({ ok: false, reason: "NOTHING_UNREADABLE" });
  });
});
