// ---------------------------------------------------------------------------
// The hybrid pair key: P-256 ECDH and ML-KEM (FIPS 203) together, so an
// attacker must break both. P-256 holds against today's computers; ML-KEM is
// designed to hold against a quantum computer, so a conversation recorded now
// cannot be opened later by breaking P-256 alone.
//
// Two messages, as before:
//
//   offer   the initiator's half: alg(1) ‖ P-256 public key(33) ‖ ML-KEM encapsulation key
//   answer  the responder's half: alg(1) ‖ P-256 public key(33) ‖ ML-KEM ciphertext
//
// The initiator makes a P-256 pair and an ML-KEM pair (from a 64-byte seed)
// and sends the offer. The responder checks it, does ECDH with its own P-256
// key, encapsulates to the encapsulation key, and sends the answer. Both then
// have the two shared secrets and derive:
//
//   ikm     = 0x01 ‖ u32be(32) ‖ ecdh_shared(32) ‖ 0x02 ‖ u32be(32) ‖ mlkem_shared(32)
//   info    = alg(1) ‖ u32be(len context) ‖ context
//             ‖ initiator P-256(33) ‖ responder P-256(33)
//             ‖ SHA-256(ek)(32) ‖ SHA-256(ct)(32)
//   pairKey = HKDF-SHA256(ikm, salt = utf8(tag of the purpose), info)    32 bytes
//
// The encapsulation key and the ciphertext go into the info as their SHA-256
// digests, not whole: WebCrypto's HKDF in Node refuses an info longer than
// 1,024 bytes, and a digest binds them as firmly (SHA-256 is collision
// resistant, and each digest has its fixed place).
//
// Every secret is in the extract step, so the key stays unknown while either
// one is; everything that travelled is in the info in a fixed role, so no
// part (either P-256 key, the encapsulation key, the ciphertext, the
// algorithm) can be changed, swapped or dropped without changing the key.
//
// The algorithm id, one byte:
//
//   1  P-256 + ML-KEM-768   encapsulation key 1,184 bytes, ciphertext 1,088. The only one accepted.
//   2  P-256 + ML-KEM-1024  encapsulation key 1,568 bytes, ciphertext 1,568. Reserved: refused today,
//                           and every size limit here and in the programs leaves room for it.
//
// Any other id, any length that is not exactly the algorithm's, a P-256 key
// that is not a point on the curve, or an encapsulation key that fails FIPS
// 203's modulus check is refused. There is no P-256-only form: an offer or an
// answer without its ML-KEM part is the wrong length and is refused, so a
// conversation can never be downgraded to P-256 alone.
//
// ML-KEM's decapsulation never fails: a changed ciphertext gives a different
// shared secret (implicit rejection), so a different pair key, and the first
// message sealed under the responder's key does not open.
//
// What is secret, and where it lives: the P-256 private key (a WebCrypto key,
// saved by the vault as its scalar) and the ML-KEM seed (64 bytes, which the
// vault keeps; the decapsulation key is made from it when needed and wiped).
// The pair key comes back as bytes, as `derivePairKey`'s does, because the
// vault stores it. Nothing here logs.
//
// This agreement authenticates nobody. Who sent an offer or an answer is for
// the caller to establish (Kalux's signed hello record names its sender's
// account).
//
// A responder that keeps its P-256 scalar (a conversation's key pair, kept in
// the vault) can answer with `answerOfferDerived`: the encapsulation's 32
// random bytes are then derived, not drawn,
//
//   m = HKDF-SHA256(ikm = the responder's P-256 scalar(32),
//                   salt = utf8(TAGS.HYBRID_ENCAPS), info = SHA-256(offer))
//
// so the same scalar and the same offer always give the same answer and the
// same pair key. A second device holding the scalar and the offer can make the
// pair key again. m stays secret while the scalar does: HKDF under a secret
// key is a pseudorandom function, and the tag keeps it apart from every other
// use of the scalar.
//
// An answer can say which offer it answers by `offerTag(offer)`, the first 16
// bytes of SHA-256 of the offer, so the initiator can tell an answer to
// another offer (made on another device) from one to its own.
// ---------------------------------------------------------------------------

import { sha256 } from "@noble/hashes/sha2.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { sharedSecret } from "./agreement";
import { type Bytes, concatBytes, copyBytes, equalBytes, isBytes, randomBytes, u32be } from "./bytes";
import { CryptoError, type Result, fail, ok } from "./errors";
import { hkdfBytes } from "./kdf";
import { type KeyPair, PRIVATE_SCALAR_BYTES, type SavedKeyPair, checkKeyPair, importKeyPair } from "./keys";
import { PUBLIC_KEY_BYTES, parsePublicKey } from "./point";
import { TAGS, type Tag } from "./tags";

/** The algorithm ids. A retired id is never reused. */
export const HYBRID_ALG = {
  /** P-256 and ML-KEM-768. Accepted. */
  P256_ML_KEM_768: 1,
  /** P-256 and ML-KEM-1024. Reserved: refused today. */
  P256_ML_KEM_1024: 2,
} as const;

export type HybridAlg = (typeof HYBRID_ALG)[keyof typeof HYBRID_ALG];

/** The sizes of each algorithm's ML-KEM parts (FIPS 203, Table 3). */
const SIZES = {
  [HYBRID_ALG.P256_ML_KEM_768]: { ek: 1184, ct: 1088 },
  [HYBRID_ALG.P256_ML_KEM_1024]: { ek: 1568, ct: 1568 },
} as const;

/** The algorithm this code makes and accepts. */
export const HYBRID_DEFAULT_ALG = HYBRID_ALG.P256_ML_KEM_768;
const ACCEPTED: readonly number[] = [HYBRID_ALG.P256_ML_KEM_768];
const RESERVED: readonly number[] = [HYBRID_ALG.P256_ML_KEM_1024];

export const KEM_SEED_BYTES = 64;
const KEM_SHARED_BYTES = 32;
const ECDH_SHARED_BYTES = 32;
const HEAD_BYTES = 1 + PUBLIC_KEY_BYTES;

/** An ML-KEM-768 offer: 1,218 bytes. */
export const HYBRID_OFFER_BYTES = HEAD_BYTES + SIZES[HYBRID_ALG.P256_ML_KEM_768].ek;
/** An ML-KEM-768 answer: 1,122 bytes. */
export const HYBRID_ANSWER_BYTES = HEAD_BYTES + SIZES[HYBRID_ALG.P256_ML_KEM_768].ct;
/** The longest offer or answer any id (accepted or reserved) has: 1,602 bytes, ML-KEM-1024's. Sizes elsewhere leave room for it. */
export const MAX_HYBRID_BYTES = HEAD_BYTES + SIZES[HYBRID_ALG.P256_ML_KEM_1024].ek;
/** The longest context a hybrid pair key can be bound to. */
export const MAX_HYBRID_CONTEXT_BYTES = 128;

/** The offer's length for an id, accepted or reserved, or null for an unknown id. For code that sizes storage. */
export function hybridOfferBytes(alg: number): number | null {
  return alg === HYBRID_ALG.P256_ML_KEM_768 || alg === HYBRID_ALG.P256_ML_KEM_1024 ? HEAD_BYTES + SIZES[alg].ek : null;
}

/** What a hybrid pair key is for. Each purpose has its own tag as the salt. */
export type HybridPurpose = "conversation" | "application" | "opportunity";

const PURPOSE_TAG: Record<HybridPurpose, Tag> = {
  conversation: TAGS.HYBRID_CONVERSATION_PAIR,
  application: TAGS.HYBRID_APPLICATION_PAIR,
  opportunity: TAGS.HYBRID_OPPORTUNITY_PAIR,
};

export type HybridFailure =
  /** Not bytes, or empty. */
  | "malformed"
  /** An algorithm id this code does not know. */
  | "unknown_algorithm"
  /** An id held for later (2, ML-KEM-1024): refused today. */
  | "reserved_algorithm"
  /** Not exactly the algorithm's length: a part missing, cut short or with bytes after it. */
  | "bad_length"
  /** The P-256 part is not a point on the curve in the form this app uses. */
  | "bad_point"
  /** The encapsulation key fails FIPS 203's modulus check. */
  | "bad_kem_key"
  /** The answer carries the initiator's own P-256 key. */
  | "own_key";

export type ParsedOffer = { readonly alg: HybridAlg; readonly p256: Bytes; readonly ek: Bytes };
export type ParsedAnswer = { readonly alg: HybridAlg; readonly p256: Bytes; readonly ct: Bytes };

function kemOf(alg: number) {
  // Only ML-KEM-768 is accepted, so only it is ever used. ML-KEM-1024 joins here, with an app change only.
  if (alg !== HYBRID_ALG.P256_ML_KEM_768) throw new CryptoError("bad_key", "That algorithm is not accepted");
  return ml_kem768;
}

/** The first byte and the P-256 part of an offer or an answer, checked; the rest is the ML-KEM part. */
function readHead(bytes: unknown, part: "ek" | "ct"): Result<{ alg: HybridAlg; p256: Bytes; rest: Bytes }, HybridFailure> {
  if (!isBytes(bytes) || bytes.length === 0) return fail("malformed");
  const alg = bytes[0] as number;
  if (RESERVED.includes(alg)) return fail("reserved_algorithm");
  if (!ACCEPTED.includes(alg)) return fail("unknown_algorithm");
  const sizes = SIZES[alg as HybridAlg];
  if (bytes.length !== HEAD_BYTES + sizes[part]) return fail("bad_length");
  const point = parsePublicKey(bytes.subarray(1, HEAD_BYTES));
  if (!point.ok) return fail("bad_point");
  return ok({ alg: alg as HybridAlg, p256: point.value, rest: copyBytes(bytes.subarray(HEAD_BYTES)) });
}

/** Whether an encapsulation key passes FIPS 203's modulus check (section 7.2): every 12-bit coefficient below q = 3329. */
function kemKeyOk(ek: Uint8Array): boolean {
  const t = ek.length - 32; // then ρ, 32 bytes
  for (let i = 0; i < t; i += 3) {
    const a = (ek[i] as number) | (((ek[i + 1] as number) & 0x0f) << 8);
    const b = ((ek[i + 1] as number) >> 4) | ((ek[i + 2] as number) << 4);
    if (a >= 3329 || b >= 3329) return false;
  }
  return true;
}

/** An offer from outside, every part checked. Never throws. */
export function parseOffer(bytes: unknown): Result<ParsedOffer, HybridFailure> {
  const head = readHead(bytes, "ek");
  if (!head.ok) return head;
  if (!kemKeyOk(head.value.rest)) return fail("bad_kem_key");
  return ok({ alg: head.value.alg, p256: head.value.p256, ek: head.value.rest });
}

/** An answer from outside, every part checked. Never throws. */
export function parseAnswer(bytes: unknown): Result<ParsedAnswer, HybridFailure> {
  const head = readHead(bytes, "ct");
  if (!head.ok) return head;
  return ok({ alg: head.value.alg, p256: head.value.p256, ct: head.value.rest });
}

/** 64 fresh random bytes: the seed an ML-KEM key pair is made from. Secret: it goes to the vault. */
export const newKemSeed = (): Bytes => randomBytes(KEM_SEED_BYTES);

function checkSeed(seed: unknown): Uint8Array {
  if (!isBytes(seed) || seed.length !== KEM_SEED_BYTES) throw new CryptoError("bad_key", `An ML-KEM seed is ${KEM_SEED_BYTES} bytes`);
  return seed;
}

/** The ML-KEM key pair a seed makes. The caller wipes the secret key. */
function kemKeys(alg: HybridAlg, seed: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array } {
  return kemOf(alg).keygen(copyBytes(seed));
}

/**
 * The offer for a P-256 public key and an ML-KEM seed: alg ‖ P-256 ‖ the seed's encapsulation key.
 * Throws a CryptoError for the caller's own mistakes: a key that is not a public key, a seed of
 * the wrong length, an algorithm that is not accepted.
 */
export function hybridOffer(p256PublicKey: Uint8Array, kemSeed: Uint8Array, alg: number = HYBRID_DEFAULT_ALG): Bytes {
  const point = parsePublicKey(p256PublicKey);
  if (!point.ok) throw new CryptoError("bad_key", "An offer's P-256 part must be a public key");
  if (!ACCEPTED.includes(alg)) throw new CryptoError("bad_key", "That algorithm is not accepted");
  const keys = kemKeys(alg as HybridAlg, checkSeed(kemSeed));
  keys.secretKey.fill(0);
  return concatBytes(Uint8Array.of(alg), point.value, keys.publicKey);
}

function checkContext(context: unknown): Uint8Array {
  if (!isBytes(context) || context.length > MAX_HYBRID_CONTEXT_BYTES) {
    throw new CryptoError("bad_key", `A pair key's context is ${MAX_HYBRID_CONTEXT_BYTES} bytes at most`);
  }
  return context;
}

function purposeTag(purpose: HybridPurpose): Tag {
  const tag = Object.hasOwn(PURPOSE_TAG, purpose) ? PURPOSE_TAG[purpose] : undefined;
  if (tag === undefined) throw new CryptoError("bad_key", "That isn't a purpose a hybrid pair key can have");
  return tag;
}

/** The combiner (the top of this file). Wipes its own copies of the secrets. */
async function combine(input: {
  purpose: HybridPurpose;
  context: Uint8Array;
  alg: HybridAlg;
  initiator: Uint8Array;
  responder: Uint8Array;
  ek: Uint8Array;
  ct: Uint8Array;
  ecdh: Uint8Array;
  kem: Uint8Array;
}): Promise<Bytes> {
  if (input.ecdh.length !== ECDH_SHARED_BYTES || input.kem.length !== KEM_SHARED_BYTES) throw new CryptoError("bad_key", "A shared secret is 32 bytes");
  const ikm = concatBytes(Uint8Array.of(0x01), u32be(input.ecdh.length), input.ecdh, Uint8Array.of(0x02), u32be(input.kem.length), input.kem);
  const info = concatBytes(
    Uint8Array.of(input.alg),
    u32be(input.context.length),
    input.context,
    input.initiator,
    input.responder,
    sha256(input.ek),
    sha256(input.ct),
  );
  try {
    return await hkdfBytes(ikm, purposeTag(input.purpose), info);
  } finally {
    ikm.fill(0);
  }
}

export type AnsweredOffer = {
  /** What travels back to the initiator. */
  readonly answer: Bytes;
  /** The pair key. Secret; the caller keeps it in the vault and wipes this copy. */
  readonly pairKey: Bytes;
};

type AnswerInput = {
  /** The responder's P-256 pair: the conversation's key pair, or a one-time key. */
  mine: KeyPair;
  /** The initiator's offer, as it arrived. */
  offer: unknown;
  purpose: HybridPurpose;
  context?: Uint8Array;
};

/**
 * The responder's side: ECDH with the offer's P-256 key, an encapsulation to its ML-KEM key, and
 * the pair key. Fails (without throwing) on an offer that is refused or carries the responder's
 * own P-256 key; throws a CryptoError for the caller's own mistakes.
 */
export async function answerOffer(input: AnswerInput): Promise<Result<AnsweredOffer, HybridFailure>> {
  return answerWith(input, undefined);
}

/**
 * As `answerOffer`, with the encapsulation's 32 random bytes given. Not exported from the package:
 * `answerOfferDerived` and the known-answer tests use it; the app never gives randomness itself.
 */
export async function answerWith(input: AnswerInput, randomness: Uint8Array | undefined): Promise<Result<AnsweredOffer, HybridFailure>> {
  const mine = checkKeyPair(input.mine);
  const context = checkContext(input.context ?? new Uint8Array(0));
  purposeTag(input.purpose);
  const offer = parseOffer(input.offer);
  if (!offer.ok) return offer;
  if (equalBytes(offer.value.p256, mine.publicKey)) return fail("own_key");
  const ecdh = await sharedSecret(mine, offer.value.p256);
  if (!ecdh.ok) return fail("bad_point");
  let enc: { cipherText: Uint8Array; sharedSecret: Uint8Array } | undefined;
  try {
    try {
      enc = kemOf(offer.value.alg).encapsulate(offer.value.ek, randomness === undefined ? undefined : copyBytes(randomness));
    } catch {
      return fail("bad_kem_key");
    }
    const ct = copyBytes(enc.cipherText);
    const pairKey = await combine({
      purpose: input.purpose,
      context,
      alg: offer.value.alg,
      initiator: offer.value.p256,
      responder: mine.publicKey,
      ek: offer.value.ek,
      ct,
      ecdh: ecdh.value,
      kem: enc.sharedSecret,
    });
    return ok({ answer: concatBytes(Uint8Array.of(offer.value.alg), mine.publicKey, ct), pairKey });
  } finally {
    ecdh.value.fill(0);
    enc?.sharedSecret.fill(0);
  }
}

/** The bytes `offerTag` gives: the first 16 bytes of SHA-256 of an offer. */
export const OFFER_TAG_BYTES = 16;

/** What an answer names to say which offer it answers: the first 16 bytes of SHA-256 of the offer's bytes. */
export function offerTag(offer: Uint8Array): Bytes {
  if (!isBytes(offer) || offer.length === 0) throw new CryptoError("bad_key", "An offer is bytes");
  return sha256(offer).slice(0, OFFER_TAG_BYTES);
}

/**
 * As `answerOffer`, with the encapsulation's randomness derived from the responder's saved P-256
 * pair and the offer (the top of this file), never given by the caller: the same pair and offer
 * always make the same answer and pair key. Throws a CryptoError for a saved pair that does not
 * import; fails as `answerOffer` does otherwise.
 */
export async function answerOfferDerived(input: {
  mine: SavedKeyPair;
  offer: unknown;
  purpose: HybridPurpose;
  context?: Uint8Array;
}): Promise<Result<AnsweredOffer, HybridFailure>> {
  const saved = input.mine;
  if (!saved || !isBytes(saved.scalar) || saved.scalar.length !== PRIVATE_SCALAR_BYTES) throw new CryptoError("bad_key", "A saved key pair's scalar is 32 bytes");
  const pair = await importKeyPair(saved);
  if (!pair.ok) throw new CryptoError("bad_key", "That saved key pair does not import");
  const offer = parseOffer(input.offer);
  if (!offer.ok) return offer;
  const randomness = await hkdfBytes(saved.scalar, TAGS.HYBRID_ENCAPS, sha256(input.offer as Uint8Array));
  try {
    return await answerWith({ ...input, mine: pair.value }, randomness);
  } finally {
    randomness.fill(0);
  }
}

/**
 * The initiator's side: the pair key from its own P-256 pair, its ML-KEM seed and the answer.
 * The offer is made again from the two, so the key binds the offer this side sent. Fails (without
 * throwing) on an answer that is refused, of another algorithm than the offer, or carrying this
 * side's own P-256 key. A changed ciphertext is not refused: ML-KEM gives another shared secret,
 * so another pair key, and the first message does not open.
 */
export async function completeOffer(input: {
  mine: KeyPair;
  kemSeed: Uint8Array;
  answer: unknown;
  purpose: HybridPurpose;
  context?: Uint8Array;
  alg?: number;
}): Promise<Result<Bytes, HybridFailure>> {
  const mine = checkKeyPair(input.mine);
  const context = checkContext(input.context ?? new Uint8Array(0));
  purposeTag(input.purpose);
  const seed = checkSeed(input.kemSeed);
  const alg = input.alg ?? HYBRID_DEFAULT_ALG;
  if (!ACCEPTED.includes(alg)) throw new CryptoError("bad_key", "That algorithm is not accepted");
  const answer = parseAnswer(input.answer);
  if (!answer.ok) return answer;
  if (answer.value.alg !== alg) return fail("unknown_algorithm");
  if (equalBytes(answer.value.p256, mine.publicKey)) return fail("own_key");
  const ecdh = await sharedSecret(mine, answer.value.p256);
  if (!ecdh.ok) return fail("bad_point");
  const keys = kemKeys(answer.value.alg, seed);
  let kem: Uint8Array | undefined;
  try {
    kem = kemOf(answer.value.alg).decapsulate(answer.value.ct, keys.secretKey);
    return ok(
      await combine({
        purpose: input.purpose,
        context,
        alg: answer.value.alg,
        initiator: mine.publicKey,
        responder: answer.value.p256,
        ek: keys.publicKey,
        ct: answer.value.ct,
        ecdh: ecdh.value,
        kem,
      }),
    );
  } finally {
    ecdh.value.fill(0);
    keys.secretKey.fill(0);
    kem?.fill(0);
  }
}
