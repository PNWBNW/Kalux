// The opportunities program: the public board of business-to-business opportunities (its section
// in programs/README.md). Its functions (from the function table), an input builder per function,
// the facts codec, and readers of one opportunity, the board, one field of work (merged with the
// opportunities open to any field), one business's own and the settings.
//
// An opportunity is public on purpose, posted under a business name its poster owns. Responding
// never touches this program: a response is a signed hello (the letters program) sealed to the
// opportunity's hybrid response key, so nothing here reads or counts a response.
//
// The body is bytes the app writes (core's opportunity body); this file packs and unpacks them and
// nothing more. The facts are codes, as the program stores them; their words are core's. The
// currency is core's one code table (currency.ts), the same one the jobs program uses.

import { CURRENCIES, FIELDS_OF_WORK, currencyFits } from "@kalux/core";
import { MAX_HYBRID_BYTES, concatBytes, parseOffer } from "@kalux/crypto";
import { isAddress } from "../address";
import type { Explorer, ReadFailure, ReadOptions } from "../explorer";
import { structKey } from "../explorer_paths";
import { CHUNK_LIMIT, FIELD_MODULUS, bigintToBytesLE, bytesToBigintLE } from "../field";
import { FUNCTIONS } from "../function_table";
import { fieldToName } from "../name";
import { type ListSource, type Page, type PageEntry, type PageFailure, readPage } from "../paged_list";
import { packBytes, unpackBytes } from "../packing";
import { NAMES_PROGRAM, OPPORTUNITIES_PROGRAM } from "../program_names";
import { fieldsToPublicKey, publicKeyToFields } from "../public_key";
import { type Fail, type Ok, type Result, fail, ok } from "../result";
import type { AleoValue } from "../value";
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
  structInput,
} from "./binding";
import { HIRING_ALGS_SEALABLE, HIRING_KEM_BYTES, type NameCheck } from "./jobs";
import { nameInput, nameKey, nameMappingKey } from "./name_key";
import { type PackedSize, decodePacked, packedInput } from "./packed_struct";

export const OPPORTUNITY_OPEN = 1;
export const OPPORTUNITY_CLOSED = 2;
export const OPPORTUNITY_REMOVED = 3;
export const OPPORTUNITY_BLOCKS_PER_DAY = 28_800;
export const OPPORTUNITY_MAX_DAYS = 30;
export const OPPORTUNITY_BODY_FIELDS = 48;
/** The most bytes an opportunity's body holds, after the app's packing and compression. */
export const OPPORTUNITY_BODY_BYTES = 1_488;
export const DEFAULT_OPPORTUNITY_CAP = 10;
export const MAX_OPPORTUNITY_CAP = 1_000;
/** The field of work an opportunity open to businesses of any field is posted for. */
export const ANY_FIELD = 0;
/** The keys of `settings`. */
export const SETTING_OPPORTUNITY_CAP = 0;
export const SETTING_OPPORTUNITY_FEE = 1;
/** The ML-KEM half of a response key: 51 fields hold 1,581 bytes, room for ML-KEM-1024's 1,568. */
export const RESPONSE_KEM_FIELDS = 51;
/**
 * The encapsulation key's length for each algorithm id the program accepts: the same ids and
 * lengths as a posting's hiring key (crypto's hybrid algorithms). This app makes and seals to
 * ML-KEM-768 only, so it reads an opportunity with either and responds only to one it can seal to.
 */
export const RESPONSE_KEM_BYTES: Readonly<Record<number, number>> = HIRING_KEM_BYTES;
/** The algorithm ids this app can seal a response to today. */
export const RESPONSE_ALGS_SEALABLE: readonly number[] = HIRING_ALGS_SEALABLE;
const U64_MAX = (1n << 64n) - 1n;
const BODY_SIZE: PackedSize = { fields: OPPORTUNITY_BODY_FIELDS, min: 1, max: OPPORTUNITY_BODY_BYTES };

/** Every function of the opportunities program, from the function table. All take public inputs. */
export const OPPORTUNITIES_FUNCTIONS = FUNCTIONS[OPPORTUNITIES_PROGRAM];

export type OpportunitiesFunction = keyof typeof OPPORTUNITIES_FUNCTIONS;
export type OpportunitiesCall = Call<typeof OPPORTUNITIES_PROGRAM, OpportunitiesFunction>;

/** The opportunities program's mappings, key and value types as the program declares them. */
export const OPPORTUNITIES_MAPPINGS = {
  opportunities: { key: "OpportunityKey", value: "Opportunity" },
  bodies: { key: "OpportunityKey", value: "Body" },
  response_kems: { key: "OpportunityKey", value: "ResponseKem" },
  board_count: { key: "u8", value: "u32" },
  board_at: { key: "u32", value: "OpportunityKey" },
  field_count: { key: "u8", value: "u32" },
  field_at: { key: "FieldSlot", value: "OpportunityKey" },
  business_count: { key: "address", value: "u32" },
  business_at: { key: "BusinessSlot", value: "field" },
  open_count: { key: "address", value: "u32" },
  settings: { key: "u8", value: "u64" },
} as const satisfies Record<string, MappingSpec>;

/** The program's structs: each member's name and Leo type, in the order the program declares them. */
export const OPPORTUNITY_FACTS_STRUCT = { kind: "u8", direction: "u8", place: "u8", value_type: "u8", currency: "u8", value_min: "u64", value_max: "u64" } as const;
export const OPPORTUNITY_STRUCT = {
  business: "field",
  business_key: "field",
  poster: "address",
  kind: "u8",
  direction: "u8",
  place: "u8",
  value_type: "u8",
  currency: "u8",
  value_min: "u64",
  value_max: "u64",
  field_of_work: "u8",
  response_key: "[field; 2]",
  posted_at: "u32",
  updated_at: "u32",
  expires_at: "u32",
  status: "u8",
} as const;
export const RESPONSE_KEM_STRUCT = { alg: "u8", length: "u16", words: `[field; ${RESPONSE_KEM_FIELDS}]` } as const;
export const OPPORTUNITY_BODY_STRUCT = { length: "u16", words: `[field; ${OPPORTUNITY_BODY_FIELDS}]` } as const;
export const OPPORTUNITY_KEY_STRUCT = { poster: "address", id: "field" } as const;
export const OPPORTUNITY_BUSINESS_SLOT_STRUCT = { poster: "address", index: "u32" } as const;
export const OPPORTUNITY_FIELD_SLOT_STRUCT = { field_of_work: "u8", index: "u32" } as const;

const OPPORTUNITY_MEMBERS = Object.keys(OPPORTUNITY_STRUCT) as (keyof typeof OPPORTUNITY_STRUCT)[];
const KEM_MEMBERS = Object.keys(RESPONSE_KEM_STRUCT) as (keyof typeof RESPONSE_KEM_STRUCT)[];
const KEY_MEMBERS = Object.keys(OPPORTUNITY_KEY_STRUCT) as (keyof typeof OPPORTUNITY_KEY_STRUCT)[];

// Ids and keys

/**
 * An opportunity id the app may use: a field from 1 to 2^248 - 1. Chosen here, as for postings and
 * listings: 31 random bytes read as a little-endian number (`opportunityIdFromBytes`), so an id is
 * never 0 and always below 2^248. Ids are per poster: the key is the poster and the id.
 */
export const isOpportunityId = (id: unknown): id is bigint => typeof id === "bigint" && id > 0n && id < CHUNK_LIMIT;

/** An id from its 31 bytes, read little-endian; null for anything else, and for 31 zero bytes. */
export function opportunityIdFromBytes(bytes: Uint8Array): bigint | null {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 31) return null;
  const id = bytesToBigintLE(bytes);
  return id === 0n ? null : id;
}

/** The 31 bytes of an id, little-endian; null for a value that is not an id. */
export const opportunityIdBytes = (id: bigint): Uint8Array | null => (isOpportunityId(id) ? bigintToBytesLE(id, 31) : null);

/** An opportunity's key as a mapping key: `{poster: aleo1...,id: 123field}`. */
export function opportunityKeyText(poster: string, id: bigint): string | null {
  if (!isAddress(poster) || typeof id !== "bigint" || id <= 0n || id >= FIELD_MODULUS) return null;
  return structKey([
    ["poster", { type: OPPORTUNITY_KEY_STRUCT.poster, value: poster }],
    ["id", { type: OPPORTUNITY_KEY_STRUCT.id, value: id }],
  ]);
}

/** A key of the per-business index: `{poster: aleo1...,index: 0u32}`. */
export function opportunityBusinessSlotText(poster: string, index: number): string | null {
  if (!isAddress(poster) || !isWhole(index, 0, 0xffff_ffff)) return null;
  return structKey([
    ["poster", { type: OPPORTUNITY_BUSINESS_SLOT_STRUCT.poster, value: poster }],
    ["index", { type: OPPORTUNITY_BUSINESS_SLOT_STRUCT.index, value: BigInt(index) }],
  ]);
}

/** A key of the per-field index: `{field_of_work: 7u8,index: 0u32}`; field 0 holds those open to any field. */
export function opportunityFieldSlotText(fieldOfWork: number, index: number): string | null {
  if (!isWhole(fieldOfWork, 0, 255) || !isWhole(index, 0, 0xffff_ffff)) return null;
  return structKey([
    ["field_of_work", { type: OPPORTUNITY_FIELD_SLOT_STRUCT.field_of_work, value: BigInt(fieldOfWork) }],
    ["index", { type: OPPORTUNITY_FIELD_SLOT_STRUCT.index, value: BigInt(index) }],
  ]);
}

// The facts

/**
 * An opportunity's facts as codes, as the program stores them. The codes (the comments on the
 * program's `Facts`): kind 1 subcontracting, 2 supply, 3 partnership, 4 referral, 5 other;
 * direction 1 offering, 2 seeking; place 1 on site, 2 remote, 3 either; value type 0 not shown,
 * 1 for the whole job, 2 an hour, 3 a month, 4 a year, 5 a unit. The currency is core's table
 * (`CURRENCIES`). Amounts are in the currency's smallest unit (cents for US dollars).
 */
export type OpportunityFactCodes = {
  readonly kind: number;
  readonly direction: number;
  readonly place: number;
  readonly valueType: number;
  readonly currency: number;
  readonly valueMin: number;
  readonly valueMax: number;
};

/** The codes each fact takes, from the program's `facts_ok`. */
export const OPPORTUNITY_FACT_RANGES = { kind: [1, 5], direction: [1, 2], place: [1, 3], valueType: [0, 5] } as const;

/**
 * The program's `facts_ok`, with core's currency rule (`currencyFits`): kind, direction and place
 * in range; no value (type 0, currency 0, both amounts 0), or a value (type 1 to 5, a currency the
 * programs accept, the top at least the bottom and at least 1). Amounts are whole, safe numbers.
 */
export function opportunityFactsFit(facts: OpportunityFactCodes): boolean {
  if (typeof facts !== "object" || facts === null) return false;
  const { kind, direction, place, valueType, currency, valueMin, valueMax } = facts;
  const r = OPPORTUNITY_FACT_RANGES;
  if (!isWhole(kind, ...r.kind) || !isWhole(direction, ...r.direction) || !isWhole(place, ...r.place) || !isWhole(valueType, ...r.valueType)) return false;
  if (!isWhole(currency, 0, 255) || !isWhole(valueMin, 0, Number.MAX_SAFE_INTEGER) || !isWhole(valueMax, 0, Number.MAX_SAFE_INTEGER)) return false;
  if (CURRENCIES.byCode(currency) === undefined || !currencyFits(valueType, currency)) return false;
  return valueType === 0 ? valueMin === 0 && valueMax === 0 : valueMax >= valueMin && valueMax >= 1;
}

/** The facts as the program's `Facts` input. */
function factsInput(facts: OpportunityFactCodes): Result<string, "bad_facts"> {
  if (!opportunityFactsFit(facts)) return fail("bad_facts");
  const t = OPPORTUNITY_FACTS_STRUCT;
  return ok(
    structInput([
      ["kind", { type: t.kind, value: BigInt(facts.kind) }],
      ["direction", { type: t.direction, value: BigInt(facts.direction) }],
      ["place", { type: t.place, value: BigInt(facts.place) }],
      ["value_type", { type: t.value_type, value: BigInt(facts.valueType) }],
      ["currency", { type: t.currency, value: BigInt(facts.currency) }],
      ["value_min", { type: t.value_min, value: BigInt(facts.valueMin) }],
      ["value_max", { type: t.value_max, value: BigInt(facts.valueMax) }],
    ]),
  );
}

/** A field of work an opportunity may be posted for: 0 (any field) or a code of core's list. */
export const isOpportunityField = (code: unknown): code is number => isWhole(code, 0, 255) && (code === ANY_FIELD || (FIELDS_OF_WORK.byCode(code)?.key ?? "none") !== "none");

// Builders

export type OpportunitiesInputFailure =
  | "bad_opportunity_id"
  | "bad_name"
  | "bad_field_of_work"
  | "bad_facts"
  | "bad_response_key"
  | "bad_days"
  | "bad_body"
  | "body_too_short"
  | "body_too_long"
  | "bad_valid_until"
  | "bad_address"
  | "bad_cap"
  | "bad_fee";

const call = (fn: OpportunitiesFunction, inputs: string[]): OpportunitiesCall => ({ program: OPPORTUNITIES_PROGRAM, function: fn, inputs });

const idInput = (id: bigint): Result<string, OpportunitiesInputFailure> => (isOpportunityId(id) ? ok(lit("field", id)) : fail("bad_opportunity_id"));

function bodyInput(body: Uint8Array): Result<string, OpportunitiesInputFailure> {
  const b = packedInput(body, BODY_SIZE);
  if (b.ok) return b;
  return fail(b.reason === "too_short" ? "body_too_short" : b.reason === "too_long" ? "body_too_long" : "bad_body");
}

/**
 * The response key's two halves from the whole hybrid offer (crypto's `hybridOffer`: alg ‖ P-256
 * key ‖ ML-KEM encapsulation key): the P-256 key packed into `response_key`, the algorithm and the
 * encapsulation key into `response_kem`. Only an offer crypto accepts (ML-KEM-768 today).
 */
function responseKeyInputs(offer: Uint8Array): Result<[string, string], OpportunitiesInputFailure> {
  const parsed = parseOffer(offer);
  if (!parsed.ok) return fail("bad_response_key");
  const key = publicKeyToFields(parsed.value.p256);
  if (!key.ok) return fail("bad_response_key");
  const ek = parsed.value.ek;
  if (RESPONSE_KEM_BYTES[parsed.value.alg] !== ek.length) return fail("bad_response_key");
  const packed = packBytes(ek, RESPONSE_KEM_FIELDS);
  if (!packed.ok) return fail("bad_response_key");
  const kem = structInput([
    ["alg", { type: RESPONSE_KEM_STRUCT.alg, value: BigInt(parsed.value.alg) }],
    ["length", { type: RESPONSE_KEM_STRUCT.length, value: BigInt(packed.value.length) }],
    ["words", packed.value.fields],
  ]);
  return ok([fieldArray(key.value), kem]);
}

const daysInput = (days: number): Result<string, OpportunitiesInputFailure> => (isWhole(days, 1, OPPORTUNITY_MAX_DAYS) ? ok(lit("u8", days)) : fail("bad_days"));
const validUntilInput = (n: number): Result<string, OpportunitiesInputFailure> => (isWhole(n, 0, 0xffff_ffff) ? ok(lit("u32", n)) : fail("bad_valid_until"));

export type OpportunityPost = {
  readonly id: bigint;
  /** The poster's business name; it goes in the clear (the opportunity publishes it). */
  readonly business: string;
  /** 0 for any field, or a code of core's list. Fixed for good: `update` has no field input. */
  readonly fieldOfWork: number;
  readonly facts: OpportunityFactCodes;
  /** The whole hybrid response key (crypto's `hybridOffer`). */
  readonly responseOffer: Uint8Array;
  /** 1 to 30. */
  readonly days: number;
  /** The body's bytes (core's opportunity body, packed by the app): 1 to 1,488. */
  readonly body: Uint8Array;
  /** The last block the call may land in. */
  readonly validUntil: number;
};

/**
 * `post(id, business, field_of_work, facts, response_key, response_kem, days, body, valid_until)`.
 * Refuses everything the program refuses in its circuit: an id of 0 (and, as this app's ids are,
 * 2^248 and up); a name that breaks the rule (the program computes its key from it); facts out of
 * range (`opportunityFactsFit`); a response key that is not a hybrid offer crypto accepts; days
 * outside 1 to 30; a body of 0 or over 1,488 bytes; `validUntil` not a u32. And a field of work not
 * 0 and not in core's list, which the program would take. On chain only: a block past
 * `validUntil`; an opportunity fee other than 0; a signer that does not own the name, or whose
 * name is not a business's; an id the signer already used; a signer at the cap of open
 * opportunities; a caller that is not the signer (a program in the middle).
 */
export function postOpportunityInputs(post: OpportunityPost): Result<OpportunitiesCall, OpportunitiesInputFailure> {
  if (typeof post !== "object" || post === null) return fail("bad_opportunity_id");
  const id = idInput(post.id);
  if (!id.ok) return id;
  const name = typeof post.business === "string" ? nameInput(post.business) : fail("not_a_name" as const);
  if (!name.ok) return fail("bad_name");
  if (!isOpportunityField(post.fieldOfWork)) return fail("bad_field_of_work");
  const f = factsInput(post.facts);
  if (!f.ok) return f;
  const k = responseKeyInputs(post.responseOffer);
  if (!k.ok) return k;
  const d = daysInput(post.days);
  if (!d.ok) return d;
  const b = bodyInput(post.body);
  if (!b.ok) return b;
  const v = validUntilInput(post.validUntil);
  if (!v.ok) return v;
  return ok(call("post", [id.value, name.value, lit("u8", post.fieldOfWork), f.value, k.value[0], k.value[1], d.value, b.value, v.value]));
}

export type OpportunityUpdate = Omit<OpportunityPost, "business" | "fieldOfWork">;

/**
 * `update(id, facts, response_key, response_kem, days, body, valid_until)`: new facts, response
 * key (both halves) and body, expiring `days` from the update. The field of work stays. Refuses as
 * `post`. On chain only: a block past `validUntil`; the signer has no opportunity with that id;
 * it is not open, or has expired; the signer no longer owns the business name; a caller that is
 * not the signer.
 */
export function updateOpportunityInputs(update: OpportunityUpdate): Result<OpportunitiesCall, OpportunitiesInputFailure> {
  if (typeof update !== "object" || update === null) return fail("bad_opportunity_id");
  const id = idInput(update.id);
  if (!id.ok) return id;
  const f = factsInput(update.facts);
  if (!f.ok) return f;
  const k = responseKeyInputs(update.responseOffer);
  if (!k.ok) return k;
  const d = daysInput(update.days);
  if (!d.ok) return d;
  const b = bodyInput(update.body);
  if (!b.ok) return b;
  const v = validUntilInput(update.validUntil);
  if (!v.ok) return v;
  return ok(call("update", [id.value, f.value, k.value[0], k.value[1], d.value, b.value, v.value]));
}

/** `close(id, valid_until)`. On chain only: a block past `validUntil`; the signer has no opportunity with that id, or it is not open (an expired open one can be closed). */
export function closeOpportunityInputs(id: bigint, validUntil: number): Result<OpportunitiesCall, OpportunitiesInputFailure> {
  const i = idInput(id);
  if (!i.ok) return i;
  const v = validUntilInput(validUntil);
  return v.ok ? ok(call("close", [i.value, v.value])) : v;
}

/**
 * `remove(poster, id)`, the admin's. The id may be any field the program holds from 1 up, even one
 * this app would never make. On chain only: a call that is not the admin's own; no such
 * opportunity; one already removed.
 */
export function removeOpportunityInputs(poster: string, id: bigint): Result<OpportunitiesCall, OpportunitiesInputFailure> {
  if (!isAddress(poster)) return fail("bad_address");
  if (typeof id !== "bigint" || id <= 0n || id >= FIELD_MODULUS) return fail("bad_opportunity_id");
  return ok(call("remove", [poster, lit("field", id)]));
}

/** `set_open_cap(cap)`, the admin's: 1 to 1,000. On chain only: a call that is not the admin's own. */
export function setOpportunityCapInputs(cap: number): Result<OpportunitiesCall, OpportunitiesInputFailure> {
  return isWhole(cap, 1, MAX_OPPORTUNITY_CAP) ? ok(call("set_open_cap", [lit("u64", cap)])) : fail("bad_cap");
}

/** `set_opportunity_fee(fee)`, the admin's: any u64. Anything but 0 stops new opportunities. On chain only: a call that is not the admin's own. */
export function setOpportunityFeeInputs(fee: bigint | number): Result<OpportunitiesCall, OpportunitiesInputFailure> {
  const n = typeof fee === "number" ? (Number.isSafeInteger(fee) ? BigInt(fee) : -1n) : fee;
  return typeof n === "bigint" && n >= 0n && n <= U64_MAX ? ok(call("set_opportunity_fee", [lit("u64", n)])) : fail("bad_fee");
}

// Reading

export type OpportunityKey = { readonly poster: string; readonly id: bigint };
export type OpportunityStored = "open" | "closed" | "removed";
export type OpportunityStatus = "open" | "closed" | "expired" | "removed";

/** What `opportunities[key]` holds, checked against the program's rules. */
export type OpportunityParts = {
  readonly business: string;
  readonly businessKey: bigint;
  readonly poster: string;
  readonly facts: OpportunityFactCodes;
  /** 0 for any field, or a code of core's list. */
  readonly fieldOfWork: number;
  /** The P-256 half of the response key, 33 bytes. */
  readonly responseKey: Uint8Array;
  readonly postedAt: number;
  readonly updatedAt: number;
  /** Expired from this height on. */
  readonly expiresAt: number;
  readonly stored: OpportunityStored;
};

export type ChainOpportunity = OpportunityParts & {
  readonly key: OpportunityKey;
  /** The body's bytes, exactly as published; the app decodes them (core's opportunity body). */
  readonly body: Uint8Array;
  /**
   * The whole hybrid response key: alg ‖ the P-256 key ‖ the ML-KEM encapsulation key from
   * `response_kems`. A response is sealed to this. With `responseAlg` 1 (ML-KEM-768) crypto's
   * `parseOffer` accepts it; with 2 (ML-KEM-1024) the program accepts it and this app cannot seal
   * to it yet, so the opportunity shows and cannot be responded to.
   */
  readonly responseOffer: Uint8Array;
  readonly responseAlg: number;
  /** The status at `height`: open, closed, expired (from `expiresAt` on) or removed. */
  readonly status: OpportunityStatus;
  readonly height: number;
  /** `held` while `owner_of[business_key]` is the poster; `not_held` once it is not; `unchecked` when the names program could not be read. A page is to show an opportunity only while it is `held`. */
  readonly businessName: NameCheck;
};

const STORED = { [OPPORTUNITY_OPEN]: "open", [OPPORTUNITY_CLOSED]: "closed", [OPPORTUNITY_REMOVED]: "removed" } as Readonly<Record<number, OpportunityStored>>;

/** The status an opportunity shows at `height`, from what the program stores. One on the app's hide list is removed too. */
export function opportunityStatusAt(stored: OpportunityStored, expiresAt: number, height: number, hidden = false): OpportunityStatus {
  if (hidden || stored === "removed") return "removed";
  if (stored === "closed") return "closed";
  return height >= expiresAt ? "expired" : "open";
}

/**
 * An `Opportunity` value, strictly: every member there and of its type; a business that is a
 * valid name whose key is the stored key; facts the program and core's currency table accept;
 * a field of work of 0 or core's list; a response key that is a point on the curve; a status of
 * 1 to 3; heights in order, and an open one expiring a whole 1 to 30 days after its last update.
 */
export function decodeOpportunityValue(value: AleoValue): Result<OpportunityParts, string> {
  const s = exactStruct(value, OPPORTUNITY_MEMBERS);
  if (!s.ok) return s;
  const m = s.value;
  const t = OPPORTUNITY_STRUCT;
  const businessField = numberIn(m.business, t.business);
  const business = businessField === null ? fail("not_a_name") : fieldToName(businessField);
  if (!business.ok) return fail("bad_business_name");
  const storedKey = numberIn(m.business_key, t.business_key);
  const key = nameKey(business.value);
  if (storedKey === null || !key.ok || storedKey !== key.value) return fail("business_key_does_not_match");
  const poster = addressIn(m.poster);
  const [kind, direction, place, valueType, currency, fieldOfWork, status] = [
    smallIn(m.kind, t.kind),
    smallIn(m.direction, t.direction),
    smallIn(m.place, t.place),
    smallIn(m.value_type, t.value_type),
    smallIn(m.currency, t.currency),
    smallIn(m.field_of_work, t.field_of_work),
    smallIn(m.status, t.status),
  ];
  const [postedAt, updatedAt, expiresAt] = [smallIn(m.posted_at, t.posted_at), smallIn(m.updated_at, t.updated_at), smallIn(m.expires_at, t.expires_at)];
  const valueMin = numberIn(m.value_min, t.value_min);
  const valueMax = numberIn(m.value_max, t.value_max);
  const keyFields = fieldsIn(m.response_key, 2);
  if (poster === null || kind === null || direction === null || place === null || valueType === null || currency === null || fieldOfWork === null || status === null) return fail("wrong_type");
  if (postedAt === null || updatedAt === null || expiresAt === null || valueMin === null || valueMax === null || keyFields === null) return fail("wrong_type");
  if (valueMin > BigInt(Number.MAX_SAFE_INTEGER) || valueMax > BigInt(Number.MAX_SAFE_INTEGER)) return fail("bad_value_amount");
  const facts: OpportunityFactCodes = { kind, direction, place, valueType, currency, valueMin: Number(valueMin), valueMax: Number(valueMax) };
  if (!opportunityFactsFit(facts)) return fail("bad_facts");
  if (!isOpportunityField(fieldOfWork)) return fail("bad_field_of_work");
  const responseKey = fieldsToPublicKey(keyFields);
  if (!responseKey.ok) return fail("bad_response_key");
  const stored = STORED[status];
  if (stored === undefined) return fail("bad_status");
  if (updatedAt < postedAt || expiresAt < postedAt + OPPORTUNITY_BLOCKS_PER_DAY) return fail("bad_heights");
  if (stored === "open") {
    const span = expiresAt - updatedAt;
    if (span % OPPORTUNITY_BLOCKS_PER_DAY !== 0 || !isWhole(span / OPPORTUNITY_BLOCKS_PER_DAY, 1, OPPORTUNITY_MAX_DAYS)) return fail("bad_heights");
  }
  return ok({ business: business.value, businessKey: storedKey, poster, facts, fieldOfWork, responseKey: responseKey.value, postedAt, updatedAt, expiresAt, stored });
}

/** An opportunity's body value: its length 1 to 1,488, exactly 48 fields, and the bytes exactly as packed. */
export const decodeOpportunityBody = (value: AleoValue): Result<Uint8Array<ArrayBuffer>, string> => decodePacked(value, BODY_SIZE);

/**
 * A `ResponseKem` value, strictly: an algorithm id the program accepts, that algorithm's length,
 * exactly 51 fields, nothing past the length. Returns the encapsulation key's bytes.
 */
export function decodeResponseKemValue(value: AleoValue): Result<{ alg: number; ek: Uint8Array }, string> {
  const s = exactStruct(value, KEM_MEMBERS);
  if (!s.ok) return s;
  const alg = smallIn(s.value.alg, RESPONSE_KEM_STRUCT.alg);
  const length = smallIn(s.value.length, RESPONSE_KEM_STRUCT.length);
  const words = fieldsIn(s.value.words, RESPONSE_KEM_FIELDS);
  if (alg === null || length === null || words === null) return fail("wrong_type");
  if (RESPONSE_KEM_BYTES[alg] === undefined) return fail("bad_response_kem_algorithm");
  if (length !== RESPONSE_KEM_BYTES[alg]) return fail("bad_response_kem_length");
  const ek = unpackBytes(words, length);
  if (!ek.ok) return fail("bad_response_kem");
  return ok({ alg, ek: ek.value });
}

/**
 * The whole hybrid offer from an opportunity's two halves. One this app can seal to (ML-KEM-768)
 * is checked by crypto, FIPS 203's modulus check included; one the program accepts and crypto
 * holds back (ML-KEM-1024) is checked for its length only, and nothing is sealed to it.
 */
export function responseOfferOf(p256: Uint8Array, kem: { alg: number; ek: Uint8Array }): Result<Uint8Array, string> {
  if (!Number.isInteger(kem.alg) || kem.alg < 0 || kem.alg > 255 || kem.ek.length > MAX_HYBRID_BYTES) return fail("bad_response_kem");
  if (RESPONSE_KEM_BYTES[kem.alg] !== kem.ek.length) return fail("bad_response_kem");
  const offer = concatBytes(Uint8Array.of(kem.alg), p256, kem.ek);
  if (!RESPONSE_ALGS_SEALABLE.includes(kem.alg)) return ok(offer);
  const parsed = parseOffer(offer);
  return parsed.ok ? ok(offer) : fail(`bad_response_offer_${parsed.reason}`);
}

/** An `OpportunityKey` value: the poster's account and an id from 1 up. */
export function decodeOpportunityKey(value: AleoValue): Result<OpportunityKey, string> {
  const s = exactStruct(value, KEY_MEMBERS);
  if (!s.ok) return s;
  const poster = addressIn(s.value.poster);
  const id = numberIn(s.value.id, OPPORTUNITY_KEY_STRUCT.id);
  if (poster === null || id === null) return fail("wrong_type");
  return isOpportunityId(id) ? ok({ poster, id }) : fail("bad_opportunity_id");
}

type Loaded = Ok<ChainOpportunity | null> | ReadFailure | BadValue;

/** One opportunity: its value, body and response key, and the name check, at `height`. `field` is the field index it was listed under, if any: it must be the opportunity's own. */
async function loadOpportunity(context: ChainContext, programId: string, key: OpportunityKey, height: number, options: ReadOptions, field?: number): Promise<Loaded> {
  const keyText = opportunityKeyText(key.poster, key.id);
  if (keyText === null) return badValue("bad_key");
  const explorer = context.explorer;
  const [o, b, k] = await Promise.all([
    explorer.mapping(programId, "opportunities", keyText, options),
    explorer.mapping(programId, "bodies", keyText, options),
    explorer.mapping(programId, "response_kems", keyText, options),
  ]);
  if (!o.ok) return o;
  if (!o.value.present) return ok(null);
  if (!b.ok) return b;
  if (!k.ok) return k;
  const parts = decodeOpportunityValue(o.value.value);
  if (!parts.ok) return badValue(parts.reason);
  if (parts.value.poster !== key.poster) return badValue("poster_does_not_match_key");
  if (field !== undefined && parts.value.fieldOfWork !== field) return badValue("field_does_not_match_index");
  if (!b.value.present) return badValue("body_missing");
  const body = decodeOpportunityBody(b.value.value);
  if (!body.ok) return badValue(body.reason);
  if (!k.value.present) return badValue("response_kem_missing");
  const kem = decodeResponseKemValue(k.value.value);
  if (!kem.ok) return badValue(kem.reason);
  const offer = responseOfferOf(parts.value.responseKey, kem.value);
  if (!offer.ok) return badValue(offer.reason);
  const businessName = await checkName(context, parts.value.business, key.poster, options);
  return ok({
    ...parts.value,
    key,
    body: body.value,
    responseOffer: offer.value,
    responseAlg: kem.value.alg,
    status: opportunityStatusAt(parts.value.stored, parts.value.expiresAt, height),
    height,
    businessName,
  });
}

/** Whether `poster` still holds `business`: `owner_of` read by the name's key, computed here from the name the opportunity publishes. */
async function checkName(context: ChainContext, business: string, poster: string, options: ReadOptions): Promise<NameCheck> {
  const owner = await readMapping(context, NAMES_PROGRAM, "owner_of", nameMappingKey(business), (v) => {
    const a = addressIn(v);
    return a === null ? fail("not_an_address") : ok(a);
  }, options);
  if (!owner.ok) return "unchecked";
  return owner.value === poster ? "held" : "not_held";
}

/** Options for reading opportunities: the height to work statuses out at (read from the chain when not given). */
export type OpportunityReadOptions = ReadOptions & { readonly height?: number };

async function heightFor(explorer: Explorer, options: OpportunityReadOptions): Promise<Ok<number> | ReadFailure | BadValue> {
  if (options.height !== undefined) return isWhole(options.height, 0, 0xffff_ffff) ? ok(options.height) : badValue("bad_height");
  return explorer.latestHeight(options.signal ? { signal: options.signal } : {});
}

const readOptionsOf = (o: OpportunityReadOptions): ReadOptions => ({ ...(o.signal ? { signal: o.signal } : {}), ...(o.fresh ? { fresh: o.fresh } : {}) });
const notDeployed = (): NotDeployed => ({ ok: false, reason: "not_deployed", program: OPPORTUNITIES_PROGRAM });

/** One opportunity by its poster and id, or null when there is none. */
export async function readOpportunity(
  context: ChainContext,
  poster: string,
  id: bigint,
  options: OpportunityReadOptions = {},
): Promise<ReaderResult<ChainOpportunity | null, "bad_address" | "bad_opportunity_id">> {
  if (!isAddress(poster)) return badInput("bad_address");
  if (!isOpportunityId(id)) return badInput("bad_opportunity_id");
  const programId = programIdIn(context, OPPORTUNITIES_PROGRAM);
  if (programId === null) return notDeployed();
  const height = await heightFor(context.explorer, options);
  if (!height.ok) return height;
  return loadOpportunity(context, programId, { poster, id }, height.value, readOptionsOf(options));
}

type CountMapping = "board_count" | "field_count" | "business_count";
type CountRead = Ok<number | null> | Fail<"bad_count"> | ReadFailure;
type KeyRead = Ok<OpportunityKey | null> | Fail<"bad_id"> | ReadFailure;

async function countOf(context: ChainContext, programId: string, mapping: CountMapping, key: string, o: ReadOptions): Promise<CountRead> {
  const r = await context.explorer.mapping(programId, mapping, key, o);
  if (!r.ok) return r;
  if (!r.value.present) return ok(null);
  const n = smallIn(r.value.value, OPPORTUNITIES_MAPPINGS[mapping].value);
  return n === null ? fail("bad_count") : ok(n);
}

/** A key read from `board_at` or `field_at`. */
async function keyFrom(explorer: Explorer, programId: string, mapping: "board_at" | "field_at", key: string | null, o: ReadOptions): Promise<KeyRead> {
  if (key === null) return { ok: false, reason: "bad_id" };
  const r = await explorer.mapping(programId, mapping, key, o);
  if (!r.ok) return r;
  if (!r.value.present) return ok(null);
  const k = decodeOpportunityKey(r.value.value);
  return k.ok ? ok(k.value) : { ok: false, reason: "bad_id" };
}

function opportunitySource(
  context: ChainContext,
  programId: string,
  height: number,
  count: (o: ReadOptions) => Promise<CountRead>,
  keyAt: (index: number, o: ReadOptions) => Promise<KeyRead>,
  field?: number,
): ListSource<ChainOpportunity> {
  const keys = new Map<string, OpportunityKey>();
  return {
    count,
    async idAt(index, o) {
      const k = await keyAt(index, o);
      if (!k.ok || k.value === null) return k as Ok<null> | Fail<"bad_id"> | ReadFailure;
      const text = opportunityKeyText(k.value.poster, k.value.id);
      if (text === null) return { ok: false, reason: "bad_id" };
      keys.set(text, k.value);
      return ok(text);
    },
    async item(text, o) {
      const key = keys.get(text);
      if (!key) return { ok: false, reason: "bad_item" };
      const loaded = await loadOpportunity(context, programId, key, height, o, field);
      if (!loaded.ok) return loaded.reason === "bad_value" ? { ok: false, reason: "bad_item" } : (loaded as ReadFailure);
      return loaded;
    },
  };
}

export type OpportunityPageOptions = OpportunityReadOptions & { readonly size: number; readonly before?: number; readonly concurrency?: number };

type OpportunityPage = Promise<Ok<Page<ChainOpportunity>> | PageFailure | NotDeployed | ReadFailure | BadValue>;

const pageOptions = (o: { size: number; before?: number; concurrency?: number; signal?: AbortSignal }, before?: number) => ({
  size: o.size,
  ...(before !== undefined ? { before } : {}),
  ...(o.concurrency !== undefined ? { concurrency: o.concurrency } : {}),
  ...(o.signal ? { signal: o.signal } : {}),
});

async function setup(context: ChainContext, options: OpportunityReadOptions): Promise<Ok<{ programId: string; height: number }> | NotDeployed | ReadFailure | BadValue> {
  const programId = programIdIn(context, OPPORTUNITIES_PROGRAM);
  if (programId === null) return notDeployed();
  const height = await heightFor(context.explorer, options);
  if (!height.ok) return height;
  return ok({ programId, height: height.value });
}

/** The list of one field index: `field_count[f]`, then `field_at[{f, i}]`, each opportunity checked to be in that field. */
const fieldSource = (context: ChainContext, programId: string, height: number, field: number) =>
  opportunitySource(
    context,
    programId,
    height,
    (o) => countOf(context, programId, "field_count", lit("u8", field), o),
    (index, o) => keyFrom(context.explorer, programId, "field_at", opportunityFieldSlotText(field, index), o),
    field,
  );

/**
 * A page of the whole board, newest first: `board_count[0u8]`, then `board_at[n - 1]` down, and
 * each opportunity with its body, response key and the name check. One bad opportunity is a gap
 * at its place, never a blank board.
 */
export async function readOpportunityBoardPage(context: ChainContext, options: OpportunityPageOptions): OpportunityPage {
  const s = await setup(context, options);
  if (!s.ok) return s;
  const { programId, height } = s.value;
  const source = opportunitySource(
    context,
    programId,
    height,
    (o) => countOf(context, programId, "board_count", lit("u8", 0), o),
    (index, o) => keyFrom(context.explorer, programId, "board_at", lit("u32", index), o),
  );
  return readPage(source, pageOptions(options, options.before));
}

/** A page of one business account's own opportunities, newest first: `business_count[account]`, then `business_at[{account, i}]`. */
export async function readBusinessOpportunities(context: ChainContext, account: string, options: OpportunityPageOptions): Promise<Awaited<OpportunityPage> | ReturnType<typeof badInput<"bad_address">>> {
  if (!isAddress(account)) return badInput("bad_address");
  const s = await setup(context, options);
  if (!s.ok) return s;
  const { programId, height } = s.value;
  const source = opportunitySource(
    context,
    programId,
    height,
    (o) => countOf(context, programId, "business_count", account, o),
    async (index, o) => {
      const slot = opportunityBusinessSlotText(account, index);
      if (slot === null) return { ok: false, reason: "bad_id" };
      const r = await context.explorer.mapping(programId, "business_at", slot, o);
      if (!r.ok) return r;
      if (!r.value.present) return ok(null);
      const id = numberIn(r.value.value, OPPORTUNITIES_MAPPINGS.business_at.value);
      return id === null || !isOpportunityId(id) ? { ok: false, reason: "bad_id" } : ok({ poster: account, id });
    },
  );
  return readPage(source, pageOptions(options, options.before));
}

/** Which list a merged entry came from: the field asked for, or field 0 (open to any field). */
export type FieldList = "field" | "any";

/** Where the next page of a field's view starts: the `before` index of each list; 0 when that list is read to its start. */
export type FieldCursor = { readonly field: number; readonly any: number };

export type FieldPage = {
  /**
   * How many opportunities each list has ever had, as read for this page; null for a list this page
   * did not read: one its cursor says is read to its start, and `field` when field 0 is asked for
   * alone. A page that shows a count keeps it from the first page.
   */
  readonly totals: { readonly field: number | null; readonly any: number | null };
  /** This page, newest first, each entry with the list it came from and its index there. */
  readonly entries: readonly { readonly from: FieldList; readonly entry: PageEntry<ChainOpportunity> }[];
  /** The cursor for the next, older page, or null when both lists are read to their start. */
  readonly next: FieldCursor | null;
};

export type FieldPageOptions = OpportunityReadOptions & { readonly size: number; readonly before?: FieldCursor; readonly concurrency?: number };

/**
 * A page of the opportunities a business in field `fieldOfWork` can answer, newest first: that
 * field's index merged with field 0's (open to any field) by `posted_at`. Field 0 alone gives only
 * those open to any field. Within one list the order is the index's, oldest first on chain, so
 * newest first here; between the lists the later `posted_at` comes first, and on a tie the field's
 * own. A gap has no height: it keeps its place in its own list, right after the entry before it.
 *
 * It reads up to `size` entries of each list and keeps `size` in all, so a page costs up to twice
 * the reads of one list's page. One bad entry is a gap; a failure to read either count fails the
 * page; an opportunity listed under a field that is not its own is a `bad_item` gap.
 */
export async function readFieldOpportunities(
  context: ChainContext,
  fieldOfWork: number,
  options: FieldPageOptions,
): Promise<Ok<FieldPage> | PageFailure | NotDeployed | ReadFailure | BadValue | ReturnType<typeof badInput<"bad_field_of_work" | "bad_cursor">>> {
  if (!isOpportunityField(fieldOfWork)) return badInput("bad_field_of_work");
  const before = options.before;
  if (before !== undefined && (typeof before !== "object" || before === null || !isWhole(before.field, 0, 0xffff_ffff) || !isWhole(before.any, 0, 0xffff_ffff))) return badInput("bad_cursor");
  const s = await setup(context, options);
  if (!s.ok) return s;
  const { programId, height } = s.value;
  const merged = fieldOfWork !== ANY_FIELD;
  const empty: Ok<Page<ChainOpportunity>> = ok({ total: 0, entries: [], next: null });
  const readList = (field: number, at: number | undefined) =>
    at === 0 ? Promise.resolve(empty) : readPage(fieldSource(context, programId, height, field), pageOptions({ size: options.size, ...(options.concurrency !== undefined ? { concurrency: options.concurrency } : {}), ...(options.signal ? { signal: options.signal } : {}) }, at));
  const [own, any] = await Promise.all([merged ? readList(fieldOfWork, before?.field) : Promise.resolve(empty), readList(ANY_FIELD, before?.any)]);
  if (!own.ok) return own;
  if (!any.ok) return any;
  const lists: Record<FieldList, readonly PageEntry<ChainOpportunity>[]> = { field: own.value.entries, any: any.value.entries };
  const at: Record<FieldList, number> = { field: 0, any: 0 };
  const entries: { from: FieldList; entry: PageEntry<ChainOpportunity> }[] = [];
  const postedAt = (e: PageEntry<ChainOpportunity>) => (e.kind === "item" ? e.item.postedAt : null);
  while (entries.length < options.size) {
    const a = lists.field[at.field];
    const b = lists.any[at.any];
    if (a === undefined && b === undefined) break;
    let from: FieldList;
    if (a === undefined) from = "any";
    else if (b === undefined) from = "field";
    else if (postedAt(a) === null) from = "field";
    else if (postedAt(b) === null) from = "any";
    else from = postedAt(b)! > postedAt(a)! ? "any" : "field";
    entries.push({ from, entry: lists[from][at[from]]! });
    at[from] += 1;
  }
  // Each list's next start: below the last entry this page took from it; where it took none, where it began.
  const nextOf = (from: FieldList, page: Page<ChainOpportunity>, start: number | undefined): number => {
    if (start === 0) return 0;
    if (at[from] === 0) return Math.min(start ?? page.total, page.total);
    return lists[from][at[from] - 1]!.index;
  };
  const next = { field: merged ? nextOf("field", own.value, before?.field) : 0, any: nextOf("any", any.value, before?.any) };
  const totals = { field: merged && before?.field !== 0 ? own.value.total : null, any: before?.any === 0 ? null : any.value.total };
  return ok({ totals, entries, next: next.field === 0 && next.any === 0 ? null : next });
}

const decodeU32 = (v: AleoValue): Result<number, string> => {
  const n = smallIn(v, "u32");
  return n === null ? fail("wrong_type") : ok(n);
};

/** `board_count[0u8]`: how many opportunities were ever posted (0 when never set). */
export async function readOpportunityBoardCount(context: ChainContext, options?: ReadOptions): Promise<ReaderResult<number>> {
  const r = await readMapping(context, OPPORTUNITIES_PROGRAM, "board_count", ok(lit("u8", 0)), decodeU32, options);
  return r.ok ? ok(r.value ?? 0) : r;
}

/** `open_count[account]`: how many of the account's opportunities are open, expired ones included until closed (0 when never set). */
export async function readOpportunityOpenCount(context: ChainContext, account: string, options?: ReadOptions): Promise<ReaderResult<number, "bad_address">> {
  const r = await readMapping(context, OPPORTUNITIES_PROGRAM, "open_count", isAddress(account) ? ok(account) : fail("bad_address" as const), decodeU32, options);
  return r.ok ? ok(r.value ?? 0) : r;
}

export type OpportunitySettings = {
  /** How many open opportunities one account may hold. */
  readonly openCap: number;
  /** The opportunity fee setting; `post` runs only while it is 0. */
  readonly opportunityFee: bigint;
  readonly postingAllowed: boolean;
};

/** `settings`: the open cap (unset: 10; set: 1 to 1,000) and the opportunity fee (unset: 0). */
export async function readOpportunitySettings(context: ChainContext, options?: ReadOptions): Promise<ReaderResult<OpportunitySettings>> {
  const u64 = (v: AleoValue): Result<bigint, string> => {
    const n = numberIn(v, "u64");
    return n === null ? fail("wrong_type") : ok(n);
  };
  const [cap, fee] = await Promise.all([
    readMapping(context, OPPORTUNITIES_PROGRAM, "settings", ok(lit("u8", SETTING_OPPORTUNITY_CAP)), u64, options),
    readMapping(context, OPPORTUNITIES_PROGRAM, "settings", ok(lit("u8", SETTING_OPPORTUNITY_FEE)), u64, options),
  ]);
  if (!cap.ok) return cap;
  if (!fee.ok) return fee;
  const openCap = cap.value ?? BigInt(DEFAULT_OPPORTUNITY_CAP);
  if (openCap < 1n || openCap > BigInt(MAX_OPPORTUNITY_CAP)) return badValue("bad_open_cap");
  const opportunityFee = fee.value ?? 0n;
  return ok({ openCap: Number(openCap), opportunityFee, postingAllowed: opportunityFee === 0n });
}
