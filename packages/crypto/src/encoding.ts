// ---------------------------------------------------------------------------
// Hex and base64url, each with one accepted spelling per byte string.
//
//   hex        lower-case, two characters a byte, no prefix
//   base64url  the URL-safe alphabet (RFC 4648 section 5), no padding, and
//              the unused bits of the last character must be zero
//
// A decoder returns null for anything else, so two different strings never
// decode to the same bytes and a decoded value always encodes back to the
// string it came from.
// ---------------------------------------------------------------------------

import { type Bytes, isBytes } from "./bytes";
import { CryptoError } from "./errors";

const HEX_DIGITS = "0123456789abcdef";
const HEX_SHAPE = /^(?:[0-9a-f]{2})*$/;

const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64_SHAPE = /^[A-Za-z0-9_-]*$/;
const B64_VALUE = new Map<string, number>(Array.from(B64_ALPHABET, (c, i) => [c, i]));

/** Decoders refuse longer text than this, so a hostile string can't make them allocate without limit. */
export const MAX_ENCODED_CHARS = 4 * 1024 * 1024;

function mustBeBytes(bytes: unknown): asserts bytes is Uint8Array {
  if (!isBytes(bytes)) throw new CryptoError("bad_bytes", "Expected bytes");
}

/** Bytes as lower-case hex. */
export function toHex(bytes: Uint8Array): string {
  mustBeBytes(bytes);
  let out = "";
  for (const b of bytes) out += HEX_DIGITS.charAt(b >> 4) + HEX_DIGITS.charAt(b & 15);
  return out;
}

/** The bytes of a lower-case hex string, or null when it isn't one. */
export function fromHex(text: unknown): Bytes | null {
  if (typeof text !== "string" || text.length > MAX_ENCODED_CHARS || !HEX_SHAPE.test(text)) return null;
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = (HEX_DIGITS.indexOf(text.charAt(2 * i)) << 4) | HEX_DIGITS.indexOf(text.charAt(2 * i + 1));
  }
  return out;
}

/** Bytes as base64url without padding. */
export function toBase64Url(bytes: Uint8Array): string {
  mustBeBytes(bytes);
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64_ALPHABET.charAt(n >> 18) + B64_ALPHABET.charAt((n >> 12) & 63) + B64_ALPHABET.charAt((n >> 6) & 63) + B64_ALPHABET.charAt(n & 63);
  }
  const left = bytes.length - i;
  if (left === 1) {
    const n = (bytes[i] ?? 0) << 16;
    out += B64_ALPHABET.charAt(n >> 18) + B64_ALPHABET.charAt((n >> 12) & 63);
  } else if (left === 2) {
    const n = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8);
    out += B64_ALPHABET.charAt(n >> 18) + B64_ALPHABET.charAt((n >> 12) & 63) + B64_ALPHABET.charAt((n >> 6) & 63);
  }
  return out;
}

/** The bytes of an unpadded base64url string, or null when it isn't one. */
export function fromBase64Url(text: unknown): Bytes | null {
  if (typeof text !== "string" || text.length > MAX_ENCODED_CHARS || !B64_SHAPE.test(text)) return null;
  const tail = text.length % 4;
  if (tail === 1) return null;
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  const value = (at: number): number => B64_VALUE.get(text.charAt(at)) ?? 0;
  let o = 0;
  let i = 0;
  for (; i + 3 < text.length; i += 4) {
    const n = (value(i) << 18) | (value(i + 1) << 12) | (value(i + 2) << 6) | value(i + 3);
    out[o++] = n >> 16;
    out[o++] = (n >> 8) & 255;
    out[o++] = n & 255;
  }
  if (tail === 2) {
    const n = (value(i) << 18) | (value(i + 1) << 12);
    if ((n & 0xffff) !== 0) return null;
    out[o++] = n >> 16;
  } else if (tail === 3) {
    const n = (value(i) << 18) | (value(i + 1) << 12) | (value(i + 2) << 6);
    if ((n & 0xff) !== 0) return null;
    out[o++] = n >> 16;
    out[o++] = (n >> 8) & 255;
  }
  return out;
}
