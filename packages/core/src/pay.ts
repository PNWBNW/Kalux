// ---------------------------------------------------------------------------
// Pay on a posting: a type and a range in cents.
//
// The rule is kalux_jobs_v1's own (`facts_ok`), so a posting this app accepts
// is one the program accepts, and a posting the program stored reads back.
// With pay not shown both amounts are 0. Otherwise the highest is at least the
// lowest and at least one cent; the lowest may be 0. Amounts are whole cents
// and a u64 on chain. This app keeps them as JavaScript numbers, so it also
// refuses anything above MAX_PAY_CENTS (2^53 - 1 cents, about 90 trillion
// dollars): the one place it is narrower than the program.
// ---------------------------------------------------------------------------

import { type Problem, type Result, fail, ok } from "./result";
import { PAY_TYPES, type PayType } from "./vocabulary";

/** The largest amount this app reads or writes, in cents: the largest safe whole number in JavaScript. */
export const MAX_PAY_CENTS = Number.MAX_SAFE_INTEGER;

export type PayRange = { readonly type: PayType; readonly minCents: number; readonly maxCents: number };

export type PayField = "payType" | "payMin" | "payMax";

/** The problems with a pay range given as a type key and two amounts in cents. */
export function payProblems(type: unknown, min: unknown, max: unknown): Problem<PayField>[] {
  if (!PAY_TYPES.isKey(type)) return [{ field: "payType", code: "not_in_list", message: "Choose how pay is given." }];
  if (type === "not-shown") {
    const none = (v: unknown) => v === undefined || v === null || v === 0;
    return none(min) && none(max) ? [] : [{ field: "payMin", code: "pay_mismatch", message: "Pay is not shown, so leave the amounts empty." }];
  }
  const problems: Problem<PayField>[] = [];
  const amount = (field: "payMin" | "payMax", v: unknown, label: string, least: number) => {
    if (v === undefined || v === null) problems.push({ field, code: "required", message: `${label} is needed.` });
    else if (typeof v !== "number" || !Number.isSafeInteger(v) || v < least || v > MAX_PAY_CENTS)
      problems.push({ field, code: "out_of_range", limit: MAX_PAY_CENTS, message: `${label} must be a whole number of cents from ${least} to ${MAX_PAY_CENTS}.` });
  };
  amount("payMin", min, "The lowest pay", 0);
  amount("payMax", max, "The highest pay", 1);
  if (problems.length === 0 && (min as number) > (max as number))
    problems.push({ field: "payMax", code: "min_above_max", message: "The highest pay must be at least the lowest." });
  return problems;
}

/** A range read back from codes on chain. Never throws. */
export function payFromCodes(typeCode: unknown, min: unknown, max: unknown): Result<PayRange, "bad_pay"> {
  const type = PAY_TYPES.byCode(typeCode)?.key;
  if (!type) return fail("bad_pay");
  const lo = type === "not-shown" && (min === undefined || min === null) ? 0 : min;
  const hi = type === "not-shown" && (max === undefined || max === null) ? 0 : max;
  if (payProblems(type, lo, hi).length > 0) return fail("bad_pay");
  return ok({ type, minCents: lo as number, maxCents: hi as number });
}
