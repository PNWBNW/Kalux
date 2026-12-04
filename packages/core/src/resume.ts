// ---------------------------------------------------------------------------
// A resume as a list of facts, for selective disclosure.
//
// Each fact is one small record (`FactRecord` in @kalux/crypto) of one kind:
// a job held, a course, a licence, a skill. Every value is text, and every
// fact of a kind has the same fields (an optional field is the empty string),
// so a fact has one encoding. `commitFacts` from @kalux/crypto commits to the
// whole list under one root; `discloseFacts` shows the facts a person picks.
//
// Facts sit in groups, and a person chooses by group what to show: their
// work history and skills to one business, say, and their contact details
// only once they are talking.
// ---------------------------------------------------------------------------

import type { FactRecord } from "@kalux/crypto";
import { type Problem, type Result, fail, isRecord, ok } from "./result";
import { byteLength, cleanBlock, cleanLine, isClean, textProblems } from "./text";
import { JOB_KINDS } from "./vocabulary";

export const RESUME_GROUPS = ["summary", "work", "education", "credentials", "skills", "availability", "contact"] as const;
export type ResumeGroup = (typeof RESUME_GROUPS)[number];

export const RESUME_GROUP_LABELS: Readonly<Record<ResumeGroup, string>> = {
  summary: "Summary",
  work: "Work history",
  education: "Education",
  credentials: "Licences and certificates",
  skills: "Skills and languages",
  availability: "Availability",
  contact: "Contact details",
};

/** How one field's value is checked. */
type FieldSpec =
  | { readonly type: "line"; readonly maxBytes: number; readonly required: boolean }
  | { readonly type: "block"; readonly maxBytes: number; readonly required: boolean }
  | { readonly type: "month"; readonly required: boolean }
  | { readonly type: "year"; readonly required: boolean }
  | { readonly type: "choice"; readonly choices: readonly string[]; readonly required: boolean };

const line = (maxBytes: number, required = true): FieldSpec => ({ type: "line", maxBytes, required });

/** Every kind of fact, its group and its fields. Field names follow FactRecord's rule (a lower-case letter, then a-z, 0-9, _). */
export const RESUME_FACT_KINDS = {
  headline: { group: "summary", fields: { text: { type: "block", maxBytes: 600, required: true } } },
  experience: {
    group: "work",
    fields: {
      role: line(120),
      employer: line(120),
      place: line(120, false),
      from: { type: "month", required: true },
      to: { type: "month", required: false },
      summary: { type: "block", maxBytes: 1_000, required: false },
    },
  },
  education: { group: "education", fields: { course: line(120), school: line(120), year: { type: "year", required: false } } },
  licence: {
    group: "credentials",
    fields: { name: line(120), issuer: line(120, false), expires: { type: "month", required: false } },
  },
  skill: { group: "skills", fields: { name: line(80) } },
  language: {
    group: "skills",
    fields: { name: line(80), level: { type: "choice", choices: ["basic", "conversational", "fluent", "native"], required: true } },
  },
  availability: {
    group: "availability",
    fields: { job_kind: { type: "choice", choices: JOB_KINDS.keys, required: true }, from: { type: "month", required: false } },
  },
  contact: {
    group: "contact",
    fields: { method: { type: "choice", choices: ["email", "phone", "other"], required: true }, value: line(120) },
  },
} as const satisfies Record<string, { group: ResumeGroup; fields: Record<string, FieldSpec> }>;

export type ResumeFactKind = keyof typeof RESUME_FACT_KINDS;
export const RESUME_FACT_KIND_NAMES = Object.keys(RESUME_FACT_KINDS) as ResumeFactKind[];

/** One fact: its kind and every field of that kind, as text. */
export type ResumeFact = { readonly kind: ResumeFactKind; readonly fields: Readonly<Record<string, string>> };
export type Resume = { readonly facts: readonly ResumeFact[] };

export const MAX_RESUME_FACTS = 60;
/** The most bytes of text in all of a resume's facts together. */
export const MAX_RESUME_TEXT_BYTES = 12_000;

/** The years a resume's dates may fall in. */
export const RESUME_FIRST_YEAR = 1900;
export const RESUME_LAST_YEAR = 2100;

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const YEAR = /^(\d{4})$/;
const inYears = (match: RegExpExecArray | null): boolean => {
  const year = match ? Number(match[1]) : Number.NaN;
  return year >= RESUME_FIRST_YEAR && year <= RESUME_LAST_YEAR;
};

const isKind = (k: unknown): k is ResumeFactKind => typeof k === "string" && Object.hasOwn(RESUME_FACT_KINDS, k);

function valueProblems(at: string, spec: FieldSpec, value: string): Problem[] {
  if (value === "") return spec.required ? [{ field: at, code: "required", message: "This is needed." }] : [];
  switch (spec.type) {
    case "line":
    case "block":
      return textProblems(at, "This", value, { maxBytes: spec.maxBytes, required: spec.required, multiline: spec.type === "block" });
    case "month":
      if (!MONTH.test(value)) return [{ field: at, code: "bad_format", message: "Give a month as YYYY-MM." }];
      return inYears(MONTH.exec(value)) ? [] : [{ field: at, code: "out_of_range", message: `Give a year from ${RESUME_FIRST_YEAR} to ${RESUME_LAST_YEAR}.` }];
    case "year":
      if (!YEAR.test(value)) return [{ field: at, code: "bad_format", message: "Give a year as YYYY." }];
      return inYears(YEAR.exec(value)) ? [] : [{ field: at, code: "out_of_range", message: `Give a year from ${RESUME_FIRST_YEAR} to ${RESUME_LAST_YEAR}.` }];
    case "choice":
      return spec.choices.includes(value) ? [] : [{ field: at, code: "not_in_list", message: "Choose one of the list." }];
  }
}

const cleanValue = (spec: FieldSpec, v: unknown): unknown =>
  typeof v !== "string" ? v : spec.type === "block" ? cleanBlock(v) : spec.type === "line" ? cleanLine(v) : v.trim();

/**
 * Checks a resume a person built, after cleaning its text. Problems name the
 * fact and field, as "facts.2.role". A missing optional field becomes "".
 */
export function validateResume(raw: unknown): { ok: true; value: Resume } | { ok: false; problems: Problem[] } {
  const facts = isRecord(raw) && Array.isArray(raw.facts) ? raw.facts : null;
  if (!facts) return { ok: false, problems: [{ field: "facts", code: "required", message: "A resume is a list of facts." }] };
  if (facts.length > MAX_RESUME_FACTS)
    return { ok: false, problems: [{ field: "facts", code: "too_many", limit: MAX_RESUME_FACTS, message: `A resume holds at most ${MAX_RESUME_FACTS} facts.` }] };
  const problems: Problem[] = [];
  const out: ResumeFact[] = [];
  facts.forEach((fact: unknown, i) => {
    if (!isRecord(fact) || !isKind(fact.kind) || !isRecord(fact.fields)) {
      problems.push({ field: `facts.${i}`, code: "not_in_list", message: "This fact is not of a kind a resume holds." });
      return;
    }
    const specs = RESUME_FACT_KINDS[fact.kind].fields as Record<string, FieldSpec>;
    const given = fact.fields;
    for (const name of Object.keys(given))
      if (!Object.hasOwn(specs, name)) problems.push({ field: `facts.${i}.${name}`, code: "not_in_list", message: "A resume fact has no such field." });
    const fields: Record<string, string> = {};
    for (const [name, spec] of Object.entries(specs)) {
      const value = cleanValue(spec, given[name] ?? "");
      if (typeof value !== "string") {
        problems.push({ field: `facts.${i}.${name}`, code: "bad_format", message: "This must be text." });
        continue;
      }
      problems.push(...valueProblems(`facts.${i}.${name}`, spec, value));
      fields[name] = value;
    }
    // A job ends after it starts. "YYYY-MM" strings compare in date order.
    if (fact.kind === "experience" && fields.to && fields.from && MONTH.test(fields.to) && MONTH.test(fields.from) && fields.to < fields.from)
      problems.push({ field: `facts.${i}.to`, code: "out_of_range", message: "The end is before the start." });
    out.push({ kind: fact.kind, fields });
  });
  if (problems.length === 0) {
    const bytes = factTextBytes(out);
    if (bytes > MAX_RESUME_TEXT_BYTES)
      problems.push({ field: "facts", code: "too_long", limit: MAX_RESUME_TEXT_BYTES, message: `The resume is too long: ${bytes} bytes, and the most is ${MAX_RESUME_TEXT_BYTES}.` });
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, value: { facts: out } };
}

/** The bytes of text in a list of facts: what MAX_RESUME_TEXT_BYTES limits. */
export const factTextBytes = (facts: readonly ResumeFact[]): number =>
  facts.reduce((n, f) => n + Object.values(f.fields).reduce((m, v) => m + byteLength(v), 0), 0);

/**
 * One fact as it arrived from someone else (inside an application). Stricter
 * than `validateResume` in shape: every field must be present, already in its
 * kept form, and nothing else may be there. It does not check that a job's end
 * comes after its start, which only the person's own form asks. Never throws.
 */
export function parseResumeFact(raw: unknown): Result<ResumeFact, "malformed"> {
  if (!isRecord(raw) || !isKind(raw.kind) || !isRecord(raw.fields)) return fail("malformed");
  const specs = RESUME_FACT_KINDS[raw.kind].fields as Record<string, FieldSpec>;
  const given = raw.fields;
  const names = Object.keys(specs);
  if (Object.keys(given).length !== names.length) return fail("malformed");
  const fields: Record<string, string> = {};
  for (const name of names) {
    const v = given[name];
    const spec = specs[name] as FieldSpec;
    if (typeof v !== "string" || cleanValue(spec, v) !== v || valueProblems(name, spec, v).length > 0) return fail("malformed");
    if ((spec.type === "line" || spec.type === "block") && !isClean(v, { maxBytes: spec.maxBytes, required: spec.required, multiline: spec.type === "block" }))
      return fail("malformed");
    fields[name] = v;
  }
  return ok({ kind: raw.kind, fields });
}

export const groupOf = (fact: ResumeFact): ResumeGroup => RESUME_FACT_KINDS[fact.kind].group;

/** The facts as records for `commitFacts` and `discloseFacts`, in the resume's order. */
export const resumeFactRecords = (resume: Resume): FactRecord[] => resume.facts.map((f) => ({ kind: f.kind, fields: { ...f.fields } }));

/** The places in the list of the facts in the chosen groups: what to hand `discloseFacts`. */
export function factIndexesFor(resume: Resume, groups: readonly ResumeGroup[]): number[] {
  const chosen = new Set(groups);
  return resume.facts.flatMap((f, i) => (chosen.has(groupOf(f)) ? [i] : []));
}

/** Only the facts in the chosen groups, for an application that shows part of a resume in the clear. */
export const factsIn = (resume: Resume, groups: readonly ResumeGroup[]): ResumeFact[] => factIndexesFor(resume, groups).map((i) => resume.facts[i] as ResumeFact);
