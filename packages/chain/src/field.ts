// The numbers behind Aleo's field, and bytes read as little-endian integers.

/** The modulus of Aleo's `field` (the scalar field of BLS12-377). Every field value is below it. Source: ../README.md. */
export const FIELD_MODULUS = 8444461749428370424248824938781546531375899335154063827935233455917409239041n;

/** The modulus of Aleo's `scalar` (the scalar field of the Edwards curve, its subgroup's order r). Source: ../README.md. */
export const SCALAR_MODULUS = 2111115437357092606062206234695386632838870926408408195193685246394721360383n;

/** Bytes one field carries: 31 bytes are 248 bits, always below the modulus (about 2^252.9). */
export const FIELD_BYTES = 31;

/** 2^248: every chunk of 31 bytes is below this. */
export const CHUNK_LIMIT = 1n << 248n;

/** Bytes read as an unsigned integer, the first byte least significant. */
export function bytesToBigintLE(bytes: Uint8Array): bigint {
  let n = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(bytes[i]!);
  return n;
}

/**
 * An unsigned integer as exactly `length` bytes, least significant first.
 * Returns null when the integer is negative or needs more than `length` bytes.
 */
export function bigintToBytesLE(n: bigint, length: number): Uint8Array<ArrayBuffer> | null {
  if (n < 0n) return null;
  const out = new Uint8Array(length);
  let rest = n;
  for (let i = 0; i < length; i++) {
    out[i] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return rest === 0n ? out : null;
}
