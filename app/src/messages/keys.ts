// The keys of a conversation: a fresh P-256 key pair of this side's for each hello, and the pair
// key the two agree once both hellos are in. Both are kept only in the vault's `keys` collection
// (core's schema), never anywhere else, never logged. The pair key is kept under the
// conversation's own id.
//
// A fresh pair for every conversation, never one key for the account, because of who can learn
// it: this side's public key travels only in its hello, which is a record only the other account
// (and this account's own copy) can read. Someone who sent a hello under a name that is not theirs
// never sees the answer, so never learns this side's key for that conversation, and cannot agree
// the pair key. With one key per account, anyone who had ever talked to this account would know
// it already.
//
// The same private key also marks this side's own messages. A message's id is the first 16 bytes
// of an HMAC, under a key hashed from this side's private key for the conversation, over the
// counter and the message's kind and body (`ownMessageId`). The other side opens the message
// and sees the id, but cannot make one for another message or another counter: it does not hold
// this side's private key. This account's other devices hold it (the saved-account file carries
// the keys collection), so they can tell a copy of a message this account sent from a record the
// other side sealed at this side's slot, which it can do because both sides' slot keys come from
// the pair key.

import { type Conversation, type ConversationKeys, type Keys, type LocalId, type Message, type MessageId, messageIdFrom, parseMessage, setKeys, theirHello } from "@kalux/core";
import { type Side, concatBytes, derivePairKey, exportKeyPair, fromBase64Url, generateKeyPair, importKeyPair, sideOf, toBase64Url, utf8 } from "@kalux/crypto";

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

/** The pair key of a conversation, as 32 bytes, or null when there is none. The caller overwrites it after use. */
export function pairKeyOf(keys: Keys, c: Conversation): Uint8Array | null {
  if (!c.keys) return null;
  const text = keys.pairs[c.keys.pairKeyRef];
  const bytes = text === undefined ? null : fromBase64Url(text);
  return bytes && bytes.length === 32 ? bytes : null;
}

export type ConnectFailure = "not_connected" | "no_hello_key" | "no_their_hello" | "bad_key";

/**
 * Once both hellos are in: the pair key from this side's saved pair and the public key in their
 * hello, kept under the conversation's id, and the conversation's side and key reference set.
 * A conversation that already has keys is given back as it is.
 */
export async function connectKeys(keys: Keys, c: Conversation): Promise<{ ok: true; keys: Keys; conversation: Conversation } | { ok: false; reason: ConnectFailure }> {
  if (c.keys) return { ok: true, keys, conversation: c };
  if (c.hello.status !== "connected") return { ok: false, reason: "not_connected" };
  const mine = keys.hello[c.id];
  if (!mine) return { ok: false, reason: "no_hello_key" };
  const theirs = theirHello(c);
  if (!theirs) return { ok: false, reason: "no_their_hello" };
  const publicKey = fromBase64Url(mine.publicKey);
  const scalar = fromBase64Url(mine.scalar);
  const their = fromBase64Url(theirs.body.publicKey);
  if (!publicKey || !scalar || !their) return { ok: false, reason: "bad_key" };
  try {
    const pair = await importKeyPair({ publicKey, scalar });
    if (!pair.ok) return { ok: false, reason: "bad_key" };
    const agreed = await derivePairKey(pair.value, their, "conversation");
    if (!agreed.ok) return { ok: false, reason: "bad_key" };
    const ref = c.id;
    const conversationKeys: ConversationKeys = { mySide: sideOf(pair.value.publicKey, their), pairKeyRef: ref };
    const set = setKeys(c, conversationKeys);
    const text = toBase64Url(agreed.value);
    agreed.value.fill(0);
    if (!set.ok) return { ok: false, reason: "not_connected" };
    return { ok: true, keys: { ...keys, pairs: { ...keys.pairs, [ref]: text } }, conversation: set.value };
  } finally {
    scalar.fill(0);
  }
}

/**
 * The pair key this side would agree with another hello's public key, and this side's side, for
 * a key that is not (or not yet) the conversation's own: a hello still waiting to be told apart
 * from others under the same name. Null when this side has no key pair for the conversation or
 * the key is not one. The caller overwrites the pair key after use.
 */
export async function trialPair(keys: Keys, id: LocalId, theirPublicKey: string): Promise<{ pairKey: Uint8Array; mySide: Side } | null> {
  const mine = keys.hello[id];
  if (!mine) return null;
  const publicKey = fromBase64Url(mine.publicKey);
  const scalar = fromBase64Url(mine.scalar);
  const their = fromBase64Url(theirPublicKey);
  if (!publicKey || !scalar || !their) return null;
  try {
    const pair = await importKeyPair({ publicKey, scalar });
    if (!pair.ok) return null;
    const agreed = await derivePairKey(pair.value, their, "conversation");
    if (!agreed.ok) return null;
    return { pairKey: agreed.value, mySide: sideOf(pair.value.publicKey, their) };
  } finally {
    scalar.fill(0);
  }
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
