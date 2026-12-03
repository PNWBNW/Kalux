// Reading and writing an open account: sealed collections, the head that ties them together,
// writes that do not lose each other, and what happens when storage is changed underneath.
import { IDBObjectStore } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { unlockAccount } from "./accounts";
import type { VaultContext } from "./context";
import { VaultError } from "./errors";
import { MAX_COLLECTIONS } from "./format";
import { type Head, nonceOf, openHead, sealHead } from "./head";
import { parseBlobRow } from "./record";
import { type VaultSession, WORK_DEADLINE_MS, sessionKey } from "./session";
import type { VaultStore } from "./store";
import { ALICE, BOB, type RawRow, anotherTab, contextOn, flipBit, makeDevice, mustCreate, rawDelete, rawPut, rawStore } from "./test_support";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function reopen(ctx: VaultContext, credentials = ALICE): Promise<VaultSession> {
  const opened = await unlockAccount(ctx, credentials);
  if (!opened.ok) throw new Error(`unlock failed: ${opened.reason}`);
  return opened.session;
}

type Blob = { key: string; vaultId: string; row: string; v: number; nonce: Uint8Array; data: Uint8Array };
const blobs = async (factory: Parameters<typeof rawStore>[0]): Promise<Blob[]> => (await rawStore(factory, "blobs")).map((r: RawRow) => r.value as unknown as Blob);
const collectionRows = async (factory: Parameters<typeof rawStore>[0], vaultId: string) => (await blobs(factory)).filter((b) => b.vaultId === vaultId && b.row !== "head");

describe("collections", () => {
  it("hold JSON values of every shape, and come back as fresh copies", async () => {
    const { ctx } = makeDevice();
    const session = await mustCreate(ctx);
    const values: unknown[] = [{ name: "Alice", tags: ["a", "b"], nested: { n: 1, ok: true, none: null } }, ["list", 2, false], "plain text", 42, null, true, "", [], {}];
    for (const [i, value] of values.entries()) {
      await session.write(`c${i}`, value);
      expect(await session.read(`c${i}`)).toEqual(value);
    }
    const first = (await session.read("c0")) as { tags: string[] };
    first.tags.push("changed in memory only");
    expect(((await session.read("c0")) as { tags: string[] }).tags).toEqual(["a", "b"]);
    expect(await session.read("never-written")).toBeUndefined();
    expect(await session.list()).toEqual(values.map((_, i) => `c${i}`).sort());
  });

  it("hold bytes, and tell the two kinds apart", async () => {
    const { ctx } = makeDevice();
    const session = await mustCreate(ctx);
    const bytes = crypto.getRandomValues(new Uint8Array(5000));
    await session.writeBytes("photo", bytes);
    await session.write("profile", { name: "Alice" });
    expect(await session.readBytes("photo")).toEqual(bytes);
    expect(await session.readBytes("nothing")).toBeUndefined();
    await expect(session.read("photo")).rejects.toMatchObject({ code: "WRONG_KIND" });
    await expect(session.readBytes("profile")).rejects.toMatchObject({ code: "WRONG_KIND" });
    // A collection may change kind when it is written again.
    await session.write("photo", "now text");
    expect(await session.read("photo")).toBe("now text");
  });

  it("hold large values and text in any script", async () => {
    const { ctx } = makeDevice();
    const session = await mustCreate(ctx);
    const big = { messages: Array.from({ length: 4000 }, (_, i) => ({ i, text: `message ${i} é中\u{1F332}` })) };
    await session.write("conversation", big);
    expect(await (await reopen(ctx)).read("conversation")).toEqual(big);
  });

  it("can be removed", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("drafts", ["one"]);
    await session.write("profile", { name: "Alice" });
    expect(await session.remove("drafts")).toBe(true);
    expect(await session.remove("drafts")).toBe(false);
    expect(await session.read("drafts")).toBeUndefined();
    expect(await session.list()).toEqual(["profile"]);
    expect(await collectionRows(factory, session.id)).toHaveLength(1);
    expect(await (await reopen(ctx)).list()).toEqual(["profile"]);
  });

  it("refuse names and values that cannot be stored", async () => {
    const { ctx } = makeDevice();
    const session = await mustCreate(ctx);
    for (const name of ["", "Profile", "has space", "a/b", "a:b", "a\nb", "-dash-first", "x".repeat(65), "head\u0000"]) {
      await expect(session.write(name, 1), name).rejects.toMatchObject({ code: "BAD_NAME" });
      await expect(session.read(name), name).rejects.toMatchObject({ code: "BAD_NAME" });
    }
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    for (const value of [undefined, () => 1, Symbol("s"), 10n, circular]) {
      await expect(session.write("profile", value)).rejects.toMatchObject({ code: "BAD_VALUE" });
    }
    await expect(session.writeBytes("photo", "text" as unknown as Uint8Array)).rejects.toMatchObject({ code: "BAD_VALUE" });
    expect(await session.list()).toEqual([]);
    // Names that every object already has are ordinary collection names here.
    for (const name of ["constructor", "tostring", "head", "0"]) {
      expect(await session.read(name)).toBeUndefined();
      await session.write(name, name);
      expect(await session.read(name)).toBe(name);
    }
  });

  it("stop at the most one account may hold, storing nothing of the write that goes over", async () => {
    const { ctx } = makeDevice();
    const session = await mustCreate(ctx);
    await session.transaction((tx) => {
      for (let i = 0; i < MAX_COLLECTIONS; i++) tx.write(`c${i}`, i);
    });
    expect(await session.list()).toHaveLength(MAX_COLLECTIONS);
    await expect(session.write("one-more", 1)).rejects.toMatchObject({ code: "TOO_MANY" });
    await session.write("c7", "an existing one can still change");
    const again = await reopen(ctx);
    expect(await again.list()).toHaveLength(MAX_COLLECTIONS);
    expect(await again.read("c7")).toBe("an existing one can still change");
    expect(await again.read("c2047")).toBe(2047);
  });
});

describe("what reaches storage", () => {
  it("is a fresh nonce and a different ciphertext every time, even for the same data", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    const seen: Blob[] = [];
    for (let i = 0; i < 5; i++) {
      await session.write("profile", { name: "Alice" });
      seen.push(...(await collectionRows(factory, session.id)));
    }
    expect(new Set(seen.map((b) => b.nonce.join(","))).size).toBe(5);
    expect(new Set(seen.map((b) => b.data.join(","))).size).toBe(5);
    expect(new Set(seen.map((b) => b.data.length)).size).toBe(1);
    expect(seen.every((b) => b.nonce.length === 12 && b.v === 1)).toBe(true);
    // The head is sealed again each time too.
    const heads = new Set<string>();
    for (let i = 0; i < 3; i++) {
      await session.write("profile", { name: "Alice" });
      heads.add((await blobs(factory)).find((b) => b.row === "head")!.nonce.join(","));
    }
    expect(heads.size).toBe(3);
  });

  it("is the same data sealed differently in two accounts", async () => {
    const { ctx, factory } = makeDevice();
    const alice = await mustCreate(ctx, ALICE);
    const bob = await mustCreate(ctx, BOB);
    await alice.write("profile", { same: "words" });
    await bob.write("profile", { same: "words" });
    const [a] = await collectionRows(factory, alice.id);
    const [b] = await collectionRows(factory, bob.id);
    expect(a!.data).not.toEqual(b!.data);
    expect(a!.row).not.toBe(b!.row);
  });

  it("keeps one row per collection under a random id, and writes only the collection that changed", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    await session.write("drafts", ["one"]);
    const before = await collectionRows(factory, session.id);
    expect(before).toHaveLength(2);
    for (const row of before) {
      expect(row.row).toMatch(/^[0-9a-f]{32}$/);
      expect(row.key).toBe(`${session.id}/${row.row}`);
    }
    await session.write("drafts", ["one", "two"]);
    const after = await collectionRows(factory, session.id);
    const changed = after.filter((row) => !before.some((old) => old.row === row.row && old.nonce.join() === row.nonce.join()));
    expect(changed).toHaveLength(1);
    expect(after.map((r) => r.row).sort()).toEqual(before.map((r) => r.row).sort());
  });
});

describe("a ciphertext moved or changed", () => {
  it("does not open when one collection's row is put in another's place", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    await session.write("drafts", ["one"]);
    const [first, second] = await collectionRows(factory, session.id);
    // Each row keeps its place and takes the other's nonce and ciphertext.
    await rawPut(factory, "blobs", { ...first, nonce: second!.nonce, data: second!.data });
    await rawPut(factory, "blobs", { ...second, nonce: first!.nonce, data: first!.data });
    for (const reader of [session, await reopen(ctx)]) {
      await expect(reader.read("profile")).rejects.toBeInstanceOf(VaultError);
      await expect(reader.read("drafts")).rejects.toBeInstanceOf(VaultError);
    }
  });

  it("does not open when a row is moved into another account", async () => {
    const { ctx, factory } = makeDevice();
    const alice = await mustCreate(ctx, ALICE);
    const bob = await mustCreate(ctx, BOB);
    await alice.write("profile", { name: "Alice" });
    await bob.write("profile", { name: "Bob" });
    const [fromAlice] = await collectionRows(factory, alice.id);
    const [inBob] = await collectionRows(factory, bob.id);
    await rawPut(factory, "blobs", { ...inBob, nonce: fromAlice!.nonce, data: fromAlice!.data });
    await expect(bob.read("profile")).rejects.toBeInstanceOf(VaultError);
    await expect((await reopen(ctx, BOB)).read("profile")).rejects.toBeInstanceOf(VaultError);
    // And a whole account's rows under another account's id open nothing there.
    const aliceHead = (await blobs(factory)).find((b) => b.vaultId === alice.id && b.row === "head")!;
    await rawPut(factory, "blobs", { ...aliceHead, vaultId: bob.id, key: `${bob.id}/head` });
    expect(await unlockAccount(ctx, BOB)).toEqual({ ok: false, reason: "DAMAGED" });
    expect(await alice.read("profile")).toEqual({ name: "Alice" });
  });

  it("does not open with any one bit of a collection's ciphertext or nonce turned over", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    const [row] = await collectionRows(factory, session.id);
    for (let bit = 0; bit < row!.data.length * 8; bit++) {
      await rawPut(factory, "blobs", { ...row, data: flipBit(row!.data, bit) });
      await expect(session.read("profile"), `data bit ${bit}`).rejects.toMatchObject({ code: "DAMAGED" });
    }
    for (let bit = 0; bit < row!.nonce.length * 8; bit++) {
      await rawPut(factory, "blobs", { ...row, nonce: flipBit(row!.nonce, bit) });
      await expect(session.read("profile"), `nonce bit ${bit}`).rejects.toBeInstanceOf(VaultError);
    }
    for (const broken of [{ ...row, v: 2 }, { ...row, data: row!.data.slice(0, 10) }, { ...row, nonce: "not bytes" }, { ...row, data: null }]) {
      await rawPut(factory, "blobs", broken);
      await expect(session.read("profile")).rejects.toBeInstanceOf(VaultError);
    }
    await rawPut(factory, "blobs", row);
    expect(await session.read("profile")).toEqual({ name: "Alice" });
  });

  it("does not open a head with any sampled bit turned over, for a session that has not seen it", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    const head = (await blobs(factory)).find((b) => b.row === "head")!;
    const bits = head.data.length * 8;
    for (const bit of [0, 1, 7, 8, bits >> 2, bits >> 1, bits - 129, bits - 128, bits - 1]) {
      await rawPut(factory, "blobs", { ...head, data: flipBit(head.data, bit) });
      expect(await unlockAccount(ctx, ALICE), `bit ${bit}`).toEqual({ ok: false, reason: "DAMAGED" });
    }
    for (let bit = 0; bit < 96; bit += 5) {
      await rawPut(factory, "blobs", { ...head, nonce: flipBit(head.nonce, bit) });
      expect(await unlockAccount(ctx, ALICE)).toEqual({ ok: false, reason: "DAMAGED" });
      // The open session sees a head it does not know and cannot open: it stops too.
      await expect(session.read("profile")).rejects.toMatchObject({ code: "DAMAGED" });
    }
    await rawPut(factory, "blobs", head);
    expect(await session.read("profile")).toEqual({ name: "Alice" });
  });
});

describe("rollback", () => {
  it("refuses a collection put back to an older ciphertext", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("balance", { owed: 100 });
    const [old] = await collectionRows(factory, session.id);
    await session.write("balance", { owed: 0 });
    await rawPut(factory, "blobs", old);
    await expect(session.read("balance")).rejects.toMatchObject({ code: "ROLLED_BACK" });
    await expect((await reopen(ctx)).read("balance")).rejects.toMatchObject({ code: "ROLLED_BACK" });
    // Other collections are untouched by it, and a new write of this one puts it right.
    await session.write("profile", { name: "Alice" });
    expect(await session.read("profile")).toEqual({ name: "Alice" });
    await session.write("balance", { owed: 0 });
    expect(await session.read("balance")).toEqual({ owed: 0 });
  });

  it("refuses a collection whose row was deleted", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    const [row] = await collectionRows(factory, session.id);
    await rawDelete(factory, "blobs", row!.key);
    await expect(session.read("profile")).rejects.toMatchObject({ code: "ROLLED_BACK" });
    await expect((await reopen(ctx)).read("profile")).rejects.toMatchObject({ code: "ROLLED_BACK" });
    expect(await session.list()).toEqual(["profile"]);
  });

  it("refuses the whole account put back to an older copy while a session is open", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("balance", { owed: 100 });
    const older = await blobs(factory);
    await session.write("balance", { owed: 0 });
    expect(await session.read("balance")).toEqual({ owed: 0 });

    // Every row of the account goes back to the older, consistent copy.
    for (const row of older) await rawPut(factory, "blobs", row);
    await expect(session.read("balance")).rejects.toMatchObject({ code: "ROLLED_BACK" });
    await expect(session.list()).rejects.toMatchObject({ code: "ROLLED_BACK" });
    await expect(session.write("balance", { owed: 50 })).rejects.toMatchObject({ code: "ROLLED_BACK" });
    await expect(session.update<{ owed: number }>("balance", (b) => ({ owed: (b?.owed ?? 0) + 1 }))).rejects.toMatchObject({ code: "ROLLED_BACK" });
    // Nothing was written over the older copy by the refused writes.
    expect(await blobs(factory)).toEqual(older);
  });

  it("refuses another state of the account with the same count as the one the session has seen", async () => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx);
    await session.write("balance", { owed: 100 });
    const older = await blobs(device.factory);
    await session.write("balance", { owed: 0 }); // the count the session has now seen

    // The account goes back to the older copy and is written once from there: as many writes
    // as the session saw, and another account all the same.
    for (const row of older) await rawPut(device.factory, "blobs", row);
    const other = await reopen(anotherTab(device));
    await other.write("balance", { owed: 55 });
    expect(await other.read("balance")).toEqual({ owed: 55 });

    await expect(session.read("balance")).rejects.toMatchObject({ code: "ROLLED_BACK" });
    await expect(session.list()).rejects.toMatchObject({ code: "ROLLED_BACK" });
    await expect(session.write("balance", { owed: 1 })).rejects.toMatchObject({ code: "ROLLED_BACK" });
    expect(await other.read("balance")).toEqual({ owed: 55 });
    // One write more and the count is ahead: the session cannot tell that from another tab's write, and follows it.
    await other.write("balance", { owed: 56 });
    expect(await session.read("balance")).toEqual({ owed: 56 });
  });

  it("is NOT noticed when the whole account is put back while nothing is open: the stated limit", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("balance", { owed: 100 });
    const older = await blobs(factory);
    await session.write("balance", { owed: 0 });
    session.lock();
    for (const row of older) await rawPut(factory, "blobs", row);
    // A fresh unlock has nothing to compare against: the older copy opens as if it were current.
    expect(await (await reopen(ctx)).read("balance")).toEqual({ owed: 100 });
  });

  it("does not mistake its own writes, or another tab's, for a rollback", async () => {
    const device = makeDevice();
    const here = await mustCreate(device.ctx);
    const there = await reopen(anotherTab(device));
    for (let i = 0; i < 6; i++) {
      await (i % 2 ? here : there).write("counter", i);
      expect(await here.read("counter")).toBe(i);
      expect(await there.read("counter")).toBe(i);
    }
    // Many reads at once while writes land: none of them sees a head as older than one it knows.
    const work: Promise<unknown>[] = [];
    for (let i = 0; i < 20; i++) {
      work.push(here.write("counter", 100 + i), there.read("counter"), here.read("counter"), there.list());
    }
    await Promise.all(work);
    expect(await there.read("counter")).toBe(119);
  });
});

describe("writes that race", () => {
  it("lose nothing in one session", async () => {
    const { ctx } = makeDevice();
    const session = await mustCreate(ctx);
    await Promise.all(Array.from({ length: 30 }, () => session.update<number>("counter", (n) => (n ?? 0) + 1)));
    expect(await session.read("counter")).toBe(30);

    await Promise.all(Array.from({ length: 30 }, (_, i) => session.update<number[]>("list", (items) => [...(items ?? []), i])));
    expect(((await session.read("list")) as number[]).slice().sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i));
  });

  it("lose nothing across two tabs that share no lock", async () => {
    const device = makeDevice();
    const here = await mustCreate(device.ctx);
    const there = await reopen(anotherTab(device));
    const append = (session: VaultSession, item: string) => session.update<string[]>("messages", (items) => [...(items ?? []), item]);
    await Promise.all([...Array.from({ length: 8 }, (_, i) => append(here, `here ${i}`)), ...Array.from({ length: 8 }, (_, i) => append(there, `there ${i}`))]);
    const stored = (await (await reopen(anotherTab(device))).read("messages")) as string[];
    expect(stored).toHaveLength(16);
    expect(new Set(stored).size).toBe(16);
    // Each tab's own messages are in the order it wrote them.
    expect(stored.filter((m) => m.startsWith("here"))).toEqual(Array.from({ length: 8 }, (_, i) => `here ${i}`));
    expect(stored.filter((m) => m.startsWith("there"))).toEqual(Array.from({ length: 8 }, (_, i) => `there ${i}`));
  });

  it("keep both of two tabs' writes to different collections", async () => {
    const device = makeDevice();
    const here = await mustCreate(device.ctx);
    const there = await reopen(anotherTab(device));
    await Promise.all([here.write("profile", { name: "Alice" }), there.write("drafts", ["one"]), here.write("settings", { dark: true }), there.write("notes", "n")]);
    const fresh = await reopen(anotherTab(device));
    expect(await fresh.list()).toEqual(["drafts", "notes", "profile", "settings"]);
    expect(await fresh.read("profile")).toEqual({ name: "Alice" });
    expect(await fresh.read("drafts")).toEqual(["one"]);
  });

  it("give up with BUSY, storing nothing, when another writer wins every time", async () => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx);
    await session.write("profile", "before");
    const other = await reopen(anotherTab(device));
    // A store whose every compare-and-write finds that the other tab has just written.
    const store = new Proxy(device.store, {
      get(target, property) {
        if (property !== "commit") return Reflect.get(target, property, target).bind?.(target) ?? Reflect.get(target, property, target);
        return async (...args: Parameters<VaultStore["commit"]>) => {
          await other.update<number>("noise", (n) => (n ?? 0) + 1);
          return target.commit(...args);
        };
      },
    }) as VaultStore;
    const contended = await reopen(contextOn(store, device.clock));
    await expect(contended.write("profile", "after")).rejects.toMatchObject({ code: "BUSY" });
    expect(await session.read("profile")).toBe("before");
    expect(await session.read("noise")).toBe(16);
  });
});

describe("a write that fails part way", () => {
  it("leaves the old value readable, in this session and after reopening", async () => {
    const device = makeDevice();
    let failing = false;
    const store = new Proxy(device.store, {
      get(target, property) {
        const value = Reflect.get(target, property, target) as unknown;
        if (property === "commit") {
          return async (...args: Parameters<VaultStore["commit"]>) => {
            if (failing) throw new Error("the disk is full");
            return target.commit(...args);
          };
        }
        return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
    }) as VaultStore;
    const ctx = contextOn(store, device.clock);
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    await session.write("drafts", ["one"]);

    failing = true;
    await expect(session.write("profile", { name: "lost" })).rejects.toThrow("the disk is full");
    await expect(
      session.transaction((tx) => {
        tx.write("profile", { name: "lost" });
        tx.remove("drafts");
        tx.write("new", 1);
      }),
    ).rejects.toThrow("the disk is full");
    expect(await session.read("profile")).toEqual({ name: "Alice" });
    expect(await session.read("drafts")).toEqual(["one"]);
    expect(await session.list()).toEqual(["drafts", "profile"]);

    failing = false;
    const fresh = await reopen(device.ctx);
    expect(await fresh.read("profile")).toEqual({ name: "Alice" });
    expect(await fresh.list()).toEqual(["drafts", "profile"]);
    // The session carries on from where it was.
    await session.write("profile", { name: "Alice", city: "Leeds" });
    expect(await fresh.read("profile")).toEqual({ name: "Alice", city: "Leeds" });
  });
});

describe("a write the browser's storage refuses part way", () => {
  it("leaves storage exactly as it was: the rows already put in that transaction are not kept", async () => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx);
    await session.write("profile", { name: "Alice" });
    await session.write("drafts", ["one"]);
    const before = await blobs(device.factory);

    // The write below stores three collections and the head, after one delete. The third row is refused
    // inside the IndexedDB transaction, as a full disk would refuse it, after two rows have gone in.
    const real = IDBObjectStore.prototype.put;
    let puts = 0;
    const put = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
      puts += 1;
      if (puts === 3) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      return real.apply(this, args);
    });
    const write = session.transaction((tx) => {
      tx.write("profile", { name: "lost" });
      tx.write("new-one", 1);
      tx.write("new-two", 2);
      tx.remove("drafts");
    });
    await expect(write).rejects.toMatchObject({ name: "QuotaExceededError" });
    expect(puts).toBe(3);
    put.mockRestore();

    expect(await blobs(device.factory)).toEqual(before);
    expect(await session.read("profile")).toEqual({ name: "Alice" });
    expect(await session.read("drafts")).toEqual(["one"]);
    expect(await session.list()).toEqual(["drafts", "profile"]);
    const fresh = await reopen(anotherTab(device));
    expect(await fresh.list()).toEqual(["drafts", "profile"]);
    // The session carries on, and the same write now goes through whole.
    await session.transaction((tx) => {
      tx.write("profile", { name: "kept" });
      tx.write("new-one", 1);
      tx.write("new-two", 2);
      tx.remove("drafts");
    });
    expect(await fresh.list()).toEqual(["new-one", "new-two", "profile"]);
    expect(await fresh.read("profile")).toEqual({ name: "kept" });
  });
});

describe("a head that names one row for two collections", () => {
  it("is not a head: one row cannot be two collections", async () => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx);
    await session.write("profile", { name: "Alice" });
    await session.write("drafts", ["one"]);
    const key = sessionKey(session);
    const [stored] = (await blobs(device.factory)).filter((b) => b.row === "head");
    const headRow = parseBlobRow(stored)!;
    const head = (await openHead(key, session.id, headRow))!;
    expect([...head.collections.keys()].sort()).toEqual(["drafts", "profile"]);

    // Sealed with the account's own key, so only its shape can refuse it.
    const profile = head.collections.get("profile")!;
    const twice: Head = { ...head, seq: head.seq + 1, collections: new Map([...head.collections, ["drafts", { ...profile }]]) };
    const sealed = await sealHead(key, session.id, twice);
    expect(await openHead(key, session.id, sealed)).toBeNull();
    // The same head with each collection in a row of its own opens.
    const fine = await sealHead(key, session.id, { ...head, seq: head.seq + 1 });
    expect((await openHead(key, session.id, fine))?.seq).toBe(head.seq + 1);

    await rawPut(device.factory, "blobs", { ...stored!, nonce: sealed.nonce, data: sealed.data });
    expect(nonceOf(sealed)).not.toBe(nonceOf(headRow));
    await expect(session.read("drafts")).rejects.toMatchObject({ code: "DAMAGED" });
    expect(await unlockAccount(device.ctx, ALICE)).toEqual({ ok: false, reason: "DAMAGED" });
  });
});

describe("work that never finishes", () => {
  it("is given up after the deadline, so one stuck transaction does not hold every later write", async () => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx);
    await session.write("profile", { name: "Alice" });
    const before = await blobs(device.factory);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    // The mistake the README warns of: work that waits on the session's own write, which waits on this transaction.
    let inner: Promise<void> | undefined;
    let outcome = "pending";
    const stuck = session
      .transaction(async (tx) => {
        tx.write("in-the-transaction", 1);
        inner = session.write("after-it", 2);
        await inner;
      })
      .then(
        () => (outcome = "stored"),
        (error: VaultError) => (outcome = error.code),
      );
    while (vi.getTimerCount() === 0) await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(WORK_DEADLINE_MS - 1);
    expect(outcome).toBe("pending");
    expect(await blobs(device.factory)).toEqual(before);
    await vi.advanceTimersByTimeAsync(1);
    await stuck;
    expect(outcome).toBe("TIMED_OUT");
    vi.useRealTimers();

    // Nothing of the transaction was stored. The write it waited on was a write of its own, and went ahead after it.
    await inner;
    expect(await session.list()).toEqual(["after-it", "profile"]);
    expect(await session.read("after-it")).toBe(2);
    await session.write("profile", { name: "Alice", city: "Leeds" });
    expect(await (await reopen(anotherTab(device))).read("profile")).toEqual({ name: "Alice", city: "Leeds" });
  });

  it("is not what an ordinary transaction meets: its timer is cleared when the work ends", async () => {
    const { ctx } = makeDevice();
    const session = await mustCreate(ctx);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await session.write("profile", 1);
    await expect(session.transaction(() => Promise.reject(new Error("the work failed")))).rejects.toThrow("the work failed");
    await expect(
      session.transaction(() => {
        throw new Error("the work threw");
      }),
    ).rejects.toThrow("the work threw");
    expect(vi.getTimerCount()).toBe(0);
    expect(WORK_DEADLINE_MS).toBe(30_000);
  });
});

describe("transactions", () => {
  it("store several collections together, and see their own writes", async () => {
    const { ctx } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("drafts", ["a draft"]);
    const moved = await session.transaction(async (tx) => {
      const drafts = (await tx.read<string[]>("drafts")) ?? [];
      tx.write("sent", drafts);
      tx.remove("drafts");
      tx.writeBytes("receipt", new Uint8Array([9, 9]));
      expect(await tx.read("sent")).toEqual(["a draft"]);
      expect(await tx.read("drafts")).toBeUndefined();
      expect(await tx.readBytes("receipt")).toEqual(new Uint8Array([9, 9]));
      expect(tx.list()).toEqual(["receipt", "sent"]);
      return drafts.length;
    });
    expect(moved).toBe(1);
    expect(await session.list()).toEqual(["receipt", "sent"]);
    expect(await session.read("sent")).toEqual(["a draft"]);
  });

  it("store nothing when the work throws", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    const before = await blobs(factory);
    await expect(
      session.transaction((tx) => {
        tx.write("profile", { name: "changed" });
        tx.write("extra", 1);
        throw new Error("changed my mind");
      }),
    ).rejects.toThrow("changed my mind");
    expect(await blobs(factory)).toEqual(before);
    expect(await session.read("profile")).toEqual({ name: "Alice" });
  });

  it("write nothing, not even a new head, when nothing changed", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    const before = await blobs(factory);
    expect(await session.transaction(async (tx) => tx.read("profile"))).toEqual({ name: "Alice" });
    expect(await session.remove("not-there")).toBe(false);
    expect(await blobs(factory)).toEqual(before);
  });

  it("cannot be used once they have ended", async () => {
    const { ctx } = makeDevice();
    const session = await mustCreate(ctx);
    let kept: Parameters<Parameters<VaultSession["transaction"]>[0]>[0] | undefined;
    await session.transaction((tx) => {
      kept = tx;
    });
    expect(() => kept!.write("late", 1)).toThrow();
    await expect(kept!.read("late")).rejects.toThrow();
    expect(await session.list()).toEqual([]);
  });

  it("a session locked while a write is under way stores nothing", async () => {
    const { ctx } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", "before");
    const pending = session.transaction(async (tx) => {
      tx.write("profile", "after");
      session.lock();
    });
    await expect(pending).rejects.toMatchObject({ code: "LOCKED" });
    expect(await (await reopen(ctx)).read("profile")).toBe("before");
  });
});
