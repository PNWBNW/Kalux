// ---------------------------------------------------------------------------
// A review of a business, and the business's reply: their words, stars and
// tags, and the heights a job offer runs by.
//
// A review is written with a ticket the reviews program (`kalux_reviews_v1`,
// not deployed yet) gives an account that accepted a job offer from the
// business. On chain it is public: stars (1 to 5), one byte of tags, and its
// words, packed into at most 992 bytes (32 fields of 31 bytes, one letter's
// size). A reply is the same words, never empty.
//
// The words, as bytes:
//
//   words   = (nothing)                               no words: a rating alone (a review only)
//           | pack(0x01 ‖ text UTF-8)                 crypto's pack, the shorter of:
//                                                       0x00 ‖ bytes                        stored
//                                                       0x01 ‖ u32be(len) ‖ deflate-raw(bytes)
//
// The text is in its kept form (text.ts: NFC, "\n" line breaks, no blank
// space at either end), several lines, at most 1,500 bytes, and holds no
// personal detail that `findPersonalDetail` finds. Up to 990 bytes of text
// always fit stored; longer text, up to 1,500 bytes, fits only when it
// deflates to 992 bytes or fewer, and `packReviewWords` says "too_long" when
// it does not. Empty words are no bytes at all (length 0 on chain), never a
// packed empty text, so a rating alone has one form.
//
// Reading words off chain refuses anything `packReviewWords` would not have
// written from some text: an unknown version, text not in its kept form, a
// packed empty text, and words holding a personal detail (`personal_detail`,
// its own reason, so the page can say why it shows a gap). Deflate itself is
// not canonical: another encoder may give other bytes for the same text, and
// they read the same.
//
// The tags: eight yes-or-no bits whose meaning is this list. The program does
// not check them, so a later app can add a tag without changing it; a reader
// ignores a bit it does not know. A writer sets only bits in the list.
//
// The heights: a job offer's deadline (`accept_by`) is a whole day (a
// multiple of 28,800 blocks), any whole number of days from 1 to 365 ahead
// (docs/architecture/HANDOFF.md, part 5; the offer form offers OFFER_DAYS
// until slice H7 gives it the deadline in days). A deadline read from a record
// counts when it is a whole day and less than 366 days ahead of the height
// read (`deadlineCounts`): the app never writes another, and the acceptor's
// check ignores one it would never have written. A review can be written up
// to REVIEW_WINDOW_BLOCKS after it. These numbers are the reviews program's
// (`kalux_reviews_v1`: REVIEW_WINDOW, MAX_ACCEPT_BY, TEXT_BYTES).
// ---------------------------------------------------------------------------

import { pack, unpack, utf8ToText } from "@kalux/crypto";
import { closedList } from "./codes";
import { type PersonalDetail, findPersonalDetail, personalDetailMessage } from "./personal_details";
import { type Checked, type Problem, type Result, checked, fail, isRecord, ok } from "./result";
import { type TextRule, cleanBlock, isClean, textProblems } from "./text";

// ---- stars ---------------------------------------------------------------------------

export const MIN_STARS = 1;
export const MAX_STARS = 5;

/** Whether a value is a whole number of stars, 1 to 5: what the program checks. */
export const isStars = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= MIN_STARS && v <= MAX_STARS;

// ---- tags ------------------------------------------------------------------------------

/**
 * The tags a review can carry. A tag's code is its bit in the byte (bit 0 is the lowest). A code
 * never changes and is never given to another tag; bits 6 and 7 are not given yet.
 */
export const REVIEW_TAGS = closedList([
  { key: "on-time", code: 0, label: "On time" },
  { key: "tidy", code: 1, label: "Left things tidy" },
  { key: "clear-communication", code: 2, label: "Communicated clearly" },
  { key: "fair-price", code: 3, label: "Fair price" },
  { key: "good-work", code: 4, label: "Good work" },
  { key: "would-hire-again", code: 5, label: "Would hire again" },
] as const);
export type ReviewTag = (typeof REVIEW_TAGS.keys)[number];

/** The bits a tag of the list uses. */
export const KNOWN_TAG_BITS = REVIEW_TAGS.entries.reduce((bits, e) => bits | (1 << e.code), 0);

for (const e of REVIEW_TAGS.entries) if (e.code > 7) throw new Error(`A tag's bit is past the byte: ${e.key}`);

/** Tags as the byte the program stores, or why not: a tag not in the list, or one given twice. */
export function tagsToByte(tags: unknown): Result<number, "unknown_tag" | "repeated_tag"> {
  if (!Array.isArray(tags)) return fail("unknown_tag");
  let byte = 0;
  for (const t of tags) {
    if (!REVIEW_TAGS.isKey(t)) return fail("unknown_tag");
    const bit = 1 << REVIEW_TAGS.codeOf(t);
    if (byte & bit) return fail("repeated_tag");
    byte |= bit;
  }
  return ok(byte);
}

/** The tags in a byte read off chain, in the list's order. Bits not in the list are ignored. Refuses only a value that is not a byte. */
export function tagsFromByte(byte: unknown): Result<ReviewTag[], "not_a_byte"> {
  if (typeof byte !== "number" || !Number.isInteger(byte) || byte < 0 || byte > 255) return fail("not_a_byte");
  return ok(REVIEW_TAGS.entries.filter((e) => byte & (1 << e.code)).map((e) => e.key));
}

/** Whether a byte sets only bits of the list: what this app writes. */
export const isWrittenTagByte = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 255 && (v & ~KNOWN_TAG_BITS) === 0;

// ---- words ----------------------------------------------------------------------------

/** The most bytes a review's or a reply's packed words take on chain: 32 fields of 31 bytes. */
export const REVIEW_TEXT_BYTES = 992;
/** The most bytes of text, before packing. */
export const REVIEW_WORDS_MAX_BYTES = 1_500;
/** Text of up to this many bytes always fits stored (the pack marker and the version take two). */
export const REVIEW_WORDS_ALWAYS_FIT_BYTES = REVIEW_TEXT_BYTES - 2;
export const REVIEW_WORDS_VERSION = 0x01;
/** The longest bytes `encodeReviewWords` gives. */
export const MAX_REVIEW_WORDS_ENCODED = 1 + REVIEW_WORDS_MAX_BYTES;

export const REVIEW_WORDS_RULE: TextRule = { maxBytes: REVIEW_WORDS_MAX_BYTES, required: false, multiline: true };
export const REPLY_WORDS_RULE: TextRule = { maxBytes: REVIEW_WORDS_MAX_BYTES, required: true, multiline: true };

export type WordsFailure = "bad_text" | "personal_detail";
export type PackWordsFailure = WordsFailure | "too_long";
export type ReadWordsFailure = "malformed" | "too_large" | "unsupported_version" | "bad_text" | "personal_detail" | "bad_packing" | "empty";

const encoder = new TextEncoder();

function wordsCheck(text: unknown, rule: TextRule): Result<string, WordsFailure> {
  if (typeof text !== "string" || !isClean(text, rule) || textProblems("x", "x", text, rule).length > 0) return fail("bad_text");
  return findPersonalDetail(text) ? fail("personal_detail") : ok(text);
}

/** Non-empty words as bytes, before packing: 0x01 then the text. Empty words are no bytes and never come here. */
export function encodeReviewWords(text: string): Result<Uint8Array, WordsFailure> {
  const checkedText = wordsCheck(text, REPLY_WORDS_RULE);
  if (!checkedText.ok) return checkedText;
  const body = encoder.encode(checkedText.value);
  const out = new Uint8Array(1 + body.length);
  out[0] = REVIEW_WORDS_VERSION;
  out.set(body, 1);
  return ok(out);
}

/** The text back from `encodeReviewWords`' bytes. Never throws; refuses anything it would not write. */
export function decodeReviewWords(bytes: unknown): Result<string, Exclude<ReadWordsFailure, "bad_packing" | "empty">> {
  if (!(bytes instanceof Uint8Array) || bytes.length < 1) return fail("malformed");
  if (bytes.length > MAX_REVIEW_WORDS_ENCODED) return fail("too_large");
  if (bytes[0] !== REVIEW_WORDS_VERSION) return fail("unsupported_version");
  // An empty text has no bytes at all; a version byte alone is not one.
  if (bytes.length === 1) return fail("malformed");
  const text = utf8ToText(bytes.subarray(1));
  if (text === null) return fail("bad_text");
  const back = wordsCheck(text, REPLY_WORDS_RULE);
  return back.ok ? back : fail(back.reason);
}

async function packWords(text: unknown, rule: TextRule): Promise<Result<Uint8Array, PackWordsFailure>> {
  const checkedText = wordsCheck(text, rule);
  if (!checkedText.ok) return checkedText;
  if (checkedText.value.length === 0) return ok(new Uint8Array(0));
  const bytes = encodeReviewWords(checkedText.value);
  if (!bytes.ok) return bytes;
  const packed = await pack(bytes.value);
  return packed.length > REVIEW_TEXT_BYTES ? fail("too_long") : ok(packed);
}

/** A review's words as they go on chain: no bytes for no words, else packed, at most 992 bytes. */
export const packReviewWords = (text: string): Promise<Result<Uint8Array, PackWordsFailure>> => packWords(text, REVIEW_WORDS_RULE);

/** A reply's words as they go on chain: packed, at most 992 bytes. Empty words are refused ("bad_text"). */
export const packReplyWords = (text: string): Promise<Result<Uint8Array, PackWordsFailure>> => packWords(text, REPLY_WORDS_RULE);

async function readWords(bytes: unknown, emptyAllowed: boolean): Promise<Result<string, ReadWordsFailure>> {
  if (!(bytes instanceof Uint8Array)) return fail("malformed");
  if (bytes.length === 0) return emptyAllowed ? ok("") : fail("empty");
  if (bytes.length > REVIEW_TEXT_BYTES) return fail("too_large");
  try {
    const unpacked = await unpack(bytes, MAX_REVIEW_WORDS_ENCODED);
    if (!unpacked.ok) return fail(unpacked.reason === "too_large" ? "too_large" : "bad_packing");
    return decodeReviewWords(unpacked.value);
  } catch {
    return fail("bad_packing");
  }
}

/** A review's words from the bytes read off chain (the packed bytes, cut to their length). No bytes read as no words. Never throws. */
export const readReviewWords = (bytes: Uint8Array): Promise<Result<string, ReadWordsFailure>> => readWords(bytes, true);

/** A reply's words from the bytes read off chain. No bytes is refused ("empty"): the program never stores an empty reply. Never throws. */
export const readReplyWords = (bytes: Uint8Array): Promise<Result<string, ReadWordsFailure>> => readWords(bytes, false);

// ---- the forms ---------------------------------------------------------------------------

export type ReviewInput = { readonly stars?: unknown; readonly tags?: unknown; readonly words?: unknown };
export type ReviewField = "stars" | "tags" | "words";
export type ReviewDraft = {
  readonly stars: number;
  /** In the list's order. */
  readonly tags: readonly ReviewTag[];
  /** The byte the program stores. */
  readonly tagByte: number;
  /** In its kept form; may be empty. */
  readonly words: string;
};

function detailProblem<F extends string>(field: F, detail: PersonalDetail | null, what: string): Problem<F>[] {
  return detail ? [{ field, code: "bad_format", message: personalDetailMessage(detail, what) }] : [];
}

/**
 * A review as the form gave it: stars 1 to 5, tags from the list, words of up to 1,500 bytes with
 * no personal detail (words left out are no words). Whether the words fit 992 bytes once packed is
 * `packReviewWords`' to say.
 */
export function validateReview(raw: ReviewInput): Checked<ReviewDraft, ReviewField> {
  const input: ReviewInput = isRecord(raw) ? raw : {};
  // Words are optional: a form that leaves them out gives a rating alone.
  const words = input.words === undefined ? "" : typeof input.words === "string" ? cleanBlock(input.words) : input.words;
  const problems: Problem<ReviewField>[] = [];
  if (!isStars(input.stars)) problems.push({ field: "stars", code: "out_of_range", message: "Choose from one to five stars." });
  const tagByte = tagsToByte(input.tags ?? []);
  if (!tagByte.ok) problems.push({ field: "tags", code: "not_in_list", message: "Choose tags from the list, each once." });
  const textProblemsFound = textProblems("words", "The review", words, REVIEW_WORDS_RULE);
  problems.push(...textProblemsFound);
  if (textProblemsFound.length === 0) problems.push(...detailProblem("words", findPersonalDetail(words), "Reviews"));
  return checked(problems, () => {
    const byte = (tagByte as { value: number }).value;
    const tags = (tagsFromByte(byte) as { value: ReviewTag[] }).value;
    return { stars: input.stars as number, tags, tagByte: byte, words: words as string };
  });
}

/** A reply as the form gave it: words of 1 to 1,500 bytes with no personal detail. */
export function validateReply(raw: { readonly words?: unknown }): Checked<{ readonly words: string }, "words"> {
  const input = isRecord(raw) ? raw : {};
  const words = typeof input.words === "string" ? cleanBlock(input.words) : input.words;
  const problems: Problem<"words">[] = [...textProblems("words", "The reply", words, REPLY_WORDS_RULE)];
  if (problems.length === 0) problems.push(...detailProblem("words", findPersonalDetail(words), "Replies"));
  return checked(problems, () => ({ words: words as string }));
}

// ---- heights -------------------------------------------------------------------------------

/** Blocks in a day, as the reviews program counts them (one block about every 3 seconds). */
export const JOB_DAY_BLOCKS = 28_800;
/** The fewest days ahead an offer's deadline may be. */
export const MIN_OFFER_DAYS = 1;
/** The most days ahead an offer's deadline may be: a year, the review window. */
export const MAX_OFFER_DAYS = 365;
/** A deadline counts when it is less than this many blocks ahead of the height read: 366 days, 10,540,800. */
export const DEADLINE_HORIZON_BLOCKS = (MAX_OFFER_DAYS + 1) * JOB_DAY_BLOCKS;
/** The days the offer form offers today, until slice H7 gives it any number from 1 to 365. */
export const OFFER_DAYS = [7, 14, 30] as const;
export type OfferDays = (typeof OFFER_DAYS)[number];
/** The offer's days the app chooses unless the business picks another. */
export const DEFAULT_OFFER_DAYS: OfferDays = 14;
/** How long after an offer's deadline its review can be written: 365 days of blocks (the program's REVIEW_WINDOW). */
export const REVIEW_WINDOW_BLOCKS = 365 * JOB_DAY_BLOCKS;
/** The latest deadline the program takes (its MAX_ACCEPT_BY), so the window cannot pass a u32. */
export const MAX_ACCEPT_BY = 0xffff_ffff - REVIEW_WINDOW_BLOCKS;
/** The latest whole day at or before MAX_ACCEPT_BY. */
export const LAST_ACCEPT_BY = Math.floor(MAX_ACCEPT_BY / JOB_DAY_BLOCKS) * JOB_DAY_BLOCKS;

export const isOfferDays = (v: unknown): v is OfferDays => (OFFER_DAYS as readonly unknown[]).includes(v);

/** Whether a value is a number of days an offer's deadline may be ahead: a whole number, 1 to 365. */
export const isOfferDayCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= MIN_OFFER_DAYS && v <= MAX_OFFER_DAYS;

/** Whether a height is a deadline this app sets: a whole day, above 0, at most LAST_ACCEPT_BY. */
export const isAcceptBy = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= LAST_ACCEPT_BY && v % JOB_DAY_BLOCKS === 0;

/**
 * The deadline of an offer made at `height`, `days` ahead: the first whole day at least that many
 * days of blocks after the height. So it is `days` days ahead and up to one day less one block
 * more: at most 10,540,799 blocks for 365, always under DEADLINE_HORIZON_BLOCKS. Null for a height
 * that is not one, days that are not a whole number from 1 to 365, or a deadline past
 * LAST_ACCEPT_BY.
 */
export function acceptByFor(height: number, days: number): number | null {
  if (!Number.isSafeInteger(height) || height < 0 || !isOfferDayCount(days)) return null;
  const at = Math.ceil((height + days * JOB_DAY_BLOCKS) / JOB_DAY_BLOCKS) * JOB_DAY_BLOCKS;
  return isAcceptBy(at) ? at : null;
}

/**
 * Whether a deadline read from a record counts, at the height the app read (HANDOFF.md, part 5,
 * check 7): a whole day this app could set (`isAcceptBy`) and less than 366 days of blocks ahead of
 * the height. A deadline already passed still counts; whether it leaves time to accept is a
 * separate test (ACCEPT_WINDOW_BLOCKS, the app's). False for a height that is not one.
 */
export function deadlineCounts(acceptBy: unknown, height: number): boolean {
  if (!Number.isSafeInteger(height) || height < 0 || !isAcceptBy(acceptBy)) return false;
  return acceptBy - height < DEADLINE_HORIZON_BLOCKS;
}

/** The last height a review of a job with this deadline can be written at. */
export const reviewOpenUntil = (acceptBy: number): number => acceptBy + REVIEW_WINDOW_BLOCKS;
