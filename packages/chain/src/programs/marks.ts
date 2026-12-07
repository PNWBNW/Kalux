// The marks program: business marks (its section in programs/README.md). Its functions (from the
// function table), an input builder per function, the codec of a mark's domain, readers of one
// mark and one marker, and `markStanding`, the one rule every page uses to decide whether a mark
// shows.
//
// A mark is a public statement by a marker (an account the admin adds) that, at one block, it
// checked some facts about the business account that holds a name, or for which the admin keeps
// it. The program stores it under the name's key; the holder accepts it on chain. Expiry, a name
// changing hands and a retired marker all happen with no write to `marks`, so whether a mark shows
// is decided here, from the mark, the names program, the markers and the latest height.
//
// The words a mark shows with (one sentence per check, the label "Domain checked: <domain>") and
// the domain rule (lowercase ASCII, the public suffix rule, no app word) are core's
// (business_mark.ts). This file packs and unpacks the domain's bytes and leaves every judgement of
// what they say to core.

import { MARK_CHECKS, MARK_KNOWN_CHECKS, MAX_MARK_DOMAIN_BYTES, MIN_MARK_DOMAIN_BYTES, markCheckSentences, markChecksFailure, markLabel, parseMarkDomain } from "@kalux/core";
import { isAddress } from "../address";
import type { Explorer, ReadFailure, ReadOptions } from "../explorer";
import { CHUNK_LIMIT, FIELD_MODULUS } from "../field";
import { FUNCTIONS } from "../function_table";
import { packBytes, unpackBytes } from "../packing";
import { MARKS_PROGRAM, NAMES_PROGRAM } from "../program_names";
import { ChainError, type Ok, type Result, fail, ok } from "../result";
import type { AleoValue } from "../value";
import {
  type BadValue,
  type Call,
  type ChainContext,
  type MappingSpec,
  type ReaderResult,
  addressIn,
  badInput,
  badValue,
  exactStruct,
  fieldArray,
  fieldsIn,
  isWhole,
  lit,
  numberIn,
  readMapping,
  smallIn,
} from "./binding";
import { ZERO_ADDRESS } from "./letters";
import { keyLiteral, nameKey } from "./name_key";
import { BLOCKS_PER_DAY, type NameInfo, decodeNameInfo } from "./names";

/** A mark lasts 1 to 400 days of 28,800 blocks. */
export const MARK_MAX_DAYS = 400;
/** The fields a domain is packed into: 279 bytes of room for at most 253. */
export const MARK_DOMAIN_FIELDS = 9;
/** A marker's `void_from` while it is trusted: the largest u32. */
export const MARKER_TRUSTED = 0xffff_ffff;

/** Every function of the marks program, from the function table. All take public inputs. */
export const MARKS_FUNCTIONS = FUNCTIONS[MARKS_PROGRAM];

export type MarksFunction = keyof typeof MARKS_FUNCTIONS;
export type MarksCall = Call<typeof MARKS_PROGRAM, MarksFunction>;

/** The marks program's mappings, key and value types as the program declares them. */
export const MARKS_MAPPINGS = {
  marks: { key: "field", value: "Mark" },
  markers: { key: "address", value: "Marker" },
} as const satisfies Record<string, MappingSpec>;

/** The program's structs: each member's name and Leo type, in the order the program declares them. */
export const MARK_STRUCT = {
  holder: "address",
  by: "address",
  checks: "u8",
  domain_len: "u16",
  domain: `[field; ${MARK_DOMAIN_FIELDS}]`,
  evidence: "field",
  marked_at: "u32",
  expires_at: "u32",
  accepted_at: "u32",
  ended_at: "u32",
  ended_by: "address",
} as const;
export const MARKER_STRUCT = { added_at: "u32", void_from: "u32" } as const;

const MARK_MEMBERS = Object.keys(MARK_STRUCT) as (keyof typeof MARK_STRUCT)[];
const MARKER_MEMBERS = Object.keys(MARKER_STRUCT) as (keyof typeof MARKER_STRUCT)[];
const DOMAIN_BITS = MARK_CHECKS.DOMAIN_FILE | MARK_CHECKS.DOMAIN_DNS;

// The domain

/** A domain as the program holds it: its length in bytes (0 for none) and 9 fields. */
export type MarkDomainFields = { readonly length: number; readonly fields: readonly bigint[] };

export type MarkDomainPackFailure = "bad_domain";
export type MarkDomainUnpackFailure = "bad_domain_length" | "bad_domain_packing" | "nonzero_past_length" | "not_ascii";

/**
 * A domain packed for the program: core's domain rule (`parseMarkDomain`: lowercase ASCII, 4 to
 * 253 bytes, labels) and then the packed-bytes rule into 9 fields. Null is a mark with no domain:
 * length 0, every field 0. Refuses anything core would not take as a mark's domain. The public
 * suffix rule and the name lists are the marker page's (core's `planMark`), not this codec's.
 */
export function packMarkDomain(domain: string | null): Result<MarkDomainFields, MarkDomainPackFailure> {
  if (domain === null) return ok({ length: 0, fields: Array<bigint>(MARK_DOMAIN_FIELDS).fill(0n) });
  const parsed = parseMarkDomain(domain);
  if (!parsed.ok) return fail("bad_domain");
  const packed = packBytes(Uint8Array.from(parsed.value, (c) => c.charCodeAt(0)), MARK_DOMAIN_FIELDS);
  if (!packed.ok) return fail("bad_domain");
  return ok({ length: packed.value.length, fields: packed.value.fields });
}

/**
 * The domain a mark holds, back as text: null for length 0 with every field 0; otherwise exactly
 * the bytes packing makes (no field of 2^248 or more, nothing past the length) and each byte ASCII.
 * The text is not judged here: whether it may be shown as a domain is core's (`markCheckSentences`).
 */
export function unpackMarkDomain(length: number, fields: readonly bigint[]): Result<string | null, MarkDomainUnpackFailure> {
  if (fields.length !== MARK_DOMAIN_FIELDS || !isWhole(length, 0, MARK_DOMAIN_FIELDS * 31)) return fail("bad_domain_length");
  if (length === 0) return fields.every((f) => f === 0n) ? ok(null) : fail("nonzero_past_length");
  const bytes = unpackBytes(fields, length);
  if (!bytes.ok) return fail(bytes.reason === "nonzero_padding" || bytes.reason === "bytes_past_length" ? "nonzero_past_length" : "bad_domain_packing");
  let text = "";
  for (const b of bytes.value) {
    if (b === 0 || b >= 0x80) return fail("not_ascii");
    text += String.fromCharCode(b);
  }
  return ok(text);
}

// Builders

export type MarksInputFailure =
  | "bad_name"
  | "bad_key"
  | "bad_address"
  | "zero_address"
  | "own_account"
  | "bad_checks"
  | "bad_domain"
  | "bad_evidence"
  | "bad_days"
  | "bad_void_from"
  | "bad_mark"
  | "not_acceptable";

const call = (fn: MarksFunction, inputs: string[]): MarksCall => ({ program: MARKS_PROGRAM, function: fn, inputs });

const addressInput = (account: string): Result<string, MarksInputFailure> =>
  !isAddress(account) ? fail("bad_address") : account === ZERO_ADDRESS ? fail("zero_address") : ok(account);

/** `add_marker(marker)`, the admin's. Refuses the zero address. On chain only: a call that is not the admin's own; an address `markers` already holds, trusted or retired. */
export function addMarkerInputs(marker: string): Result<MarksCall, MarksInputFailure> {
  const m = addressInput(marker);
  return m.ok ? ok(call("add_marker", [m.value])) : m;
}

/**
 * `retire_marker(marker, void_from)`, the admin's: every mark and end the marker made at or after
 * `voidFrom` stops counting. A whole number up to 2^32 - 2: the largest u32 means "trusted", which
 * the program can never set again. Refuses the zero address, which is never added. On chain only:
 * a call that is not the admin's own; a marker never added; `voidFrom` not below the stored one, or above the current height.
 */
export function retireMarkerInputs(marker: string, voidFrom: number): Result<MarksCall, MarksInputFailure> {
  const m = addressInput(marker);
  if (!m.ok) return m;
  if (!isWhole(voidFrom, 0, MARKER_TRUSTED - 1)) return fail("bad_void_from");
  return ok(call("retire_marker", [m.value, lit("u32", voidFrom)]));
}

export type MarkRequest = {
  /** The business's name, as its token names it. The key is computed here, never typed in. */
  readonly name: string;
  /** The account the mark is for: the token's account. */
  readonly account: string;
  /** The marker's own account, the signer. The program refuses a mark for it. */
  readonly marker: string;
  readonly checks: number;
  /** The domain, or null for a mark with no domain bit. */
  readonly domain: string | null;
  /** The evidence commitment (core's `evidenceCommitment`). */
  readonly evidence: bigint;
  /** 1 to 400. */
  readonly days: number;
};

/**
 * `mark(key, account, checks, domain_len, domain, evidence, days)`. Refuses everything the program
 * refuses in its circuit: the account is the marker's own, the zero address or not an address; a
 * marker that is the zero address (never added, so the program would refuse it in finalize); a
 * name that is not valid (its key is computed here from the name, so a key is never typed in);
 * checks that break the program's rule (core's `markChecksFailure`: at least one bit, bit 4 only
 * with bit 1 or 2, a domain exactly with bit 1 or 2); evidence 0 or not a field; days outside 1
 * to 400. A domain must be one core takes (`parseMarkDomain`), stricter than the program, which
 * checks only its length and the fields past it. Unknown bits pass, as on chain; the marker page
 * (core's `planMark`) refuses them, and the app shows no mark holding one. On chain only: a signer
 * that is not a trusted marker; the key held by another account or as a person's name, or held by
 * nobody and not kept for this account; the account a person's; a mark that still stands for
 * another trusted marker, unless the signer is the admin.
 */
export function markInputs(request: MarkRequest): Result<MarksCall, MarksInputFailure> {
  const { name, account, marker, checks, domain, evidence, days } = request;
  const key = typeof name === "string" ? nameKey(name) : fail("not_a_name" as const);
  if (!key.ok) return fail("bad_name");
  const a = addressInput(account);
  if (!a.ok) return a;
  const m = addressInput(marker);
  if (!m.ok) return m;
  if (account === marker) return fail("own_account");
  if (domain !== null && typeof domain !== "string") return fail("bad_domain");
  if (markChecksFailure(checks, domain !== null) !== null) return fail("bad_checks");
  const d = packMarkDomain(domain);
  if (!d.ok) return d;
  if (typeof evidence !== "bigint" || evidence <= 0n || evidence >= FIELD_MODULUS) return fail("bad_evidence");
  if (!isWhole(days, 1, MARK_MAX_DAYS)) return fail("bad_days");
  return ok(
    call("mark", [lit("field", key.value), account, lit("u8", checks), lit("u16", d.value.length), fieldArray(d.value.fields), lit("field", evidence), lit("u16", days)]),
  );
}

/**
 * `unmark(key)`: by the name, or by a key the marker already holds (from its evidence record).
 * On chain only: a signer that is not a trusted marker; no mark for the key; one already ended by
 * an end that counts; another trusted marker's mark, unless the signer is the admin.
 */
export function unmarkInputs(nameOrKey: string | bigint): Result<MarksCall, MarksInputFailure> {
  if (typeof nameOrKey === "bigint") {
    const k = keyLiteral(nameOrKey);
    return k.ok ? ok(call("unmark", [k.value])) : fail("bad_key");
  }
  const key = typeof nameOrKey === "string" ? nameKey(nameOrKey) : fail("not_a_name" as const);
  return key.ok ? ok(call("unmark", [lit("field", key.value)])) : fail("bad_name");
}

/**
 * `accept_mark(checks, domain_len, domain, evidence)`: the holder accepts the mark it read, and
 * only that one. The inputs are the mark's own, exactly as `readMark` decoded it, the domain's
 * length and fields as stored (never packed again), so the program's on-chain check that each
 * equals the stored mark passes only for the mark the holder was shown. A mark replaced in
 * between makes the accept fail. Refuses a value that is not a mark this reader decoded
 * (`bad_mark`), and a mark already accepted or ended by anyone, an end that does not count
 * included, as the program does (`not_acceptable`). On chain only: the signer holds no name, or not
 * a business name; no mark for its key; the mark's holder is another account; any of the four
 * differs from the stored mark; expired (that needs the height).
 */
export function acceptMarkInputs(mark: ChainMark): Result<MarksCall, MarksInputFailure> {
  if (typeof mark !== "object" || mark === null) return fail("bad_mark");
  const { checks, domainLength, domainFields, evidence } = mark;
  if (!isWhole(checks, 1, 255) || !isWhole(domainLength, 0, 0xffff)) return fail("bad_mark");
  if (!Array.isArray(domainFields) || domainFields.length !== MARK_DOMAIN_FIELDS || domainFields.some((f) => typeof f !== "bigint" || f < 0n || f >= FIELD_MODULUS)) return fail("bad_mark");
  if (typeof evidence !== "bigint" || evidence <= 0n || evidence >= FIELD_MODULUS) return fail("bad_mark");
  const { acceptedAt, endedBy } = mark;
  if (!isWhole(acceptedAt, 0, 0xffff_ffff) || (endedBy !== null && typeof endedBy !== "string")) return fail("bad_mark");
  if (acceptedAt !== 0 || endedBy !== null) return fail("not_acceptable");
  return ok(call("accept_mark", [lit("u8", checks), lit("u16", domainLength), fieldArray(domainFields), lit("field", evidence)]));
}

/** `drop_mark()`: the holder ends the mark on the name it holds now. On chain only: no name; no mark for its key; another account's mark; already ended by an end that counts. */
export function dropMarkInputs(): MarksCall {
  return call("drop_mark", []);
}

// Reading

/** A mark as the program stores it, decoded. `endedBy` is null while it stands (the zero address on chain). */
export type ChainMark = {
  readonly holder: string;
  readonly by: string;
  readonly checks: number;
  /** The domain's length in bytes and its 9 fields, exactly as stored: `acceptMarkInputs` sends them back. */
  readonly domainLength: number;
  readonly domainFields: readonly bigint[];
  readonly evidence: bigint;
  readonly markedAt: number;
  /** Expired from this height on. */
  readonly expiresAt: number;
  /** 0 until the holder accepts it. */
  readonly acceptedAt: number;
  /** 0 while it stands. */
  readonly endedAt: number;
  readonly endedBy: string | null;
};

/** A marker's entry: when the admin added it, and from which height its marks and ends are void (`MARKER_TRUSTED` while trusted). */
export type ChainMarker = { readonly account: string; readonly addedAt: number; readonly voidFrom: number };

/**
 * A `Mark` value, strictly: every member there and of its type, and nothing the program could not
 * have written. The program's own rules: the holder neither the zero address nor the marker; the
 * checks by its rule, with a domain length of 0 exactly when no domain bit is set, else 4 to 253;
 * every field past the length's fields 0; evidence not 0; the life a whole number of 1 to 400 days
 * of 28,800 blocks; an accept, if any, from the mark's height and before its end; an end height
 * exactly when someone ended it, never before the mark or its accept. The domain's bytes inside
 * its fields are not judged here (the program does not check them): `markStanding` does.
 */
export function decodeMarkValue(value: AleoValue): Result<ChainMark, string> {
  const s = exactStruct(value, MARK_MEMBERS);
  if (!s.ok) return s;
  const m = s.value;
  const t = MARK_STRUCT;
  const holder = addressIn(m.holder);
  const by = addressIn(m.by);
  const endedByRaw = addressIn(m.ended_by);
  const checks = smallIn(m.checks, t.checks);
  const domainLength = smallIn(m.domain_len, t.domain_len);
  const domainFields = fieldsIn(m.domain, MARK_DOMAIN_FIELDS);
  const evidence = numberIn(m.evidence, t.evidence);
  const [markedAt, expiresAt, acceptedAt, endedAt] = [smallIn(m.marked_at, t.marked_at), smallIn(m.expires_at, t.expires_at), smallIn(m.accepted_at, t.accepted_at), smallIn(m.ended_at, t.ended_at)];
  if (holder === null || by === null || endedByRaw === null || checks === null || domainLength === null || domainFields === null || evidence === null) return fail("wrong_type");
  if (markedAt === null || expiresAt === null || acceptedAt === null || endedAt === null) return fail("wrong_type");
  if (holder === ZERO_ADDRESS || by === ZERO_ADDRESS || holder === by) return fail("bad_accounts");
  const domainBit = (checks & DOMAIN_BITS) !== 0;
  if (markChecksFailure(checks, domainLength > 0) !== null) return fail("bad_checks");
  if (domainBit && (domainLength < MIN_MARK_DOMAIN_BYTES || domainLength > MAX_MARK_DOMAIN_BYTES)) return fail("bad_domain_length");
  const used = Math.ceil(domainLength / 31);
  for (let i = used; i < MARK_DOMAIN_FIELDS; i++) if (domainFields[i] !== 0n) return fail("bad_domain_length");
  if (evidence === 0n) return fail("bad_evidence");
  const life = expiresAt - markedAt;
  if (life <= 0 || life % BLOCKS_PER_DAY !== 0 || life / BLOCKS_PER_DAY > MARK_MAX_DAYS) return fail("bad_heights");
  if (acceptedAt !== 0 && (acceptedAt < markedAt || acceptedAt >= expiresAt)) return fail("bad_heights");
  const endedBy = endedByRaw === ZERO_ADDRESS ? null : endedByRaw;
  if (endedBy === null ? endedAt !== 0 : endedAt < markedAt || endedAt < acceptedAt) return fail("bad_heights");
  return ok({ holder, by, checks, domainLength, domainFields, evidence, markedAt, expiresAt, acceptedAt, endedAt, endedBy });
}

/** A `Marker` value, strictly: the two heights and nothing else. */
export function decodeMarkerValue(value: AleoValue): Result<{ addedAt: number; voidFrom: number }, string> {
  const s = exactStruct(value, MARKER_MEMBERS);
  if (!s.ok) return s;
  const addedAt = smallIn(s.value.added_at, MARKER_STRUCT.added_at);
  const voidFrom = smallIn(s.value.void_from, MARKER_STRUCT.void_from);
  if (addedAt === null || voidFrom === null) return fail("wrong_type");
  return ok({ addedAt, voidFrom });
}

/** The mark under a name's key, or null when the key has none. */
export async function readMark(context: ChainContext, name: string, options?: ReadOptions): Promise<ReaderResult<ChainMark | null, "bad_name">> {
  const key = typeof name === "string" ? nameKey(name) : fail("not_a_name" as const);
  if (!key.ok) return badInput("bad_name");
  return readMapping(context, MARKS_PROGRAM, "marks", ok(lit("field", key.value)), decodeMarkValue, options);
}

/** The mark under a key the caller already holds (an account's own, from `readNameOf`). */
export function readMarkByKey(context: ChainContext, key: bigint, options?: ReadOptions): Promise<ReaderResult<ChainMark | null, "bad_key">> {
  return readMapping(context, MARKS_PROGRAM, "marks", keyLiteral(key), decodeMarkValue, options);
}

/** A marker's entry, or null when the admin never added the account. */
export async function readMarker(context: ChainContext, account: string, options?: ReadOptions): Promise<ReaderResult<ChainMarker | null, "bad_address">> {
  const r = await readMapping(context, MARKS_PROGRAM, "markers", isAddress(account) ? ok(account) : fail("bad_address" as const), decodeMarkerValue, options);
  if (!r.ok) return r;
  return ok(r.value === null ? null : { account, ...r.value });
}

// Whether a mark shows

/** The names program's word on the mark's key: `owner_of[key]` and `info[key].kind`, null where unset. */
export type MarkName = { readonly owner: string | null; readonly kind: "business" | "person" | null };

/**
 * The six inputs of the design's rule (business-mark.md, section 4). For `marker` and `ender`,
 * null is "not in `markers`" and undefined "not read": a mark is never shown on a guess.
 */
export type MarkStandingInput = {
  /** `marks[key]`, or null when the key has none. */
  readonly mark: ChainMark | null;
  /** The name's owner and kind, read by the same key. */
  readonly name: MarkName;
  /** `markers[mark.by]`. */
  readonly marker: ChainMarker | null | undefined;
  /** `markers[mark.endedBy]`, needed only when someone other than the holder ended the mark. */
  readonly ender: ChainMarker | null | undefined;
  /** The latest block height. */
  readonly height: number;
  /** The account the page is showing: a posting's or listing's poster, an answering account, a hello's `from`. */
  readonly shown: string;
};

/** Why a mark is not shown, by the rule that hides it. */
export type MarkHidden =
  | { readonly shown: false; readonly rule: 1; readonly reason: "no_mark" | "not_accepted" }
  | { readonly shown: false; readonly rule: 2; readonly reason: "ended"; readonly endedBy: "holder" | "marker" }
  | { readonly shown: false; readonly rule: 2; readonly reason: "expired" }
  | { readonly shown: false; readonly rule: 3; readonly reason: "not_the_holder" | "name_not_held" | "not_a_business" }
  | { readonly shown: false; readonly rule: 4; readonly reason: "marker_not_read" | "marker_unknown" | "marker_void" }
  | { readonly shown: false; readonly rule: 5; readonly reason: "unknown_check" | "bad_domain" }
  | { readonly shown: false; readonly rule: 6; readonly reason: "ender_not_read" };

export type MarkShown = {
  readonly shown: true;
  readonly mark: ChainMark;
  /** The domain as stored, or null for a mark with none. */
  readonly domain: string | null;
  /** One sentence per check, in bit order (core's). */
  readonly sentences: readonly string[];
  /** The label: "Domain checked: <domain>", or "Found in a business register" (core's). */
  readonly label: { readonly line: string; readonly second: string | null };
  /** True when the mark has an end that rule 6 ignores: made by a marker the admin voided at or before it. */
  readonly endIgnored: boolean;
};

export type MarkStanding = MarkShown | MarkHidden;

type HiddenParts = MarkHidden extends infer H ? (H extends MarkHidden ? Omit<H, "shown"> : never) : never;
const hidden = (h: HiddenParts): MarkHidden => ({ shown: false, ...h }) as MarkHidden;

/**
 * Whether a page shows a mark, by the six rules of the design (business-mark.md, section 4), checked
 * in order, the first that fails giving the reason:
 *
 *   1. there is a mark, and its holder accepted it (`no_mark`, `not_accepted`);
 *   2. it has not ended, or rule 6 ignores its end (`ended`, saying whether the holder or a marker
 *      ended it); and the height is below `expires_at` (`expired`);
 *   3. the shown account, the mark's holder and `owner_of[key]` are one account (`not_the_holder`,
 *      `name_not_held`), and `info[key]` is a business name (`not_a_business`);
 *   4. the marker that made it was trusted at `marked_at`: `markers[by].void_from` is above it
 *      (`marker_void`; `marker_unknown` when the marker is not in `markers`, `marker_not_read`
 *      when its entry was not given);
 *   5. every check bit is one the app has words for (`unknown_check`), and the domain is exactly as
 *      packing makes it, ASCII, and one core would show (`bad_domain`: core's domain rule, the
 *      public suffix rule, no app word);
 *   6. an end by anyone but the holder is ignored when `markers[ended_by].void_from` is at or below
 *      `ended_at`; an end by the holder always counts; an ender not in `markers` counts, as the
 *      program's `no_end_counts` reads it (`ender_not_read` when its entry was needed and not
 *      given). Rule 6 never hides a mark by itself: it decides whether rule 2's `ended` applies.
 *
 * Pure: no read, no clock. The latest height and every entry are the caller's. Throws ChainError
 * only for a height that is not a block height, which is the calling code's mistake.
 */
export function markStanding(input: MarkStandingInput): MarkStanding {
  const { mark, name, marker, ender, height, shown } = input;
  if (!isWhole(height, 0, 0xffff_ffff)) throw new ChainError("bad_option", "markStanding needs the latest block height");
  // Rule 1.
  if (mark === null) return hidden({ rule: 1, reason: "no_mark" });
  if (mark.acceptedAt === 0) return hidden({ rule: 1, reason: "not_accepted" });
  // Rules 2 and 6.
  let endIgnored = false;
  if (mark.endedBy !== null) {
    if (mark.endedBy === mark.holder) return hidden({ rule: 2, reason: "ended", endedBy: "holder" });
    if (ender === undefined || (ender !== null && ender.account !== mark.endedBy)) return hidden({ rule: 6, reason: "ender_not_read" });
    if (ender === null || ender.voidFrom > mark.endedAt) return hidden({ rule: 2, reason: "ended", endedBy: "marker" });
    endIgnored = true;
  }
  if (height >= mark.expiresAt) return hidden({ rule: 2, reason: "expired" });
  // Rule 3.
  if (shown !== mark.holder) return hidden({ rule: 3, reason: "not_the_holder" });
  if (name.owner !== mark.holder) return hidden({ rule: 3, reason: "name_not_held" });
  if (name.kind !== "business") return hidden({ rule: 3, reason: "not_a_business" });
  // Rule 4.
  if (marker === undefined || (marker !== null && marker.account !== mark.by)) return hidden({ rule: 4, reason: "marker_not_read" });
  if (marker === null) return hidden({ rule: 4, reason: "marker_unknown" });
  if (marker.voidFrom <= mark.markedAt) return hidden({ rule: 4, reason: "marker_void" });
  // Rule 5.
  if ((mark.checks & ~MARK_KNOWN_CHECKS) !== 0) return hidden({ rule: 5, reason: "unknown_check" });
  const domain = unpackMarkDomain(mark.domainLength, mark.domainFields);
  if (!domain.ok) return hidden({ rule: 5, reason: "bad_domain" });
  const sentences = markCheckSentences(mark.checks, domain.value);
  const label = markLabel(mark.checks, domain.value);
  if (sentences === null || label === null) return hidden({ rule: 5, reason: "bad_domain" });
  return { shown: true, mark, domain: domain.value, sentences, label, endIgnored };
}

/** Options for `readMarkStanding`: the height to judge at (read from the chain when not given). */
export type MarkStandingOptions = ReadOptions & { readonly height?: number };

async function heightFor(explorer: Explorer, options: MarkStandingOptions): Promise<Ok<number> | ReadFailure | BadValue> {
  if (options.height !== undefined) return isWhole(options.height, 0, 0xffff_ffff) ? ok(options.height) : badValue("bad_height");
  return explorer.latestHeight(options.signal ? { signal: options.signal } : {});
}

/**
 * Reads everything `markStanding` needs for one name key and one shown account, and judges it:
 * `marks[key]`; then, when there is a mark, `owner_of[key]`, `info[key]`, `markers[by]`,
 * `markers[ended_by]` when someone other than the holder ended it, and the latest height (unless
 * given). Any read that fails fails the whole answer: a page then says it could not check for a
 * mark (core's `MARK_COULD_NOT_CHECK`), never that there is none. Give the name, or a key the
 * caller already holds.
 */
export async function readMarkStanding(
  context: ChainContext,
  nameOrKey: string | bigint,
  shown: string,
  options: MarkStandingOptions = {},
): Promise<ReaderResult<MarkStanding, "bad_name" | "bad_key" | "bad_address">> {
  if (!isAddress(shown)) return badInput("bad_address");
  let key: bigint;
  if (typeof nameOrKey === "bigint") {
    if (nameOrKey <= 0n || nameOrKey >= CHUNK_LIMIT) return badInput("bad_key");
    key = nameOrKey;
  } else {
    const k = typeof nameOrKey === "string" ? nameKey(nameOrKey) : fail("not_a_name" as const);
    if (!k.ok) return badInput("bad_name");
    key = k.value;
  }
  const read: ReadOptions = { ...(options.signal ? { signal: options.signal } : {}), ...(options.fresh ? { fresh: options.fresh } : {}) };
  const keyText: Result<string, never> = ok(lit("field", key));
  const mark = await readMapping<ChainMark, never>(context, MARKS_PROGRAM, "marks", keyText, decodeMarkValue, read);
  if (!mark.ok) return mark;
  const height = await heightFor(context.explorer, options);
  if (!height.ok) return height;
  if (mark.value === null) return ok(markStanding({ mark: null, name: { owner: null, kind: null }, marker: undefined, ender: undefined, height: height.value, shown }));
  const m = mark.value;
  const needsEnder = m.endedBy !== null && m.endedBy !== m.holder;
  const [owner, info, marker, ender] = await Promise.all([
    readMapping<string, never>(context, NAMES_PROGRAM, "owner_of", keyText, (v) => {
      const a = addressIn(v);
      return a === null ? fail("not_an_address") : ok(a);
    }, read),
    readMapping<NameInfo, never>(context, NAMES_PROGRAM, "info", keyText, decodeNameInfo, read),
    readMarker(context, m.by, read),
    needsEnder && m.endedBy !== null ? readMarker(context, m.endedBy, read) : Promise.resolve(ok(undefined)),
  ] as const);
  if (!owner.ok) return owner;
  if (!info.ok) return info;
  if (!marker.ok) return marker;
  if (!ender.ok) return ender;
  return ok(
    markStanding({
      mark: m,
      name: { owner: owner.value, kind: info.value?.kind ?? null },
      marker: marker.value,
      ender: ender.value,
      height: height.value,
      shown,
    }),
  );
}
