// The offer form's fields as typed, turned into the terms of docs/architecture/HANDOFF.md, part 4,
// for each of the three kinds: text as typed, list values as codes, amounts in dollars and cents
// turned into whole cents, dates as the date field gives them ("2027-01-04"), and the deadline as a
// whole number of days, 1 to 365.
//
// Text follows the writing rule of part 4: core's text rule (`cleanLine`, `cleanBlock`,
// `textProblems`: form C, and no control, direction or invisible character where it changes
// nothing a person can see), then the format rule every reader applies (`isTermsText`), which also
// refuses the three flags core's rule lets through. Numbers and codes take the ranges the strict
// reader (core's `decodeTerms`) takes, so what passes here is what a reader reads. The salt is drawn
// apart (`termsBytesOf`): this file never draws anything when it checks.

import {
  type AccountKind,
  DEFAULT_OFFER_DAYS,
  MAX_OFFER_DAYS,
  MIN_OFFER_DAYS,
  TERMS_CLOSES,
  TERMS_CURRENCIES,
  TERMS_CUSTOMER_PRICE_TYPES_UP_TO,
  TERMS_EMPLOYMENT_TYPES,
  TERMS_LETTER,
  TERMS_LETTER_MAX_BYTES,
  TERMS_MAX_AMOUNT,
  TERMS_MAX_MINUTES_A_WEEK,
  TERMS_MAX_NET_DAYS,
  TERMS_MAX_WARRANTY_DAYS,
  TERMS_PAY_FREQUENCIES,
  TERMS_PAY_TYPES,
  TERMS_PRICE_TYPES,
  TERMS_RELATIONSHIPS,
  TERMS_PROVIDERS,
  TERMS_SALT_BYTES,
  TERMS_SCOPE,
  TERMS_SCOPE_MAX_BYTES,
  TERMS_TITLE,
  TERMS_TITLE_MAX_BYTES,
  TERMS_WEEKDAYS,
  type BusinessTerms,
  type CustomerTerms,
  type JobTerms,
  type Terms,
  type TermsDate,
  type TermsKind,
  cleanBlock,
  cleanLine,
  encodeTerms,
  isTermsDate,
  isTermsText,
  termsHash,
  textProblems,
} from "@kalux/core";
import { centsOf } from "../post/form";

/** Terms without their salt: what the form makes. The salt is drawn when the offer is sent. */
export type TermsDraft = Omit<JobTerms, "salt"> | Omit<CustomerTerms, "salt"> | Omit<BusinessTerms, "salt">;

/** Every field of the three forms, as typed. A field a kind does not have is ignored for it. */
export type TermsForm = {
  readonly title: string;
  /** Kind 1: a code of TERMS_EMPLOYMENT_TYPES, as text. */
  readonly employmentType: string;
  /** Kind 1: a code of TERMS_PAY_TYPES. */
  readonly payType: string;
  /** Kind 1: dollars as typed, the pay for one unit of payType. */
  readonly rate: string;
  readonly payFrequency: string;
  /** "YYYY-MM-DD" as the date field gives it, or empty. */
  readonly startDate: string;
  /** Kind 1: whole hours and minutes a week, both empty when the hours are not fixed. */
  readonly hours: string;
  readonly minutes: string;
  readonly weekStart: string;
  /** Kind 1: the day codes (1 Monday to 7 Sunday) of the work days; none when they are not fixed. */
  readonly workDays: readonly number[];
  /** Kinds 2 and 3. */
  readonly scope: string;
  readonly priceType: string;
  /** Kinds 2 and 3: dollars as typed. */
  readonly amount: string;
  readonly endDate: string;
  /** Kind 2. */
  readonly closes: string;
  readonly warrantyDays: string;
  /** Kind 3. */
  readonly relationship: string;
  readonly provider: string;
  readonly netDays: string;
  /** Every kind, last: may be empty. */
  readonly letter: string;
  /** The deadline: a whole number of days, 1 to 365. */
  readonly days: string;
};

export type TermsField = keyof TermsForm;

export const EMPTY_TERMS_FORM: TermsForm = {
  title: "",
  employmentType: "",
  payType: "",
  rate: "",
  payFrequency: "",
  startDate: "",
  hours: "",
  minutes: "",
  weekStart: "1",
  workDays: [],
  scope: "",
  priceType: "",
  amount: "",
  endDate: "",
  closes: "",
  warrantyDays: "",
  relationship: "",
  provider: "",
  netDays: "30",
  letter: "",
  days: String(DEFAULT_OFFER_DAYS),
};

/** The fields each kind's form shows, in its order, with the letter and the deadline last. */
export const FIELDS_OF: Readonly<Record<TermsKind, readonly TermsField[]>> = {
  1: ["title", "employmentType", "payType", "rate", "payFrequency", "startDate", "hours", "minutes", "weekStart", "workDays", "letter", "days"],
  2: ["title", "scope", "priceType", "amount", "startDate", "endDate", "closes", "warrantyDays", "letter", "days"],
  3: ["title", "relationship", "provider", "scope", "priceType", "amount", "startDate", "endDate", "netDays", "letter", "days"],
};

export type TermsCheck =
  | { readonly ok: true; readonly draft: TermsDraft; readonly days: number }
  | { readonly ok: false; readonly problems: Partial<Record<TermsField, string>> };

/** The one currency format 01 carries: US dollars, in cents. The form shows it and offers no other. */
export const TERMS_CURRENCY = TERMS_CURRENCIES.entries[0]!;

const WHOLE = /^\d{1,6}$/;
const wholeOf = (typed: string): number | null => {
  const t = typed.trim();
  return WHOLE.test(t) ? Number(t) : null;
};
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A date as the date field gives it: null when empty, undefined when it is not a real date the format takes. */
export function dateOf(typed: string): TermsDate | null | undefined {
  const t = typed.trim();
  if (t === "") return null;
  const m = DATE.exec(t);
  if (!m) return undefined;
  const d = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  return isTermsDate(d) ? d : undefined;
}

const dateKey = (d: TermsDate): number => d.year * 10_000 + d.month * 100 + d.day;

/** A code from a closed list as typed, or null when it is not one of `codes`. */
const codeOf = (typed: string, codes: readonly number[]): number | null => {
  const n = wholeOf(typed);
  return n !== null && codes.includes(n) ? n : null;
};

/** The writing rule over one text field: its kept form, or why not. */
function textOf(typed: string, label: string, shape: typeof TERMS_TITLE, maxBytes: number): { value: string } | { problem: string } {
  const value = shape.block ? cleanBlock(typed) : cleanLine(typed);
  const problems = textProblems("text", label, value, { maxBytes, required: shape.minBytes > 0, multiline: shape.block });
  if (problems.length > 0) return { problem: (problems[0] as { message: string }).message };
  // The format rule on top: what every reader of the terms takes (the three flags core lets through are not).
  if (!isTermsText(value, shape)) return { problem: `${label} holds a character an offer's terms cannot carry. Remove it and try again.` };
  return { value };
}

const AMOUNT_PROBLEM = "Write an amount in dollars, such as 32.50 or 1,850.";

/** Dollars as typed, as cents from 1 to the format's most, or why not. */
function amountOf(typed: string): { value: number } | { problem: string } {
  const cents = centsOf(typed);
  if (cents === undefined) return { problem: "An amount is needed." };
  if (cents === null) return { problem: AMOUNT_PROBLEM };
  if (cents < 1 || cents > TERMS_MAX_AMOUNT) return { problem: "The amount must be more than 0." };
  return { value: cents };
}

/** The account kinds' offers: a person's account takes a job or customer work, a business's account business to business (HANDOFF.md, part 5, check 4). Unknown: every kind, and the send checks it on chain. */
export const kindsOfAccount = (account: AccountKind | null): readonly TermsKind[] => (account === "business" ? [3] : account === "person" ? [1, 2] : [1, 2, 3]);

/** The form checked for `kind`: the terms without their salt and the days, or each field's first problem in words. */
export function checkTermsForm(kind: TermsKind, form: TermsForm): TermsCheck {
  const problems: Partial<Record<TermsField, string>> = {};
  const fail = (field: TermsField, message: string) => {
    if (!(field in problems)) problems[field] = message;
  };
  const take = <T>(field: TermsField, r: { value: T } | { problem: string }): T | null => {
    if ("problem" in r) {
      fail(field, r.problem);
      return null;
    }
    return r.value;
  };
  const code = (field: TermsField, typed: string, codes: readonly number[], message: string): number | null => {
    const c = codeOf(typed, codes);
    if (c === null) fail(field, message);
    return c;
  };

  const title = take("title", textOf(form.title, "The title", TERMS_TITLE, TERMS_TITLE_MAX_BYTES));
  const letter = take("letter", textOf(form.letter, "The letter", TERMS_LETTER, TERMS_LETTER_MAX_BYTES));
  const daysTyped = wholeOf(form.days);
  const days = daysTyped !== null && daysTyped >= MIN_OFFER_DAYS && daysTyped <= MAX_OFFER_DAYS ? daysTyped : null;
  if (days === null) fail("days", `Write a whole number of days from ${MIN_OFFER_DAYS} to ${MAX_OFFER_DAYS}.`);
  const currency = TERMS_CURRENCY.code;

  let draft: TermsDraft | null = null;
  if (kind === 1) {
    const employmentType = code("employmentType", form.employmentType, TERMS_EMPLOYMENT_TYPES.entries.map((e) => e.code), "Choose the kind of job.");
    const payType = code("payType", form.payType, TERMS_PAY_TYPES.entries.map((e) => e.code), "Choose how the pay is counted.");
    const rate = take("rate", amountOf(form.rate));
    const payFrequency = code("payFrequency", form.payFrequency, TERMS_PAY_FREQUENCIES.entries.map((e) => e.code), "Choose how often they are paid.");
    const start = dateOf(form.startDate);
    if (start === null) fail("startDate", "A start date is needed.");
    if (start === undefined) fail("startDate", "Choose a real date between 2000 and 2199.");
    const h = form.hours.trim() === "" ? 0 : wholeOf(form.hours);
    const m = form.minutes.trim() === "" ? 0 : wholeOf(form.minutes);
    let minutesAWeek: number | null = null;
    if (h === null || m === null || m > 59) fail("hours", "Write whole hours, and minutes from 0 to 59, or leave both empty.");
    else if (h * 60 + m > TERMS_MAX_MINUTES_A_WEEK) fail("hours", "A week has 168 hours at most.");
    else minutesAWeek = h * 60 + m;
    const weekStart = code("weekStart", form.weekStart, TERMS_WEEKDAYS.entries.map((e) => e.code), "Choose the day the pay week starts.");
    const days7 = TERMS_WEEKDAYS.entries.map((e) => e.code);
    let workDays: number | null = 0;
    for (const d of form.workDays) {
      if (!days7.includes(d)) workDays = null;
      else if (workDays !== null) workDays |= 1 << (d - 1);
    }
    if (workDays === null) fail("workDays", "Choose work days from Monday to Sunday.");
    if (title !== null && letter !== null && employmentType !== null && payType !== null && rate !== null && payFrequency !== null && start && minutesAWeek !== null && weekStart !== null && workDays !== null)
      draft = { kind: 1, title, employmentType, payType, currency, rate, payFrequency, startDate: start, minutesAWeek, weekStart, workDays, letter };
  } else {
    const scope = take("scope", textOf(form.scope, "What will be done", TERMS_SCOPE, TERMS_SCOPE_MAX_BYTES));
    const prices = TERMS_PRICE_TYPES.entries.map((e) => e.code).filter((c) => kind === 3 || c <= TERMS_CUSTOMER_PRICE_TYPES_UP_TO);
    const priceType = code("priceType", form.priceType, prices, "Choose how the price is set.");
    const amount = take("amount", amountOf(form.amount));
    const start = dateOf(form.startDate);
    const end = dateOf(form.endDate);
    if (start === undefined) fail("startDate", "Choose a real date between 2000 and 2199, or leave it empty.");
    if (end === undefined) fail("endDate", "Choose a real date between 2000 and 2199, or leave it empty.");
    if (start && end && dateKey(end) < dateKey(start)) fail("endDate", "The end date cannot be before the start date.");
    if (kind === 2) {
      const closes = code("closes", form.closes, TERMS_CLOSES.entries.map((e) => e.code), "Choose when the work is done with.");
      if (closes === 3 && end === null) fail("endDate", "Work that closes on the end date needs an end date.");
      let warrantyDays: number | null = 0;
      if (closes === 4) {
        const w = wholeOf(form.warrantyDays);
        warrantyDays = w !== null && w >= 1 && w <= TERMS_MAX_WARRANTY_DAYS ? w : null;
        if (warrantyDays === null) fail("warrantyDays", `Write the warranty in whole days, from 1 to ${TERMS_MAX_WARRANTY_DAYS.toLocaleString("en-US")}.`);
      }
      if (title !== null && letter !== null && scope !== null && priceType !== null && amount !== null && start !== undefined && end !== undefined && closes !== null && warrantyDays !== null && Object.keys(problems).length === 0)
        draft = { kind: 2, title, scope, priceType, currency, amount, startDate: start, endDate: end, closes, warrantyDays, letter };
    } else {
      const relationship = code("relationship", form.relationship, TERMS_RELATIONSHIPS.entries.map((e) => e.code), "Choose what the relationship is.");
      const provider = code("provider", form.provider, TERMS_PROVIDERS.entries.map((e) => e.code), "Choose which business provides and which pays.");
      const n = wholeOf(form.netDays);
      const netDays = n !== null && n <= TERMS_MAX_NET_DAYS ? n : null;
      if (netDays === null) fail("netDays", `Write the days to pay an invoice, from 0 to ${TERMS_MAX_NET_DAYS}.`);
      if (title !== null && letter !== null && relationship !== null && provider !== null && scope !== null && priceType !== null && amount !== null && start !== undefined && end !== undefined && netDays !== null && Object.keys(problems).length === 0)
        draft = { kind: 3, title, relationship, provider, scope, priceType, currency, amount, startDate: start, endDate: end, netDays, letter };
    }
  }
  if (Object.keys(problems).length > 0 || draft === null || days === null) return { ok: false, problems };
  // Core's writer reads what it wrote back: a draft it refuses is a field this form let through, named here by its kind.
  const trial = encodeTerms({ ...draft, salt: new Uint8Array(TERMS_SALT_BYTES) } as Terms);
  if (!trial.ok) return { ok: false, problems: { title: "These terms could not be written. Check each field and try again." } };
  return { ok: true, draft, days };
}

/**
 * The terms bytes of a draft with a salt of 32 random bytes, drawn here: a new salt for each offer.
 * A salt whose terms hash to 0 (the program refuses it) is drawn again. Null when no salt gave
 * bytes, which only a broken random source does.
 */
export function termsBytesOf(draft: TermsDraft, random: (length: number) => Uint8Array): Uint8Array | null {
  for (let i = 0; i < 4; i++) {
    const salt = random(TERMS_SALT_BYTES);
    if (salt.length !== TERMS_SALT_BYTES) return null;
    const bytes = encodeTerms({ ...draft, salt } as Terms);
    if (bytes.ok && termsHash(bytes.value) !== 0n) return bytes.value;
  }
  return null;
}
