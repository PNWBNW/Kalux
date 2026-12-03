// The store contract, run against both stores, then what is particular to the one in IndexedDB.
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { toBase64 } from "./bytes";
import { DB_NAME } from "./format";
import type { AccountRecord, BlobRow } from "./record";
import type { VaultStore } from "./store";
import { laterSeen, storedRev } from "./store";
import { IndexedDbStore } from "./store_indexeddb";
import { MemoryStore } from "./store_memory";
import { rawRows, rawStore } from "./test_support";

const A = "kalux:acct:v1:" + "a".repeat(32);
const B = "kalux:acct:v1:" + "b".repeat(32);
const C = "kalux:acct:v1:" + "c".repeat(32);
const ROW_1 = "1".repeat(32);
const ROW_2 = "2".repeat(32);

const filled = (length: number, value: number) => new Uint8Array(length).fill(value);
const row = (name: string, nonce: number, data = nonce): BlobRow => ({ row: name, v: 1, nonce: filled(12, nonce), data: filled(24, data) });
const nonce64 = (value: number) => toBase64(filled(12, value));

function record(id: string, rev = 0): AccountRecord {
  const wrapped = { nonce: toBase64(filled(12, 9)), data: toBase64(filled(48, 9)) };
  return { format: "kalux-vault", version: 1, id, rev, slots: { passphrase: { kdf: { name: "PBKDF2-SHA256", iterations: 1000, salt: toBase64(filled(16, 9)) }, wrapped } } };
}

/** A key of the kind a session holds: AES-256-GCM, not extractable. */
const sessionKeyLike = () => crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

const sorted = (rows: unknown[]) => (rows as BlobRow[]).map((r) => `${r.row}:${r.nonce[0]}:${r.data[0]}`).sort();

const stores: [string, () => VaultStore][] = [
  ["MemoryStore", () => new MemoryStore()],
  ["IndexedDbStore", () => new IndexedDbStore(new IDBFactory())],
];

describe.each(stores)("%s keeps the store contract", (_name, make) => {
  it("has nothing to begin with", async () => {
    const store = make();
    expect(await store.getAccount(A)).toBeNull();
    expect(await store.snapshot(A)).toBeNull();
    expect(await store.getRows(A, ["head", ROW_1])).toEqual([null, null]);
    expect(await store.loadRemembered()).toBeNull();
    expect(await store.markRememberedSeen(5)).toBe(false);
    await store.clearRemembered();
    await store.removeAccount(A);
  });

  it("creates an account with its head once, and refuses a second with the same id", async () => {
    const store = make();
    expect(await store.createAccount(record(A), row("head", 1))).toEqual([]);
    expect(await store.createAccount(record(A, 7), row("head", 2))).toEqual([A]);
    expect(await store.getAccount(A)).toEqual(record(A));
    expect(sorted((await store.snapshot(A))!.rows)).toEqual(["head:1:1"]);
    expect(await store.createAccount(record(B), row("head", 3))).toEqual([]);
    expect(sorted((await store.snapshot(B))!.rows)).toEqual(["head:3:3"]);
  });

  it("refuses a new account while any of the ids it must not share a username with is taken, in the same step", async () => {
    const store = make();
    await store.createAccount(record(B), row("head", 1));
    expect(await store.createAccount(record(A), row("head", 2), [B, C])).toEqual([B]);
    expect(await store.getAccount(A)).toBeNull();
    expect(await store.getRows(A, ["head"])).toEqual([null]);
    await store.createAccount(record(C), row("head", 3));
    expect(await store.createAccount(record(A), row("head", 2), [B, C])).toEqual([B, C]);
    await store.removeAccount(B);
    await store.removeAccount(C);
    expect(await store.createAccount(record(A), row("head", 2), [B, C])).toEqual([]);
    // Its own id is always looked for, and named first.
    expect(await store.createAccount(record(A), row("head", 4), [B])).toEqual([A]);
    await store.createAccount(record(B), row("head", 5), []);
    expect(await store.createAccount(record(A), row("head", 4), [B])).toEqual([A, B]);
    expect(sorted((await store.snapshot(A))!.rows)).toEqual(["head:2:2"]);
  });

  it("lets one of two accounts that rule each other out through, when both are made at once", async () => {
    for (let round = 0; round < 5; round++) {
      const store = make();
      const made = await Promise.all([store.createAccount(record(A), row("head", 1), [B]), store.createAccount(record(B), row("head", 2), [A])]);
      expect(made.filter((stopped) => stopped.length === 0)).toHaveLength(1);
      expect([await store.getAccount(A), await store.getAccount(B)].filter((found) => found !== null)).toHaveLength(1);
    }
  });

  it("replaces the account record only at the revision asked for", async () => {
    const store = make();
    await store.createAccount(record(A), row("head", 1));
    expect(await store.putAccount(record(A, 1), 0)).toBe(true);
    expect(await store.putAccount(record(A, 1), 0)).toBe(false);
    expect(await store.putAccount(record(A, 5), 3)).toBe(false);
    expect(storedRev(await store.getAccount(A))).toBe(1);
    // No account: nothing to replace, and nothing is made.
    expect(await store.putAccount(record(B, 1), 0)).toBe(false);
    expect(await store.getAccount(B)).toBeNull();
  });

  it("lets one of two racing record changes through", async () => {
    const store = make();
    await store.createAccount(record(A), row("head", 1));
    const results = await Promise.all([store.putAccount(record(A, 1), 0), store.putAccount(record(A, 1), 0), store.putAccount(record(A, 1), 0)]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("commits puts and deletes together when the head is the one named, and nothing otherwise", async () => {
    const store = make();
    await store.createAccount(record(A), row("head", 1));
    expect(await store.commit(A, nonce64(1), [row(ROW_1, 10), row(ROW_2, 20), row("head", 2)], [])).toBe(true);
    expect(sorted((await store.snapshot(A))!.rows)).toEqual([`${ROW_1}:10:10`, `${ROW_2}:20:20`, "head:2:2"]);

    // The head has moved on from nonce 1: a write that still names it stores nothing.
    expect(await store.commit(A, nonce64(1), [row(ROW_1, 11), row("head", 3)], [ROW_2])).toBe(false);
    expect(sorted((await store.snapshot(A))!.rows)).toEqual([`${ROW_1}:10:10`, `${ROW_2}:20:20`, "head:2:2"]);

    expect(await store.commit(A, nonce64(2), [row(ROW_1, 11), row("head", 3)], [ROW_2])).toBe(true);
    expect(sorted((await store.snapshot(A))!.rows)).toEqual([`${ROW_1}:11:11`, "head:3:3"]);
    expect((await store.getRows(A, [ROW_2, "head", ROW_1])).map((r) => (r as BlobRow | null)?.nonce[0] ?? null)).toEqual([null, 3, 11]);
  });

  it("refuses a commit to an account with no head, and keeps accounts apart", async () => {
    const store = make();
    expect(await store.commit(A, nonce64(1), [row("head", 2)], [])).toBe(false);
    await store.createAccount(record(A), row("head", 1));
    await store.createAccount(record(B), row("head", 1));
    expect(await store.commit(A, nonce64(1), [row(ROW_1, 10), row("head", 2)], [])).toBe(true);
    expect(sorted((await store.snapshot(B))!.rows)).toEqual(["head:1:1"]);
    expect(await store.getRows(B, [ROW_1])).toEqual([null]);
  });

  it("lets one of two racing commits from the same head through", async () => {
    const store = make();
    await store.createAccount(record(A), row("head", 1));
    const results = await Promise.all([
      store.commit(A, nonce64(1), [row(ROW_1, 10), row("head", 2)], []),
      store.commit(A, nonce64(1), [row(ROW_2, 20), row("head", 3)], []),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await store.snapshot(A))!.rows).toHaveLength(2);
  });

  it("hands out copies: changing what was read or written does not change what is stored", async () => {
    const store = make();
    const head = row("head", 1);
    await store.createAccount(record(A), head);
    head.data.fill(99);
    const [first] = (await store.getRows(A, ["head"])) as BlobRow[];
    expect(first!.data[0]).toBe(1);
    first!.data.fill(77);
    expect(((await store.getRows(A, ["head"])) as BlobRow[])[0]!.data[0]).toBe(1);
  });

  it("puts a whole account in place of the one there, leaving none of the old rows", async () => {
    const store = make();
    await store.createAccount(record(A), row("head", 1));
    await store.commit(A, nonce64(1), [row(ROW_1, 10), row("head", 2)], []);
    await store.createAccount(record(B), row("head", 1));
    await store.replaceAccount(record(A, 4), [row("head", 30), row(ROW_2, 31)]);
    expect(storedRev(await store.getAccount(A))).toBe(4);
    expect(sorted((await store.snapshot(A))!.rows)).toEqual([`${ROW_2}:31:31`, "head:30:30"]);
    expect(sorted((await store.snapshot(B))!.rows)).toEqual(["head:1:1"]);
    // And where there was no account, it makes one.
    const fresh = make();
    expect(await fresh.replaceAccount(record(A, 2), [row("head", 5)])).toEqual([]);
    expect(sorted((await fresh.snapshot(A))!.rows)).toEqual(["head:5:5"]);
  });

  it("puts nothing in place while an id it was told to look for is taken", async () => {
    const store = make();
    await store.createAccount(record(A), row("head", 1));
    await store.createAccount(record(B), row("head", 1));
    expect(await store.replaceAccount(record(A, 4), [row("head", 30), row(ROW_2, 31)], [C, B])).toEqual([B]);
    expect(storedRev(await store.getAccount(A))).toBe(0);
    expect(sorted((await store.snapshot(A))!.rows)).toEqual(["head:1:1"]);
    // Its own id among them means "only if no account is here yet".
    expect(await store.replaceAccount(record(A, 4), [row("head", 30)], [A])).toEqual([A]);
    expect(await store.replaceAccount(record(C, 4), [row("head", 30)], [C])).toEqual([]);
    expect(sorted((await store.snapshot(C))!.rows)).toEqual(["head:30:30"]);
    expect(await store.replaceAccount(record(A, 5), [row("head", 40)], [])).toEqual([]);
    expect(sorted((await store.snapshot(A))!.rows)).toEqual(["head:40:40"]);
  });

  it("removes an account with its rows and its remembered session, and nobody else's", async () => {
    const store = make();
    const key = await sessionKeyLike();
    await store.createAccount(record(A), row("head", 1));
    await store.createAccount(record(B), row("head", 1));
    await store.saveRemembered({ vaultId: B, key, loginAt: 100, expiresAt: 200, seenAt: 100 });
    await store.removeAccount(A);
    expect(await store.getAccount(A)).toBeNull();
    expect(await store.getRows(A, ["head"])).toEqual([null]);
    expect((await store.loadRemembered())?.vaultId).toBe(B);
    await store.removeAccount(B);
    expect(await store.loadRemembered()).toBeNull();
    expect(await store.markRememberedSeen(150)).toBe(false);
    // A new account under the same id starts clean.
    expect(await store.createAccount(record(A), row("head", 8))).toEqual([]);
    expect(sorted((await store.snapshot(A))!.rows)).toEqual(["head:8:8"]);
  });

  it("removes an account on a condition only when a record is there and the condition says yes to it", async () => {
    const store = make();
    const key = await sessionKeyLike();
    await store.createAccount(record(A, 3), row("head", 1));
    await store.saveRemembered({ vaultId: A, key, loginAt: 100, expiresAt: 200, seenAt: 100 });
    const seen: unknown[] = [];
    expect(await store.removeAccount(A, (account) => (seen.push(account), false))).toBe(false);
    expect(seen).toEqual([record(A, 3)]);
    expect(storedRev(await store.getAccount(A))).toBe(3);
    expect(sorted((await store.snapshot(A))!.rows)).toEqual(["head:1:1"]);
    expect((await store.loadRemembered())?.vaultId).toBe(A);
    // No record: the condition is not asked, and nothing is removed.
    expect(await store.removeAccount(B, () => true)).toBe(false);
    expect(await store.removeAccount(A, () => true)).toBe(true);
    expect(await store.getAccount(A)).toBeNull();
    expect(await store.getRows(A, ["head"])).toEqual([null]);
    expect(await store.loadRemembered()).toBeNull();
    // Without a condition it always removes, and says so.
    expect(await store.removeAccount(A)).toBe(true);
  });

  it("keeps one remembered session, whose last-used time only moves forward", async () => {
    const store = make();
    const key = await sessionKeyLike();
    await store.saveRemembered({ vaultId: A, key, loginAt: 100, expiresAt: 200, seenAt: 110 });
    const kept = await store.loadRemembered();
    expect(kept).toMatchObject({ vaultId: A, loginAt: 100, expiresAt: 200, seenAt: 110 });
    expect(kept!.key.extractable).toBe(false);
    expect(await store.markRememberedSeen(150)).toBe(true);
    expect(await store.markRememberedSeen(120)).toBe(true);
    expect((await store.loadRemembered())!.seenAt).toBe(150);

    // Another session takes its place, with its own time; one saved without a time has none.
    await store.saveRemembered({ vaultId: B, key, loginAt: 300, expiresAt: 400, seenAt: 300 });
    expect(await store.loadRemembered()).toMatchObject({ vaultId: B, seenAt: 300 });
    await store.saveRemembered({ vaultId: B, key, loginAt: 300, expiresAt: 400 });
    expect((await store.loadRemembered())!.seenAt).toBeUndefined();

    await store.clearRemembered();
    expect(await store.loadRemembered()).toBeNull();
    expect(await store.markRememberedSeen(500)).toBe(false);
    expect(await store.loadRemembered()).toBeNull();
  });
});

describe("the store helpers", () => {
  it("laterSeen takes the later time and ignores what is not a time", () => {
    expect(laterSeen(1, 2)).toBe(2);
    expect(laterSeen(3, undefined)).toBe(3);
    expect(laterSeen("9", Number.NaN)).toBeUndefined();
    expect(laterSeen(Number.POSITIVE_INFINITY, 4)).toBe(4);
  });

  it("storedRev reads a revision or nothing", () => {
    expect(storedRev({ rev: 3 })).toBe(3);
    expect(storedRev({ rev: "3" })).toBeNull();
    expect(storedRev(null)).toBeNull();
    expect(storedRev(undefined)).toBeNull();
  });
});

describe("the store in IndexedDB", () => {
  it("uses one database, named kalux, with three object stores, and opens it only when first used", async () => {
    const factory = new IDBFactory();
    const store = new IndexedDbStore(factory);
    expect(await factory.databases()).toEqual([]);
    await store.createAccount(record(A), row("head", 1));
    expect(DB_NAME).toBe("kalux");
    expect(await factory.databases()).toEqual([{ name: "kalux", version: 1 }]);
    const names = [...new Set((await rawRows(factory)).map((r) => r.store))];
    expect(names).toEqual(["accounts", "blobs"]);
    await store.saveRemembered({ vaultId: A, key: await sessionKeyLike(), loginAt: 1, expiresAt: 2, seenAt: 1 });
    expect((await rawStore(factory, "session")).map((r) => r.key)).toEqual(["current", "seen"]);
  });

  it("keeps rows as bytes under the account's id, and nothing else in a row", async () => {
    const factory = new IDBFactory();
    const store = new IndexedDbStore(factory);
    await store.createAccount(record(A), row("head", 1));
    await store.commit(A, nonce64(1), [row(ROW_1, 10), row("head", 2)], []);
    const blobs = await rawStore(factory, "blobs");
    expect(blobs.map((r) => r.key)).toEqual([`${A}/${ROW_1}`, `${A}/head`]);
    for (const blob of blobs) {
      expect(Object.keys(blob.value).sort()).toEqual(["data", "key", "nonce", "row", "v", "vaultId"]);
      expect(blob.value.nonce).toBeInstanceOf(Uint8Array);
      expect(blob.value.data).toBeInstanceOf(Uint8Array);
    }
  });

  it("stores nothing of a write that fails part way", async () => {
    const factory = new IDBFactory();
    const store = new IndexedDbStore(factory);
    await store.createAccount(record(A), row("head", 1));
    // The second row cannot be stored (a function cannot be cloned), so the first must not be either.
    const bad = { ...row(ROW_2, 20), data: (() => 0) as unknown as BlobRow["data"] };
    await expect(store.commit(A, nonce64(1), [row(ROW_1, 10), bad, row("head", 2)], [])).rejects.toBeDefined();
    expect(sorted((await store.snapshot(A))!.rows)).toEqual(["head:1:1"]);
    await expect(store.replaceAccount(record(A, 3), [row("head", 5), bad])).rejects.toBeDefined();
    expect(storedRev(await store.getAccount(A))).toBe(0);
    expect(sorted((await store.snapshot(A))!.rows)).toEqual(["head:1:1"]);
    // The store still works afterwards.
    expect(await store.commit(A, nonce64(1), [row(ROW_1, 10), row("head", 2)], [])).toBe(true);
  });

  it("is shared by every connection on the device: a second one sees the first one's writes at once", async () => {
    const factory = new IDBFactory();
    const one = new IndexedDbStore(factory);
    const two = new IndexedDbStore(factory);
    await one.createAccount(record(A), row("head", 1));
    expect(await two.createAccount(record(A), row("head", 2))).toEqual([A]);
    expect(await two.commit(A, nonce64(1), [row("head", 3)], [])).toBe(true);
    expect(await one.commit(A, nonce64(1), [row("head", 4)], [])).toBe(false);
    expect(sorted((await one.snapshot(A))!.rows)).toEqual(["head:3:3"]);
  });

  it("clears rows left under an id before a new account takes it", async () => {
    const factory = new IDBFactory();
    const store = new IndexedDbStore(factory);
    await store.createAccount(record(A), row("head", 1));
    await store.commit(A, nonce64(1), [row(ROW_1, 10), row("head", 2)], []);
    // The account record goes missing while its rows stay (a half-cleared browser profile).
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = factory.open("kalux");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    await new Promise<void>((resolve) => {
      const tx = db.transaction(["accounts"], "readwrite");
      tx.objectStore("accounts").delete(A);
      tx.oncomplete = () => resolve();
    });
    db.close();
    expect(await store.createAccount(record(A), row("head", 7))).toEqual([]);
    expect(sorted((await store.snapshot(A))!.rows)).toEqual(["head:7:7"]);
  });

  it("reports a browser that will not open the database, and tries again next time", async () => {
    let broken = true;
    const real = new IDBFactory();
    const factory = { open: (...args: Parameters<IDBFactory["open"]>) => { if (broken) throw new Error("storage is switched off"); return real.open(...args); } } as unknown as IDBFactory;
    const store = new IndexedDbStore(factory);
    await expect(store.getAccount(A)).rejects.toThrow("storage is switched off");
    broken = false;
    expect(await store.getAccount(A)).toBeNull();
  });
});
