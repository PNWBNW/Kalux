// ---------------------------------------------------------------------------
// Applying to a posting. The applicant and the business share no key yet,
// so the application makes one, with the hybrid exchange of hybrid.ts.
//
//   hiring key      a hybrid offer the business makes for each posting: a
//                   P-256 pair (`generateKeyPair("storable")`) and an ML-KEM
//                   seed (`newKemSeed`). The offer (alg ‖ P-256 ‖ ML-KEM
//                   encapsulation key) is published with the posting; the
//                   private halves stay in the business's vault
//   one-time key    a P-256 pair the applicant's app makes for this one
//                   application. Its private half is a session key: it is
//                   used for one ECDH and dropped, and was never readable
//   answer, pairKey = answerOffer(one-time pair, hiring offer,
//                                purpose "application", context = postingId)
//                     (hybrid.ts: ECDH and ML-KEM encapsulation, HKDF over
//                     both secrets under TAGS.HYBRID_APPLICATION_PAIR)
//   applicationKey  = HKDF-SHA256(ikm = pairKey, salt = utf8(TAGS.APPLICATION_KEY),
//                                 info = empty)                -> AES-256-GCM
//   lookupId        = taggedHash(TAGS.APPLICATION_LOOKUP, postingId)
//   parcel          = answer ‖ envelope
//                     (envelope.ts, under applicationKey, bound to lookupId)
//
// The answer is alg ‖ one-time P-256 public key ‖ ML-KEM ciphertext; its
// first byte says how long it is (1,122 bytes for ML-KEM-768). A parcel
// without the ML-KEM part is the wrong length and is refused: there is no
// P-256-only application.
//
// The lookup id is the same for every applicant to a posting, and anyone who
// knows the posting id can compute it: it is an address, not a secret. The
// business reads every parcel sent under it. The answer rides in front of
// the envelope in the clear so the business can derive the pair key; a
// changed answer gives a different pair key and the envelope fails.
//
// After the application the two talk as any pair does: `seal` and `open`
// under `pairKey`, each side counting from 0, sides from
// `sideOf(oneTimePublic, hiring P-256 public)`. The application itself is not
// a slot of that conversation. The applicant keeps `pairKey` (and the
// one-time public key, for its side) in the vault; that is the only way
// back to the conversation, since the one-time private key is gone.
//
// What this does not do: it does not show who applied. Anyone can make a
// one-time key. Who sent the parcel is known from the record it travels in
// (Kalux sends it in a signed hello record, which names its sender's account),
// not from here.
//
// The applied marker:
//
//   marker = taggedHash(TAGS.APPLIED_MARKER, markerSecret(32), postingId)
//
// `markerSecret` is 32 random bytes the applicant's account keeps in its
// vault. The same account and posting always give the same marker, so the
// applicant's app can tell it has applied before (by finding the marker
// where it keeps them). Without the secret the marker says nothing about the
// applicant or the posting, and two markers of one applicant can't be tied
// together. Nothing checks that a marker was made honestly: it stops an
// honest app applying twice, not a person who sets out to.
// ---------------------------------------------------------------------------

import { type Bytes, concatBytes, isBytes } from "./bytes";
import { type JsonObject, type OpenFailure, ENVELOPE_OVERHEAD, MAX_ENVELOPE_BYTES, openUnder, sealUnder } from "./envelope";
import { CryptoError, type Result, fail, ok } from "./errors";
import { HYBRID_ANSWER_BYTES, MAX_HYBRID_BYTES, type HybridFailure, answerOffer, completeOffer, parseAnswer } from "./hybrid";
import { hkdfAesKey } from "./kdf";
import { type KeyPair, checkKeyPair, generateKeyPair } from "./keys";
import { TAGS, taggedHash } from "./tags";

export const MAX_POSTING_ID_BYTES = 128;
export const MARKER_SECRET_BYTES = 32;
/** What a parcel adds to the packed application: the hybrid answer and the envelope's own overhead (1,151 bytes with ML-KEM-768). */
export const APPLICATION_OVERHEAD = HYBRID_ANSWER_BYTES + ENVELOPE_OVERHEAD;
/** The most a parcel can add with any algorithm id, the reserved ones included (ML-KEM-1024: 1,631 bytes). Sizes elsewhere leave room for it. */
export const MAX_APPLICATION_OVERHEAD = MAX_HYBRID_BYTES + ENVELOPE_OVERHEAD;

export type SealedApplication = {
  /** Where the parcel is addressed: the posting's application lookup id. */
  readonly lookupId: Bytes;
  /** What is sent: the hybrid answer, then the sealed application. */
  readonly parcel: Bytes;
  /** The key the two now share. Secret; the applicant keeps it in the vault. */
  readonly pairKey: Bytes;
  /** The applicant's P-256 public key in the conversation that follows. */
  readonly oneTimePublicKey: Bytes;
};

export type OpenedApplication = {
  readonly application: JsonObject;
  /** The key the two now share. Secret; the business keeps it in the vault. */
  readonly pairKey: Bytes;
  /** The applicant's P-256 public key in the conversation that follows. */
  readonly oneTimePublicKey: Bytes;
};

export type SealApplicationFailure = "bad_hiring_key";
export type OpenApplicationFailure = OpenFailure | "bad_one_time_key" | HybridFailure;

function checkPostingId(postingId: unknown): Uint8Array {
  if (!isBytes(postingId) || postingId.length < 1 || postingId.length > MAX_POSTING_ID_BYTES) {
    throw new CryptoError("bad_posting_id", `A posting id is 1 to ${MAX_POSTING_ID_BYTES} bytes`);
  }
  return postingId;
}

/** Where every application to a posting is addressed. Public: anyone with the posting id can compute it. */
export function applicationLookupId(postingId: Uint8Array): Bytes {
  return taggedHash(TAGS.APPLICATION_LOOKUP, checkPostingId(postingId));
}

/** An applicant's own marker for one posting (the construction is at the top of this file). 32 bytes. */
export function appliedMarker(markerSecret: Uint8Array, postingId: Uint8Array): Bytes {
  if (!isBytes(markerSecret) || markerSecret.length !== MARKER_SECRET_BYTES) {
    throw new CryptoError("bad_key", `A marker secret is ${MARKER_SECRET_BYTES} bytes`);
  }
  return taggedHash(TAGS.APPLIED_MARKER, markerSecret, checkPostingId(postingId));
}

const applicationKey = (pairKey: Uint8Array): Promise<CryptoKey> => hkdfAesKey(pairKey, TAGS.APPLICATION_KEY, new Uint8Array(0));

/**
 * The applicant's side: seals `application` so that only the holder of the posting's hiring key
 * (its P-256 private key and its ML-KEM seed) can open it. Fails with "bad_hiring_key" when the
 * posting carries something that isn't an accepted hybrid offer (a P-256 key alone included).
 * Throws a CryptoError for a bad posting id or an application that can't be sealed (not a JSON
 * object, or too long).
 */
export async function sealApplication(input: {
  postingId: Uint8Array;
  hiringKey: unknown;
  application: JsonObject;
}): Promise<Result<SealedApplication, SealApplicationFailure>> {
  const postingId = checkPostingId(input.postingId);
  const oneTime = await generateKeyPair("session");
  const answered = await answerOffer({ mine: oneTime, offer: input.hiringKey, purpose: "application", context: postingId });
  if (!answered.ok) return fail("bad_hiring_key");
  const { answer, pairKey } = answered.value;
  const id = applicationLookupId(postingId);
  const envelope = await sealUnder(await applicationKey(pairKey), id, input.application);
  return ok({ lookupId: id, parcel: concatBytes(answer, envelope), pairKey, oneTimePublicKey: oneTime.publicKey });
}

/**
 * The business's side: opens one parcel sent under a posting's application lookup id, with that
 * posting's hiring key (its P-256 pair and ML-KEM seed). Never throws on what the parcel holds:
 * anyone can send one, so every failure is a returned reason. Throws a CryptoError only for a bad
 * posting id, hiring key pair or seed, which are the caller's own.
 */
export async function openApplication(input: {
  postingId: Uint8Array;
  hiring: KeyPair;
  kemSeed: Uint8Array;
  parcel: unknown;
}): Promise<Result<OpenedApplication, OpenApplicationFailure>> {
  const postingId = checkPostingId(input.postingId);
  const hiring = checkKeyPair(input.hiring);
  const parcel = input.parcel;
  if (!isBytes(parcel) || parcel.length < APPLICATION_OVERHEAD + 1) return fail("malformed");
  if (parcel.length > MAX_APPLICATION_OVERHEAD + MAX_ENVELOPE_BYTES) return fail("too_large");
  // The first byte is the algorithm, which fixes the answer's length; only ML-KEM-768's is accepted.
  const answer = parseAnswer(parcel.subarray(0, HYBRID_ANSWER_BYTES));
  if (!answer.ok) return answer.reason === "bad_point" ? fail("bad_one_time_key") : answer;
  try {
    const pairKey = await completeOffer({ mine: hiring, kemSeed: input.kemSeed, answer: parcel.subarray(0, HYBRID_ANSWER_BYTES), purpose: "application", context: postingId });
    if (!pairKey.ok) return pairKey.reason === "bad_point" ? fail("bad_one_time_key") : pairKey;
    const opened = await openUnder(await applicationKey(pairKey.value), applicationLookupId(postingId), parcel.subarray(HYBRID_ANSWER_BYTES));
    if (!opened.ok) {
      pairKey.value.fill(0);
      return opened;
    }
    return ok({ application: opened.value, pairKey: pairKey.value, oneTimePublicKey: answer.value.p256 });
  } catch (e) {
    if (e instanceof CryptoError && (e.code === "bad_key" || e.code === "bad_posting_id")) throw e;
    return fail("malformed");
  }
}
