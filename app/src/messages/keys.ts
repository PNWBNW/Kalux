// The keys of a conversation: a fresh P-256 key pair of this side's for each hello, an ML-KEM seed
// beside it when this side's hello is the offer, and the pair key the two agree once the answer is
// made or read (crypto's hybrid.ts: P-256 ECDH and ML-KEM-768 together). All of them are kept only
// in the vault's `keys` collection (core's schema), never anywhere else, never logged. The pair
// key is kept under the conversation's own id.
//
//   the offer     this side's P-256 public key and the ML-KEM encapsulation key of its seed
//   the answer    the other side's P-256 key and an ML-KEM ciphertext to that encapsulation key
//   the pair key  HKDF over both shared secrets, bound to both P-256 keys, the encapsulation key,
//                 the ciphertext and the two names (initiator's, then responder's)
//
// The side that answers knows the pair key as soon as it makes the answer, and keeps it then,
// before the answer is sent. Its ML-KEM encapsulation takes no fresh randomness: crypto's
// `answerOfferDerived` derives it from this side's P-256 scalar for the conversation and the offer,
// so the same key pair and the same offer always make the same answer and the same pair key. A
// second device that holds the key pair (from the saved-account file) and their offer can make
// them again, and takes the pair key only when the answer it makes is the one on chain. The side
// that offered makes the pair key from its seed when the answer arrives, and then forgets the
// seed. An answer names the offer it answers (`re`, crypto's `offerTag`), so an answer to an
// offer this device did not make is not taken.
//
// A fresh pair for every conversation, never one key for the account: with one key per account,
// anyone who had ever talked to this account would know it already, and two conversations would
// share a key.
//
// The same private key also marks this side's own messages. A message's id is the first 16 bytes
// of an HMAC, under a key hashed from this side's private key for the conversation, over the
// counter and the message's kind and body (`ownMessageId`). The other side opens the message
// and sees the id, but cannot make one for another message or another counter: it does not hold
// this side's private key. This account's other devices hold it (the saved-account file carries
// the keys collection), so they can tell a copy of a message this account sent from a record the
// other side sealed at this side's slot, which it can do because both sides' slot keys come from
// the pair key.

import { type Conversation, type ConversationKeys, type Keys, type LocalId, type Message, type MessageId, type Name, messageIdFrom, parseMessage, setKeys, theirHello } from "@kalux/core";
import { KEM_SEED_BYTES, answerOfferDerived, compareBytes, completeOffer, concatBytes, equalBytes, exportKeyPair, fromBase64Url, generateKeyPair, hybridOffer, importKeyPair, offerTag, sideOf, toBase64Url, utf8 } from "@kalux/crypto";

/** A new key pair for a conversation's hello, kept in the keys collection under the conversation's id. Its public key, as base64url. */
export async function newHelloKey(keys: Keys, id: LocalId): Promise<{ keys: Keys; publicKey: string }> {
  const pair = await generateKeyPair("storable");
  const saved = await exportKeyPair(pair);
  try {
    const stored = { publicKey: toBase64Url(saved.publicKey), scalar: toBase64Url(saved.scalar) };
    return { keys: { ...keys, hello: { ...keys.hello, [id]: stored } }, publicKey: stored.publicKey };
  } finally {
    saved.scalar.fill(0);
  }
}

/** The public key of this side's hello for a conversation, or null when it has none. */
export const myHelloKey = (keys: Keys, id: LocalId): string | null => keys.hello[id]?.publicKey ?? null;

/**
 * When both sides offered: whether this side's offer stands, because its P-256 key is the lower of
 * the two. Both sides compare the same two keys, so both choose the same offer. Null when either
 * key is missing.
 */
export function myOfferStands(keys: Keys, id: LocalId, theirKey: string): boolean | null {
  const mine = fromBase64Url(myHelloKey(keys, id));
  const theirs = fromBase64Url(theirKey);
  return mine && theirs ? compareBytes(mine, theirs) < 0 : null;
}

/** The keys without this side's ML-KEM seed for a conversation: its offer was set aside, or is done with. */
export function withoutKemSeed(keys: Keys, id: LocalId): Keys {
  if (!Object.hasOwn(keys.kemHello, id)) return keys;
  const kemHello = { ...keys.kemHello };
  delete kemHello[id];
  return { ...keys, kemHello };
}

/**
 * What the pair key is bound to besides the keys: the initiator's name, a zero byte, the
 * responder's name. Each side knows both names, so each binds the same two.
 */
export const helloContext = (initiator: Name, responder: Name): Uint8Array => concatBytes(utf8(initiator), Uint8Array.of(0), utf8(responder));

/** This side's P-256 pair for a conversation, imported, or null. The scalar copy is wiped. */
async function myPair(keys: Keys, id: LocalId) {
  const mine = keys.hello[id];
  const publicKey = mine ? fromBase64Url(mine.publicKey) : null;
  const scalar = mine ? fromBase64Url(mine.scalar) : null;
  if (!publicKey || !scalar) return null;
  try {
    const pair = await importKeyPair({ publicKey, scalar });
    return pair.ok ? pair.value : null;
  } finally {
    scalar.fill(0);
  }
}

/**
 * This side's offer for a conversation: its hello key's public half and the encapsulation key of
 * its ML-KEM seed, the seed made and kept first when there is none. Null when there is no hello key.
 */
export function myOffer(keys: Keys, id: LocalId, random: (length: number) => Uint8Array): { keys: Keys; offer: Uint8Array } | null {
  const publicKey = fromBase64Url(keys.hello[id]?.publicKey);
  if (!publicKey) return null;
  let next = keys;
  const kept = fromBase64Url(keys.kemHello[id]);
  let seed: Uint8Array;
  if (kept && kept.length === KEM_SEED_BYTES) seed = kept;
  else {
    seed = random(KEM_SEED_BYTES);
    next = { ...keys, kemHello: { ...keys.kemHello, [id]: toBase64Url(seed) } };
  }
  try {
    return { keys: next, offer: hybridOffer(publicKey, seed) };
  } finally {
    seed.fill(0);
  }
}

/**
 * The tag of this side's offer for a conversation (crypto's `offerTag`), made again from its kept
 * hello key and ML-KEM seed, or null when it has no seed for the conversation. Makes no seed.
 */
export function myOfferTag(keys: Keys, id: LocalId): Uint8Array | null {
  const publicKey = fromBase64Url(keys.hello[id]?.publicKey);
  const seed = fromBase64Url(keys.kemHello[id]);
  if (!publicKey || !seed || seed.length !== KEM_SEED_BYTES) return null;
  try {
    return offerTag(hybridOffer(publicKey, seed));
  } catch {
    return null;
  } finally {
    seed.fill(0);
  }
}

/**
 * This side's answer to their offer, and the pair key kept under the conversation's id. The same
 * key pair and offer always make the same answer and key (the top of this file). Null when there is
 * no hello key or the offer is refused.
 */
export async function makeAnswer(keys: Keys, id: LocalId, offer: Uint8Array, context: Uint8Array): Promise<{ keys: Keys; answer: Uint8Array } | null> {
  const mine = keys.hello[id];
  const publicKey = mine ? fromBase64Url(mine.publicKey) : null;
  const scalar = mine ? fromBase64Url(mine.scalar) : null;
  if (!publicKey || !scalar) return null;
  try {
    const made = await answerOfferDerived({ mine: { publicKey, scalar }, offer, purpose: "conversation", context });
    if (!made.ok) return null;
    const text = toBase64Url(made.value.pairKey);
    made.value.pairKey.fill(0);
    return { keys: { ...keys, pairs: { ...keys.pairs, [id]: text } }, answer: made.value.answer };
  } catch {
    return null;
  } finally {
    scalar.fill(0);
  }
}

/**
 * On a device that holds this side's key pair but not the pair key: the pair key made again from
 * their offer, kept only when the answer it makes is exactly `sent`, the answer on chain. Null otherwise.
 */
export async function remakeAnswer(keys: Keys, id: LocalId, offer: Uint8Array, context: Uint8Array, sent: Uint8Array): Promise<Keys | null> {
  const made = await makeAnswer(keys, id, offer, context);
  return made && equalBytes(made.answer, sent) ? made.keys : null;
}

/**
 * The pair key from their answer to this side's offer, kept under the conversation's id, and the
 * ML-KEM seed forgotten. Null when this side has no hello key or no seed for the conversation, or
 * the answer is refused.
 */
export async function takeAnswer(keys: Keys, id: LocalId, answer: Uint8Array, context: Uint8Array): Promise<Keys | null> {
  const pair = await myPair(keys, id);
  const seed = fromBase64Url(keys.kemHello[id]);
  if (!pair || !seed || seed.length !== KEM_SEED_BYTES) return null;
  try {
    const made = await completeOffer({ mine: pair, kemSeed: seed, answer, purpose: "conversation", context });
    if (!made.ok) return null;
    const text = toBase64Url(made.value);
    made.value.fill(0);
    const kemHello = { ...keys.kemHello };
    delete kemHello[id];
    return { ...keys, kemHello, pairs: { ...keys.pairs, [id]: text } };
  } finally {
    seed.fill(0);
  }
}

/** The pair key of a conversation, as 32 bytes, or null when there is none. The caller overwrites it after use. */
export function pairKeyOf(keys: Keys, c: Conversation): Uint8Array | null {
  if (!c.keys) return null;
  const text = keys.pairs[c.keys.pairKeyRef];
  const bytes = text === undefined ? null : fromBase64Url(text);
  return bytes && bytes.length === 32 ? bytes : null;
}

export type ConnectFailure = "not_connected" | "no_hello_key" | "no_their_hello" | "no_pair_key" | "bad_key";

/**
 * Once both hellos are in: the conversation's side and key reference set, over the pair key the
 * answer made (kept under the conversation's id), and any ML-KEM seed left for it forgotten. A
 * conversation that already has keys is given back as it is.
 */
export async function connectKeys(keys: Keys, c: Conversation): Promise<{ ok: true; keys: Keys; conversation: Conversation } | { ok: false; reason: ConnectFailure }> {
  if (c.keys) return { ok: true, keys, conversation: c };
  if (c.hello.status !== "connected") return { ok: false, reason: "not_connected" };
  const mine = fromBase64Url(keys.hello[c.id]?.publicKey);
  if (!mine) return { ok: false, reason: "no_hello_key" };
  const theirs = theirHello(c);
  if (!theirs) return { ok: false, reason: "no_their_hello" };
  const their = fromBase64Url(theirs.body.publicKey);
  if (!their) return { ok: false, reason: "bad_key" };
  if (fromBase64Url(keys.pairs[c.id])?.length !== 32) return { ok: false, reason: "no_pair_key" };
  const conversationKeys: ConversationKeys = { mySide: sideOf(mine, their), pairKeyRef: c.id };
  const set = setKeys(c, conversationKeys);
  if (!set.ok) return { ok: false, reason: "not_connected" };
  const kemHello = { ...keys.kemHello };
  delete kemHello[c.id];
  return { ok: true, keys: { ...keys, kemHello }, conversation: set.value };
}

// ---- This side's own messages -------------------------------------------------------------------

const OWN_KEY_TAG = "KALUX::OWN_MESSAGE_KEY::v1";
const OWN_ID_TAG = "KALUX::OWN_MESSAGE::v1";
const ID_BYTES = 16;

/** JSON with every object's keys in order, so the same value always gives the same text. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const r = value as Record<string, unknown>;
    return `{${Object.keys(r)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(r[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

const counterBytes = (counter: number): Uint8Array => {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, BigInt(counter));
  return out;
};

/**
 * The id of the message this side sends at `counter` with this kind and body, or null when this
 * side has no key pair for the conversation. Every message sent at a slot takes its id from here,
 * so this account's other devices can recognise their copies (see the top of this file).
 */
export async function ownMessageId(keys: Keys, id: LocalId, counter: number, kind: string, body: unknown): Promise<MessageId | null> {
  const saved = keys.hello[id];
  const scalar = saved ? fromBase64Url(saved.scalar) : null;
  if (!scalar || !Number.isSafeInteger(counter) || counter < 0) return null;
  const subtle = globalThis.crypto.subtle;
  const input = concatBytes(utf8(OWN_KEY_TAG), Uint8Array.of(0), scalar);
  scalar.fill(0);
  let material: Uint8Array<ArrayBuffer> | null = null;
  try {
    material = new Uint8Array(await subtle.digest("SHA-256", input));
    const key = await subtle.importKey("raw", material, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const data = concatBytes(utf8(OWN_ID_TAG), Uint8Array.of(0), counterBytes(counter), utf8(canonical({ kind, body })));
    const bytes = new Uint8Array(await subtle.sign("HMAC", key, data)).slice(0, ID_BYTES);
    if (bytes.every((b) => b === 0)) bytes[ID_BYTES - 1] = 1;
    const made = messageIdFrom(bytes);
    return made.ok ? made.value : null;
  } finally {
    input.fill(0);
    material?.fill(0);
  }
}

/** The message `raw` opened to, when its id is the one this side would give it at `counter`; null otherwise. */
export async function ownMessage(keys: Keys, id: LocalId, counter: number, raw: unknown): Promise<Message | null> {
  const parsed = parseMessage(raw);
  if (!parsed.ok) return null;
  const expected = await ownMessageId(keys, id, counter, parsed.value.kind, parsed.value.body);
  return expected !== null && expected === parsed.value.id ? parsed.value : null;
}
