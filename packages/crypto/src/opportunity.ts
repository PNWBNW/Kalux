// ---------------------------------------------------------------------------
// Responding to an opportunity. A business posts an opportunity with a
// hybrid response key; another business answers it with one signed hello
// whose words are sealed here, with the same hybrid exchange an application
// uses (hybrid.ts), under a purpose and tags of their own.
//
//   opportunity     its poster's account (the address text, `aleo1` and 58
//                   characters) and an id the poster's app chose: ids are per
//                   account, so the two together name one opportunity
//   response key    a hybrid offer the poster makes for each opportunity: a
//                   P-256 pair (`generateKeyPair("storable")`) and an ML-KEM
//                   seed (`newKemSeed`); the offer is published with the
//                   opportunity, the private halves stay in the poster's vault
//   context         = utf8(poster)(63) ‖ opportunityId    (both sides know it)
//   answer, pairKey = answerOffer(one-time pair, response key,
//                                 purpose "opportunity", context)
//                     (HKDF over both secrets under TAGS.HYBRID_OPPORTUNITY_PAIR)
//   responseKey     = HKDF-SHA256(ikm = pairKey, salt = utf8(TAGS.OPPORTUNITY_KEY),
//                                 info = empty)                -> AES-256-GCM
//   lookupId        = taggedHash(TAGS.OPPORTUNITY_LOOKUP, utf8(poster))
//   parcel          = answer ‖ envelope
//                     (envelope.ts, under responseKey, bound to lookupId)
//
// The lookup id is per poster, not per opportunity (the design's O-10): every
// response to any of one account's opportunities is sent under the same id.
// Whoever proves the hello (Shield's proving service) learns which poster a
// business wrote to, not which of its opportunities. The poster's app tries
// the response keys it holds, one after another, on each parcel under that
// id (`openResponse`); the key that opens it says which opportunity it
// answers, since the context binds the poster and the id. One key that does
// not open costs one ECDH, one ML-KEM decapsulation (and the key made from its
// seed), one HKDF and one failed AES-GCM check: README, "Trying every key".
//
// The poster's address goes in as its text because that is the one form both
// apps already hold; its shape is checked here (`aleo1` and 58 characters of
// the address alphabet), its checksum is the chain package's. An id is 1 to
// 64 bytes; Kalux's are 31 (`@kalux/core`), the bytes of the program's
// `id: field`. utf8(poster) is always 63 bytes, so poster and id cannot run
// into each other in the context.
//
// The responded marker:
//
//   marker = taggedHash(TAGS.RESPONDED_MARKER, markerSecret(32), utf8(poster), opportunityId)
//
// As the applied marker (application.ts), with the poster in it because ids
// are per account: two posters' opportunities with the same id give two
// markers. It stops an honest app responding twice; nothing enforces it.
//
// What this does not do: it does not show who responded. Who sent the parcel
// is known from the signed hello record it travels in, not from here.
// ---------------------------------------------------------------------------

import { type Bytes, concatBytes, isBytes, utf8 } from "./bytes";
import { type JsonObject, type OpenFailure, ENVELOPE_OVERHEAD, MAX_ENVELOPE_BYTES, openUnder, sealUnder } from "./envelope";
import { CryptoError, type Result, fail, ok } from "./errors";
import { HYBRID_ANSWER_BYTES, KEM_SEED_BYTES, MAX_HYBRID_BYTES, type HybridFailure, answerOffer, completeOffer, parseAnswer } from "./hybrid";
import { hkdfAesKey } from "./kdf";
import { type KeyPair, checkKeyPair, generateKeyPair } from "./keys";
import { TAGS, taggedHash } from "./tags";
import { MARKER_SECRET_BYTES } from "./application";

/** The longest opportunity id this module takes. Kalux's ids are 31 bytes. */
export const MAX_OPPORTUNITY_ID_BYTES = 64;
/** The length of an account's address text: `aleo1` and 58 characters. */
export const ADDRESS_TEXT_BYTES = 63;
/** What a parcel adds to the packed response: the hybrid answer and the envelope's own overhead (1,151 bytes with ML-KEM-768). */
export const RESPONSE_OVERHEAD = HYBRID_ANSWER_BYTES + ENVELOPE_OVERHEAD;
/** The most a parcel can add with any algorithm id, the reserved ones included (ML-KEM-1024: 1,631 bytes). */
export const MAX_RESPONSE_OVERHEAD = MAX_HYBRID_BYTES + ENVELOPE_OVERHEAD;

/** An Aleo address's text: `aleo1`, then 58 characters of the bech32 alphabet. The checksum is not checked here. */
const ADDRESS = /^aleo1[02-9ac-hj-np-z]{58}$/;

export type SealedResponse = {
  /** Where the parcel is addressed: the poster's lookup id. */
  readonly lookupId: Bytes;
  /** What is sent: the hybrid answer, then the sealed response. */
  readonly parcel: Bytes;
  /** The key the two now share. Secret; the responder keeps it in the vault. */
  readonly pairKey: Bytes;
  /** The responder's P-256 public key in the conversation that follows. */
  readonly oneTimePublicKey: Bytes;
};

/** One response key the poster holds: the opportunity it was made for, its P-256 pair and its ML-KEM seed. */
export type HeldResponseKey = {
  readonly opportunityId: Uint8Array;
  readonly pair: KeyPair;
  readonly kemSeed: Uint8Array;
};

export type OpenedResponse = {
  readonly response: JsonObject;
  /** The opportunity whose key opened it: `keys[keyIndex].opportunityId`. */
  readonly opportunityId: Bytes;
  /** Which of the keys given opened it. */
  readonly keyIndex: number;
  /** The key the two now share. Secret; the poster keeps it in the vault. */
  readonly pairKey: Bytes;
  /** The responder's P-256 public key in the conversation that follows. */
  readonly oneTimePublicKey: Bytes;
};

export type SealResponseFailure = "bad_response_key";
/** `no_key` when no key was given; `not_authentic` when none of the keys given opens the parcel. */
export type OpenResponseFailure = OpenFailure | "bad_one_time_key" | "no_key" | HybridFailure;

function checkPoster(poster: unknown): string {
  if (typeof poster !== "string" || !ADDRESS.test(poster)) throw new CryptoError("bad_opportunity", "A poster is an account's address text");
  return poster;
}

function checkOpportunityId(id: unknown): Uint8Array {
  if (!isBytes(id) || id.length < 1 || id.length > MAX_OPPORTUNITY_ID_BYTES) {
    throw new CryptoError("bad_opportunity", `An opportunity id is 1 to ${MAX_OPPORTUNITY_ID_BYTES} bytes`);
  }
  return id;
}

/** The context a response's pair key is bound to: the poster's address text, then the id. */
const contextOf = (poster: string, id: Uint8Array): Bytes => concatBytes(utf8(poster), id);

/** Where every response to one poster's opportunities is addressed. Public: anyone who knows the poster's account can compute it. */
export function opportunityLookupId(poster: string): Bytes {
  return taggedHash(TAGS.OPPORTUNITY_LOOKUP, utf8(checkPoster(poster)));
}

/** A responder's own marker for one opportunity (the construction is at the top of this file). 32 bytes. */
export function respondedMarker(markerSecret: Uint8Array, poster: string, opportunityId: Uint8Array): Bytes {
  if (!isBytes(markerSecret) || markerSecret.length !== MARKER_SECRET_BYTES) {
    throw new CryptoError("bad_key", `A marker secret is ${MARKER_SECRET_BYTES} bytes`);
  }
  return taggedHash(TAGS.RESPONDED_MARKER, markerSecret, utf8(checkPoster(poster)), checkOpportunityId(opportunityId));
}

const responseAesKey = (pairKey: Uint8Array): Promise<CryptoKey> => hkdfAesKey(pairKey, TAGS.OPPORTUNITY_KEY, new Uint8Array(0));

/**
 * The responder's side: seals `response` so that only the holder of the opportunity's response key
 * (its P-256 private key and its ML-KEM seed) can open it, and only as a response to this poster's
 * opportunity with this id. Fails with "bad_response_key" when the opportunity carries something that
 * isn't an accepted hybrid offer (a P-256 key alone, or an ML-KEM-1024 key, included). Throws a
 * CryptoError for a bad poster or id, or a response that can't be sealed (not a JSON object, or too long).
 */
export async function sealResponse(input: {
  poster: string;
  opportunityId: Uint8Array;
  responseKey: unknown;
  response: JsonObject;
}): Promise<Result<SealedResponse, SealResponseFailure>> {
  const poster = checkPoster(input.poster);
  const id = checkOpportunityId(input.opportunityId);
  const oneTime = await generateKeyPair("session");
  const answered = await answerOffer({ mine: oneTime, offer: input.responseKey, purpose: "opportunity", context: contextOf(poster, id) });
  if (!answered.ok) return fail("bad_response_key");
  const { answer, pairKey } = answered.value;
  const lookupId = opportunityLookupId(poster);
  const envelope = await sealUnder(await responseAesKey(pairKey), lookupId, input.response);
  return ok({ lookupId, parcel: concatBytes(answer, envelope), pairKey, oneTimePublicKey: oneTime.publicKey });
}

/**
 * The poster's side: opens one parcel sent under its lookup id by trying each of the response keys
 * it holds, in the order given, until one opens it. Never throws on what the parcel holds: anyone
 * can send one, so every failure is a returned reason (`not_authentic` when no key opens it). Throws
 * a CryptoError only for the caller's own mistakes: a bad poster, id, key pair or seed.
 *
 * The opened response is not checked here: the caller checks that it names the opportunity whose
 * key opened it (`@kalux/core`'s `opportunity_response` message).
 */
export async function openResponse(input: {
  poster: string;
  keys: readonly HeldResponseKey[];
  parcel: unknown;
}): Promise<Result<OpenedResponse, OpenResponseFailure>> {
  const poster = checkPoster(input.poster);
  if (!Array.isArray(input.keys)) throw new CryptoError("bad_key", "The response keys are a list");
  const keys = input.keys.map((k: HeldResponseKey) => {
    if (typeof k !== "object" || k === null) throw new CryptoError("bad_key", "A response key is an object");
    if (!isBytes(k.kemSeed) || k.kemSeed.length !== KEM_SEED_BYTES) throw new CryptoError("bad_key", `An ML-KEM seed is ${KEM_SEED_BYTES} bytes`);
    return { opportunityId: checkOpportunityId(k.opportunityId), pair: checkKeyPair(k.pair), kemSeed: k.kemSeed };
  });
  if (keys.length === 0) return fail("no_key");
  const parcel = input.parcel;
  if (!isBytes(parcel) || parcel.length < RESPONSE_OVERHEAD + 1) return fail("malformed");
  if (parcel.length > MAX_RESPONSE_OVERHEAD + MAX_ENVELOPE_BYTES) return fail("too_large");
  // The first byte is the algorithm, which fixes the answer's length; only ML-KEM-768's is accepted.
  const answerBytes = parcel.subarray(0, HYBRID_ANSWER_BYTES);
  const answer = parseAnswer(answerBytes);
  if (!answer.ok) return answer.reason === "bad_point" ? fail("bad_one_time_key") : answer;
  const envelope = parcel.subarray(HYBRID_ANSWER_BYTES);
  const lookupId = opportunityLookupId(poster);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i] as (typeof keys)[number];
    try {
      const pairKey = await completeOffer({ mine: key.pair, kemSeed: key.kemSeed, answer: answerBytes, purpose: "opportunity", context: contextOf(poster, key.opportunityId) });
      // Refused only when the answer carries this key's own P-256 key; another key may still open it.
      if (!pairKey.ok) continue;
      const opened = await openUnder(await responseAesKey(pairKey.value), lookupId, envelope);
      if (opened.ok) {
        return ok({ response: opened.value, opportunityId: Uint8Array.from(key.opportunityId), keyIndex: i, pairKey: pairKey.value, oneTimePublicKey: answer.value.p256 });
      }
      pairKey.value.fill(0);
      // Authentic under no key so far. A failure past the tag (bad content) means this key opened it.
      if (opened.reason !== "not_authentic") return opened;
    } catch (e) {
      if (e instanceof CryptoError && (e.code === "bad_key" || e.code === "bad_opportunity")) throw e;
      return fail("malformed");
    }
  }
  return fail("not_authentic");
}
