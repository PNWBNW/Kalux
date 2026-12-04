// An account record written by a newer version of this app, at login.
//
// The rule (accounts.ts): NEWER_VERSION is said only after the secret has opened the record's
// passphrase slot, so only someone who knows the passphrase learns it. A wrong passphrase, a wrong
// username and a wrong role still get exactly NO_MATCH, after the same key derivations as before.
// The work is checked by counting what WebCrypto is asked to do: every PBKDF2 derivation, with its
// rounds, for each answer. A PBKDF2 derivation at these rounds is what a login's wait is made of
// (the rest, an AES-GCM unwrap of 48 bytes and a read of storage, is microseconds).

import { afterEach, describe, expect, it, vi } from "vitest";
import { ROLES, type Role, unlockSecret, vaultIdFor } from "./account_id";
import { exportAccount, importAccount } from "./account_file";
import { createAccount, removeUnreadableAccount, unlockAccount, unlockAll } from "./accounts";
import { fromBase64, randomBytes, toBase64 } from "./bytes";
import { FORMAT_VERSION, passphraseSlotAadAt } from "./format";
import { MAX_KDF_ITERATIONS, SALT_BYTES, newDataKey, passphraseKey, wrapDataKey } from "./sealed";
import { MemoryStore } from "./store_memory";
import { ALICE, TEST_ITERATIONS, type Device, contextOn, makeDevice, mustCreate, rawPut, rawRows, rawStore } from "./test_support";

afterEach(() => vi.restoreAllMocks());

const NO_MATCH = { ok: false, reason: "NO_MATCH" };
const NEWER = { ok: false, reason: "NEWER_VERSION" };
const WRONG_PASSPHRASE = "velvet anchor museum thirty";

/**
 * Puts a record on the device as a version 2 of this app might write it: version 2, the
 * passphrase slot made under version 2's associated data, and a field this version does not know.
 */
async function newerRecord(device: Device, who = ALICE, version = FORMAT_VERSION + 1, iterations = TEST_ITERATIONS): Promise<Record<string, unknown>> {
  const id = await vaultIdFor(who.role, who.username);
  await device.store.getAccount(id); // the store makes its database on first use
  const salt = randomBytes(SALT_BYTES);
  const wrapping = await passphraseKey(unlockSecret(who.username, who.passphrase), salt, iterations);
  const wrapped = await wrapDataKey(wrapping, await newDataKey(), passphraseSlotAadAt(version, id));
  const record = {
    format: "kalux-vault",
    version,
    id,
    rev: 0,
    slots: { passphrase: { kdf: { name: "PBKDF2-SHA256", iterations, salt: toBase64(salt) }, wrapped: { nonce: toBase64(wrapped.nonce), data: toBase64(wrapped.data) } } },
    somethingNew: { kept: true },
  };
  await rawPut(device.factory, "accounts", record);
  return record;
}

/** Every PBKDF2 derivation WebCrypto is asked for while `work` runs, as its rounds, in order. */
async function derivations(work: () => Promise<unknown>): Promise<{ answer: unknown; rounds: number[] }> {
  const bits = vi.spyOn(crypto.subtle, "deriveBits");
  const keys = vi.spyOn(crypto.subtle, "deriveKey");
  try {
    const answer = await work();
    const rounds = [...bits.mock.calls, ...keys.mock.calls]
      .map((call) => call[0] as { name: string; iterations?: number })
      .filter((params) => params.name === "PBKDF2")
      .map((params) => params.iterations ?? -1);
    return { answer, rounds };
  } finally {
    bits.mockRestore();
    keys.mockRestore();
  }
}

describe("an account saved by a newer version, at login", () => {
  it("says NEWER_VERSION to the right username, role and passphrase, and changes nothing", async () => {
    const device = makeDevice();
    await newerRecord(device);
    const before = await rawRows(device.factory);
    expect(await unlockAccount(device.ctx, ALICE)).toEqual(NEWER);
    expect(await unlockAll(device.ctx, { username: " Alice ", passphrase: ALICE.passphrase })).toEqual(NEWER);
    expect(await rawRows(device.factory)).toEqual(before);
    // Nor is it offered up for removal: what is stored is left for the version that wrote it.
    expect(await removeUnreadableAccount(device.ctx, { username: "alice", role: "worker" })).toEqual({ ok: false, reason: "NEWER_VERSION" });
    expect(await rawRows(device.factory)).toEqual(before);
  });

  it("says it too when the newer version kept the slot under this version's associated data", async () => {
    const device = makeDevice();
    await mustCreate(device.ctx);
    const record = (await rawStore(device.factory, "accounts"))[0]!.value;
    await rawPut(device.factory, "accounts", { ...record, version: 7 });
    expect(await unlockAccount(device.ctx, ALICE)).toEqual(NEWER);
    expect(await unlockAccount(device.ctx, { ...ALICE, passphrase: WRONG_PASSPHRASE })).toEqual(NO_MATCH);
  });

  it("is exactly NO_MATCH for a wrong passphrase, a wrong username and a wrong role", async () => {
    const device = makeDevice();
    await newerRecord(device);
    expect(await unlockAccount(device.ctx, { ...ALICE, passphrase: WRONG_PASSPHRASE })).toEqual(NO_MATCH);
    expect(await unlockAccount(device.ctx, { ...ALICE, username: "alicia" })).toEqual(NO_MATCH);
    expect(await unlockAccount(device.ctx, { ...ALICE, role: "customer" })).toEqual(NO_MATCH);
    expect(await unlockAccount(device.ctx, { ...ALICE, role: "business" })).toEqual(NO_MATCH);
    expect(await unlockAll(device.ctx, { username: "alice", passphrase: WRONG_PASSPHRASE })).toEqual(NO_MATCH);
    expect(await unlockAll(device.ctx, { username: "alicia", passphrase: ALICE.passphrase })).toEqual(NO_MATCH);
    expect(await unlockAll(device.ctx, { username: "not a username", passphrase: ALICE.passphrase })).toEqual(NO_MATCH);
  });

  it("takes the same work for every answer: one PBKDF2 derivation per role tried, at the same rounds, none skipped", async () => {
    const device = makeDevice();
    await newerRecord(device);
    const one = [TEST_ITERATIONS];
    const three = [TEST_ITERATIONS, TEST_ITERATIONS, TEST_ITERATIONS];

    const cases: [string, () => Promise<unknown>, unknown, number[]][] = [
      ["right secret", () => unlockAccount(device.ctx, ALICE), NEWER, one],
      ["wrong passphrase", () => unlockAccount(device.ctx, { ...ALICE, passphrase: WRONG_PASSPHRASE }), NO_MATCH, one],
      ["wrong username", () => unlockAccount(device.ctx, { ...ALICE, username: "alicia" }), NO_MATCH, one],
      ["wrong role", () => unlockAccount(device.ctx, { ...ALICE, role: "customer" }), NO_MATCH, one],
      ["all, right secret", () => unlockAll(device.ctx, { username: "alice", passphrase: ALICE.passphrase }), NEWER, three],
      ["all, wrong passphrase", () => unlockAll(device.ctx, { username: "alice", passphrase: WRONG_PASSPHRASE }), NO_MATCH, three],
      ["all, wrong username", () => unlockAll(device.ctx, { username: "alicia", passphrase: ALICE.passphrase }), NO_MATCH, three],
    ];
    for (const [name, work, answer, rounds] of cases) {
      const done = await derivations(work);
      expect(done.answer, name).toEqual(answer);
      expect(done.rounds, name).toEqual(rounds);
    }
  });

  it("takes the same work as for an account of this version, so a newer record is not told apart by its wait", async () => {
    const current = makeDevice();
    await mustCreate(current.ctx);
    const newer = makeDevice();
    await newerRecord(newer);
    for (const passphrase of [ALICE.passphrase, WRONG_PASSPHRASE]) {
      const here = await derivations(() => unlockAll(current.ctx, { username: "alice", passphrase }));
      const there = await derivations(() => unlockAll(newer.ctx, { username: "alice", passphrase }));
      expect(there.rounds).toEqual(here.rounds);
    }
  });

  it("is answered as no account, with the decoy, when its slot is not one this version can check", async () => {
    const changes: ((record: Record<string, unknown>) => Record<string, unknown>)[] = [
      (record) => ({ ...record, slots: {} }),
      (record) => ({ ...record, slots: { passphrase: { ...(record.slots as { passphrase: object }).passphrase, kdf: { name: "Argon2id", salt: "AAAA" } } } }),
      (record) => ({ ...record, slots: { passphrase: { ...(record.slots as { passphrase: { kdf: object } }).passphrase, kdf: { name: "PBKDF2-SHA256", iterations: MAX_KDF_ITERATIONS + 1, salt: toBase64(randomBytes(SALT_BYTES)) } } } }),
      (record) => ({ ...record, version: 1.5 }),
      (record) => ({ ...record, format: "other-vault" }),
    ];
    for (const change of changes) {
      const device = makeDevice();
      const record = await newerRecord(device);
      await rawPut(device.factory, "accounts", change(record));
      const done = await derivations(() => unlockAccount(device.ctx, ALICE));
      expect(done.answer).toEqual(NO_MATCH);
      // The decoy: one derivation at a new slot's rounds, as for no account.
      expect(done.rounds).toEqual([TEST_ITERATIONS]);
    }
  });

  it("is answered as no account, with the decoy, when its slot has other rounds than this version's", async () => {
    // A newer version that changed the rounds: its slot would take another time than the decoy,
    // so a wrong passphrase on it would show that an account is there. It is not tried at all.
    for (const iterations of [TEST_ITERATIONS * 2, TEST_ITERATIONS / 2]) {
      const device = makeDevice();
      await newerRecord(device, ALICE, FORMAT_VERSION + 1, iterations);
      for (const passphrase of [ALICE.passphrase, WRONG_PASSPHRASE]) {
        const one = await derivations(() => unlockAccount(device.ctx, { ...ALICE, passphrase }));
        expect(one.answer, `${iterations} ${passphrase}`).toEqual(NO_MATCH);
        expect(one.rounds, `${iterations} ${passphrase}`).toEqual([TEST_ITERATIONS]);
        const all = await derivations(() => unlockAll(device.ctx, { username: "alice", passphrase }));
        expect(all.answer).toEqual(NO_MATCH);
        expect(all.rounds).toEqual([TEST_ITERATIONS, TEST_ITERATIONS, TEST_ITERATIONS]);
      }
      // The same work as a username with no account at all.
      const absent = await derivations(() => unlockAll(device.ctx, { username: "alicia", passphrase: WRONG_PASSPHRASE }));
      expect(absent.rounds).toEqual([TEST_ITERATIONS, TEST_ITERATIONS, TEST_ITERATIONS]);
    }
  });

  it("is answered as no account when the record names another id than the one it is stored under", async () => {
    const device = makeDevice();
    const record = await newerRecord(device);
    // A store handing back, under alice's id, a record that names another account.
    const store = new MemoryStore();
    store.getAccount = async (asked: string) => (asked === record.id ? { ...record, id: "kalux:acct:v1:" + "0".repeat(32) } : null);
    const done = await derivations(() => unlockAccount(contextOn(store), ALICE));
    expect(done.answer).toEqual(NO_MATCH);
    expect(done.rounds).toEqual([TEST_ITERATIONS]);
  });

  it("opens the accounts this version reads and names the newer one beside them", async () => {
    const device = makeDevice();
    await (await mustCreate(device.ctx, ALICE)).write("profile", "worker side");
    await newerRecord(device, { ...ALICE, role: "customer" });
    const opened = await unlockAll(device.ctx, { username: "alice", passphrase: ALICE.passphrase });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.sessions.map((s) => s.role)).toEqual(["worker"]);
    expect(opened.newer).toEqual(["customer"]);
    expect(opened.damaged).toEqual([]);
    // A passphrase the newer one does not open is not told about it.
    const otherDevice = makeDevice();
    await mustCreate(otherDevice.ctx, ALICE);
    await newerRecord(otherDevice, { ...ALICE, role: "customer", passphrase: WRONG_PASSPHRASE });
    const alone = await unlockAll(otherDevice.ctx, { username: "alice", passphrase: ALICE.passphrase });
    expect(alone.ok && alone.newer).toEqual([]);
  });

  it("names a newer one beside an open one for each role that holds one", async () => {
    for (const role of ROLES) {
      const device = makeDevice();
      await newerRecord(device, { ...ALICE, role });
      expect(await unlockAccount(device.ctx, { ...ALICE, role }), role).toEqual(NEWER);
      for (const other of ROLES.filter((r): r is Role => r !== role)) expect(await unlockAccount(device.ctx, { ...ALICE, role: other }), `${role} ${other}`).toEqual(NO_MATCH);
    }
  });
});

/** Sets the stored `v` of one of alice's rows (the head, or the first other row), as a newer version writing its own rows might. */
async function markRowNewer(device: Device, which: "head" | "data", v: unknown = FORMAT_VERSION + 1): Promise<void> {
  const blobs = await rawStore(device.factory, "blobs");
  const row = blobs.find((b) => (which === "head" ? b.value.row === "head" : b.value.row !== "head"));
  if (!row) throw new Error("no such row");
  await rawPut(device.factory, "blobs", { ...row.value, v });
}

describe("an account whose record this version reads but whose rows a newer version wrote", () => {
  it("says NEWER_VERSION, not DAMAGED, when the passphrase opens it and the head row is newer", async () => {
    const device = makeDevice();
    await (await mustCreate(device.ctx)).write("profile", "written here");
    await markRowNewer(device, "head");
    const before = await rawRows(device.factory);
    expect(await unlockAccount(device.ctx, ALICE)).toEqual(NEWER);
    expect(await unlockAll(device.ctx, { username: "alice", passphrase: ALICE.passphrase })).toEqual(NEWER);
    expect(await rawRows(device.factory)).toEqual(before);
    // Still only to the passphrase, after the one derivation a wrong one costs.
    const wrong = await derivations(() => unlockAccount(device.ctx, { ...ALICE, passphrase: WRONG_PASSPHRASE }));
    expect(wrong.answer).toEqual(NO_MATCH);
    expect(wrong.rounds).toEqual([TEST_ITERATIONS]);
  });

  it("names it in `newer` beside an account that opened", async () => {
    const device = makeDevice();
    await mustCreate(device.ctx, ALICE);
    await mustCreate(device.ctx, { ...ALICE, role: "customer" });
    const customerId = await vaultIdFor("customer", "alice");
    const head = (await rawStore(device.factory, "blobs")).find((b) => b.value.row === "head" && b.value.vaultId === customerId);
    if (head) await rawPut(device.factory, "blobs", { ...head.value, v: FORMAT_VERSION + 1 });
    else throw new Error("the customer's head row was not found");
    const opened = await unlockAll(device.ctx, { username: "alice", passphrase: ALICE.passphrase });
    expect(opened.ok && opened.sessions.map((s) => s.role)).toEqual(["worker"]);
    expect(opened.ok && opened.newer).toEqual(["customer"]);
    expect(opened.ok && opened.damaged).toEqual([]);
  });

  it("is still DAMAGED when the head row's version is not a whole number above this one's", async () => {
    for (const v of [FORMAT_VERSION + 0.5, String(FORMAT_VERSION + 1), 0, null]) {
      const device = makeDevice();
      await mustCreate(device.ctx);
      await markRowNewer(device, "head", v);
      expect(await unlockAccount(device.ctx, ALICE), String(v)).toEqual({ ok: false, reason: "DAMAGED" });
    }
  });

  it("refuses a saved file over it, with replace or without, whichever row is newer", async () => {
    const source = makeDevice();
    const file = await exportAccount(source.ctx, await mustCreate(source.ctx));
    for (const which of ["head", "data"] as const) {
      const device = makeDevice();
      await (await mustCreate(device.ctx)).write("profile", "written here");
      await markRowNewer(device, which);
      const before = await rawRows(device.factory);
      for (const options of [{}, { replace: true }, { replace: true, acceptOlder: true }]) {
        expect(await importAccount(device.ctx, { file, ...ALICE }, options), which).toEqual({ ok: false, reason: "NEWER_ON_DEVICE" });
      }
      expect(await rawRows(device.factory)).toEqual(before);
    }
  });
});

describe("a saved file opened over an account a newer version wrote", () => {
  it("is refused, with replace or without, and leaves what is stored as it was", async () => {
    const source = makeDevice();
    const file = await exportAccount(source.ctx, await mustCreate(source.ctx));
    const device = makeDevice();
    await newerRecord(device);
    const before = await rawRows(device.factory);
    for (const options of [{}, { replace: true }, { replace: true, acceptOlder: true }]) {
      expect(await importAccount(device.ctx, { file, ...ALICE }, options)).toEqual({ ok: false, reason: "NEWER_ON_DEVICE" });
    }
    expect(await rawRows(device.factory)).toEqual(before);
    // The file's own checks come first: a wrong passphrase learns nothing of what is here.
    expect(await importAccount(device.ctx, { file, ...ALICE, passphrase: WRONG_PASSPHRASE }, { replace: true })).toEqual({ ok: false, reason: "NO_MATCH" });
    // And creating over it is refused as before.
    expect(await createAccount(device.ctx, ALICE)).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "UNREADABLE" });
  });
});

describe("the slot check itself", () => {
  it("binds the version: a slot made for version 3 does not open as version 2's", async () => {
    const device = makeDevice();
    const record = await newerRecord(device, ALICE, 3);
    expect(await unlockAccount(device.ctx, ALICE)).toEqual(NEWER);
    await rawPut(device.factory, "accounts", { ...record, version: 2 });
    expect(await unlockAccount(device.ctx, ALICE)).toEqual(NO_MATCH);
    expect(fromBase64((record.slots as { passphrase: { kdf: { salt: string } } }).passphrase.kdf.salt)?.length).toBe(SALT_BYTES);
  });
});
