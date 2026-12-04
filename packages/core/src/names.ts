// ---------------------------------------------------------------------------
// Account names: the rule for a valid name, and turning what a person typed
// into one.
//
// A name is 3 to 31 characters of lower-case a to z, 0 to 9 and the hyphen.
// It starts and ends with a letter or a digit and never has two hyphens in a
// row. 31 is the most bytes one field element of an Aleo program carries
// whole (31 bytes are always below 2^248), so a name can travel as one field.
//
// What a person types is trimmed of ASCII space and lower-cased. Anything
// outside ASCII is refused, never folded or trimmed: "ｋａｌｕｘ" (full-width)
// or "kalux" with a Kelvin sign for the k would otherwise become "kalux" and
// pass for it. The check for non-ASCII runs before trimming and lower-casing
// for the same reason (the Kelvin sign lower-cases to a plain "k").
// ---------------------------------------------------------------------------

import { type Result, fail, ok } from "./result";

export const MIN_NAME_LENGTH = 3;
export const MAX_NAME_LENGTH = 31;

/** A name that has passed `parseName` or `normalizeName`. */
export type Name = string & { readonly __name: unique symbol };

export type NameProblem =
  | "empty"
  | "not_ascii"
  | "too_short"
  | "too_long"
  | "bad_character"
  | "edge_hyphen"
  | "double_hyphen";

export const NAME_PROBLEM_TEXT: Readonly<Record<NameProblem, string>> = {
  empty: "Type a name.",
  not_ascii: "Use only the letters a to z, the digits 0 to 9 and hyphens.",
  too_short: `A name is at least ${MIN_NAME_LENGTH} characters.`,
  too_long: `A name is at most ${MAX_NAME_LENGTH} characters.`,
  bad_character: "Use only the letters a to z, the digits 0 to 9 and hyphens.",
  edge_hyphen: "A name starts and ends with a letter or a digit.",
  double_hyphen: "A name has no two hyphens in a row.",
};

const isLowerOrDigit = (c: number) => (c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39);

/** Checks a name exactly as given: no trimming, no lower-casing. */
export function parseName(value: unknown): Result<Name, NameProblem> {
  if (typeof value !== "string" || value.length === 0) return fail("empty");
  for (let i = 0; i < value.length; i++) if (value.charCodeAt(i) > 0x7f) return fail("not_ascii");
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (!isLowerOrDigit(c) && c !== 0x2d) return fail("bad_character");
  }
  if (value.length < MIN_NAME_LENGTH) return fail("too_short");
  if (value.length > MAX_NAME_LENGTH) return fail("too_long");
  if (value.startsWith("-") || value.endsWith("-")) return fail("edge_hyphen");
  if (value.includes("--")) return fail("double_hyphen");
  return ok(value as Name);
}

export const isName = (value: unknown): value is Name => parseName(value).ok;

/**
 * What a person typed, as a name: ASCII only, then ASCII spaces, tabs and
 * line breaks trimmed from the ends, lower-cased, then checked. The ASCII
 * check runs first, so no other kind of space is quietly removed.
 */
export function normalizeName(typed: unknown): Result<Name, NameProblem> {
  if (typeof typed !== "string") return fail("empty");
  for (let i = 0; i < typed.length; i++) if (typed.charCodeAt(i) > 0x7f) return fail("not_ascii");
  const trimmed = typed.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
  if (trimmed.length === 0) return fail("empty");
  return parseName(trimmed.toLowerCase());
}
