// ---------------------------------------------------------------------------
// How this package reports what it refuses.
//
// Nothing here throws on input that came from outside: a form, the chain,
// another party's message or the vault. Two shapes come back instead:
//
//   Result   { ok: true, value } or { ok: false, reason } with one reason
//            from a closed list, for parsers and state machines.
//   Checked  { ok: true, value } or { ok: false, problems } with one problem
//            per field, for anything a form shows next to its fields.
// ---------------------------------------------------------------------------

export type Ok<T> = { readonly ok: true; readonly value: T };
export type Fail<R> = { readonly ok: false; readonly reason: R };
export type Result<T, R> = Ok<T> | Fail<R>;

export const ok = <T>(value: T): Ok<T> => ({ ok: true, value });
export const fail = <R>(reason: R): Fail<R> => ({ ok: false, reason });

/** Why a field was refused. Each code has one meaning everywhere in this package. */
export type ProblemCode =
  /** Nothing was given where something is needed. */
  | "required"
  /** Longer than the limit, in bytes of UTF-8 (`limit` says how many). */
  | "too_long"
  /** Shorter than the limit (`limit` says how many). */
  | "too_short"
  /** Holds a character this field does not take: a control character, a direction override, a broken surrogate. */
  | "bad_characters"
  /** A line break in a field that is one line. */
  | "one_line"
  /** Not one of the closed list's values. */
  | "not_in_list"
  /** A number outside its range, or not a whole number. */
  | "out_of_range"
  /** The lowest amount of a range is above the highest. */
  | "min_above_max"
  /** Pay amounts given while pay is not stated, or none given while it is. */
  | "pay_mismatch"
  /** Not in the shape this field takes (a key, an id, a date). */
  | "bad_format"
  /** Too many entries in a list (`limit` says how many). */
  | "too_many";

export type Problem<F extends string = string> = {
  readonly field: F;
  readonly code: ProblemCode;
  readonly limit?: number;
  /** A sentence a form can show as it is. */
  readonly message: string;
};

export type Checked<T, F extends string = string> = Ok<T> | { readonly ok: false; readonly problems: readonly Problem<F>[] };

export const checked = <T, F extends string>(problems: readonly Problem<F>[], value: () => T): Checked<T, F> =>
  problems.length > 0 ? { ok: false, problems } : ok(value());

/** True for a plain object (not null, not a list, not a class instance). */
export const isRecord = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
};

/** True when `value` has exactly these keys, some of them optional, and no others. */
export function hasOnlyKeys(value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean {
  const keys = Object.keys(value);
  for (const key of required) if (!Object.hasOwn(value, key)) return false;
  for (const key of keys) if (!required.includes(key) && !optional.includes(key)) return false;
  return true;
}
