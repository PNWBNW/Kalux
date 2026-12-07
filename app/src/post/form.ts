// The posting form's fields as typed, turned into what core checks: text as typed, list values as
// keys, amounts in dollars and cents turned into whole cents. Core's check decides; this file only
// reads the amounts and says, in plain words, when one is not an amount at all.

import { type JobPosting, type PostingField, validateJobPosting } from "@kalux/core";

export type PostingForm = {
  readonly title: string;
  readonly location: string;
  readonly description: string;
  readonly fieldOfWork: string;
  readonly jobKind: string;
  readonly placeType: string;
  readonly payType: string;
  /** A currency key (core's currency.ts). Only "usd" is offered; it is sent only when pay is shown. */
  readonly currency: string;
  /** In dollars, as typed: "28", "28.50", "$1,200". Empty when not given. */
  readonly payMin: string;
  readonly payMax: string;
  /** How many days it stays open, 1 to 30, as typed. */
  readonly days: string;
};

export const EMPTY_FORM: PostingForm = { title: "", location: "", description: "", fieldOfWork: "", jobKind: "", placeType: "", payType: "not-shown", currency: "usd", payMin: "", payMax: "", days: "30" };

export type FormField = PostingField | "days";

export type FormCheck =
  | { readonly ok: true; readonly posting: JobPosting; readonly days: number }
  | { readonly ok: false; readonly problems: Partial<Record<FormField, string>> };

const AMOUNT = /^\d{1,13}(\.\d{1,2})?$/;

/** Dollars and cents as typed, in whole cents. Undefined when empty, null when it is not an amount. */
export function centsOf(typed: string): number | undefined | null {
  const t = typed.trim().replace(/^\$/, "").replace(/,/g, "").trim();
  if (t === "") return undefined;
  if (!AMOUNT.test(t)) return null;
  const [whole, part = ""] = t.split(".");
  const cents = Number(whole) * 100 + Number(part.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** Whole cents as dollars to type: "28" or "28.50". */
export function dollarsOf(cents: number): string {
  const whole = Math.floor(cents / 100);
  const part = cents % 100;
  return part === 0 ? String(whole) : `${whole}.${String(part).padStart(2, "0")}`;
}

/** The form checked: the posting core takes and the days, or each field's first problem in words. */
export function checkForm(form: PostingForm): FormCheck {
  const problems: Partial<Record<FormField, string>> = {};
  const min = centsOf(form.payMin);
  const max = centsOf(form.payMax);
  if (min === null) problems.payMin = "Write an amount in dollars, such as 28 or 28.50.";
  if (max === null) problems.payMax = "Write an amount in dollars, such as 28 or 28.50.";
  const notShown = form.payType === "not-shown";
  const checked = validateJobPosting({
    title: form.title,
    location: form.location,
    description: form.description,
    fieldOfWork: form.fieldOfWork,
    jobKind: form.jobKind,
    placeType: form.placeType,
    payType: form.payType,
    currency: notShown ? undefined : form.currency,
    // With pay not shown, empty amounts are no amounts; otherwise a missing lowest pay is 0 ("up to").
    payMin: min === null ? 0 : (min ?? (notShown ? undefined : 0)),
    payMax: max === null ? 1 : max,
  });
  if (!checked.ok) for (const p of checked.problems) if (!(p.field in problems)) problems[p.field] = p.message;
  const days = /^\d{1,2}$/.test(form.days.trim()) ? Number(form.days.trim()) : Number.NaN;
  if (!(days >= 1 && days <= 30)) problems.days = "Choose from 1 to 30 days.";
  if (Object.keys(problems).length > 0 || !checked.ok) return { ok: false, problems };
  return { ok: true, posting: checked.value, days };
}

/** A posting back in the form's fields, to edit it. */
export function formOf(posting: JobPosting, days: number): PostingForm {
  const shown = posting.pay.type !== "not-shown";
  return {
    title: posting.title,
    location: posting.location,
    description: posting.description,
    fieldOfWork: posting.fieldOfWork,
    jobKind: posting.jobKind,
    placeType: posting.placeType,
    payType: posting.pay.type,
    currency: posting.pay.currency === "none" ? "usd" : posting.pay.currency,
    payMin: shown && posting.pay.minCents > 0 ? dollarsOf(posting.pay.minCents) : "",
    payMax: shown ? dollarsOf(posting.pay.maxCents) : "",
    days: String(days),
  };
}
