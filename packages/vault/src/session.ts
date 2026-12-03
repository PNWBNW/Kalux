// An unlocked account: the only way to read or write its data.
//
// The session holds the data key in memory, as a CryptoKey that cannot be exported, until
// `lock()` drops it. The account's data is a set of named collections, each sealed on its own
// and tied together by the head (head.ts).
//
// Reading: the head is read first and checked, then the collection's row, which must be the one
// ciphertext the head names.
//
// Writing: every write is a transaction. Under the account's lock it reads the head, runs the
// caller's function over the current values, seals what changed and a new head, and stores them
// in one step that the store refuses if the head moved meanwhile. A refused write starts again
// from the new head, so two writes that race both land and neither undoes the other.

import { type Bytes, fromUtf8, randomBytes, toHex, utf8 } from "./bytes";
import type { Role } from "./account_id";
import type { VaultContext } from "./context";
import { VaultError } from "./errors";
import { FORMAT_VERSION, HEAD_ROW, MAX_COLLECTIONS, assertCollectionName, dataAad, lockName } from "./format";
import { type CollectionKind, type Head, type HeadEntry, nonceOf, openHead, sealHead } from "./head";
import { type BlobRow, parseBlobRow } from "./record";
import { isSessionKey, open, seal } from "./sealed";

/** What a transaction can do. Writes are held back until the function returns, then stored together. */
export interface VaultTransaction {
  /** A JSON collection's value, or undefined when there is none. */
  read<T = unknown>(name: string): Promise<T | undefined>;
  /** A bytes collection's contents, or undefined when there is none. */
  readBytes(name: string): Promise<Bytes | undefined>;
  write(name: string, value: unknown): void;
  writeBytes(name: string, bytes: Uint8Array): void;
  remove(name: string): void;
  /** The names of the account's collections, with this transaction's own changes applied. */
  list(): string[];
}

export type SessionStart = { ctx: VaultContext; key: CryptoKey; id: string; head: Head; headNonce: string; loginAt: number };

type Contents = { kind: CollectionKind; bytes: Bytes };
type Seen = { head: Head; nonce: string };

const READ_ATTEMPTS = 8;
const COMMIT_ATTEMPTS = 16;
/**
 * How long a transaction's work may take. Work that never finishes would hold the account's
 * write queue, in every tab where the browser has Web Locks, until the page was closed.
 */
export const WORK_DEADLINE_MS = 30_000;
const HEAD_MOVED = Symbol("the head moved during a read");

// The open data keys, by session. Kept outside the class so only this package's own modules
// (through `sessionKey`) can reach one; `lock()` removes it.
const keys = new WeakMap<VaultSession, CryptoKey>();

const locked = () => new VaultError("LOCKED", "This account is locked");
const damaged = () => new VaultError("DAMAGED", "The stored data is damaged or was changed outside the app");
const rolledBack = () => new VaultError("ROLLED_BACK", "What is stored is older than what this account last wrote");
const missing = () => new VaultError("MISSING", "This account is no longer on this device");
const busy = () => new VaultError("BUSY", "The account kept changing in another tab, so nothing was saved here. Try again.");
const timedOut = () => new VaultError("TIMED_OUT", "A transaction's work did not finish in time, so nothing of it was saved. Work must not wait on the session's own write methods.");

/** What `work` resolves to, or a thrown TIMED_OUT when it has not settled by the deadline. */
async function inTime<T>(work: () => T | Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(timedOut()), WORK_DEADLINE_MS);
  });
  try {
    return await Promise.race([(async () => work())(), late]);
  } finally {
    clearTimeout(timer);
  }
}

function encodeJson(value: unknown): Bytes {
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    text = undefined;
  }
  if (typeof text !== "string") throw new VaultError("BAD_VALUE", "Only a value that can be written as JSON can be stored");
  return utf8(text);
}

function decodeJson(contents: Contents): unknown {
  if (contents.kind !== "json") throw new VaultError("WRONG_KIND", "That collection holds bytes, not a JSON value");
  const text = fromUtf8(contents.bytes);
  if (text === null) throw damaged();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw damaged();
  }
}

function bytesOf(contents: Contents): Bytes {
  if (contents.kind !== "bytes") throw new VaultError("WRONG_KIND", "That collection holds a JSON value, not bytes");
  return contents.bytes;
}

const pause = (attempt: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.random() * 4 * attempt));

export class VaultSession {
  /** The account's vault id. */
  readonly id: string;
  readonly username: string;
  readonly role: Role;
  /** When the person proved who they are (passphrase, recovery key or key material), in milliseconds. A resumed session keeps the time of that login. */
  readonly loginAt: number;
  readonly #ctx: VaultContext;
  /** The newest head this session has seen. Only steps on `#headQueue` read or change it. */
  #seen: Seen;
  #headQueue: Promise<void> = Promise.resolve();

  /** Made by this package only (unlock, resume, import); the class is exported as a type. */
  constructor(start: SessionStart) {
    if (!isSessionKey(start.key)) throw new VaultError("BAD_VALUE", "An open account's key must be one that cannot be read out");
    this.id = start.id;
    this.username = start.head.username;
    this.role = start.head.role;
    this.loginAt = start.loginAt;
    this.#ctx = start.ctx;
    this.#seen = { head: start.head, nonce: start.headNonce };
    keys.set(this, start.key);
  }

  get locked(): boolean {
    return !keys.has(this);
  }

  /** Drops the data key. Every later read or write fails with LOCKED. */
  lock(): void {
    keys.delete(this);
  }

  #key(): CryptoKey {
    const key = keys.get(this);
    if (!key) throw locked();
    return key;
  }

  /**
   * The stored head, checked. Steps run one after another, so a head read earlier is never
   * judged after a newer one: without that, a slow read would look like a rollback.
   */
  #currentHead(): Promise<Seen> {
    const step = this.#headQueue.then(async (): Promise<Seen> => {
      const key = this.#key();
      const [stored] = await this.#ctx.store.getRows(this.id, [HEAD_ROW]);
      if (stored === null || stored === undefined) throw missing();
      const row = parseBlobRow(stored);
      if (!row) throw damaged();
      const nonce = nonceOf(row);
      if (nonce === this.#seen.nonce) return this.#seen;
      const head = await openHead(key, this.id, row);
      if (!head || head.username !== this.username || head.role !== this.role) throw damaged();
      // A different head with a count this session has already passed is an older copy put back.
      if (head.seq <= this.#seen.head.seq) throw rolledBack();
      this.#seen = { head, nonce };
      return this.#seen;
    });
    this.#headQueue = step.then(
      () => {},
      () => {},
    );
    return step;
  }

  /** Records the head this session has just stored, in turn with the reads. */
  #noteStored(head: Head, nonce: string): Promise<void> {
    const step = this.#headQueue.then(() => {
      if (head.seq > this.#seen.head.seq) this.#seen = { head, nonce };
    });
    this.#headQueue = step;
    return step;
  }

  /**
   * One collection as the head `seen` names it: its contents, null when the head has no such
   * collection, or HEAD_MOVED when a write landed between the read of the head and this one.
   */
  async #contents(key: CryptoKey, seen: Seen, name: string): Promise<Contents | null | typeof HEAD_MOVED> {
    const entry = seen.head.collections.get(name);
    if (!entry) return null;
    const [storedHead, stored] = await this.#ctx.store.getRows(this.id, [HEAD_ROW, entry.row]);
    if (storedHead === null || storedHead === undefined) throw missing();
    const headRow = parseBlobRow(storedHead);
    if (!headRow) throw damaged();
    if (nonceOf(headRow) !== seen.nonce) return HEAD_MOVED;
    // The head names this row and this nonce. A missing row or another nonce is not the current ciphertext.
    if (stored === null || stored === undefined) throw rolledBack();
    const row = parseBlobRow(stored);
    if (!row || row.row !== entry.row) throw damaged();
    if (nonceOf(row) !== entry.nonce) throw rolledBack();
    const bytes = await open(key, row, dataAad(this.id, name));
    if (!bytes) throw damaged();
    return { kind: entry.kind, bytes };
  }

  async #load(name: string): Promise<Contents | null> {
    assertCollectionName(name);
    for (let attempt = 0; attempt < READ_ATTEMPTS; attempt++) {
      // A short random wait before trying again, as a write does: without it a read can fall into step with a run of writes and meet every one.
      if (attempt > 0) await pause(attempt);
      const key = this.#key();
      const found = await this.#contents(key, await this.#currentHead(), name);
      if (found !== HEAD_MOVED) return found;
    }
    throw busy();
  }

  /** A JSON collection's value, or undefined when the account has no such collection. */
  async read<T = unknown>(name: string): Promise<T | undefined> {
    const contents = await this.#load(name);
    return contents ? (decodeJson(contents) as T) : undefined;
  }

  /** A bytes collection's contents, or undefined when the account has no such collection. */
  async readBytes(name: string): Promise<Bytes | undefined> {
    const contents = await this.#load(name);
    return contents ? bytesOf(contents) : undefined;
  }

  /** The names of the account's collections, sorted. */
  async list(): Promise<string[]> {
    return [...(await this.#currentHead()).head.collections.keys()].sort();
  }

  /** Replaces a JSON collection's value. */
  async write(name: string, value: unknown): Promise<void> {
    await this.transaction((tx) => tx.write(name, value));
  }

  /** Replaces a bytes collection's contents. */
  async writeBytes(name: string, bytes: Uint8Array): Promise<void> {
    await this.transaction((tx) => tx.writeBytes(name, bytes));
  }

  /**
   * Changes a JSON collection from its current value: `change` gets what is stored now
   * (undefined when nothing is) and returns what to store. Two updates that race both apply.
   * `change` may run more than once, so it should do nothing but work out the new value.
   */
  async update<T>(name: string, change: (current: T | undefined) => T | Promise<T>): Promise<T> {
    return this.transaction(async (tx) => {
      const next = await change(await tx.read<T>(name));
      tx.write(name, next);
      return next;
    });
  }

  /** Removes a collection. Resolves whether there was one. */
  async remove(name: string): Promise<boolean> {
    return this.transaction((tx) => {
      const had = tx.list().includes(name);
      tx.remove(name);
      return had;
    });
  }

  /**
   * Reads and writes several collections as one change: either every write is stored or none
   * is. `work` may run more than once (when another tab wrote first), so it should do nothing
   * but read, decide and write through `tx`. Do not call the session's own write methods inside
   * it: they wait for this transaction to finish, so work that waits on one never ends. Work
   * that has not finished after WORK_DEADLINE_MS is given up with TIMED_OUT and nothing of it is
   * stored; a write it was waiting on is a write of its own and goes ahead afterwards.
   */
  async transaction<T>(work: (tx: VaultTransaction) => T | Promise<T>): Promise<T> {
    this.#key();
    return this.#ctx.serialise(lockName(this.id), async () => {
      for (let attempt = 0; attempt < COMMIT_ATTEMPTS; attempt++) {
        if (attempt > 0) await pause(attempt);
        const key = this.#key();
        const base = await this.#currentHead();
        const staged = new Map<string, Contents | null>();
        let live = true;

        const get = async (name: string): Promise<Contents | null> => {
          if (!live) throw new Error("This transaction has ended");
          assertCollectionName(name);
          const pending = staged.get(name);
          if (pending !== undefined) return pending;
          const found = await this.#contents(key, base, name);
          if (found === HEAD_MOVED) throw HEAD_MOVED;
          return found;
        };
        const put = (name: string, contents: Contents | null) => {
          if (!live) throw new Error("This transaction has ended");
          assertCollectionName(name);
          staged.set(name, contents);
        };
        const tx: VaultTransaction = {
          read: async <V>(name: string) => {
            const contents = await get(name);
            return contents ? (decodeJson(contents) as V) : undefined;
          },
          readBytes: async (name) => {
            const contents = await get(name);
            return contents ? new Uint8Array(bytesOf(contents)) : undefined;
          },
          write: (name, value) => put(name, { kind: "json", bytes: encodeJson(value) }),
          writeBytes: (name, bytes) => {
            if (!(bytes instanceof Uint8Array)) throw new VaultError("BAD_VALUE", "writeBytes takes a Uint8Array");
            put(name, { kind: "bytes", bytes: new Uint8Array(bytes) });
          },
          remove: (name) => put(name, null),
          list: () => {
            const names = new Set(base.head.collections.keys());
            for (const [name, contents] of staged) {
              if (contents) names.add(name);
              else names.delete(name);
            }
            return [...names].sort();
          },
        };

        let result: T;
        try {
          result = await inTime(() => work(tx));
        } catch (error) {
          if (error === HEAD_MOVED) continue;
          throw error;
        } finally {
          live = false;
        }

        const collections = new Map<string, HeadEntry>(base.head.collections);
        const puts: BlobRow[] = [];
        const deletes: string[] = [];
        for (const [name, contents] of staged) {
          const existing = collections.get(name);
          if (contents === null) {
            if (existing) {
              deletes.push(existing.row);
              collections.delete(name);
            }
            continue;
          }
          const row = existing?.row ?? toHex(randomBytes(16));
          const sealed = await seal(key, contents.bytes, dataAad(this.id, name));
          const blob: BlobRow = { row, v: FORMAT_VERSION, ...sealed };
          puts.push(blob);
          collections.set(name, { row, nonce: nonceOf(blob), kind: contents.kind });
        }
        if (puts.length === 0 && deletes.length === 0) return result;
        if (collections.size > MAX_COLLECTIONS) throw new VaultError("TOO_MANY", `An account holds at most ${MAX_COLLECTIONS} collections`);

        const head: Head = { ...base.head, seq: base.head.seq + 1, collections };
        const headRow = await sealHead(key, this.id, head);
        this.#key(); // locked while sealing: store nothing
        if (await this.#ctx.store.commit(this.id, base.nonce, [...puts, headRow], deletes)) {
          await this.#noteStored(head, nonceOf(headRow));
          return result;
        }
      }
      throw busy();
    });
  }
}

/** The session's open data key, for this package's own modules. Throws LOCKED once the session is locked. */
export function sessionKey(session: VaultSession): CryptoKey {
  const key = keys.get(session);
  if (!key) throw locked();
  return key;
}
