// ---------------------------------------------------------------------------
// Byte helpers the rest of the package is built from. Web platform only:
// TextEncoder, TextDecoder and globalThis.crypto, which browsers and Node 22
// both have.
// ---------------------------------------------------------------------------

import { CryptoError } from "./errors";

/** Bytes over a plain ArrayBuffer, which is what WebCrypto takes. */
export type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();
const strictDecoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export const isBytes = (value: unknown): value is Uint8Array => value instanceof Uint8Array;

/** A private copy over a plain ArrayBuffer. */
export function copyBytes(bytes: Uint8Array): Bytes {
  const out = new Uint8Array(bytes.length);
  out.set(bytes);
  return out;
}

/** The parts joined end to end, in order. */
export function concatBytes(...parts: readonly Uint8Array[]): Bytes {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** A whole number from 0 to 4294967295 as four bytes, big end first. */
export function u32be(n: number): Bytes {
  if (!Number.isInteger(n) || n < 0 || n > 0xffff_ffff) {
    throw new CryptoError("bad_bytes", "A length or counter must be a whole number from 0 to 4294967295");
  }
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n, false);
  return out;
}

/** The four bytes at `at`, read big end first. The caller checks the bounds. */
export function readU32be(bytes: Uint8Array, at: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(at, false);
}

/**
 * Text as UTF-8. A string with half of a surrogate pair has no UTF-8 form
 * (the encoder would quietly write U+FFFD in its place, and two different
 * strings would then encode the same), so it is refused.
 */
export function utf8(text: string): Bytes {
  if (typeof text !== "string") throw new CryptoError("bad_bytes", "Expected text");
  const bytes = encoder.encode(text);
  if (strictDecoder.decode(bytes) !== text) throw new CryptoError("bad_bytes", "The text isn't well-formed Unicode");
  return bytes;
}

/** UTF-8 bytes as text, or null when the bytes aren't valid UTF-8. A leading byte order mark is kept, not dropped. */
export function utf8ToText(bytes: Uint8Array): string | null {
  try {
    return strictDecoder.decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Whether two byte strings are equal, in time that depends only on their
 * lengths: every byte of both is read whatever the contents, so the time
 * taken doesn't say where the first difference is. The lengths themselves
 * are not hidden.
 */
export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (!isBytes(a) || !isBytes(b)) return false;
  const length = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/** Bytewise order: negative when `a` sorts first, positive when `b` does, 0 when equal. For public values only. */
export function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const shared = Math.min(a.length, b.length);
  for (let i = 0; i < shared; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return a.length - b.length;
}

/** The largest request the platform's random source takes in one call. */
const RANDOM_CHUNK = 65536;
const MAX_RANDOM_BYTES = 1024 * 1024;

/** `length` bytes from the platform's cryptographic random source. */
export function randomBytes(length: number): Bytes {
  if (!Number.isInteger(length) || length < 0 || length > MAX_RANDOM_BYTES) {
    throw new CryptoError("bad_bytes", `Random bytes come ${MAX_RANDOM_BYTES} at most at a time`);
  }
  const out = new Uint8Array(length);
  for (let at = 0; at < length; at += RANDOM_CHUNK) {
    globalThis.crypto.getRandomValues(out.subarray(at, Math.min(at + RANDOM_CHUNK, length)));
  }
  return out;
}
