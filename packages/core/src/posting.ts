// ---------------------------------------------------------------------------
// A job posting: what a business publishes on the board.
//
// A posting has two parts on chain. Its facts (field of work, kind of job,
// place, pay and its currency) are small numbers a program can check and a reader can filter
// by. Its text (title, location, description) and the business's hiring key
// travel as the posting's body (posting_body.ts). Both parts are public.
// ---------------------------------------------------------------------------

import { CURRENCIES } from "./currency";
import { type PayField, type PayRange, payFromCodes, payProblems } from "./pay";
import { type Checked, type Problem, type Result, checked, fail, isRecord, ok } from "./result";
import { type TextRule, cleanBlock, cleanLine, textProblems } from "./text";
import { FIELDS_OF_WORK, type FieldOfWork, JOB_KINDS, type JobKind, PAY_TYPES, PLACE_TYPES, type PlaceType } from "./vocabulary";

/** The most bytes of UTF-8 in each text of a posting. The README says why each is what it is. */
export const POSTING_TEXT_LIMITS = { title: 120, location: 120, description: 2_000 } as const;

export const POSTING_TEXT_RULES: Readonly<Record<"title" | "location" | "description", TextRule>> = {
  title: { maxBytes: POSTING_TEXT_LIMITS.title, required: true, multiline: false },
  location: { maxBytes: POSTING_TEXT_LIMITS.location, required: false, multiline: false },
  description: { maxBytes: POSTING_TEXT_LIMITS.description, required: true, multiline: true },
};

export type PostingText = { readonly title: string; readonly location: string; readonly description: string };

export type PostingFacts = {
  readonly fieldOfWork: Exclude<FieldOfWork, "none">;
  readonly jobKind: JobKind;
  readonly placeType: PlaceType;
  readonly pay: PayRange;
};

export type JobPosting = PostingText & PostingFacts;

/** What a form hands in: text as typed, list values as keys, amounts in cents. */
export type JobPostingInput = {
  readonly title?: unknown;
  readonly location?: unknown;
  readonly description?: unknown;
  readonly fieldOfWork?: unknown;
  readonly jobKind?: unknown;
  readonly placeType?: unknown;
  readonly payType?: unknown;
  /** A currency key (currency.ts): "usd" when pay is shown, "none" or nothing when it is not. */
  readonly currency?: unknown;
  readonly payMin?: unknown;
  readonly payMax?: unknown;
};

export type PostingField = "title" | "location" | "description" | "fieldOfWork" | "jobKind" | "placeType" | PayField;

const clean = (v: unknown, block: boolean) => (typeof v === "string" ? (block ? cleanBlock(v) : cleanLine(v)) : v);

/** The one rule across a posting's fields: a location is needed unless the work is remote. */
export const locationFits = (placeType: PlaceType, location: string): boolean => placeType === "remote" || location !== "";

/**
 * Checks a posting as a form gives it, after cleaning its text. Returns the
 * posting in its kept form, or one problem per field that has one. A location
 * is needed unless the work is remote.
 */
export function validateJobPosting(raw: JobPostingInput): Checked<JobPosting, PostingField> {
  const input: JobPostingInput = isRecord(raw) ? raw : {};
  const title = clean(input.title, false);
  const location = clean(input.location ?? "", false);
  const description = clean(input.description, true);
  const problems: Problem<PostingField>[] = [
    ...textProblems("title", "The title", title, POSTING_TEXT_RULES.title),
    ...textProblems("location", "The location", location, POSTING_TEXT_RULES.location),
    ...textProblems("description", "The description", description, POSTING_TEXT_RULES.description),
  ];
  if (!FIELDS_OF_WORK.isKey(input.fieldOfWork) || input.fieldOfWork === "none")
    problems.push({ field: "fieldOfWork", code: "not_in_list", message: "Choose the field of work." });
  if (!JOB_KINDS.isKey(input.jobKind)) problems.push({ field: "jobKind", code: "not_in_list", message: "Choose the kind of job." });
  if (!PLACE_TYPES.isKey(input.placeType)) problems.push({ field: "placeType", code: "not_in_list", message: "Choose where the work is done." });
  else if (typeof location === "string" && !locationFits(input.placeType, location) && !problems.some((p) => p.field === "location"))
    problems.push({ field: "location", code: "required", message: "The location is needed for work on site or hybrid." });
  problems.push(...payProblems(input.payType, input.currency, input.payMin, input.payMax));
  return checked(problems, () => {
    const type = input.payType as PayRange["type"];
    const pay: PayRange =
      type === "not-shown"
        ? { type, currency: "none", minCents: 0, maxCents: 0 }
        : { type, currency: input.currency as PayRange["currency"], minCents: input.payMin as number, maxCents: input.payMax as number };
    return {
      title: title as string,
      location: location as string,
      description: description as string,
      fieldOfWork: input.fieldOfWork as PostingFacts["fieldOfWork"],
      jobKind: input.jobKind as JobKind,
      placeType: input.placeType as PlaceType,
      pay,
    };
  });
}

/** A posting's facts as the codes a program stores. */
export type PostingFactCodes = {
  readonly fieldOfWork: number;
  readonly jobKind: number;
  readonly placeType: number;
  readonly payType: number;
  /** The currency's code (currency.ts): 0 when pay is not shown, 1 for US dollars. */
  readonly currency: number;
  readonly payMinCents: number;
  readonly payMaxCents: number;
};

export function postingFactCodes(facts: PostingFacts): PostingFactCodes {
  return {
    fieldOfWork: FIELDS_OF_WORK.codeOf(facts.fieldOfWork),
    jobKind: JOB_KINDS.codeOf(facts.jobKind),
    placeType: PLACE_TYPES.codeOf(facts.placeType),
    payType: PAY_TYPES.codeOf(facts.pay.type),
    currency: CURRENCIES.codeOf(facts.pay.currency),
    payMinCents: facts.pay.minCents,
    payMaxCents: facts.pay.maxCents,
  };
}

export type FactsFailure = "bad_field_of_work" | "bad_job_kind" | "bad_place_type" | "bad_pay" | "malformed";

/**
 * Facts read back from chain. Never throws: one posting that is wrong (sent
 * to the program by something other than this app) is refused on its own and
 * cannot stop the rest of a board from being read.
 */
export function parsePostingFacts(raw: unknown): Result<PostingFacts, FactsFailure> {
  if (!isRecord(raw)) return fail("malformed");
  const field = FIELDS_OF_WORK.byCode(raw.fieldOfWork)?.key;
  if (!field || field === "none") return fail("bad_field_of_work");
  const jobKind = JOB_KINDS.byCode(raw.jobKind)?.key;
  if (!jobKind) return fail("bad_job_kind");
  const placeType = PLACE_TYPES.byCode(raw.placeType)?.key;
  if (!placeType) return fail("bad_place_type");
  const pay = payFromCodes(raw.payType, raw.currency, raw.payMinCents, raw.payMaxCents);
  if (!pay.ok) return fail("bad_pay");
  return ok({ fieldOfWork: field, jobKind, placeType, pay: pay.value });
}
