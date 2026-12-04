// The first letter between two accounts: a hello, before they share a key.
//
// No conversation key exists yet, so a hello is not sealed with one. It travels as a letter of the
// letters program like every message, and Aleo's own encryption of the record is its only lock:
// the record is readable by the account it is sent to, and by the sender through its own copy.
// What it carries is public in kind (a registered name, a kind of account, a fresh public key and
// one line), never a secret.
//
//   letter bytes = UTF-8 of { "v": 1, "to": "<recipient's name>", "hello": <core's hello message> }
//   lookup id    = 32 random bytes, a new one for every hello sent
//
// The lookup id is random because nobody can predict it but the sender, and nobody needs to: the
// recipient's app reads every letter its account holds, and a letter that is not at a slot it
// expects is tried as a hello. "to" names the recipient so that the sender's own copy (which the
// program gives the sender, and which a second device of the sender's reads back) says whom the
// hello went to. The bytes start with "{", which no envelope does (an envelope's first byte is its
// version, 0x01), so a hello is never mistaken for a sealed message and the reverse.

import { type Bytes, utf8, utf8ToText } from "@kalux/crypto";
import { LETTER_BYTES } from "@kalux/chain";
import { type Message, type Name, isName, parseMessage } from "@kalux/core";

export const HELLO_LETTER_VERSION = 1;

export type HelloLetter = { readonly to: Name; readonly hello: Message<"hello"> };

export type HelloLetterFailure = "not_a_hello" | "too_long";

const OPEN_BRACE = 0x7b;

/** The bytes of a hello letter. Refuses a hello that does not parse, a recipient that is not a name, and bytes over one letter. */
export function encodeHelloLetter(to: Name, hello: Message<"hello">): { ok: true; bytes: Bytes } | { ok: false; reason: HelloLetterFailure } {
  const parsed = parseMessage(hello);
  if (!parsed.ok || parsed.value.kind !== "hello" || !isName(to)) return { ok: false, reason: "not_a_hello" };
  const bytes = utf8(JSON.stringify({ v: HELLO_LETTER_VERSION, to, hello: parsed.value }));
  if (bytes.length > LETTER_BYTES) return { ok: false, reason: "too_long" };
  return { ok: true, bytes };
}

/**
 * A hello letter read back from a record's bytes, or null for anything else: an envelope, junk,
 * text that is not strict UTF-8 or not JSON, any member more or fewer than the three, a version
 * this app does not know, a hello core's parser refuses. Never throws.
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
  if (Object.keys(r).sort().join(",") !== "hello,to,v" || r.v !== HELLO_LETTER_VERSION || !isName(r.to)) return null;
  const hello = parseMessage(r.hello);
  if (!hello.ok || hello.value.kind !== "hello") return null;
  return { to: r.to, hello: hello.value };
}
