// ---------------------------------------------------------------------------
// The currency of an amount on chain: one code table for every program that
// shows money, fixed for good once the programs are deployed.
//
// kalux_jobs_v1 keeps a `currency: u8` beside a posting's pay (`Facts` and
// `Posting`), and kalux_opportunities_v1 beside an opportunity's value, both
// from this table. The codes are this app's own, not ISO 4217 numbers (ISO has
// no code for USDCx):
//
//   0  none: no amount is shown (required when pay_type is 0)
//   1  US dollars, in cents
//   2  USDCx, in its smallest unit (six decimals: 1 USDCx is 1,000,000)
//   3 to 255  held, never given to a currency without an entry here
//
// What the programs accept today is narrower than the table: code 0 with no
// amount, and code 1 with one. Code 2 is held until the app shows USDCx pay;
// an upgrade widens the program's check without changing any input. This app
// offers only US dollars in its forms (CURRENCIES_OFFERED).
//
// The code table never changes a code once given (closedList's rule), and a
// test compares it with the programs' source (packages/chain, contract.test.ts).
// ---------------------------------------------------------------------------

import { closedList } from "./codes";

/** Every currency code given. New currencies take new codes at the end; 3 to 255 are held. */
export const CURRENCIES = closedList([
  { key: "none", code: 0, label: "No amount shown" },
  { key: "usd", code: 1, label: "US dollars" },
  { key: "usdcx", code: 2, label: "USDCx" },
] as const);
export type Currency = (typeof CURRENCIES.keys)[number];

/** A currency an amount can be in: every entry but "none". */
export type AmountCurrency = Exclude<Currency, "none">;

/** How each currency's smallest unit relates to the whole: how many decimal places it has, and what it is called. */
export const CURRENCY_UNITS: Readonly<Record<AmountCurrency, { readonly decimals: number; readonly unit: string }>> = {
  usd: { decimals: 2, unit: "cents" },
  usdcx: { decimals: 6, unit: "millionths of a USDCx" },
};

/**
 * The currencies the programs accept with an amount today (kalux_jobs_v1's `facts_ok`). USDCx is
 * in the table and held: a posting in it is refused until an upgrade accepts code 2.
 */
export const CURRENCIES_ACCEPTED: readonly AmountCurrency[] = ["usd"];

/** The currencies this app's forms offer. Only US dollars today. */
export const CURRENCIES_OFFERED: readonly AmountCurrency[] = ["usd"];

/** Whether a currency is one the programs accept with an amount today. */
export const isAcceptedCurrency = (c: unknown): c is AmountCurrency => typeof c === "string" && (CURRENCIES_ACCEPTED as readonly string[]).includes(c);

/**
 * The programs' rule for a pay type code and a currency code, as kalux_jobs_v1's `facts_ok`
 * holds it: pay not shown (type 0) takes currency 0; pay shown takes an accepted currency.
 */
export function currencyFits(payTypeCode: number, currencyCode: number): boolean {
  if (payTypeCode === 0) return currencyCode === 0;
  const c = CURRENCIES.byCode(currencyCode)?.key;
  return isAcceptedCurrency(c);
}

/** The whole number of smallest units, with its decimals put in: "1250", "25.50", "0.05". Null for anything that is not a whole number of units. */
function decimalText(units: number, decimals: number, trim: boolean): string | null {
  if (!Number.isSafeInteger(units) || units < 0) return null;
  const scale = 10 ** decimals;
  const whole = Math.floor(units / scale);
  let rest = String(units % scale).padStart(decimals, "0");
  if (trim) rest = rest.replace(/0+$/, "");
  const wholeText = whole.toLocaleString("en-US");
  return /^0*$/.test(rest) ? wholeText : `${wholeText}.${rest}`;
}

/**
 * An amount in a currency's smallest unit, as a person reads it. US dollars: "$1,250" or "$25.50"
 * (cents only when there are some). USDCx: "12.5 USDCx" (as many decimals as it needs, up to six).
 * Throws on an amount that is not a whole, non-negative, safe number of units: the readers refuse
 * those before anything is shown.
 */
export function formatAmount(currency: AmountCurrency, units: number): string {
  const text = decimalText(units, CURRENCY_UNITS[currency].decimals, currency === "usdcx");
  if (text === null) throw new Error("Not an amount");
  return currency === "usd" ? `$${text}` : `${text} USDCx`;
}

/** The currency's name as a page shows it beside an amount: "US dollars", "USDCx". */
export const currencyName = (currency: AmountCurrency): string => CURRENCIES.byKey(currency)?.label ?? currency;
