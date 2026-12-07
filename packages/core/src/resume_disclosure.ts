// ---------------------------------------------------------------------------
// Showing chosen facts of a resume, and checking what was shown.
//
// A worker's resume is committed as 64 places (RESUME_PLACES). Each fact
// sits at a place drawn at random when the commitment is made; every other
// place holds a blank. @kalux/crypto commits to the 64 records under one
// root: each record gets its own salt, made from a 32-byte random seed, the
// place and the record, so a place that is not shown cannot be guessed and
// checked from the root, and a blank cannot be told from a hidden fact.
//
//   commitment = { seed (32 random bytes), places[i] = the place of fact i }
//   records    = 64 records: fact i at places[i], BLANK everywhere else
//   root       = commitFacts(records, seed).root
//
// A disclosure is the root and, for each fact shown, its place, its salt,
// its canonical bytes and its Merkle path (DisclosedFact in @kalux/crypto),
// as JSON text with every byte string in unpadded base64url:
//
//   { "format": "kalux-resume-facts", "v": 1, "root": b64(32), "places": 64,
//     "facts": [ { "place": n, "salt": b64(32), "fact": b64(record),
//                  "path": [b64(32) x 6] }, ... ] }
//
// As text it is read with its members in any order but each written one way
// only, as `disclosureText` writes them: no escaped letters, repeated
// members, other ways of writing a number, or space inside (blank space
// around it is allowed). The order does not matter for safety: every fact is
// checked against the root.
//
// What a reader learns from one: the facts shown, the root, and the places
// of the facts shown, which were drawn at random and say nothing. Not how
// many facts the resume holds: every resume has 64 places, and a place not
// shown may hold a fact or a blank. Not the kind or the words of any fact
// not shown.
//
// What a reader cannot learn from one: that a fact is true, who wrote it,
// who sent the disclosure, or when the root was made. The root is not on
// chain and carries no date. It shows only that the facts belong to the one
// list the root was made over, and that none of them can be changed under
// the same root.
//
// The root stays the same until the worker changes the resume (or asks for
// a new root). That is a cost: two readers who compare roots can tell they
// were shown parts of the same resume, and a fact shown to both has the
// same salt and the same place for both. It is also what lets one reader
// see that two disclosures it was given come from the same resume, which a
// reader of applications needs to set facts side by side. A new root
// (`newResumeCommitment`) cuts the link for what is shown after it.
//
// Pure: the random bytes come from the caller.
// ---------------------------------------------------------------------------

import {
  FACT_SALT_BYTES,
  FACT_SEED_BYTES,
  type FactRecord,
  HASH_BYTES,
  MAX_RECORD_BYTES,
  commitFacts,
  discloseFacts,
  encodeRecord,
  equalBytes,
  fromBase64Url,
  fromHex,
  toBase64Url,
  toHex,
  verifyDisclosure,
} from "@kalux/crypto";
import { type Result, fail, hasOnlyKeys, isRecord, ok } from "./result";
import { MAX_RESUME_FACTS, type Resume, type ResumeFact, parseResumeFact, resumeFactRecords } from "./resume";

/** How many places every resume is committed as. More than MAX_RESUME_FACTS, so a full resume still has blanks among its places. */
export const RESUME_PLACES = 64;
/** The longest Merkle path among 64 places. */
export const RESUME_PATH_STEPS = 6;
/** The format name a disclosure carries. */
export const RESUME_DISCLOSURE_FORMAT = "kalux-resume-facts";
export const RESUME_DISCLOSURE_VERSION = 1;
/** The most characters of disclosure text a reader takes. A full resume shown whole is under 60,000. */
export const MAX_DISCLOSURE_CHARS = 200_000;

/** What a place with no fact holds. Not a kind a resume has, so a reader refuses one that is shown. */
const BLANK: FactRecord = Object.freeze({ kind: "blank", fields: Object.freeze({ blank: "" }) });

/** A commitment as the worker's app holds it: the secret seed and where each fact sits. */
export type ResumeCommitment = { readonly seed: Uint8Array; readonly places: readonly number[] };

/** A disclosure as it travels, all text. */
export type ResumeDisclosure = {
  readonly format: typeof RESUME_DISCLOSURE_FORMAT;
  readonly v: typeof RESUME_DISCLOSURE_VERSION;
  readonly root: string;
  readonly places: typeof RESUME_PLACES;
  readonly facts: readonly { readonly place: number; readonly salt: string; readonly fact: string; readonly path: readonly string[] }[];
};

/** Takes `length` random bytes. The app passes the browser's generator; tests pass their own. */
export type RandomSource = (length: number) => Uint8Array;

function randomOf(random: RandomSource, length: number): Uint8Array {
  const bytes = random(length);
  if (!(bytes instanceof Uint8Array) || bytes.length !== length) throw new Error("The random source gave the wrong number of bytes");
  return bytes;
}

/** A whole number below `bound` (2 to 256), with no bias: bytes past the last full multiple are drawn again. */
function below(random: RandomSource, bound: number): number {
  const limit = 256 - (256 % bound);
  for (;;) {
    const b = randomOf(random, 1)[0] as number;
    if (b < limit) return b % bound;
  }
}

/** `count` distinct places of RESUME_PLACES, drawn at random (a shuffle of every place, then the first `count`). */
export function drawPlaces(count: number, random: RandomSource): number[] {
  if (!Number.isInteger(count) || count < 0 || count > MAX_RESUME_FACTS) throw new Error("No such number of facts");
  const all = Array.from({ length: RESUME_PLACES }, (_, i) => i);
  for (let i = RESUME_PLACES - 1; i > 0; i--) {
    const j = below(random, i + 1);
    [all[i], all[j]] = [all[j] as number, all[i] as number];
  }
  return all.slice(0, count);
}

/** A fresh commitment for a resume of `count` facts: a new seed and new places. Every change to the resume needs one. */
export function newResumeCommitment(count: number, random: RandomSource): ResumeCommitment {
  return { seed: new Uint8Array(randomOf(random, FACT_SEED_BYTES)), places: drawPlaces(count, random) };
}

/** Whether `places` can place `count` facts: that many, each a different place of RESUME_PLACES. */
export function isPlaces(places: unknown, count: number): places is number[] {
  if (!Array.isArray(places) || places.length !== count || count > MAX_RESUME_FACTS) return false;
  const seen = new Set<number>();
  for (let i = 0; i < places.length; i++) {
    const p: unknown = places[i];
    if (typeof p !== "number" || !Number.isInteger(p) || p < 0 || p >= RESUME_PLACES || seen.has(p)) return false;
    seen.add(p);
  }
  return true;
}

function fits(resume: Resume, commitment: ResumeCommitment): boolean {
  return resume.facts.length > 0 && commitment.seed instanceof Uint8Array && commitment.seed.length === FACT_SEED_BYTES && isPlaces(commitment.places, resume.facts.length);
}

/** The 64 records the root is made over. */
function placedRecords(resume: Resume, commitment: ResumeCommitment): FactRecord[] {
  const records: FactRecord[] = Array.from({ length: RESUME_PLACES }, () => BLANK);
  const facts = resumeFactRecords(resume);
  facts.forEach((f, i) => {
    records[commitment.places[i] as number] = f;
  });
  return records;
}

/** The root of a resume under its commitment, or null for an empty resume or a commitment that does not fit it. */
export function resumeRoot(resume: Resume, commitment: ResumeCommitment): Uint8Array | null {
  if (!fits(resume, commitment)) return null;
  return commitFacts(placedRecords(resume, commitment), commitment.seed).root;
}

/** The canonical bytes of a fact, as hex: two facts are the same fact when these are equal. */
export const factKey = (fact: ResumeFact): string => toHex(encodeRecord({ kind: fact.kind, fields: { ...fact.fields } }));

export type DiscloseRefusal =
  /** No fact was chosen: a disclosure shows at least one. */
  | "nothing_chosen"
  /** A choice is not the place in the list of one of the resume's facts, or is given twice. */
  | "bad_choice"
  /** Two of the chosen facts are the same fact; a reader refuses that, so it is never made. */
  | "repeated_fact"
  /** The commitment does not fit this resume (it was made for another list). */
  | "no_commitment";

/**
 * What to hand a reader to show the facts at `chosen` (places in the resume's
 * list) and nothing else, in the resume's order. The same resume, commitment
 * and choice always give the same disclosure.
 */
export function discloseResume(resume: Resume, commitment: ResumeCommitment, chosen: readonly number[]): Result<ResumeDisclosure, DiscloseRefusal> {
  if (!fits(resume, commitment)) return fail("no_commitment");
  if (!Array.isArray(chosen) || chosen.length === 0) return fail("nothing_chosen");
  const set = new Set(chosen);
  if (set.size !== chosen.length || chosen.some((i) => !Number.isInteger(i) || i < 0 || i >= resume.facts.length)) return fail("bad_choice");
  const order = [...chosen].sort((a, b) => a - b);
  const keys = new Set(order.map((i) => factKey(resume.facts[i] as ResumeFact)));
  if (keys.size !== order.length) return fail("repeated_fact");
  const records = placedRecords(resume, commitment);
  const root = commitFacts(records, commitment.seed).root;
  const shown = discloseFacts(
    records,
    commitment.seed,
    order.map((i) => commitment.places[i] as number),
  );
  return ok({
    format: RESUME_DISCLOSURE_FORMAT,
    v: RESUME_DISCLOSURE_VERSION,
    root: toBase64Url(root),
    places: RESUME_PLACES,
    facts: shown.facts.map((f) => ({ place: f.index, salt: toBase64Url(f.salt), fact: toBase64Url(f.record), path: f.path.map((p) => toBase64Url(p)) })),
  });
}

/** A disclosure as text, to copy or save. */
export const disclosureText = (d: ResumeDisclosure): string => JSON.stringify(d);

export type DisclosureRefusal =
  /** Not a disclosure of this format: not JSON, a member written another way than `disclosureText` writes it (given twice, a number or a letter written another way, space inside; the members may come in any order), a missing or extra part, a wrong length, a version this app never wrote. */
  | "malformed"
  /** More text than any disclosure needs. */
  | "too_long"
  /** It shows no fact. Anyone can make up a root, so a disclosure of nothing proves nothing. */
  | "empty"
  /** It shows more facts than a resume holds. */
  | "too_many"
  /** A place is shown twice. */
  | "repeated_place"
  /** The same fact is shown at two places. This app never makes such a disclosure. */
  | "repeated_fact"
  /** A fact, its salt, its place or its path does not lead to the root (anything changed after it was made). */
  | "not_in_root"
  /** Something shown is not a resume fact this app reads (a blank, an unknown kind, a field out of shape). */
  | "not_a_fact"
  /** The root is not the one the reader expected. */
  | "other_root";

/** A disclosure that checked out: the root and the facts it proves belong to it, in the order given. */
export type CheckedDisclosure = {
  readonly root: Uint8Array;
  readonly shown: readonly { readonly place: number; readonly fact: ResumeFact }[];
  /** Places not shown. Each may hold a fact or a blank; nothing here says which. */
  readonly placesNotShown: number;
};

const isB64 = (v: unknown, length?: number): Uint8Array | null => {
  const b = fromBase64Url(v);
  return b !== null && (length === undefined || b.length === length) ? b : null;
};

type Parsed = { root: Uint8Array; facts: { index: number; salt: Uint8Array; record: Uint8Array; path: Uint8Array[] }[] };

/** The disclosure's parts as bytes, or why it is not one. Takes the text or the parsed object. Never throws. */
function parse(input: unknown): Result<Parsed, "malformed" | "too_long" | "empty" | "too_many"> {
  let raw: unknown = input;
  if (typeof input === "string") {
    if (input.length > MAX_DISCLOSURE_CHARS) return fail("too_long");
    try {
      raw = JSON.parse(input);
    } catch {
      return fail("malformed");
    }
    // One spelling only: the text must be its own re-writing, as `disclosureText` writes it.
    // JSON.parse reads "kalux-resume-fact\u0073" as the format name, keeps the last of a member
    // given twice, and reads 1.0, 64e0 and -0 as plain numbers, so without this one disclosure
    // had many texts, and a shadowed member could carry what this check never sees. Blank space
    // around the text is allowed; the order of members is not part of this.
    if (JSON.stringify(raw) !== input.trim()) return fail("malformed");
  }
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["format", "v", "root", "places", "facts"])) return fail("malformed");
  if (raw.format !== RESUME_DISCLOSURE_FORMAT || raw.v !== RESUME_DISCLOSURE_VERSION || raw.places !== RESUME_PLACES) return fail("malformed");
  const root = isB64(raw.root, HASH_BYTES);
  if (!root || !Array.isArray(raw.facts)) return fail("malformed");
  if (raw.facts.length === 0) return fail("empty");
  if (raw.facts.length > MAX_RESUME_FACTS) return fail("too_many");
  const facts: Parsed["facts"] = [];
  for (let i = 0; i < raw.facts.length; i++) {
    if (!Object.hasOwn(raw.facts, i)) return fail("malformed");
    const f: unknown = raw.facts[i];
    if (!isRecord(f) || !hasOnlyKeys(f, ["place", "salt", "fact", "path"])) return fail("malformed");
    const index = f.place;
    if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= RESUME_PLACES) return fail("malformed");
    const salt = isB64(f.salt, FACT_SALT_BYTES);
    const record = isB64(f.fact);
    if (!salt || !record || record.length === 0 || record.length > MAX_RECORD_BYTES) return fail("malformed");
    if (!Array.isArray(f.path) || f.path.length > RESUME_PATH_STEPS) return fail("malformed");
    const path: Uint8Array[] = [];
    for (let s = 0; s < f.path.length; s++) {
      const step = Object.hasOwn(f.path, s) ? isB64(f.path[s], HASH_BYTES) : null;
      if (!step) return fail("malformed");
      path.push(step);
    }
    facts.push({ index, salt, record, path });
  }
  return ok({ root, facts });
}

/**
 * The reader's check. Every fact shown must lead to the root by its salt,
 * place and path, every fact must be a resume fact, and no place or fact may
 * be shown twice; one failure refuses the whole disclosure and nothing of it
 * is returned. With `expect.root`, the root must also be that one. Never
 * throws.
 */
export function checkResumeDisclosure(input: unknown, expect: { readonly root?: Uint8Array } = {}): Result<CheckedDisclosure, DisclosureRefusal> {
  try {
    const parsed = parse(input);
    if (!parsed.ok) return parsed;
    const { root, facts } = parsed.value;
    if (new Set(facts.map((f) => f.index)).size !== facts.length) return fail("repeated_place");
    const verified = verifyDisclosure(root, { count: RESUME_PLACES, facts });
    if (!verified.ok) return fail(verified.reason === "not_in_root" ? "not_in_root" : verified.reason === "bad_record" ? "not_a_fact" : "malformed");
    const shown: { place: number; fact: ResumeFact }[] = [];
    const keys = new Set<string>();
    for (const v of verified.value) {
      const fact = parseResumeFact(v.record);
      if (!fact.ok) return fail("not_a_fact");
      const key = factKey(fact.value);
      if (keys.has(key)) return fail("repeated_fact");
      keys.add(key);
      shown.push({ place: v.index, fact: fact.value });
    }
    if (expect.root !== undefined && !(expect.root instanceof Uint8Array && equalBytes(expect.root, root))) return fail("other_root");
    return ok({ root, shown, placesNotShown: RESUME_PLACES - shown.length });
  } catch {
    return fail("malformed");
  }
}

/**
 * A root as text: all 64 hex characters, in sixteen groups of four. The whole root, never a
 * prefix: a worker who builds trees by hand can make two resumes whose roots share a short
 * prefix (80 bits takes about 2^40 tries a side), so only the full root says "same resume".
 */
export const rootText = (root: Uint8Array): string => toHex(root).replace(/(.{4})(?=.)/g, "$1 ");

/**
 * A root a reader was given before, as they typed or pasted it: 64 hex characters, in either
 * case, with any spaces or line breaks between them. Null when it is not one.
 */
export function parseRootText(text: unknown): Uint8Array | null {
  if (typeof text !== "string" || text.length > 256) return null;
  const hex = text.replace(/[ \t\r\n]/g, "").toLowerCase();
  if (hex.length !== HASH_BYTES * 2) return null;
  return fromHex(hex);
}
