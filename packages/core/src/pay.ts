// ---------------------------------------------------------------------------
// Pay on a posting: a type, a currency and a range in the currency's smallest
// unit (cents, for US dollars, the only currency accepted today).
//
// The rule is kalux_jobs_v1's own (`facts_ok`), so a posting this app accepts
// is one the program accepts, and a posting the program stored reads back.
// With pay not shown the currency is "none" and both amounts are 0. Otherwise
// the currency is one the program accepts (currency.ts: US dollars), the
// highest is at least the lowest and at least one cent, and the lowest may be
// 0. Amounts are whole cents and a u64 on chain. This app keeps them as JavaScript numbers, so it also
// refuses anything above MAX_PAY_CENTS (2^53 - 1 cents, about 90 trillion
// dollars): the one place it is narrower than the program.
// ---------------------------------------------------------------------------

import { CURRENCIES, type Currency, currencyFits, isAcceptedCurrency } from "./currency";
import { type Problem, type Result, fail, ok } from "./result";
import { PAY_TYPES, type PayType } from "./vocabulary";

/** The largest amount this app reads or writes, in cents: the largest safe whole number in JavaScript. */
export const MAX_PAY_CENTS = Number.MAX_SAFE_INTEGER;

/** Pay as a posting holds it. `currency` is "none" exactly when the type is "not-shown"; the amounts are in its smallest unit. */
export type PayRange = { readonly type: PayType; readonly currency: Currency; readonly minCents: number; readonly maxCents: number };

export type PayField = "payType" | "currency" | "payMin" | "payMax";

/** The problems with a pay range given as a type key, a currency key and two amounts in cents. */
export function payProblems(type: unknown, currency: unknown, min: unknown, max: unknown): Problem<PayField>[] {
  if (!PAY_TYPES.isKey(type)) return [{ field: "payType", code: "not_in_list", message: "Choose how pay is given." }];
  if (type === "not-shown") {
    const none = (v: unknown) => v === undefined || v === null || v === 0;
    const problems: Problem<PayField>[] = [];
    if (!(currency === undefined || currency === null || currency === "none"))
      problems.push({ field: "currency", code: "pay_mismatch", message: "Pay is not shown, so it has no currency." });
    if (!(none(min) && none(max))) problems.push({ field: "payMin", code: "pay_mismatch", message: "Pay is not shown, so leave the amounts empty." });
    return problems;
  }
  const problems: Problem<PayField>[] = [];
  if (currency === undefined || currency === null || currency === "none") problems.push({ field: "currency", code: "required", message: "Choose the currency of the pay." });
  else if (!isAcceptedCurrency(currency)) problems.push({ field: "currency", code: "not_in_list", message: "Pay can be shown in US dollars only, for now." });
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

/**
 * A range read back from codes on chain: the pay type's code, the currency's code (currency.ts),
 * and the two amounts. A currency the program would refuse today (USDCx, a held code) is refused
 * here too, so the board never shows an amount in a currency it cannot name. Never throws.
 */
export function payFromCodes(typeCode: unknown, currencyCode: unknown, min: unknown, max: unknown): Result<PayRange, "bad_pay"> {
  const type = PAY_TYPES.byCode(typeCode)?.key;
  const currency = CURRENCIES.byCode(currencyCode)?.key;
  if (!type || !currency || !currencyFits(PAY_TYPES.codeOf(type), CURRENCIES.codeOf(currency))) return fail("bad_pay");
  const lo = type === "not-shown" && (min === undefined || min === null) ? 0 : min;
  const hi = type === "not-shown" && (max === undefined || max === null) ? 0 : max;
  if (payProblems(type, currency, lo, hi).length > 0) return fail("bad_pay");
  return ok({ type, currency, minCents: lo as number, maxCents: hi as number });
}
