// ---------------------------------------------------------------------------
// The words of a credential: a business's statement about work a person did
// for it, or a licence or a skill it stands behind.
//
// A credential is committed as 8 places (CREDENTIAL_PLACES) under one root,
// with @kalux/crypto's `commitFacts`, under a 32-byte seed made for that
// credential alone:
//
//   place 0      the header   { kind: "credential_header",
//                               fields: { kind: <kind>, expires: "YYYY-MM" or "" } }
//   places 1..n  the kind's fields, in the order CREDENTIAL_FIELDS gives,
//                one per place: { kind: "credential_field",
//                                 fields: { name: <field>, value: <text> } }
//   the rest     a blank        { kind: "blank", fields: { blank: "" } }
//
// Every field of the kind has its place, filled or not: an optional field
// left empty is a field record whose value is "". So a reader shown the
// place of `to` with an empty value knows the issuer left it empty (for an
// employment: "still employed when issued"), and two empty fields shown are
// two different records, never one fact shown twice. The places past the
// kind's last field hold blanks; a reader refuses a blank that is shown.
// The kind is always shown (place 0), so which places hold fields is no
// secret; the values of the places not shown are.
//
// The root, the holder commitment and the id are in credential_id.ts; what a
// reader is shown and how it is checked, in credential_disclosure.ts.
//
// Pay is not a field: wages are the most sensitive fact in a work history.
// Pure: nothing here reads a clock, the network or random bytes.
// ---------------------------------------------------------------------------

import type { FactRecord } from "@kalux/crypto";
import { type Problem, type Result, fail, hasOnlyKeys, isRecord, ok } from "./result";
import { cleanBlock, cleanLine, isClean, textProblems } from "./text";
import { JOB_KINDS } from "./vocabulary";

/** How many places every credential is committed as: the header and up to 7 fields. */
export const CREDENTIAL_PLACES = 8;
/** The Merkle path of one place among 8. */
export const CREDENTIAL_PATH_STEPS = 3;

/** The kinds of credential. A licence or a skill is still the issuing business's word, never a licensing authority's. */
export const CREDENTIAL_KINDS = ["employment", "contract", "licence", "skill"] as const;
export type CredentialKind = (typeof CREDENTIAL_KINDS)[number];

export const CREDENTIAL_KIND_LABELS: Readonly<Record<CredentialKind, string>> = {
  employment: "Employment",
  contract: "Contract work",
  licence: "Licence or certificate",
  skill: "Skill",
};

/** A skill's level, as the issuer judged it. */
export const SKILL_LEVELS = ["beginner", "competent", "proficient", "expert"] as const;
export type SkillLevel = (typeof SKILL_LEVELS)[number];

/** How one field's value is checked. */
export type CredentialFieldSpec =
  | { readonly type: "line"; readonly maxBytes: number; readonly required: boolean }
  | { readonly type: "block"; readonly maxBytes: number; readonly required: boolean }
  | { readonly type: "month"; readonly required: boolean }
  | { readonly type: "choice"; readonly choices: readonly string[]; readonly required: boolean };

export type CredentialField = { readonly name: string; readonly label: string; readonly spec: CredentialFieldSpec };

const line = (maxBytes: number, required: boolean): CredentialFieldSpec => ({ type: "line", maxBytes, required });
const block = (maxBytes: number): CredentialFieldSpec => ({ type: "block", maxBytes, required: false });
const month = (required: boolean): CredentialFieldSpec => ({ type: "month", required });
const field = (name: string, label: string, spec: CredentialFieldSpec): CredentialField => ({ name, label, spec });

/** The most bytes of a summary: the one long field each kind has. */
export const CREDENTIAL_SUMMARY_BYTES = 1_000;

/**
 * Each kind's fields, in place order: the first sits at place 1. Fixed: a
 * root made over one order cannot be read under another, so a change here is a
 * new version of the format.
 */
export const CREDENTIAL_FIELDS: { readonly [K in CredentialKind]: readonly CredentialField[] } = {
  employment: [
    field("role", "Role", line(120, true)),
    field("from", "From", month(true)),
    field("to", "To", month(false)),
    field("place", "Place", line(120, false)),
    field("hours", "Hours", { type: "choice", choices: JOB_KINDS.keys, required: false }),
    field("summary", "Summary", block(CREDENTIAL_SUMMARY_BYTES)),
  ],
  contract: [
    field("work", "What was done", line(200, true)),
    field("from", "From", month(true)),
    field("to", "To", month(false)),
    field("place", "Place", line(120, false)),
    field("summary", "Summary", block(CREDENTIAL_SUMMARY_BYTES)),
  ],
  licence: [
    field("name", "Licence or certificate", line(120, true)),
    field("number", "Number or reference", line(120, false)),
    field("issued", "Issued", month(true)),
    field("summary", "Summary", block(CREDENTIAL_SUMMARY_BYTES)),
  ],
  skill: [
    field("skill", "Skill", line(80, true)),
    field("level", "Level", { type: "choice", choices: SKILL_LEVELS, required: true }),
    field("summary", "Summary", block(CREDENTIAL_SUMMARY_BYTES)),
  ],
};

/** The words of one credential: its kind, the expiry its issuer wrote ("" for none) and every field of the kind, as text ("" when empty). */
export type CredentialFacts = { readonly kind: CredentialKind; readonly expires: string; readonly fields: Readonly<Record<string, string>> };

/** The years a credential's months may fall in (the resume's range). */
export const CREDENTIAL_FIRST_YEAR = 1900;
export const CREDENTIAL_LAST_YEAR = 2100;

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Whether `v` is a month as "YYYY-MM" in the years a credential takes. */
export function isCredentialMonth(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = MONTH.exec(v);
  const year = m ? Number(m[1]) : Number.NaN;
  return year >= CREDENTIAL_FIRST_YEAR && year <= CREDENTIAL_LAST_YEAR;
}

export const isCredentialKind = (k: unknown): k is CredentialKind => typeof k === "string" && (CREDENTIAL_KINDS as readonly string[]).includes(k);

/** The field a kind holds at `place` (1 to 7), or null for the header's place or a place past its last field. */
export function fieldAt(kind: CredentialKind, place: number): CredentialField | null {
  const fields = CREDENTIAL_FIELDS[kind];
  return Number.isInteger(place) && place >= 1 && place <= fields.length ? (fields[place - 1] as CredentialField) : null;
}

/** The place of a kind's field, or null. */
export function placeOf(kind: CredentialKind, name: string): number | null {
  const i = CREDENTIAL_FIELDS[kind].findIndex((f) => f.name === name);
  return i < 0 ? null : i + 1;
}

function valueProblems(at: string, spec: CredentialFieldSpec, value: string): Problem[] {
  if (value === "") return spec.required ? [{ field: at, code: "required", message: "This is needed." }] : [];
  switch (spec.type) {
    case "line":
    case "block":
      return textProblems(at, "This", value, { maxBytes: spec.maxBytes, required: spec.required, multiline: spec.type === "block" });
    case "month":
      if (!MONTH.test(value)) return [{ field: at, code: "bad_format", message: "Give a month as YYYY-MM." }];
      return isCredentialMonth(value) ? [] : [{ field: at, code: "out_of_range", message: `Give a year from ${CREDENTIAL_FIRST_YEAR} to ${CREDENTIAL_LAST_YEAR}.` }];
    case "choice":
      return spec.choices.includes(value) ? [] : [{ field: at, code: "not_in_list", message: "Choose one of the list." }];
  }
}

/** Whether a value is already in its kept form and valid for its field: what a reader asks of what it is shown. */
function isKeptValue(spec: CredentialFieldSpec, value: unknown): value is string {
  if (typeof value !== "string") return false;
  if ((spec.type === "line" || spec.type === "block") && !isClean(value, { maxBytes: spec.maxBytes, required: spec.required, multiline: spec.type === "block" })) return false;
  if (spec.type === "month" || spec.type === "choice") if (value !== value.trim()) return false;
  return valueProblems("x", spec, value).length === 0;
}

const cleanValue = (spec: CredentialFieldSpec, v: unknown): unknown =>
  typeof v !== "string" ? v : spec.type === "block" ? cleanBlock(v) : spec.type === "line" ? cleanLine(v) : v.trim();

/**
 * Whether a dated kind's end comes before its start ("YYYY-MM" compares in
 * date order). False when either is empty, missing or not a month. The form,
 * the records read back and a reader shown both months all ask this.
 */
export const endsBeforeStart = (fields: { readonly from?: unknown; readonly to?: unknown }): boolean =>
  typeof fields.from === "string" && typeof fields.to === "string" && MONTH.test(fields.from) && MONTH.test(fields.to) && fields.to < fields.from;

/**
 * Checks what a business wrote in the vouching form, after cleaning its
 * text. Problems name the field: "kind", "expires", "fields.role". A missing
 * optional field becomes "".
 */
export function validateCredentialFacts(raw: unknown): { ok: true; value: CredentialFacts } | { ok: false; problems: Problem[] } {
  if (!isRecord(raw) || !isCredentialKind(raw.kind)) return { ok: false, problems: [{ field: "kind", code: "not_in_list", message: "Choose what kind of credential this is." }] };
  const kind = raw.kind;
  const problems: Problem[] = [];
  const expires = typeof raw.expires === "string" ? raw.expires.trim() : raw.expires === undefined ? "" : null;
  if (expires === null) problems.push({ field: "expires", code: "bad_format", message: "Give a month as YYYY-MM." });
  else problems.push(...valueProblems("expires", month(false), expires));
  const given = isRecord(raw.fields) ? raw.fields : {};
  const specs = CREDENTIAL_FIELDS[kind];
  for (const name of Object.keys(given))
    if (!specs.some((f) => f.name === name)) problems.push({ field: `fields.${name}`, code: "not_in_list", message: "This kind of credential has no such field." });
  const fields: Record<string, string> = {};
  for (const f of specs) {
    const value = cleanValue(f.spec, given[f.name] ?? "");
    if (typeof value !== "string") {
      problems.push({ field: `fields.${f.name}`, code: "bad_format", message: "This must be text." });
      continue;
    }
    problems.push(...valueProblems(`fields.${f.name}`, f.spec, value));
    fields[f.name] = value;
  }
  if (endsBeforeStart(fields)) problems.push({ field: "fields.to", code: "out_of_range", message: "The end is before the start." });
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, value: { kind, expires: expires as string, fields } };
}

// ---- The records the root is made over ------------------------------------------------

export const CREDENTIAL_HEADER_KIND = "credential_header";
export const CREDENTIAL_FIELD_KIND = "credential_field";
const BLANK: FactRecord = Object.freeze({ kind: "blank", fields: Object.freeze({ blank: "" }) });

/** The 8 records of a credential, place by place: the header, the kind's fields, blanks. */
export function credentialRecords(facts: CredentialFacts): FactRecord[] {
  const records: FactRecord[] = [{ kind: CREDENTIAL_HEADER_KIND, fields: { kind: facts.kind, expires: facts.expires } }];
  for (const f of CREDENTIAL_FIELDS[facts.kind]) records.push({ kind: CREDENTIAL_FIELD_KIND, fields: { name: f.name, value: facts.fields[f.name] ?? "" } });
  while (records.length < CREDENTIAL_PLACES) records.push(BLANK);
  return records;
}

/** What one place of a credential holds, read back from its record. */
export type CredentialPlace =
  | { readonly type: "header"; readonly kind: CredentialKind; readonly expires: string }
  | { readonly type: "field"; readonly name: string; readonly value: string }
  | { readonly type: "blank" };

/**
 * What the record at `place` says, or null when it is not what that place of
 * a credential holds: the header only at place 0; at places 1 to 7, the
 * field of `kind` that sits there, its value kept and valid, or a blank past
 * the kind's last field. `kind` is null when the header is not known yet (it
 * is read first). Never throws.
 */
export function readCredentialPlace(kind: CredentialKind | null, place: number, record: FactRecord): CredentialPlace | null {
  try {
    if (!isRecord(record) || typeof record.kind !== "string" || !isRecord(record.fields)) return null;
    const fields = record.fields as Record<string, unknown>;
    if (place === 0) {
      if (record.kind !== CREDENTIAL_HEADER_KIND || !hasOnlyKeys(fields, ["kind", "expires"]) || !isCredentialKind(fields.kind)) return null;
      if (!(fields.expires === "" || isCredentialMonth(fields.expires))) return null;
      return { type: "header", kind: fields.kind, expires: fields.expires as string };
    }
    if (kind === null || !Number.isInteger(place) || place < 1 || place >= CREDENTIAL_PLACES) return null;
    const spec = fieldAt(kind, place);
    if (spec === null) return record.kind === "blank" && hasOnlyKeys(fields, ["blank"]) && fields.blank === "" ? { type: "blank" } : null;
    if (record.kind !== CREDENTIAL_FIELD_KIND || !hasOnlyKeys(fields, ["name", "value"]) || fields.name !== spec.name) return null;
    if (!isKeptValue(spec.spec, fields.value)) return null;
    return { type: "field", name: spec.name, value: fields.value };
  } catch {
    return null;
  }
}

/**
 * The words a list of 8 records holds, or "malformed" when any place is not
 * what a credential holds there, or when the words are ones the form refuses
 * as a whole (an end before its start). Never throws.
 */
export function credentialFactsOf(records: readonly FactRecord[]): Result<CredentialFacts, "malformed"> {
  if (!Array.isArray(records) || records.length !== CREDENTIAL_PLACES) return fail("malformed");
  const header = readCredentialPlace(null, 0, records[0] as FactRecord);
  if (header?.type !== "header") return fail("malformed");
  const fields: Record<string, string> = {};
  for (let place = 1; place < CREDENTIAL_PLACES; place++) {
    if (!Object.hasOwn(records, place)) return fail("malformed");
    const read = readCredentialPlace(header.kind, place, records[place] as FactRecord);
    if (read === null || read.type === "header") return fail("malformed");
    if (read.type === "field") fields[read.name] = read.value;
  }
  if (endsBeforeStart(fields)) return fail("malformed");
  return ok({ kind: header.kind, expires: header.expires, fields });
}

// ---- The id as text ---------------------------------------------------------------------

/** One more than the largest id: an id is the first 31 bytes of a hash, read as a little-endian number. */
export const CREDENTIAL_ID_LIMIT = 1n << 248n;

/** An id as decimal text, as the vault and the `credential_kept` message keep it. */
export const credentialIdText = (id: bigint): string => id.toString(10);

const DECIMAL = /^[1-9][0-9]{0,74}$/;

/** An id from its decimal text: digits, no leading zero, 1 to 2^248 - 1. Null for anything else. */
export function parseCredentialIdText(text: unknown): bigint | null {
  if (typeof text !== "string" || !DECIMAL.test(text)) return null;
  const id = BigInt(text);
  return id > 0n && id < CREDENTIAL_ID_LIMIT ? id : null;
}

export const isCredentialIdText = (text: unknown): text is string => parseCredentialIdText(text) !== null;
