// The head: the sealed list of an account's collections.
//
// Each collection is sealed on its own, so a write seals only what changed. The head ties them
// back together. For every collection it names the row that holds it and the nonce of the one
// ciphertext that is current, and it carries a count that goes up by one with every write.
//
//   - A collection put back to an older ciphertext has a nonce the head does not name: refused.
//   - A collection deleted from storage is still named by the head: refused.
//   - Collection names are inside the head, so storage shows rows with random ids, not names.
//   - An open session remembers the highest count it has seen, so a head put back to an older
//     one while the session is open is refused too.
//
// The head also holds the account's username and role, so a resumed session knows whose it is
// without either being stored in the clear.

import { fromBase64, fromUtf8, toBase64, utf8 } from "./bytes";
import { type Role, isRole } from "./account_id";
import { FORMAT_VERSION, HEAD_ROW, MAX_COLLECTIONS, headAad, isCollectionName, isRowId } from "./format";
import type { BlobRow } from "./record";
import { NONCE_BYTES, open, seal } from "./sealed";

export type CollectionKind = "json" | "bytes";

/** Where one collection is, and which ciphertext of it is current. */
export type HeadEntry = { row: string; nonce: string; kind: CollectionKind };

export type Head = {
  /** Goes up by one with every write to the account. */
  seq: number;
  username: string;
  role: Role;
  collections: ReadonlyMap<string, HeadEntry>;
};

type HeadJson = { seq: number; username: string; role: string; collections: [name: string, row: string, nonce: string, kind: string][] };

export async function sealHead(key: CryptoKey, vaultId: string, head: Head): Promise<BlobRow> {
  const json: HeadJson = {
    seq: head.seq,
    username: head.username,
    role: head.role,
    collections: [...head.collections].map(([name, e]) => [name, e.row, e.nonce, e.kind]),
  };
  const sealed = await seal(key, utf8(JSON.stringify(json)), headAad(vaultId));
  return { row: HEAD_ROW, v: FORMAT_VERSION, ...sealed };
}

/** The head out of its row, or null when the row does not open under this key and account, or holds something else. */
export async function openHead(key: CryptoKey, vaultId: string, row: BlobRow): Promise<Head | null> {
  if (row.row !== HEAD_ROW) return null;
  const plain = await open(key, row, headAad(vaultId));
  const text = plain && fromUtf8(plain);
  if (!text) return null;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const h = json as Partial<HeadJson> | null;
  if (!h || typeof h !== "object" || !Number.isSafeInteger(h.seq) || (h.seq as number) < 1) return null;
  if (typeof h.username !== "string" || !isRole(h.role) || !Array.isArray(h.collections) || h.collections.length > MAX_COLLECTIONS) return null;
  const collections = new Map<string, HeadEntry>();
  const rows = new Set<string>();
  for (const item of h.collections as unknown[]) {
    if (!Array.isArray(item) || item.length !== 4) return null;
    const [name, rowId, nonce, kind] = item as unknown[];
    if (!isCollectionName(name) || !isRowId(rowId) || fromBase64(nonce)?.length !== NONCE_BYTES) return null;
    if (kind !== "json" && kind !== "bytes") return null;
    if (collections.has(name) || rows.has(rowId)) return null;
    rows.add(rowId);
    collections.set(name, { row: rowId, nonce: nonce as string, kind });
  }
  return { seq: h.seq as number, username: h.username, role: h.role, collections };
}

/** The nonce of a row as the head and the store compare it. */
export const nonceOf = (row: BlobRow): string => toBase64(row.nonce);
