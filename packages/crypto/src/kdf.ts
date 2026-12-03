// ---------------------------------------------------------------------------
// HKDF-SHA256 (RFC 5869) through WebCrypto, in the two forms the package
// needs: 32 bytes out, or an AES-256-GCM key that never leaves WebCrypto.
// The salt is always one of this package's domain tags.
// ---------------------------------------------------------------------------

import { type Bytes, copyBytes } from "./bytes";
import { type Tag, tagBytes } from "./tags";

const subtle = (): SubtleCrypto => globalThis.crypto.subtle;

async function material(ikm: Uint8Array): Promise<CryptoKey> {
  const own = copyBytes(ikm);
  try {
    return await subtle().importKey("raw", own, "HKDF", false, ["deriveBits", "deriveKey"]);
  } finally {
    own.fill(0);
  }
}

const params = (salt: Tag, info: Uint8Array) => ({ name: "HKDF", hash: "SHA-256", salt: tagBytes(salt), info: copyBytes(info) });

/** HKDF-SHA256(ikm, salt = utf8(tag), info) as 32 bytes. */
export async function hkdfBytes(ikm: Uint8Array, salt: Tag, info: Uint8Array): Promise<Bytes> {
  return new Uint8Array(await subtle().deriveBits(params(salt, info), await material(ikm), 256));
}

/**
 * HKDF-SHA256(ikm, salt = utf8(tag), info) as an AES-256-GCM key. The key is
 * not extractable: code can seal and open with it and can never read it out.
 */
export async function hkdfAesKey(ikm: Uint8Array, salt: Tag, info: Uint8Array): Promise<CryptoKey> {
  return subtle().deriveKey(params(salt, info), await material(ikm), { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
