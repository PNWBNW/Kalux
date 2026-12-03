// The store in the browser: IndexedDB, database "kalux". This file is the only place in the app
// that opens IndexedDB.
//
// Object stores (database version 1):
//   accounts  keyed by `id`: one account record each (the key slots)
//   blobs     keyed by `key` = "<vault id>/<row>", indexed by `vaultId`: the head row and one
//             row per collection, each holding a nonce and a ciphertext as bytes
//   session   keyed by `slot`: "current" (the remembered session: vault id, the non-extractable
//             key, login and expiry times) and "seen" (its last-used time, in a row of its own
//             so that writing the time never rewrites, or brings back, the key)
//
// Each method runs in one IndexedDB transaction, which the browser applies whole or not at all:
// a crash or a full disk part way through a write leaves what was there before.

import { toBase64 } from "./bytes";
import { DB_NAME, DB_VERSION, HEAD_ROW } from "./format";
import type { AccountRecord, BlobRow } from "./record";
import { type RememberedSession, type VaultStore, laterSeen, storedRev } from "./store";

const ACCOUNTS = "accounts";
const BLOBS = "blobs";
const SESSION = "session";
const BY_VAULT = "by_vault";
const CURRENT = "current";
const SEEN = "seen";

type StoredBlob = BlobRow & { key: string; vaultId: string };
type StoredSession = { slot: typeof CURRENT; vaultId: string; key: CryptoKey; loginAt: number; expiresAt: number };
type StoredSeen = { slot: typeof SEEN; seenAt: number };

const keyOf = (vaultId: string, row: string) => `${vaultId}/${row}`;
const toStored = (vaultId: string, row: BlobRow): StoredBlob => ({ key: keyOf(vaultId, row.row), vaultId, row: row.row, v: row.v, nonce: row.nonce, data: row.data });

/** The nonce of a stored row as base64, or null when the row is absent or holds no nonce. */
function storedNonce(row: unknown): string | null {
  const nonce = (row as { nonce?: unknown } | undefined)?.nonce;
  return nonce instanceof Uint8Array ? toBase64(nonce) : null;
}

export class IndexedDbStore implements VaultStore {
  #db: Promise<IDBDatabase> | null = null;
  readonly #factory: IDBFactory;

  constructor(factory: IDBFactory = globalThis.indexedDB) {
    this.#factory = factory;
  }

  #open(): Promise<IDBDatabase> {
    this.#db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = this.#factory.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (event) => {
        // Each step runs once, in order, from whatever version this device had.
        const db = request.result;
        if (event.oldVersion < 1) {
          db.createObjectStore(ACCOUNTS, { keyPath: "id" });
          db.createObjectStore(BLOBS, { keyPath: "key" }).createIndex(BY_VAULT, "vaultId");
          db.createObjectStore(SESSION, { keyPath: "slot" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        // A newer version of this app in another tab wants to upgrade: let it, and open again on the next call.
        db.onversionchange = () => {
          db.close();
          this.#db = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error: unknown) => {
      this.#db = null;
      throw error;
    });
    return this.#db;
  }

  /**
   * Runs `body` in one transaction and resolves with what it put in `out.value` once the
   * transaction has committed. Anything thrown, in `body` or in a step it guards with `step`,
   * aborts the transaction, so nothing of it is stored.
   */
  async #run<T>(stores: string[], mode: IDBTransactionMode, body: (tx: IDBTransaction, out: { value?: T }, step: (fn: () => void) => () => void) => void): Promise<T> {
    const db = await this.#open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const out: { value?: T } = {};
      let failure: unknown;
      const fail = (error: unknown) => {
        failure ??= error;
        try {
          tx.abort();
        } catch {
          // already finished or aborted
        }
      };
      const step = (fn: () => void) => () => {
        try {
          fn();
        } catch (error) {
          fail(error);
        }
      };
      tx.oncomplete = () => resolve(out.value as T);
      tx.onabort = () => reject(failure ?? tx.error ?? new Error("The browser's storage stopped the write"));
      try {
        body(tx, out, step);
      } catch (error) {
        fail(error);
      }
    });
  }

  /** Deletes every row of `vaultId` inside an open transaction, then calls `then`. */
  #clearRows(tx: IDBTransaction, vaultId: string, step: (fn: () => void) => () => void, then: () => void = () => {}): void {
    const blobs = tx.objectStore(BLOBS);
    const cursor = blobs.index(BY_VAULT).openKeyCursor(vaultId);
    cursor.onsuccess = step(() => {
      const at = cursor.result;
      if (!at) return then();
      blobs.delete(at.primaryKey);
      at.continue();
    });
  }

  async getAccount(vaultId: string): Promise<unknown> {
    return this.#run<unknown>([ACCOUNTS], "readonly", (tx, out) => {
      const get = tx.objectStore(ACCOUNTS).get(vaultId);
      get.onsuccess = () => {
        out.value = get.result ?? null;
      };
    });
  }

  async createAccount(record: AccountRecord, head: BlobRow, unless: readonly string[] = []): Promise<string[]> {
    return this.#run<string[]>([ACCOUNTS, BLOBS], "readwrite", (tx, out, step) => {
      const accounts = tx.objectStore(ACCOUNTS);
      const ids = [record.id, ...unless];
      const looks = ids.map((id) => accounts.getKey(id));
      // Requests of one transaction finish in the order they were made: when the last has, all have.
      looks[looks.length - 1]!.onsuccess = step(() => {
        out.value = ids.filter((_, i) => looks[i]!.result !== undefined);
        if (out.value.length > 0) return;
        accounts.put(record);
        // Rows left behind under this id by anything else go first.
        this.#clearRows(tx, record.id, step, () => tx.objectStore(BLOBS).put(toStored(record.id, head)));
      });
    });
  }

  async putAccount(record: AccountRecord, ifRev: number): Promise<boolean> {
    return this.#run<boolean>([ACCOUNTS], "readwrite", (tx, out, step) => {
      const accounts = tx.objectStore(ACCOUNTS);
      const existing = accounts.get(record.id);
      existing.onsuccess = step(() => {
        out.value = storedRev(existing.result) === ifRev;
        if (out.value) accounts.put(record);
      });
    });
  }

  async getRows(vaultId: string, rows: readonly string[]): Promise<unknown[]> {
    return this.#run<unknown[]>([BLOBS], "readonly", (tx, out) => {
      const found: unknown[] = rows.map(() => null);
      out.value = found;
      rows.forEach((row, i) => {
        const get = tx.objectStore(BLOBS).get(keyOf(vaultId, row));
        get.onsuccess = () => {
          found[i] = get.result ?? null;
        };
      });
    });
  }

  async commit(vaultId: string, ifHead: string, puts: readonly BlobRow[], deletes: readonly string[]): Promise<boolean> {
    return this.#run<boolean>([BLOBS], "readwrite", (tx, out, step) => {
      const blobs = tx.objectStore(BLOBS);
      const head = blobs.get(keyOf(vaultId, HEAD_ROW));
      head.onsuccess = step(() => {
        out.value = storedNonce(head.result) === ifHead;
        if (!out.value) return;
        for (const row of deletes) blobs.delete(keyOf(vaultId, row));
        for (const row of puts) blobs.put(toStored(vaultId, row));
      });
    });
  }

  async snapshot(vaultId: string): Promise<{ account: unknown; rows: unknown[] } | null> {
    return this.#run<{ account: unknown; rows: unknown[] } | null>([ACCOUNTS, BLOBS], "readonly", (tx, out) => {
      const account = tx.objectStore(ACCOUNTS).get(vaultId);
      const rows = tx.objectStore(BLOBS).index(BY_VAULT).getAll(vaultId);
      rows.onsuccess = () => {
        out.value = account.result === undefined ? null : { account: account.result, rows: rows.result };
      };
    });
  }

  async replaceAccount(record: AccountRecord, rows: readonly BlobRow[], unless: readonly string[] = []): Promise<string[]> {
    return this.#run<string[]>([ACCOUNTS, BLOBS], "readwrite", (tx, out, step) => {
      const accounts = tx.objectStore(ACCOUNTS);
      const looks = unless.map((id) => accounts.getKey(id));
      const store = step(() => {
        out.value = unless.filter((_, i) => looks[i]!.result !== undefined);
        if (out.value.length > 0) return;
        accounts.put(record);
        // The new rows are written only after the old ones are gone, so none of them is deleted with the old.
        this.#clearRows(tx, record.id, step, () => {
          for (const row of rows) tx.objectStore(BLOBS).put(toStored(record.id, row));
        });
      });
      const last = looks[looks.length - 1];
      if (last) last.onsuccess = store;
      else store();
    });
  }

  async removeAccount(vaultId: string, onlyIf?: (account: unknown) => boolean): Promise<boolean> {
    return this.#run<boolean>([ACCOUNTS, BLOBS, SESSION], "readwrite", (tx, out, step) => {
      const accounts = tx.objectStore(ACCOUNTS);
      const stored = accounts.get(vaultId);
      stored.onsuccess = step(() => {
        out.value = onlyIf === undefined || (stored.result !== undefined && onlyIf(stored.result));
        if (!out.value) return;
        accounts.delete(vaultId);
        this.#clearRows(tx, vaultId, step);
        const session = tx.objectStore(SESSION);
        const current = session.get(CURRENT);
        current.onsuccess = step(() => {
          if ((current.result as StoredSession | undefined)?.vaultId !== vaultId) return;
          session.delete(CURRENT);
          session.delete(SEEN);
        });
      });
    });
  }

  async loadRemembered(): Promise<RememberedSession | null> {
    // Both rows in one transaction, so the time read belongs to the session read.
    return this.#run<RememberedSession | null>([SESSION], "readonly", (tx, out) => {
      const current = tx.objectStore(SESSION).get(CURRENT);
      const seen = tx.objectStore(SESSION).get(SEEN);
      seen.onsuccess = () => {
        const found = current.result as StoredSession | undefined;
        if (!found) {
          out.value = null;
          return;
        }
        const seenAt = laterSeen((seen.result as StoredSeen | undefined)?.seenAt, undefined);
        out.value = { vaultId: found.vaultId, key: found.key, loginAt: found.loginAt, expiresAt: found.expiresAt, ...(seenAt === undefined ? {} : { seenAt }) };
      };
    });
  }

  async saveRemembered({ seenAt, ...kept }: RememberedSession): Promise<void> {
    await this.#run<void>([SESSION], "readwrite", (tx) => {
      const session = tx.objectStore(SESSION);
      session.put({ slot: CURRENT, ...kept } satisfies StoredSession);
      if (seenAt === undefined) session.delete(SEEN);
      else session.put({ slot: SEEN, seenAt } satisfies StoredSeen);
    });
  }

  async markRememberedSeen(seenAt: number): Promise<boolean> {
    // One transaction: whether a session is kept, and the time written only if one is. The key's
    // row is looked for by its key (the slot's name), so the CryptoKey in it is never read out.
    return this.#run<boolean>([SESSION], "readwrite", (tx, out, step) => {
      const session = tx.objectStore(SESSION);
      const current = session.getKey(CURRENT);
      current.onsuccess = step(() => {
        out.value = current.result !== undefined;
        if (!out.value) return;
        const was = session.get(SEEN);
        was.onsuccess = step(() => {
          if (laterSeen((was.result as StoredSeen | undefined)?.seenAt, seenAt) === seenAt) session.put({ slot: SEEN, seenAt } satisfies StoredSeen);
        });
      });
    });
  }

  async clearRemembered(): Promise<void> {
    await this.#run<void>([SESSION], "readwrite", (tx) => {
      tx.objectStore(SESSION).delete(CURRENT);
      tx.objectStore(SESSION).delete(SEEN);
    });
  }
}
