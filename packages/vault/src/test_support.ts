// Shared by this package's tests only; nothing in the app imports it and index.ts does not
// export it. A pretend device is a fake IndexedDB of its own, a clock that only moves when told
// to, and few enough key-derivation rounds that a test run stays quick. The fewer rounds come
// from a context made here: the public vaultContext has no way to ask for them.

import { IDBFactory } from "fake-indexeddb";
import type { Credentials } from "./accounts";
import { createAccount } from "./accounts";
import { type VaultContext, contextWithTestRounds } from "./context";
import { DB_NAME } from "./format";
import { createSerialiser } from "./locks";
import type { VaultSession } from "./session";
import type { VaultStore } from "./store";
import { IndexedDbStore } from "./store_indexeddb";

export const TEST_ITERATIONS = 1000;
export const START = Date.UTC(2026, 11, 3, 9, 0, 0);

export const ALICE: Credentials = { username: "alice", role: "worker", passphrase: "copper lantern river ninth" };
export const BOB: Credentials = { username: "bob", role: "worker", passphrase: "velvet anchor museum thirty" };

export type Clock = { now: () => number; advance: (ms: number) => void; set: (ms: number) => void };

export function makeClock(start: number = START): Clock {
  let time = start;
  return {
    now: () => time,
    advance: (ms) => {
      time += ms;
    },
    set: (ms) => {
      time = ms;
    },
  };
}

export type Device = { factory: IDBFactory; store: IndexedDbStore; ctx: VaultContext; clock: Clock };

/** A device with nothing on it. */
export function makeDevice(clock: Clock = makeClock()): Device {
  const factory = new IDBFactory();
  const store = new IndexedDbStore(factory);
  return { factory, store, clock, ctx: contextOn(store, clock) };
}

/** A context on a store: a tab. Each has a write queue of its own and no locks shared with other tabs. */
export function contextOn(store: VaultStore, clock: Clock = makeClock(), iterations: number = TEST_ITERATIONS): VaultContext {
  return contextWithTestRounds({ store, now: clock.now, serialise: createSerialiser(undefined) }, iterations);
}

/** Another tab on the same device: the same database through a connection of its own. */
export function anotherTab(device: Device): VaultContext {
  return contextOn(new IndexedDbStore(device.factory), device.clock);
}

export async function mustCreate(ctx: VaultContext, credentials: Credentials = ALICE): Promise<VaultSession> {
  const made = await createAccount(ctx, credentials);
  if (!made.ok) throw new Error(`createAccount failed: ${made.reason}`);
  return made.session;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openRaw(factory: IDBFactory): Promise<IDBDatabase> {
  return request(factory.open(DB_NAME));
}

export type RawRow = { store: string; key: IDBValidKey; value: Record<string, unknown> };

/** Every row of every object store, read straight from the database, past this package's own code. */
export async function rawRows(factory: IDBFactory): Promise<RawRow[]> {
  const db = await openRaw(factory);
  try {
    const out: RawRow[] = [];
    for (const name of Array.from(db.objectStoreNames)) {
      const store = db.transaction([name], "readonly").objectStore(name);
      const [keys, values] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
      keys.forEach((key, i) => out.push({ store: name, key, value: values[i] as Record<string, unknown> }));
    }
    return out;
  } finally {
    db.close();
  }
}

/** Writes one row straight into the database, as someone with the device's storage in hand could. */
export async function rawPut(factory: IDBFactory, store: string, value: unknown): Promise<void> {
  const db = await openRaw(factory);
  try {
    const tx = db.transaction([store], "readwrite");
    tx.objectStore(store).put(value);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function rawDelete(factory: IDBFactory, store: string, key: IDBValidKey): Promise<void> {
  const db = await openRaw(factory);
  try {
    const tx = db.transaction([store], "readwrite");
    tx.objectStore(store).delete(key);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** The stored rows of one object store. */
export async function rawStore(factory: IDBFactory, store: string): Promise<RawRow[]> {
  return (await rawRows(factory)).filter((row) => row.store === store);
}

/** A copy of some bytes with one bit turned over. */
export function flipBit(bytes: Uint8Array, bit: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(bytes);
  out[bit >> 3] = out[bit >> 3]! ^ (1 << (bit & 7));
  return out;
}

/** Base64 text with one bit of its bytes turned over. */
export function flipBase64(text: string, bit: number): string {
  return Buffer.from(flipBit(Buffer.from(text, "base64"), bit)).toString("base64");
}
