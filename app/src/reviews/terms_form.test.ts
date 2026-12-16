// The offer form's terms (slice H7): every field of part 4's layout for each kind, checked by the
// limits the strict reader takes, then written with a salt drawn apart. Each input that must fail
// names the field it fails on, beside a twin that differs in that one input and passes.

import { describe, expect, it } from "vitest";
import { MAX_OFFER_DAYS, MIN_OFFER_DAYS, TERMS_MAX_NET_DAYS, TERMS_MAX_WARRANTY_DAYS, type TermsKind, decodeTerms } from "@kalux/core";
import { EMPTY_TERMS_FORM, type TermsField, type TermsForm, checkTermsForm, dateOf, kindsOfAccount, termsBytesOf } from "./terms_form";
import { termsFor } from "./test_support";

/** The forms that give the terms of test_support's `termsFor(kind)`, field for field. */
const FILLED: Readonly<Record<TermsKind, TermsForm>> = {
  1: { ...EMPTY_TERMS_FORM, title: "Finish carpenter", employmentType: "1", payType: "1", rate: "32.50", payFrequency: "2", startDate: "2027-01-04", hours: "40", minutes: "", weekStart: "1", workDays: [1, 2, 3, 4, 5], letter: "Welcome to the crew." },
  2: { ...EMPTY_TERMS_FORM, title: "Kitchen repaint", scope: "Walls and ceiling, two coats.", priceType: "1", amount: "1,850", startDate: "2027-02-01", endDate: "2027-02-05", closes: "2" },
  3: { ...EMPTY_TERMS_FORM, title: "Framing subcontract", relationship: "1", provider: "2", scope: "Frame two houses to the drawings.", priceType: "1", amount: "$42,000.00", startDate: "2027-03-15", endDate: "2027-05-28", netDays: "30" },
};

/** The salt termsFor(kind, 1) draws: so the bytes written here can be compared with it. */
const SEED_ONE = (n: number) => new Uint8Array(n).map((_, i) => (31 + i) & 0xff);

/** The one field a form fails on, or "ok". */
function verdict(kind: TermsKind, form: TermsForm): TermsField | "ok" | string {
  const r = checkTermsForm(kind, form);
  return r.ok ? "ok" : Object.keys(r.problems).join(",");
}

const ENGLAND = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}";

describe("the terms form", () => {
  it("gives, for each kind, the terms the reader reads back, with the salt drawn apart", () => {
    for (const kind of [1, 2, 3] as const) {
      const r = checkTermsForm(kind, FILLED[kind]);
      if (!r.ok) throw new Error(JSON.stringify(r.problems));
      expect(r.days).toBe(14);
      const bytes = termsBytesOf(r.draft, SEED_ONE);
      expect([kind, bytes]).toEqual([kind, termsFor(kind)]);
      expect(decodeTerms(bytes!).ok).toBe(true);
    }
  });

  it("draws a new salt for each offer, and gives nothing when the random source gives the wrong length", () => {
    const r = checkTermsForm(1, FILLED[1]);
    if (!r.ok) throw new Error();
    const a = termsBytesOf(r.draft, (n) => crypto.getRandomValues(new Uint8Array(n)));
    const b = termsBytesOf(r.draft, (n) => crypto.getRandomValues(new Uint8Array(n)));
    expect(a).not.toEqual(b);
    expect(termsBytesOf(r.draft, () => new Uint8Array(31))).toBeNull();
  });

  it("refuses each input the reader would not take, on its field, beside a twin that passes", () => {
    const cases: [string, TermsKind, Partial<TermsForm>, TermsField | "ok"][] = [
      ["no title", 1, { title: "  " }, "title"],
      ["a title", 1, { title: "Carpenter" }, "ok"],
      ["a title over 120 bytes", 1, { title: "é".repeat(61) }, "title"],
      ["a title of 120 bytes", 1, { title: "é".repeat(60) }, "ok"],
      ["a flag core's text rule lets through and the format refuses", 1, { title: `Crew ${ENGLAND}` }, "title"],
      ["the same title without it", 1, { title: "Crew" }, "ok"],
      ["the flag in the letter", 3, { letter: `Welcome ${ENGLAND}` }, "letter"],
      ["the letter without it", 3, { letter: "Welcome" }, "ok"],
      ["a control character in the letter", 2, { letter: "Thanks\u0007" }, "letter"],
      ["a letter of two lines", 2, { letter: "Thanks.\nSee you Monday." }, "ok"],
      ["0 days", 1, { days: "0" }, "days"],
      [`${MIN_OFFER_DAYS} day`, 1, { days: String(MIN_OFFER_DAYS) }, "ok"],
      [`${MAX_OFFER_DAYS + 1} days`, 1, { days: String(MAX_OFFER_DAYS + 1) }, "days"],
      [`${MAX_OFFER_DAYS} days`, 1, { days: String(MAX_OFFER_DAYS) }, "ok"],
      ["days with a fraction", 3, { days: "7.5" }, "days"],
      ["no days", 3, { days: "" }, "days"],
      ["a kind of job not on the list", 1, { employmentType: "99" }, "employmentType"],
      ["a rate of 0", 1, { rate: "0" }, "rate"],
      ["a rate that is not an amount", 1, { rate: "thirty" }, "rate"],
      ["a rate of one cent", 1, { rate: "0.01" }, "ok"],
      ["a job with no start date", 1, { startDate: "" }, "startDate"],
      ["a date that does not exist", 1, { startDate: "2027-02-30" }, "startDate"],
      ["a year before the format's first", 1, { startDate: "1999-12-31" }, "startDate"],
      ["the format's first day", 1, { startDate: "2000-01-01" }, "ok"],
      ["a week over 168 hours", 1, { hours: "168", minutes: "1" }, "hours"],
      ["a week of 168 hours", 1, { hours: "168", minutes: "0" }, "ok"],
      ["60 minutes", 1, { hours: "1", minutes: "60" }, "hours"],
      ["hours not fixed", 1, { hours: "", minutes: "" }, "ok"],
      ["a work day past Sunday", 1, { workDays: [8] }, "workDays"],
      ["no fixed work days", 1, { workDays: [] }, "ok"],
      ["customer work priced per unit", 2, { priceType: "4" }, "priceType"],
      ["business to business priced per unit", 3, { priceType: "4" }, "ok"],
      ["an end date before the start date", 2, { endDate: "2027-01-31" }, "endDate"],
      ["the same end date as the start", 2, { endDate: "2027-02-01" }, "ok"],
      ["closing on the end date with none", 2, { closes: "3", endDate: "" }, "endDate"],
      ["closing on the end date with one", 2, { closes: "3" }, "ok"],
      ["a warranty of 0 days", 2, { closes: "4", warrantyDays: "0" }, "warrantyDays"],
      [`a warranty over ${TERMS_MAX_WARRANTY_DAYS} days`, 2, { closes: "4", warrantyDays: String(TERMS_MAX_WARRANTY_DAYS + 1) }, "warrantyDays"],
      [`a warranty of ${TERMS_MAX_WARRANTY_DAYS} days`, 2, { closes: "4", warrantyDays: String(TERMS_MAX_WARRANTY_DAYS) }, "ok"],
      ["no relationship", 3, { relationship: "" }, "relationship"],
      [`${TERMS_MAX_NET_DAYS + 1} days to pay an invoice`, 3, { netDays: String(TERMS_MAX_NET_DAYS + 1) }, "netDays"],
      ["paid on receipt", 3, { netDays: "0" }, "ok"],
      ["an amount of 0", 3, { amount: "0.00" }, "amount"],
      ["no scope", 3, { scope: "" }, "scope"],
    ];
    for (const [why, kind, over, field] of cases) expect([why, verdict(kind, { ...FILLED[kind], ...over })]).toEqual([why, field]);
  });

  it("the format rule is checked on the field itself, not left to the writer's read-back", () => {
    // Core's text rule takes the flag; the format rule on top refuses it, in that field's own words.
    for (const [kind, field, over] of [[1, "title", { title: `Crew ${ENGLAND}` }], [2, "scope", { scope: `Walls ${ENGLAND}` }], [3, "letter", { letter: `Welcome ${ENGLAND}` }]] as const) {
      const r = checkTermsForm(kind, { ...FILLED[kind], ...over });
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect([field, Object.keys(r.problems)]).toEqual([field, [field]]);
      expect(r.problems[field]).toMatch(/holds a character an offer's terms cannot carry/);
    }
  });

  it("ignores the fields a kind does not have", () => {
    expect(verdict(2, { ...FILLED[2], employmentType: "99", hours: "999", netDays: "x" })).toBe("ok");
    expect(verdict(1, { ...FILLED[1], scope: "", priceType: "9", warrantyDays: "x" })).toBe("ok");
  });

  it("reads a date as the date field gives it", () => {
    expect(dateOf("")).toBeNull();
    expect(dateOf("2028-02-29")).toEqual({ year: 2028, month: 2, day: 29 });
    expect(dateOf("2027-02-29")).toBeUndefined();
    expect(dateOf("2200-01-01")).toBeUndefined();
    expect(dateOf("04/01/2027")).toBeUndefined();
  });

  it("offers the kinds the other side's account takes", () => {
    expect(kindsOfAccount("person")).toEqual([1, 2]);
    expect(kindsOfAccount("business")).toEqual([3]);
    expect(kindsOfAccount(null)).toEqual([1, 2, 3]);
  });
});
