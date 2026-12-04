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
// the Unicode line and paragraph separators, and broken surrogate pairs.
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

const isRefused = (c: number, multiline: boolean): boolean =>
  (c < 0x20 && !(multiline && c === 0x0a)) ||
  (c >= 0x7f && c <= 0x9f) ||
  c === 0x061c ||
  c === 0x200e ||
  c === 0x200f ||
  (c >= 0x202a && c <= 0x202e) ||
  (c >= 0x2066 && c <= 0x2069) ||
  c === 0x2028 ||
  c === 0x2029 ||
  c === 0xfeff;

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
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c === 0x0a && !rule.multiline) return [{ field, code: "one_line", message: `${label} is one line.` }];
    if (isRefused(c, rule.multiline)) return [{ field, code: "bad_characters", message: `${label} holds a control or direction character. Remove it and try again.` }];
  }
  const bytes = byteLength(value);
  if (bytes > rule.maxBytes) return [{ field, code: "too_long", limit: rule.maxBytes, message: `${label} is too long: ${bytes} bytes, and the most is ${rule.maxBytes}.` }];
  return [];
}
