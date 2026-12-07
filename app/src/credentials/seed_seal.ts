// A credential's seed, sealed to the worker alone.
//
// Whoever holds a credential's seed can show any of its facts. The business holds it in its
// `vouched` list until the worker says it kept the credential (`credential_kept`), then deletes it
// (work-history.md, decision 5). The `credential` message carries the seed to the worker, and every
// letters function leaves the business a way to read that message back: `send` gives the signer a
// record of its own, and every function's private inputs (the sealed bytes included) are
// encrypted under a key the signing account can derive again from its view key and the
// transaction. The conversation's own key is the business's too. So the seed inside the message is
// sealed a second time, to a key only the worker holds:
//
//   the offer   the worker's `vouch_request` carries a hybrid offer (crypto's `hybridOffer`): the
//               P-256 public key of the worker's own key pair for this conversation (its hello
//               key, kept in the worker's vault) and the ML-KEM-768 encapsulation key of a seed
//               derived from that key pair's private scalar and the ask's secret:
//
//                 kemSeed = SHA-512(utf8(KALUX::CREDENTIAL_SEED_KEM::v1) ‖ 0x00 ‖ scalar ‖ secret)
//
//               Neither is ever sent: the scalar never leaves the worker's vault, and the secret
//               only as `bound` in a presentation the worker chooses to bind, which alone opens
//               nothing without the scalar. So the worker's other devices (which hold both) can
//               make the same seed again, and nobody else can.
//   the seal    the business answers the offer with a one-time P-256 key pair made for this send
//               (crypto's `answerOffer`, purpose "conversation", context below), seals the seed
//               with crypto's envelope under the pair key that gives, and sends
//               `sealedSeed` = the answer ‖ the envelope. The one-time private key is a WebCrypto
//               key that cannot be exported, dropped when the send is made; the pair key is wiped.
//   opening     the worker's app makes the same pair key from its key pair, the derived ML-KEM
//               seed and the answer (crypto's `completeOffer`), and opens the envelope.
//
// The context binds the pair key to this use and to the ask: a zero byte (a conversation's own
// context is two names, and a name is never empty), "credential-seed", a zero byte, the ask's lock.
//
// What it gives: once the business's list has deleted its seed, nothing the business holds opens
// the seed: not that vault, not the message it sent (its outbox, or the letter read back with its
// account's view key), not the conversation's key. Opening it takes breaking both P-256 and
// ML-KEM-768, as for a conversation. What it does not give: before `credential_kept` arrives the
// business still holds the seed in its list, by design; the list is deleted only in the vault
// `settle` runs in, so a saved-account file made before then, or another device of the business's
// that has not opened the conversation since, still holds it; and a business that changes its own
// app can keep the seed anyway (work-history.md, section 5).

import type { Keys, LocalId } from "@kalux/core";
import {
  HYBRID_ANSWER_BYTES,
  KEM_SEED_BYTES,
  answerOffer,
  completeOffer,
  concatBytes,
  fromBase64Url,
  generateKeyPair,
  hybridOffer,
  importKeyPair,
  open,
  seal,
  toBase64Url,
  utf8,
} from "@kalux/crypto";

const KEM_TAG = "KALUX::CREDENTIAL_SEED_KEM::v1";
/** Where in the pair key's slots the seed's envelope sits: one slot, used once per pair key. */
const SLOT = { writer: "high", counter: 0 } as const;
const SEED_BYTES = 32;

/** The context the seed's pair key is bound to, from the ask's lock (32 bytes). */
export const seedContext = (lock: Uint8Array): Uint8Array => concatBytes(Uint8Array.of(0), utf8("credential-seed"), Uint8Array.of(0), lock);

/** The worker's hello key pair for a conversation, as kept: its public key and scalar. Null when there is none. */
function helloPair(keys: Keys, conversationId: LocalId): { publicKey: Uint8Array; scalar: Uint8Array } | null {
  const kept = keys.hello[conversationId];
  const publicKey = kept ? fromBase64Url(kept.publicKey) : null;
  const scalar = kept ? fromBase64Url(kept.scalar) : null;
  return publicKey && scalar ? { publicKey, scalar } : null;
}

/** The ML-KEM seed of an ask: from the worker's hello scalar for the conversation and the ask's secret. */
async function kemSeedOf(scalar: Uint8Array, secret: Uint8Array): Promise<Uint8Array> {
  const input = concatBytes(utf8(KEM_TAG), Uint8Array.of(0), scalar, secret);
  try {
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-512", input));
    return digest.slice(0, KEM_SEED_BYTES);
  } finally {
    input.fill(0);
  }
}

/**
 * The offer a worker's `vouch_request` carries, for its ask's secret in this conversation. Null
 * when this account has no hello key for the conversation or the secret is not 32 bytes.
 */
export async function askOffer(keys: Keys, conversationId: LocalId, secret: Uint8Array): Promise<Uint8Array | null> {
  if (!(secret instanceof Uint8Array) || secret.length !== 32) return null;
  const pair = helloPair(keys, conversationId);
  if (!pair) return null;
  let kemSeed: Uint8Array | null = null;
  try {
    kemSeed = await kemSeedOf(pair.scalar, secret);
    return hybridOffer(pair.publicKey, kemSeed);
  } catch {
    return null;
  } finally {
    pair.scalar.fill(0);
    kemSeed?.fill(0);
  }
}

/**
 * The business's step: the seed sealed to the request's offer, as `sealedSeed` carries it (the
 * hybrid answer, then the envelope), base64url. Null when the offer is refused (crypto's checks)
 * or the lock or the seed is not 32 bytes. The one-time key pair is made here and never kept.
 */
export async function sealSeed(offer: Uint8Array, lock: Uint8Array, seed: Uint8Array): Promise<string | null> {
  if (!(lock instanceof Uint8Array) || lock.length !== 32 || !(seed instanceof Uint8Array) || seed.length !== SEED_BYTES) return null;
  let pairKey: Uint8Array | null = null;
  try {
    const mine = await generateKeyPair("session");
    const answered = await answerOffer({ mine, offer, purpose: "conversation", context: seedContext(lock) });
    if (!answered.ok) return null;
    pairKey = answered.value.pairKey;
    const sealed = await seal(pairKey, SLOT, { seed: toBase64Url(seed) });
    return toBase64Url(concatBytes(answered.value.answer, sealed.envelope));
  } catch {
    return null;
  } finally {
    pairKey?.fill(0);
  }
}

/**
 * The worker's step: the seed a `credential` message's `sealedSeed` holds, opened with this
 * account's hello key pair for the conversation and the ask's secret. Null when anything does not
 * open: no hello key, a sealed seed made for another offer, changed bytes.
 */
export async function openSeed(keys: Keys, conversationId: LocalId, secret: Uint8Array, lock: Uint8Array, sealedSeed: unknown): Promise<Uint8Array | null> {
  const bytes = fromBase64Url(sealedSeed);
  if (!bytes || bytes.length <= HYBRID_ANSWER_BYTES || !(secret instanceof Uint8Array) || secret.length !== 32 || !(lock instanceof Uint8Array) || lock.length !== 32) return null;
  const saved = helloPair(keys, conversationId);
  if (!saved) return null;
  let kemSeed: Uint8Array | null = null;
  let pairKey: Uint8Array | null = null;
  try {
    const pair = await importKeyPair(saved);
    if (!pair.ok) return null;
    kemSeed = await kemSeedOf(saved.scalar, secret);
    const made = await completeOffer({ mine: pair.value, kemSeed, answer: bytes.slice(0, HYBRID_ANSWER_BYTES), purpose: "conversation", context: seedContext(lock) });
    if (!made.ok) return null;
    pairKey = made.value;
    const opened = await open(pairKey, SLOT, bytes.slice(HYBRID_ANSWER_BYTES));
    if (!opened.ok) return null;
    const keysOf = Object.keys(opened.value);
    const seed = keysOf.length === 1 && keysOf[0] === "seed" ? fromBase64Url(opened.value.seed) : null;
    return seed && seed.length === SEED_BYTES ? seed : null;
  } catch {
    return null;
  } finally {
    saved.scalar.fill(0);
    kemSeed?.fill(0);
    pairKey?.fill(0);
  }
}
