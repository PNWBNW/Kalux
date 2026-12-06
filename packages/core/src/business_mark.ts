// ---------------------------------------------------------------------------
// The business mark, the parts that need no chain: the token a business
// publishes, the domain rule, the marker's evidence record and its
// commitment, and the words the app shows for each check.
//
// A mark is a public statement by a marker (an account the admin names) that,
// at one block, the marker checked one or more facts about the business
// account that holds, or has been given, a name. The mark says what was
// checked, never more. The program that will store marks is kalux_marks_v1
// (being built); this file holds what the app needs before and after it.
//
// THE TOKEN
//   One line, exactly:
//     kalux-mark v1 network=<testnet|mainnet> name=<name> account=<aleo1...>
//   published by the business either as a line of
//     https://<domain>/.well-known/kalux.txt
//   or as a TXT record at
//     _kalux.<domain>
//   `account` binds the domain to one account, `name` to one name, and
//   `network` keeps a testnet token from being read as a mainnet one (Aleo
//   addresses are the same on both). A file or a TXT name may hold several
//   token lines (one per account and name); every line must be one.
//
// THE DOMAIN
//   Lowercase ASCII, 4 to 253 bytes, at least two labels of 1 to 63 bytes:
//   a to z, 0 to 9 and the hyphen, never a hyphen at either end of a label.
//   A label with "--" at its third and fourth places must start "xn--" (the
//   ACE prefix); an xn-- label is kept and shown as ASCII, never decoded, so
//   a look-alike in Cyrillic or Greek letters never reads as a Latin name.
//   No trailing dot, no all-digit last label.
//
//   The marking rule (D16): the domain must be exactly a registrable domain
//   whose public suffix is in the ICANN section of the Public Suffix List,
//   read from the pinned copy in public_suffix_list.ts with the list's own
//   algorithm over both sections (exceptions first, then the longest match,
//   then "*"). So a name on a shared host ("acme.github.io"), a shared host's
//   own suffix ("github.io"), a subdomain ("shop.acme.com") and a top label
//   the list does not hold are refused. The name and the domain's first label
//   must not match the business list (business_names.ts, businessMatch),
//   unless the official-domain check is set and both are exact forms of one
//   organisation's line of the list. Neither may match the app's own reserved
//   words (reserved.ts, reservedMatch: "kalux-official", "verified-by-kalux").
//   The one case left to the business rule alone is a name and a first label
//   that are exact forms on one organisation's line: a few listed
//   organisations sit near an app word ("truist" is "trust" with one letter more),
//   and they pass with the official-domain check like any other on the list.
//   A marker never marks its own account.
//
//   The words below are given only for a domain that parses, passes the
//   suffix rule and whose first label matches no reserved word of the app
//   (or, with the official-domain check, is an exact form of the business
//   list), so whatever bytes a mark holds, nothing else reaches the screen as
//   a domain.
//
// THE EVIDENCE
//   The marker's record of one check, kept in the marker's vault, never on a
//   server. Its bytes are crypto's canonical record (kind "mark_evidence",
//   the fields under encodeMarkEvidence). On chain only a commitment:
//     evidence = the first 31 bytes of SHA3-256( utf8(tag) || salt(32) || record bytes ),
//                read as a little-endian unsigned integer (a field, like a name's key)
//   where tag is TAGS.MARK_EVIDENCE and the salt is 32 random bytes kept with
//   the record. The commitment shows the marker wrote that record before the
//   mark, not that the record is true. A kept record is checked for its shape
//   and its reads, never against the suffix list or the name lists: those
//   move, and a later copy must not make a kept record unreadable. The marking
//   rule is planMark's, run before the write.
//
// THE WORDS
//   Each check bit has one sentence; the label reads "Domain checked:
//   <domain>". The mark's words never say "verified", "trusted", "safe" or
//   "official" (business_mark.test.ts holds that).
// ---------------------------------------------------------------------------

import { TAGS, sha3_256, utf8, encodeRecord, type FactValue } from "@kalux/crypto";
import { BUSINESS_SECTORS } from "./business_list";
import { businessMatch } from "./business_names";
import { isAddress } from "./conversation";
import { type Name, isName } from "./names";
import { PRODUCT_NAME } from "./product";
import { reservedMatch } from "./reserved";
import { ICANN_SUFFIX_RULES, PRIVATE_SUFFIX_RULES } from "./public_suffix_list";
import { type Checked, type Problem, type Result, checked, fail, hasOnlyKeys, isRecord, ok } from "./result";
import { byteLength, cleanBlock, cleanLine, textProblems } from "./text";

// ---------------------------------------------------------------------------
// The token
// ---------------------------------------------------------------------------

/** The networks a token can name. */
export const MARK_NETWORKS = ["testnet", "mainnet"] as const;
export type MarkNetwork = (typeof MARK_NETWORKS)[number];
export const isMarkNetwork = (v: unknown): v is MarkNetwork => typeof v === "string" && (MARK_NETWORKS as readonly string[]).includes(v);

/** The start of every token line: the format and its version. */
export const MARK_TOKEN_PREFIX = "kalux-mark v1";
/** Where on a business's website the token file is read. */
export const MARK_FILE_PATH = "/.well-known/kalux.txt";
/** The label in front of the domain where the TXT record is read. */
export const MARK_DNS_LABEL = "_kalux";

export type MarkToken = { readonly network: MarkNetwork; readonly name: Name; readonly account: string };
export type MarkTokenFailure = "not_a_token" | "bad_network" | "bad_name" | "bad_account";

const TOKEN_SHAPE = /^kalux-mark v1 network=([^ ]*) name=([^ ]*) account=([^ ]*)$/;

/** The one token line for a network, name and account. Refuses an unknown network, a name that is not valid, or an address that is not one. */
export function markToken(network: unknown, name: unknown, account: unknown): Result<string, MarkTokenFailure> {
  if (!isMarkNetwork(network)) return fail("bad_network");
  if (!isName(name)) return fail("bad_name");
  if (!isAddress(account)) return fail("bad_account");
  return ok(`${MARK_TOKEN_PREFIX} network=${network} name=${name} account=${account}`);
}

/**
 * Reads one token line, exactly: the fields in their order, one space between, nothing before or
 * after, lower case. Whatever is not exactly the line `markToken` would write is refused.
 */
export function parseMarkToken(line: unknown): Result<MarkToken, MarkTokenFailure> {
  if (typeof line !== "string") return fail("not_a_token");
  const m = TOKEN_SHAPE.exec(line);
  if (!m) return fail("not_a_token");
  const [, network, name, account] = m as unknown as [string, string, string, string];
  const built = markToken(network, name, account);
  if (!built.ok) return built;
  if (built.value !== line) return fail("not_a_token");
  return ok({ network: network as MarkNetwork, name: name as Name, account });
}

// ---------------------------------------------------------------------------
// The domain
// ---------------------------------------------------------------------------

export const MIN_MARK_DOMAIN_BYTES = 4;
export const MAX_MARK_DOMAIN_BYTES = 253;
export const MAX_MARK_LABEL_BYTES = 63;

export type MarkDomain = string & { readonly __markDomain: unique symbol };
export type MarkDomainFailure =
  | "not_text"
  | "too_short"
  | "too_long"
  | "uppercase"
  | "bad_characters"
  | "one_label"
  | "empty_label"
  | "label_too_long"
  | "bad_hyphen"
  | "reserved_prefix"
  | "numeric_top";

const LABEL_CHARS = /^[a-z0-9-]+$/;

/** A domain as a mark stores it, or why not (the rule is at the top of this file). Never folds or decodes. */
export function parseMarkDomain(value: unknown): Result<MarkDomain, MarkDomainFailure> {
  if (typeof value !== "string") return fail("not_text");
  if (/[A-Z]/.test(value)) return fail("uppercase");
  if (!/^[a-z0-9.-]*$/.test(value)) return fail("bad_characters");
  if (value.length < MIN_MARK_DOMAIN_BYTES) return fail("too_short");
  if (value.length > MAX_MARK_DOMAIN_BYTES) return fail("too_long");
  const labels = value.split(".");
  if (labels.length < 2) return fail("one_label");
  for (const label of labels) {
    if (label.length === 0) return fail("empty_label");
    if (label.length > MAX_MARK_LABEL_BYTES) return fail("label_too_long");
    if (!LABEL_CHARS.test(label)) return fail("bad_characters");
    if (label.startsWith("-") || label.endsWith("-")) return fail("bad_hyphen");
    if (label.length >= 4 && label.slice(2, 4) === "--" && !(label.startsWith("xn--") && label.length > 4)) return fail("reserved_prefix");
  }
  if (/^[0-9]+$/.test(labels[labels.length - 1] as string)) return fail("numeric_top");
  return ok(value as MarkDomain);
}

/** The address the token file is read from. */
export const markFileUrl = (domain: MarkDomain): string => `https://${domain}${MARK_FILE_PATH}`;
/** The DNS name the TXT record is read from. */
export const markDnsName = (domain: MarkDomain): string => `${MARK_DNS_LABEL}.${domain}`;
/** The one redirect a marker follows: from the bare domain to its www address, same path. */
export const markWwwFileUrl = (domain: MarkDomain): string => `https://www.${domain}${MARK_FILE_PATH}`;

// ---------------------------------------------------------------------------
// The public suffix rule (D16)
// ---------------------------------------------------------------------------

export type SuffixSection = "icann" | "private";
/** The prevailing rule's suffix for a domain, and the section it is in (null: no rule matched, the default "*"). */
export type PublicSuffix = { readonly suffix: string; readonly labels: number; readonly section: SuffixSection | null };
export type SuffixRefusal = "unlisted_suffix" | "private_suffix" | "is_suffix" | "subdomain";

type SuffixIndex = {
  readonly plain: ReadonlyMap<string, SuffixSection>;
  readonly wildcard: ReadonlyMap<string, SuffixSection>;
  readonly exception: ReadonlyMap<string, SuffixSection>;
};
let suffixIndex: SuffixIndex | null = null;

/** Built on first use, so a page that never asks never reads the list. */
function suffixes(): SuffixIndex {
  if (suffixIndex) return suffixIndex;
  const plain = new Map<string, SuffixSection>();
  const wildcard = new Map<string, SuffixSection>();
  const exception = new Map<string, SuffixSection>();
  const add = (rules: string, section: SuffixSection) => {
    for (const rule of rules.split("\n")) {
      if (rule.startsWith("!")) exception.set(rule.slice(1), section);
      else if (rule.startsWith("*.")) wildcard.set(rule.slice(2), section);
      else plain.set(rule, section);
    }
  };
  add(ICANN_SUFFIX_RULES, "icann");
  add(PRIVATE_SUFFIX_RULES, "private");
  suffixIndex = { plain, wildcard, exception };
  return suffixIndex;
}

/** The public suffix of a domain by the list's algorithm, over both sections of the pinned copy. */
export function publicSuffix(domain: MarkDomain): PublicSuffix {
  const ix = suffixes();
  const labels = domain.split(".");
  const n = labels.length;
  let best: { labels: number; section: SuffixSection } | null = null;
  for (let i = 0; i < n; i++) {
    const s = labels.slice(i).join(".");
    const ex = ix.exception.get(s);
    if (ex) return { suffix: labels.slice(i + 1).join("."), labels: n - i - 1, section: ex };
    const plain = ix.plain.get(s);
    const wild = i + 1 < n ? ix.wildcard.get(labels.slice(i + 1).join(".")) : undefined;
    const hit = plain ?? wild;
    // Walking from the left, the first match is the longest; exceptions further right still win.
    if (hit && best === null) best = { labels: n - i, section: hit };
  }
  if (best) return { suffix: labels.slice(n - best.labels).join("."), labels: best.labels, section: best.section };
  return { suffix: labels[n - 1] as string, labels: 1, section: null };
}

/** Null when the domain is exactly a registrable domain under an ICANN-section suffix; else why not. */
export function suffixRefusal(domain: MarkDomain): SuffixRefusal | null {
  const { labels, section } = publicSuffix(domain);
  const n = domain.split(".").length;
  if (section === null) return "unlisted_suffix";
  if (section === "private") return "private_suffix";
  if (n <= labels) return "is_suffix";
  if (n > labels + 1) return "subdomain";
  return null;
}

// ---------------------------------------------------------------------------
// The checks a mark carries
// ---------------------------------------------------------------------------

/** The check bits the app knows. The program accepts any other bit too; the app shows no mark that holds one. */
export const MARK_CHECKS = { DOMAIN_FILE: 1, DOMAIN_DNS: 2, OFFICIAL_DOMAIN: 4, PUBLIC_REGISTER: 8 } as const;
export const MARK_KNOWN_CHECKS = 15;
const DOMAIN_BITS = MARK_CHECKS.DOMAIN_FILE | MARK_CHECKS.DOMAIN_DNS;

export type MarkChecksFailure = "not_u8" | "no_checks" | "official_without_domain_bit" | "domain_bit_without_domain" | "domain_without_domain_bit";

/**
 * The program's own rule for `checks` (kalux_marks_v1 `mark`): at least one bit; bit 4 needs bit 1
 * or 2; bits 1 and 2 need a domain; a domain needs bit 1 or 2. Unknown bits pass, as on chain.
 */
export function markChecksFailure(checks: unknown, hasDomain: boolean): MarkChecksFailure | null {
  if (typeof checks !== "number" || !Number.isInteger(checks) || checks < 0 || checks > 255) return "not_u8";
  if (checks === 0) return "no_checks";
  const domainBit = (checks & DOMAIN_BITS) !== 0;
  if ((checks & MARK_CHECKS.OFFICIAL_DOMAIN) !== 0 && !domainBit) return "official_without_domain_bit";
  if (domainBit && !hasDomain) return "domain_bit_without_domain";
  if (!domainBit && hasDomain) return "domain_without_domain_bit";
  return null;
}

/** True when every bit of `checks` is one the app has words for. */
export const markChecksKnown = (checks: number): boolean => Number.isInteger(checks) && checks > 0 && checks <= 255 && (checks & ~MARK_KNOWN_CHECKS) === 0;

// ---------------------------------------------------------------------------
// The marking rule a marker's page applies before any write (D16, D2 a)
// ---------------------------------------------------------------------------

export type MarkPlanInput = {
  readonly name: unknown;
  readonly account: unknown;
  /** The marker's own account. */
  readonly marker: unknown;
  readonly domain: unknown;
  readonly checks: unknown;
};
export type MarkPlan = { readonly name: Name; readonly account: string; readonly domain: MarkDomain; readonly checks: number };
export type MarkRefusal =
  | { readonly reason: "bad_name" | "bad_account" | "bad_marker" | "own_account" | "unknown_check" | "domain_bit_required" }
  | { readonly reason: "bad_checks"; readonly failure: MarkChecksFailure }
  | { readonly reason: "bad_domain"; readonly failure: MarkDomainFailure }
  | { readonly reason: SuffixRefusal }
  | { readonly reason: "app_word"; readonly on: "name" | "domain"; readonly word: string }
  | { readonly reason: "look_alike"; readonly on: "name" | "domain"; readonly entry: string; readonly allowedWithOfficial: boolean };

type FormIndex = ReadonlyMap<string, string>;
let formIndex: FormIndex | null = null;

/** Every form of the business list, to its organisation's line (sector and place). */
function organisationOf(): FormIndex {
  if (formIndex) return formIndex;
  const map = new Map<string, string>();
  for (const sector of BUSINESS_SECTORS)
    sector.organisations.forEach((line, i) => {
      for (const form of line.split(" ")) if (form.length > 0) map.set(form.replace(/^~/, ""), `${sector.key}:${i}`);
    });
  formIndex = map;
  return map;
}

/**
 * Whether a marker may mark `account`, under `name`, for `domain` with `checks`, by the marking
 * rule. The name's key is chain's to compute, from this name (never a key typed in). The first
 * refusal found is given; null domain or a mark with no domain bit is refused (D2 a).
 */
export function planMark(input: MarkPlanInput): Result<MarkPlan, MarkRefusal> {
  const { name, account, marker, domain, checks } = input;
  if (!isName(name)) return fail({ reason: "bad_name" });
  if (!isAddress(account)) return fail({ reason: "bad_account" });
  if (!isAddress(marker)) return fail({ reason: "bad_marker" });
  if (account === marker) return fail({ reason: "own_account" });
  const bits = markChecksFailure(checks, domain !== null && domain !== undefined && domain !== "");
  if (bits) return fail({ reason: "bad_checks", failure: bits });
  const c = checks as number;
  if (!markChecksKnown(c)) return fail({ reason: "unknown_check" });
  if ((c & DOMAIN_BITS) === 0) return fail({ reason: "domain_bit_required" });
  const parsed = parseMarkDomain(domain);
  if (!parsed.ok) return fail({ reason: "bad_domain", failure: parsed.reason });
  const suffix = suffixRefusal(parsed.value);
  if (suffix) return fail({ reason: suffix });

  const label = parsed.value.split(".")[0] as string;
  const orgs = organisationOf();
  const nameOrg = orgs.get(name);
  const labelOrg = orgs.get(label);
  const sameOrganisation = nameOrg !== undefined && nameOrg === labelOrg;
  // The app's own words ("kalux-official", "verified-by-kalux"): never under a mark. Exact forms on
  // one organisation's line are the business rule's alone ("truist" is "trust" with one letter more).
  if (!sameOrganisation) {
    const nameWord = reservedMatch(name);
    if (nameWord !== null) return fail({ reason: "app_word", on: "name", word: nameWord });
    const labelWord = reservedMatch(label);
    if (labelWord !== null) return fail({ reason: "app_word", on: "domain", word: labelWord });
  }
  const onName = businessMatch(name);
  const onDomain = businessMatch(label);
  // Forms of one line are the list's own whatever businessMatch says, so they never pass without the check.
  if (onName || onDomain || sameOrganisation) {
    if (!((c & MARK_CHECKS.OFFICIAL_DOMAIN) !== 0 && sameOrganisation)) {
      const hit = onName ? { on: "name" as const, entry: onName.entry } : onDomain ? { on: "domain" as const, entry: onDomain.entry } : { on: "name" as const, entry: name as string };
      return fail({ reason: "look_alike", on: hit.on, entry: hit.entry, allowedWithOfficial: sameOrganisation });
    }
  }
  return ok({ name, account, domain: parsed.value, checks: c });
}

// ---------------------------------------------------------------------------
// Reading what the business published
// ---------------------------------------------------------------------------

/** The most text a token file or one resolver's answer may hold. */
export const MAX_MARK_FILE_BYTES = 4096;
export const MAX_MARK_DNS_BYTES = 1024;

export type MarkReadFailure =
  | { readonly reason: "empty" | "too_long" | "missing" }
  | { readonly reason: "not_a_token_line"; readonly line: number };

/** The lines of a text: "\n" or "\r\n" between them, one line break allowed at the end. */
function linesOf(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function findToken(lines: readonly string[], expected: string): Result<number, MarkReadFailure> {
  let found = -1;
  for (let i = 0; i < lines.length; i++) {
    if (!parseMarkToken(lines[i]).ok) return fail({ reason: "not_a_token_line", line: i + 1 });
    if (lines[i] === expected && found < 0) found = i + 1;
  }
  return found > 0 ? ok(found) : fail({ reason: "missing" });
}

/**
 * The marker's check of a token file, as read: every line is a token line (an HTML page, a page
 * for any address or any other text is refused), and one of them is exactly `expected`. Gives the
 * line it is on, from 1.
 */
export function checkMarkFile(text: unknown, expected: string): Result<number, MarkReadFailure> {
  if (typeof text !== "string" || text.length === 0) return fail({ reason: "empty" });
  if (text.length > MAX_MARK_FILE_BYTES || byteLength(text) > MAX_MARK_FILE_BYTES) return fail({ reason: "too_long" });
  return findToken(linesOf(text), expected);
}

const DIG_LINE = /^"[^"\\]*"(?: "[^"\\]*")*$/;

/**
 * The records in what `dig +short TXT` printed: one record a line, each as one or more quoted
 * strings that join into one. Null for anything else (an escape, a stray character, an error).
 */
export function digRecords(output: string): string[] | null {
  const lines = linesOf(output);
  if (lines.length === 1 && lines[0] === "") return [];
  const records: string[] = [];
  for (const line of lines) {
    if (!DIG_LINE.test(line)) return null;
    records.push(line.slice(1, -1).split('" "').join(""));
  }
  return records;
}

/**
 * The marker's check of one resolver's answer for `_kalux.<domain>`, as `dig +short TXT` printed
 * it: every record is a token line, and one of them is exactly `expected`. Gives its place, from 1.
 */
export function checkMarkDns(output: unknown, expected: string): Result<number, MarkReadFailure> {
  if (typeof output !== "string") return fail({ reason: "empty" });
  if (output.length > MAX_MARK_DNS_BYTES) return fail({ reason: "too_long" });
  const records = digRecords(output);
  if (records === null) return fail({ reason: "not_a_token_line", line: 1 });
  if (records.length === 0) return fail({ reason: "empty" });
  return findToken(records, expected);
}

// ---------------------------------------------------------------------------
// The evidence record and its commitment
// ---------------------------------------------------------------------------

export const EVIDENCE_SALT_BYTES = 32;
export const EVIDENCE_COMMITMENT_BYTES = 31;
/** HTTP statuses a marker may record for the bare domain: 200, or a redirect to the www address. */
export const MARK_REDIRECT_STATUSES: readonly number[] = [301, 302, 307, 308];
export const MIN_MARK_RESOLVERS = 2;
export const MAX_MARK_RESOLVERS = 4;
const MAX_HEIGHT = 4294967295;
const RESOLVER_RULE = { maxBytes: 100, required: true, multiline: false } as const;
const REGISTER_RULE = { maxBytes: 2000, required: false, multiline: true } as const;
const CONTACT_RULE = { maxBytes: 500, required: false, multiline: true } as const;
const NOTES_RULE = { maxBytes: 3000, required: false, multiline: true } as const;

/** How the token file was read: the bare domain's address, its status, the one redirect to www if there was one, and the text as read. */
export type MarkFileRead = {
  readonly url: string;
  readonly status: number;
  readonly redirect: string | null;
  readonly redirectStatus: number | null;
  readonly text: string;
};
/** How the TXT record was read: the DNS name, and each resolver's answer as `dig +short TXT` printed it. */
export type MarkDnsRead = { readonly name: string; readonly answers: readonly { readonly resolver: string; readonly text: string }[] };

/**
 * The marker's record of one check (version 1). Kept in the marker's vault as this plain object;
 * it may hold personal data (a contact's name, a sole trader's register entry), so it is private.
 */
export type MarkEvidence = {
  readonly v: 1;
  readonly network: MarkNetwork;
  readonly name: Name;
  readonly account: string;
  readonly marker: string;
  readonly checks: number;
  /** The domain, or null for a mark with no domain bit. */
  readonly domain: MarkDomain | null;
  /** The block height the check was made at. */
  readonly height: number;
  /** Present exactly when bit 1 is set. */
  readonly file: MarkFileRead | null;
  /** Present exactly when bit 2 is set. */
  readonly dns: MarkDnsRead | null;
  /** The register entry found: required with bit 8, empty without it. */
  readonly register: string;
  /** The contact the business used. */
  readonly contact: string;
  readonly notes: string;
};

export type EvidenceField =
  | "record"
  | "network"
  | "name"
  | "account"
  | "marker"
  | "checks"
  | "domain"
  | "height"
  | "file"
  | "dns"
  | "register"
  | "contact"
  | "notes";

const problem = (field: EvidenceField, code: Problem["code"], message: string): Problem<EvidenceField> => ({ field, code, message });

function fileProblems(v: unknown, domain: MarkDomain, token: string): Problem<EvidenceField>[] {
  const bad = (message: string) => [problem("file", "bad_format", message)];
  if (!isRecord(v) || !hasOnlyKeys(v, ["url", "status", "redirect", "redirectStatus", "text"])) return bad("The file read is not in its shape.");
  if (v.url !== markFileUrl(domain)) return bad("The file was not read from the domain's own address.");
  if (v.status === 200) {
    if (v.redirect !== null || v.redirectStatus !== null) return bad("A file read with status 200 has no redirect.");
  } else if (typeof v.status === "number" && MARK_REDIRECT_STATUSES.includes(v.status)) {
    if (v.redirect !== markWwwFileUrl(domain)) return bad("The only redirect followed is to the www address, same path.");
    if (v.redirectStatus !== 200) return bad("The www address must answer with status 200.");
  } else return bad("The file must be read with status 200, or one redirect to www.");
  if (!checkMarkFile(v.text, token).ok) return bad("The file is not token lines holding this token.");
  return [];
}

function dnsProblems(v: unknown, domain: MarkDomain, token: string): Problem<EvidenceField>[] {
  const bad = (message: string) => [problem("dns", "bad_format", message)];
  if (!isRecord(v) || !hasOnlyKeys(v, ["name", "answers"])) return bad("The DNS read is not in its shape.");
  if (v.name !== markDnsName(domain)) return bad("The TXT record was not read at the domain's own name.");
  if (!Array.isArray(v.answers) || v.answers.length < MIN_MARK_RESOLVERS || v.answers.length > MAX_MARK_RESOLVERS)
    return bad(`The TXT record is read from ${MIN_MARK_RESOLVERS} to ${MAX_MARK_RESOLVERS} resolvers.`);
  const seen = new Set<string>();
  for (const a of v.answers as unknown[]) {
    if (!isRecord(a) || !hasOnlyKeys(a, ["resolver", "text"])) return bad("A resolver's answer is not in its shape.");
    if (textProblems("dns", "A resolver", a.resolver, RESOLVER_RULE).length > 0 || a.resolver !== cleanLine(a.resolver as string))
      return bad("A resolver is named in one short line, in its kept form.");
    // One resolver written in another case is still that resolver.
    const resolver = (a.resolver as string).toLowerCase();
    if (seen.has(resolver)) return bad("Each resolver is a different one.");
    seen.add(resolver);
    if (!checkMarkDns(a.text, token).ok) return bad("A resolver's answer is not token records holding this token.");
  }
  return [];
}

/**
 * A plain copy of plain data, each property read once: the record is checked and encoded from
 * this copy, so the bytes committed to are the values that were checked, whatever the object given
 * does when it is read again. Deeper than a record goes, or past the most resolvers, is left out.
 */
function plainCopy(value: unknown, depth = 0): unknown {
  if (depth > 4) return undefined;
  if (Array.isArray(value)) return (value as unknown[]).slice(0, MAX_MARK_RESOLVERS + 1).map((v) => plainCopy(v, depth + 1));
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  // defineProperty, so a key named "__proto__" stays a key and is refused as an unknown one.
  for (const key of Object.keys(value)) Object.defineProperty(out, key, { value: plainCopy(value[key], depth + 1), enumerable: true, writable: true, configurable: true });
  return out;
}

/**
 * Checks an evidence record, from the marker's form or read back from the vault. Every field is
 * checked, and the reads against the token the network, name and account make. What comes back is
 * a plain copy of what was checked, never the object given. The suffix rule and the name lists are
 * not asked here (they move; a kept record must stay readable): `planMark` holds the marking rule.
 */
export function checkMarkEvidence(value: unknown): Checked<MarkEvidence, EvidenceField> {
  const keys = ["v", "network", "name", "account", "marker", "checks", "domain", "height", "file", "dns", "register", "contact", "notes"];
  const e = plainCopy(value);
  if (!isRecord(e) || !hasOnlyKeys(e, keys) || e.v !== 1) return { ok: false, problems: [problem("record", "bad_format", "This is not a mark's evidence record.")] };
  const problems: Problem<EvidenceField>[] = [];
  if (!isMarkNetwork(e.network)) problems.push(problem("network", "not_in_list", "The network is testnet or mainnet."));
  if (!isName(e.name)) problems.push(problem("name", "bad_format", "The name is not a valid name."));
  if (!isAddress(e.account)) problems.push(problem("account", "bad_format", "The account is not an Aleo address."));
  if (!isAddress(e.marker)) problems.push(problem("marker", "bad_format", "The marker is not an Aleo address."));
  else if (e.marker === e.account) problems.push(problem("marker", "bad_format", "A marker never marks its own account."));
  if (typeof e.height !== "number" || !Number.isInteger(e.height) || e.height < 1 || e.height > MAX_HEIGHT)
    problems.push(problem("height", "out_of_range", "The height is a block height."));

  const domain = e.domain === null ? null : parseMarkDomain(e.domain);
  if (domain !== null && !domain.ok) problems.push(problem("domain", "bad_format", "The domain is not one a mark can hold."));
  const failure = markChecksFailure(e.checks, domain !== null);
  if (failure) problems.push(problem("checks", "bad_format", "The checks do not follow the program's rule."));
  const checks = typeof e.checks === "number" ? e.checks : 0;

  const token = markToken(e.network, e.name, e.account);
  const d = domain?.ok ? domain.value : null;
  if ((checks & MARK_CHECKS.DOMAIN_FILE) !== 0) {
    if (d && token.ok) problems.push(...fileProblems(e.file, d, token.value));
  } else if (e.file !== null) problems.push(problem("file", "bad_format", "A file read is kept only with the website check."));
  if ((checks & MARK_CHECKS.DOMAIN_DNS) !== 0) {
    if (d && token.ok) problems.push(...dnsProblems(e.dns, d, token.value));
  } else if (e.dns !== null) problems.push(problem("dns", "bad_format", "A DNS read is kept only with the DNS check."));

  problems.push(...textProblems("register", "The register entry", e.register, { ...REGISTER_RULE, required: (checks & MARK_CHECKS.PUBLIC_REGISTER) !== 0 }));
  if ((checks & MARK_CHECKS.PUBLIC_REGISTER) === 0 && e.register !== "") problems.push(problem("register", "bad_format", "A register entry is kept only with the register check."));
  problems.push(...textProblems("contact", "The contact", e.contact, CONTACT_RULE));
  problems.push(...textProblems("notes", "The notes", e.notes, NOTES_RULE));
  for (const field of ["register", "contact", "notes"] as const) {
    const t = e[field];
    if (typeof t === "string" && t !== cleanBlock(t)) problems.push(problem(field, "bad_format", "The text is not in its kept form."));
  }
  return checked(problems, () => e as unknown as MarkEvidence);
}

/**
 * The canonical bytes of an evidence record: crypto's canonical record, kind "mark_evidence".
 * Fields: network, name, account, marker, checks, height, domain ("" for none), register,
 * contact, notes; with bit 1, file_url, file_status, file_redirect ("" for none),
 * file_redirect_status (0 for none), file_text; with bit 2, dns_name, and for each resolver n
 * from 1, dns_resolver_n and dns_text_n. Text in NFC, integers as 64-bit. The bytes carry no
 * version of their own (`v` is not a field): a version 2 record takes a new tag or kind.
 */
export function encodeMarkEvidence(value: unknown): Result<Uint8Array, "bad_evidence"> {
  const c = checkMarkEvidence(value);
  if (!c.ok) return fail("bad_evidence");
  const e = c.value;
  const fields: Record<string, FactValue> = {
    network: e.network,
    name: e.name,
    account: e.account,
    marker: e.marker,
    checks: BigInt(e.checks),
    height: BigInt(e.height),
    domain: e.domain ?? "",
    register: e.register,
    contact: e.contact,
    notes: e.notes,
  };
  if (e.file) {
    fields.file_url = e.file.url;
    fields.file_status = BigInt(e.file.status);
    fields.file_redirect = e.file.redirect ?? "";
    fields.file_redirect_status = BigInt(e.file.redirectStatus ?? 0);
    fields.file_text = e.file.text;
  }
  if (e.dns) {
    fields.dns_name = e.dns.name;
    e.dns.answers.forEach((a, i) => {
      fields[`dns_resolver_${i + 1}`] = a.resolver;
      fields[`dns_text_${i + 1}`] = a.text;
    });
  }
  try {
    return ok(encodeRecord({ kind: "mark_evidence", fields }));
  } catch {
    return fail("bad_evidence");
  }
}

export type EvidenceCommitmentFailure = "bad_salt" | "bad_evidence" | "zero";

/**
 * The evidence commitment a mark carries on chain: the first 31 bytes of
 * SHA3-256(utf8(TAGS.MARK_EVIDENCE) || salt || record bytes), read little-endian. Below 2^248, so a
 * field. The salt is 32 random bytes the caller makes and keeps with the record. A commitment of 0
 * is refused, since the program refuses it (it cannot happen in practice).
 */
export function evidenceCommitment(salt: unknown, evidence: unknown): Result<bigint, EvidenceCommitmentFailure> {
  if (!(salt instanceof Uint8Array) || salt.length !== EVIDENCE_SALT_BYTES) return fail("bad_salt");
  const record = encodeMarkEvidence(evidence);
  if (!record.ok) return fail("bad_evidence");
  const tag = utf8(TAGS.MARK_EVIDENCE);
  const input = new Uint8Array(tag.length + salt.length + record.value.length);
  input.set(tag, 0);
  input.set(salt, tag.length);
  input.set(record.value, tag.length + salt.length);
  const digest = sha3_256(input);
  let value = 0n;
  for (let i = EVIDENCE_COMMITMENT_BYTES - 1; i >= 0; i--) value = (value << 8n) | BigInt(digest[i] as number);
  return value === 0n ? fail("zero") : ok(value);
}

// ---------------------------------------------------------------------------
// The words
// ---------------------------------------------------------------------------

const BY = `A marker named by the ${PRODUCT_NAME} admin`;

/** The sentence for each check bit the app knows. */
export const MARK_CHECK_SENTENCES: Readonly<Record<keyof typeof MARK_CHECKS, (domain: string) => string>> = {
  DOMAIN_FILE: (domain) => `${BY} checked that the website ${domain} names this account.`,
  DOMAIN_DNS: (domain) => `${BY} checked that the DNS of ${domain} names this account.`,
  OFFICIAL_DOMAIN: (domain) => `${BY} judged ${domain} to be the organisation's own domain.`,
  PUBLIC_REGISTER: () => `${BY} found a business with this name in a public business register.`,
};

/**
 * The domain a mark may be shown with: null for a mark with none, undefined for text the app never
 * shows as a domain. A mark's domain is whatever bytes its marker wrote, so it is read again here:
 * it must parse, pass the suffix rule, and its first label must match no reserved word of the app.
 * As in `planMark`, a first label that is an exact form of the business list is shown when the
 * official-domain check is set, though it sits near an app word ("truist").
 */
function shownDomain(domain: unknown, checks: number): MarkDomain | null | undefined {
  if (domain === null || domain === "") return null;
  const parsed = parseMarkDomain(domain);
  if (!parsed.ok || suffixRefusal(parsed.value) !== null) return undefined;
  const label = parsed.value.split(".")[0] as string;
  const listed = (checks & MARK_CHECKS.OFFICIAL_DOMAIN) !== 0 && organisationOf().has(label);
  if (!listed && reservedMatch(label) !== null) return undefined;
  return parsed.value;
}

/**
 * Each check of a mark as its sentence, in bit order. Null when the app shows no such mark: a bit
 * it has no words for, checks the program's rule refuses (a domain bit with no domain, a domain
 * with no domain bit, bit 4 alone), or a domain that is not one a mark can be shown with.
 */
export function markCheckSentences(checks: number, domain: string | null): string[] | null {
  if (!markChecksKnown(checks)) return null;
  const shown = shownDomain(domain, checks);
  if (shown === undefined || markChecksFailure(checks, shown !== null) !== null) return null;
  const out: string[] = [];
  for (const key of Object.keys(MARK_CHECKS) as (keyof typeof MARK_CHECKS)[])
    if ((checks & MARK_CHECKS[key]) !== 0) out.push(MARK_CHECK_SENTENCES[key](shown ?? ""));
  return out;
}

/** The small label a mark shows as: never a bare tick. Null when the app shows no mark for these checks. */
export function markLabel(checks: number, domain: string | null): { readonly line: string; readonly second: string | null } | null {
  if (markCheckSentences(checks, domain) === null) return null;
  if ((checks & DOMAIN_BITS) !== 0)
    return { line: `Domain checked: ${domain}`, second: (checks & MARK_CHECKS.OFFICIAL_DOMAIN) !== 0 ? "Judged the organisation's own domain" : null };
  if (checks === MARK_CHECKS.PUBLIC_REGISTER) return { line: "Found in a business register", second: null };
  return null;
}

/** What a mark does not mean: always in its panel. */
export const MARK_DOES_NOT_MEAN =
  "No one checked this business's work, prices, licences or staff, or that the person writing to you works there. " +
  "The mark covers one account: anyone who holds this account's wallet writes as this business.";
/** The line for a name the admin handed over, with no mark (D14): in the profile's panel, never as a label. */
export const MARK_ADMIN_KEPT = `The ${PRODUCT_NAME} admin kept this name for this account.`;
/** When a mark could not be read. Never "not checked". */
export const MARK_COULD_NOT_CHECK = "Could not check for a mark right now";
/** Beside the commands a viewer can run. */
export const MARK_LINE_GONE = "If the line is gone, the domain no longer says what it said when the mark was made.";
/** Beside the commands too: a marker reads the file at the www address when the bare domain sends it there. */
export const MARK_RUN_SECOND = "If the first command prints 301, 302, 307 or 308, run the second.";

export type MarkCheckCommands = { readonly file: string; readonly fileWww: string; readonly dns: string };

const curlFile = (url: string): string => `curl --proto '=https' -sS -w '\\n%{http_code} %{url_effective} %{redirect_url}\\n' ${url}`;

/**
 * The commands to check a domain's token by hand, in the order shown: the file at the bare domain,
 * the file at its www address (the one redirect a marker follows), and the TXT record. Each file
 * command follows no redirect, takes HTTPS only, and prints the status, the address read and where
 * a redirect points. The same commands a marker runs; give `resolver` to ask one resolver. Null
 * for anything that is not a mark's domain: the text goes into a command line, so nothing else may.
 */
export function markCheckCommands(domain: unknown, resolver?: string): MarkCheckCommands | null {
  const parsed = parseMarkDomain(domain);
  if (!parsed.ok) return null;
  const at = resolver && /^[a-z0-9.:-]+$/i.test(resolver) ? ` @${resolver}` : "";
  return {
    file: curlFile(markFileUrl(parsed.value)),
    fileWww: curlFile(markWwwFileUrl(parsed.value)),
    dns: `dig +short TXT ${markDnsName(parsed.value)}${at}`,
  };
}
