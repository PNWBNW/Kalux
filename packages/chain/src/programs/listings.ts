// The listings program: the directory of business listings (its section in programs/README.md).
// Its functions (from the function table), an input builder per function, and readers of one
// listing, the directory, one field of work, one business's listings and the settings.
//
// A listing's body is bytes the app writes (headline, area, description); this file packs and
// unpacks them and nothing more. What the bytes say is the app's to encode and to check.

import { isAddress } from "../address";
import type { Explorer, ReadFailure, ReadOptions } from "../explorer";
import { structKey } from "../explorer_paths";
import { CHUNK_LIMIT } from "../field";
import { FUNCTIONS } from "../function_table";
import { fieldToName } from "../name";
import { type ListSource, type Page, type PageFailure, readPage } from "../paged_list";
import { LISTINGS_PROGRAM, NAMES_PROGRAM } from "../program_names";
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
  isWhole,
  lit,
  numberIn,
  programIdIn,
  readMapping,
  smallIn,
} from "./binding";
import type { NameCheck } from "./jobs";
import { nameInput, nameKey, nameMappingKey } from "./name_key";
import { readNameInfo } from "./names";
import { type PackedSize, decodePacked, packedInput } from "./packed_struct";

export const LISTING_LISTED = 1;
export const LISTING_WITHDRAWN = 2;
export const LISTING_REMOVED = 3;
export const LISTING_BODY_FIELDS = 48;
/** The most bytes a listing's body holds, after the app's packing and compression. */
export const LISTING_BODY_BYTES = 1_488;
export const DEFAULT_LISTING_CAP = 5;
export const MAX_LISTING_CAP = 100;
/** The keys of `settings`. */
export const SETTING_LISTING_CAP = 0;
export const SETTING_LISTING_FEE = 1;
const U64_MAX = (1n << 64n) - 1n;
const BODY_SIZE: PackedSize = { fields: LISTING_BODY_FIELDS, min: 1, max: LISTING_BODY_BYTES };

/** Every function of the listings program, from the function table. All take public inputs. */
export const LISTINGS_FUNCTIONS = FUNCTIONS[LISTINGS_PROGRAM];

export type ListingsFunction = keyof typeof LISTINGS_FUNCTIONS;
export type ListingsCall = Call<typeof LISTINGS_PROGRAM, ListingsFunction>;

/** The listings program's mappings, key and value types as the program declares them. */
export const LISTINGS_MAPPINGS = {
  listings: { key: "ListingKey", value: "Listing" },
  bodies: { key: "ListingKey", value: "Body" },
  board_count: { key: "u8", value: "u32" },
  board_at: { key: "u32", value: "ListingKey" },
  field_count: { key: "u8", value: "u32" },
  field_at: { key: "FieldSlot", value: "ListingKey" },
  business_count: { key: "address", value: "u32" },
  business_at: { key: "BusinessSlot", value: "field" },
  open_count: { key: "address", value: "u32" },
  settings: { key: "u8", value: "u64" },
} as const satisfies Record<string, MappingSpec>;

/** The program's structs: each member's name and Leo type, in the order the program declares them. */
export const LISTING_STRUCT = {
  business: "field",
  business_key: "field",
  poster: "address",
  field_of_work: "u8",
  taking_clients: "bool",
  listed_at: "u32",
  updated_at: "u32",
  status: "u8",
} as const;
export const LISTING_BODY_STRUCT = { length: "u16", words: `[field; ${LISTING_BODY_FIELDS}]` } as const;
export const LISTING_KEY_STRUCT = { poster: "address", id: "field" } as const;
export const LISTING_BUSINESS_SLOT_STRUCT = { poster: "address", index: "u32" } as const;
export const LISTING_FIELD_SLOT_STRUCT = { field_of_work: "u8", index: "u32" } as const;

const LISTING_MEMBERS = Object.keys(LISTING_STRUCT) as (keyof typeof LISTING_STRUCT)[];
const KEY_MEMBERS = Object.keys(LISTING_KEY_STRUCT) as (keyof typeof LISTING_KEY_STRUCT)[];

// Ids and keys

/** A listing id the app may use: a field from 1 to 2^248 - 1 (31 random bytes read little-endian, not all zero). */
export const isListingId = (id: unknown): id is bigint => typeof id === "bigint" && id > 0n && id < CHUNK_LIMIT;

/** A listing's key as a mapping key: `{poster: aleo1...,id: 123field}`. */
export function listingKeyText(poster: string, id: bigint): string | null {
  if (!isAddress(poster) || !isListingId(id)) return null;
  return structKey([
    ["poster", { type: "address", value: poster }],
    ["id", { type: "field", value: id }],
  ]);
}

/** A key of the per-business index: `{poster: aleo1...,index: 0u32}`. */
export function listingBusinessSlotText(poster: string, index: number): string | null {
  if (!isAddress(poster) || !isWhole(index, 0, 0xffff_ffff)) return null;
  return structKey([
    ["poster", { type: "address", value: poster }],
    ["index", { type: "u32", value: BigInt(index) }],
  ]);
}

/** A key of the per-field index: `{field_of_work: 7u8,index: 0u32}`. */
export function listingFieldSlotText(fieldOfWork: number, index: number): string | null {
  if (!isWhole(fieldOfWork, 1, 255) || !isWhole(index, 0, 0xffff_ffff)) return null;
  return structKey([
    ["field_of_work", { type: "u8", value: BigInt(fieldOfWork) }],
    ["index", { type: "u32", value: BigInt(index) }],
  ]);
}

// Builders

export type ListingsInputFailure = "bad_listing_id" | "bad_name" | "bad_body" | "body_too_short" | "body_too_long" | "bad_address" | "bad_cap" | "bad_fee";

const call = (fn: ListingsFunction, inputs: string[]): ListingsCall => ({ program: LISTINGS_PROGRAM, function: fn, inputs });

const idInput = (id: bigint): Result<string, ListingsInputFailure> => (isListingId(id) ? ok(lit("field", id)) : fail("bad_listing_id"));

function bodyInput(body: Uint8Array): Result<string, ListingsInputFailure> {
  const b = packedInput(body, BODY_SIZE);
  if (b.ok) return b;
  return fail(b.reason === "too_short" ? "body_too_short" : b.reason === "too_long" ? "body_too_long" : "bad_body");
}

/**
 * `publish(listing_id, business, taking_clients, body)`. The business name goes in the clear (a
 * listing publishes it); the program computes its key in its circuit and checks ownership by that
 * key, and takes the field of work from the name's entry in the names program. Refuses an id of 0
 * or 2^248 and up, a name that breaks the rule, a body of 0 or over 1,488 bytes. On chain only: a
 * listing fee setting other than 0, a signer that does not own the name or whose name is not a
 * business's, an id the signer already used, a signer already at the cap of listed listings.
 */
export function publishListingInputs(listingId: bigint, business: string, takingClients: boolean, body: Uint8Array): Result<ListingsCall, ListingsInputFailure> {
  const id = idInput(listingId);
  if (!id.ok) return id;
  const name = nameInput(business);
  if (!name.ok) return fail("bad_name");
  if (typeof takingClients !== "boolean") return fail("bad_body");
  const b = bodyInput(body);
  if (!b.ok) return b;
  return ok(call("publish", [id.value, name.value, String(takingClients), b.value]));
}

/**
 * `update(listing_id, taking_clients, body)`. On chain only: the signer has no listing with that
 * id, it is not listed, the signer no longer owns the business name, or the name's field of work
 * is no longer the listing's.
 */
export function updateListingInputs(listingId: bigint, takingClients: boolean, body: Uint8Array): Result<ListingsCall, ListingsInputFailure> {
  const id = idInput(listingId);
  if (!id.ok) return id;
  if (typeof takingClients !== "boolean") return fail("bad_body");
  const b = bodyInput(body);
  if (!b.ok) return b;
  return ok(call("update", [id.value, String(takingClients), b.value]));
}

/** `withdraw(listing_id)`. On chain only: the signer has no listing with that id, or it is not listed. */
export function withdrawListingInputs(listingId: bigint): Result<ListingsCall, ListingsInputFailure> {
  const id = idInput(listingId);
  return id.ok ? ok(call("withdraw", [id.value])) : id;
}

/** `remove(poster, listing_id)`, the admin's. On chain only: a call that is not the admin's own, no such listing, one already removed. */
export function removeListingInputs(poster: string, listingId: bigint): Result<ListingsCall, ListingsInputFailure> {
  if (!isAddress(poster)) return fail("bad_address");
  const id = idInput(listingId);
  return id.ok ? ok(call("remove", [poster, id.value])) : id;
}

/** `set_open_cap(cap)`, the admin's: 1 to 100. On chain only: a call that is not the admin's own. */
export function setListingCapInputs(cap: number): Result<ListingsCall, ListingsInputFailure> {
  return isWhole(cap, 1, MAX_LISTING_CAP) ? ok(call("set_open_cap", [lit("u64", cap)])) : fail("bad_cap");
}

/** `set_listing_fee(fee)`, the admin's: any u64. Anything but 0 stops new listings. On chain only: a call that is not the admin's own. */
export function setListingFeeInputs(fee: bigint | number): Result<ListingsCall, ListingsInputFailure> {
  const n = typeof fee === "number" ? (Number.isSafeInteger(fee) ? BigInt(fee) : -1n) : fee;
  return typeof n === "bigint" && n >= 0n && n <= U64_MAX ? ok(call("set_listing_fee", [lit("u64", n)])) : fail("bad_fee");
}

// Reading

export type ListingKey = { readonly poster: string; readonly id: bigint };

export type ListingParts = {
  readonly business: string;
  readonly businessKey: bigint;
  readonly poster: string;
  readonly fieldOfWork: number;
  readonly takingClients: boolean;
  readonly listedAt: number;
  readonly updatedAt: number;
  readonly stored: "listed" | "withdrawn" | "removed";
};

export type ChainListing = ListingParts & {
  readonly key: ListingKey;
  /**
   * The body's bytes, exactly as published; the app decodes them. Empty when the listing is
   * withdrawn or removed and its stored body is missing or not what packing makes.
   */
  readonly body: Uint8Array;
  /**
   * `held` while `owner_of[business_key]` is the poster and `info[business_key]` is a business name
   * in the listing's field of work; `not_held` once either is not; `unchecked` when the names
   * program could not be read.
   */
  readonly businessName: NameCheck;
};

const STORED = { [LISTING_LISTED]: "listed", [LISTING_WITHDRAWN]: "withdrawn", [LISTING_REMOVED]: "removed" } as Readonly<Record<number, ListingParts["stored"]>>;

/** A `Listing` value, strictly: every member there and of its type, a business that is a valid name whose key is the stored key, a field of work, heights in order. */
export function decodeListingValue(value: AleoValue): Result<ListingParts, string> {
  const s = exactStruct(value, LISTING_MEMBERS);
  if (!s.ok) return s;
  const m = s.value;
  const businessField = numberIn(m.business, "field");
  const business = businessField === null ? fail("not_a_name") : fieldToName(businessField);
  if (!business.ok) return fail("bad_business_name");
  const storedKey = numberIn(m.business_key, "field");
  const key = nameKey(business.value);
  if (storedKey === null || !key.ok || storedKey !== key.value) return fail("business_key_does_not_match");
  const poster = addressIn(m.poster);
  const fieldOfWork = smallIn(m.field_of_work, "u8");
  const taking = m.taking_clients;
  const [listedAt, updatedAt, status] = [smallIn(m.listed_at, "u32"), smallIn(m.updated_at, "u32"), smallIn(m.status, "u8")];
  if (poster === null || fieldOfWork === null || listedAt === null || updatedAt === null || status === null) return fail("wrong_type");
  if (taking === undefined || taking.kind !== "literal" || taking.literal.type !== "bool" || taking.visibility !== undefined) return fail("wrong_type");
  if (fieldOfWork < 1) return fail("bad_field_of_work");
  const stored = STORED[status];
  if (stored === undefined) return fail("bad_status");
  if (updatedAt < listedAt) return fail("bad_heights");
  return ok({ business: business.value, businessKey: storedKey, poster, fieldOfWork, takingClients: taking.literal.value, listedAt, updatedAt, stored });
}

/** A listing's body value: its length 1 to 1,488, exactly 48 fields, and the bytes exactly as packed. */
export const decodeListingBody = (value: AleoValue): Result<Uint8Array<ArrayBuffer>, string> => decodePacked(value, BODY_SIZE);

/** A `ListingKey` value: the poster's account and an id this app could have made. */
export function decodeListingKey(value: AleoValue): Result<ListingKey, string> {
  const s = exactStruct(value, KEY_MEMBERS);
  if (!s.ok) return s;
  const poster = addressIn(s.value.poster);
  const id = numberIn(s.value.id, "field");
  if (poster === null || id === null) return fail("wrong_type");
  return isListingId(id) ? ok({ poster, id }) : fail("bad_listing_id");
}

type Loaded = Ok<ChainListing | null> | ReadFailure | BadValue;

async function loadListing(context: ChainContext, programId: string, key: ListingKey, options: ReadOptions): Promise<Loaded> {
  const keyText = listingKeyText(key.poster, key.id);
  if (keyText === null) return badValue("bad_key");
  const explorer = context.explorer;
  const [l, b] = await Promise.all([explorer.mapping(programId, "listings", keyText, options), explorer.mapping(programId, "bodies", keyText, options)]);
  if (!l.ok) return l;
  if (!l.value.present) return ok(null);
  if (!b.ok) return b;
  // The listing first: the program checks only a body's length, so a body packing could not have
  // made is a bad value only while the listing is listed. A withdrawn or removed one keeps its status
  // and gets an empty body, so a reader can leave it out as it would any other withdrawn or removed listing.
  const parts = decodeListingValue(l.value.value);
  if (!parts.ok) return badValue(parts.reason);
  if (parts.value.poster !== key.poster) return badValue("poster_does_not_match_key");
  const body = b.value.present ? decodeListingBody(b.value.value) : fail("body_missing");
  if (!body.ok && parts.value.stored === "listed") return badValue(body.reason);
  const businessName = await checkName(context, parts.value.business, key.poster, parts.value.fieldOfWork, options);
  return ok({ ...parts.value, key, body: body.ok ? body.value : new Uint8Array(0), businessName });
}

/**
 * Whether `poster` still holds `business` in the listing's field of work: `owner_of` names the
 * poster, and `info` says the name is a business's in `fieldOfWork`. A business that released its
 * name and took it back in another field still owns it, but its old listings stay under the old
 * field (programs/README.md, the listings section), so they read as `not_held`.
 */
async function checkName(context: ChainContext, business: string, poster: string, fieldOfWork: number, options: ReadOptions): Promise<NameCheck> {
  const [owner, info] = await Promise.all([
    readMapping(context, NAMES_PROGRAM, "owner_of", nameMappingKey(business), (v) => {
      const a = addressIn(v);
      return a === null ? fail("not_an_address") : ok(a);
    }, options),
    readNameInfo(context, business, options),
  ]);
  if (!owner.ok) return "unchecked";
  if (owner.value !== poster) return "not_held";
  if (!info.ok) return "unchecked";
  const held = info.value !== null && info.value.kind === "business" && info.value.fieldOfWorkCode === fieldOfWork;
  return held ? "held" : "not_held";
}

/** One listing by its poster and id, or null when there is none. */
export async function readListing(context: ChainContext, poster: string, id: bigint, options: ReadOptions = {}): Promise<ReaderResult<ChainListing | null, "bad_address" | "bad_listing_id">> {
  if (!isAddress(poster)) return badInput("bad_address");
  if (!isListingId(id)) return badInput("bad_listing_id");
  const programId = programIdIn(context, LISTINGS_PROGRAM);
  if (programId === null) return { ok: false, reason: "not_deployed", program: LISTINGS_PROGRAM };
  return loadListing(context, programId, { poster, id }, options);
}

type CountMapping = "board_count" | "field_count" | "business_count";

async function countOf(context: ChainContext, programId: string, mapping: CountMapping, key: string, o: ReadOptions): Promise<Ok<number | null> | Fail<"bad_count"> | ReadFailure> {
  const r = await context.explorer.mapping(programId, mapping, key, o);
  if (!r.ok) return r;
  if (!r.value.present) return ok(null);
  const n = smallIn(r.value.value, "u32");
  return n === null ? fail("bad_count") : ok(n);
}

function listingSource(
  context: ChainContext,
  programId: string,
  count: (o: ReadOptions) => Promise<Ok<number | null> | Fail<"bad_count"> | ReadFailure>,
  keyAt: (index: number, o: ReadOptions) => Promise<Ok<ListingKey | null> | Fail<"bad_id"> | ReadFailure>,
): ListSource<ChainListing> {
  const keys = new Map<string, ListingKey>();
  return {
    count,
    async idAt(index, o) {
      const k = await keyAt(index, o);
      if (!k.ok || k.value === null) return k as Ok<null> | Fail<"bad_id"> | ReadFailure;
      const text = listingKeyText(k.value.poster, k.value.id);
      if (text === null) return { ok: false, reason: "bad_id" };
      keys.set(text, k.value);
      return ok(text);
    },
    async item(text, o) {
      const key = keys.get(text);
      if (!key) return { ok: false, reason: "bad_item" };
      const loaded = await loadListing(context, programId, key, o);
      if (!loaded.ok) return loaded.reason === "bad_value" ? { ok: false, reason: "bad_item" } : (loaded as ReadFailure);
      return loaded;
    },
  };
}

/** A key read from `board_at` or `field_at`. */
async function keyFrom(explorer: Explorer, programId: string, mapping: "board_at" | "field_at", key: string | null, o: ReadOptions): Promise<Ok<ListingKey | null> | Fail<"bad_id"> | ReadFailure> {
  if (key === null) return { ok: false, reason: "bad_id" };
  const r = await explorer.mapping(programId, mapping, key, o);
  if (!r.ok) return r;
  if (!r.value.present) return ok(null);
  const k = decodeListingKey(r.value.value);
  return k.ok ? ok(k.value) : { ok: false, reason: "bad_id" };
}

export type ListingPageOptions = ReadOptions & { readonly size: number; readonly before?: number; readonly concurrency?: number };

type ListingPage = Promise<Ok<Page<ChainListing>> | PageFailure | NotDeployed>;

const notDeployed = (): NotDeployed => ({ ok: false, reason: "not_deployed", program: LISTINGS_PROGRAM });

const pageOptions = (o: ListingPageOptions) => ({
  size: o.size,
  ...(o.before !== undefined ? { before: o.before } : {}),
  ...(o.concurrency !== undefined ? { concurrency: o.concurrency } : {}),
  ...(o.signal ? { signal: o.signal } : {}),
});

/** A page of the whole directory, newest first: `board_count[0u8]`, then `board_at[n - 1]` down. One bad listing is a gap at its place. */
export async function readListingBoardPage(context: ChainContext, options: ListingPageOptions): ListingPage {
  const programId = programIdIn(context, LISTINGS_PROGRAM);
  if (programId === null) return notDeployed();
  const source = listingSource(
    context,
    programId,
    (o) => countOf(context, programId, "board_count", lit("u8", 0), o),
    (index, o) => keyFrom(context.explorer, programId, "board_at", lit("u32", index), o),
  );
  return readPage(source, pageOptions(options));
}

/** A page of one field of work's listings, newest first: `field_count[f]`, then `field_at[{f, i}]`. */
export async function readFieldListings(context: ChainContext, fieldOfWork: number, options: ListingPageOptions): Promise<Awaited<ListingPage> | ReturnType<typeof badInput<"bad_field_of_work">>> {
  if (!isWhole(fieldOfWork, 1, 255)) return badInput("bad_field_of_work");
  const programId = programIdIn(context, LISTINGS_PROGRAM);
  if (programId === null) return notDeployed();
  const source = listingSource(
    context,
    programId,
    (o) => countOf(context, programId, "field_count", lit("u8", fieldOfWork), o),
    (index, o) => keyFrom(context.explorer, programId, "field_at", listingFieldSlotText(fieldOfWork, index), o),
  );
  return readPage(source, pageOptions(options));
}

/** A page of one business account's listings, newest first: `business_count[account]`, then `business_at[{account, i}]`. */
export async function readBusinessListings(context: ChainContext, account: string, options: ListingPageOptions): Promise<Awaited<ListingPage> | ReturnType<typeof badInput<"bad_address">>> {
  if (!isAddress(account)) return badInput("bad_address");
  const programId = programIdIn(context, LISTINGS_PROGRAM);
  if (programId === null) return notDeployed();
  const source = listingSource(
    context,
    programId,
    (o) => countOf(context, programId, "business_count", account, o),
    async (index, o) => {
      const slot = listingBusinessSlotText(account, index);
      if (slot === null) return { ok: false, reason: "bad_id" };
      const r = await context.explorer.mapping(programId, "business_at", slot, o);
      if (!r.ok) return r;
      if (!r.value.present) return ok(null);
      const id = numberIn(r.value.value, "field");
      return id === null || !isListingId(id) ? { ok: false, reason: "bad_id" } : ok({ poster: account, id });
    },
  );
  return readPage(source, pageOptions(options));
}

/** `open_count[account]`: how many of the account's listings are listed (0 when never set). */
export async function readListingOpenCount(context: ChainContext, account: string, options?: ReadOptions): Promise<ReaderResult<number, "bad_address">> {
  const decode = (v: AleoValue): Result<number, string> => {
    const n = smallIn(v, "u32");
    return n === null ? fail("wrong_type") : ok(n);
  };
  const r = await readMapping(context, LISTINGS_PROGRAM, "open_count", isAddress(account) ? ok(account) : fail("bad_address" as const), decode, options);
  return r.ok ? ok(r.value ?? 0) : r;
}

export type ListingSettings = {
  /** How many listed listings one account may hold. */
  readonly openCap: number;
  /** The listing fee setting; `publish` runs only while it is 0. */
  readonly listingFee: bigint;
  readonly publishingAllowed: boolean;
};

/** `settings`: the cap of listed listings (unset: 5; set: 1 to 100) and the listing fee (unset: 0). */
export async function readListingSettings(context: ChainContext, options?: ReadOptions): Promise<ReaderResult<ListingSettings>> {
  const u64 = (v: AleoValue): Result<bigint, string> => {
    const n = numberIn(v, "u64");
    return n === null ? fail("wrong_type") : ok(n);
  };
  const [cap, fee] = await Promise.all([
    readMapping(context, LISTINGS_PROGRAM, "settings", ok(lit("u8", SETTING_LISTING_CAP)), u64, options),
    readMapping(context, LISTINGS_PROGRAM, "settings", ok(lit("u8", SETTING_LISTING_FEE)), u64, options),
  ]);
  if (!cap.ok) return cap;
  if (!fee.ok) return fee;
  const openCap = cap.value ?? BigInt(DEFAULT_LISTING_CAP);
  if (openCap < 1n || openCap > BigInt(MAX_LISTING_CAP)) return badValue("bad_open_cap");
  const listingFee = fee.value ?? 0n;
  return ok({ openCap: Number(openCap), listingFee, publishingAllowed: listingFee === 0n });
}
