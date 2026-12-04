// The first letter between two accounts, and the answer to it: a hello, before they share a key.
//
// No conversation key exists yet, so a hello is not sealed with one. It goes through the letters
// program's `hello` function (chain's `helloInputs`), which the sender signs in Shield, and the
// program writes the signer's address into the record it makes (`from`): no caller chooses it.
// Aleo's own encryption of the record is its only lock: the record is readable by the account it
// is sent to, and by the sender through its own copy. What it carries is public in kind (a
// registered name, a kind of account, the public halves of a hybrid key and one line), never a
// secret.
//
//   letter bytes = UTF-8 of { "v": 2, "to": "<recipient's name>", "hello": <core's hello message>,
//                             and either "offer": <hybrid offer>,
//                             or "answer": <hybrid answer> with "re": <the offer's tag> }
//   lookup id    = 32 random bytes, a new one for every hello sent
//
// The offer starts a conversation; the answer answers one offer (crypto's hybrid.ts: an offer is
// alg ‖ P-256 key ‖ ML-KEM-768 encapsulation key, 1,218 bytes; an answer is alg ‖ P-256 key ‖
// ML-KEM-768 ciphertext, 1,122 bytes; both base64url here). The P-256 key in the offer or the
// answer must be the one core's hello message carries. An answer says which offer it answers: "re"
// is crypto's `offerTag` of that offer (the first 16 bytes of its SHA-256, base64url, 22
// characters), so the side that offered takes an answer only to the offer it holds (another device
// of the same account may have made another). A letter without its ML-KEM part, of
// version 1 (the P-256-only hello), or with both or neither of the two halves is refused, so a
// conversation never starts on P-256 alone.
//
// Who sent a hello is the record's `from`, which the program sets to the signer; incoming.ts takes
// a hello as from a name only when `from` is the address the names program gives for that name.
// "to" names the recipient so that the sender's own copy (which a second device of the sender's
// reads back) says whom the hello went to. The bytes start with "{".

import { HYBRID_ANSWER_BYTES, HYBRID_OFFER_BYTES, OFFER_TAG_BYTES, type Bytes, equalBytes, fromBase64Url, parseAnswer, parseOffer, toBase64Url, utf8, utf8ToText } from "@kalux/crypto";
import { HELLO_BYTES } from "@kalux/chain";
import { type Message, type Name, isName, parseMessage } from "@kalux/core";

export const HELLO_LETTER_VERSION = 2;

/**
 * The hybrid half a hello letter carries: an offer starts a conversation, an answer answers one,
 * and names it by `re`, the offer's tag (crypto's `offerTag`).
 */
export type Half = { readonly kind: "offer"; readonly bytes: Uint8Array } | { readonly kind: "answer"; readonly bytes: Uint8Array; readonly re: Uint8Array };

export type HelloLetter = {
  readonly to: Name;
  readonly hello: Message<"hello">;
  readonly half: Half;
};

export type HelloLetterFailure = "not_a_hello" | "too_long";

const OPEN_BRACE = 0x7b;

/** Whether `half` is an accepted offer or answer whose P-256 key is the hello's. */
function halfFits(hello: Message<"hello">, half: Half): boolean {
  const key = fromBase64Url(hello.body.publicKey);
  if (!key) return false;
  if (half.kind === "offer") {
    const o = parseOffer(half.bytes);
    return o.ok && equalBytes(o.value.p256, key);
  }
  const a = parseAnswer(half.bytes);
  return a.ok && equalBytes(a.value.p256, key) && half.re instanceof Uint8Array && half.re.length === OFFER_TAG_BYTES;
}

/** An offer's tag as a hello letter writes it: 22 base64url characters for 16 bytes. Null for anything else. */
function readTag(raw: unknown): Uint8Array | null {
  if (typeof raw !== "string" || raw.length !== 22) return null;
  const bytes = fromBase64Url(raw);
  return bytes && bytes.length === OFFER_TAG_BYTES && toBase64Url(bytes) === raw ? bytes : null;
}

/**
 * The bytes of a hello letter. Refuses a hello that does not parse, a recipient that is not a
 * name, a half that is not an accepted offer or answer or whose P-256 key is not the hello's, and
 * bytes over one hello record.
 */
export function encodeHelloLetter(to: Name, hello: Message<"hello">, half: Half): { ok: true; bytes: Bytes } | { ok: false; reason: HelloLetterFailure } {
  const parsed = parseMessage(hello);
  if (!parsed.ok || parsed.value.kind !== "hello" || !isName(to)) return { ok: false, reason: "not_a_hello" };
  const h = parsed.value as Message<"hello">;
  if (!halfFits(h, half)) return { ok: false, reason: "not_a_hello" };
  const body = half.kind === "offer" ? { offer: toBase64Url(half.bytes) } : { answer: toBase64Url(half.bytes), re: toBase64Url(half.re) };
  const bytes = utf8(JSON.stringify({ v: HELLO_LETTER_VERSION, to, hello: h, ...body }));
  if (bytes.length > HELLO_BYTES) return { ok: false, reason: "too_long" };
  return { ok: true, bytes };
}

/**
 * A hello letter read back from a hello record's bytes, or null for anything else: junk, text
 * that is not strict UTF-8 or not JSON, any member but the four (five for an answer, with its
 * "re" of exactly 22 base64url characters), a version this app does not
 * know (version 1 included), a hello core's parser refuses, a half that is not an accepted offer
 * or answer, or whose P-256 key is not the hello's. Never throws.
 */
export function decodeHelloLetter(bytes: Uint8Array): HelloLetter | null {
  if (!(bytes instanceof Uint8Array) || bytes.length < 2 || bytes.length > HELLO_BYTES || bytes[0] !== OPEN_BRACE) return null;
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
  const kind = keys === "hello,offer,to,v" ? "offer" : keys === "answer,hello,re,to,v" ? "answer" : null;
  if (kind === null || r.v !== HELLO_LETTER_VERSION || !isName(r.to)) return null;
  const part = fromBase64Url(r[kind]);
  if (!part || part.length !== (kind === "offer" ? HYBRID_OFFER_BYTES : HYBRID_ANSWER_BYTES)) return null;
  let half: Half;
  if (kind === "offer") half = { kind, bytes: part };
  else {
    const re = readTag(r.re);
    if (!re) return null;
    half = { kind, bytes: part, re };
  }
  const hello = parseMessage(r.hello);
  if (!hello.ok || hello.value.kind !== "hello") return null;
  const letter: HelloLetter = { to: r.to, hello: hello.value as Message<"hello">, half };
  return halfFits(letter.hello, letter.half) ? letter : null;
}

/** Which half a hello letter kept as base64url (an outbox entry's bytes) carries, or null when it is not one. */
export function halfKindOf(sealed: string): Half["kind"] | null {
  const bytes = fromBase64Url(sealed);
  return bytes ? (decodeHelloLetter(bytes)?.half.kind ?? null) : null;
}
