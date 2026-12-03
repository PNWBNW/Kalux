// From an open data key to a session: the head must open under the key, and must be the head
// of the account whose id it is stored under.

import { vaultIdFor } from "./account_id";
import type { VaultContext } from "./context";
import { VaultError } from "./errors";
import { HEAD_ROW } from "./format";
import { type Head, nonceOf, openHead } from "./head";
import { type BlobRow, parseBlobRow } from "./record";
import { isSessionKey } from "./sealed";
import { VaultSession } from "./session";

/** The head inside `row`, if it opens under `key` as the head of account `vaultId`. */
export async function headOfAccount(key: CryptoKey, vaultId: string, row: BlobRow | null): Promise<Head | null> {
  const head = row && (await openHead(key, vaultId, row));
  if (!head || (await vaultIdFor(head.role, head.username)) !== vaultId) return null;
  return head;
}

/**
 * The stored head of an account and its row, if `key` opens it, or null. A key out of a slot is
 * the account's data key only if this says so: a slot can be put into a record it was not made
 * in, and it will still open.
 */
export async function storedHead(ctx: VaultContext, vaultId: string, key: CryptoKey): Promise<{ row: BlobRow; head: Head } | null> {
  const [stored] = await ctx.store.getRows(vaultId, [HEAD_ROW]);
  const row = stored === null || stored === undefined ? null : parseBlobRow(stored);
  const head = await headOfAccount(key, vaultId, row);
  return row && head ? { row, head } : null;
}

/**
 * A session on the stored account, or null when its head is missing or does not open. Every
 * session is made here, and the key it is given must be one that cannot be read out: a key that
 * can is a mistake in this package, and is refused before anything is read.
 */
export async function startSession(ctx: VaultContext, vaultId: string, key: CryptoKey, loginAt: number): Promise<VaultSession | null> {
  if (!isSessionKey(key)) throw new VaultError("BAD_VALUE", "An open account's key must be one that cannot be read out");
  const found = await storedHead(ctx, vaultId, key);
  if (!found) return null;
  return new VaultSession({ ctx, key, id: vaultId, head: found.head, headNonce: nonceOf(found.row), loginAt });
}
