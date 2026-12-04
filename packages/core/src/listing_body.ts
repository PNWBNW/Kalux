// ---------------------------------------------------------------------------
// A business listing's body: its words, as bytes.
//
//   body = version(1) = 0x01
//        ‖ u16be(len headline)    ‖ headline      UTF-8
//        ‖ u16be(len area)        ‖ area          UTF-8
//        ‖ u16be(len description) ‖ description   UTF-8, may be empty
//
// The business name, the field of work and "taking clients" are not in the
// body: the listings program stores the name and whether the business is
// taking clients beside it, and copies the field of work from the name's
// entry in the names program.
//
// The form is canonical: one listing has one byte string. Each text must be
// in its kept form (text.ts: NFC, no blank space at the ends) and pass the
// same checks as the form (listing.ts), and nothing may follow the
// description. The app compresses these bytes before they go on chain and
// checks that they fit the program's body; that is not this module's work.
//
// Decoding never throws. It refuses, with a reason, anything that is not
// exactly a body this module would write.
// ---------------------------------------------------------------------------

import { utf8ToText } from "@kalux/crypto";
import { LISTING_TEXT_LIMITS, LISTING_TEXT_RULES } from "./listing";
import { type Result, fail, ok } from "./result";
import { type TextRule, isClean, textProblems } from "./text";

export const LISTING_BODY_VERSION = 0x01;

/** The longest body a valid listing gives: 1,747 bytes. */
export const MAX_LISTING_BODY_BYTES = 1 + 3 * 2 + LISTING_TEXT_LIMITS.headline + LISTING_TEXT_LIMITS.area + LISTING_TEXT_LIMITS.description;

export type ListingBody = { readonly headline: string; readonly area: string; readonly description: string };

export type ListingBodyFailure = "malformed" | "too_large" | "unsupported_version" | "bad_text";

const encoder = new TextEncoder();
const RULES: readonly TextRule[] = [LISTING_TEXT_RULES.headline, LISTING_TEXT_RULES.area, LISTING_TEXT_RULES.description];

const textOk = (value: string, rule: TextRule) => isClean(value, rule) && textProblems("x", "x", value, rule).length === 0;

/** The body's bytes, or "bad_text" for text the listing form would not accept as it stands. */
export function encodeListingBody(body: ListingBody): Result<Uint8Array, "bad_text"> {
  const texts: readonly unknown[] = [body?.headline, body?.area, body?.description];
  for (let i = 0; i < 3; i++) {
    const text = texts[i];
    if (typeof text !== "string" || !textOk(text, RULES[i] as TextRule)) return fail("bad_text");
  }
  const parts = texts.map((t) => encoder.encode(t as string));
  const out = new Uint8Array(1 + parts.reduce((n, p) => n + 2 + p.length, 0));
  out[0] = LISTING_BODY_VERSION;
  let at = 1;
  for (const p of parts) {
    out[at] = p.length >> 8;
    out[at + 1] = p.length & 0xff;
    out.set(p, at + 2);
    at += 2 + p.length;
  }
  return ok(out);
}

/** A body from bytes read off chain. Never throws. */
export function decodeListingBody(bytes: unknown): Result<ListingBody, ListingBodyFailure> {
  if (!(bytes instanceof Uint8Array)) return fail("malformed");
  if (bytes.length > MAX_LISTING_BODY_BYTES) return fail("too_large");
  if (bytes.length < 1 + 6) return fail("malformed");
  if (bytes[0] !== LISTING_BODY_VERSION) return fail("unsupported_version");
  const texts: string[] = [];
  let at = 1;
  for (const rule of RULES) {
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
  return ok({ headline: texts[0] as string, area: texts[1] as string, description: texts[2] as string });
}
