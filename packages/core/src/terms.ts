// ---------------------------------------------------------------------------
// The terms of a job offer: one byte string, its strict reader and its hash.
// The format is docs/architecture/HANDOFF.md, part 4, which Kalux publishes
// for partner apps to read; this file builds it and nothing more.
//
// THE FIELDS ARE NOT FROZEN. They wait on Joshua's read of part 4 (part 14,
// question 2; docs/plan/PLAN.md, "Waiting on Joshua") and may change until an
// offer has been sent on a live build. Until then a change here changes the
// vectors in terms.vectors.json and the document together.
//
// THE BYTES
//   terms = header ‖ body ‖ letter, every field present, in this order:
//     header   format u8 (01) ‖ kind u8 (1, 2 or 3) ‖ terms_salt (32 bytes)
//     body     kind 1, a job:          title, employment_type, pay_type,
//                                      currency, rate, pay_frequency,
//                                      start_date, minutes_a_week,
//                                      week_start, work_days
//              kind 2, customer work:  title, scope, price_type, currency,
//                                      amount, start_date, end_date, closes,
//                                      warranty_days
//              kind 3, business to     title, relationship, provider, scope,
//              business:               price_type, currency, amount,
//                                      start_date, end_date, net_days
//     letter   text, a block, 0 to 16,000 bytes
//   Integers are big-endian. Text is u16 length then UTF-8. A date is u16
//   year (2000 to 2199), u8 month, u8 day, or 00000000 for unset. An amount
//   is a u64 from 1 to 2^53 - 1 of the currency's smallest unit (cents).
//
// READING IS STRICT
//   decodeTerms refuses a format other than 01, a kind other than 1 to 3, a
//   code outside its table, a number outside its range, a date that is not
//   a real date or is unset where it must be set, a rule between fields that
//   does not hold, text that breaks the format rule or its size, a string
//   that ends early and any byte after the letter, and nothing else. So one
//   byte string has one reading. encodeTerms writes only what decodeTerms
//   reads: it writes the bytes, then reads them back.
//
// THE FORMAT RULE
//   The reading rule for text, by the code point lists of part 4 alone:
//   well-formed UTF-8, no white space of the list at either end (a block's
//   line break counts as one), and none of the refused code points. This
//   file decodes UTF-8 by hand and uses no Unicode table of the engine: no
//   normalising, no white-space list, no character classes, so two honest
//   readers on any engine give the same answer for the same bytes
//   (terms.test.ts reads this file to hold that). The writing rule, core's
//   text rule (text.ts) with this one on top, is applied where the terms are
//   typed, in the business's form (slice H7); no reader depends on it.
//
// THE HASH
//   terms hash = the first 31 bytes of SHA3-256( utf8("KALUX::TERMS::v1") ‖
//                terms ), read as a little-endian number: a field below
//                2^248, as chain's name keys are made (name_key.ts). The
//                program refuses 0; an app that gets 0 draws another salt.
//   The salt is random bytes the business's app draws: without it, whoever
//   sees the hash could guess the pay in a few thousand tries. This package
//   draws nothing; the salt is an argument.
// ---------------------------------------------------------------------------

import { TAGS, sha3_256 } from "@kalux/crypto";
import { closedList } from "./codes";
import { MAX_PAY_CENTS } from "./pay";
import { type Result, fail, ok } from "./result";
import { JOB_KINDS, PAY_TYPES } from "./vocabulary";

// ---- sizes and tables ------------------------------------------------------------------------

/** The format byte this file reads and writes. USDCx, when it comes, comes with format 02. */
export const TERMS_FORMAT = 0x01;
export const TERMS_SALT_BYTES = 32;
/** format, kind and the salt. */
export const TERMS_HEADER_BYTES = 2 + TERMS_SALT_BYTES;
export const TERMS_TITLE_MAX_BYTES = 120;
export const TERMS_SCOPE_MAX_BYTES = 4_000;
export const TERMS_LETTER_MAX_BYTES = 16_000;
/** The longest terms there are: kind 3 with every text at its most. */
export const TERMS_MAX_BYTES = 20_182;
/** The longest fields (the header and the body, the bytes before the letter's length): kind 3's. */
export const TERMS_FIELDS_MAX_BYTES = TERMS_MAX_BYTES - 2 - TERMS_LETTER_MAX_BYTES;
/** The largest amount: core's MAX_PAY_CENTS, 2^53 - 1. */
export const TERMS_MAX_AMOUNT = MAX_PAY_CENTS;
export const TERMS_MAX_MINUTES_A_WEEK = 10_080;
export const TERMS_MAX_WARRANTY_DAYS = 3_650;
export const TERMS_MAX_NET_DAYS = 365;
export const TERMS_FIRST_YEAR = 2000;
export const TERMS_LAST_YEAR = 2199;
/** The domain tag of the terms hash: crypto's registry holds it (`TAGS.TERMS`), beside the export's two. */
export const TERMS_TAG = TAGS.TERMS;
/** Bytes of the digest that make the hash: a field holds 31 whole bytes. */
export const TERMS_HASH_BYTES = 31;

/** The three kinds of offer; the same number as the offer record's `kind`. */
export const TERMS_KINDS = closedList([
  { key: "job", code: 1, label: "A job" },
  { key: "customer-work", code: 2, label: "Customer work" },
  { key: "business", code: 3, label: "Business to business" },
] as const);
export type TermsKind = 1 | 2 | 3;

/** employment_type (kind 1): core's kinds of job, 1 to 6. */
export const TERMS_EMPLOYMENT_TYPES = JOB_KINDS;
/** pay_type (kind 1): core's pay types without 0, "not shown". */
export const TERMS_PAY_TYPES = closedList(PAY_TYPES.entries.filter((e) => e.code !== 0));
/** currency: format 01 has US dollars, in cents, and nothing else. */
export const TERMS_CURRENCIES = closedList([{ key: "usd", code: 1, label: "US dollars" }] as const);
/** pay_frequency (kind 1). */
export const TERMS_PAY_FREQUENCIES = closedList([
  { key: "weekly", code: 1, label: "Weekly" },
  { key: "every-two-weeks", code: 2, label: "Every two weeks" },
  { key: "twice-a-month", code: 3, label: "Twice a month" },
  { key: "monthly", code: 4, label: "Monthly" },
  { key: "when-the-job-ends", code: 5, label: "Once, when the job ends" },
] as const);
/** week_start (kind 1), and the days of work_days: day code n is bit n - 1. */
export const TERMS_WEEKDAYS = closedList([
  { key: "monday", code: 1, label: "Monday" },
  { key: "tuesday", code: 2, label: "Tuesday" },
  { key: "wednesday", code: 3, label: "Wednesday" },
  { key: "thursday", code: 4, label: "Thursday" },
  { key: "friday", code: 5, label: "Friday" },
  { key: "saturday", code: 6, label: "Saturday" },
  { key: "sunday", code: 7, label: "Sunday" },
] as const);
/** price_type: 1 to 3 in kind 2; 1 to 4 in kind 3, where a price per unit is the fourth. */
export const TERMS_PRICE_TYPES = closedList([
  { key: "fixed", code: 1, label: "A fixed price" },
  { key: "hourly", code: 2, label: "By the hour" },
  { key: "estimate", code: 3, label: "An estimate" },
  { key: "per-unit", code: 4, label: "A price per unit" },
] as const);
/** The highest price_type of customer work. */
export const TERMS_CUSTOMER_PRICE_TYPES_UP_TO = 3;
/** closes (kind 2): when the work is done with. */
export const TERMS_CLOSES = closedList([
  { key: "signed-off", code: 1, label: "When the customer signs off" },
  { key: "invoice-paid", code: 2, label: "When the final invoice is paid" },
  { key: "end-date", code: 3, label: "On the end date" },
  { key: "warranty-ends", code: 4, label: "When a warranty ends" },
] as const);
/** relationship (kind 3). */
export const TERMS_RELATIONSHIPS = closedList([
  { key: "subcontractor", code: 1, label: "Subcontractor" },
  { key: "goods", code: 2, label: "Supplier of goods" },
  { key: "services", code: 3, label: "Service provider" },
  { key: "other", code: 4, label: "Other" },
] as const);
/** provider (kind 3): which side provides; the other pays. */
export const TERMS_PROVIDERS = closedList([
  { key: "offering-business", code: 1, label: "The business that offers provides; the business that accepts pays" },
  { key: "accepting-business", code: 2, label: "The business that accepts provides; the business that offers pays" },
] as const);

// ---- the three forms ---------------------------------------------------------------------------

/** A calendar date with no time zone. Null where a field is unset. */
export type TermsDate = { readonly year: number; readonly month: number; readonly day: number };

/** Kind 1: a job. Codes are the tables' above. */
export type JobTerms = {
  readonly kind: 1;
  readonly salt: Uint8Array;
  readonly title: string;
  readonly employmentType: number;
  readonly payType: number;
  readonly currency: number;
  /** The pay for one unit of payType, in cents. */
  readonly rate: number;
  readonly payFrequency: number;
  readonly startDate: TermsDate;
  /** 1 to 10,080; 0 when not fixed. */
  readonly minutesAWeek: number;
  readonly weekStart: number;
  /** Bit 0 Monday to bit 6 Sunday; bit 7 is 0; 0 when not fixed. */
  readonly workDays: number;
  readonly letter: string;
};

/** Kind 2: customer work. */
export type CustomerTerms = {
  readonly kind: 2;
  readonly salt: Uint8Array;
  readonly title: string;
  readonly scope: string;
  readonly priceType: number;
  readonly currency: number;
  readonly amount: number;
  readonly startDate: TermsDate | null;
  readonly endDate: TermsDate | null;
  readonly closes: number;
  /** 1 to 3,650 when closes is 4; otherwise 0. */
  readonly warrantyDays: number;
  readonly letter: string;
};

/** Kind 3: business to business. */
export type BusinessTerms = {
  readonly kind: 3;
  readonly salt: Uint8Array;
  readonly title: string;
  readonly relationship: number;
  readonly provider: number;
  readonly scope: string;
  readonly priceType: number;
  readonly currency: number;
  readonly amount: number;
  readonly startDate: TermsDate | null;
  readonly endDate: TermsDate | null;
  /** Days to pay an invoice, 0 to 365; 0 is due on receipt. */
  readonly netDays: number;
  readonly letter: string;
};

export type Terms = JobTerms | CustomerTerms | BusinessTerms;

/** Why terms bytes are refused, or terms cannot be written. Each refusal of "Reading is strict" has its own. */
export type TermsFailure =
  /** Not bytes at all (decode), or not a terms value (encode). */
  | "not_terms"
  /** A format byte other than 01. */
  | "bad_format"
  /** A kind other than 1, 2 or 3. */
  | "bad_kind"
  /** A salt that is not 32 bytes (encode only: read, the salt is any 32 bytes). */
  | "bad_salt"
  /** A code outside its table. */
  | "bad_code"
  /** A number outside its range. */
  | "out_of_range"
  /** A date that is not a real date. */
  | "bad_date"
  /** A date unset where it must be set. */
  | "date_unset"
  /** end_date before start_date. */
  | "end_before_start"
  /** closes 3 (on the end date) with no end date. */
  | "closes_without_end_date"
  /** warranty_days not matching closes. */
  | "warranty_mismatch"
  /** Bit 7 of work_days set. */
  | "work_days_bit_7"
  /** Text shorter or longer than its size. */
  | "text_size"
  /** Text that is not well-formed UTF-8. */
  | "bad_utf8"
  /** Text holding a code point the format rule refuses (a line break in a line among them). */
  | "bad_character"
  /** Text starting or ending with white space of the format rule's list. */
  | "edge_space"
  /** The bytes end before the last field. */
  | "ends_early"
  /** A byte after the letter. */
  | "trailing_bytes";

// ---- the format rule ---------------------------------------------------------------------------

type Range = readonly [number, number];

/** The code points no text holds (U+000A is let through in a block, by the caller). */
const REFUSED: readonly Range[] = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x00ad, 0x00ad],
  [0x034f, 0x034f],
  [0x061c, 0x061c],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x200b, 0x200b],
  [0x200e, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x206f],
  [0x3164, 0x3164],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xfff0, 0xfffb],
  [0x1bca0, 0x1bca3],
  [0x1d173, 0x1d17a],
  // All of U+E0000 to U+E0FFF but U+E0100 to U+E01EF.
  [0xe0000, 0xe00ff],
  [0xe01f0, 0xe0fff],
];

/** The code points no text starts or ends with (a block's U+000A is added by the caller). */
const EDGE: readonly Range[] = [
  [0x0020, 0x0020],
  [0x00a0, 0x00a0],
  [0x1680, 0x1680],
  [0x2000, 0x200a],
  [0x202f, 0x202f],
  [0x205f, 0x205f],
  [0x3000, 0x3000],
];

const LINE_BREAK = 0x0a;
const within = (ranges: readonly Range[], c: number): boolean => ranges.some(([a, b]) => c >= a && c <= b);

/**
 * Well-formed UTF-8 as code points, decoded by hand: no overlong form, no surrogate, nothing past
 * U+10FFFF, no sequence cut short. Null for anything else.
 */
function codePointsOf(bytes: Uint8Array): number[] | null {
  const out: number[] = [];
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i] as number;
    let n: number;
    let c: number;
    let least: number;
    if (b < 0x80) [n, c, least] = [1, b, 0];
    else if (b >= 0xc2 && b <= 0xdf) [n, c, least] = [2, b & 0x1f, 0x80];
    else if (b >= 0xe0 && b <= 0xef) [n, c, least] = [3, b & 0x0f, 0x800];
    else if (b >= 0xf0 && b <= 0xf4) [n, c, least] = [4, b & 0x07, 0x10000];
    else return null;
    if (i + n > bytes.length) return null;
    for (let k = 1; k < n; k++) {
      const x = bytes[i + k] as number;
      if ((x & 0xc0) !== 0x80) return null;
      c = (c << 6) | (x & 0x3f);
    }
    if (c < least || c > 0x10ffff || (c >= 0xd800 && c <= 0xdfff)) return null;
    out.push(c);
    i += n;
  }
  return out;
}

/** Text as code points, or null when it holds half of a surrogate pair. */
function codePointsOfText(text: string): number[] | null {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return null;
      out.push(0x10000 + ((c - 0xd800) << 10) + (next - 0xdc00));
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) return null;
    else out.push(c);
  }
  return out;
}

/** Code points as UTF-8, by hand. */
function utf8Of(points: readonly number[]): Uint8Array {
  const out: number[] = [];
  for (const c of points) {
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return Uint8Array.from(out);
}

const textOf = (points: readonly number[]): string => {
  let s = "";
  for (const c of points) s += String.fromCodePoint(c);
  return s;
};

/** Which text a field holds: a line has no line break; a block may. */
export type TermsTextShape = { readonly block: boolean; readonly minBytes: number; readonly maxBytes: number };

export const TERMS_TITLE: TermsTextShape = { block: false, minBytes: 1, maxBytes: TERMS_TITLE_MAX_BYTES };
export const TERMS_SCOPE: TermsTextShape = { block: true, minBytes: 1, maxBytes: TERMS_SCOPE_MAX_BYTES };
export const TERMS_LETTER: TermsTextShape = { block: true, minBytes: 0, maxBytes: TERMS_LETTER_MAX_BYTES };

/**
 * The format rule and the field's size over a text's bytes: the text, or why not. In this order:
 * the size, then UTF-8, then each code point, then both ends.
 */
export function readTermsText(bytes: Uint8Array, shape: TermsTextShape): Result<string, "text_size" | "bad_utf8" | "bad_character" | "edge_space"> {
  if (bytes.length < shape.minBytes || bytes.length > shape.maxBytes) return fail("text_size");
  const points = codePointsOf(bytes);
  if (points === null) return fail("bad_utf8");
  for (const c of points) if (!(shape.block && c === LINE_BREAK) && within(REFUSED, c)) return fail("bad_character");
  const atEdge = (c: number | undefined) => c !== undefined && (within(EDGE, c) || (shape.block && c === LINE_BREAK));
  if (atEdge(points[0]) || atEdge(points[points.length - 1])) return fail("edge_space");
  return ok(textOf(points));
}

/** Whether a text meets the format rule and the field's size: what a reader of these terms takes. */
export function isTermsText(text: unknown, shape: TermsTextShape): boolean {
  if (typeof text !== "string") return false;
  const points = codePointsOfText(text);
  return points !== null && readTermsText(utf8Of(points), shape).ok;
}

// ---- reading -----------------------------------------------------------------------------------

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
const isLeap = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
/** The month's last day, in the Gregorian calendar. */
const lastDay = (y: number, m: number): number => (m === 2 && isLeap(y) ? 29 : (DAYS_IN_MONTH[m - 1] as number));

/** Whether a date is a real one between the first and the last year the format takes. */
export const isTermsDate = (d: unknown): d is TermsDate => {
  if (typeof d !== "object" || d === null) return false;
  const { year, month, day } = d as Record<string, unknown>;
  return (
    typeof year === "number" &&
    typeof month === "number" &&
    typeof day === "number" &&
    Number.isInteger(year) &&
    Number.isInteger(month) &&
    Number.isInteger(day) &&
    year >= TERMS_FIRST_YEAR &&
    year <= TERMS_LAST_YEAR &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= lastDay(year, month)
  );
};

const isBefore = (a: TermsDate, b: TermsDate): boolean =>
  a.year !== b.year ? a.year < b.year : a.month !== b.month ? a.month < b.month : a.day < b.day;

class Refused {
  constructor(readonly reason: TermsFailure) {}
}

/** A cursor over the bytes; every read past the end is "ends_early". */
class Reader {
  at = 0;
  constructor(private readonly bytes: Uint8Array) {}
  take(n: number): Uint8Array {
    if (this.at + n > this.bytes.length) throw new Refused("ends_early");
    const out = this.bytes.subarray(this.at, this.at + n);
    this.at += n;
    return out;
  }
  u8(): number {
    return this.take(1)[0] as number;
  }
  u16(): number {
    const b = this.take(2);
    return ((b[0] as number) << 8) | (b[1] as number);
  }
  /** A code of a table whose codes run from 1 to `highest`. */
  code(highest: number): number {
    const v = this.u8();
    if (v < 1 || v > highest) throw new Refused("bad_code");
    return v;
  }
  amount(): number {
    const b = this.take(8);
    let v = 0n;
    for (const x of b) v = (v << 8n) | BigInt(x);
    if (v < 1n || v > BigInt(TERMS_MAX_AMOUNT)) throw new Refused("out_of_range");
    return Number(v);
  }
  date(mustBeSet: boolean): TermsDate | null {
    const b = this.take(4);
    if (b.every((x) => x === 0)) {
      if (mustBeSet) throw new Refused("date_unset");
      return null;
    }
    const d = { year: ((b[0] as number) << 8) | (b[1] as number), month: b[2] as number, day: b[3] as number };
    if (!isTermsDate(d)) throw new Refused("bad_date");
    return d;
  }
  text(shape: TermsTextShape): string {
    const t = readTermsText(this.take(this.u16()), shape);
    if (!t.ok) throw new Refused(t.reason);
    return t.value;
  }
  get left(): number {
    return this.bytes.length - this.at;
  }
}

function datesInOrder(start: TermsDate | null, end: TermsDate | null): void {
  if (start && end && isBefore(end, start)) throw new Refused("end_before_start");
}

function read(bytes: Uint8Array): Terms {
  const r = new Reader(bytes);
  if (r.u8() !== TERMS_FORMAT) throw new Refused("bad_format");
  const kind = r.u8();
  if (kind < 1 || kind > 3) throw new Refused("bad_kind");
  const salt = Uint8Array.from(r.take(TERMS_SALT_BYTES));
  let terms: Terms;
  if (kind === 1) {
    const title = r.text(TERMS_TITLE);
    const employmentType = r.code(TERMS_EMPLOYMENT_TYPES.entries.length);
    const payType = r.code(TERMS_PAY_TYPES.entries.length);
    const currency = r.code(TERMS_CURRENCIES.entries.length);
    const rate = r.amount();
    const payFrequency = r.code(TERMS_PAY_FREQUENCIES.entries.length);
    const startDate = r.date(true) as TermsDate;
    const minutesAWeek = r.u16();
    if (minutesAWeek > TERMS_MAX_MINUTES_A_WEEK) throw new Refused("out_of_range");
    const weekStart = r.code(TERMS_WEEKDAYS.entries.length);
    const workDays = r.u8();
    if (workDays & 0x80) throw new Refused("work_days_bit_7");
    terms = { kind, salt, title, employmentType, payType, currency, rate, payFrequency, startDate, minutesAWeek, weekStart, workDays, letter: "" };
  } else if (kind === 2) {
    const title = r.text(TERMS_TITLE);
    const scope = r.text(TERMS_SCOPE);
    const priceType = r.code(TERMS_CUSTOMER_PRICE_TYPES_UP_TO);
    const currency = r.code(TERMS_CURRENCIES.entries.length);
    const amount = r.amount();
    const startDate = r.date(false);
    const endDate = r.date(false);
    datesInOrder(startDate, endDate);
    const closes = r.code(TERMS_CLOSES.entries.length);
    if (closes === 3 && endDate === null) throw new Refused("closes_without_end_date");
    const warrantyDays = r.u16();
    if (closes === 4) {
      if (warrantyDays === 0) throw new Refused("warranty_mismatch");
      if (warrantyDays > TERMS_MAX_WARRANTY_DAYS) throw new Refused("out_of_range");
    } else if (warrantyDays !== 0) throw new Refused("warranty_mismatch");
    terms = { kind, salt, title, scope, priceType, currency, amount, startDate, endDate, closes, warrantyDays, letter: "" };
  } else {
    const title = r.text(TERMS_TITLE);
    const relationship = r.code(TERMS_RELATIONSHIPS.entries.length);
    const provider = r.code(TERMS_PROVIDERS.entries.length);
    const scope = r.text(TERMS_SCOPE);
    const priceType = r.code(TERMS_PRICE_TYPES.entries.length);
    const currency = r.code(TERMS_CURRENCIES.entries.length);
    const amount = r.amount();
    const startDate = r.date(false);
    const endDate = r.date(false);
    datesInOrder(startDate, endDate);
    const netDays = r.u16();
    if (netDays > TERMS_MAX_NET_DAYS) throw new Refused("out_of_range");
    terms = { kind: 3, salt, title, relationship, provider, scope, priceType, currency, amount, startDate, endDate, netDays, letter: "" };
  }
  const letter = r.text(TERMS_LETTER);
  if (r.left !== 0) throw new Refused("trailing_bytes");
  return { ...terms, letter };
}

/** Terms bytes read by part 4's rules, or the first rule they break. Never throws. */
export function decodeTerms(bytes: unknown): Result<Terms, TermsFailure> {
  if (!(bytes instanceof Uint8Array)) return fail("not_terms");
  try {
    return ok(read(bytes));
  } catch (e) {
    if (e instanceof Refused) return fail(e.reason);
    throw e;
  }
}

// ---- writing -----------------------------------------------------------------------------------

/** Bytes as they are written, refusing a value that does not fit its width. */
class Writer {
  private readonly parts: number[] = [];
  u8(v: unknown, reason: TermsFailure): void {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 0xff) throw new Refused(reason);
    this.parts.push(v);
  }
  u16(v: unknown, reason: TermsFailure): void {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 0xffff) throw new Refused(reason);
    this.parts.push(v >> 8, v & 0xff);
  }
  amount(v: unknown): void {
    if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) throw new Refused("out_of_range");
    let n = BigInt(v);
    const out: number[] = [];
    for (let i = 0; i < 8; i++) {
      out.unshift(Number(n & 0xffn));
      n >>= 8n;
    }
    this.parts.push(...out);
  }
  bytes(b: unknown, length: number, reason: TermsFailure): void {
    if (!(b instanceof Uint8Array) || b.length !== length) throw new Refused(reason);
    for (const x of b) this.parts.push(x);
  }
  date(d: unknown): void {
    if (d === null) return void this.parts.push(0, 0, 0, 0);
    // A real date only: anything else, 0000-00-00 among them, would not read back as given.
    if (!isTermsDate(d)) throw new Refused("bad_date");
    this.u16(d.year, "bad_date");
    this.u8(d.month, "bad_date");
    this.u8(d.day, "bad_date");
  }
  text(t: unknown): void {
    if (typeof t !== "string") throw new Refused("not_terms");
    const points = codePointsOfText(t);
    if (points === null) throw new Refused("bad_utf8");
    const b = utf8Of(points);
    this.u16(b.length, "text_size");
    for (const x of b) this.parts.push(x);
  }
  done(): Uint8Array {
    return Uint8Array.from(this.parts);
  }
}

function write(t: Terms): Uint8Array {
  const w = new Writer();
  w.u8(TERMS_FORMAT, "bad_format");
  w.u8(t.kind, "bad_kind");
  w.bytes(t.salt, TERMS_SALT_BYTES, "bad_salt");
  if (t.kind === 1) {
    w.text(t.title);
    w.u8(t.employmentType, "bad_code");
    w.u8(t.payType, "bad_code");
    w.u8(t.currency, "bad_code");
    w.amount(t.rate);
    w.u8(t.payFrequency, "bad_code");
    if (t.startDate === null) throw new Refused("date_unset");
    w.date(t.startDate);
    w.u16(t.minutesAWeek, "out_of_range");
    w.u8(t.weekStart, "bad_code");
    w.u8(t.workDays, "out_of_range");
  } else if (t.kind === 2) {
    w.text(t.title);
    w.text(t.scope);
    w.u8(t.priceType, "bad_code");
    w.u8(t.currency, "bad_code");
    w.amount(t.amount);
    w.date(t.startDate);
    w.date(t.endDate);
    w.u8(t.closes, "bad_code");
    w.u16(t.warrantyDays, "out_of_range");
  } else {
    w.text(t.title);
    w.u8(t.relationship, "bad_code");
    w.u8(t.provider, "bad_code");
    w.text(t.scope);
    w.u8(t.priceType, "bad_code");
    w.u8(t.currency, "bad_code");
    w.amount(t.amount);
    w.date(t.startDate);
    w.date(t.endDate);
    w.u16(t.netDays, "out_of_range");
  }
  w.text(t.letter);
  return w.done();
}

/**
 * Terms as bytes, or the first rule they break. Writes the bytes, then reads them back with
 * `decodeTerms`, so it never gives bytes a reader refuses. It does not normalise: the form does
 * that before (the writing rule), and the same text always gives the same bytes. Never throws.
 */
export function encodeTerms(terms: Terms): Result<Uint8Array, TermsFailure> {
  if (typeof terms !== "object" || terms === null) return fail("not_terms");
  if (terms.kind !== 1 && terms.kind !== 2 && terms.kind !== 3) return fail("bad_kind");
  let bytes: Uint8Array;
  try {
    bytes = write(terms);
  } catch (e) {
    if (e instanceof Refused) return fail(e.reason);
    throw e;
  }
  const back = decodeTerms(bytes);
  return back.ok ? ok(bytes) : back;
}

// ---- the fields and the letter, as the offer message carries them (part 5) ---------------------

/** Why fields and a letter do not make terms: a reader's refusal, or bytes that read to another letter. */
export type JoinFailure = TermsFailure | "letter_mismatch";

/**
 * Terms bytes cut where the offer message cuts them: the fields, which are the bytes before the
 * letter's length, and the letter as text. Refuses bytes a reader refuses. Never throws.
 */
export function splitTerms(bytes: unknown): Result<{ readonly fields: Uint8Array; readonly letter: string }, TermsFailure> {
  const read = decodeTerms(bytes);
  if (!read.ok) return read;
  const b = bytes as Uint8Array;
  // The letter was read from well-formed UTF-8, so it has code points, and they give back its bytes.
  const letterBytes = utf8Of(codePointsOfText(read.value.letter) as number[]).length;
  return ok({ fields: b.slice(0, b.length - 2 - letterBytes), letter: read.value.letter });
}

/**
 * Terms bytes rebuilt from the fields and the letter, `fields ‖ u16(length of the letter in bytes)
 * ‖ utf8(letter)`, read strictly, with what they read as. The letter must be the one the bytes
 * read back to, so one byte string comes from one pair of fields and letter: fields that carry the
 * start of the letter, with the rest as the letter, are refused (`letter_mismatch`) though the
 * bytes they make would read. A letter that is not well-formed text (half of a surrogate pair) is
 * `bad_utf8`. Never throws.
 */
export function joinTerms(fields: unknown, letter: unknown): Result<{ readonly bytes: Uint8Array; readonly terms: Terms }, JoinFailure> {
  if (!(fields instanceof Uint8Array) || typeof letter !== "string") return fail("not_terms");
  const points = codePointsOfText(letter);
  if (points === null) return fail("bad_utf8");
  const text = utf8Of(points);
  if (text.length > 0xffff) return fail("text_size");
  const bytes = new Uint8Array(fields.length + 2 + text.length);
  bytes.set(fields, 0);
  bytes[fields.length] = text.length >> 8;
  bytes[fields.length + 1] = text.length & 0xff;
  bytes.set(text, fields.length + 2);
  const read = decodeTerms(bytes);
  if (!read.ok) return read;
  if (read.value.letter !== letter) return fail("letter_mismatch");
  return ok({ bytes, terms: read.value });
}

// ---- the hash ----------------------------------------------------------------------------------

const TAG_BYTES = Uint8Array.from(TERMS_TAG, (c) => c.charCodeAt(0));

/** The terms hash of a byte string: a field below 2^248. 0 means: draw another salt. */
export function termsHash(bytes: Uint8Array): bigint {
  const input = new Uint8Array(TAG_BYTES.length + bytes.length);
  input.set(TAG_BYTES, 0);
  input.set(bytes, TAG_BYTES.length);
  const digest = sha3_256(input);
  let n = 0n;
  for (let i = TERMS_HASH_BYTES - 1; i >= 0; i--) n = (n << 8n) | BigInt(digest[i] as number);
  return n;
}
