// Packed bytes: a byte string cut into chunks of 31 bytes, each chunk one field (its bytes read as
// a little-endian unsigned integer), the last chunk possibly shorter. The true length in bytes
// travels beside the array as a u16. A Leo array has a fixed size, so the fields after the last
// chunk are 0field. To the programs these fields are opaque.
//
// Decoding refuses anything encoding could not have made: a length the array cannot hold, a field
// of 2^248 or more, a last chunk with bits beyond the length, or a non-zero field after the last
// chunk. So for a given array size each byte string has exactly one encoding, and each accepted
// (fields, length) pair has exactly one byte string.

import { CHUNK_LIMIT, FIELD_BYTES, bigintToBytesLE, bytesToBigintLE } from "./field";
import { type Result, fail, ok } from "./result";

/** The largest length a u16 carries. */
export const MAX_PACKED_BYTES = 0xffff;

export type Packed = { readonly fields: readonly bigint[]; readonly length: number };

export type PackFailure = "too_long" | "bad_size";
export type UnpackFailure = "bad_length" | "field_out_of_range" | "bytes_past_length" | "nonzero_padding";

/** How many fields `byteLength` bytes take. */
export const fieldsFor = (byteLength: number): number => Math.ceil(byteLength / FIELD_BYTES);

/** The most fields an array may have: enough for MAX_PACKED_BYTES, and no more. */
export const MAX_PACKED_FIELDS = fieldsFor(MAX_PACKED_BYTES);

/** `bytes` packed into an array of exactly `fieldCount` fields, with its length. */
export function packBytes(bytes: Uint8Array, fieldCount: number): Result<Packed, PackFailure> {
  if (!Number.isSafeInteger(fieldCount) || fieldCount < 1 || fieldCount > MAX_PACKED_FIELDS || !(bytes instanceof Uint8Array)) return fail("bad_size");
  if (bytes.length > MAX_PACKED_BYTES || fieldsFor(bytes.length) > fieldCount) return fail("too_long");
  const fields: bigint[] = [];
  for (let i = 0; i < fieldCount; i++) fields.push(bytesToBigintLE(bytes.subarray(i * FIELD_BYTES, (i + 1) * FIELD_BYTES)));
  return ok({ fields, length: bytes.length });
}

/** The bytes back out of a packed array and its length; the exact inverse of `packBytes`. */
export function unpackBytes(fields: readonly bigint[], length: number): Result<Uint8Array<ArrayBuffer>, UnpackFailure> {
  if (!Array.isArray(fields) || fields.length === 0) return fail("bad_length");
  if (!Number.isSafeInteger(length) || length < 0 || length > MAX_PACKED_BYTES || length > fields.length * FIELD_BYTES) return fail("bad_length");
  const out = new Uint8Array(length);
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i]!;
    if (typeof f !== "bigint" || f < 0n || f >= CHUNK_LIMIT) return fail("field_out_of_range");
    const start = i * FIELD_BYTES;
    const used = Math.max(0, Math.min(FIELD_BYTES, length - start));
    if (used === 0) {
      if (f !== 0n) return fail("nonzero_padding");
      continue;
    }
    const chunk = bigintToBytesLE(f, used);
    if (!chunk) return fail("bytes_past_length");
    out.set(chunk, start);
  }
  return ok(out);
}

/** Fixed-size bytes (no length beside them) as the given number of fields. */
export function packFixed(bytes: Uint8Array, byteLength: number): Result<bigint[], PackFailure> {
  if (!(bytes instanceof Uint8Array) || bytes.length !== byteLength) return fail("bad_size");
  const packed = packBytes(bytes, fieldsFor(byteLength));
  return packed.ok ? ok([...packed.value.fields]) : packed;
}

/** Fixed-size bytes back from exactly `fieldsFor(byteLength)` fields. */
export function unpackFixed(fields: readonly bigint[], byteLength: number): Result<Uint8Array<ArrayBuffer>, UnpackFailure> {
  if (!Array.isArray(fields) || fields.length !== fieldsFor(byteLength)) return fail("bad_length");
  return unpackBytes(fields, byteLength);
}
