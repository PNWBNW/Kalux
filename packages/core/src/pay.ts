// ---------------------------------------------------------------------------
// Pay on a posting: a type and a range in cents.
//
// With pay not stated both amounts are 0. Otherwise the lowest is at least
// one cent, the highest is at least the lowest, and neither is above the cap
// for its type. The caps are far above any real local job, so they refuse
// only a slip (cents typed where dollars were meant, or a stray digit), and
// they keep every amount a safe whole number in JavaScript and a u64 on chain.
// ---------------------------------------------------------------------------

import { type Problem, type Result, fail, ok } from "./result";
import { PAY_TYPES, type PayType } from "./vocabulary";

/** $10,000 an hour, in cents. */
export const MAX_HOURLY_CENTS = 1_000_000;
/** $10,000,000 a year, in cents. */
export const MAX_SALARY_CENTS = 1_000_000_000;

export type PayRange = { readonly type: PayType; readonly minCents: number; readonly maxCents: number };

export type PayField = "payType" | "payMin" | "payMax";

const capOf = (type: PayType): number => (type === "hourly" ? MAX_HOURLY_CENTS : type === "salary" ? MAX_SALARY_CENTS : 0);

/** The problems with a pay range given as a type key and two amounts in cents. */
export function payProblems(type: unknown, min: unknown, max: unknown): Problem<PayField>[] {
  if (!PAY_TYPES.isKey(type)) return [{ field: "payType", code: "not_in_list", message: "Choose how pay is given." }];
  if (type === "not-stated") {
    const none = (v: unknown) => v === undefined || v === null || v === 0;
    return none(min) && none(max) ? [] : [{ field: "payMin", code: "pay_mismatch", message: "Pay is not stated, so leave the amounts empty." }];
  }
  const problems: Problem<PayField>[] = [];
  const cap = capOf(type);
  const amount = (field: "payMin" | "payMax", v: unknown, label: string) => {
    if (v === undefined || v === null) problems.push({ field, code: "required", message: `${label} is needed.` });
    else if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1 || v > cap)
      problems.push({ field, code: "out_of_range", limit: cap, message: `${label} must be a whole number of cents from 1 to ${cap}.` });
  };
  amount("payMin", min, "The lowest pay");
  amount("payMax", max, "The highest pay");
  if (problems.length === 0 && (min as number) > (max as number))
    problems.push({ field: "payMax", code: "min_above_max", message: "The highest pay must be at least the lowest." });
  return problems;
}

/** A range read back from codes on chain. Never throws. */
export function payFromCodes(typeCode: unknown, min: unknown, max: unknown): Result<PayRange, "bad_pay"> {
  const type = PAY_TYPES.byCode(typeCode)?.key;
  if (!type) return fail("bad_pay");
  const lo = type === "not-stated" && (min === undefined || min === null) ? 0 : min;
  const hi = type === "not-stated" && (max === undefined || max === null) ? 0 : max;
  if (payProblems(type, lo, hi).length > 0) return fail("bad_pay");
  return ok({ type, minCents: lo as number, maxCents: hi as number });
}
