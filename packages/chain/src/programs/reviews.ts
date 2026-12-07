// The reviews program: job offers, the ticket an accepted offer gives the customer, and the
// public reviews written with it (its section in programs/README.md). Its functions (from the
// function table), an input builder per function, decoders for its five records, and readers of
// one review, a business's reviews a page at a time, the count and the offer fee setting.
//
// What is and is not public, as the program does it:
//   - `offer` takes only private inputs, and its on-chain code takes none. `accept` publishes one
//     height (`valid_until`). The customer's account is never an input of on-chain code and never
//     stored, and nothing is kept per offer or per customer.
//   - A review is public under its job id: the business account, the heights, the revision, the
//     status, the stars, the tags and the words. So is the business's reply. A per-business index
//     (`business_count`, `business_at`) lets a page find them.
//
// Three functions spend a record: `accept` a JobOffer, `review` a ReviewTicket, `revise` and
// `withdraw` an Authored. Their builders take the record as the wallet's record reader lists it
// (`ListedRecord`, the members of the wallet's ShieldRecord) and put it in its place among the
// inputs unchanged; the wallet sends only its plaintext, with a private fee.
//
// Nothing here computes an offer id or a job id: both are hashes the program computes in its
// circuit, and each side reads them from its records.

import { isAddress } from "../address";
import type { Explorer, ReadFailure, ReadOptions } from "../explorer";
import { structKey } from "../explorer_paths";
import { CHUNK_LIMIT, FIELD_BYTES, FIELD_MODULUS, bigintToBytesLE, bytesToBigintLE } from "../field";
import { FUNCTIONS } from "../function_table";
import { fieldsToLookupId, lookupIdToFields } from "../lookup_id";
import { type ListSource, type Page, type PageEntry, type PageFailure, readPage } from "../paged_list";
import { REVIEWS_PROGRAM } from "../program_names";
import { programId } from "../program_table";
import { type Fail, type Ok, type Result, fail, ok } from "../result";
import { type AleoValue, parseValue } from "../value";
import {
  type BadValue,
  type Call,
  type ChainContext,
  type MappingSpec,
  type NotDeployed,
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
  programIdIn,
  readMapping,
  smallIn,
} from "./binding";
import { ZERO_ADDRESS } from "./letters";
import { packedInput } from "./packed_struct";

/** A review's status, and a reply's: shown; withdrawn by its author (a reply: hidden with its review); removed by the admin. */
export const REVIEW_SHOWN = 1;
export const REVIEW_WITHDRAWN = 2;
export const REVIEW_REMOVED = 3;
/** A review can be written up to this many blocks after the offer's deadline (365 days of 28,800 blocks). */
export const REVIEW_WINDOW = 10_512_000;
/** The latest deadline an offer may carry, so that the deadline plus the window fits a u32. */
export const REVIEW_MAX_ACCEPT_BY = 0xffff_ffff - REVIEW_WINDOW;
/** The words of a review or a reply: 32 fields of 31 bytes. */
export const REVIEWS_TEXT_FIELDS = 32;
export const REVIEWS_TEXT_BYTES = REVIEWS_TEXT_FIELDS * FIELD_BYTES;
/** How many times a review can be revised. */
export const REVIEW_MAX_REVISIONS = 1;
export const MIN_REVIEW_STARS = 1;
export const MAX_REVIEW_STARS = 5;
/** The key of `settings`. */
export const SETTING_OFFER_FEE = 0;
/** A job offer's nonce: 31 bytes, one field. */
export const OFFER_NONCE_BYTES = FIELD_BYTES;
/** The salt the customer's app makes for one acceptance: 31 bytes, one field. */
export const ACCEPT_SALT_BYTES = FIELD_BYTES;
/** A job offer's `about`: 32 bytes, two fields. */
export const OFFER_ABOUT_BYTES = 32;
const U32_MAX = 0xffff_ffff;
const U64_MAX = (1n << 64n) - 1n;

/** Every function of the reviews program, from the function table. */
export const REVIEWS_FUNCTIONS = FUNCTIONS[REVIEWS_PROGRAM];

export type ReviewsFunction = keyof typeof REVIEWS_FUNCTIONS;

/**
 * A record as the wallet's record reader lists it: the members of the wallet's ShieldRecord. A
 * builder of a function that spends a record takes it in this form and puts it among the inputs
 * as it was given; the wallet checks it again and sends only its plaintext.
 */
export type ListedRecord = {
  readonly programName: string;
  readonly recordName: string;
  readonly recordPlaintext: string;
  readonly spent?: boolean;
  readonly status?: string;
};

/** A call of the reviews program. One that spends a record carries it, as listed, at its place among the inputs. */
export type ReviewsCall = Omit<Call<typeof REVIEWS_PROGRAM, ReviewsFunction>, "inputs"> & { readonly inputs: readonly (string | ListedRecord)[] };

/** The reviews program's mappings, key and value types as the program declares them. */
export const REVIEWS_MAPPINGS = {
  reviews: { key: "field", value: "Review" },
  texts: { key: "field", value: "Text" },
  replies: { key: "field", value: "Reply" },
  business_count: { key: "address", value: "u32" },
  business_at: { key: "Slot", value: "field" },
  settings: { key: "u8", value: "u64" },
} as const satisfies Record<string, MappingSpec>;

/** The program's structs: each member's name and Leo type, in the order the program declares them. */
export const REVIEW_STRUCT = { business: "address", reviewed_at: "u32", updated_at: "u32", revision: "u8", status: "u8", stars: "u8", tags: "u8" } as const;
export const REVIEW_TEXT_STRUCT = { length: "u16", words: `[field; ${REVIEWS_TEXT_FIELDS}]` } as const;
export const REVIEW_REPLY_STRUCT = { revision: "u8", replied_at: "u32", status: "u8", length: "u16", words: `[field; ${REVIEWS_TEXT_FIELDS}]` } as const;
export const REVIEW_SLOT_STRUCT = { business: "address", index: "u32" } as const;
/** What the two ids are hashes of, in the program's circuit. Listed so the contract test holds them; nothing here hashes them. */
export const OFFER_SEED_STRUCT = { tag: "field", nonce: "field", to: "address", business: "address" } as const;
export const JOB_SEED_STRUCT = { tag: "field", offer_id: "field", salt: "field" } as const;

/** The program's records: each member's name and Leo type, in order. The decoders read their shapes from here. */
export const JOB_OFFER_FIELDS = { owner: "address", business: "address", offer_id: "field", accept_by: "u32", about: "[field; 2]" } as const;
export const OFFER_COPY_FIELDS = { owner: "address", to: "address", offer_id: "field", accept_by: "u32", about: "[field; 2]" } as const;
export const REVIEW_TICKET_FIELDS = { owner: "address", business: "address", offer_id: "field", job: "field", accept_by: "u32" } as const;
export const JOB_ACCEPTED_FIELDS = { owner: "address", offer_id: "field", job: "field" } as const;
export const AUTHORED_FIELDS = { owner: "address", job: "field", revision: "u8" } as const;

/** The records by name, as the program calls them. */
export const REVIEWS_RECORDS = {
  JobOffer: JOB_OFFER_FIELDS,
  OfferCopy: OFFER_COPY_FIELDS,
  ReviewTicket: REVIEW_TICKET_FIELDS,
  JobAccepted: JOB_ACCEPTED_FIELDS,
  Authored: AUTHORED_FIELDS,
} as const;

export type ReviewsRecordName = keyof typeof REVIEWS_RECORDS;

const REVIEW_MEMBERS = Object.keys(REVIEW_STRUCT) as (keyof typeof REVIEW_STRUCT)[];
const TEXT_MEMBERS = Object.keys(REVIEW_TEXT_STRUCT) as (keyof typeof REVIEW_TEXT_STRUCT)[];
const REPLY_MEMBERS = Object.keys(REVIEW_REPLY_STRUCT) as (keyof typeof REVIEW_REPLY_STRUCT)[];

/** A field the program can hold: 0 to the modulus less one. A job id is any such field. */
export const isReviewField = (v: unknown): v is bigint => typeof v === "bigint" && v >= 0n && v < FIELD_MODULUS;

/** A key of the per-business index: `{business: aleo1...,index: 0u32}`. Null for a bad address or index. */
export function reviewSlotText(business: string, index: number): string | null {
  if (!isAddress(business) || !isWhole(index, 0, U32_MAX)) return null;
  return structKey([
    ["business", { type: "address", value: business }],
    ["index", { type: "u32", value: BigInt(index) }],
  ]);
}

// Records

export type RecordFailure =
  /** Not a record's plaintext, or not one of this program's records as listed. */
  | "not_a_record"
  /** The listing names another program. */
  | "other_program"
  /** Another record of this program, or one this program does not have. */
  | "other_record"
  /** A member missing, extra or out of order. */
  | "wrong_members"
  /** A member of another type, or one marked public or with no visibility. */
  | "wrong_type"
  | "bad_address"
  /** A deadline above the most `offer` accepts. */
  | "bad_accept_by"
  /** An `about` that is not 32 bytes packed as the app packs them. */
  | "bad_about"
  /** An offer or ticket whose customer is the business itself, or the zero address: `offer` refuses both. */
  | "to_self"
  | "bad_revision";

export type JobOfferRecord = { readonly owner: string; readonly business: string; readonly offerId: bigint; readonly acceptBy: number; readonly about: Uint8Array };
export type OfferCopyRecord = { readonly owner: string; readonly to: string; readonly offerId: bigint; readonly acceptBy: number; readonly about: Uint8Array };
export type ReviewTicketRecord = { readonly owner: string; readonly business: string; readonly offerId: bigint; readonly job: bigint; readonly acceptBy: number };
export type JobAcceptedRecord = { readonly owner: string; readonly offerId: bigint; readonly job: bigint };
export type AuthoredRecord = { readonly owner: string; readonly job: bigint; readonly revision: 0 | 1 };

/** Every data member of a record is private, as Shield writes it; a member with no visibility is not a record's. */
const PRIVATE = ["private"] as const;

/**
 * The data members of one record of this program, strictly, as the wallet's checkRecordText takes
 * them. `raw` is the plaintext, or the record as listed (`recordName`, `recordPlaintext`, and
 * `programName` when given, which must be this program's id). The members run: `owner`, the
 * record's other members in the program's order, then `_nonce` (a public group) and, when there,
 * `_version` (a public u8) after it, and nothing else. Every data member is private; the decoders
 * check that member by member. `_nonce` or `_version` anywhere else is not a record.
 */
function recordMembers(raw: unknown, name: ReviewsRecordName): Result<Map<string, AleoValue>, RecordFailure> {
  let text: unknown = raw;
  if (typeof raw === "object" && raw !== null) {
    const listed = raw as { programName?: unknown; recordName?: unknown; recordPlaintext?: unknown };
    if (listed.programName !== undefined && listed.programName !== programId(REVIEWS_PROGRAM)) return fail("other_program");
    if (listed.recordName !== name) return fail("other_record");
    text = listed.recordPlaintext;
  }
  if (typeof text !== "string") return fail("not_a_record");
  const parsed = parseValue(text);
  if (!parsed.ok || parsed.value.kind !== "struct") return fail("not_a_record");
  const all = [...parsed.value.members];
  let last = all.pop();
  if (last !== undefined && last[0] === "_version") {
    const version = last[1];
    if (version.kind !== "literal" || version.literal.type !== "u8" || version.visibility !== "public") return fail("not_a_record");
    last = all.pop();
  }
  if (last === undefined || last[0] !== "_nonce") return fail("not_a_record");
  const nonce = last[1];
  if (nonce.kind !== "literal" || nonce.literal.type !== "group" || nonce.visibility !== "public") return fail("not_a_record");
  if (all.some(([n]) => n === "_nonce" || n === "_version")) return fail("not_a_record");
  const expected = Object.keys(REVIEWS_RECORDS[name]);
  if (all.length !== expected.length || !expected.every((n, i) => all[i]![0] === n)) return fail("wrong_members");
  return ok(new Map(all));
}

const accountIn = (v: AleoValue | undefined): string | null => {
  const a = addressIn(v, PRIVATE);
  return a !== null && isAddress(a) ? a : null;
};

/** An `accept_by` the program could have put in a record: a u32 no later than REVIEW_MAX_ACCEPT_BY. */
function acceptByIn(v: AleoValue | undefined): Result<number, RecordFailure> {
  const n = smallIn(v, "u32", PRIVATE);
  if (n === null) return fail("wrong_type");
  return n <= REVIEW_MAX_ACCEPT_BY ? ok(n) : fail("bad_accept_by");
}

function aboutIn(v: AleoValue | undefined): Result<Uint8Array, RecordFailure> {
  const fields = fieldsIn(v, 2, PRIVATE);
  if (fields === null) return fail("wrong_type");
  const bytes = fieldsToLookupId(fields);
  return bytes.ok ? ok(bytes.value) : fail("bad_about");
}

/**
 * The customer's JobOffer. Refuses, beyond the shape: an owner that is the business or the zero
 * address (`offer` refuses both), a deadline above the most `offer` accepts, and an `about` that
 * is not 32 bytes as the app packs them (one field of 31 bytes, then one byte): the app ties an
 * offer to its conversation by `about`, and an offer it cannot tie is no offer to it.
 */
export function decodeJobOfferRecord(raw: unknown): Result<JobOfferRecord, RecordFailure> {
  const m = recordMembers(raw, "JobOffer");
  if (!m.ok) return m;
  const owner = accountIn(m.value.get("owner"));
  const business = accountIn(m.value.get("business"));
  const offerId = numberIn(m.value.get("offer_id"), "field", PRIVATE);
  if (owner === null || business === null) return fail(addressIn(m.value.get("owner"), PRIVATE) === null || addressIn(m.value.get("business"), PRIVATE) === null ? "wrong_type" : "bad_address");
  if (offerId === null) return fail("wrong_type");
  const acceptBy = acceptByIn(m.value.get("accept_by"));
  if (!acceptBy.ok) return acceptBy;
  const about = aboutIn(m.value.get("about"));
  if (!about.ok) return about;
  if (owner === business || owner === ZERO_ADDRESS) return fail("to_self");
  return ok({ owner, business, offerId, acceptBy: acceptBy.value, about: about.value });
}

/** The business's OfferCopy. As the JobOffer: `to` is the customer, never the owner or the zero address. */
export function decodeOfferCopyRecord(raw: unknown): Result<OfferCopyRecord, RecordFailure> {
  const m = recordMembers(raw, "OfferCopy");
  if (!m.ok) return m;
  const owner = accountIn(m.value.get("owner"));
  const to = accountIn(m.value.get("to"));
  const offerId = numberIn(m.value.get("offer_id"), "field", PRIVATE);
  if (owner === null || to === null) return fail(addressIn(m.value.get("owner"), PRIVATE) === null || addressIn(m.value.get("to"), PRIVATE) === null ? "wrong_type" : "bad_address");
  if (offerId === null) return fail("wrong_type");
  const acceptBy = acceptByIn(m.value.get("accept_by"));
  if (!acceptBy.ok) return acceptBy;
  const about = aboutIn(m.value.get("about"));
  if (!about.ok) return about;
  if (owner === to || to === ZERO_ADDRESS) return fail("to_self");
  return ok({ owner, to, offerId, acceptBy: acceptBy.value, about: about.value });
}

/** The customer's ReviewTicket. Refuses an owner that is the business, and a deadline above the most `offer` accepts. */
export function decodeReviewTicketRecord(raw: unknown): Result<ReviewTicketRecord, RecordFailure> {
  const m = recordMembers(raw, "ReviewTicket");
  if (!m.ok) return m;
  const owner = accountIn(m.value.get("owner"));
  const business = accountIn(m.value.get("business"));
  const offerId = numberIn(m.value.get("offer_id"), "field", PRIVATE);
  const job = numberIn(m.value.get("job"), "field", PRIVATE);
  if (owner === null || business === null) return fail(addressIn(m.value.get("owner"), PRIVATE) === null || addressIn(m.value.get("business"), PRIVATE) === null ? "wrong_type" : "bad_address");
  if (offerId === null || job === null) return fail("wrong_type");
  const acceptBy = acceptByIn(m.value.get("accept_by"));
  if (!acceptBy.ok) return acceptBy;
  if (owner === business) return fail("to_self");
  return ok({ owner, business, offerId, job, acceptBy: acceptBy.value });
}

/** The business's JobAccepted: how it learns which job id its accepted offer got. */
export function decodeJobAcceptedRecord(raw: unknown): Result<JobAcceptedRecord, RecordFailure> {
  const m = recordMembers(raw, "JobAccepted");
  if (!m.ok) return m;
  const owner = accountIn(m.value.get("owner"));
  const offerId = numberIn(m.value.get("offer_id"), "field", PRIVATE);
  const job = numberIn(m.value.get("job"), "field", PRIVATE);
  if (owner === null) return fail(addressIn(m.value.get("owner"), PRIVATE) === null ? "wrong_type" : "bad_address");
  if (offerId === null || job === null) return fail("wrong_type");
  return ok({ owner, offerId, job });
}

/** The author's Authored. Refuses a revision other than 0 or 1, the only two the program writes. */
export function decodeAuthoredRecord(raw: unknown): Result<AuthoredRecord, RecordFailure> {
  const m = recordMembers(raw, "Authored");
  if (!m.ok) return m;
  const owner = accountIn(m.value.get("owner"));
  const job = numberIn(m.value.get("job"), "field", PRIVATE);
  const revision = smallIn(m.value.get("revision"), "u8", PRIVATE);
  if (owner === null) return fail(addressIn(m.value.get("owner"), PRIVATE) === null ? "wrong_type" : "bad_address");
  if (job === null || revision === null) return fail("wrong_type");
  if (revision !== 0 && revision !== 1) return fail("bad_revision");
  return ok({ owner, job, revision });
}

// Builders

export type ReviewsInputFailure =
  | RecordFailure
  /** A record input that is not an object as the wallet lists one (a plaintext alone cannot be spent). */
  | "not_listed"
  /** A record the wallet's listing does not mark unspent: `spent` other than absent or false, or `status` other than absent or "unspent". */
  | "spent"
  | "zero_address"
  | "bad_nonce"
  | "bad_salt"
  | "bad_valid_until"
  /** `valid_until` past the offer's deadline: the circuit refuses it. */
  | "past_accept_by"
  /** `valid_until` past the deadline plus REVIEW_WINDOW: the circuit refuses it. */
  | "past_review_window"
  | "bad_stars"
  | "bad_tags"
  | "text_too_short"
  | "text_too_long"
  | "bad_text"
  /** An Authored of revision 1: the review was revised once already. */
  | "already_revised"
  | "bad_job"
  | "bad_fee";

const call = (fn: ReviewsFunction, inputs: (string | ListedRecord)[]): ReviewsCall => ({ program: REVIEWS_PROGRAM, function: fn, inputs });

/** 31 bytes, not all zero, read as one field (little-endian): a nonce or a salt. */
function oneField(bytes: unknown): bigint | null {
  if (!(bytes instanceof Uint8Array) || bytes.length !== FIELD_BYTES) return null;
  const n = bytesToBigintLE(bytes);
  return n === 0n ? null : n;
}

/** The words as the program's `Text`: 0 (or 1 for a reply) to 992 bytes, packed into 32 fields. */
function textInput(words: unknown, min: 0 | 1): Result<string, "text_too_short" | "text_too_long" | "bad_text"> {
  if (!(words instanceof Uint8Array)) return fail("bad_text");
  const p = packedInput(words, { fields: REVIEWS_TEXT_FIELDS, min, max: REVIEWS_TEXT_BYTES });
  if (p.ok) return p;
  return fail(p.reason === "too_short" ? "text_too_short" : p.reason === "too_long" ? "text_too_long" : "bad_text");
}

/** A record as listed, as a builder takes it: an object with the three members as text, marked unspent as the wallet requires. Its contents are checked by `decode`. */
function listed<T>(record: unknown, decode: (raw: unknown) => Result<T, RecordFailure>): Result<{ readonly given: ListedRecord; readonly value: T }, ReviewsInputFailure> {
  if (typeof record !== "object" || record === null || Array.isArray(record)) return fail("not_listed");
  const r = record as Partial<ListedRecord>;
  if (typeof r.programName !== "string" || typeof r.recordName !== "string" || typeof r.recordPlaintext !== "string") return fail("not_listed");
  const decoded = decode(record);
  if (!decoded.ok) return decoded;
  // As the wallet's checkRecordInput: only `spent` absent or false, with `status` absent or the
  // text "unspent" in any letter case, is unspent; any other mark is taken as spent.
  const { spent, status } = record as { spent?: unknown; status?: unknown };
  const unspent = (spent === undefined || spent === false) && (status === undefined || (typeof status === "string" && status.toLowerCase() === "unspent"));
  if (!unspent) return fail("spent");
  return ok({ given: record as ListedRecord, value: decoded.value });
}

export type OfferRequest = {
  /** The business's own account: the one that signs, which the program sets as the offer's business. */
  readonly business: string;
  /** The customer's account. */
  readonly to: string;
  /** 31 random bytes, not all zero, kept in the business's vault before Shield is asked. */
  readonly nonce: Uint8Array;
  /** The last height the offer can be accepted at. */
  readonly acceptBy: number;
  /** 32 bytes tying the offer to its conversation. */
  readonly about: Uint8Array;
};

/**
 * `offer(to, nonce, accept_by, about)`, every input private. Refuses an address that is not one,
 * `to` the zero address or the business itself, a nonce that is not 31 bytes or is all zeros (so
 * the field is from 1 to 2^248 - 1, as the circuit checks), a deadline that is not a u32 or is
 * above REVIEW_MAX_ACCEPT_BY, and an `about` that is not 32 bytes. The deadline the app picks (a
 * whole day, 7, 14 or 30 days ahead) is core's rule, not the program's. On chain only: the offer
 * fee setting not 0. A program in the middle is refused by the circuit; the wallet always calls
 * directly.
 */
export function offerInputs(request: OfferRequest): Result<ReviewsCall, ReviewsInputFailure> {
  const { business, to, nonce, acceptBy, about } = request;
  if (!isAddress(business) || !isAddress(to)) return fail("bad_address");
  if (to === ZERO_ADDRESS) return fail("zero_address");
  if (to === business) return fail("to_self");
  const n = oneField(nonce);
  if (n === null) return fail("bad_nonce");
  if (!isWhole(acceptBy, 0, REVIEW_MAX_ACCEPT_BY)) return fail("bad_accept_by");
  if (!(about instanceof Uint8Array) || about.length !== OFFER_ABOUT_BYTES) return fail("bad_about");
  const aboutFields = lookupIdToFields(about);
  if (!aboutFields.ok) return fail("bad_about");
  return ok(call("offer", [to, lit("field", n), lit("u32", acceptBy), fieldArray(aboutFields.value)]));
}

/**
 * `accept(offer, salt, valid_until)`: spends the customer's JobOffer. `offer` is the record as
 * the wallet listed it (`spendableRecords`), passed on unchanged. `salt` is 31 random bytes the
 * customer's app makes for this acceptance (not all zero; the program takes any field, and this
 * binding sends one from 1 to 2^248 - 1). `validUntil` is the last block the acceptance may land
 * in, public, and must be no later than the offer's deadline (the circuit's check, made here
 * from the record). On chain only: the height past `valid_until`. The network refuses a record
 * that is spent or not the signer's.
 */
export function acceptInputs(offer: ListedRecord, salt: Uint8Array, validUntil: number): Result<ReviewsCall, ReviewsInputFailure> {
  const o = listed(offer, decodeJobOfferRecord);
  if (!o.ok) return o;
  const s = oneField(salt);
  if (s === null) return fail("bad_salt");
  if (!isWhole(validUntil, 0, U32_MAX)) return fail("bad_valid_until");
  if (validUntil > o.value.value.acceptBy) return fail("past_accept_by");
  return ok(call("accept", [o.value.given, lit("field", s), lit("u32", validUntil)]));
}

export type ReviewWords = {
  /** 1 to 5. */
  readonly stars: number;
  /** One byte of tags (core's `tagsToByte`); the program does not check the bits. */
  readonly tags: number;
  /** The words as core packs them (`packReviewWords`): 0 to 992 bytes, none for a rating alone. */
  readonly words: Uint8Array;
};

function reviewParts(review: ReviewWords): Result<[string, string, string], ReviewsInputFailure> {
  if (typeof review !== "object" || review === null) return fail("bad_stars");
  if (!isWhole(review.stars, MIN_REVIEW_STARS, MAX_REVIEW_STARS)) return fail("bad_stars");
  if (!isWhole(review.tags, 0, 255)) return fail("bad_tags");
  const text = textInput(review.words, 0);
  if (!text.ok) return text;
  return ok([lit("u8", review.stars), lit("u8", review.tags), text.value]);
}

/**
 * `review(ticket, stars, tags, text, valid_until)`: spends the ticket. Refuses stars outside 1 to
 * 5, tags that are not a byte, words over 992 bytes, and a `validUntil` that is not a u32 or is
 * past the ticket's deadline plus REVIEW_WINDOW (the circuit's check, made here from the record).
 * On chain only: the height past `valid_until`, a review of this job already there (shown,
 * withdrawn or removed), and a business account that is not a business's in the names program.
 */
export function reviewInputs(ticket: ListedRecord, review: ReviewWords & { readonly validUntil: number }): Result<ReviewsCall, ReviewsInputFailure> {
  const t = listed(ticket, decodeReviewTicketRecord);
  if (!t.ok) return t;
  const parts = reviewParts(review);
  if (!parts.ok) return parts;
  if (!isWhole(review.validUntil, 0, U32_MAX)) return fail("bad_valid_until");
  if (review.validUntil > t.value.value.acceptBy + REVIEW_WINDOW) return fail("past_review_window");
  return ok(call("review", [t.value.given, ...parts.value, lit("u32", review.validUntil)]));
}

/**
 * `revise(authored, stars, tags, text)`: spends the author's record. As `review` for the words,
 * and refuses an Authored of revision 1 (`already_revised`): the circuit allows one revision. On
 * chain only: the review not shown (withdrawn or removed) or revised already.
 */
export function reviseInputs(authored: ListedRecord, review: ReviewWords): Result<ReviewsCall, ReviewsInputFailure> {
  const a = listed(authored, decodeAuthoredRecord);
  if (!a.ok) return a;
  if (a.value.value.revision >= REVIEW_MAX_REVISIONS) return fail("already_revised");
  const parts = reviewParts(review);
  if (!parts.ok) return parts;
  return ok(call("revise", [a.value.given, ...parts.value]));
}

/** `withdraw(authored)`: spends the author's record. On chain only: the review not shown (withdrawn or removed already). */
export function withdrawReviewInputs(authored: ListedRecord): Result<ReviewsCall, ReviewsInputFailure> {
  const a = listed(authored, decodeAuthoredRecord);
  if (!a.ok) return a;
  return ok(call("withdraw", [a.value.given]));
}

/**
 * `reply(job, text)`, public. Refuses a job id that is not a field, and words of 0 or over 992
 * bytes. On chain only: no review of the job, a review not shown, a signer that is not the
 * review's business, a reply to this revision already there (shown or removed by the admin).
 */
export function replyInputs(job: bigint, words: Uint8Array): Result<ReviewsCall, ReviewsInputFailure> {
  if (!isReviewField(job)) return fail("bad_job");
  const text = textInput(words, 1);
  if (!text.ok) return text;
  return ok(call("reply", [lit("field", job), text.value]));
}

/** `remove(job)`, the admin's. On chain only: a call that is not the admin's own, no review, one already removed. */
export function removeReviewInputs(job: bigint): Result<ReviewsCall, ReviewsInputFailure> {
  return isReviewField(job) ? ok(call("remove", [lit("field", job)])) : fail("bad_job");
}

/** `remove_reply(job)`, the admin's. On chain only: a call that is not the admin's own, no reply, one already removed. */
export function removeReplyInputs(job: bigint): Result<ReviewsCall, ReviewsInputFailure> {
  return isReviewField(job) ? ok(call("remove_reply", [lit("field", job)])) : fail("bad_job");
}

/** `set_offer_fee(fee)`, the admin's: any u64. Anything but 0 stops new offers. */
export function setOfferFeeInputs(fee: bigint | number): Result<ReviewsCall, ReviewsInputFailure> {
  const n = typeof fee === "number" ? (Number.isSafeInteger(fee) ? BigInt(fee) : -1n) : fee;
  return typeof n === "bigint" && n >= 0n && n <= U64_MAX ? ok(call("set_offer_fee", [lit("u64", n)])) : fail("bad_fee");
}

// Reading

export type ReviewState = "shown" | "withdrawn" | "removed";
export type ReplyState = "shown" | "hidden" | "removed";

/** Words as stored: the first `length` bytes. */
export type StoredWords = {
  readonly bytes: Uint8Array;
  /**
   * The program checks a text's length and nothing more, so a review or reply can carry bytes past
   * its length (public all the same). True when it does: a page shows `bytes` only, and this app
   * never writes such words.
   */
  readonly padded: boolean;
};

export type ChainReviewReply = {
  /** The review's revision this reply answers. */
  readonly revision: 0 | 1;
  readonly repliedAt: number;
  readonly state: ReplyState;
  /** The reply's words (core's `readReplyWords`); none once hidden or removed. */
  readonly words: StoredWords;
};

export type ChainReview = {
  readonly job: bigint;
  /** The business account the job was with. */
  readonly business: string;
  readonly reviewedAt: number;
  readonly updatedAt: number;
  readonly revision: 0 | 1;
  readonly state: ReviewState;
  /** 1 to 5 while shown; 0 once withdrawn or removed. */
  readonly stars: number;
  /** One byte of tags (core's `tagsFromByte`); 0 once withdrawn or removed. */
  readonly tags: number;
  /** The review's words (core's `readReviewWords`); none for a rating alone, and none once withdrawn or removed. */
  readonly words: StoredWords;
  readonly reply: ChainReviewReply | null;
};

const REVIEW_STATES: Readonly<Record<number, ReviewState>> = { [REVIEW_SHOWN]: "shown", [REVIEW_WITHDRAWN]: "withdrawn", [REVIEW_REMOVED]: "removed" };
const REPLY_STATES: Readonly<Record<number, ReplyState>> = { [REVIEW_SHOWN]: "shown", [REVIEW_WITHDRAWN]: "hidden", [REVIEW_REMOVED]: "removed" };

/**
 * The first `length` bytes of 32 packed fields. Each field the length reaches must be below
 * 2^248 (31 bytes); anything past the length is reported as `padded`, not refused, since the
 * program stores it as given.
 */
function storedWords(length: number, words: readonly bigint[]): Result<StoredWords, string> {
  if (length > REVIEWS_TEXT_BYTES) return fail("bad_length");
  const used = Math.ceil(length / FIELD_BYTES);
  const out = new Uint8Array(length);
  let padded = false;
  for (let i = 0; i < words.length; i++) {
    const f = words[i]!;
    if (i >= used) {
      if (f !== 0n) padded = true;
      continue;
    }
    if (f >= CHUNK_LIMIT) return fail("field_out_of_range");
    const chunk = bigintToBytesLE(f, FIELD_BYTES)!;
    const take = Math.min(FIELD_BYTES, length - i * FIELD_BYTES);
    out.set(chunk.subarray(0, take), i * FIELD_BYTES);
    if (chunk.subarray(take).some((b) => b !== 0)) padded = true;
  }
  return ok({ bytes: out, padded });
}

const cleared = (length: number, words: readonly bigint[]) => length === 0 && words.every((f) => f === 0n);

type ReviewParts = Pick<ChainReview, "business" | "reviewedAt" | "updatedAt" | "revision" | "state" | "stars" | "tags">;

/**
 * A `Review` value, strictly: every member there and of its type, a business account, a status
 * the program sets, a revision of 0 or 1, heights in order (a review never revised and still
 * shown has the two heights equal), stars 1 to 5 while shown, and stars and tags 0 once withdrawn
 * or removed.
 */
export function decodeReviewValue(value: AleoValue): Result<ReviewParts, string> {
  const s = exactStruct(value, REVIEW_MEMBERS);
  if (!s.ok) return s;
  const m = s.value;
  const business = addressIn(m.business);
  const [reviewedAt, updatedAt] = [smallIn(m.reviewed_at, "u32"), smallIn(m.updated_at, "u32")];
  const [revision, status, stars, tags] = [smallIn(m.revision, "u8"), smallIn(m.status, "u8"), smallIn(m.stars, "u8"), smallIn(m.tags, "u8")];
  if (business === null || reviewedAt === null || updatedAt === null || revision === null || status === null || stars === null || tags === null) return fail("wrong_type");
  if (!isAddress(business)) return fail("bad_address");
  const state = REVIEW_STATES[status];
  if (state === undefined) return fail("bad_status");
  if (revision !== 0 && revision !== 1) return fail("bad_revision");
  if (updatedAt < reviewedAt) return fail("bad_heights");
  if (state === "shown" && revision === 0 && updatedAt !== reviewedAt) return fail("bad_heights");
  if (state === "shown" && !isWhole(stars, MIN_REVIEW_STARS, MAX_REVIEW_STARS)) return fail("bad_stars");
  if (state !== "shown" && (stars !== 0 || tags !== 0)) return fail("not_cleared");
  return ok({ business, reviewedAt, updatedAt, revision, state, stars, tags });
}

/** A `Text` value: both members, a length of at most 992 and 32 fields; the words as stored. */
export function decodeReviewText(value: AleoValue): Result<StoredWords & { readonly length: number; readonly cleared: boolean }, string> {
  const s = exactStruct(value, TEXT_MEMBERS);
  if (!s.ok) return s;
  const length = smallIn(s.value.length, "u16");
  const words = fieldsIn(s.value.words, REVIEWS_TEXT_FIELDS);
  if (length === null || words === null) return fail("wrong_type");
  const w = storedWords(length, words);
  return w.ok ? ok({ ...w.value, length, cleared: cleared(length, words) }) : w;
}

/**
 * A `Reply` value against its review: every member there and of its type, a revision no later
 * than the review's, a height no earlier than the review's, and a status that fits the review's:
 * shown (with words, 1 to 992 bytes) only beside a shown review; hidden only beside a withdrawn or
 * removed one; hidden and removed replies cleared.
 */
export function decodeReplyValue(value: AleoValue, review: Pick<ReviewParts, "revision" | "reviewedAt" | "state">): Result<ChainReviewReply, string> {
  const s = exactStruct(value, REPLY_MEMBERS);
  if (!s.ok) return s;
  const m = s.value;
  const [revision, repliedAt, status, length] = [smallIn(m.revision, "u8"), smallIn(m.replied_at, "u32"), smallIn(m.status, "u8"), smallIn(m.length, "u16")];
  const words = fieldsIn(m.words, REVIEWS_TEXT_FIELDS);
  if (revision === null || repliedAt === null || status === null || length === null || words === null) return fail("wrong_type");
  const state = REPLY_STATES[status];
  if (state === undefined) return fail("bad_reply_status");
  if ((revision !== 0 && revision !== 1) || revision > review.revision) return fail("bad_reply_revision");
  if (repliedAt < review.reviewedAt) return fail("bad_reply_height");
  if (state === "shown" && review.state !== "shown") return fail("bad_reply_status");
  if (state === "hidden" && review.state === "shown") return fail("bad_reply_status");
  if (state !== "shown" && !cleared(length, words)) return fail("reply_not_cleared");
  if (state === "shown" && length < 1) return fail("bad_reply_length");
  const w = storedWords(length, words);
  if (!w.ok) return w;
  return ok({ revision, repliedAt, state, words: w.value });
}

type Loaded = Ok<ChainReview | null> | ReadFailure | BadValue;

async function loadReview(explorer: Explorer, id: string, job: bigint, options: ReadOptions): Promise<Loaded> {
  const key = lit("field", job);
  const [r, t, p] = await Promise.all([explorer.mapping(id, "reviews", key, options), explorer.mapping(id, "texts", key, options), explorer.mapping(id, "replies", key, options)]);
  if (!r.ok) return r;
  if (!r.value.present) return ok(null);
  if (!t.ok) return t;
  if (!p.ok) return p;
  if (!t.value.present) return badValue("text_missing");
  const parts = decodeReviewValue(r.value.value);
  if (!parts.ok) return badValue(parts.reason);
  const text = decodeReviewText(t.value.value);
  if (!text.ok) return badValue(text.reason);
  // Withdrawal and removal clear the words.
  if (parts.value.state !== "shown" && !text.value.cleared) return badValue("not_cleared");
  let reply: ChainReviewReply | null = null;
  if (p.value.present) {
    const decoded = decodeReplyValue(p.value.value, parts.value);
    if (!decoded.ok) return badValue(decoded.reason);
    reply = decoded.value;
  }
  return ok({ job, ...parts.value, words: { bytes: text.value.bytes, padded: text.value.padded }, reply });
}

const notDeployed = (): NotDeployed => ({ ok: false, reason: "not_deployed", program: REVIEWS_PROGRAM });

/** One review by its job id, with its words and its reply, or null when the job has none. */
export async function readReview(context: ChainContext, job: bigint, options: ReadOptions = {}): Promise<ReaderResult<ChainReview | null, "bad_job">> {
  if (!isReviewField(job)) return badInput("bad_job");
  const id = programIdIn(context, REVIEWS_PROGRAM);
  if (id === null) return notDeployed();
  return loadReview(context.explorer, id, job, options);
}

const countValue = (v: AleoValue): Result<number, string> => {
  const n = smallIn(v, "u32");
  return n === null ? fail("wrong_type") : ok(n);
};

/** How many reviews were ever written about a business account (`business_count`), 0 when unset. Withdrawn and removed ones count. */
export async function readReviewCount(context: ChainContext, business: string, options?: ReadOptions): Promise<ReaderResult<number, "bad_address">> {
  if (!isAddress(business)) return badInput("bad_address");
  const r = await readMapping(context, REVIEWS_PROGRAM, "business_count", ok(business) as Result<string, "bad_address">, countValue, options);
  return r.ok ? ok(r.value ?? 0) : r;
}

export type ReviewPageOptions = ReadOptions & { readonly size: number; readonly before?: number; readonly concurrency?: number };

/**
 * A page of one business account's reviews, newest first: `business_count[account]`, then
 * `business_at[{account, i}]` down, then each job's review, words and reply. Withdrawn and
 * removed reviews are entries like the rest, with their state; a page leaves them out and counts
 * them (`reviewTally`). One bad entry is a gap at its place: an index with no job id, a review
 * that is not there or does not decode, or one about another account (`bad_item`).
 */
export async function readBusinessReviews(
  context: ChainContext,
  business: string,
  options: ReviewPageOptions,
): Promise<Ok<Page<ChainReview>> | PageFailure | NotDeployed | ReturnType<typeof badInput<"bad_address">>> {
  if (!isAddress(business)) return badInput("bad_address");
  const id = programIdIn(context, REVIEWS_PROGRAM);
  if (id === null) return notDeployed();
  const explorer = context.explorer;
  const jobs = new Map<string, bigint>();
  const source: ListSource<ChainReview> = {
    async count(o): Promise<Ok<number | null> | Fail<"bad_count"> | ReadFailure> {
      const r = await explorer.mapping(id, "business_count", business, o);
      if (!r.ok) return r;
      if (!r.value.present) return ok(null);
      const n = smallIn(r.value.value, "u32");
      return n === null ? fail("bad_count") : ok(n);
    },
    async idAt(index, o) {
      const key = reviewSlotText(business, index);
      if (key === null) return { ok: false, reason: "bad_id" };
      const r = await explorer.mapping(id, "business_at", key, o);
      if (!r.ok) return r;
      if (!r.value.present) return ok(null);
      const job = numberIn(r.value.value, "field");
      if (job === null) return { ok: false, reason: "bad_id" };
      const text = lit("field", job);
      jobs.set(text, job);
      return ok(text);
    },
    async item(text, o) {
      const job = jobs.get(text);
      if (job === undefined) return { ok: false, reason: "bad_item" };
      const loaded = await loadReview(explorer, id, job, o);
      if (!loaded.ok) return loaded.reason === "bad_value" ? { ok: false, reason: "bad_item" } : (loaded as ReadFailure);
      // The index is the business's: a review there about another account is one the program could not have written.
      if (loaded.value !== null && loaded.value.business !== business) return { ok: false, reason: "bad_item" };
      return loaded;
    },
  };
  return readPage(source, {
    size: options.size,
    ...(options.before !== undefined ? { before: options.before } : {}),
    ...(options.concurrency !== undefined ? { concurrency: options.concurrency } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

export type ReviewTally = {
  readonly shown: number;
  readonly withdrawn: number;
  readonly removed: number;
  /** Entries that did not read (a gap at their place). */
  readonly gaps: number;
  /** The stars of the shown reviews, added up; the average is this over `shown`. */
  readonly shownStars: number;
};

/** What a page of reviews holds, by state: the shown ones and their stars, the ones left out, the gaps. */
export function reviewTally(entries: readonly PageEntry<ChainReview>[]): ReviewTally {
  let [shown, withdrawn, removed, gaps, shownStars] = [0, 0, 0, 0, 0];
  for (const e of entries) {
    if (e.kind === "gap") gaps++;
    else if (e.item.state === "shown") {
      shown++;
      shownStars += e.item.stars;
    } else if (e.item.state === "withdrawn") withdrawn++;
    else removed++;
  }
  return { shown, withdrawn, removed, gaps, shownStars };
}

export type ReviewSettings = {
  /** The offer fee setting; `offer` runs only while it is 0. */
  readonly offerFee: bigint;
  readonly offersAllowed: boolean;
};

/** `settings`: the offer fee (unset: 0). */
export async function readReviewSettings(context: ChainContext, options?: ReadOptions): Promise<ReaderResult<ReviewSettings>> {
  const u64 = (v: AleoValue): Result<bigint, string> => {
    const n = numberIn(v, "u64");
    return n === null ? fail("wrong_type") : ok(n);
  };
  const fee = await readMapping(context, REVIEWS_PROGRAM, "settings", ok(lit("u8", SETTING_OFFER_FEE)), u64, options);
  if (!fee.ok) return fee;
  const offerFee = fee.value ?? 0n;
  return ok({ offerFee, offersAllowed: offerFee === 0n });
}
