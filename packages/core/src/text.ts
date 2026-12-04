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
// characters that draw nothing (`isInvisible`), so "Kal" and "ux" with a
// zero-width space between cannot pass for one word. The check walks code
// points, not UTF-16 units, so characters past U+FFFF are seen whole.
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
 * Characters that draw nothing, or nothing a person can see, and are not
 * needed to write any language: the soft hyphen, the combining grapheme
 * joiner, the Hangul and Khmer fillers, the Mongolian selectors and vowel
 * separator, the zero-width space, the word joiner and the invisible
 * operators, the deprecated format characters, the interlinear annotation
 * marks and the tag characters (allowed only inside a flag emoji, below).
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
  (c >= 0x2060 && c <= 0x2064) ||
  (c >= 0x206a && c <= 0x206f) ||
  c === 0x3164 ||
  c === 0xffa0 ||
  (c >= 0xfff9 && c <= 0xfffb) ||
  (c >= 0xe0000 && c <= 0xe007f);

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
const TAG_LAST = 0xe007e;
const CANCEL_TAG = 0xe007f;
const ZWNJ = 0x200c;
const ZWJ = 0x200d;
const isAscii = (c: number | undefined): boolean => c !== undefined && c < 0x80;

/**
 * The first refused character in a list of code points, as its index, or -1.
 * Tag characters pass only as a flag emoji's tail: the black flag, one or more
 * tags, then the cancel tag (how the flags of England, Scotland and Wales are
 * written). The zero-width joiner and non-joiner, which emoji and Persian and
 * Indic text need, are refused between two ASCII characters, where they draw
 * nothing and only split a word that looks whole.
 */
function firstRefused(points: readonly number[], multiline: boolean): number {
  for (let i = 0; i < points.length; i++) {
    const c = points[i] as number;
    if (c === BLACK_FLAG && (points[i + 1] ?? 0) >= TAG_FIRST && (points[i + 1] ?? 0) <= TAG_LAST) {
      let j = i + 1;
      while (j < points.length && (points[j] as number) >= TAG_FIRST && (points[j] as number) <= TAG_LAST) j++;
      if (points[j] !== CANCEL_TAG) return j < points.length ? j : i + 1;
      i = j;
      continue;
    }
    if ((c === ZWJ || c === ZWNJ) && isAscii(points[i - 1]) && isAscii(points[i + 1])) return i;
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
