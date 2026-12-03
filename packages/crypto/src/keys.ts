// ---------------------------------------------------------------------------
// P-256 key pairs for key agreement (ECDH), made and held by WebCrypto.
//
// Which keys can be read out, and why:
//
//   A "session" pair   The private key is not extractable. It lives only as
//                      long as the page keeps the CryptoKey object, and no
//                      code, this package included, can read its bytes. Used
//                      for keys that are needed once (an applicant's
//                      one-time key) and for a saved key after it has been
//                      loaded back (see `importKeyPair`).
//   A "storable" pair  The private key is extractable, for one reason: a key
//                      that has to outlive the session (a posting's hiring
//                      key, an account's conversation key) must be written
//                      to the vault, and WebCrypto only hands over the bytes
//                      of a key that was made extractable. `exportKeyPair`
//                      is the only function that reads them.
//
// A public key is always public: 33 bytes, see point.ts.
//
// The saved form is the public point and the private scalar. Whoever calls
// `exportKeyPair` holds a secret and must hand it straight to the vault and
// wipe the copy (`scalar.fill(0)`). Nothing here logs or stores anything.
// ---------------------------------------------------------------------------

import { type Bytes, isBytes } from "./bytes";
import { fromBase64Url, toBase64Url } from "./encoding";
import { CryptoError, type Result, fail, ok } from "./errors";
import { PUBLIC_KEY_BYTES, compressPoint, decompressPoint } from "./point";

export const PRIVATE_SCALAR_BYTES = 32;

const ECDH = { name: "ECDH", namedCurve: "P-256" } as const;
const subtle = (): SubtleCrypto => globalThis.crypto.subtle;

export type KeyPairKind = "session" | "storable";

/** A key pair in use: the public point, and the private key as WebCrypto holds it. */
export type KeyPair = { readonly publicKey: Bytes; readonly privateKey: CryptoKey };

/** A key pair as the vault keeps it. `scalar` is the private key: 32 secret bytes. */
export type SavedKeyPair = { readonly publicKey: Uint8Array; readonly scalar: Uint8Array };

export function checkKeyPair(pair: KeyPair): KeyPair {
  const key: unknown = pair?.privateKey;
  const usable =
    typeof key === "object" &&
    key !== null &&
    (key as CryptoKey).type === "private" &&
    (key as CryptoKey).algorithm?.name === "ECDH" &&
    (key as CryptoKey).usages?.includes("deriveBits");
  if (!usable || !isBytes(pair.publicKey) || pair.publicKey.length !== PUBLIC_KEY_BYTES) {
    throw new CryptoError("bad_key", "That isn't a key pair this package made");
  }
  return pair;
}

/** A fresh P-256 key pair. "session": the private key can't be read out. "storable": it can, so the vault can keep it. */
export async function generateKeyPair(kind: KeyPairKind): Promise<KeyPair> {
  if (kind !== "session" && kind !== "storable") throw new CryptoError("bad_key", "A key pair is session or storable");
  const pair = await subtle().generateKey(ECDH, kind === "storable", ["deriveBits"]);
  const point = compressPoint(new Uint8Array(await subtle().exportKey("raw", pair.publicKey)));
  if (!point.ok) throw new CryptoError("bad_key", "The platform made a key that isn't on the curve");
  return { publicKey: point.value, privateKey: pair.privateKey };
}

/** The saved form of a storable pair. Throws a CryptoError for a session pair, whose private key can't be read. */
export async function exportKeyPair(pair: KeyPair): Promise<{ publicKey: Bytes; scalar: Bytes }> {
  checkKeyPair(pair);
  if (!pair.privateKey.extractable) throw new CryptoError("bad_key", "A session key can't be saved; make a storable one");
  const jwk = await subtle().exportKey("jwk", pair.privateKey);
  const scalar = fromBase64Url(jwk.d);
  if (scalar === null || scalar.length !== PRIVATE_SCALAR_BYTES) throw new CryptoError("bad_key", "The platform exported a key in a form this package doesn't know");
  return { publicKey: new Uint8Array(pair.publicKey), scalar };
}

/**
 * A key pair back from its saved form. By default it comes back as a
 * session pair: once a saved key is loaded, nothing needs its bytes again,
 * so they stay inside WebCrypto. Pass "storable" only to export it once
 * more. Fails with "bad_key_pair" when the two halves don't belong together
 * or either isn't a valid key. Never throws.
 */
export async function importKeyPair(saved: SavedKeyPair, kind: KeyPairKind = "session"): Promise<Result<KeyPair, "bad_key_pair">> {
  if (typeof saved !== "object" || saved === null) return fail("bad_key_pair");
  if (!isBytes(saved.scalar) || saved.scalar.length !== PRIVATE_SCALAR_BYTES) return fail("bad_key_pair");
  const full = decompressPoint(saved.publicKey);
  if (!full.ok) return fail("bad_key_pair");
  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: toBase64Url(full.value.subarray(1, 33)),
    y: toBase64Url(full.value.subarray(33)),
    d: toBase64Url(saved.scalar),
    ext: true,
  };
  try {
    // The import checks that the scalar is in range and that it makes this public point.
    const privateKey = await subtle().importKey("jwk", jwk, ECDH, kind === "storable", ["deriveBits"]);
    return ok({ publicKey: new Uint8Array(saved.publicKey), privateKey });
  } catch {
    return fail("bad_key_pair");
  } finally {
    jwk.d = "";
  }
}
