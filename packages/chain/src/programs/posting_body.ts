// A posting's body as the jobs program holds it: `Body { length: u16, words: [field; 48] }`, at
// most 1,488 bytes. What goes in is @kalux/core's posting body (encodePostingBody: the hiring key,
// title, location and description), packed smaller first:
//
//   packed = 0x00 ‖ body                                stored as it is, or
//          = 0x01 ‖ u32be(len body) ‖ deflate-raw(body)  deflated, when that is shorter
//
// Chosen here: the same packing @kalux/crypto uses for a message before sealing it, so the app has
// one form for both. A body of the largest size core allows (2,280 bytes) fits only when it
// deflates to 1,483 bytes or fewer; ordinary text does, and a body that does not is refused before
// anything is signed.
//
// Unpacking never trusts the bytes. The stated length must be at most the largest body core allows
// before anything is inflated, inflating stops the moment the output passes it, and the output must
// come to exactly that length. The deflate stream must end at the last byte: some platforms (Node)
// ignore bytes after the end of the stream and others (browsers) refuse them, so this file refuses
// them itself, and no posting can carry hidden bytes after its body. Then core decodes the body
// strictly.
//
// The packed form is not unique: a body stored as it is, when deflating would have been shorter,
// still reads. Refusing it would mean deflating on every read and trusting every platform's
// deflate to give the same length, so this file does not.

import { type BodyFailure, MAX_POSTING_BODY_BYTES, type PostingBody, decodePostingBody } from "@kalux/core";
import { type Packed, packBytes, unpackBytes } from "../packing";
import { type Result, fail, ok } from "../result";

export const BODY_FIELDS = 48;
export const BODY_BYTES = 1_488;

const FORMAT = "deflate-raw";
const STORED = 0x00;
const DEFLATED = 0x01;
const DEFLATED_HEADER = 5;
/** How much input the stream is handed at a time, so a hostile body cannot make it inflate much past the limit in one go. */
const SLICE_BYTES = 256;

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

/** Everything a stream gives for `input`, or null once it gives more than `limit` bytes or fails. */
async function through(stream: CompressionStream | DecompressionStream, input: Uint8Array, limit: number): Promise<Uint8Array | null> {
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  let stopped = false;
  const fed = (async () => {
    for (let at = 0; at < input.length && !stopped; at += SLICE_BYTES) await writer.write(input.slice(at, at + SLICE_BYTES));
    if (stopped) return false;
    await writer.close();
    return true;
  })().catch(() => false);
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) {
        stopped = true;
        void reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
    if (!(await fed)) return null;
  } catch {
    stopped = true;
    void reader.cancel().catch(() => undefined);
    return null;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** The packed form of a body: whichever of stored and deflated is shorter. */
export async function packPostingBytes(body: Uint8Array): Promise<Uint8Array> {
  const deflated = await through(new CompressionStream(FORMAT), body, body.length);
  if (deflated !== null && DEFLATED_HEADER + deflated.length < 1 + body.length) {
    const out = new Uint8Array(DEFLATED_HEADER + deflated.length);
    out[0] = DEFLATED;
    new DataView(out.buffer).setUint32(1, body.length);
    out.set(deflated, DEFLATED_HEADER);
    return out;
  }
  const out = new Uint8Array(1 + body.length);
  out[0] = STORED;
  out.set(body, 1);
  return out;
}

/** The body bytes back from their packed form, refused past core's largest body. */
export async function unpackPostingBytes(packed: Uint8Array): Promise<Result<Uint8Array, "bad_packing" | "too_large">> {
  if (!(packed instanceof Uint8Array) || packed.length < 1) return fail("bad_packing");
  if (packed[0] === STORED) {
    if (packed.length - 1 > MAX_POSTING_BODY_BYTES) return fail("too_large");
    return ok(packed.slice(1));
  }
  if (packed[0] !== DEFLATED || packed.length <= DEFLATED_HEADER) return fail("bad_packing");
  const stated = new DataView(packed.buffer, packed.byteOffset, packed.byteLength).getUint32(1);
  if (stated > MAX_POSTING_BODY_BYTES) return fail("too_large");
  const stream = packed.subarray(DEFLATED_HEADER);
  const inflated = await through(new DecompressionStream(FORMAT), stream, stated);
  if (inflated === null || inflated.length !== stated) return fail("bad_packing");
  // The last byte of a deflate stream always holds part of its end, so without it a stream that
  // ends there is cut short and fails. If the stream still inflates to the stated length and closes
  // without it, the stream ended earlier and what follows is extra.
  if (stream.length > 1) {
    const shorter = await through(new DecompressionStream(FORMAT), stream.subarray(0, -1), stated);
    if (shorter !== null && shorter.length === stated) return fail("bad_packing");
  }
  return ok(inflated);
}

/**
 * A posting body (core's `encodePostingBody` bytes) ready for `post` or `update`. Refuses bytes
 * core would not decode as a body, and a body that does not fit 1,488 bytes once packed.
 */
export async function preparePostingBody(body: Uint8Array): Promise<Result<ChainBody, PackBodyFailure>> {
  const decoded = decodePostingBody(body);
  if (!decoded.ok) return fail("bad_body");
  const packed = await packPostingBytes(body);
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
