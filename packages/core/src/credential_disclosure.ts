// ---------------------------------------------------------------------------
// Showing chosen facts of a credential, and the reader's check.
//
// A presentation is the issuer, the business name it was given under, the
// holder commitment, the root and, for each place shown, its salt, its
// canonical record and its Merkle path; place 0 (the kind and the expiry) is
// always among them. As JSON text, every byte string in unpadded base64url:
//
//   { "format": "kalux-credential-shown", "v": 1,
//     "issuer": "aleo1...", "issuerName": "<name>",
//     "holder": b64(32), "root": b64(32), "places": 8,
//     "facts": [ { "place": n, "salt": b64(32), "fact": b64(record),
//                  "path": [b64(32) x 3] }, ... ],
//     "bound": { "subject": "aleo1...", "secret": b64(32) } }    optional
//
// It never carries the seed, so a place not shown cannot be guessed and
// checked; a presentation with a seed, or any other member, is refused. As
// text it must be what JSON.stringify writes of it, as `presentationText`
// does (blank space around it aside): a member given twice, a number written
// another way, an escaped letter or blank space inside is refused, so nothing
// can ride in text that reads the same.
// `bound` names the worker's account: the app adds it inside an application
// or a conversation (where the reader already knows the sender's account
// from the signed hello), and for a copy or a file only when the worker
// turns it on. Without it a presentation names nobody.
//
// The reader's check runs in two steps. `checkCredentialPresentation` is
// pure and needs nothing but the text: the format, the places, every fact
// against the root, `bound` against the holder commitment (both steps: the
// secret's lock, then the account and the lock), and the id. The
// app then reads the chain (kalux_credentials_v1's entry under
// { issuer, id }, kalux_names_v1's entries for the name's key, the subject's
// kind) and `judgeCredential` refuses a credential that was never issued, or
// issued under another name's key, and reports the rest without refusing.
// `credentialWords` turns the report into the sentences a page shows, the
// standing first: a replaced or withdrawn credential, or one past the expiry
// its issuer wrote, leads its warnings, and `checked` is true only for an
// active one within its expiry, so every reader in the app says the same.
//
// A credential is its issuer's word, no more: every kind reads as
// "<name> says:", never as a bare "Licence", and no sentence here says a
// credential or a business is checked as true.
// ---------------------------------------------------------------------------

import {
  FACT_SALT_BYTES,
  type FactRecord,
  HASH_BYTES,
  MAX_RECORD_BYTES,
  discloseFacts,
  fromBase64Url,
  toBase64Url,
  toHex,
  verifyDisclosure,
} from "@kalux/crypto";
import { businessMatch } from "./business_names";
import { isAddress } from "./conversation";
import {
  CREDENTIAL_FIELDS,
  CREDENTIAL_KIND_LABELS,
  CREDENTIAL_PATH_STEPS,
  CREDENTIAL_PLACES,
  type CredentialKind,
  credentialRecords,
  endsBeforeStart,
  fieldAt,
  isCredentialMonth,
  readCredentialPlace,
} from "./credential";
import { CREDENTIAL_SECRET_BYTES, type OpenedCredential, credentialId, holderCommitment } from "./credential_id";
import { type Name, isName } from "./names";
import { lookAlikeOf, reservedMatch } from "./reserved";
import { type Result, fail, hasOnlyKeys, isRecord, ok } from "./result";
import { JOB_KINDS } from "./vocabulary";

export const CREDENTIAL_PRESENTATION_FORMAT = "kalux-credential-shown";
export const CREDENTIAL_PRESENTATION_VERSION = 1;
/** The most characters of presentation text a reader takes. Every place shown, each at its longest, is under 8,000. */
export const MAX_PRESENTATION_CHARS = 16_000;

/** A presentation as it travels, all text. */
export type CredentialPresentation = {
  readonly format: typeof CREDENTIAL_PRESENTATION_FORMAT;
  readonly v: typeof CREDENTIAL_PRESENTATION_VERSION;
  readonly issuer: string;
  readonly issuerName: Name;
  readonly holder: string;
  readonly root: string;
  readonly places: typeof CREDENTIAL_PLACES;
  readonly facts: readonly { readonly place: number; readonly salt: string; readonly fact: string; readonly path: readonly string[] }[];
  readonly bound?: { readonly subject: string; readonly secret: string };
};

export type PresentRefusal =
  /** No field was chosen: place 0 alone shows nothing the issuer said about the work. */
  | "nothing_chosen"
  /** A choice is not the place of one of the kind's fields (1 to its last), or is given twice. */
  | "bad_choice";

/**
 * What to hand a reader to show the fields at `chosen` (places 1 to 7) and
 * place 0, and nothing else, in place order. `bind` adds the worker's account
 * and secret (`bound`). The same opening, choice and `bind` always give the
 * same presentation.
 */
export function presentCredential(opened: OpenedCredential, chosen: readonly number[], bind: boolean): Result<CredentialPresentation, PresentRefusal> {
  if (!Array.isArray(chosen) || chosen.length === 0) return fail("nothing_chosen");
  const last = CREDENTIAL_FIELDS[opened.facts.kind].length;
  if (new Set(chosen).size !== chosen.length || chosen.some((p) => !Number.isInteger(p) || p < 1 || p > last)) return fail("bad_choice");
  const places = [0, ...[...chosen].sort((a, b) => a - b)];
  const shown = discloseFacts(credentialRecords(opened.facts), opened.seed, places);
  const presentation: CredentialPresentation = {
    format: CREDENTIAL_PRESENTATION_FORMAT,
    v: CREDENTIAL_PRESENTATION_VERSION,
    issuer: opened.issuer,
    issuerName: opened.issuerName,
    holder: toBase64Url(opened.holder),
    root: toBase64Url(opened.root),
    places: CREDENTIAL_PLACES,
    facts: shown.facts.map((f) => ({ place: f.index, salt: toBase64Url(f.salt), fact: toBase64Url(f.record), path: f.path.map((p) => toBase64Url(p)) })),
  };
  return ok(bind ? { ...presentation, bound: { subject: opened.subject, secret: toBase64Url(opened.secret) } } : presentation);
}

/** A presentation as text, to copy, save or attach. */
export const presentationText = (p: CredentialPresentation): string => JSON.stringify(p);

// ---- The pure check ---------------------------------------------------------------------------

export type PresentationRefusal =
  /** Not a presentation of this format: not JSON, text in another spelling than this app writes (a member given twice, a number or a letter written another way), a missing or extra part (a seed included), a wrong length, a name that is not valid, a version this app never wrote. */
  | "malformed"
  /** More text than any presentation needs. */
  | "too_long"
  /** It shows nothing but place 0. Anyone can make up a root, and a kind alone says nothing. */
  | "empty"
  /** Place 0, the kind and the expiry, is not shown: a worker cannot hide what kind of credential it is. */
  | "no_header"
  /** A place is shown twice. */
  | "repeated_place"
  /** The same record is shown at two places. This app never makes such a presentation. */
  | "repeated_fact"
  /** A fact, its salt, its place or its path does not lead to the root. */
  | "not_in_root"
  /** A place shown does not hold what a credential holds there: no header at 0, another field, a blank, a value out of shape, or an end shown before the start shown. */
  | "not_a_fact"
  /** `bound`'s account and secret do not make the holder commitment. */
  | "other_holder";

/** One field shown. */
export type ShownField = { readonly place: number; readonly name: string; readonly label: string; readonly value: string };

/** A presentation that passed the pure check. */
export type CheckedPresentation = {
  readonly issuer: string;
  readonly issuerName: Name;
  readonly holder: Uint8Array;
  readonly root: Uint8Array;
  /** The id to read under { issuer, id }. */
  readonly id: bigint;
  readonly kind: CredentialKind;
  /** The expiry its issuer wrote, or "". */
  readonly expires: string;
  readonly shown: readonly ShownField[];
  /** The account `bound` names, or null when it names nobody. */
  readonly subject: string | null;
};

const b64 = (v: unknown, length?: number): Uint8Array | null => {
  const bytes = fromBase64Url(v);
  return bytes !== null && (length === undefined || bytes.length === length) ? bytes : null;
};

type Parsed = {
  issuer: string;
  issuerName: Name;
  holder: Uint8Array;
  root: Uint8Array;
  facts: { index: number; salt: Uint8Array; record: Uint8Array; path: Uint8Array[] }[];
  bound: { subject: string; secret: Uint8Array } | null;
};

function parse(input: unknown): Result<Parsed, "malformed" | "too_long" | "empty" | "no_header" | "repeated_place"> {
  let raw: unknown = input;
  if (typeof input === "string") {
    if (input.length > MAX_PRESENTATION_CHARS) return fail("too_long");
    try {
      raw = JSON.parse(input);
    } catch {
      return fail("malformed");
    }
    // The text must be its own re-writing, as `presentationText` writes it. JSON.parse keeps the
    // last of a member given twice and reads 1.0, 8e0, -0 and an escaped letter as their plain
    // forms, so text that differs from its re-writing could carry something this check never
    // sees (a seed in a shadowed member). The order of members is not part of this.
    if (JSON.stringify(raw) !== input.trim()) return fail("malformed");
  }
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["format", "v", "issuer", "issuerName", "holder", "root", "places", "facts"], ["bound"])) return fail("malformed");
  if (raw.format !== CREDENTIAL_PRESENTATION_FORMAT || raw.v !== CREDENTIAL_PRESENTATION_VERSION || raw.places !== CREDENTIAL_PLACES) return fail("malformed");
  if (!isAddress(raw.issuer) || !isName(raw.issuerName)) return fail("malformed");
  const holder = b64(raw.holder, HASH_BYTES);
  const root = b64(raw.root, HASH_BYTES);
  if (!holder || !root || !Array.isArray(raw.facts) || raw.facts.length > CREDENTIAL_PLACES) return fail("malformed");
  let bound: Parsed["bound"] = null;
  if (Object.hasOwn(raw, "bound")) {
    const b = raw.bound;
    const secret = isRecord(b) ? b64(b.secret, CREDENTIAL_SECRET_BYTES) : null;
    if (!isRecord(b) || !hasOnlyKeys(b, ["subject", "secret"]) || !isAddress(b.subject) || !secret) return fail("malformed");
    bound = { subject: b.subject, secret };
  }
  const facts: Parsed["facts"] = [];
  for (let i = 0; i < raw.facts.length; i++) {
    if (!Object.hasOwn(raw.facts, i)) return fail("malformed");
    const f: unknown = raw.facts[i];
    if (!isRecord(f) || !hasOnlyKeys(f, ["place", "salt", "fact", "path"])) return fail("malformed");
    const index = f.place;
    if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= CREDENTIAL_PLACES) return fail("malformed");
    const salt = b64(f.salt, FACT_SALT_BYTES);
    const record = b64(f.fact);
    if (!salt || !record || record.length === 0 || record.length > MAX_RECORD_BYTES) return fail("malformed");
    if (!Array.isArray(f.path) || f.path.length > CREDENTIAL_PATH_STEPS) return fail("malformed");
    const path: Uint8Array[] = [];
    for (let s = 0; s < f.path.length; s++) {
      const step = Object.hasOwn(f.path, s) ? b64(f.path[s], HASH_BYTES) : null;
      if (!step) return fail("malformed");
      path.push(step);
    }
    facts.push({ index, salt, record, path });
  }
  if (new Set(facts.map((f) => f.index)).size !== facts.length) return fail("repeated_place");
  if (!facts.some((f) => f.index === 0)) return fail("no_header");
  if (facts.length === 1) return fail("empty");
  return ok({ issuer: raw.issuer, issuerName: raw.issuerName, holder, root, facts, bound });
}

/**
 * The reader's check of what it can check without the chain. Every place
 * shown must lead to the root, place 0 must be shown and be a header, every
 * other place shown must hold the kind's field at that place, no record may
 * be shown twice, and `bound`, when present, must make the holder
 * commitment. One failure refuses the whole presentation and nothing of it
 * is returned. Never throws.
 */
export function checkCredentialPresentation(input: unknown): Result<CheckedPresentation, PresentationRefusal> {
  try {
    const parsed = parse(input);
    if (!parsed.ok) return parsed;
    const { issuer, issuerName, holder, root, facts, bound } = parsed.value;
    if (new Set(facts.map((f) => toHex(f.record))).size !== facts.length) return fail("repeated_fact");
    const verified = verifyDisclosure(root, { count: CREDENTIAL_PLACES, facts });
    if (!verified.ok) return fail(verified.reason === "not_in_root" ? "not_in_root" : verified.reason === "bad_record" ? "not_a_fact" : "malformed");
    const byPlace = new Map(verified.value.map((v) => [v.index, v.record] as const));
    // parse() made sure place 0 is among them.
    const header = readCredentialPlace(null, 0, byPlace.get(0) as FactRecord);
    if (header?.type !== "header") return fail("not_a_fact");
    const shown: ShownField[] = [];
    for (const place of [...byPlace.keys()].filter((p) => p !== 0).sort((a, b) => a - b)) {
      const read = readCredentialPlace(header.kind, place, byPlace.get(place) as FactRecord);
      // A blank is never shown: the app shows only the kind's fields.
      if (read?.type !== "field") return fail("not_a_fact");
      shown.push({ place, name: read.name, label: (fieldAt(header.kind, place) as { label: string }).label, value: read.value });
    }
    // The form and the opening refuse an end before the start; so does a reader shown both.
    if (endsBeforeStart({ from: shown.find((f) => f.name === "from")?.value, to: shown.find((f) => f.name === "to")?.value })) return fail("not_a_fact");
    if (bound) {
      const made = holderCommitment(bound.subject, bound.secret);
      if (!made.ok || toHex(made.value) !== toHex(holder)) return fail("other_holder");
    }
    const id = credentialId(issuer, holder, root);
    // A zero id is never issued (the program refuses it), so nothing could match it.
    if (!id.ok) return fail("not_in_root");
    return ok({ issuer, issuerName, holder, root, id: id.value, kind: header.kind, expires: header.expires, shown, subject: bound ? bound.subject : null });
  } catch {
    return fail("malformed");
  }
}

// ---- What the chain says, and the report ---------------------------------------------------

/** kalux_credentials_v1's `Credential` entry under { issuer, id }, as chain reads it. */
export type CredentialEntry = { readonly issuerKey: bigint; readonly status: number; readonly issuedAt: number; readonly changedAt: number };

/** The program's statuses. */
export const CREDENTIAL_STATUS = { active: 1, replaced: 2, withdrawn: 3 } as const;

/** What the app read from the chain for one checked presentation. Every address is in its text form. */
export type CredentialChainView = {
  /** credentials[{ issuer, id }], or null when there is none. */
  readonly entry: CredentialEntry | null;
  /** The key of the presentation's `issuerName` (chain's `nameKey`). */
  readonly issuerNameKey: bigint;
  /** owner_of[key] in kalux_names_v1 now, or null. */
  readonly nameOwner: string | null;
  /** released[key].by, or null. */
  readonly releasedBy: string | null;
  /** Whether reserved[key] is set. */
  readonly reserved: boolean;
  /** reserved_for[key], or null. */
  readonly reservedFor: string | null;
  /** account_kind[subject] is a business's, when the presentation names a subject; null when not read. */
  readonly subjectIsBusiness: boolean | null;
  /** This app's admin account (chain's constant). */
  readonly admin: string;
};

/** Where the reader met the presentation. */
export type ReaderContext = {
  /** Inside an application or a conversation, or pasted or opened from a file. */
  readonly where: "application" | "conversation" | "pasted";
  /** The account that sent it: the hello's `from` (an application) or the conversation's other account. Ignored when pasted. */
  readonly sender: string | null;
  /** This month, "YYYY-MM", from the app's clock; null when unknown. Anything else (a full date, a year a credential cannot hold) counts as unknown. */
  readonly today: string | null;
  /** Names this account already knows, for the look-alike warning. */
  readonly known: readonly string[];
};

export type JudgeRefusal =
  /** No entry under { issuer, id }: never issued, or issued under another account. */
  | "not_issued"
  /** The entry was issued under another name's key than the name this presentation gives. */
  | "other_name"
  /** The entry is not one the program can store: a status other than 1, 2 or 3, a height that is no u32, a change before the issue, or an active entry whose two heights differ. */
  | "bad_entry";

export type HolderReport =
  /** Bound, inside an application or a conversation, to the account that sent it. */
  | { readonly state: "sender"; readonly subject: string }
  /** Bound to another account than the one that sent it: set apart. */
  | { readonly state: "other_account"; readonly subject: string }
  /** Not bound, inside an application or a conversation, where this app always binds: set apart. */
  | { readonly state: "not_tied" }
  /** Bound, pasted or from a file: the account is named, nothing says who gave it. */
  | { readonly state: "named"; readonly subject: string }
  /** Not bound, pasted or from a file. */
  | { readonly state: "someone" };

export type CredentialReport = {
  readonly checked: CheckedPresentation;
  readonly issuedAt: number;
  readonly status: { readonly state: "active" } | { readonly state: "replaced" | "withdrawn"; readonly at: number };
  /** Who holds the name now. */
  readonly nameNow: "held_by_issuer" | "released_by_issuer" | "held_by_other" | "not_held";
  readonly holder: HolderReport;
  /** Shown apart from the rest, as a forged application is. */
  readonly setApart: boolean;
  readonly subjectIsBusiness: boolean;
  /** The reserved or known name the issuer's name looks like, or null. */
  readonly looksLike: string | null;
  readonly issuedByAdmin: boolean;
  /** reserved[key] is set and the issuer holds the name. */
  readonly reservedHeld: boolean;
  /** reserved_for[key] is the issuer. */
  readonly keptForIssuer: boolean;
  /** An employment or a contract whose `to` is shown, and empty. */
  readonly openAtIssue: boolean;
  /** The expiry its issuer wrote. `passed` is null when the reader's month is unknown: then nothing is said either way. */
  readonly expiry: { readonly month: string; readonly passed: boolean | null } | null;
};

/** The reserved word, reserved business or known name the issuer's name stands near without being it, or null. */
export function issuerLooksLike(name: string, known: readonly string[]): string | null {
  const word = reservedMatch(name);
  if (word !== null && word !== name) return word;
  const business = businessMatch(name);
  if (business !== null && !business.exact) return business.entry;
  return lookAlikeOf(name, known);
}

/** A block height as the program stores it: a u32. */
const isHeight = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 0xffff_ffff;

/**
 * The second step of the reader's check, after the app has read the chain.
 * Refuses a presentation with no entry under { issuer, id }, or one whose
 * entry holds another name's key than `issuerName`'s; otherwise reports,
 * without refusing, everything a reader should see beside the facts. Never
 * throws.
 */
export function judgeCredential(checked: CheckedPresentation, chain: CredentialChainView, context: ReaderContext): Result<CredentialReport, JudgeRefusal> {
  try {
    const entry = chain.entry;
    if (entry === null || entry === undefined) return fail("not_issued");
    if (![1, 2, 3].includes(entry.status) || !isHeight(entry.issuedAt) || !isHeight(entry.changedAt)) return fail("bad_entry");
    // `issue` writes both heights as its own block; `revoke` moves only the second, forward.
    if (entry.changedAt < entry.issuedAt || (entry.status === CREDENTIAL_STATUS.active && entry.changedAt !== entry.issuedAt)) return fail("bad_entry");
    if (typeof entry.issuerKey !== "bigint" || entry.issuerKey !== chain.issuerNameKey) return fail("other_name");
    const issuer = checked.issuer;
    const status: CredentialReport["status"] =
      entry.status === CREDENTIAL_STATUS.active ? { state: "active" } : { state: entry.status === CREDENTIAL_STATUS.replaced ? "replaced" : "withdrawn", at: entry.changedAt };
    const nameNow: CredentialReport["nameNow"] =
      chain.nameOwner === issuer ? "held_by_issuer" : typeof chain.nameOwner === "string" ? "held_by_other" : chain.releasedBy === issuer ? "released_by_issuer" : "not_held";
    let holder: HolderReport;
    if (context.where === "pasted") holder = checked.subject ? { state: "named", subject: checked.subject } : { state: "someone" };
    else if (!checked.subject) holder = { state: "not_tied" };
    else if (checked.subject === context.sender) holder = { state: "sender", subject: checked.subject };
    else holder = { state: "other_account", subject: checked.subject };
    const to = checked.shown.find((f) => f.name === "to");
    // Without this month there is no saying whether an expiry has passed: null, never "not passed".
    const expiry = checked.expires === "" ? null : { month: checked.expires, passed: isCredentialMonth(context.today) ? context.today > checked.expires : null };
    return ok({
      checked,
      issuedAt: entry.issuedAt,
      status,
      nameNow,
      holder,
      setApart: holder.state === "other_account" || holder.state === "not_tied",
      subjectIsBusiness: checked.subject !== null && chain.subjectIsBusiness === true,
      looksLike: issuerLooksLike(checked.issuerName, Array.isArray(context.known) ? context.known : []),
      issuedByAdmin: issuer === chain.admin,
      reservedHeld: chain.reserved === true && chain.nameOwner === issuer,
      keptForIssuer: chain.reservedFor === issuer,
      openAtIssue: (checked.kind === "employment" || checked.kind === "contract") && to !== undefined && to.value === "",
      expiry,
    });
  } catch {
    return fail("bad_entry");
  }
}

// ---- The words a page shows -------------------------------------------------------------

/** A report as sentences. `warnings` go before the facts, `notes` after them. */
export type CredentialWords = {
  readonly setApart: boolean;
  /** What the chain says of it now: a page never shows a replaced or withdrawn credential as a plain pass. */
  readonly standing: CredentialReport["status"]["state"];
  /** Whether the expiry its issuer wrote has passed (false when it has none, or the reader's month is unknown). */
  readonly expired: boolean;
  /**
   * Whether a page may call it checked: active, within the expiry its issuer wrote (or with none, or
   * a month the page cannot tell), and not set apart. Anything else leads with its warning instead.
   */
  readonly checked: boolean;
  readonly warnings: readonly string[];
  /** "<name> says:", always: a credential is its issuer's word. */
  readonly heading: string;
  readonly facts: readonly { readonly label: string; readonly value: string }[];
  readonly notes: readonly string[];
};

export const SKILL_LEVEL_LABELS: Readonly<Record<string, string>> = { beginner: "Beginner", competent: "Competent", proficient: "Proficient", expert: "Expert" };

/** What each refusal tells a reader. */
export const CREDENTIAL_REFUSAL_TEXT: Readonly<Record<PresentationRefusal | JudgeRefusal, string>> = {
  malformed: "This is not a credential this app can read.",
  too_long: "This is longer than any credential.",
  empty: "This shows nothing but what kind of credential it is.",
  no_header: "This hides what kind of credential it is.",
  repeated_place: "This shows one place twice.",
  repeated_fact: "This shows one fact twice.",
  not_in_root: "Something in this was changed after it was made.",
  not_a_fact: "This shows something a credential does not hold.",
  other_holder: "The account this names is not the one it was issued to.",
  not_issued: "No business issued this under the account it names.",
  other_name: "This was issued under another business name than the one it gives.",
  bad_entry: "The chain's entry for this cannot be read.",
};

/** The sentences a page shows for a report, in order. */
export function credentialWords(report: CredentialReport): CredentialWords {
  const c = report.checked;
  const name = c.issuerName;
  const warnings: string[] = [];
  // The standing and a passed expiry come first, before anything else is said of it.
  const s = report.status;
  if (s.state === "replaced") warnings.push(`Replaced by its issuer at block ${s.at}: ask for the newer one.`);
  if (s.state === "withdrawn") warnings.push(`Withdrawn by its issuer at block ${s.at}.`);
  const expired = report.expiry?.passed === true;
  if (expired && report.expiry) warnings.push(`Past the expiry its issuer wrote, ${report.expiry.month}.`);
  if (report.holder.state === "other_account") warnings.push("Issued to another account, not the one that sent it.");
  if (report.holder.state === "not_tied") warnings.push("Not tied to this sender.");
  if (report.looksLike !== null) warnings.push(`"${name}" looks like "${report.looksLike}".`);
  if (report.issuedByAdmin) warnings.push("Issued by this app's admin account.");
  if (report.reservedHeld) warnings.push("A reserved name, claimed by this app's admin.");
  if (report.keptForIssuer) warnings.push("The admin kept this name for this account.");
  if (report.subjectIsBusiness) warnings.push("Issued to a business account.");

  const facts: { label: string; value: string }[] = [{ label: "Kind", value: CREDENTIAL_KIND_LABELS[c.kind] }];
  for (const f of c.shown) {
    let value = f.value;
    if (f.value === "") value = "Not given";
    else if (f.name === "level") value = SKILL_LEVEL_LABELS[f.value] ?? f.value;
    else if (f.name === "hours") value = JOB_KINDS.byKey(f.value)?.label ?? f.value;
    if (f.name === "to" && f.value === "") value = c.kind === "employment" ? `Still employed when issued, at block ${report.issuedAt}` : `Still under way when issued, at block ${report.issuedAt}`;
    facts.push({ label: f.label, value });
  }

  const notes: string[] = [`Issued at block ${report.issuedAt}.`];
  // A replaced or withdrawn credential, and a passed expiry, are said among the warnings, once.
  if (s.state === "active") notes.push("Its issuer has not replaced or withdrawn it.");
  if (report.expiry) {
    const { month, passed } = report.expiry;
    if (passed === null) notes.push(`Its issuer wrote an expiry of ${month}; this page cannot tell whether it has passed.`);
    else if (!passed) notes.push(`Expires ${month}, as ${name} wrote it.`);
  }
  const nameNow = {
    held_by_issuer: `${name} is still held by the account that issued this.`,
    released_by_issuer: `The account that issued this has since released ${name}.`,
    held_by_other: `${name} is now held by another account.`,
    not_held: `${name} is held by no account now.`,
  }[report.nameNow];
  notes.push(nameNow, `The program checked at issue that the issuing account held ${name}; this stays so whoever holds the name now.`);
  const h = report.holder;
  if (h.state === "sender") notes.push("Issued to the account that sent it.");
  if (h.state === "named") notes.push(`Issued to account ${h.subject}; this page cannot tell who gave it to you, or whether that account asked for it.`);
  if (h.state === "someone") notes.push("Issued to someone; this page cannot tell who.");
  notes.push(`This is ${name}'s word, no more.`);

  return {
    setApart: report.setApart,
    standing: s.state,
    expired,
    checked: s.state === "active" && !expired && !report.setApart,
    warnings,
    heading: `${name} says:`,
    facts,
    notes,
  };
}
