// From an open data key to a session: the head must open under the key, and must be the head
// of the account whose id it is stored under.

import { vaultIdFor } from "./account_id";
import type { VaultContext } from "./context";
import { HEAD_ROW } from "./format";
import { type Head, nonceOf, openHead } from "./head";
import { type BlobRow, parseBlobRow } from "./record";
import { VaultSession } from "./session";

/** The head inside `row`, if it opens under `key` as the head of account `vaultId`. */
export async function headOfAccount(key: CryptoKey, vaultId: string, row: BlobRow | null): Promise<Head | null> {
  const head = row && (await openHead(key, vaultId, row));
  if (!head || (await vaultIdFor(head.role, head.username)) !== vaultId) return null;
  return head;
}

/** A session on the stored account, or null when its head is missing or does not open. */
export async function startSession(ctx: VaultContext, vaultId: string, key: CryptoKey, loginAt: number): Promise<VaultSession | null> {
  const [stored] = await ctx.store.getRows(vaultId, [HEAD_ROW]);
  const row = stored === null || stored === undefined ? null : parseBlobRow(stored);
  const head = await headOfAccount(key, vaultId, row);
  if (!row || !head) return null;
  return new VaultSession({ ctx, key, id: vaultId, head, headNonce: nonceOf(row), loginAt });
}
