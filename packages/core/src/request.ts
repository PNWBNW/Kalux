// ---------------------------------------------------------------------------
// A customer's request for work to be done. On the board a request is public:
// anyone can read its words, field and area, and only a business in its field
// can answer (Joshua, 2026-12-04: names are free in any field, so no key could
// keep a field's readers to its real businesses). For something sensitive the
// customer sends the same request privately, as a sealed letter to each
// business they pick (docs/product/PRIVACY_MODEL.md). The customer's identity is not
// part of the request.
// ---------------------------------------------------------------------------

import { utf8ToText } from "@kalux/crypto";
import { type Checked, type Problem, type Result, checked, fail, isRecord, ok } from "./result";
import { type TextRule, cleanBlock, cleanLine, isClean, textProblems } from "./text";
import { FIELDS_OF_WORK, type FieldOfWork } from "./vocabulary";

export const REQUEST_TEXT_LIMITS = { title: 120, area: 120, description: 1_500 } as const;

export const REQUEST_TEXT_RULES: Readonly<Record<"title" | "area" | "description", TextRule>> = {
  title: { maxBytes: REQUEST_TEXT_LIMITS.title, required: true, multiline: false },
  area: { maxBytes: REQUEST_TEXT_LIMITS.area, required: true, multiline: false },
  description: { maxBytes: REQUEST_TEXT_LIMITS.description, required: true, multiline: true },
};

export type CustomerRequest = {
  /** One line on what needs doing. */
  readonly title: string;
  /** The one field of work whose businesses may read it. */
  readonly fieldOfWork: Exclude<FieldOfWork, "none">;
  /** Where the work is: a town or a neighbourhood, never a street address. */
  readonly area: string;
  readonly description: string;
};

export type RequestInput = { readonly title?: unknown; readonly fieldOfWork?: unknown; readonly area?: unknown; readonly description?: unknown };

export type RequestField = "title" | "fieldOfWork" | "area" | "description";

const STREET_TYPES = "street|st|avenue|ave|road|rd|lane|ln|drive|dr|boulevard|blvd|way|court|ct|place|pl|highway|hwy|terrace|parkway|pkwy|circle|cir|crescent|trail|loop|alley|strasse|straße|calle|rue";
const STREET_LINE = new RegExp(`(^|[\\s,(])\\d+[a-z]{0,2}\\s+([\\p{L}\\d.]+\\s+){0,3}(${STREET_TYPES})\\b`, "iu");

/**
 * Whether an area reads as a street address rather than a town or a neighbourhood: a number with a
 * street after it ("12 Alder Street", "1200 NE 45th St", "5th Avenue"), or a unit, suite, apartment or post office
 * box with a number. A postal code on its own ("Seattle 98101") is not refused. The check helps an
 * honest customer keep their address off the board; it cannot stop one who writes it out in words.
 */
export function looksLikeStreetAddress(area: string): boolean {
  if (STREET_LINE.test(area)) return true;
  if (/\b(p\.?\s?o\.?\s?box|apt|apartment|unit|suite|ste)\b\.?\s*#?\s*\d/iu.test(area)) return true;
  return /#\s*\d/u.test(area);
}

const STREET_PROBLEM: Problem<"area"> = { field: "area", code: "bad_format", message: "Give a town or a neighbourhood, never a street address." };

export function validateRequest(raw: RequestInput): Checked<CustomerRequest, RequestField> {
  const input: RequestInput = isRecord(raw) ? raw : {};
  const title = typeof input.title === "string" ? cleanLine(input.title) : input.title;
  const area = typeof input.area === "string" ? cleanLine(input.area) : input.area;
  const description = typeof input.description === "string" ? cleanBlock(input.description) : input.description;
  const problems: Problem<RequestField>[] = [
    ...textProblems("title", "The title", title, REQUEST_TEXT_RULES.title),
    ...textProblems("area", "The area", area, REQUEST_TEXT_RULES.area),
    ...(typeof area === "string" && looksLikeStreetAddress(area) ? [STREET_PROBLEM] : []),
    ...textProblems("description", "The description", description, REQUEST_TEXT_RULES.description),
  ];
  if (!FIELDS_OF_WORK.isKey(input.fieldOfWork) || input.fieldOfWork === "none")
    problems.push({ field: "fieldOfWork", code: "not_in_list", message: "Choose the one field of work that may read this request." });
  return checked(problems, () => ({
    title: title as string,
    fieldOfWork: input.fieldOfWork as CustomerRequest["fieldOfWork"],
    area: area as string,
    description: description as string,
  }));
}

// ---------------------------------------------------------------------------
// A request's words as bytes, for the requests program's body (its field of
// work travels beside it, as the program's own input):
//
//   text = version(1) = 0x01
//        ‖ u16be(len title)       ‖ title         UTF-8
//        ‖ u16be(len area)        ‖ area          UTF-8
//        ‖ u16be(len description) ‖ description   UTF-8
//
// Canonical, as a posting's body is: each text in its kept form and passing
// the form's checks (the area's street check included), nothing after the
// description. The app packs these bytes smaller before they go on chain.
// Decoding never throws.
// ---------------------------------------------------------------------------

export const REQUEST_TEXT_VERSION = 0x01;

/** The longest text a valid request gives: 1,747 bytes. */
export const MAX_REQUEST_TEXT_BYTES = 1 + 3 * 2 + REQUEST_TEXT_LIMITS.title + REQUEST_TEXT_LIMITS.area + REQUEST_TEXT_LIMITS.description;

export type RequestText = Pick<CustomerRequest, "title" | "area" | "description">;

export type RequestTextFailure = "malformed" | "too_large" | "unsupported_version" | "bad_text";

const textEncoder = new TextEncoder();
const RULES_IN_ORDER = [REQUEST_TEXT_RULES.title, REQUEST_TEXT_RULES.area, REQUEST_TEXT_RULES.description] as const;

const textFits = (value: unknown, rule: TextRule, area: boolean): value is string =>
  typeof value === "string" && isClean(value, rule) && textProblems("x", "x", value, rule).length === 0 && !(area && looksLikeStreetAddress(value));

/** A request's words as bytes, or "bad_text" for words the form would not take. */
export function encodeRequestText(request: RequestText): Result<Uint8Array, "bad_text"> {
  const texts = [request?.title, request?.area, request?.description];
  for (let i = 0; i < 3; i++) if (!textFits(texts[i], RULES_IN_ORDER[i] as TextRule, i === 1)) return fail("bad_text");
  const parts = texts.map((t) => textEncoder.encode(t as string));
  const out = new Uint8Array(1 + parts.reduce((n, p) => n + 2 + p.length, 0));
  out[0] = REQUEST_TEXT_VERSION;
  let at = 1;
  for (const p of parts) {
    out[at] = p.length >> 8;
    out[at + 1] = p.length & 0xff;
    out.set(p, at + 2);
    at += 2 + p.length;
  }
  return ok(out);
}

/** A request's words from bytes read off chain. Never throws; refuses anything `encodeRequestText` would not write. */
export function decodeRequestText(bytes: unknown): Result<RequestText, RequestTextFailure> {
  if (!(bytes instanceof Uint8Array)) return fail("malformed");
  if (bytes.length > MAX_REQUEST_TEXT_BYTES) return fail("too_large");
  if (bytes.length < 7) return fail("malformed");
  if (bytes[0] !== REQUEST_TEXT_VERSION) return fail("unsupported_version");
  const texts: string[] = [];
  let at = 1;
  for (let i = 0; i < 3; i++) {
    const rule = RULES_IN_ORDER[i] as TextRule;
    if (at + 2 > bytes.length) return fail("malformed");
    const len = ((bytes[at] as number) << 8) | (bytes[at + 1] as number);
    at += 2;
    if (len > rule.maxBytes) return fail("too_large");
    if (at + len > bytes.length) return fail("malformed");
    const text = utf8ToText(bytes.subarray(at, at + len));
    if (text === null || !textFits(text, rule, i === 1)) return fail("bad_text");
    texts.push(text);
    at += len;
  }
  if (at !== bytes.length) return fail("malformed");
  return ok({ title: texts[0] as string, area: texts[1] as string, description: texts[2] as string });
}
