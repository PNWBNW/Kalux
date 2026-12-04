// The first letter between two accounts: a hello, before they share a key.
//
// No conversation key exists yet, so a hello is not sealed with one. It travels as a letter of the
// letters program like every message, and Aleo's own encryption of the record is its only lock:
// the record is readable by the account it is sent to, and by the sender through its own copy.
// What it carries is public in kind (a registered name, a kind of account, a fresh public key and
// one line), never a secret.
//
//   letter bytes = UTF-8 of { "v": 1, "to": "<recipient's name>", "hello": <core's hello message> }
//                  and, on an answer, "re": [ <answer tag>, ... ] (one to four)
//   lookup id    = 32 random bytes, a new one for every hello sent
//   answer tag   = the first 16 bytes of SHA-256( "KALUX::HELLO_ANSWER::v1" 0x00 public key ),
//                  base64url, one for each hello being answered
//
// The answer tag says which hello an answer answers. A hello goes only to the account that holds
// the name it is written to, so an answer whose tag matches this side's own key was written by
// someone who read this side's hello. A hello from someone else under the same name cannot
// carry it: they never saw the key. That is what lets the side that said hello first tell the
// real answer from a hello anyone could have written (incoming.ts).
//
// The lookup id is random because nobody can predict it but the sender, and nobody needs to: the
// recipient's app reads every letter its account holds, and a letter that is not at a slot it
// expects is tried as a hello. "to" names the recipient so that the sender's own copy (which the
// program gives the sender, and which a second device of the sender's reads back) says whom the
// hello went to. The bytes start with "{", which no envelope does (an envelope's first byte is its
// version, 0x01), so a hello is never mistaken for a sealed message and the reverse.

import { type Bytes, concatBytes, fromBase64Url, toBase64Url, utf8, utf8ToText } from "@kalux/crypto";
import { LETTER_BYTES } from "@kalux/chain";
import { type Message, type Name, isName, parseMessage } from "@kalux/core";

export const HELLO_LETTER_VERSION = 1;

/** The most hellos one answer names. */
export const MAX_ANSWERED = 4;
const ANSWER_TAG_BYTES = 16;
const ANSWER_TAG = "KALUX::HELLO_ANSWER::v1";

export type HelloLetter = {
  readonly to: Name;
  readonly hello: Message<"hello">;
  /** The answer tags of the hellos this one answers; empty for a hello that starts a conversation. */
  readonly re: readonly string[];
};

/** The answer tag of a hello's public key (base64url, as the hello carries it), or null when it is not one. */
export async function answerTag(publicKey: string): Promise<string | null> {
  const key = fromBase64Url(publicKey);
  if (!key || key.length === 0) return null;
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", concatBytes(utf8(ANSWER_TAG), Uint8Array.of(0), key)));
  return toBase64Url(digest.slice(0, ANSWER_TAG_BYTES));
}

const isTag = (v: unknown): v is string => typeof v === "string" && fromBase64Url(v)?.length === ANSWER_TAG_BYTES;

export type HelloLetterFailure = "not_a_hello" | "too_long";

const OPEN_BRACE = 0x7b;

/**
 * The bytes of a hello letter. Refuses a hello that does not parse, a recipient that is not a
 * name, answer tags that are not tags (or more than four, or repeated), and bytes over one letter.
 */
export function encodeHelloLetter(to: Name, hello: Message<"hello">, re: readonly string[] = []): { ok: true; bytes: Bytes } | { ok: false; reason: HelloLetterFailure } {
  const parsed = parseMessage(hello);
  if (!parsed.ok || parsed.value.kind !== "hello" || !isName(to)) return { ok: false, reason: "not_a_hello" };
  if (re.length > MAX_ANSWERED || !re.every(isTag) || new Set(re).size !== re.length) return { ok: false, reason: "not_a_hello" };
  const value = re.length > 0 ? { v: HELLO_LETTER_VERSION, to, hello: parsed.value, re: [...re] } : { v: HELLO_LETTER_VERSION, to, hello: parsed.value };
  const bytes = utf8(JSON.stringify(value));
  if (bytes.length > LETTER_BYTES) return { ok: false, reason: "too_long" };
  return { ok: true, bytes };
}

/**
 * A hello letter read back from a record's bytes, or null for anything else: an envelope, junk,
 * text that is not strict UTF-8 or not JSON, any member but the three and "re", a version this
 * app does not know, a hello core's parser refuses, an "re" that is not one to four distinct
 * answer tags. Never throws.
 */
export function decodeHelloLetter(bytes: Uint8Array): HelloLetter | null {
  if (!(bytes instanceof Uint8Array) || bytes.length < 2 || bytes.length > LETTER_BYTES || bytes[0] !== OPEN_BRACE) return null;
  const text = utf8ToText(bytes);
  if (text === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const keys = Object.keys(r).sort().join(",");
  if ((keys !== "hello,to,v" && keys !== "hello,re,to,v") || r.v !== HELLO_LETTER_VERSION || !isName(r.to)) return null;
  let re: string[] = [];
  if (keys === "hello,re,to,v") {
    if (!Array.isArray(r.re) || r.re.length === 0 || r.re.length > MAX_ANSWERED) return null;
    re = [];
    for (let i = 0; i < r.re.length; i++) {
      const tag: unknown = Object.hasOwn(r.re, i) ? r.re[i] : undefined;
      if (!isTag(tag) || re.includes(tag)) return null;
      re.push(tag);
    }
  }
  const hello = parseMessage(r.hello);
  if (!hello.ok || hello.value.kind !== "hello") return null;
  return { to: r.to, hello: hello.value, re };
}
