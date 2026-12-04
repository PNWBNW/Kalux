// A compressed P-256 public key (33 bytes) on chain: two fields by the packed-bytes rule, the
// first holding bytes 0 to 30 and the second bytes 31 and 32, each read little-endian. There is no
// length beside them: the size never changes.

import { PUBLIC_KEY_BYTES, parsePublicKey } from "@kalux/crypto";
import { type PackFailure, type UnpackFailure, packFixed, unpackFixed } from "./packing";
import { type Result, fail, ok } from "./result";

export type PublicKeyFailure = PackFailure | UnpackFailure | "not_a_point";

/** A compressed P-256 public key as two fields. Refuses bytes that are not a point on the curve. */
export function publicKeyToFields(key: Uint8Array): Result<[bigint, bigint], PublicKeyFailure> {
  if (!(key instanceof Uint8Array) || key.length !== PUBLIC_KEY_BYTES) return fail("bad_size");
  if (!parsePublicKey(key).ok) return fail("not_a_point");
  const fields = packFixed(key, PUBLIC_KEY_BYTES);
  return fields.ok ? ok([fields.value[0]!, fields.value[1]!]) : fields;
}

/** The public key two fields hold, checked to be a point on the curve. */
export function fieldsToPublicKey(fields: readonly bigint[]): Result<Uint8Array<ArrayBuffer>, PublicKeyFailure> {
  const bytes = unpackFixed(fields, PUBLIC_KEY_BYTES);
  if (!bytes.ok) return bytes;
  return parsePublicKey(bytes.value).ok ? ok(bytes.value) : fail("not_a_point");
}
