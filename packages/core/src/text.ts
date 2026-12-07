// ---------------------------------------------------------------------------
// Text a person writes: cleaning it, measuring it and checking it.
//
// Limits are in bytes of UTF-8, not characters, because bytes are what a
// record or a mapping on chain holds. A limit of 120 bytes is 120 letters of
// English and fewer of a script that takes more bytes a letter.
//
// Refused in every field: control characters (a line break is allowed where
// a field has several lines), the characters that override the direction of
// text (which can make one string read as another), the byte order mark,
// the Unicode line and paragraph separators, broken surrogate pairs, and
// characters that draw nothing (`isInvisible`, every Default_Ignorable_Code_Point
// of Unicode 17), so "Kal" and "ux" with a zero-width space or a variation
// selector between cannot pass for one word. Three kinds of them are kept
// where a script or an emoji needs them and refused everywhere else: the
// zero-width joiner and non-joiner, the variation selectors and the tag
// characters, only in the flags of England, Scotland and Wales (`firstRefused`). The check walks code points, not UTF-16
// units, so characters past U+FFFF are seen whole.
// ---------------------------------------------------------------------------

import type { Problem } from "./result";

const encoder = new TextEncoder();

/** True when the string holds no half of a surrogate pair on its own. */
export function isWellFormed(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) return false;
  }
  return true;
}

/** The length of the text in bytes of UTF-8. Only for well-formed text. */
export const byteLength = (text: string): number => encoder.encode(text).length;

const isDirection = (c: number): boolean =>
  c === 0x061c || c === 0x200e || c === 0x200f || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069);

/**
 * Characters that draw nothing, or nothing a person can see: every code point
 * Unicode 17 marks Default_Ignorable_Code_Point except those that steer
 * direction (U+061C, U+200E, U+200F and U+202A to U+202E, refused by
 * `isDirection`) and the
 * zero-width joiner and non-joiner (U+200C, U+200D, refused two in a row and
 * between ASCII characters or the edge of the text, below); and the interlinear annotation marks. By range:
 * the soft hyphen U+00AD, the combining grapheme joiner U+034F, the Hangul
 * fillers U+115F, U+1160, U+3164 and U+FFA0, the Khmer inherent vowels
 * U+17B4 and U+17B5, the Mongolian selectors and vowel separator U+180B to
 * U+180F, the zero-width space U+200B, U+2060 to U+206F (the word joiner,
 * the invisible operators, one unassigned point and the deprecated format
 * characters; U+2066 to U+2069 are also direction), the variation selectors
 * U+FE00 to U+FE0F, the unassigned U+FFF0 to U+FFF8, the interlinear
 * annotation marks U+FFF9 to U+FFFB, the shorthand format controls U+1BCA0
 * to U+1BCA3, the musical format controls U+1D173 to U+1D17A, and U+E0000
 * to U+E0FFF (the tag characters, the supplementary variation selectors
 * U+E0100 to U+E01EF, and the rest unassigned). `firstRefused` lets a
 * variation selector or a tag through only where it changes how the
 * character before it is drawn.
 */
export const isInvisible = (c: number): boolean =>
  c === 0x00ad ||
  c === 0x034f ||
  c === 0x115f ||
  c === 0x1160 ||
  c === 0x17b4 ||
  c === 0x17b5 ||
  (c >= 0x180b && c <= 0x180f) ||
  c === 0x200b ||
  (c >= 0x2060 && c <= 0x206f) ||
  c === 0x3164 ||
  (c >= 0xfe00 && c <= 0xfe0f) ||
  c === 0xffa0 ||
  (c >= 0xfff0 && c <= 0xfffb) ||
  (c >= 0x1bca0 && c <= 0x1bca3) ||
  (c >= 0x1d173 && c <= 0x1d17a) ||
  (c >= 0xe0000 && c <= 0xe0fff);

const isRefused = (c: number, multiline: boolean): boolean =>
  (c < 0x20 && !(multiline && c === 0x0a)) ||
  (c >= 0x7f && c <= 0x9f) ||
  isDirection(c) ||
  c === 0x2028 ||
  c === 0x2029 ||
  c === 0xfeff ||
  isInvisible(c);

const BLACK_FLAG = 0x1f3f4;
const TAG_FIRST = 0xe0020;
const TAG_LAST = 0xe007f;
const CANCEL_TAG = 0xe007f;
/** The tags of the three flags Unicode recommends, each followed by the cancel tag: England, Scotland, Wales. */
const FLAG_TAGS: readonly (readonly number[])[] = ["gbeng", "gbsct", "gbwls"].map((s) => Array.from(s, (ch) => 0xe0000 + (ch.codePointAt(0) as number)));
const ZWNJ = 0x200c;
const ZWJ = 0x200d;
const isJoiner = (c: number | undefined): boolean => c === ZWJ || c === ZWNJ;
const isAscii = (c: number | undefined): boolean => c !== undefined && c < 0x80;

const KEYCAP = 0x20e3;
const TEXT_PRESENTATION = 0xfe0e;
const EMOJI_PRESENTATION = 0xfe0f;
const isVariationSelector = (c: number): boolean => (c >= 0xfe00 && c <= 0xfe0f) || (c >= 0xe0100 && c <= 0xe01ef);
const EMOJI = /^\p{Emoji}$/u;
const HAN = /^\p{Script=Han}$/u;
const SYMBOL = /^\p{S}$/u;
const is = (re: RegExp, c: number | undefined): boolean => c !== undefined && re.test(String.fromCodePoint(c));

/**
 * Whether a variation selector `c` may stand between `before` and `after`.
 * U+FE0E and U+FE0F (text or emoji style) follow a character Unicode marks
 * Emoji, and after an ASCII one (the digits, "#" and "*") only as a keycap,
 * with U+20E3 next, as in 1\uFE0F\u20E3, so they cannot split a run of
 * digits such as a phone number. U+FE00 to U+FE0D follow a Han ideograph or
 * a symbol outside ASCII (the standardized variants of CJK compatibility
 * ideographs and of mathematical symbols). U+E0100 to U+E01EF (ideographic variation
 * sequences) follow a Han ideograph. Nowhere else, so never after a letter
 * such as the "l" of "Kal\uFE0Fux", never first, and never after another
 * selector.
 */
function selectorFits(c: number, before: number | undefined, after: number | undefined): boolean {
  if (c === TEXT_PRESENTATION || c === EMOJI_PRESENTATION) return is(EMOJI, before) && (!isAscii(before) || after === KEYCAP);
  if (c <= 0xfe0d) return is(HAN, before) || (!isAscii(before) && is(SYMBOL, before));
  return is(HAN, before);
}

/** The length of the flag tail (tags and cancel tag) at `at`, if it is one of `FLAG_TAGS`, or 0. */
function flagTail(points: readonly number[], at: number): number {
  for (const tags of FLAG_TAGS) {
    if (tags.every((t, k) => points[at + k] === t) && points[at + tags.length] === CANCEL_TAG) return tags.length + 1;
  }
  return 0;
}

/**
 * The first refused character in a list of code points, as its index, or -1.
 * Tag characters pass only as the tail of one of the three flags Unicode
 * recommends: the black flag, the tags "gbeng", "gbsct" or "gbwls", then the
 * cancel tag (England, Scotland, Wales). Any other run of tags is refused at
 * its first tag, since tags draw nothing and could carry hidden words. The
 * zero-width joiner and non-joiner, which emoji and Persian and Indic text
 * need, are refused two in a row, and where the characters on both sides are
 * ASCII or the edge of the text: there they draw nothing and only split a word
 * that looks whole, or hang off its end. A variation selector passes only
 * after a character it can change (`selectorFits`).
 */
function firstRefused(points: readonly number[], multiline: boolean): number {
  for (let i = 0; i < points.length; i++) {
    const c = points[i] as number;
    if (c === BLACK_FLAG && (points[i + 1] ?? 0) >= TAG_FIRST && (points[i + 1] ?? 0) <= TAG_LAST) {
      const tail = flagTail(points, i + 1);
      if (tail === 0) return i + 1;
      i += tail;
      continue;
    }
    if (isJoiner(c)) {
      const before = points[i - 1];
      const after = points[i + 1];
      if (isJoiner(before) || isJoiner(after)) return i;
      if ((before === undefined || isAscii(before)) && (after === undefined || isAscii(after))) return i;
      continue;
    }
    if (isVariationSelector(c)) {
      if (!selectorFits(c, points[i - 1], points[i + 1])) return i;
      continue;
    }
    if (isRefused(c, multiline)) return i;
  }
  return -1;
}

/**
 * The form a one-line field is kept in: Unicode NFC, spaces at both ends
 * removed. Text that is not well-formed is returned as it is, for the check to refuse.
 */
export function cleanLine(raw: string): string {
  return isWellFormed(raw) ? raw.normalize("NFC").trim() : raw;
}

/** The form a field of several lines is kept in: NFC, every line break as "\n", blank space at both ends removed. */
export function cleanBlock(raw: string): string {
  return isWellFormed(raw) ? raw.normalize("NFC").replace(/\r\n?/g, "\n").trim() : raw;
}

export type TextRule = {
  /** Most bytes of UTF-8. */
  readonly maxBytes: number;
  /** Whether an empty value is refused. */
  readonly required: boolean;
  /** Whether line breaks are allowed. */
  readonly multiline: boolean;
};

/** Whether a value is already in its kept form: what a decoder insists on, so one text has one encoding. */
export const isClean = (value: string, rule: TextRule): boolean => value === (rule.multiline ? cleanBlock(value) : cleanLine(value));

/** The problems with one text field, already cleaned. An empty list means it passes. */
export function textProblems<F extends string>(field: F, label: string, value: unknown, rule: TextRule): Problem<F>[] {
  if (typeof value !== "string") return [{ field, code: "required", message: `${label} is missing.` }];
  if (value.length === 0) return rule.required ? [{ field, code: "required", message: `${label} is needed.` }] : [];
  if (!isWellFormed(value)) return [{ field, code: "bad_characters", message: `${label} holds a character that cannot be stored.` }];
  const points = Array.from(value, (ch) => ch.codePointAt(0) as number);
  if (!rule.multiline && points.includes(0x0a)) return [{ field, code: "one_line", message: `${label} is one line.` }];
  if (firstRefused(points, rule.multiline) >= 0)
    return [{ field, code: "bad_characters", message: `${label} holds a control, direction or invisible character. Remove it and try again.` }];
  const bytes = byteLength(value);
  if (bytes > rule.maxBytes) return [{ field, code: "too_long", limit: rule.maxBytes, message: `${label} is too long: ${bytes} bytes, and the most is ${rule.maxBytes}.` }];
  return [];
}
