// ---------------------------------------------------------------------------
// A P-256 public key as it travels and is stored: the compressed point of
// SEC 1 section 2.3.3, 33 bytes.
//
//   point = 0x02 ‖ x(32)   when y is even
//         = 0x03 ‖ x(32)   when y is odd
//
// A key from anyone else is checked here before it is used for anything:
//
//   - the length is 33 and the first byte is 0x02 or 0x03, so the identity
//     (which SEC 1 writes as the single byte 0x00), the 65-byte uncompressed
//     form and the hybrid forms are all refused: one point has one spelling;
//   - x is below the field prime p (a value of p or more is refused, not
//     reduced);
//   - x³ - 3x + b is a square mod p, so there is a y and the point is on the
//     curve.
//
// P-256 has cofactor 1: every point on the curve other than the identity
// has the full prime order, so no further subgroup check is needed.
//
// The arithmetic uses BigInt, which does not run in constant time. That is
// fine here and only here: a public key is not a secret. No private value
// ever goes through this file.
// ---------------------------------------------------------------------------

import { type Bytes, concatBytes, copyBytes, isBytes } from "./bytes";
import { type Result, fail, ok } from "./errors";

export const PUBLIC_KEY_BYTES = 33;
const COORDINATE_BYTES = 32;
const UNCOMPRESSED_BYTES = 1 + 2 * COORDINATE_BYTES;

/** The field prime of P-256 (FIPS 186-4, D.1.2.3). */
const P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
/** The curve's b; a is -3. */
const B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
/** p ≡ 3 (mod 4), so a square root of a square s is s^((p+1)/4). */
const SQRT_EXPONENT = (P + 1n) / 4n;

export type PointFailure = "bad_length" | "bad_prefix" | "not_on_curve";

function toBigInt(bytes: Uint8Array): bigint {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  return n;
}

function toCoordinate(n: bigint): Bytes {
  const out = new Uint8Array(COORDINATE_BYTES);
  let rest = n;
  for (let i = COORDINATE_BYTES - 1; i >= 0; i--) {
    out[i] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return out;
}

function power(base: bigint, exponent: bigint): bigint {
  let result = 1n;
  let b = base % P;
  let e = exponent;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % P;
    b = (b * b) % P;
    e >>= 1n;
  }
  return result;
}

/** x and y of a compressed point, or the reason it isn't a P-256 public key. */
function coordinates(point: unknown): Result<{ x: bigint; y: bigint }, PointFailure> {
  if (!isBytes(point) || point.length !== PUBLIC_KEY_BYTES) return fail("bad_length");
  const prefix = point[0];
  if (prefix !== 0x02 && prefix !== 0x03) return fail("bad_prefix");
  const x = toBigInt(point.subarray(1));
  if (x >= P) return fail("not_on_curve");
  const square = (((x * x) % P) * x + (P - 3n) * x + B) % P;
  let y = power(square, SQRT_EXPONENT);
  if ((y * y) % P !== square) return fail("not_on_curve");
  if ((y & 1n) !== BigInt(prefix & 1)) y = P - y;
  // y = 0 would be its own negative and couldn't take the odd prefix; P-256 has no such point, since its order is odd.
  if (y === 0n || y >= P) return fail("not_on_curve");
  return ok({ x, y });
}

/** A checked copy of a public key from outside, or the reason it was refused. Never throws. */
export function parsePublicKey(point: unknown): Result<Bytes, PointFailure> {
  const at = coordinates(point);
  return at.ok ? ok(copyBytes(point as Uint8Array)) : at;
}

/** Whether `point` is a P-256 public key in the form this app uses. */
export const isPublicKey = (point: unknown): boolean => coordinates(point).ok;

/** The 65-byte form WebCrypto imports (0x04 ‖ x ‖ y), from a compressed point. */
export function decompressPoint(point: unknown): Result<Bytes, PointFailure> {
  const at = coordinates(point);
  if (!at.ok) return at;
  return ok(concatBytes(new Uint8Array([0x04]), toCoordinate(at.value.x), toCoordinate(at.value.y)));
}

/** The compressed point from the 65-byte form WebCrypto exports, checked the same way. */
export function compressPoint(uncompressed: unknown): Result<Bytes, PointFailure> {
  if (!isBytes(uncompressed) || uncompressed.length !== UNCOMPRESSED_BYTES) return fail("bad_length");
  if (uncompressed[0] !== 0x04) return fail("bad_prefix");
  const yIsOdd = ((uncompressed[UNCOMPRESSED_BYTES - 1] ?? 0) & 1) === 1;
  const point = concatBytes(new Uint8Array([yIsOdd ? 0x03 : 0x02]), uncompressed.subarray(1, 1 + COORDINATE_BYTES));
  const at = coordinates(point);
  if (!at.ok) return at;
  // The y given must be the y the curve has for this x, not just one of the right parity.
  if (toBigInt(uncompressed.subarray(1 + COORDINATE_BYTES)) !== at.value.y) return fail("not_on_curve");
  return ok(point);
}
