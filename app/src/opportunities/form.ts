// The opportunity form's fields as typed, turned into what core checks: text as typed, list values
// as keys, amounts in dollars and cents turned into whole cents. Core's check decides
// (`validateOpportunity`); this file only reads the amounts and says, in plain words, when one is
// not an amount at all. The field of work is "none" for an opportunity open to any field (code 0).

import { type Opportunity, type OpportunityFormField, validateOpportunity } from "@kalux/core";
import { centsOf, dollarsOf } from "../post/form";

export { centsOf, dollarsOf };

export type OpportunityForm = {
  readonly title: string;
  readonly area: string;
  readonly description: string;
  /** A field of work's key, "none" for any field, or "" when not chosen. */
  readonly fieldOfWork: string;
  readonly kind: string;
  readonly direction: string;
  readonly place: string;
  readonly valueType: string;
  /** A currency key (core's currency.ts). Only "usd" is offered; it is sent only with a shown value. */
  readonly currency: string;
  /** In dollars, as typed: "500", "28.50", "$1,200". Empty when not given. */
  readonly valueMin: string;
  readonly valueMax: string;
  /** How many days it stays open, 1 to 30, as typed. */
  readonly days: string;
};

export const EMPTY_FORM: OpportunityForm = {
  title: "",
  area: "",
  description: "",
  fieldOfWork: "",
  kind: "",
  direction: "",
  place: "",
  valueType: "not-shown",
  currency: "usd",
  valueMin: "",
  valueMax: "",
  days: "30",
};

export type FormField = OpportunityFormField | "days";

export type FormCheck =
  | { readonly ok: true; readonly opportunity: Opportunity; readonly days: number }
  | { readonly ok: false; readonly problems: Partial<Record<FormField, string>> };

const AMOUNT_WORDS = "Write an amount in dollars, such as 500 or 28.50.";

/** The form checked: the opportunity core takes and the days, or each field's first problem in words. */
export function checkForm(form: OpportunityForm): FormCheck {
  const problems: Partial<Record<FormField, string>> = {};
  const min = centsOf(form.valueMin);
  const max = centsOf(form.valueMax);
  if (min === null) problems.valueMin = AMOUNT_WORDS;
  if (max === null) problems.valueMax = AMOUNT_WORDS;
  const notShown = form.valueType === "not-shown";
  const checked = validateOpportunity({
    title: form.title,
    area: form.area,
    description: form.description,
    fieldOfWork: form.fieldOfWork,
    kind: form.kind,
    direction: form.direction,
    place: form.place,
    valueType: form.valueType,
    currency: notShown ? undefined : form.currency,
    // With no value shown, empty amounts are no amounts; otherwise a missing lowest is 0 ("up to").
    valueMin: notShown ? (min === undefined ? undefined : min === null ? 0 : min) : min === null ? 0 : (min ?? 0),
    valueMax: notShown ? (max === undefined ? undefined : max === null ? 1 : max) : max === null ? 1 : max,
  });
  if (!checked.ok) for (const p of checked.problems) if (!(p.field in problems)) problems[p.field] = p.message;
  const days = /^\d{1,2}$/.test(form.days.trim()) ? Number(form.days.trim()) : Number.NaN;
  if (!(days >= 1 && days <= 30)) problems.days = "Choose from 1 to 30 days.";
  if (Object.keys(problems).length > 0 || !checked.ok) return { ok: false, problems };
  return { ok: true, opportunity: checked.value, days };
}

/** An opportunity back in the form's fields, to edit it. */
export function formOf(o: Opportunity, days: number): OpportunityForm {
  const shown = o.value.type !== "not-shown";
  return {
    title: o.title,
    area: o.area,
    description: o.description,
    fieldOfWork: o.fieldOfWork,
    kind: o.kind,
    direction: o.direction,
    place: o.place,
    valueType: o.value.type,
    currency: o.value.currency === "none" ? "usd" : o.value.currency,
    valueMin: shown && o.value.min > 0 ? dollarsOf(o.value.min) : "",
    valueMax: shown ? dollarsOf(o.value.max) : "",
    days: String(days),
  };
}
