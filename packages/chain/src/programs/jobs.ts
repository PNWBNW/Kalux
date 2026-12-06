// The jobs program: the public job board (its section in programs/README.md). Its functions
// (from the function table), an input builder per function, and readers of the board, a
// business's postings, one posting and the settings.

import {
  CURRENCIES,
  PAY_TYPES,
  currencyFits,
  type PostingFacts,
  type PostingId,
  type PostingStatus,
  type ReadPosting,
  locationFits,
  parsePostingFacts,
  parsePostingId,
  postingFactCodes,
  postingIdBytes,
  postingStatus,
} from "@kalux/core";
import { HYBRID_ALG, MAX_HYBRID_BYTES, concatBytes, parseOffer, toHex } from "@kalux/crypto";
import { isAddress } from "../address";
import type { Explorer, ReadFailure, ReadOptions } from "../explorer";
import { structKey } from "../explorer_paths";
import { CHUNK_LIMIT, FIELD_MODULUS, bigintToBytesLE, bytesToBigintLE } from "../field";
import { type ListSource, type Page, type PageFailure, readPage } from "../paged_list";
import { FUNCTIONS } from "../function_table";
import { JOBS_PROGRAM, NAMES_PROGRAM } from "../program_names";
import { packBytes, unpackBytes } from "../packing";
import { fieldsToPublicKey, publicKeyToFields } from "../public_key";
import { type Fail, type Ok, type Result, fail, ok } from "../result";
import type { AleoValue } from "../value";
import {
  type BadValue,
  type Call,
  type ChainContext,
  type MappingSpec,
  type ReaderFailure,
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
  structInput,
} from "./binding";
import { fieldToName } from "../name";
import { nameInput, nameKey, nameMappingKey } from "./name_key";
import { BODY_BYTES, BODY_FIELDS, type ChainBody, preparedHiringKey, readPostingBody } from "./posting_body";

export const STATUS_OPEN = 1;
export const STATUS_CLOSED = 2;
export const STATUS_REMOVED = 3;
export const BLOCKS_PER_DAY = 28_800;
export const MAX_DAYS = 30;
export const DEFAULT_OPEN_CAP = 25;
export const MAX_OPEN_CAP = 1_000;
/** The keys of `settings`. */
export const SETTING_OPEN_CAP = 0;
export const SETTING_POSTING_FEE = 1;
const U64_MAX = (1n << 64n) - 1n;

/** Every function of the jobs program, from the function table. All take public inputs. */
export const JOBS_FUNCTIONS = FUNCTIONS[JOBS_PROGRAM];

export type JobsFunction = keyof typeof JOBS_FUNCTIONS;
export type JobsCall = Call<typeof JOBS_PROGRAM, JobsFunction>;

/** The jobs program's mappings, key and value types as the program declares them. */
export const JOBS_MAPPINGS = {
  postings: { key: "PostingKey", value: "Posting" },
  bodies: { key: "PostingKey", value: "Body" },
  board_count: { key: "u8", value: "u32" },
  board_at: { key: "u32", value: "PostingKey" },
  business_count: { key: "address", value: "u32" },
  business_at: { key: "BusinessSlot", value: "field" },
  open_count: { key: "address", value: "u32" },
  settings: { key: "u8", value: "u64" },
  hiring_kems: { key: "PostingKey", value: "HiringKem" },
} as const satisfies Record<string, MappingSpec>;

/**
 * The program's structs: each member's name and Leo type, in the order the program declares them.
 * The decoders and key builders take their types from here, and the contract test compares each
 * table, names and types, with the program's source.
 */
export const FACTS_STRUCT = { work_kind: "u8", place: "u8", pay_type: "u8", currency: "u8", pay_min: "u64", pay_max: "u64", field_of_work: "u8" } as const;
export const POSTING_STRUCT = {
  business: "field",
  business_key: "field",
  poster: "address",
  work_kind: "u8",
  place: "u8",
  pay_type: "u8",
  currency: "u8",
  pay_min: "u64",
  pay_max: "u64",
  field_of_work: "u8",
  hiring_key: "[field; 2]",
  posted_at: "u32",
  updated_at: "u32",
  expires_at: "u32",
  status: "u8",
} as const;
export const BODY_STRUCT = { length: "u16", words: `[field; ${BODY_FIELDS}]` } as const;
/** The ML-KEM half of a hiring key: 51 fields hold 1,581 bytes, room for ML-KEM-1024's 1,568. */
export const HIRING_KEM_FIELDS = 51;
export const HIRING_KEM_STRUCT = { alg: "u8", length: "u16", words: `[field; ${HIRING_KEM_FIELDS}]` } as const;
/**
 * The encapsulation key's length for each algorithm id the program accepts: ML-KEM-768 (1,184
 * bytes) and ML-KEM-1024 (1,568). This app makes and seals to ML-KEM-768 only (crypto holds
 * ML-KEM-1024 back), so it reads a posting with either and applies only to one it can seal to
 * (`HIRING_ALGS_SEALABLE`).
 */
export const HIRING_KEM_BYTES: Readonly<Record<number, number>> = { [HYBRID_ALG.P256_ML_KEM_768]: 1184, [HYBRID_ALG.P256_ML_KEM_1024]: 1568 };
/** The algorithm ids this app can seal an application to today. */
export const HIRING_ALGS_SEALABLE: readonly number[] = [HYBRID_ALG.P256_ML_KEM_768];
export const POSTING_KEY_STRUCT = { poster: "address", id: "field" } as const;
export const BUSINESS_SLOT_STRUCT = { poster: "address", index: "u32" } as const;

const membersOf = <T extends object>(struct: T) => Object.keys(struct) as (keyof T & string)[];
const POSTING_MEMBERS = membersOf(POSTING_STRUCT);
const BODY_MEMBERS = membersOf(BODY_STRUCT);
const HIRING_KEM_MEMBERS = membersOf(HIRING_KEM_STRUCT);
const POSTING_KEY_MEMBERS = membersOf(POSTING_KEY_STRUCT);

// Posting ids

/**
 * A posting id (core's 31 bytes) as the field the program takes: its bytes read as a little-endian
 * number, by the packed-bytes rule. Chosen here; every id is then below 2^248 and never 0.
 */
export const postingIdToField = (id: PostingId): bigint => bytesToBigintLE(postingIdBytes(id));

/** The posting id a field holds, or null when the field is 0 or 2^248 or more (an id this app never makes). */
export function fieldToPostingId(field: bigint): PostingId | null {
  if (typeof field !== "bigint" || field <= 0n || field >= CHUNK_LIMIT) return null;
  const bytes = bigintToBytesLE(field, 31);
  if (!bytes) return null;
  const id = parsePostingId(toHex(bytes));
  return id.ok ? id.value : null;
}

/** A posting's key as a mapping key: `{poster: aleo1...,id: 123field}`. */
export function postingKeyText(poster: string, id: bigint): string | null {
  if (!isAddress(poster)) return null;
  return structKey([
    ["poster", { type: POSTING_KEY_STRUCT.poster, value: poster }],
    ["id", { type: POSTING_KEY_STRUCT.id, value: id }],
  ]);
}

/** A key of the per-business index as a mapping key: `{poster: aleo1...,index: 0u32}`. */
export function businessSlotText(poster: string, index: number): string | null {
  if (!isAddress(poster) || !isWhole(index, 0, 0xffff_ffff)) return null;
  return structKey([
    ["poster", { type: BUSINESS_SLOT_STRUCT.poster, value: poster }],
    ["index", { type: BUSINESS_SLOT_STRUCT.index, value: BigInt(index) }],
  ]);
}

// Builders

export type JobsInputFailure =
  | "bad_posting_id"
  | "bad_name"
  | "bad_facts"
  | "location_required"
  | "bad_body"
  | "body_too_long"
  | "bad_valid_until"
  | "bad_hiring_key"
  | "bad_days"
  | "bad_address"
  | "bad_cap"
  | "bad_fee";

const call = (fn: JobsFunction, inputs: string[]): JobsCall => ({ program: JOBS_PROGRAM, function: fn, inputs });

function idInput(id: PostingId): Result<string, JobsInputFailure> {
  return parsePostingId(id).ok ? ok(lit("field", postingIdToField(id))) : fail("bad_posting_id");
}

/**
 * The program's own check of facts, beside core's: kinds 1 to 6, places 1 to 3, a field of work,
 * pay that fits its type, and a currency that fits the pay (0 with none, 1 with some). Core's pay codes are the program's (contract.test.ts checks the two lists).
 */
function factsInput(facts: PostingFacts, body: ChainBody): Result<string, JobsInputFailure> {
  let codes;
  try {
    codes = postingFactCodes(facts);
  } catch {
    return fail("bad_facts");
  }
  // Core reads its own codes back, so a range it would refuse on the board is never posted.
  if (!parsePostingFacts(codes).ok) return fail("bad_facts");
  const { jobKind, placeType, payType, currency, payMinCents, payMaxCents, fieldOfWork } = codes;
  const payOk =
    currencyFits(payType, currency) && (payType === 0 ? payMinCents === 0 && payMaxCents === 0 : payType <= 6 && payMaxCents >= payMinCents && payMaxCents >= 1);
  if (!isWhole(jobKind, 1, 6) || !isWhole(placeType, 1, 3) || !isWhole(fieldOfWork, 1, 255) || !payOk) return fail("bad_facts");
  if (!locationFits(facts.placeType, body.decoded.location)) return fail("location_required");
  return ok(
    structInput([
      ["work_kind", { type: FACTS_STRUCT.work_kind, value: BigInt(jobKind) }],
      ["place", { type: FACTS_STRUCT.place, value: BigInt(placeType) }],
      ["pay_type", { type: FACTS_STRUCT.pay_type, value: BigInt(payType) }],
      ["currency", { type: FACTS_STRUCT.currency, value: BigInt(currency) }],
      ["pay_min", { type: FACTS_STRUCT.pay_min, value: BigInt(payMinCents) }],
      ["pay_max", { type: FACTS_STRUCT.pay_max, value: BigInt(payMaxCents) }],
      ["field_of_work", { type: FACTS_STRUCT.field_of_work, value: BigInt(fieldOfWork) }],
    ]),
  );
}

/** The hiring key and the body, checked: 48 fields, 1 to 1,488 bytes, nothing past the length, made by `preparePostingBody`. */
function bodyInputs(body: ChainBody): Result<[string, string], JobsInputFailure> {
  if (typeof body !== "object" || body === null || !Array.isArray(body.fields) || body.fields.length !== BODY_FIELDS) return fail("bad_body");
  if (!isWhole(body.length, 1, BODY_BYTES)) return fail(body.length > BODY_BYTES ? "body_too_long" : "bad_body");
  for (const f of body.fields) if (typeof f !== "bigint" || f < 0n || f >= CHUNK_LIMIT) return fail("bad_body");
  const used = Math.ceil(body.length / 31);
  for (let i = used; i < BODY_FIELDS; i++) if (body.fields[i] !== 0n) return fail("bad_body");
  // Only a body preparePostingBody made: the fields and the key beside them come from one body.
  const hiringKey = preparedHiringKey(body);
  if (hiringKey === null) return fail("bad_body");
  const key = publicKeyToFields(hiringKey);
  if (!key.ok) return fail("bad_body");
  const words = structInput([
    ["length", { type: BODY_STRUCT.length, value: BigInt(body.length) }],
    ["words", body.fields],
  ]);
  return ok([fieldArray(key.value), words]);
}

/**
 * The ML-KEM half of a posting's hiring key, from the whole hybrid offer (crypto's `hybridOffer`:
 * alg ‖ P-256 key ‖ encapsulation key). The offer must be one crypto accepts, and its P-256 key the
 * one the body carries, so the two halves on chain are one key.
 */
function hiringKemInput(offer: unknown, body: ChainBody): Result<string, JobsInputFailure> {
  const parsed = parseOffer(offer);
  if (!parsed.ok) return fail("bad_hiring_key");
  const p256 = preparedHiringKey(body);
  if (p256 === null) return fail("bad_body");
  if (!sameBytes(parsed.value.p256, p256)) return fail("bad_hiring_key");
  const ek = parsed.value.ek;
  if (HIRING_KEM_BYTES[parsed.value.alg] !== ek.length) return fail("bad_hiring_key");
  const packed = packBytes(ek, HIRING_KEM_FIELDS);
  if (!packed.ok) return fail("bad_hiring_key");
  return ok(
    structInput([
      ["alg", { type: HIRING_KEM_STRUCT.alg, value: BigInt(parsed.value.alg) }],
      ["length", { type: HIRING_KEM_STRUCT.length, value: BigInt(packed.value.length) }],
      ["words", packed.value.fields],
    ]),
  );
}

const daysInput = (days: number): Result<string, JobsInputFailure> => (isWhole(days, 1, MAX_DAYS) ? ok(lit("u8", days)) : fail("bad_days"));

/**
 * `post(posting_id, business, facts, hiring_key, hiring_kem, days, body, valid_until)`. The hiring key is
 * hybrid: `hiringOffer` is the whole offer (crypto's `hybridOffer`), whose P-256 part must be the
 * key the body carries (`preparePostingBody`) and goes in `hiring_key`; its algorithm id and
 * ML-KEM encapsulation key go in `hiring_kem`. Refuses everything the program refuses before its
 * on-chain code: a bad id, a fact out of range, a key of the wrong shape, an offer that is not an
 * accepted hybrid offer (ML-KEM-768 today), days outside 1 to 30, a body of 0 or over 1,488 bytes;
 * and a business name that breaks the rule. The business name goes in the
 * clear (a posting publishes it); the program computes its key in its circuit, as the names
 * program does, and checks ownership by that key. On chain only: a posting fee setting
 * other than 0, a signer that does not own the business name or whose name is not a business's,
 * an id the signer already used, a signer already at the cap of open postings, a block height past
 * `validUntil`: the last block the call may land in (a whole number up to 2^32 - 1). Past that
 * block the program refuses the post, so once the chain is past it and the posting is not there,
 * the call never landed and never will.
 */
export function postInputs(postingId: PostingId, business: string, facts: PostingFacts, body: ChainBody, hiringOffer: Uint8Array, days: number, validUntil: number): Result<JobsCall, JobsInputFailure> {
  const id = idInput(postingId);
  if (!id.ok) return id;
  const name = nameInput(business);
  if (!name.ok) return fail("bad_name");
  const b = bodyInputs(body);
  if (!b.ok) return b;
  const k = hiringKemInput(hiringOffer, body);
  if (!k.ok) return k;
  const f = factsInput(facts, body);
  if (!f.ok) return f;
  const d = daysInput(days);
  if (!d.ok) return d;
  if (!isWhole(validUntil, 0, 0xffff_ffff)) return fail("bad_valid_until");
  return ok(call("post", [id.value, name.value, f.value, b.value[0], k.value, d.value, b.value[1], lit("u32", validUntil)]));
}

/**
 * `update(posting_id, facts, hiring_key, hiring_kem, days, body)`: new facts, hybrid key (as
 * `postInputs` takes it) and body, expiring `days` from the update. The program's input checks are `post`'s except the id (it does not check
 * the id for 0 here; no posting can have id 0, so such a call fails on chain). On chain only: the
 * signer has no posting with that id, it is not open, it has expired, the signer no longer owns
 * the business name.
 */
export function updateInputs(postingId: PostingId, facts: PostingFacts, body: ChainBody, hiringOffer: Uint8Array, days: number): Result<JobsCall, JobsInputFailure> {
  const id = idInput(postingId);
  if (!id.ok) return id;
  const b = bodyInputs(body);
  if (!b.ok) return b;
  const k = hiringKemInput(hiringOffer, body);
  if (!k.ok) return k;
  const f = factsInput(facts, body);
  if (!f.ok) return f;
  const d = daysInput(days);
  if (!d.ok) return d;
  return ok(call("update", [id.value, f.value, b.value[0], k.value, d.value, b.value[1]]));
}

/** `close(posting_id)`. On chain only: the signer has no posting with that id, or it is not open (an expired open posting can be closed). */
export function closeInputs(postingId: PostingId): Result<JobsCall, JobsInputFailure> {
  const id = idInput(postingId);
  return id.ok ? ok(call("close", [id.value])) : id;
}

/**
 * `remove(poster, posting_id)`, the admin's. The id may be any field the program holds, even one
 * this app would never make, so it is a posting id or a field from 1 up. On chain only: a call that
 * is not the admin's own, no such posting, a posting already removed.
 */
export function removeInputs(poster: string, postingId: PostingId | bigint): Result<JobsCall, JobsInputFailure> {
  if (!isAddress(poster)) return fail("bad_address");
  let id: string;
  if (typeof postingId === "bigint") {
    if (postingId <= 0n || postingId >= FIELD_MODULUS) return fail("bad_posting_id");
    id = lit("field", postingId);
  } else {
    const i = idInput(postingId);
    if (!i.ok) return i;
    id = i.value;
  }
  return ok(call("remove", [poster, id]));
}

/** `set_open_cap(cap)`, the admin's: 1 to 1,000. On chain only: a call that is not the admin's own. */
export function setOpenCapInputs(cap: number): Result<JobsCall, JobsInputFailure> {
  return isWhole(cap, 1, MAX_OPEN_CAP) ? ok(call("set_open_cap", [lit("u64", cap)])) : fail("bad_cap");
}

/** `set_posting_fee(fee)`, the admin's: any u64. Anything but 0 stops new postings. On chain only: a call that is not the admin's own. */
export function setPostingFeeInputs(fee: bigint | number): Result<JobsCall, JobsInputFailure> {
  const n = typeof fee === "number" ? (Number.isSafeInteger(fee) ? BigInt(fee) : -1n) : fee;
  return typeof n === "bigint" && n >= 0n && n <= U64_MAX ? ok(call("set_posting_fee", [lit("u64", n)])) : fail("bad_fee");
}

// Reading

export type PostingKey = { readonly poster: string; readonly id: PostingId };

/** Whether the business name a posting carries is still held by the account that posted it. */
export type NameCheck = "held" | "not_held" | "unchecked";

export type ChainPosting = {
  readonly key: PostingKey;
  /** The business name the posting carries. */
  readonly business: string;
  /** The body's text and hiring key (its P-256 part), and the facts, as core reads them. */
  readonly posting: ReadPosting;
  /**
   * The whole hybrid hiring key: alg ‖ the P-256 key the body and the posting carry ‖ the ML-KEM
   * encapsulation key from `hiring_kems`. An application is sealed to this. With `hiringAlg` 1
   * (ML-KEM-768) crypto's `parseOffer` accepts it; with 2 (ML-KEM-1024) the program accepts it and
   * this app cannot seal to it yet, so the posting shows and cannot be applied to.
   */
  readonly hiringOffer: Uint8Array;
  /** The hiring key's algorithm id: 1 (ML-KEM-768) or 2 (ML-KEM-1024). */
  readonly hiringAlg: number;
  readonly postedAt: number;
  readonly updatedAt: number;
  /** Expired from this height on. */
  readonly expiresAt: number;
  /** The status the program stores. */
  readonly stored: "open" | "closed" | "removed";
  /** The status at `height`: open, closed, expired or removed (core's `postingStatus`). */
  readonly status: PostingStatus;
  /** The height the status was worked out at. */
  readonly height: number;
  /**
   * `held` while `owner_of[key of business]` is the poster. `not_held` once the name was released (and
   * perhaps registered by another account): the app hides the posting or warns, since the name on
   * it is no longer the poster's. `unchecked` when the names program could not be read.
   */
  readonly businessName: NameCheck;
};

/** The status a posting shows at `height`, from what the program stores. A posting the app's hide list names is removed too. */
export function postingStatusAt(stored: ChainPosting["stored"], expiresAt: number, height: number, hidden = false): PostingStatus {
  return postingStatus({ open: stored === "open", endsAtHeight: expiresAt, hidden: hidden || stored === "removed" }, height);
}

/** What `postings[key]` holds, checked against the program's rules, before the body and the name are read. */
export type PostingParts = {
  readonly business: string;
  readonly poster: string;
  /** The codes as stored, ready for core's `parsePostingFacts` (core's codes are the program's). */
  readonly facts: { fieldOfWork: number; jobKind: number; placeType: number; payType: number; currency: number; payMinCents: number; payMaxCents: number };
  readonly hiringKey: Uint8Array;
  readonly postedAt: number;
  readonly updatedAt: number;
  readonly expiresAt: number;
  readonly stored: ChainPosting["stored"];
};

const STORED = { [STATUS_OPEN]: "open", [STATUS_CLOSED]: "closed", [STATUS_REMOVED]: "removed" } as Readonly<Record<number, ChainPosting["stored"]>>;

/**
 * A `Posting` value, strictly: every member there and of its type, a business that is a valid
 * name whose key is the stored `business_key`, a key on the curve, heights in order. The business
 * name is read back from the posting, which publishes it; never from the names program, which
 * holds only keys.
 */
export function decodePostingValue(value: AleoValue): Result<PostingParts, string> {
  const s = exactStruct(value, POSTING_MEMBERS);
  if (!s.ok) return s;
  const m = s.value;
  const businessField = numberIn(m.business, "field");
  const business = businessField === null ? fail("not_a_name") : fieldToName(businessField);
  if (!business.ok) return fail("bad_business_name");
  const storedKey = numberIn(m.business_key, "field");
  const key = nameKey(business.value);
  if (storedKey === null || !key.ok || storedKey !== key.value) return fail("business_key_does_not_match");
  const t = POSTING_STRUCT;
  const poster = addressIn(m.poster);
  const [jobKind, placeType, payCode, fieldOfWork] = [smallIn(m.work_kind, t.work_kind), smallIn(m.place, t.place), smallIn(m.pay_type, t.pay_type), smallIn(m.field_of_work, t.field_of_work)];
  const currency = smallIn(m.currency, t.currency);
  const [postedAt, updatedAt, expiresAt, status] = [smallIn(m.posted_at, t.posted_at), smallIn(m.updated_at, t.updated_at), smallIn(m.expires_at, t.expires_at), smallIn(m.status, t.status)];
  const payMin = numberIn(m.pay_min, t.pay_min);
  const payMax = numberIn(m.pay_max, t.pay_max);
  const keyFields = fieldsIn(m.hiring_key, 2);
  if (poster === null || jobKind === null || placeType === null || payCode === null || currency === null || fieldOfWork === null) return fail("wrong_type");
  if (postedAt === null || updatedAt === null || expiresAt === null || status === null || payMin === null || payMax === null || keyFields === null) return fail("wrong_type");
  if (payMin > BigInt(Number.MAX_SAFE_INTEGER) || payMax > BigInt(Number.MAX_SAFE_INTEGER)) return fail("bad_pay");
  if (PAY_TYPES.byCode(payCode) === undefined || CURRENCIES.byCode(currency) === undefined) return fail("bad_pay");
  const hiringKey = fieldsToPublicKey(keyFields);
  if (!hiringKey.ok) return fail("bad_hiring_key");
  const stored = STORED[status];
  if (stored === undefined) return fail("bad_status");
  if (updatedAt < postedAt || expiresAt < postedAt + BLOCKS_PER_DAY) return fail("bad_heights");
  if (stored === "open") {
    const span = expiresAt - updatedAt;
    if (span % BLOCKS_PER_DAY !== 0 || !isWhole(span / BLOCKS_PER_DAY, 1, MAX_DAYS)) return fail("bad_heights");
  }
  return ok({
    business: business.value,
    poster,
    facts: { fieldOfWork, jobKind, placeType, payType: payCode, currency, payMinCents: Number(payMin), payMaxCents: Number(payMax) },
    hiringKey: hiringKey.value,
    postedAt,
    updatedAt,
    expiresAt,
    stored,
  });
}

/** A `Body` value, strictly: its length 1 to 1,488 and exactly 48 fields. The bytes are checked when unpacked. */
export function decodeBodyValue(value: AleoValue): Result<{ length: number; words: bigint[] }, string> {
  const s = exactStruct(value, BODY_MEMBERS);
  if (!s.ok) return s;
  const length = smallIn(s.value.length, BODY_STRUCT.length);
  const words = fieldsIn(s.value.words, BODY_FIELDS);
  if (length === null || words === null) return fail("wrong_type");
  if (length < 1 || length > BODY_BYTES) return fail("bad_length");
  return ok({ length, words });
}

/**
 * A `HiringKem` value, strictly: an algorithm id the program accepts, the length that algorithm's
 * key has, exactly 51 fields, nothing past the length. Returns the encapsulation key's bytes; the
 * whole offer (and FIPS 203's modulus check) is checked when it is put together with the P-256 key.
 */
export function decodeHiringKemValue(value: AleoValue): Result<{ alg: number; ek: Uint8Array }, string> {
  const s = exactStruct(value, HIRING_KEM_MEMBERS);
  if (!s.ok) return s;
  const alg = smallIn(s.value.alg, HIRING_KEM_STRUCT.alg);
  const length = smallIn(s.value.length, HIRING_KEM_STRUCT.length);
  const words = fieldsIn(s.value.words, HIRING_KEM_FIELDS);
  if (alg === null || length === null || words === null) return fail("wrong_type");
  if (HIRING_KEM_BYTES[alg] === undefined) return fail("bad_hiring_kem_algorithm");
  if (length !== HIRING_KEM_BYTES[alg]) return fail("bad_hiring_kem_length");
  const ek = unpackBytes(words, length);
  if (!ek.ok) return fail("bad_hiring_kem");
  return ok({ alg, ek: ek.value });
}

/**
 * The whole hybrid offer from a posting's two halves. One this app can seal to (ML-KEM-768) is
 * checked by crypto, FIPS 203's modulus check included. One the program accepts and crypto holds
 * back (ML-KEM-1024) is checked for its length only (decodeHiringKemValue) and its P-256 key
 * (decodePostingValue): nothing is ever sealed to it until crypto accepts it.
 */
export function hiringOfferOf(p256: Uint8Array, kem: { alg: number; ek: Uint8Array }): Result<Uint8Array, string> {
  if (!Number.isInteger(kem.alg) || kem.alg < 0 || kem.alg > 255 || kem.ek.length > MAX_HYBRID_BYTES) return fail("bad_hiring_kem");
  if (HIRING_KEM_BYTES[kem.alg] !== kem.ek.length) return fail("bad_hiring_kem");
  const offer = concatBytes(Uint8Array.of(kem.alg), p256, kem.ek);
  if (!HIRING_ALGS_SEALABLE.includes(kem.alg)) return ok(offer);
  const parsed = parseOffer(offer);
  return parsed.ok ? ok(offer) : fail(`bad_hiring_offer_${parsed.reason}`);
}

/** A `PostingKey` value: the poster's account and an id this app could have made. */
export function decodePostingKey(value: AleoValue): Result<PostingKey, string> {
  const s = exactStruct(value, POSTING_KEY_MEMBERS);
  if (!s.ok) return s;
  const poster = addressIn(s.value.poster);
  const idField = numberIn(s.value.id, POSTING_KEY_STRUCT.id);
  if (poster === null || idField === null) return fail("wrong_type");
  const id = fieldToPostingId(idField);
  return id === null ? fail("bad_posting_id") : ok({ poster, id });
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

type Loaded = Ok<ChainPosting | null> | ReadFailure | BadValue;

/** One posting: its value, its body and the name check, at `height`. */
async function loadPosting(context: ChainContext, jobsId: string, key: PostingKey, height: number, options: ReadOptions): Promise<Loaded> {
  const keyText = postingKeyText(key.poster, postingIdToField(key.id));
  if (keyText === null) return badValue("bad_key");
  const explorer = context.explorer;
  const [p, b, k] = await Promise.all([
    explorer.mapping(jobsId, "postings", keyText, options),
    explorer.mapping(jobsId, "bodies", keyText, options),
    explorer.mapping(jobsId, "hiring_kems", keyText, options),
  ]);
  if (!p.ok) return p;
  if (!p.value.present) return ok(null);
  if (!b.ok) return b;
  if (!b.value.present) return badValue("body_missing");
  if (!k.ok) return k;
  const parts = decodePostingValue(p.value.value);
  if (!parts.ok) return badValue(parts.reason);
  if (parts.value.poster !== key.poster) return badValue("poster_does_not_match_key");
  const bodyValue = decodeBodyValue(b.value.value);
  if (!bodyValue.ok) return badValue(bodyValue.reason);
  const body = await readPostingBody(bodyValue.value.words, bodyValue.value.length);
  if (!body.ok) return badValue(body.reason);
  if (!sameBytes(body.value.hiringKey, parts.value.hiringKey)) return badValue("hiring_key_does_not_match_body");
  const facts = parsePostingFacts(parts.value.facts);
  if (!facts.ok) return badValue(facts.reason);
  if (!locationFits(facts.value.placeType, body.value.location)) return badValue("location_required");
  if (!k.value.present) return badValue("hiring_kem_missing");
  const kem = decodeHiringKemValue(k.value.value);
  if (!kem.ok) return badValue(kem.reason);
  const hiringOffer = hiringOfferOf(parts.value.hiringKey, kem.value);
  if (!hiringOffer.ok) return badValue(hiringOffer.reason);
  const businessName = await checkName(context, parts.value.business, key.poster, options);
  const { business, postedAt, updatedAt, expiresAt, stored } = parts.value;
  return ok({
    key,
    business,
    posting: { ...body.value, ...facts.value },
    hiringOffer: hiringOffer.value,
    hiringAlg: kem.value.alg,
    postedAt,
    updatedAt,
    expiresAt,
    stored,
    status: postingStatusAt(stored, expiresAt, height),
    height,
    businessName,
  });
}

/** Whether `poster` still holds `business`: `owner_of` read by the name's key, computed here from the name the posting publishes. */
async function checkName(context: ChainContext, business: string, poster: string, options: ReadOptions): Promise<NameCheck> {
  const owner = await readMapping(context, NAMES_PROGRAM, "owner_of", nameMappingKey(business), (v) => {
    const a = addressIn(v);
    return a === null ? fail("not_an_address") : ok(a);
  }, options);
  if (!owner.ok) return "unchecked";
  return owner.value === poster ? "held" : "not_held";
}

/** Options for reading postings: the height to work statuses out at (read from the chain when not given). */
export type PostingReadOptions = ReadOptions & { readonly height?: number };

async function heightFor(explorer: Explorer, options: PostingReadOptions): Promise<Ok<number> | ReadFailure | BadValue> {
  if (options.height !== undefined) return isWhole(options.height, 0, 0xffff_ffff) ? ok(options.height) : badValue("bad_height");
  return explorer.latestHeight(options.signal ? { signal: options.signal } : {});
}

const readOptionsOf = (o: PostingReadOptions): ReadOptions => ({ ...(o.signal ? { signal: o.signal } : {}), ...(o.fresh ? { fresh: o.fresh } : {}) });

/** One posting by its poster and id, or null when there is none. */
export async function readPosting(context: ChainContext, poster: string, id: PostingId, options: PostingReadOptions = {}): Promise<ReaderResult<ChainPosting | null, "bad_address" | "bad_posting_id">> {
  if (!isAddress(poster)) return badInput("bad_address");
  if (!parsePostingId(id).ok) return badInput("bad_posting_id");
  const jobsId = programIdIn(context, JOBS_PROGRAM);
  if (jobsId === null) return { ok: false, reason: "not_deployed", program: JOBS_PROGRAM };
  const height = await heightFor(context.explorer, options);
  if (!height.ok) return height;
  return loadPosting(context, jobsId, { poster, id }, height.value, readOptionsOf(options));
}

const decodeCount =
  (mapping: "board_count" | "open_count") =>
  (v: AleoValue): Result<number, string> => {
    const n = smallIn(v, JOBS_MAPPINGS[mapping].value);
    return n === null ? fail("wrong_type") : ok(n);
  };

/** `board_count[0u8]`: how many postings were ever made (0 when never set). */
export async function readBoardCount(context: ChainContext, options?: ReadOptions): Promise<ReaderResult<number>> {
  const r = await readMapping(context, JOBS_PROGRAM, "board_count", ok(lit(JOBS_MAPPINGS.board_count.key, 0)), decodeCount("board_count"), options);
  return r.ok ? ok(r.value ?? 0) : r;
}

/** `open_count[account]`: how many of the account's postings are open, expired ones included until closed (0 when never set). */
export async function readOpenCount(context: ChainContext, account: string, options?: ReadOptions): Promise<ReaderResult<number, "bad_address">> {
  const r = await readMapping(context, JOBS_PROGRAM, "open_count", isAddress(account) ? ok(account) : fail("bad_address" as const), decodeCount("open_count"), options);
  return r.ok ? ok(r.value ?? 0) : r;
}

export type JobSettings = {
  /** How many open postings one account may hold. */
  readonly openCap: number;
  /** The posting fee setting; `post` runs only while it is 0. */
  readonly postingFee: bigint;
  readonly postingAllowed: boolean;
};

/** `settings`: the open-posting cap (unset: 25; set: 1 to 1,000) and the posting fee (unset: 0). */
export async function readJobSettings(context: ChainContext, options?: ReadOptions): Promise<ReaderResult<JobSettings>> {
  const u64 = (v: AleoValue): Result<bigint, string> => {
    const n = numberIn(v, JOBS_MAPPINGS.settings.value);
    return n === null ? fail("wrong_type") : ok(n);
  };
  const [cap, fee] = await Promise.all([
    readMapping(context, JOBS_PROGRAM, "settings", ok(lit(JOBS_MAPPINGS.settings.key, SETTING_OPEN_CAP)), u64, options),
    readMapping(context, JOBS_PROGRAM, "settings", ok(lit(JOBS_MAPPINGS.settings.key, SETTING_POSTING_FEE)), u64, options),
  ]);
  if (!cap.ok) return cap;
  if (!fee.ok) return fee;
  const openCap = cap.value ?? BigInt(DEFAULT_OPEN_CAP);
  if (openCap < 1n || openCap > BigInt(MAX_OPEN_CAP)) return badValue("bad_open_cap");
  const postingFee = fee.value ?? 0n;
  return ok({ openCap: Number(openCap), postingFee, postingAllowed: postingFee === 0n });
}

export type PostingPageOptions = PostingReadOptions & { readonly size: number; readonly before?: number; readonly concurrency?: number };

type PostingPage = Promise<Ok<Page<ChainPosting>> | PageFailure | ReaderFailure>;

/** A list of postings in mappings: its count, and the key at each index. */
function postingSource(
  context: ChainContext,
  jobsId: string,
  height: number,
  count: (o: ReadOptions) => Promise<Ok<number | null> | Fail<"bad_count"> | ReadFailure>,
  keyAt: (index: number, o: ReadOptions) => Promise<Ok<PostingKey | null> | Fail<"bad_id"> | ReadFailure>,
): ListSource<ChainPosting> {
  const keys = new Map<string, PostingKey>();
  return {
    count,
    async idAt(index, o) {
      const k = await keyAt(index, o);
      if (!k.ok || k.value === null) return k as Ok<null> | Fail<"bad_id"> | ReadFailure;
      const text = postingKeyText(k.value.poster, postingIdToField(k.value.id));
      if (text === null) return { ok: false, reason: "bad_id" };
      keys.set(text, k.value);
      return ok(text);
    },
    async item(text, o) {
      const key = keys.get(text);
      if (!key) return { ok: false, reason: "bad_item" };
      const loaded = await loadPosting(context, jobsId, key, height, o);
      if (!loaded.ok) return loaded.reason === "bad_value" ? { ok: false, reason: "bad_item" } : (loaded as ReadFailure);
      return loaded;
    },
  };
}

/** A count mapping's value; one of the wrong type is `bad_count`, which `readPage` passes on as the page's failure. */
async function countOf(context: ChainContext, jobsId: string, mapping: "board_count" | "business_count", key: string, o: ReadOptions): Promise<Ok<number | null> | Fail<"bad_count"> | ReadFailure> {
  const r = await context.explorer.mapping(jobsId, mapping, key, o);
  if (!r.ok) return r;
  if (!r.value.present) return ok(null);
  const n = smallIn(r.value.value, JOBS_MAPPINGS[mapping].value);
  return n === null ? fail("bad_count") : ok(n);
}

async function pageSetup(context: ChainContext, options: PostingPageOptions): Promise<Ok<{ jobsId: string; height: number }> | ReaderFailure> {
  const jobsId = programIdIn(context, JOBS_PROGRAM);
  if (jobsId === null) return { ok: false, reason: "not_deployed", program: JOBS_PROGRAM };
  const height = await heightFor(context.explorer, options);
  if (!height.ok) return height;
  return ok({ jobsId, height: height.value });
}

const pageOptions = (o: PostingPageOptions) => ({
  size: o.size,
  ...(o.before !== undefined ? { before: o.before } : {}),
  ...(o.concurrency !== undefined ? { concurrency: o.concurrency } : {}),
  ...(o.signal ? { signal: o.signal } : {}),
});

/**
 * A page of the board, newest first: `board_count[0u8]`, then `board_at[n - 1]` down, and each
 * posting with its body and the name check. One bad posting is a gap at its place, never a blank
 * board; a key whose id this app could not have made is a `bad_id` gap.
 */
export async function readBoardPage(context: ChainContext, options: PostingPageOptions): PostingPage {
  const setup = await pageSetup(context, options);
  if (!setup.ok) return setup;
  const { jobsId, height } = setup.value;
  const source = postingSource(
    context,
    jobsId,
    height,
    (o) => countOf(context, jobsId, "board_count", lit(JOBS_MAPPINGS.board_count.key, 0), o),
    async (index, o) => {
      const r = await context.explorer.mapping(jobsId, "board_at", lit(JOBS_MAPPINGS.board_at.key, index), o);
      if (!r.ok) return r;
      if (!r.value.present) return ok(null);
      const key = decodePostingKey(r.value.value);
      return key.ok ? ok(key.value) : { ok: false, reason: "bad_id" };
    },
  );
  return readPage(source, pageOptions(options));
}

/** A page of one business account's own postings, newest first: `business_count[account]`, then `business_at[{account, i}]`. */
export async function readBusinessPostings(context: ChainContext, account: string, options: PostingPageOptions): Promise<Awaited<PostingPage> | ReturnType<typeof badInput<"bad_address">>> {
  if (!isAddress(account)) return badInput("bad_address");
  const setup = await pageSetup(context, options);
  if (!setup.ok) return setup;
  const { jobsId, height } = setup.value;
  const source = postingSource(
    context,
    jobsId,
    height,
    (o) => countOf(context, jobsId, "business_count", account, o),
    async (index, o) => {
      const slot = businessSlotText(account, index);
      if (slot === null) return { ok: false, reason: "bad_id" };
      const r = await context.explorer.mapping(jobsId, "business_at", slot, o);
      if (!r.ok) return r;
      if (!r.value.present) return ok(null);
      const field = numberIn(r.value.value, JOBS_MAPPINGS.business_at.value);
      const id = field === null ? null : fieldToPostingId(field);
      return id === null ? { ok: false, reason: "bad_id" } : ok({ poster: account, id });
    },
  );
  return readPage(source, pageOptions(options));
}
