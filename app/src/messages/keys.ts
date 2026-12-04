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

import { type Conversation, type ConversationKeys, type Keys, type LocalId, setKeys, theirHello } from "@kalux/core";
import { derivePairKey, exportKeyPair, fromBase64Url, generateKeyPair, importKeyPair, sideOf, toBase64Url } from "@kalux/crypto";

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
