// ---------------------------------------------------------------------------
// The pair key: 32 bytes two parties each compute alone, from their own
// private key and the other's public key, and nobody else can.
//
//   shared  = ECDH-P256(my private key, their public key)    the x coordinate, 32 bytes
//   pairKey = HKDF-SHA256(ikm  = shared,
//                         salt = utf8(TAGS.CONVERSATION_PAIR),
//                         info = low(33) ‖ high(33) ‖ u32be(len context) ‖ context)
//
// low and high are the two public keys in bytewise order of their 33-byte
// form, so both parties build the same info and get the same key. Both
// public keys are in the info, so the key belongs to this pair and no
// other. The salt is the purpose, so a key agreed for one purpose is never
// the key for another. `context` is optional bytes both sides know (a
// posting id, say) that keeps one conversation of a pair apart from the
// next; it is empty when not given.
//
// The pair key comes back as plain bytes, and that is deliberate: it is
// hashed into lookup ids, and the vault has to store it for the applicant
// whose one-time private key is gone. The private keys that made it stay in
// WebCrypto.
//
// This agreement authenticates nobody. Whoever supplies a public key can
// agree a key under it; that the key belongs to the person it is said to
// belong to is for the caller to establish (the name registry, the record's
// sender).
// ---------------------------------------------------------------------------

import { type Bytes, compareBytes, concatBytes, isBytes, u32be } from "./bytes";
import { CryptoError, type Result, fail, ok } from "./errors";
import { hkdfBytes } from "./kdf";
import { type KeyPair, checkKeyPair } from "./keys";
import type { Side } from "./lookup";
import { type PointFailure, decompressPoint, parsePublicKey } from "./point";
import { TAGS, type Tag } from "./tags";

const ECDH = { name: "ECDH", namedCurve: "P-256" } as const;
const subtle = (): SubtleCrypto => globalThis.crypto.subtle;

/** What a pair key is for. Each purpose has its own tag, so keys for different purposes never match. */
export type PairPurpose = "conversation";

const PURPOSE_TAG: Record<PairPurpose, Tag> = { conversation: TAGS.CONVERSATION_PAIR };

/** The longest context a pair key can be bound to. */
export const MAX_CONTEXT_BYTES = 128;

export type AgreementFailure = PointFailure | "own_key";

/**
 * ECDH with a public key from outside. The point is checked here and again
 * by WebCrypto on import. The shared secret is returned to the caller, who
 * must wipe it.
 */
export async function sharedSecret(mine: KeyPair, theirs: unknown): Promise<Result<Bytes, PointFailure>> {
  checkKeyPair(mine);
  const full = decompressPoint(theirs);
  if (!full.ok) return full;
  try {
    const theirKey = await subtle().importKey("raw", full.value, ECDH, false, []);
    return ok(new Uint8Array(await subtle().deriveBits({ name: "ECDH", public: theirKey }, mine.privateKey, 256)));
  } catch {
    return fail("not_on_curve");
  }
}

/**
 * Which side I am in a conversation with the holder of `theirs`: "low" when
 * my public key sorts first. The other party gets the opposite answer.
 * Throws a CryptoError when either isn't a public key or the two are the same.
 */
export function sideOf(mine: Uint8Array, theirs: Uint8Array): Side {
  const a = parsePublicKey(mine);
  const b = parsePublicKey(theirs);
  if (!a.ok || !b.ok) throw new CryptoError("bad_key", "A side is worked out from two public keys");
  const order = compareBytes(a.value, b.value);
  if (order === 0) throw new CryptoError("bad_key", "The two public keys are the same");
  return order < 0 ? "low" : "high";
}

/**
 * The pair key I share with the holder of `theirs`, for one purpose. Both
 * parties get the same 32 bytes. Fails (without throwing) when their key
 * isn't a valid public key or is my own; throws a CryptoError when what I
 * passed myself is wrong.
 */
export async function derivePairKey(
  mine: KeyPair,
  theirs: unknown,
  purpose: PairPurpose,
  context: Uint8Array = new Uint8Array(0),
): Promise<Result<Bytes, AgreementFailure>> {
  checkKeyPair(mine);
  const tag = Object.hasOwn(PURPOSE_TAG, purpose) ? PURPOSE_TAG[purpose] : undefined;
  if (tag === undefined) throw new CryptoError("bad_key", "That isn't a purpose a pair key can have");
  if (!isBytes(context) || context.length > MAX_CONTEXT_BYTES) {
    throw new CryptoError("bad_key", `A pair key's context is ${MAX_CONTEXT_BYTES} bytes at most`);
  }
  const their = parsePublicKey(theirs);
  if (!their.ok) return their;
  const order = compareBytes(mine.publicKey, their.value);
  if (order === 0) return fail("own_key");
  const [low, high] = order < 0 ? [mine.publicKey, their.value] : [their.value, mine.publicKey];
  const shared = await sharedSecret(mine, their.value);
  if (!shared.ok) return shared;
  try {
    return ok(await hkdfBytes(shared.value, tag, concatBytes(low, high, u32be(context.length), context)));
  } finally {
    shared.value.fill(0);
  }
}
