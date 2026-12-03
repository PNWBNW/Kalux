// ---------------------------------------------------------------------------
// Applying to a posting. The applicant and the business share no key yet,
// so the application makes one.
//
//   hiring key      a P-256 pair the business makes for each posting
//                   (`generateKeyPair("storable")`): the public half goes in
//                   the public posting, the private half in the vault
//   one-time key    a P-256 pair the applicant's app makes for this one
//                   application. Its private half is a session key: it is
//                   used for one ECDH and dropped, and was never readable
//   shared          = ECDH-P256(one-time private, hiring public)
//                   = ECDH-P256(hiring private, one-time public)
//   pairKey         = HKDF-SHA256(ikm  = shared,
//                                 salt = utf8(TAGS.APPLICATION_PAIR),
//                                 info = u32be(len postingId) ‖ postingId
//                                        ‖ oneTimePublic(33) ‖ hiringPublic(33))
//   applicationKey  = HKDF-SHA256(ikm = pairKey, salt = utf8(TAGS.APPLICATION_KEY),
//                                 info = empty)                -> AES-256-GCM
//   lookupId        = taggedHash(TAGS.APPLICATION_LOOKUP, postingId)
//   parcel          = oneTimePublic(33) ‖ envelope
//                     (envelope.ts, under applicationKey, bound to lookupId)
//
// The lookup id is the same for every applicant to a posting, and anyone who
// knows the posting id can compute it: it is an address, not a secret. The
// business reads every parcel sent under it. The one-time public key rides
// in front of the envelope in the clear so the business can derive the pair
// key; a changed key gives a different pair key and the envelope fails.
//
// After the application the two talk as any pair does: `seal` and `open`
// under `pairKey`, each side counting from 0, sides from
// `sideOf(oneTimePublic, hiringPublic)`. The application itself is not a
// slot of that conversation. The applicant keeps `pairKey` (and the
// one-time public key, for its side) in the vault; that is the only way
// back to the conversation, since the one-time private key is gone.
//
// What this does not do: it does not show who applied. Anyone can make a
// one-time key. Who sent the parcel is known from the record it travels in
// and from what the application says, not from here.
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

import { type Bytes, concatBytes, isBytes, u32be } from "./bytes";
import { type JsonObject, type OpenFailure, ENVELOPE_OVERHEAD, MAX_ENVELOPE_BYTES, openUnder, sealUnder } from "./envelope";
import { sharedSecret } from "./agreement";
import { CryptoError, type Result, fail, ok } from "./errors";
import { hkdfAesKey, hkdfBytes } from "./kdf";
import { type KeyPair, checkKeyPair, generateKeyPair } from "./keys";
import { PUBLIC_KEY_BYTES, parsePublicKey } from "./point";
import { TAGS, taggedHash } from "./tags";

export const MAX_POSTING_ID_BYTES = 128;
export const MARKER_SECRET_BYTES = 32;
/** What a parcel adds to the packed application: the one-time public key and the envelope's own overhead. */
export const APPLICATION_OVERHEAD = PUBLIC_KEY_BYTES + ENVELOPE_OVERHEAD;

export type SealedApplication = {
  /** Where the parcel is addressed: the posting's application lookup id. */
  readonly lookupId: Bytes;
  /** What is sent: the one-time public key, then the sealed application. */
  readonly parcel: Bytes;
  /** The key the two now share. Secret; the applicant keeps it in the vault. */
  readonly pairKey: Bytes;
  /** The applicant's public key in the conversation that follows. */
  readonly oneTimePublicKey: Bytes;
};

export type OpenedApplication = {
  readonly application: JsonObject;
  /** The key the two now share. Secret; the business keeps it in the vault. */
  readonly pairKey: Bytes;
  /** The applicant's public key in the conversation that follows. */
  readonly oneTimePublicKey: Bytes;
};

export type SealApplicationFailure = "bad_hiring_key";
export type OpenApplicationFailure = OpenFailure | "bad_one_time_key";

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

function pairKeyFrom(shared: Uint8Array, postingId: Uint8Array, oneTimePublic: Uint8Array, hiringPublic: Uint8Array): Promise<Bytes> {
  return hkdfBytes(shared, TAGS.APPLICATION_PAIR, concatBytes(u32be(postingId.length), postingId, oneTimePublic, hiringPublic));
}

const applicationKey = (pairKey: Uint8Array): Promise<CryptoKey> => hkdfAesKey(pairKey, TAGS.APPLICATION_KEY, new Uint8Array(0));

/**
 * The applicant's side: seals `application` so that only the holder of the
 * posting's hiring key can open it. Fails with "bad_hiring_key" when the
 * posting carries something that isn't a public key. Throws a CryptoError
 * for a bad posting id or an application that can't be sealed (not a JSON
 * object, or too long).
 */
export async function sealApplication(input: {
  postingId: Uint8Array;
  hiringPublicKey: unknown;
  application: JsonObject;
}): Promise<Result<SealedApplication, SealApplicationFailure>> {
  const postingId = checkPostingId(input.postingId);
  const hiring = parsePublicKey(input.hiringPublicKey);
  if (!hiring.ok) return fail("bad_hiring_key");
  const oneTime = await generateKeyPair("session");
  const shared = await sharedSecret(oneTime, hiring.value);
  if (!shared.ok) return fail("bad_hiring_key");
  let pairKey: Bytes;
  try {
    pairKey = await pairKeyFrom(shared.value, postingId, oneTime.publicKey, hiring.value);
  } finally {
    shared.value.fill(0);
  }
  const id = applicationLookupId(postingId);
  const envelope = await sealUnder(await applicationKey(pairKey), id, input.application);
  return ok({ lookupId: id, parcel: concatBytes(oneTime.publicKey, envelope), pairKey, oneTimePublicKey: oneTime.publicKey });
}

/**
 * The business's side: opens one parcel sent under a posting's application
 * lookup id, with that posting's hiring key pair. Never throws on what the
 * parcel holds: anyone can send one, so every failure is a returned reason.
 * Throws a CryptoError only for a bad posting id or hiring key pair, which
 * are the caller's own.
 */
export async function openApplication(input: {
  postingId: Uint8Array;
  hiring: KeyPair;
  parcel: unknown;
}): Promise<Result<OpenedApplication, OpenApplicationFailure>> {
  const postingId = checkPostingId(input.postingId);
  const hiring = checkKeyPair(input.hiring);
  const parcel = input.parcel;
  if (!isBytes(parcel) || parcel.length < APPLICATION_OVERHEAD + 1) return fail("malformed");
  if (parcel.length > PUBLIC_KEY_BYTES + MAX_ENVELOPE_BYTES) return fail("too_large");
  const oneTime = parsePublicKey(parcel.subarray(0, PUBLIC_KEY_BYTES));
  if (!oneTime.ok) return fail("bad_one_time_key");
  try {
    const shared = await sharedSecret(hiring, oneTime.value);
    if (!shared.ok) return fail("bad_one_time_key");
    let pairKey: Bytes;
    try {
      pairKey = await pairKeyFrom(shared.value, postingId, oneTime.value, hiring.publicKey);
    } finally {
      shared.value.fill(0);
    }
    const opened = await openUnder(await applicationKey(pairKey), applicationLookupId(postingId), parcel.subarray(PUBLIC_KEY_BYTES));
    if (!opened.ok) {
      pairKey.fill(0);
      return opened;
    }
    return ok({ application: opened.value, pairKey, oneTimePublicKey: oneTime.value });
  } catch {
    return fail("malformed");
  }
}
