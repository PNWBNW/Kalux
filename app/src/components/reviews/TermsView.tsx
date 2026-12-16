// The terms of a received offer, drawn from the decoded bytes and nothing else in the message
// (docs/architecture/HANDOFF.md, part 5): every term, then the letter, with the line that the
// form's fields govern. Labels are the offer form's own, so both sides read one set of words.

import {
  TERMS_CLOSES,
  TERMS_EMPLOYMENT_TYPES,
  TERMS_PAY_FREQUENCIES,
  TERMS_PAY_TYPES,
  TERMS_PRICE_TYPES,
  TERMS_PROVIDERS,
  TERMS_RELATIONSHIPS,
  TERMS_WEEKDAYS,
  type Terms,
  type TermsDate,
} from "@kalux/core";
import { OFFERS } from "./copy";

const F = OFFERS.form;
const A = OFFERS.accept;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A calendar date as words, with no time zone: "March 1, 2027". */
export const dateWords = (d: TermsDate): string => `${MONTHS[d.month - 1] ?? String(d.month)} ${d.day}, ${d.year}`;

/** An amount in cents as US dollars: "$1,250.00". */
export const dollars = (cents: number): string => `$${Math.floor(cents / 100).toLocaleString("en-US")}.${String(cents % 100).padStart(2, "0")}`;

const labelOf = (list: { byCode: (c: unknown) => { label: string } | undefined }, code: number): string => list.byCode(code)?.label ?? String(code);

/** Hours and minutes a week, or "Not fixed". */
const hoursWords = (minutes: number): string => {
  if (minutes === 0) return A.notFixed;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} hours` : `${h} hours ${m} minutes`;
};

const daysWords = (bits: number): string => {
  if (bits === 0) return A.notFixed;
  return TERMS_WEEKDAYS.entries
    .filter((d) => (bits >> (d.code - 1)) & 1)
    .map((d) => d.label)
    .join(", ");
};

/** The rows of a terms value: label and words, in the order of the form. */
export function termsRows(t: Terms): [string, string][] {
  const rows: [string, string][] = [[F.title, t.title]];
  if (t.kind === 1) {
    rows.push(
      [F.employmentType, labelOf(TERMS_EMPLOYMENT_TYPES, t.employmentType)],
      [F.payType, labelOf(TERMS_PAY_TYPES, t.payType)],
      [F.rate, dollars(t.rate)],
      [F.payFrequency, labelOf(TERMS_PAY_FREQUENCIES, t.payFrequency)],
      [F.startDate, dateWords(t.startDate)],
      [F.hoursLegend, hoursWords(t.minutesAWeek)],
      [F.weekStart, labelOf(TERMS_WEEKDAYS, t.weekStart)],
      [F.workDaysLegend, daysWords(t.workDays)],
    );
    return rows;
  }
  if (t.kind === 3) rows.push([F.relationship, labelOf(TERMS_RELATIONSHIPS, t.relationship)], [F.provider, labelOf(TERMS_PROVIDERS, t.provider)]);
  rows.push([F.scope, t.scope], [F.priceType, labelOf(TERMS_PRICE_TYPES, t.priceType)], [F.amount, dollars(t.amount)]);
  rows.push([F.startDate, t.startDate ? dateWords(t.startDate) : A.notSet], [A.endDate, t.endDate ? dateWords(t.endDate) : A.notSet]);
  if (t.kind === 2) {
    rows.push([F.closes, labelOf(TERMS_CLOSES, t.closes)]);
    if (t.warrantyDays > 0) rows.push([F.warrantyDays, String(t.warrantyDays)]);
  } else {
    rows.push([F.netDays, t.netDays === 0 ? A.dueOnReceipt : String(t.netDays)]);
  }
  return rows;
}

export function TermsView({ terms }: { terms: Terms }) {
  return (
    <div className="mt-3">
      <h3 className="font-semibold">{A.termsTitle}</h3>
      <dl className="mt-2 grid gap-x-6 gap-y-2 text-step--1 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
        {termsRows(terms).map(([label, words]) => (
          <div key={label} className="contents">
            <dt className="font-semibold">{label}</dt>
            <dd dir="auto" className="whitespace-pre-line [overflow-wrap:anywhere]">
              {words}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 max-w-text text-step--1 font-medium">{A.governs}</p>
      <h3 className="mt-3 font-semibold">{A.letterTitle}</h3>
      <p dir="auto" className="mt-1 max-w-text whitespace-pre-line text-step--1 [overflow-wrap:anywhere]">
        {terms.letter === "" ? A.noLetter : terms.letter}
      </p>
    </div>
  );
}
