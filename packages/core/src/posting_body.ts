// ---------------------------------------------------------------------------
// A posting's body: its text and the business's hiring key, as bytes.
//
//   body = version(1) = 0x01
//        ‖ hiringKey(33)                 the P-256 public key applications are sealed to
//        ‖ u16be(len title)       ‖ title         UTF-8
//        ‖ u16be(len location)    ‖ location      UTF-8, may be empty
//        ‖ u16be(len description) ‖ description   UTF-8
//
// The form is canonical: one posting has one byte string. Each text must be
// in its kept form (text.ts: NFC, no blank space at the ends) and pass the
// same checks as the form, and nothing may follow the description. The app
// compresses these bytes and packs them into the program's body; that is the
// chain package's work, and it checks that the packed body fits.
//
// Decoding never throws. It refuses, with a reason, anything that is not
// exactly a body this module would write.
// ---------------------------------------------------------------------------

import { PUBLIC_KEY_BYTES, isPublicKey, utf8ToText } from "@kalux/crypto";
import { type FactsFailure, type JobPosting, POSTING_TEXT_LIMITS, POSTING_TEXT_RULES, type PostingText, locationFits, parsePostingFacts } from "./posting";
import { type Result, fail, ok } from "./result";
import { type TextRule, isClean, textProblems } from "./text";

export const POSTING_BODY_VERSION = 0x01;

/** The longest body a valid posting gives: 2,280 bytes. */
export const MAX_POSTING_BODY_BYTES =
  1 + PUBLIC_KEY_BYTES + 3 * 2 + POSTING_TEXT_LIMITS.title + POSTING_TEXT_LIMITS.location + POSTING_TEXT_LIMITS.description;

export type PostingBody = PostingText & { readonly hiringKey: Uint8Array };

export type BodyFailure = "malformed" | "too_large" | "unsupported_version" | "bad_key" | "bad_text";

const encoder = new TextEncoder();

const textOk = (value: string, rule: TextRule) => isClean(value, rule) && textProblems("x", "x", value, rule).length === 0;

/** The body's bytes, or why it cannot be written (a key that is not one, or text that would not pass the form). */
export function encodePostingBody(body: PostingBody): Result<Uint8Array, "bad_key" | "bad_text"> {
  if (!isPublicKey(body.hiringKey)) return fail("bad_key");
  const texts = [body.title, body.location, body.description] as const;
  const rules = [POSTING_TEXT_RULES.title, POSTING_TEXT_RULES.location, POSTING_TEXT_RULES.description] as const;
  for (let i = 0; i < 3; i++) {
    const text: unknown = texts[i];
    if (typeof text !== "string" || !textOk(text, rules[i] as TextRule)) return fail("bad_text");
  }
  const parts = texts.map((t) => encoder.encode(t as string));
  const out = new Uint8Array(1 + PUBLIC_KEY_BYTES + parts.reduce((n, p) => n + 2 + p.length, 0));
  out[0] = POSTING_BODY_VERSION;
  out.set(body.hiringKey, 1);
  let at = 1 + PUBLIC_KEY_BYTES;
  for (const p of parts) {
    out[at] = p.length >> 8;
    out[at + 1] = p.length & 0xff;
    out.set(p, at + 2);
    at += 2 + p.length;
  }
  return ok(out);
}

/** A body from bytes read off chain. Never throws. */
export function decodePostingBody(bytes: unknown): Result<PostingBody, BodyFailure> {
  if (!(bytes instanceof Uint8Array)) return fail("malformed");
  if (bytes.length > MAX_POSTING_BODY_BYTES) return fail("too_large");
  if (bytes.length < 1 + PUBLIC_KEY_BYTES + 6) return fail("malformed");
  if (bytes[0] !== POSTING_BODY_VERSION) return fail("unsupported_version");
  const hiringKey = bytes.slice(1, 1 + PUBLIC_KEY_BYTES);
  if (!isPublicKey(hiringKey)) return fail("bad_key");
  const rules = [POSTING_TEXT_RULES.title, POSTING_TEXT_RULES.location, POSTING_TEXT_RULES.description];
  const texts: string[] = [];
  let at = 1 + PUBLIC_KEY_BYTES;
  for (const rule of rules) {
    if (at + 2 > bytes.length) return fail("malformed");
    const len = ((bytes[at] as number) << 8) | (bytes[at + 1] as number);
    at += 2;
    if (len > rule.maxBytes) return fail("too_large");
    if (at + len > bytes.length) return fail("malformed");
    const text = utf8ToText(bytes.subarray(at, at + len));
    if (text === null || !textOk(text, rule)) return fail("bad_text");
    texts.push(text);
    at += len;
  }
  if (at !== bytes.length) return fail("malformed");
  return ok({ hiringKey, title: texts[0] as string, location: texts[1] as string, description: texts[2] as string });
}

/** A whole posting read off chain: its body and its facts, with the key applications are sealed to. */
export type ReadPosting = JobPosting & { readonly hiringKey: Uint8Array };

/**
 * A whole posting from its body's bytes and its facts as the program stores
 * them. Never throws. Besides each part's own checks it applies the rule
 * that spans both, as `validateJobPosting` does: a location is needed unless
 * the work is remote. So every posting this accepts is one the form accepts.
 */
export function parsePosting(bodyBytes: unknown, factsRaw: unknown): Result<ReadPosting, BodyFailure | FactsFailure | "location_required"> {
  const body = decodePostingBody(bodyBytes);
  if (!body.ok) return body;
  const facts = parsePostingFacts(factsRaw);
  if (!facts.ok) return facts;
  if (!locationFits(facts.value.placeType, body.value.location)) return fail("location_required");
  return ok({ ...body.value, ...facts.value });
}
