// A business's answer to a request, sealed so only the customer can open it.
//
// A request on the board carries a one-time hybrid public key the customer's app made for it alone
// (its answer key): crypto's hybrid offer, alg(1) ‖ P-256 public key(33) ‖ ML-KEM-768 encapsulation
// key(1,184), 1,218 bytes. The program has room for 1,612 (ML-KEM-1024's offer is 1,602). The
// private halves (the P-256 scalar and the 64-byte ML-KEM seed) stay in the customer's vault.
//
// The business's app seals with crypto's application exchange, with the request in place of a
// posting:
//
//   context = utf8("kalux-request-answer") ‖ 0x00 ‖ request id (31 bytes, little-endian)
//             ‖ the answering name's key (31 bytes, little-endian)
//   answer, pairKey = hybrid answer of a one-time P-256 pair to the answer key,
//                     bound to the context (purpose "application")
//   reply   = answer(1,122) ‖ envelope(AES-256-GCM under a key from pairKey, bound to the context)
//
// and the envelope holds the JSON
//
//   {"v":1,"kind":"kalux-request-answer","request":"<id, decimal>","from":"<business name>","text":"..."}
//
// The reply is what `answer` stores, at most 2,976 bytes. The one-time P-256 private key is a
// session key, used once and never readable; the pair key is wiped as soon as the envelope is
// sealed and never kept. So once an answer is sent, the business itself has nothing that opens it:
// only the holder of the answer key's private halves does. The context differs from any posting
// id the jobs pages use (those are never this prefix), so an answer cannot be taken for an
// application, and an answer to one request does not open under another's id.
//
// The name's key binds the answer to the business that sent it. The program stores, beside each
// answer, the key of the name the answering account held (its `business_key`), and the customer's
// app opens each answer with that key in the context. So a business that copies another's reply
// bytes (they are public on chain) and sends them as its own gets an answer that does not open,
// and one that seals with another business's key gets the same. The name written inside the
// answer must also be the name of that key, or the answer is refused as `wrong_name`.

import { type JsonObject, type KeyPair, concatBytes, openApplication, sealApplication, utf8 } from "@kalux/crypto";
import { FIELD_BYTES, REPLY_BYTES, nameKey } from "@kalux/chain";
import { type Name, byteLength, cleanBlock, isName, isWellFormed } from "@kalux/core";

export const ANSWER_KIND = "kalux-request-answer";
/** The longest answer text. With the name, the id and the hybrid answer, the worst case still fits the program's 2,976 bytes (a test holds it). */
export const MAX_ANSWER_TEXT_BYTES = 800;

const CONTEXT_PREFIX = concatBytes(utf8("kalux-request-answer"), Uint8Array.of(0));

const fieldBytes = (value: bigint): Uint8Array => {
  const out = new Uint8Array(FIELD_BYTES);
  let n = value;
  for (let i = 0; i < FIELD_BYTES; i++) {
    out[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  return out;
};

/** The bytes an answer is bound to: one request, and the key of the name that answers it. */
export function answerContext(request: bigint, businessKey: bigint): Uint8Array {
  return concatBytes(CONTEXT_PREFIX, fieldBytes(request), fieldBytes(businessKey));
}

export type AnswerTextProblem = "empty" | "too_long" | "bad_characters";

/** The answer text as it will be sent, or why it cannot be. */
export function cleanAnswerText(typed: string): { ok: true; text: string } | { ok: false; reason: AnswerTextProblem } {
  if (typeof typed !== "string" || !isWellFormed(typed)) return { ok: false, reason: "bad_characters" };
  const text = cleanBlock(typed);
  if (text.length === 0) return { ok: false, reason: "empty" };
  if (byteLength(text) > MAX_ANSWER_TEXT_BYTES) return { ok: false, reason: "too_long" };
  // No control characters but the line break.
  for (const c of text) {
    const code = c.codePointAt(0) as number;
    if ((code < 0x20 && code !== 0x0a) || code === 0x7f) return { ok: false, reason: "bad_characters" };
  }
  return { ok: true, text };
}

export type SealAnswerFailure = "bad_answer_key" | "too_long" | "bad_name";

/**
 * Seals an answer to a request's answer key, bound to the key of the answering name (`from`), the
 * key the program will store beside it. The pair key is wiped here; nothing that opens the reply
 * comes back.
 */
export async function sealAnswer(input: { request: bigint; answerKey: Uint8Array; from: Name; text: string }): Promise<{ ok: true; reply: Uint8Array } | { ok: false; reason: SealAnswerFailure }> {
  const key = nameKey(input.from);
  if (!key.ok) return { ok: false, reason: "bad_name" };
  const message: JsonObject = { v: 1, kind: ANSWER_KIND, request: input.request.toString(), from: input.from, text: input.text };
  const sealed = await sealApplication({ postingId: answerContext(input.request, key.value), hiringKey: input.answerKey, application: message });
  if (!sealed.ok) return { ok: false, reason: "bad_answer_key" };
  sealed.value.pairKey.fill(0);
  const reply = sealed.value.parcel;
  if (reply.length > REPLY_BYTES) return { ok: false, reason: "too_long" };
  return { ok: true, reply };
}

export type OpenedAnswer = {
  readonly text: string;
  /** The name the answer gives: always the name whose key the program stored beside it. */
  readonly from: Name;
};

export type OpenAnswerFailure = "does_not_open" | "not_an_answer" | "other_request" | "wrong_name";

/**
 * Opens one reply with the request's answer key (its P-256 pair and ML-KEM seed, from the vault),
 * bound to the business key the program stored beside it. A reply sealed for another business's
 * key (a copy, or a false name) does not open. Never throws on what the reply holds: anyone in the
 * field can send one.
 */
export async function openAnswer(input: { request: bigint; keyPair: KeyPair; kemSeed: Uint8Array; sealed: Uint8Array; businessKey: bigint }): Promise<{ ok: true; value: OpenedAnswer } | { ok: false; reason: OpenAnswerFailure }> {
  let opened: Awaited<ReturnType<typeof openApplication>>;
  try {
    opened = await openApplication({ postingId: answerContext(input.request, input.businessKey), hiring: input.keyPair, kemSeed: input.kemSeed, parcel: input.sealed });
  } catch {
    return { ok: false, reason: "does_not_open" };
  }
  if (!opened.ok) return { ok: false, reason: "does_not_open" };
  opened.value.pairKey.fill(0);
  const m = opened.value.application as Record<string, unknown>;
  const keys = Object.keys(m).sort().join(",");
  if (keys !== "from,kind,request,text,v" || m.v !== 1 || m.kind !== ANSWER_KIND) return { ok: false, reason: "not_an_answer" };
  if (m.request !== input.request.toString()) return { ok: false, reason: "other_request" };
  if (!isName(m.from) || typeof m.text !== "string") return { ok: false, reason: "not_an_answer" };
  const text = cleanAnswerText(m.text);
  if (!text.ok || text.text !== m.text) return { ok: false, reason: "not_an_answer" };
  const key = nameKey(m.from);
  if (!key.ok || key.value !== input.businessKey) return { ok: false, reason: "wrong_name" };
  return { ok: true, value: { text: text.text, from: m.from } };
}
