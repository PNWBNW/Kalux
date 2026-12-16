// ---------------------------------------------------------------------------
// The hand-off export: the words of an accepted offer's terms, sealed into a
// small file a person carries to a partner app (docs/architecture/HANDOFF.md,
// part 7). The file is opened with the hand-off value of the reader's own
// record and a code Kalux shows once.
//
//   code      = HANDOFF_CODE_LENGTH characters of 0123456789ABCDEFGHJKMNPQRSTVWXYZ
//   password  = hand-off value as 32 bytes, little-endian ‖ the canonical code (ASCII)
//   kdf salt  = utf8(TAGS.HANDOFF_EXPORT) ‖ 0x00 ‖ file_salt(16)
//   key       = PBKDF2-HMAC-SHA256(password, kdf salt, HANDOFF_EXPORT_ROUNDS, 32 bytes)
//   locator   = first 8 bytes of SHA3-256( utf8(TAGS.HANDOFF_LOCATOR) ‖
//                 hand-off value as 32 bytes, little-endian ‖ file_salt )
//   padded    = u16be(len terms) ‖ terms ‖ zero bytes, to the smallest of
//               1,024, 4,096, 8,192 or 20,480 bytes that is at least len terms + 2
//   head      = "KALUX-HO" ‖ 0x01 ‖ locator(8) ‖ file_salt(16) ‖ file_nonce(12)   (45 bytes)
//   file      = head ‖ AES-256-GCM(key, file_nonce, padded, aad = head)          (+ 16-byte tag)
//   text      = "kalux-handoff:" ‖ base64url(file), no padding
//
// A file is 1,085, 4,157, 8,253 or 20,541 bytes. The rounds are fixed by the
// version byte and are not in the file. Every seal draws a new code, salt
// and nonce; nothing here keeps a file or a code.
//
// `openHandoffExport` runs checks 2 to 5 of part 7, in that order: the size,
// the magic and the version; the locator; the code and the key; the padding.
// Checks 6 and 7 (the terms hash the record holds, the strict read and the
// kind) are the caller's, with @kalux/core's `termsHash` and `decodeTerms`:
// this package knows nothing of the terms format. Until check 6 passes the
// bytes returned are not to be trusted: anyone who knows the hand-off value
// can make a file that opens under a code of their own.
//
// The code's length is HANDOFF_CODE_LENGTH, the one place it is set: the
// specification says sixteen, and Joshua may put ten back (part 14,
// question 6), which changes that number and the vector, nothing else.
// ---------------------------------------------------------------------------

import { type Bytes, concatBytes, copyBytes, equalBytes, isBytes, randomBytes } from "./bytes";
import { fromBase64Url, toBase64Url } from "./encoding";
import { CryptoError, type Result, fail, ok } from "./errors";
import { sha3_256 } from "./sha3";
import { TAGS, tagBytes } from "./tags";

/** How many characters a code has (part 7; part 14, question 6). The one place the length is set. */
export const HANDOFF_CODE_LENGTH = 16;
/** The characters a code is drawn from: the recovery key's alphabet (`@kalux/vault`, recovery_code.ts). */
export const HANDOFF_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** The file's version byte. It fixes the rounds, the sizes and everything above. */
export const HANDOFF_EXPORT_VERSION = 0x01;
/** PBKDF2-SHA256 rounds for version 1: the vault's own cost (`KDF_ITERATIONS`). */
export const HANDOFF_EXPORT_ROUNDS = 600_000;
export const HANDOFF_FILE_SALT_BYTES = 16;
export const HANDOFF_FILE_NONCE_BYTES = 12;
export const HANDOFF_LOCATOR_BYTES = 8;
/** magic(8), version(1), locator(8), file_salt(16), file_nonce(12). */
export const HANDOFF_EXPORT_HEADER_BYTES = 45;
const GCM_TAG = 16;
/** The four sizes the padded terms come in. */
export const HANDOFF_PADDED_SIZES = Object.freeze([1_024, 4_096, 8_192, 20_480] as const);
/** The four sizes a file comes in: 1,085, 4,157, 8,253 and 20,541 bytes. Frozen, like the list above: opening checks against them. */
export const HANDOFF_EXPORT_SIZES: readonly number[] = Object.freeze(HANDOFF_PADDED_SIZES.map((n) => HANDOFF_EXPORT_HEADER_BYTES + n + GCM_TAG));
/** The longest terms the largest size holds, with their two length bytes. */
export const MAX_HANDOFF_TERMS_BYTES = HANDOFF_PADDED_SIZES[HANDOFF_PADDED_SIZES.length - 1]! - 2;
/** What the text form starts with. */
export const HANDOFF_TEXT_PREFIX = "kalux-handoff:";

/** ASCII "KALUX-HO". */
const MAGIC = Uint8Array.from("KALUX-HO", (c) => c.charCodeAt(0));
/** The field a hand-off value lives in: Aleo's base field (`@kalux/chain`, field.ts, FIELD_MODULUS). */
const FIELD_MODULUS = 8444461749428370424248824938781546531375899335154063827935233455917409239041n;
/** A typed code longer than this is not looked at. */
const MAX_TYPED_CODE_CHARS = 256;

const subtle = (): SubtleCrypto => globalThis.crypto.subtle;

export type OpenHandoffFailure =
  /** The call was wrong: a hand-off value that is not a field element. */
  | "bad_arguments"
  /** Check 2: not bytes, or a size that is not one of the four. */
  | "bad_size"
  /** Check 2: the magic or the version is not this format's. */
  | "bad_header"
  /** Check 3: the locator is not the one this hand-off value and the file's salt make. */
  | "other_handoff"
  /** Check 4: what was typed is not a code. */
  | "not_a_code"
  /** Check 4: the file does not open under the key this hand-off value and code make. */
  | "does_not_open"
  /** Check 5: the stated length does not fit this size, or a byte after the terms is not 0. */
  | "bad_padding";

// ---- the code ---------------------------------------------------------------------------------

/** A fresh code, canonical: HANDOFF_CODE_LENGTH characters of the alphabet, drawn evenly. */
export function newHandoffCode(): string {
  const bytes = randomBytes(HANDOFF_CODE_LENGTH);
  // 256 is a multiple of 32, so the low five bits of a byte are even over the alphabet.
  const code = Array.from(bytes, (b) => HANDOFF_CODE_ALPHABET.charAt(b & 31)).join("");
  bytes.fill(0);
  return code;
}

/**
 * The code people type, made canonical as the recovery key is read: upper case; white space and
 * dashes removed; I and L read as 1, O as 0. Null unless the result is exactly
 * HANDOFF_CODE_LENGTH characters of the alphabet (so a U is refused).
 */
export function canonicalHandoffCode(typed: unknown): string | null {
  if (typeof typed !== "string" || typed.length > MAX_TYPED_CODE_CHARS) return null;
  const clean = typed.toUpperCase().replace(/[\s-]/g, "").replace(/[IL]/g, "1").replace(/O/g, "0");
  if (clean.length !== HANDOFF_CODE_LENGTH) return null;
  for (const c of clean) if (!HANDOFF_CODE_ALPHABET.includes(c)) return null;
  return clean;
}

/** A canonical code as it is shown once: groups of four joined by dashes ("XXXX-XXXX-XXXX-XXXX"). */
export function showHandoffCode(code: string): string {
  if (canonicalHandoffCode(code) !== code) throw new CryptoError("bad_bytes", "That isn't a canonical code");
  return code.match(/.{1,4}/g)!.join("-");
}

// ---- the values the file is made from ---------------------------------------------------------

const isField = (v: unknown): v is bigint => typeof v === "bigint" && v >= 0n && v < FIELD_MODULUS;

/** A field element as 32 bytes, little end first. */
function fieldLe(v: bigint): Bytes {
  const out = new Uint8Array(32);
  let n = v;
  for (let i = 0; i < 32; i++) {
    out[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  return out;
}

function mustBeField(handoff: unknown): asserts handoff is bigint {
  if (!isField(handoff)) throw new CryptoError("bad_bytes", "A hand-off value is a field element, from 0 below the field's modulus");
}

/** The locator of a file: the first 8 bytes of SHA3-256(tag ‖ hand-off value LE ‖ file_salt). */
export function handoffLocator(handoff: bigint, fileSalt: Uint8Array): Bytes {
  mustBeField(handoff);
  if (!isBytes(fileSalt) || fileSalt.length !== HANDOFF_FILE_SALT_BYTES) throw new CryptoError("bad_bytes", "A file salt is 16 bytes");
  return sha3_256(concatBytes(tagBytes(TAGS.HANDOFF_LOCATOR), fieldLe(handoff), fileSalt)).slice(0, HANDOFF_LOCATOR_BYTES);
}

/** The PBKDF2 password and salt of part 7. The caller overwrites the password once it is imported. */
function handoffKdfInputs(handoff: bigint, code: string, fileSalt: Uint8Array): { password: Bytes; salt: Bytes } {
  return {
    password: concatBytes(fieldLe(handoff), Uint8Array.from(code, (c) => c.charCodeAt(0))),
    salt: concatBytes(tagBytes(TAGS.HANDOFF_EXPORT), new Uint8Array([0x00]), fileSalt),
  };
}

/**
 * The key's 32 bytes, from a canonical code. For the test vector only: exported from this module,
 * never from the package, and used by nothing here. Sealing and opening derive the key with
 * `handoffKey`, so it never exists as bytes in this code.
 */
export async function handoffKeyBytes(handoff: bigint, code: string, fileSalt: Uint8Array): Promise<Bytes> {
  const { password, salt } = handoffKdfInputs(handoff, code, fileSalt);
  try {
    const material = await subtle().importKey("raw", password, "PBKDF2", false, ["deriveBits"]);
    return new Uint8Array(await subtle().deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: HANDOFF_EXPORT_ROUNDS }, material, 256));
  } finally {
    password.fill(0);
  }
}

/** The AES-256-GCM key, derived straight into a key that cannot be read out (as the vault derives its own). */
async function handoffKey(handoff: bigint, code: string, fileSalt: Uint8Array): Promise<CryptoKey> {
  const { password, salt } = handoffKdfInputs(handoff, code, fileSalt);
  try {
    const material = await subtle().importKey("raw", password, "PBKDF2", false, ["deriveKey"]);
    return await subtle().deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: HANDOFF_EXPORT_ROUNDS }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  } finally {
    password.fill(0);
  }
}

/** The size the terms are padded to: the smallest of the four that is at least their length plus 2, or null when none is. */
function paddedSizeFor(termsLength: number): number | null {
  return HANDOFF_PADDED_SIZES.find((n) => n >= termsLength + 2) ?? null;
}

// ---- sealing ----------------------------------------------------------------------------------

/**
 * A file from all its inputs. Internal: exported from this module for the test vector only. The
 * code must be canonical; the caller of the package goes through `sealHandoffExport`, which draws
 * the code, the salt and the nonce.
 */
export async function sealHandoffExportWith(handoff: bigint, code: string, fileSalt: Uint8Array, fileNonce: Uint8Array, terms: Uint8Array): Promise<Bytes> {
  mustBeField(handoff);
  if (canonicalHandoffCode(code) !== code) throw new CryptoError("bad_bytes", "That isn't a canonical code");
  if (!isBytes(fileNonce) || fileNonce.length !== HANDOFF_FILE_NONCE_BYTES) throw new CryptoError("bad_bytes", "A file nonce is 12 bytes");
  if (!isBytes(terms) || terms.length === 0) throw new CryptoError("bad_bytes", "There are no terms to export");
  const size = paddedSizeFor(terms.length);
  if (size === null) throw new CryptoError("too_large", `Terms of more than ${MAX_HANDOFF_TERMS_BYTES} bytes don't fit an export`);
  const head = concatBytes(MAGIC, new Uint8Array([HANDOFF_EXPORT_VERSION]), handoffLocator(handoff, fileSalt), fileSalt, fileNonce);
  const padded = new Uint8Array(size);
  padded[0] = terms.length >> 8;
  padded[1] = terms.length & 0xff;
  padded.set(terms, 2);
  try {
    const key = await handoffKey(handoff, code, fileSalt);
    const sealed = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv: copyBytes(fileNonce), additionalData: head, tagLength: 128 }, key, padded));
    return concatBytes(head, sealed);
  } finally {
    padded.fill(0);
  }
}

/** Seals the terms for the holder of this hand-off value. Draws a new code, file salt and nonce each time; returns the file and the canonical code, to be shown once and kept nowhere. */
export async function sealHandoffExport(handoff: bigint, terms: Uint8Array): Promise<{ readonly file: Bytes; readonly code: string }> {
  const code = newHandoffCode();
  const file = await sealHandoffExportWith(handoff, code, randomBytes(HANDOFF_FILE_SALT_BYTES), randomBytes(HANDOFF_FILE_NONCE_BYTES), terms);
  return { file, code };
}

// ---- opening ----------------------------------------------------------------------------------

/**
 * Checks 2 to 5 of part 7 against the reader's own hand-off value and the code typed in, in that
 * order. Returns the terms bytes, which the caller then holds to the record's terms hash (check 6)
 * before reading them (check 7). Never throws.
 */
export async function openHandoffExport(handoff: bigint, typedCode: string, file: Uint8Array): Promise<Result<Bytes, OpenHandoffFailure>> {
  if (!isField(handoff)) return fail("bad_arguments");
  // Check 2: the size, then the magic and the version.
  if (!isBytes(file) || !HANDOFF_EXPORT_SIZES.includes(file.length)) return fail("bad_size");
  const head = copyBytes(file.subarray(0, HANDOFF_EXPORT_HEADER_BYTES));
  if (!equalBytes(head.subarray(0, MAGIC.length), MAGIC) || head[MAGIC.length] !== HANDOFF_EXPORT_VERSION) return fail("bad_header");
  // Check 3: the locator.
  const locatorAt = MAGIC.length + 1;
  const saltAt = locatorAt + HANDOFF_LOCATOR_BYTES;
  const nonceAt = saltAt + HANDOFF_FILE_SALT_BYTES;
  const fileSalt = head.slice(saltAt, nonceAt);
  if (!equalBytes(head.subarray(locatorAt, saltAt), handoffLocator(handoff, fileSalt))) return fail("other_handoff");
  // Check 4: the code, then the key.
  const code = canonicalHandoffCode(typedCode);
  if (code === null) return fail("not_a_code");
  let padded: Bytes;
  try {
    const key = await handoffKey(handoff, code, fileSalt);
    const iv = head.slice(nonceAt, HANDOFF_EXPORT_HEADER_BYTES);
    padded = new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv, additionalData: head, tagLength: 128 }, key, copyBytes(file.subarray(HANDOFF_EXPORT_HEADER_BYTES))));
  } catch {
    return fail("does_not_open");
  }
  // Check 5: the stated length fits this size and no smaller one, and every byte after the terms is 0.
  try {
    const length = ((padded[0] as number) << 8) | (padded[1] as number);
    if (paddedSizeFor(length) !== padded.length) return fail("bad_padding");
    let stray = 0;
    for (let i = 2 + length; i < padded.length; i++) stray |= padded[i] as number;
    if (stray !== 0) return fail("bad_padding");
    return ok(padded.slice(2, 2 + length));
  } finally {
    padded.fill(0);
  }
}

// ---- the text form ----------------------------------------------------------------------------

/** A file as text: the prefix and the file in base64url without padding. */
export function handoffExportText(file: Uint8Array): string {
  if (!isBytes(file) || !HANDOFF_EXPORT_SIZES.includes(file.length)) throw new CryptoError("bad_bytes", "That isn't the size of an export");
  return HANDOFF_TEXT_PREFIX + toBase64Url(file);
}

/**
 * The file's bytes from its text form, or null when the text isn't one. White space and line
 * breaks are dropped first; the size is `openHandoffExport`'s to check.
 */
export function readHandoffExportText(text: unknown): Bytes | null {
  if (typeof text !== "string") return null;
  const flat = text.replace(/\s+/g, "");
  if (!flat.startsWith(HANDOFF_TEXT_PREFIX)) return null;
  return fromBase64Url(flat.slice(HANDOFF_TEXT_PREFIX.length));
}
