// Where sealed rows live. Only ciphertext, wrapped keys and salts ever reach a store; the one
// exception is the remembered session's key, a non-extractable CryptoKey the person asked to keep.
//
// Every method that changes more than one row does it in one step: either all of it is stored or
// none of it. The two conditional writes (putAccount, commit) compare and write in that same
// step, so two tabs cannot both pass the check.

import type { AccountRecord, BlobRow } from "./record";

/**
 * A session kept for "stay logged in": the open data key (non-extractable), when the person
 * logged in and when the session ends. `seenAt` is the latest time this device used it; it only
 * moves forward.
 */
export type RememberedSession = { vaultId: string; key: CryptoKey; loginAt: number; expiresAt: number; seenAt?: number };

export interface VaultStore {
  /** The account record as stored, unchecked, or null. */
  getAccount(vaultId: string): Promise<unknown>;
  /** Stores a new account and its head, unless an account with that id is already there. Resolves whether it was stored. */
  createAccount(record: AccountRecord, head: BlobRow): Promise<boolean>;
  /** Replaces the account record if the stored one still has revision `ifRev`. Resolves whether it was stored. */
  putAccount(record: AccountRecord, ifRev: number): Promise<boolean>;
  /** Some rows of one account, read together: each as stored (unchecked), or null when absent. */
  getRows(vaultId: string, rows: readonly string[]): Promise<unknown[]>;
  /**
   * Writes `puts` and removes `deletes` together, if the stored head still has the nonce `ifHead`
   * (base64). Resolves whether it was stored; when not, nothing was.
   */
  commit(vaultId: string, ifHead: string, puts: readonly BlobRow[], deletes: readonly string[]): Promise<boolean>;
  /** The account record and every row of one account, read together and unchecked; null when there is no account. */
  snapshot(vaultId: string): Promise<{ account: unknown; rows: unknown[] } | null>;
  /** Puts an account and exactly these rows in place of whatever that account had (a saved account opened again). */
  replaceAccount(record: AccountRecord, rows: readonly BlobRow[]): Promise<void>;
  /** Removes the account, its rows, and the remembered session if it is this account's. */
  removeAccount(vaultId: string): Promise<void>;

  /** The one remembered session on this device as stored (unchecked), or null. Use resumeSession, not this. */
  loadRemembered(): Promise<RememberedSession | null>;
  /** Keeps a session: its key in one row, its last-used time in another. The only call that writes a key. */
  saveRemembered(remembered: RememberedSession): Promise<void>;
  /**
   * Moves the remembered session's last-used time forward to `seenAt`. The key is neither read
   * out nor written. Does nothing when no session is kept (one deleted meanwhile stays deleted)
   * or the time kept is already later. Resolves whether a session is kept.
   */
  markRememberedSeen(seenAt: number): Promise<boolean>;
  /** Deletes the remembered session and its last-used time. */
  clearRemembered(): Promise<void>;
}

/** The later of two times a session was used; a value that is not a time counts as none. */
export function laterSeen(a: unknown, b: unknown): number | undefined {
  const times = [a, b].filter((t): t is number => typeof t === "number" && Number.isFinite(t));
  return times.length === 0 ? undefined : Math.max(...times);
}

/** The stored account record's revision, or null when what is stored has none. */
export function storedRev(account: unknown): number | null {
  const rev = (account as { rev?: unknown } | null | undefined)?.rev;
  return typeof rev === "number" ? rev : null;
}
