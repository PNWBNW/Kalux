// The cipher work, all of it the browser's own WebCrypto: nothing here implements a cipher.
//
//   seal / open            AES-256-GCM over bytes, a fresh random 12-byte nonce for every seal,
//                          the caller's associated data bound in.
//   wrapDataKey / unwrap   the same cipher over the raw data key (WebCrypto's wrapKey).
//   passphraseKey          PBKDF2-SHA256 over the unlock secret: a key that can only wrap and unwrap.
//   materialKey            HKDF-SHA256 over random key material: the same kind of key, no stretching.
//
// A failed open or unwrap returns null. It never says which part was wrong.

import { type Bytes, randomBytes, utf8 } from "./bytes";

export const KDF_ITERATIONS = 600_000;
/**
 * The most rounds a stored record or a saved-account file may ask for. The rounds are read from
 * the record, so a doctored file could ask for billions and keep the device busy for hours.
 * This app never writes more than KDF_ITERATIONS, and the limit moves with it.
 */
export const MAX_KDF_ITERATIONS = KDF_ITERATIONS * 10;
export const NONCE_BYTES = 12;
export const SALT_BYTES = 16;
export const DATA_KEY_BYTES = 32;
/** AES-GCM's authentication tag, which WebCrypto appends to the ciphertext. */
export const TAG_BYTES = 16;

export type SealedBytes = { nonce: Bytes; data: Bytes };

const subtle = () => globalThis.crypto.subtle;
const DATA_KEY = { name: "AES-GCM", length: 256 } as const;

const gcm = (nonce: Bytes, aad: Bytes) => ({ name: "AES-GCM", iv: nonce, additionalData: aad, tagLength: TAG_BYTES * 8 });

export async function seal(key: CryptoKey, plaintext: Bytes, aad: Bytes): Promise<SealedBytes> {
  const nonce = randomBytes(NONCE_BYTES);
  const data = new Uint8Array(await subtle().encrypt(gcm(nonce, aad), key, plaintext));
  return { nonce, data };
}

/** The plaintext, or null when the ciphertext, the nonce, the key or the associated data is not the one it was sealed with. */
export async function open(key: CryptoKey, sealed: SealedBytes, aad: Bytes): Promise<Bytes | null> {
  if (sealed.nonce.length !== NONCE_BYTES || sealed.data.length < TAG_BYTES) return null;
  try {
    return new Uint8Array(await subtle().decrypt(gcm(sealed.nonce, aad), key, sealed.data));
  } catch {
    return null;
  }
}

/** A new random data key. Extractable only so it can be wrapped; the session gets a non-extractable copy unwrapped from a slot. */
export function newDataKey(): Promise<CryptoKey> {
  return subtle().generateKey(DATA_KEY, true, ["encrypt", "decrypt"]);
}

export async function wrapDataKey(wrappingKey: CryptoKey, dataKey: CryptoKey, aad: Bytes): Promise<SealedBytes> {
  const nonce = randomBytes(NONCE_BYTES);
  const data = new Uint8Array(await subtle().wrapKey("raw", dataKey, wrappingKey, gcm(nonce, aad)));
  return { nonce, data };
}

/**
 * The data key out of a slot, or null when the wrapping key or the associated data is not the
 * slot's. `extractable` is true only where the key is wrapped again straight away (a new
 * passphrase, a new slot); an open session's key never is.
 */
export async function unwrapDataKey(wrappingKey: CryptoKey, sealed: SealedBytes, aad: Bytes, extractable: boolean): Promise<CryptoKey | null> {
  if (sealed.nonce.length !== NONCE_BYTES || sealed.data.length !== DATA_KEY_BYTES + TAG_BYTES) return null;
  try {
    return await subtle().unwrapKey("raw", sealed.data, wrappingKey, gcm(sealed.nonce, aad), DATA_KEY, extractable, ["encrypt", "decrypt"]);
  } catch {
    return null;
  }
}

/** The key the unlock secret wraps the data key with: PBKDF2-SHA256, slow on purpose. */
export async function passphraseKey(secret: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  const material = await subtle().importKey("raw", utf8(secret), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, material, DATA_KEY, false, ["wrapKey", "unwrapKey"]);
}

/**
 * The key some random key material wraps the data key with: HKDF-SHA256 with a random salt and
 * the slot's associated data as the info. No stretching, so the material must be random to begin
 * with (a recovery key's 16 bytes, an added slot's 32).
 */
export async function materialKey(material: Bytes, salt: Bytes, info: Bytes): Promise<CryptoKey> {
  const imported = await subtle().importKey("raw", material, "HKDF", false, ["deriveKey"]);
  return subtle().deriveKey({ name: "HKDF", hash: "SHA-256", salt, info }, imported, DATA_KEY, false, ["wrapKey", "unwrapKey"]);
}

/**
 * True for the kind of key an open account may hold and "stay logged in" may keep: an
 * AES-256-GCM secret key that seals and opens and cannot be read out of the browser.
 */
export function isSessionKey(key: unknown): key is CryptoKey {
  const k = key as Partial<CryptoKey> | null;
  if (typeof k !== "object" || k === null) return false;
  const algorithm = k.algorithm as { name?: unknown; length?: unknown } | undefined;
  return (
    k.extractable === false &&
    k.type === "secret" &&
    algorithm?.name === "AES-GCM" &&
    algorithm.length === DATA_KEY_BYTES * 8 &&
    Array.isArray(k.usages) &&
    k.usages.includes("encrypt") &&
    k.usages.includes("decrypt")
  );
}

/**
 * One key derivation at the cost of a new slot's, thrown away. A failed login runs it when there
 * was nothing to try, so the login form answers a username with no account here about as slowly
 * as a wrong passphrase. That is all it does: the sign-up form, `rolesHeld` and the stored data
 * still say whether a username has an account on this device.
 */
export async function decoyDerivation(iterations: number): Promise<void> {
  const material = await subtle().importKey("raw", utf8("decoy"), "PBKDF2", false, ["deriveBits"]);
  await subtle().deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: randomBytes(SALT_BYTES), iterations }, material, 256);
}
