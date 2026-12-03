// A store in memory, for tests and previews outside a browser. Same contract as the IndexedDB
// store; nothing outlives the object.

import { toBase64 } from "./bytes";
import { HEAD_ROW } from "./format";
import type { AccountRecord, BlobRow } from "./record";
import { type RememberedSession, type VaultStore, laterSeen, storedRev } from "./store";

const copyRow = (row: BlobRow): BlobRow => ({ row: row.row, v: row.v, nonce: new Uint8Array(row.nonce), data: new Uint8Array(row.data) });

export class MemoryStore implements VaultStore {
  #accounts = new Map<string, AccountRecord>();
  #rows = new Map<string, Map<string, BlobRow>>();
  #remembered: Omit<RememberedSession, "seenAt"> | null = null;
  #seenAt: number | undefined;

  #of(vaultId: string): Map<string, BlobRow> {
    let rows = this.#rows.get(vaultId);
    if (!rows) this.#rows.set(vaultId, (rows = new Map()));
    return rows;
  }

  async getAccount(vaultId: string): Promise<unknown> {
    const found = this.#accounts.get(vaultId);
    return found ? structuredClone(found) : null;
  }

  async createAccount(record: AccountRecord, head: BlobRow, unless: readonly string[] = []): Promise<string[]> {
    const stopped = [record.id, ...unless].filter((id) => this.#accounts.has(id));
    if (stopped.length > 0) return stopped;
    this.#accounts.set(record.id, structuredClone(record));
    this.#rows.set(record.id, new Map([[head.row, copyRow(head)]]));
    return [];
  }

  async putAccount(record: AccountRecord, ifRev: number): Promise<boolean> {
    if (storedRev(this.#accounts.get(record.id)) !== ifRev) return false;
    this.#accounts.set(record.id, structuredClone(record));
    return true;
  }

  async getRows(vaultId: string, rows: readonly string[]): Promise<unknown[]> {
    const stored = this.#of(vaultId);
    return rows.map((id) => {
      const row = stored.get(id);
      return row ? copyRow(row) : null;
    });
  }

  async commit(vaultId: string, ifHead: string, puts: readonly BlobRow[], deletes: readonly string[]): Promise<boolean> {
    const stored = this.#of(vaultId);
    const head = stored.get(HEAD_ROW);
    if (!head || toBase64(head.nonce) !== ifHead) return false;
    const copies = puts.map(copyRow); // anything that cannot be copied fails before a row is touched
    for (const id of deletes) stored.delete(id);
    for (const row of copies) stored.set(row.row, row);
    return true;
  }

  async snapshot(vaultId: string): Promise<{ account: unknown; rows: unknown[] } | null> {
    const account = this.#accounts.get(vaultId);
    if (!account) return null;
    return { account: structuredClone(account), rows: [...this.#of(vaultId).values()].map(copyRow) };
  }

  async replaceAccount(record: AccountRecord, rows: readonly BlobRow[], unless: readonly string[] = []): Promise<string[]> {
    const stopped = unless.filter((id) => this.#accounts.has(id));
    if (stopped.length > 0) return stopped;
    const copies = rows.map(copyRow);
    this.#accounts.set(record.id, structuredClone(record));
    this.#rows.set(record.id, new Map(copies.map((row) => [row.row, row])));
    return [];
  }

  async removeAccount(vaultId: string, onlyIf?: (account: unknown) => boolean): Promise<boolean> {
    if (onlyIf) {
      const stored = this.#accounts.get(vaultId);
      if (!stored || !onlyIf(structuredClone(stored))) return false;
    }
    this.#accounts.delete(vaultId);
    this.#rows.delete(vaultId);
    if (this.#remembered?.vaultId === vaultId) await this.clearRemembered();
    return true;
  }

  async loadRemembered(): Promise<RememberedSession | null> {
    if (!this.#remembered) return null;
    return { ...this.#remembered, ...(this.#seenAt === undefined ? {} : { seenAt: this.#seenAt }) };
  }

  async saveRemembered({ seenAt, ...kept }: RememberedSession): Promise<void> {
    this.#remembered = kept;
    this.#seenAt = seenAt;
  }

  async markRememberedSeen(seenAt: number): Promise<boolean> {
    if (!this.#remembered) return false;
    this.#seenAt = laterSeen(this.#seenAt, seenAt);
    return true;
  }

  async clearRemembered(): Promise<void> {
    this.#remembered = null;
    this.#seenAt = undefined;
  }
}
