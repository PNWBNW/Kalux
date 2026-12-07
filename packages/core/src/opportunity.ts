// ---------------------------------------------------------------------------
// An opportunity: a business-to-business posting on the board of
// `kalux_opportunities_v1` (not deployed yet). Work to subcontract, capacity
// to offer, supplies wanted or offered, a partnership, a referral. Everything
// in it is public: the poster's business name and account, its facts, the
// field of work it is for, its words and its response key.
//
// Three parts on chain, each checked here as the program checks it:
//
//   facts   (`Facts`)  kind, direction, place, value type, currency, lowest
//                      and highest value: small numbers a reader filters on.
//                      `update` may change them
//   field   (`post`'s `field_of_work`, outside `Facts`)  0 for any field, or
//                      a field of work's code; set once, never changed
//   body    (`Body`, at most 1,488 bytes)  the words, below
//
// The rule for the value is the program's `facts_ok`: not shown is value type
// 0 with currency 0 and both amounts 0; shown is value type 1 to 5 with a
// currency the program accepts (currency.ts: US dollars in cents, today), the
// highest at least the lowest and at least 1. Amounts are a u64 on chain;
// this app keeps them as JavaScript numbers and refuses anything above
// MAX_VALUE_UNITS (2^53 - 1), the one place it is narrower than the program.
//
// The body, as bytes:
//
//   text = version(1) = 0x01
//        ‖ u16be(len title)       ‖ title         UTF-8, one line, 1 to 120 bytes
//        ‖ u16be(len area)        ‖ area          UTF-8, one line, up to 120 bytes, may be empty
//        ‖ u16be(len description) ‖ description   UTF-8, several lines, 1 to 1,500 bytes
//   body = pack(text)            crypto's pack: 0x00 ‖ text, or 0x01 ‖ u32be(len) ‖ deflate-raw(text),
//                                whichever is shorter, and at most 1,488 bytes
//
// The text is canonical (one opportunity has one text): each part in its kept
// form (text.ts) and nothing after the description. The packing is not:
// another encoder may deflate the same text to other bytes, and they read the
// same. Up to 1,487 bytes of text always fit stored; longer text, up to 1,747
// bytes, fits only when it deflates to 1,488 or fewer, and
// `packOpportunityBody` says "too_long" when it does not.
//
// An opportunity's id is a posting id (ids.ts: 31 bytes, not all zero), the
// program's `id: field`; ids are per account, so an opportunity is named by its
// poster's account and its id together. The 31 bytes are the field read
// little-endian, as chain's postingIdToField and fieldToPostingId.
// ---------------------------------------------------------------------------

import { pack, unpack, utf8ToText } from "@kalux/crypto";
import { closedList } from "./codes";
import { CURRENCIES, type Currency, currencyFits, isAcceptedCurrency } from "./currency";
import { type PostingId, isPostingId, postingIdBytes, postingIdFrom } from "./ids";
import { type Checked, type Problem, type Result, checked, fail, isRecord, ok } from "./result";
import { type TextRule, cleanBlock, cleanLine, isClean, textProblems } from "./text";
import { FIELDS_OF_WORK, type FieldOfWork } from "./vocabulary";

// ---- the closed lists (the codes kalux_opportunities_v1's `facts_ok` checks) -------------------

/** What kind of opportunity it is (`Facts.kind`, 1 to 5). */
export const OPPORTUNITY_KINDS = closedList([
  { key: "subcontracting", code: 1, label: "Work to subcontract" },
  { key: "supply", code: 2, label: "Supplies" },
  { key: "partnership", code: 3, label: "A partnership" },
  { key: "referral", code: 4, label: "Referrals" },
  { key: "other", code: 5, label: "Something else" },
] as const);
export type OpportunityKind = (typeof OPPORTUNITY_KINDS.keys)[number];

/** Whether the poster offers it or seeks it (`Facts.direction`, 1 or 2). */
export const OPPORTUNITY_DIRECTIONS = closedList([
  { key: "offering", code: 1, label: "Offering" },
  { key: "seeking", code: 2, label: "Seeking" },
] as const);
export type OpportunityDirection = (typeof OPPORTUNITY_DIRECTIONS.keys)[number];

/** Where the work is done (`Facts.place`, 1 to 3). */
export const OPPORTUNITY_PLACES = closedList([
  { key: "on-site", code: 1, label: "On site" },
  { key: "remote", code: 2, label: "Remote" },
  { key: "either", code: 3, label: "On site or remote" },
] as const);
export type OpportunityPlace = (typeof OPPORTUNITY_PLACES.keys)[number];

/** What a value is for (`Facts.value_type`, 0 to 5). With "not-shown" an opportunity carries no amounts. */
export const VALUE_TYPES = closedList([
  { key: "not-shown", code: 0, label: "Not shown" },
  { key: "whole-job", code: 1, label: "For the whole job" },
  { key: "hourly", code: 2, label: "An hour" },
  { key: "monthly", code: 3, label: "A month" },
  { key: "yearly", code: 4, label: "A year" },
  { key: "per-unit", code: 5, label: "A unit" },
] as const);
export type ValueType = (typeof VALUE_TYPES.keys)[number];

// ---- numbers the program holds ------------------------------------------------------------------

/** The most bytes a packed body takes on chain: `BODY_BYTES`, 48 fields of 31 bytes. */
export const OPPORTUNITY_BODY_BYTES = 1_488;
/** An opportunity is open for 1 to 30 days (`MAX_DAYS`); `update` sets it again from the block it lands in. */
export const OPPORTUNITY_MIN_DAYS = 1;
export const OPPORTUNITY_MAX_DAYS = 30;
/** How many open opportunities one business may hold while the admin has not set another cap (`DEFAULT_OPEN_CAP`). */
export const OPPORTUNITY_DEFAULT_OPEN_CAP = 10;
/** The field code of an opportunity open to businesses of any field (`field_of_work` 0). */
export const ANY_FIELD_CODE = 0;
/** The largest amount this app reads or writes, in a currency's smallest unit. */
export const MAX_VALUE_UNITS = Number.MAX_SAFE_INTEGER;

/** Whether `days` is a number of days `post` and `update` take. */
export const isOpportunityDays = (days: unknown): days is number =>
  typeof days === "number" && Number.isInteger(days) && days >= OPPORTUNITY_MIN_DAYS && days <= OPPORTUNITY_MAX_DAYS;

// ---- ids --------------------------------------------------------------------------------------

/** An opportunity's id: 31 bytes as 62 hex characters, not all zero, the same shape as a posting's. */
export type OpportunityId = PostingId;
export const isOpportunityId = (v: unknown): v is OpportunityId => isPostingId(v);
/** An id from 31 random bytes the caller drew. */
export const opportunityIdFrom = (random: Uint8Array): Result<OpportunityId, "bad_format"> => postingIdFrom(random);
/** The id's 31 bytes: what crypto's `sealResponse`, `openResponse` and `respondedMarker` take. */
export const opportunityIdBytes = (id: OpportunityId): Uint8Array => postingIdBytes(id);

// ---- the words ---------------------------------------------------------------------------------

export const OPPORTUNITY_TEXT_LIMITS = { title: 120, area: 120, description: 1_500 } as const;

export const OPPORTUNITY_TEXT_RULES: Readonly<Record<"title" | "area" | "description", TextRule>> = {
  title: { maxBytes: OPPORTUNITY_TEXT_LIMITS.title, required: true, multiline: false },
  area: { maxBytes: OPPORTUNITY_TEXT_LIMITS.area, required: false, multiline: false },
  description: { maxBytes: OPPORTUNITY_TEXT_LIMITS.description, required: true, multiline: true },
};

export const OPPORTUNITY_TEXT_VERSION = 0x01;
/** The longest text a valid opportunity gives, before packing: 1,747 bytes. */
export const MAX_OPPORTUNITY_TEXT_BYTES = 1 + 3 * 2 + OPPORTUNITY_TEXT_LIMITS.title + OPPORTUNITY_TEXT_LIMITS.area + OPPORTUNITY_TEXT_LIMITS.description;
/** Text of up to this many bytes always fits stored (the pack marker takes one). */
export const OPPORTUNITY_TEXT_ALWAYS_FITS_BYTES = OPPORTUNITY_BODY_BYTES - 1;

export type OpportunityText = { readonly title: string; readonly area: string; readonly description: string };

export type OpportunityTextFailure = "malformed" | "too_large" | "unsupported_version" | "bad_text";
export type PackBodyFailure = "bad_text" | "too_long";
export type ReadBodyFailure = OpportunityTextFailure | "bad_packing";

const encoder = new TextEncoder();
const RULES_IN_ORDER = [OPPORTUNITY_TEXT_RULES.title, OPPORTUNITY_TEXT_RULES.area, OPPORTUNITY_TEXT_RULES.description] as const;
const textFits = (value: unknown, rule: TextRule): value is string => typeof value === "string" && isClean(value, rule) && textProblems("x", "x", value, rule).length === 0;

/** An opportunity's words as bytes, before packing, or "bad_text" for words the form would not take. */
export function encodeOpportunityText(text: OpportunityText): Result<Uint8Array, "bad_text"> {
  const texts: readonly unknown[] = [text?.title, text?.area, text?.description];
  for (let i = 0; i < 3; i++) if (!textFits(texts[i], RULES_IN_ORDER[i] as TextRule)) return fail("bad_text");
  const parts = texts.map((t) => encoder.encode(t as string));
  const out = new Uint8Array(1 + parts.reduce((n, p) => n + 2 + p.length, 0));
  out[0] = OPPORTUNITY_TEXT_VERSION;
  let at = 1;
  for (const p of parts) {
    out[at] = p.length >> 8;
    out[at + 1] = p.length & 0xff;
    out.set(p, at + 2);
    at += 2 + p.length;
  }
  return ok(out);
}

/** The words back from `encodeOpportunityText`'s bytes. Never throws; refuses anything it would not write. */
export function decodeOpportunityText(bytes: unknown): Result<OpportunityText, OpportunityTextFailure> {
  if (!(bytes instanceof Uint8Array)) return fail("malformed");
  if (bytes.length > MAX_OPPORTUNITY_TEXT_BYTES) return fail("too_large");
  if (bytes.length < 7) return fail("malformed");
  if (bytes[0] !== OPPORTUNITY_TEXT_VERSION) return fail("unsupported_version");
  const texts: string[] = [];
  let at = 1;
  for (const rule of RULES_IN_ORDER) {
    if (at + 2 > bytes.length) return fail("malformed");
    const len = ((bytes[at] as number) << 8) | (bytes[at + 1] as number);
    at += 2;
    if (len > rule.maxBytes) return fail("too_large");
    if (at + len > bytes.length) return fail("malformed");
    const text = utf8ToText(bytes.subarray(at, at + len));
    if (text === null || !textFits(text, rule)) return fail("bad_text");
    texts.push(text);
    at += len;
  }
  if (at !== bytes.length) return fail("malformed");
  return ok({ title: texts[0] as string, area: texts[1] as string, description: texts[2] as string });
}

/** The body as it goes on chain: the words packed, at most 1,488 bytes ("too_long" past that). */
export async function packOpportunityBody(text: OpportunityText): Promise<Result<Uint8Array, PackBodyFailure>> {
  const bytes = encodeOpportunityText(text);
  if (!bytes.ok) return bytes;
  const packed = await pack(bytes.value);
  return packed.length > OPPORTUNITY_BODY_BYTES ? fail("too_long") : ok(packed);
}

/** The words from a body read off chain (the packed bytes, cut to the body's length). Never throws. */
export async function readOpportunityBody(bytes: unknown): Promise<Result<OpportunityText, ReadBodyFailure>> {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return fail("malformed");
  if (bytes.length > OPPORTUNITY_BODY_BYTES) return fail("too_large");
  try {
    const unpacked = await unpack(bytes, MAX_OPPORTUNITY_TEXT_BYTES);
    if (!unpacked.ok) return fail(unpacked.reason === "too_large" ? "too_large" : "bad_packing");
    return decodeOpportunityText(unpacked.value);
  } catch {
    return fail("bad_packing");
  }
}

// ---- the facts ---------------------------------------------------------------------------------

/** A value as an opportunity holds it. `currency` is "none" exactly when the type is "not-shown"; the amounts are in its smallest unit. */
export type OpportunityValue = { readonly type: ValueType; readonly currency: Currency; readonly min: number; readonly max: number };

export type OpportunityFacts = {
  readonly kind: OpportunityKind;
  readonly direction: OpportunityDirection;
  readonly place: OpportunityPlace;
  readonly value: OpportunityValue;
};

/** An opportunity's field of work: a field's key, or "none" (code 0) for one open to businesses of any field. */
export type OpportunityField = FieldOfWork;

/** A whole opportunity as the form gives it and a reader reads it. */
export type Opportunity = OpportunityText & OpportunityFacts & { readonly fieldOfWork: OpportunityField };

/** What a form hands in: text as typed, list values as keys, amounts in the currency's smallest unit. */
export type OpportunityInput = {
  readonly title?: unknown;
  readonly area?: unknown;
  readonly description?: unknown;
  /** A field of work's key, or "none" for any field. */
  readonly fieldOfWork?: unknown;
  readonly kind?: unknown;
  readonly direction?: unknown;
  readonly place?: unknown;
  readonly valueType?: unknown;
  /** A currency key (currency.ts): "usd" when a value is shown, "none" or nothing when it is not. */
  readonly currency?: unknown;
  readonly valueMin?: unknown;
  readonly valueMax?: unknown;
};

export type ValueField = "valueType" | "currency" | "valueMin" | "valueMax";
export type OpportunityFormField = "title" | "area" | "description" | "fieldOfWork" | "kind" | "direction" | "place" | ValueField;

/** The problems with a value given as a type key, a currency key and two amounts. */
export function valueProblems(type: unknown, currency: unknown, min: unknown, max: unknown): Problem<ValueField>[] {
  if (!VALUE_TYPES.isKey(type)) return [{ field: "valueType", code: "not_in_list", message: "Choose whether a value is shown, and what for." }];
  const problems: Problem<ValueField>[] = [];
  if (type === "not-shown") {
    const none = (v: unknown) => v === undefined || v === null || v === 0;
    if (!(currency === undefined || currency === null || currency === "none"))
      problems.push({ field: "currency", code: "pay_mismatch", message: "No value is shown, so it has no currency." });
    if (!(none(min) && none(max))) problems.push({ field: "valueMin", code: "pay_mismatch", message: "No value is shown, so leave the amounts empty." });
    return problems;
  }
  if (currency === undefined || currency === null || currency === "none") problems.push({ field: "currency", code: "required", message: "Choose the currency of the value." });
  else if (!isAcceptedCurrency(currency)) problems.push({ field: "currency", code: "not_in_list", message: "A value can be shown in US dollars only, for now." });
  const amount = (field: "valueMin" | "valueMax", v: unknown, label: string, least: number) => {
    if (v === undefined || v === null) problems.push({ field, code: "required", message: `${label} is needed.` });
    else if (typeof v !== "number" || !Number.isSafeInteger(v) || v < least || v > MAX_VALUE_UNITS)
      problems.push({ field, code: "out_of_range", limit: MAX_VALUE_UNITS, message: `${label} must be a whole number of cents from ${least} to ${MAX_VALUE_UNITS}.` });
  };
  amount("valueMin", min, "The lowest value", 0);
  amount("valueMax", max, "The highest value", 1);
  if (problems.length === 0 && (min as number) > (max as number))
    problems.push({ field: "valueMax", code: "min_above_max", message: "The highest value must be at least the lowest." });
  return problems;
}

const clean = (v: unknown, block: boolean) => (typeof v === "string" ? (block ? cleanBlock(v) : cleanLine(v)) : v);

/**
 * Checks an opportunity as a form gives it, after cleaning its text. Returns the opportunity in its
 * kept form, or one problem per field that has one. Whether the words fit 1,488 bytes once packed
 * is `packOpportunityBody`'s to say.
 */
export function validateOpportunity(raw: OpportunityInput): Checked<Opportunity, OpportunityFormField> {
  const input: OpportunityInput = isRecord(raw) ? raw : {};
  const title = clean(input.title, false);
  const area = clean(input.area ?? "", false);
  const description = clean(input.description, true);
  const problems: Problem<OpportunityFormField>[] = [
    ...textProblems("title", "The title", title, OPPORTUNITY_TEXT_RULES.title),
    ...textProblems("area", "The area", area, OPPORTUNITY_TEXT_RULES.area),
    ...textProblems("description", "The description", description, OPPORTUNITY_TEXT_RULES.description),
  ];
  if (!FIELDS_OF_WORK.isKey(input.fieldOfWork)) problems.push({ field: "fieldOfWork", code: "not_in_list", message: "Choose the field of work, or any field." });
  if (!OPPORTUNITY_KINDS.isKey(input.kind)) problems.push({ field: "kind", code: "not_in_list", message: "Choose the kind of opportunity." });
  if (!OPPORTUNITY_DIRECTIONS.isKey(input.direction)) problems.push({ field: "direction", code: "not_in_list", message: "Choose whether you offer it or seek it." });
  if (!OPPORTUNITY_PLACES.isKey(input.place)) problems.push({ field: "place", code: "not_in_list", message: "Choose where the work is done." });
  problems.push(...valueProblems(input.valueType, input.currency, input.valueMin, input.valueMax));
  return checked(problems, () => {
    const type = input.valueType as ValueType;
    const value: OpportunityValue =
      type === "not-shown"
        ? { type, currency: "none", min: 0, max: 0 }
        : { type, currency: input.currency as Currency, min: input.valueMin as number, max: input.valueMax as number };
    return {
      title: title as string,
      area: area as string,
      description: description as string,
      fieldOfWork: input.fieldOfWork as OpportunityField,
      kind: input.kind as OpportunityKind,
      direction: input.direction as OpportunityDirection,
      place: input.place as OpportunityPlace,
      value,
    };
  });
}

/** An opportunity's facts as the codes the program's `Facts` holds, in its order. */
export type OpportunityFactCodes = {
  readonly kind: number;
  readonly direction: number;
  readonly place: number;
  readonly valueType: number;
  /** The currency's code (currency.ts): 0 when no value is shown, 1 for US dollars. */
  readonly currency: number;
  readonly valueMin: number;
  readonly valueMax: number;
};

export function opportunityFactCodes(facts: OpportunityFacts): OpportunityFactCodes {
  return {
    kind: OPPORTUNITY_KINDS.codeOf(facts.kind),
    direction: OPPORTUNITY_DIRECTIONS.codeOf(facts.direction),
    place: OPPORTUNITY_PLACES.codeOf(facts.place),
    valueType: VALUE_TYPES.codeOf(facts.value.type),
    currency: CURRENCIES.codeOf(facts.value.currency),
    valueMin: facts.value.min,
    valueMax: facts.value.max,
  };
}

/** The code `post` takes as `field_of_work`: 0 for any field. */
export const opportunityFieldCode = (field: OpportunityField): number => FIELDS_OF_WORK.codeOf(field);

export type OpportunityFactsFailure = "bad_kind" | "bad_direction" | "bad_place" | "bad_value" | "malformed";

/**
 * Facts read back from codes on chain (`OpportunityFactCodes`). Never throws: one opportunity that
 * is wrong is refused on its own and cannot stop the rest of a board from being read. A currency
 * the program refuses today (USDCx, a held code) is refused here too.
 */
export function parseOpportunityFacts(raw: unknown): Result<OpportunityFacts, OpportunityFactsFailure> {
  if (!isRecord(raw)) return fail("malformed");
  const kind = OPPORTUNITY_KINDS.byCode(raw.kind)?.key;
  if (!kind) return fail("bad_kind");
  const direction = OPPORTUNITY_DIRECTIONS.byCode(raw.direction)?.key;
  if (!direction) return fail("bad_direction");
  const place = OPPORTUNITY_PLACES.byCode(raw.place)?.key;
  if (!place) return fail("bad_place");
  const type = VALUE_TYPES.byCode(raw.valueType)?.key;
  const currency = CURRENCIES.byCode(raw.currency)?.key;
  if (!type || !currency || !currencyFits(VALUE_TYPES.codeOf(type), CURRENCIES.codeOf(currency))) return fail("bad_value");
  const lo = type === "not-shown" && (raw.valueMin === undefined || raw.valueMin === null) ? 0 : raw.valueMin;
  const hi = type === "not-shown" && (raw.valueMax === undefined || raw.valueMax === null) ? 0 : raw.valueMax;
  if (valueProblems(type, currency, lo, hi).length > 0) return fail("bad_value");
  return ok({ kind, direction, place, value: { type, currency, min: lo as number, max: hi as number } });
}

/** A field of work read back from `field_of_work`: 0 is any field ("none"). A code this app does not know is refused (null). */
export const parseOpportunityField = (code: unknown): OpportunityField | null => FIELDS_OF_WORK.byCode(code)?.key ?? null;
