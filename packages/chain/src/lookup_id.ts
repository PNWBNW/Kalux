// A lookup id (32 bytes, from @kalux/crypto) on chain, in one of two forms:
//
//   two fields   bytes 0 to 30, then byte 31, by the packed-bytes rule (little-endian)
//   two u128s    bytes 0 to 15, then 16 to 31, each read little-endian
//
// Which form a program takes is written in programs/README.md.

import { LOOKUP_ID_BYTES } from "@kalux/crypto";
import { bigintToBytesLE, bytesToBigintLE } from "./field";
import { type PackFailure, type UnpackFailure, packFixed, unpackFixed } from "./packing";
import { type Result, fail, ok } from "./result";

/** A 32-byte lookup id as two fields. */
export function lookupIdToFields(id: Uint8Array): Result<[bigint, bigint], PackFailure> {
  const fields = packFixed(id, LOOKUP_ID_BYTES);
  return fields.ok ? ok([fields.value[0]!, fields.value[1]!]) : fields;
}

/** The lookup id two fields hold. */
export function fieldsToLookupId(fields: readonly bigint[]): Result<Uint8Array<ArrayBuffer>, UnpackFailure> {
  return unpackFixed(fields, LOOKUP_ID_BYTES);
}

const U128_LIMIT = 1n << 128n;

/** A 32-byte lookup id as two u128 values: bytes 0 to 15, then 16 to 31, each little-endian. */
export function lookupIdToU128s(id: Uint8Array): Result<[bigint, bigint], PackFailure> {
  if (!(id instanceof Uint8Array) || id.length !== LOOKUP_ID_BYTES) return fail("bad_size");
  return ok([bytesToBigintLE(id.subarray(0, 16)), bytesToBigintLE(id.subarray(16, 32))]);
}

/** The lookup id two u128 values hold. */
export function u128sToLookupId(values: readonly bigint[]): Result<Uint8Array<ArrayBuffer>, UnpackFailure> {
  if (!Array.isArray(values) || values.length !== 2) return fail("bad_length");
  const out = new Uint8Array(LOOKUP_ID_BYTES);
  for (let i = 0; i < 2; i++) {
    const v = values[i]!;
    if (typeof v !== "bigint" || v < 0n || v >= U128_LIMIT) return fail("field_out_of_range");
    out.set(bigintToBytesLE(v, 16)!, i * 16);
  }
  return ok(out);
}
