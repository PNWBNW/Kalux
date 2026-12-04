// ---------------------------------------------------------------------------
// The ids this package names things by. None is made here from randomness:
// the caller passes the random bytes in, so everything here stays pure.
//
//   PostingId    31 bytes as 62 lower-case hex characters, not all zero. 31
//                bytes fit one field element of an Aleo program, which is
//                how the programs will key a posting, listing or request.
//   LocalId      16 bytes as 32 lower-case hex characters: a conversation,
//                a draft, a posting kept in the vault. Never leaves the device.
//   MessageId    16 bytes as 32 lower-case hex characters, carried in every
//                message so a message is kept once whatever slot it came in.
// ---------------------------------------------------------------------------

import { fromHex, toHex } from "@kalux/crypto";
import { type Result, fail, ok } from "./result";

export const POSTING_ID_BYTES = 31;
export const LOCAL_ID_BYTES = 16;

export type PostingId = string & { readonly __postingId: unique symbol };
export type LocalId = string & { readonly __localId: unique symbol };
export type MessageId = string & { readonly __messageId: unique symbol };

const hexOf = (bytes: number) => new RegExp(`^[0-9a-f]{${bytes * 2}}$`);
const POSTING_ID = hexOf(POSTING_ID_BYTES);
const LOCAL_ID = hexOf(LOCAL_ID_BYTES);
const allZero = (hex: string) => /^0+$/.test(hex);

export function parsePostingId(value: unknown): Result<PostingId, "bad_format"> {
  return typeof value === "string" && POSTING_ID.test(value) && !allZero(value) ? ok(value as PostingId) : fail("bad_format");
}
export const isPostingId = (value: unknown): value is PostingId => parsePostingId(value).ok;

export function parseLocalId(value: unknown): Result<LocalId, "bad_format"> {
  return typeof value === "string" && LOCAL_ID.test(value) && !allZero(value) ? ok(value as LocalId) : fail("bad_format");
}
export const isLocalId = (value: unknown): value is LocalId => parseLocalId(value).ok;
export const isMessageId = (value: unknown): value is MessageId => parseLocalId(value).ok;

/** A posting id from 31 random bytes the caller drew. Refuses any other length, and 31 zero bytes. */
export function postingIdFrom(random: Uint8Array): Result<PostingId, "bad_format"> {
  if (!(random instanceof Uint8Array) || random.length !== POSTING_ID_BYTES) return fail("bad_format");
  return parsePostingId(toHex(random));
}

/** A local or message id from 16 random bytes the caller drew. */
export function localIdFrom(random: Uint8Array): Result<LocalId, "bad_format"> {
  if (!(random instanceof Uint8Array) || random.length !== LOCAL_ID_BYTES) return fail("bad_format");
  return parseLocalId(toHex(random));
}

export const messageIdFrom = (random: Uint8Array): Result<MessageId, "bad_format"> => localIdFrom(random) as Result<MessageId, "bad_format">;

/** The bytes of a posting id: what `sealApplication`, `applicationLookupId` and `appliedMarker` take. */
export function postingIdBytes(id: PostingId): Uint8Array {
  const bytes = fromHex(id);
  if (!bytes || bytes.length !== POSTING_ID_BYTES) throw new Error("Not a posting id");
  return bytes;
}
