// A posting's body as the jobs program holds it: `Body { length: u16, words: [field; 48] }`, at
// most 1,488 bytes. What goes in is @kalux/core's posting body (encodePostingBody: the hiring key,
// title, location and description), packed smaller first with @kalux/crypto's `pack`, the same
// packed form a message has before it is sealed:
//
//   packed = 0x00 ‖ body                                stored as it is, or
//          = 0x01 ‖ u32be(len body) ‖ deflate-raw(body)  deflated, when that is shorter
//
// A body of the largest size core allows (2,280 bytes) fits only when it deflates to 1,483 bytes
// or fewer; ordinary text does, and a body that does not is refused before anything is signed.
//
// Unpacking is crypto's `unpack`, which never trusts the bytes: the stated length must be at most
// the largest body core allows before anything is inflated, inflating stops the moment the output
// passes it, the output must come to exactly that length, and no byte may follow the end of the
// deflate stream, so no posting can carry hidden bytes after its body. Then core decodes the body
// strictly.
//
// The packed form is not unique: a body stored as it is, when deflating would have been shorter,
// still reads. Refusing it would mean deflating on every read and trusting every platform's
// deflate to give the same length, so this file does not.

import { type BodyFailure, MAX_POSTING_BODY_BYTES, type PostingBody, decodePostingBody } from "@kalux/core";
import { pack, unpack } from "@kalux/crypto";
import { type Packed, packBytes, unpackBytes } from "../packing";
import { type Result, fail, ok } from "../result";

export const BODY_FIELDS = 48;
export const BODY_BYTES = 1_488;

/** A body ready for the program: the packed fields and length, and the body they hold (its hiring key goes in beside it). */
export type ChainBody = Packed & { readonly decoded: PostingBody };

/**
 * The bodies `preparePostingBody` made, each with a copy of its hiring key. A builder accepts only
 * these, so the fields it sends and the hiring key beside them always come from the same body.
 */
const PREPARED = new WeakMap<ChainBody, Uint8Array>();

/** The hiring key of a body `preparePostingBody` made, or null for any other object. */
export const preparedHiringKey = (body: ChainBody): Uint8Array | null => {
  const key = typeof body === "object" && body !== null ? PREPARED.get(body) : undefined;
  return key ? key.slice() : null;
};

export type PackBodyFailure = "bad_body" | "body_too_long";
export type UnpackBodyFailure = "bad_packing" | "too_large" | BodyFailure;

/** The body bytes back from their packed form, refused past core's largest body. */
export async function unpackPostingBytes(packed: Uint8Array): Promise<Result<Uint8Array, "bad_packing" | "too_large">> {
  if (!(packed instanceof Uint8Array)) return fail("bad_packing");
  const bytes = await unpack(packed, MAX_POSTING_BODY_BYTES);
  if (bytes.ok) return ok(bytes.value);
  return fail(bytes.reason === "too_large" ? "too_large" : "bad_packing");
}

/**
 * A posting body (core's `encodePostingBody` bytes) ready for `post` or `update`. Refuses bytes
 * core would not decode as a body, and a body that does not fit 1,488 bytes once packed.
 */
export async function preparePostingBody(body: Uint8Array): Promise<Result<ChainBody, PackBodyFailure>> {
  const decoded = decodePostingBody(body);
  if (!decoded.ok) return fail("bad_body");
  const packed = await pack(body);
  if (packed.length > BODY_BYTES) return fail("body_too_long");
  const fields = packBytes(packed, BODY_FIELDS);
  if (!fields.ok) return fail("body_too_long");
  const prepared: ChainBody = Object.freeze({ fields: Object.freeze([...fields.value.fields]), length: fields.value.length, decoded: Object.freeze({ ...decoded.value, hiringKey: decoded.value.hiringKey.slice() }) });
  PREPARED.set(prepared, decoded.value.hiringKey.slice());
  return ok(prepared);
}

/** The posting body a program's `Body` holds: unpacked strictly, inflated within the limit, decoded by core. */
export async function readPostingBody(words: readonly bigint[], length: number): Promise<Result<PostingBody, UnpackBodyFailure>> {
  if (words.length !== BODY_FIELDS || length < 1 || length > BODY_BYTES) return fail("bad_packing");
  const packed = unpackBytes(words, length);
  if (!packed.ok) return fail("bad_packing");
  const bytes = await unpackPostingBytes(packed.value);
  if (!bytes.ok) return bytes;
  return decodePostingBody(bytes.value);
}
