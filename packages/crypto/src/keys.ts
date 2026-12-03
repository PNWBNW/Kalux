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
//
// WebCrypto takes and gives a private key's bytes only inside a JSON Web
// Key, where the scalar is base64url text. That text is a JavaScript string
// and can't be overwritten; it lasts until the platform collects it.
//
// Loading a saved pair checks that its two halves belong together, and does
// not leave that to the platform alone (see `importKeyPair`).
// ---------------------------------------------------------------------------

import { type Bytes, equalBytes, isBytes } from "./bytes";
import { fromBase64Url, fromHex, toBase64Url } from "./encoding";
import { CryptoError, type Result, fail, ok } from "./errors";
import { PUBLIC_KEY_BYTES, compressPoint, decompressPoint } from "./point";

export const PRIVATE_SCALAR_BYTES = 32;

const ECDH = { name: "ECDH", namedCurve: "P-256" } as const;
const subtle = (): SubtleCrypto => globalThis.crypto.subtle;

/** The order n of P-256's group (FIPS 186-4, D.1.2.3), big end first. A private scalar is from 1 to n - 1. */
const ORDER = fromHex("ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551") as Bytes;
/** The base point G of P-256 (FIPS 186-4, D.1.2.3), as the uncompressed point 0x04 ‖ x ‖ y. */
const BASE_POINT = fromHex(
  "046b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2964fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5",
) as Bytes;

/** Whether 0 < scalar < n. Every byte is read whatever the value, with no branch on any of them. */
function scalarInRange(scalar: Uint8Array): boolean {
  let borrow = 0;
  let any = 0;
  for (let i = PRIVATE_SCALAR_BYTES - 1; i >= 0; i--) {
    const byte = scalar[i] ?? 0;
    // The borrow out of this byte of scalar - n: 1 when the difference so far is negative.
    borrow = ((byte - (ORDER[i] ?? 0) - borrow) >> 8) & 1;
    any |= byte;
  }
  return borrow === 1 && any !== 0;
}

/**
 * Whether a private key is the key of the point with this x coordinate.
 * Agreement with the base point gives the x coordinate of scalar·G, which
 * is the x coordinate of the scalar's own public key.
 */
async function makesPublicX(privateKey: CryptoKey, x: Uint8Array): Promise<boolean> {
  const base = await subtle().importKey("raw", BASE_POINT, ECDH, false, []);
  const own = new Uint8Array(await subtle().deriveBits({ name: "ECDH", public: base }, privateKey, 256));
  return equalBytes(own, x);
}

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
 *
 * That the scalar belongs to the public point is checked three times: the
 * scalar must be from 1 to n - 1; the platform checks the pair when it
 * imports it (Node and Chromium do; not every platform is known to); and
 * the loaded key must make the saved point's x coordinate when it is put to
 * the curve's base point. The last check is this package's own and runs
 * everywhere. Key agreement only ever gives an x coordinate, so on its own
 * it can't tell a point from its mirror image (the same x, the other y):
 * for a pair saved with the wrong first byte, the platform's check is the
 * only one.
 */
export async function importKeyPair(saved: SavedKeyPair, kind: KeyPairKind = "session"): Promise<Result<KeyPair, "bad_key_pair">> {
  if (typeof saved !== "object" || saved === null) return fail("bad_key_pair");
  if (!isBytes(saved.scalar) || saved.scalar.length !== PRIVATE_SCALAR_BYTES) return fail("bad_key_pair");
  if (!scalarInRange(saved.scalar)) return fail("bad_key_pair");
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
    const privateKey = await subtle().importKey("jwk", jwk, ECDH, kind === "storable", ["deriveBits"]);
    if (!(await makesPublicX(privateKey, full.value.subarray(1, 33)))) return fail("bad_key_pair");
    return ok({ publicKey: new Uint8Array(saved.publicKey), privateKey });
  } catch {
    return fail("bad_key_pair");
  } finally {
    // Drops this reference to the text. The text itself can't be overwritten.
    jwk.d = "";
  }
}
