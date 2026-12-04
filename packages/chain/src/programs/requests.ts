// The requests program: customers' requests for work, one field of work each, and businesses'
// sealed answers (its section in programs/README.md). Its functions (from the function table), an
// input builder per function, a request's id from its secret, and readers of one request, the
// board, one field of work, a request's answers and the settings.
//
// What is and is not private, as the program does it:
//   - A request's body is public bytes. Anyone who reads the chain can read it; the app lists it
//     only on its field's board and must keep anything naming the customer out of it.
//   - The customer's account is never an input and never stored. A request is keyed by its id,
//     the hash of a secret only the customer holds; `post` and `close` take the secret as a private
//     input and compute the id in their circuit. The transaction still shows who paid its fee
//     when the fee is public.
//   - An answer is sealed by the business's app to the request's answer key before it is sent;
//     this file packs and unpacks those bytes and nothing more. Which business answered which
//     request is public.

import { sha3_256 } from "@kalux/crypto";
import { isAddress } from "../address";
import type { Explorer, ReadFailure, ReadOptions } from "../explorer";
import { structKey } from "../explorer_paths";
import { CHUNK_LIMIT, FIELD_BYTES, bigintToBytesLE, bytesToBigintLE } from "../field";
import { FUNCTIONS } from "../function_table";
import { type ListSource, type Page, type PageFailure, readPage } from "../paged_list";
import { REQUESTS_PROGRAM } from "../program_names";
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
  fieldsIn,
  isWhole,
  lit,
  numberIn,
  programIdIn,
  readMapping,
  smallIn,
} from "./binding";
import { type PackedSize, decodePacked, packedInput } from "./packed_struct";
import { unpackBytes } from "../packing";

export const REQUEST_OPEN = 1;
export const REQUEST_CLOSED = 2;
export const REQUEST_REMOVED = 3;
/** The program counts a day as 28,800 blocks (one every 3 seconds). */
export const REQUEST_BLOCKS_PER_DAY = 28_800;
export const REQUEST_MAX_DAYS = 30;
export const REQUEST_BODY_FIELDS = 48;
export const REQUEST_BODY_BYTES = 1_488;
export const ANSWER_KEY_FIELDS = 52;
/** The least an answer key may be: a compressed P-256 public key. */
export const ANSWER_KEY_MIN_BYTES = 33;
/** The most an answer key may be: room for a P-256 public key and an ML-KEM-1024 encapsulation key (1,568 bytes). */
export const ANSWER_KEY_BYTES = 1_612;
export const REPLY_FIELDS = 96;
export const REPLY_BYTES = 2_976;
/** The domain tag of a request's id. Written out here and, as bytes, in the program's source. */
export const REQUEST_ID_TAG = "KALUX::REQUEST_ID::v1";
/** The key of `settings`. */
export const SETTING_REQUEST_FEE = 0;
const U64_MAX = (1n << 64n) - 1n;

const BODY_SIZE: PackedSize = { fields: REQUEST_BODY_FIELDS, min: 1, max: REQUEST_BODY_BYTES };
const KEY_SIZE: PackedSize = { fields: ANSWER_KEY_FIELDS, min: ANSWER_KEY_MIN_BYTES, max: ANSWER_KEY_BYTES };
const REPLY_SIZE: PackedSize = { fields: REPLY_FIELDS, min: 1, max: REPLY_BYTES };

/** Every function of the requests program, from the function table. */
export const REQUESTS_FUNCTIONS = FUNCTIONS[REQUESTS_PROGRAM];

export type RequestsFunction = keyof typeof REQUESTS_FUNCTIONS;
export type RequestsCall = Call<typeof REQUESTS_PROGRAM, RequestsFunction>;

/** The requests program's mappings, key and value types as the program declares them. */
export const REQUESTS_MAPPINGS = {
  requests: { key: "field", value: "Request" },
  bodies: { key: "field", value: "Body" },
  answer_keys: { key: "field", value: "AnswerKey" },
  board_count: { key: "u8", value: "u32" },
  board_at: { key: "u32", value: "field" },
  field_count: { key: "u8", value: "u32" },
  field_at: { key: "FieldSlot", value: "field" },
  answers: { key: "AnswerRef", value: "Answer" },
  answer_count: { key: "field", value: "u32" },
  answer_at: { key: "AnswerSlot", value: "address" },
  settings: { key: "u8", value: "u64" },
} as const satisfies Record<string, MappingSpec>;

/** The program's structs: each member's name and Leo type, in the order the program declares them. */
export const REQUEST_STRUCT = { field_of_work: "u8", posted_at: "u32", updated_at: "u32", expires_at: "u32", status: "u8" } as const;
export const REQUEST_BODY_STRUCT = { length: "u16", words: `[field; ${REQUEST_BODY_FIELDS}]` } as const;
export const ANSWER_KEY_STRUCT = { length: "u16", words: `[field; ${ANSWER_KEY_FIELDS}]` } as const;
export const REPLY_STRUCT = { length: "u16", words: `[field; ${REPLY_FIELDS}]` } as const;
export const ANSWER_STRUCT = { business_key: "field", answered_at: "u32", length: "u16", words: `[field; ${REPLY_FIELDS}]` } as const;
export const ANSWER_REF_STRUCT = { request: "field", business: "address" } as const;
export const ANSWER_SLOT_STRUCT = { request: "field", index: "u32" } as const;
export const REQUEST_FIELD_SLOT_STRUCT = { field_of_work: "u8", index: "u32" } as const;

const REQUEST_MEMBERS = Object.keys(REQUEST_STRUCT) as (keyof typeof REQUEST_STRUCT)[];
const ANSWER_MEMBERS = Object.keys(ANSWER_STRUCT) as (keyof typeof ANSWER_STRUCT)[];

// The secret and the id

const TAG_BYTES = Uint8Array.from(REQUEST_ID_TAG, (c) => c.charCodeAt(0));

/** A secret the program accepts: a field from 1 to 2^248 - 1 (31 random bytes read little-endian, not all zero). */
export const isRequestSecret = (secret: unknown): secret is bigint => typeof secret === "bigint" && secret > 0n && secret < CHUNK_LIMIT;

/** A request id as the program makes it: a field from 0 to 2^248 - 1. */
export const isRequestId = (id: unknown): id is bigint => typeof id === "bigint" && id >= 0n && id < CHUNK_LIMIT;

/** A secret from 31 bytes (from the platform's random source, kept in the vault). Refuses any other length and all zeros. */
export function requestSecretFrom(bytes: Uint8Array): Result<bigint, "bad_secret"> {
  if (!(bytes instanceof Uint8Array) || bytes.length !== FIELD_BYTES) return fail("bad_secret");
  const secret = bytesToBigintLE(bytes);
  return secret === 0n ? fail("bad_secret") : ok(secret);
}

/**
 * A request's id, as `post` and `close` compute it in their circuit: the first 31 bytes of
 * SHA3-256( utf8(REQUEST_ID_TAG) || the secret's 31 bytes, little-endian ), read as a
 * little-endian unsigned integer. Refuses a secret of 0 or 2^248 and up, as the program does.
 */
export function requestId(secret: bigint): Result<bigint, "bad_secret"> {
  if (!isRequestSecret(secret)) return fail("bad_secret");
  const bytes = bigintToBytesLE(secret, FIELD_BYTES);
  if (bytes === null) return fail("bad_secret");
  const input = new Uint8Array(TAG_BYTES.length + FIELD_BYTES);
  input.set(TAG_BYTES, 0);
  input.set(bytes, TAG_BYTES.length);
  return ok(bytesToBigintLE(sha3_256(input).subarray(0, FIELD_BYTES)));
}

/** A key of the per-field index: `{field_of_work: 7u8,index: 0u32}`. */
export function requestFieldSlotText(fieldOfWork: number, index: number): string | null {
  if (!isWhole(fieldOfWork, 1, 255) || !isWhole(index, 0, 0xffff_ffff)) return null;
  return structKey([
    ["field_of_work", { type: "u8", value: BigInt(fieldOfWork) }],
    ["index", { type: "u32", value: BigInt(index) }],
  ]);
}

/** A key of `answers`: `{request: 1field,business: aleo1...}`. */
export function answerRefText(request: bigint, business: string): string | null {
  if (!isRequestId(request) || !isAddress(business)) return null;
  return structKey([
    ["request", { type: "field", value: request }],
    ["business", { type: "address", value: business }],
  ]);
}

/** A key of the per-request index of answers: `{request: 1field,index: 0u32}`. */
export function answerSlotText(request: bigint, index: number): string | null {
  if (!isRequestId(request) || !isWhole(index, 0, 0xffff_ffff)) return null;
  return structKey([
    ["request", { type: "field", value: request }],
    ["index", { type: "u32", value: BigInt(index) }],
  ]);
}

// Builders

export type RequestsInputFailure =
  | "bad_secret"
  | "bad_field_of_work"
  | "bad_days"
  | "bad_request_id"
  | "body_too_short"
  | "body_too_long"
  | "bad_body"
  | "key_too_short"
  | "key_too_long"
  | "bad_key"
  | "reply_too_short"
  | "reply_too_long"
  | "bad_reply"
  | "bad_fee";

const call = (fn: RequestsFunction, inputs: string[]): RequestsCall => ({ program: REQUESTS_PROGRAM, function: fn, inputs });

function packed(bytes: Uint8Array, size: PackedSize, short: RequestsInputFailure, long: RequestsInputFailure, bad: RequestsInputFailure): Result<string, RequestsInputFailure> {
  const p = packedInput(bytes, size);
  if (p.ok) return p;
  return fail(p.reason === "too_short" ? short : p.reason === "too_long" ? long : bad);
}

/**
 * `post(secret, field_of_work, answer_key, days, body)`. The secret is a private input: it never
 * leaves the proof, and the request's id is its hash. Refuses a secret of 0 or 2^248 and up, a
 * field of work of 0, an answer key of under 33 or over 1,612 bytes, 0 or over 30 days, a body of
 * 0 or over 1,488 bytes. The key's layout is the app's: the program checks only its length. On
 * chain only: a request fee setting other than 0, an id already posted.
 */
export function postRequestInputs(secret: bigint, fieldOfWork: number, answerKey: Uint8Array, days: number, body: Uint8Array): Result<RequestsCall, RequestsInputFailure> {
  if (!isRequestSecret(secret)) return fail("bad_secret");
  if (!isWhole(fieldOfWork, 1, 255)) return fail("bad_field_of_work");
  const key = packed(answerKey, KEY_SIZE, "key_too_short", "key_too_long", "bad_key");
  if (!key.ok) return key;
  if (!isWhole(days, 1, REQUEST_MAX_DAYS)) return fail("bad_days");
  const b = packed(body, BODY_SIZE, "body_too_short", "body_too_long", "bad_body");
  if (!b.ok) return b;
  return ok(call("post", [lit("field", secret), lit("u8", fieldOfWork), key.value, lit("u8", days), b.value]));
}

/** `close(secret)`, private. On chain only: no request with that secret's id, or it is not open. */
export function closeRequestInputs(secret: bigint): Result<RequestsCall, RequestsInputFailure> {
  return isRequestSecret(secret) ? ok(call("close", [lit("field", secret)])) : fail("bad_secret");
}

/**
 * `answer(request, reply)`. The reply is bytes the app already sealed to the request's answer key.
 * Refuses a reply of 0 or over 2,976 bytes. On chain only: no such request, one not open or past
 * its expiry, a signer with no name, a name that is not a business's or is in another field of
 * work, a signer that already answered it.
 */
export function answerRequestInputs(request: bigint, reply: Uint8Array): Result<RequestsCall, RequestsInputFailure> {
  if (!isRequestId(request)) return fail("bad_request_id");
  const r = packed(reply, REPLY_SIZE, "reply_too_short", "reply_too_long", "bad_reply");
  if (!r.ok) return r;
  return ok(call("answer", [lit("field", request), r.value]));
}

/** `remove(request)`, the admin's. On chain only: a call that is not the admin's own, no such request, one already removed. */
export function removeRequestInputs(request: bigint): Result<RequestsCall, RequestsInputFailure> {
  return isRequestId(request) ? ok(call("remove", [lit("field", request)])) : fail("bad_request_id");
}

/** `set_request_fee(fee)`, the admin's: any u64. Anything but 0 stops new requests. */
export function setRequestFeeInputs(fee: bigint | number): Result<RequestsCall, RequestsInputFailure> {
  const n = typeof fee === "number" ? (Number.isSafeInteger(fee) ? BigInt(fee) : -1n) : fee;
  return typeof n === "bigint" && n >= 0n && n <= U64_MAX ? ok(call("set_request_fee", [lit("u64", n)])) : fail("bad_fee");
}

// Reading

export type RequestParts = {
  readonly fieldOfWork: number;
  readonly postedAt: number;
  readonly updatedAt: number;
  readonly expiresAt: number;
  readonly stored: "open" | "closed" | "removed";
};

export type ChainRequest = RequestParts & {
  readonly id: bigint;
  /** The body's bytes, exactly as posted; the app decodes them. */
  readonly body: Uint8Array;
  /** The key answers are sealed to, exactly as posted; the app reads its layout. */
  readonly answerKey: Uint8Array;
};

const STORED = { [REQUEST_OPEN]: "open", [REQUEST_CLOSED]: "closed", [REQUEST_REMOVED]: "removed" } as Readonly<Record<number, RequestParts["stored"]>>;

/**
 * A `Request` value, strictly: every member there and of its type, a field of work, a status the
 * program sets, heights in order (an open request's two heights equal), and an expiry the program
 * could have set (1 to 30 days of 28,800 blocks after the posting).
 */
export function decodeRequestValue(value: AleoValue): Result<RequestParts, string> {
  const s = exactStruct(value, REQUEST_MEMBERS);
  if (!s.ok) return s;
  const m = s.value;
  const fieldOfWork = smallIn(m.field_of_work, "u8");
  const [postedAt, updatedAt, expiresAt, status] = [smallIn(m.posted_at, "u32"), smallIn(m.updated_at, "u32"), smallIn(m.expires_at, "u32"), smallIn(m.status, "u8")];
  if (fieldOfWork === null || postedAt === null || updatedAt === null || expiresAt === null || status === null) return fail("wrong_type");
  if (fieldOfWork < 1) return fail("bad_field_of_work");
  const stored = STORED[status];
  if (stored === undefined) return fail("bad_status");
  if (updatedAt < postedAt) return fail("bad_heights");
  // Only close and remove change updated_at, and both change the status: an open request was never touched.
  if (stored === "open" && updatedAt !== postedAt) return fail("bad_heights");
  const span = expiresAt - postedAt;
  if (span % REQUEST_BLOCKS_PER_DAY !== 0 || span < REQUEST_BLOCKS_PER_DAY || span > REQUEST_MAX_DAYS * REQUEST_BLOCKS_PER_DAY) return fail("bad_expiry");
  return ok({ fieldOfWork, postedAt, updatedAt, expiresAt, stored });
}

/** A request's body value: its length 1 to 1,488, exactly 48 fields, and the bytes exactly as packed. */
export const decodeRequestBody = (value: AleoValue): Result<Uint8Array<ArrayBuffer>, string> => decodePacked(value, BODY_SIZE);

/** An answer key value: its length 33 to 1,612, exactly 52 fields, and the bytes exactly as packed. */
export const decodeAnswerKey = (value: AleoValue): Result<Uint8Array<ArrayBuffer>, string> => decodePacked(value, KEY_SIZE);

/** Whether a request takes answers at `height`: open, and `height` below its expiry, as `answer` checks. */
export const takesAnswers = (request: RequestParts, height: number): boolean => request.stored === "open" && height < request.expiresAt;

export type ChainAnswer = {
  readonly request: bigint;
  /** The account that answered. */
  readonly business: string;
  /** The key of that account's business name in the names program when it answered. */
  readonly businessKey: bigint;
  readonly answeredAt: number;
  /** The sealed bytes, exactly as sent; only the holder of the answer key's private half can open them. */
  readonly sealed: Uint8Array;
};

/** An `Answer` value, strictly: every member there and of its type, a name key the names program could hold, the reply's length 1 to 2,976 and its bytes exactly as packed. */
export function decodeAnswerValue(value: AleoValue): Result<Omit<ChainAnswer, "request" | "business">, string> {
  const s = exactStruct(value, ANSWER_MEMBERS);
  if (!s.ok) return s;
  const m = s.value;
  const businessKey = numberIn(m.business_key, "field");
  const answeredAt = smallIn(m.answered_at, "u32");
  const length = smallIn(m.length, "u16");
  const words = fieldsIn(m.words, REPLY_FIELDS);
  if (businessKey === null || answeredAt === null || length === null || words === null) return fail("wrong_type");
  if (businessKey >= CHUNK_LIMIT) return fail("bad_business_key");
  if (length < 1 || length > REPLY_BYTES) return fail("bad_length");
  const sealed = unpackBytes(words, length);
  if (!sealed.ok) return fail("bad_packing");
  return ok({ businessKey, answeredAt, sealed: sealed.value });
}

/** An id read from `board_at` or `field_at`: a field below 2^248. */
function decodeId(value: AleoValue): bigint | null {
  const id = numberIn(value, "field");
  return id !== null && isRequestId(id) ? id : null;
}

type Loaded = Ok<ChainRequest | null> | ReadFailure | BadValue;

async function loadRequest(explorer: Explorer, programId: string, id: bigint, options: ReadOptions): Promise<Loaded> {
  const key = lit("field", id);
  const [r, b, k] = await Promise.all([
    explorer.mapping(programId, "requests", key, options),
    explorer.mapping(programId, "bodies", key, options),
    explorer.mapping(programId, "answer_keys", key, options),
  ]);
  if (!r.ok) return r;
  if (!r.value.present) return ok(null);
  if (!b.ok) return b;
  if (!k.ok) return k;
  if (!b.value.present) return badValue("body_missing");
  if (!k.value.present) return badValue("answer_key_missing");
  const parts = decodeRequestValue(r.value.value);
  if (!parts.ok) return badValue(parts.reason);
  const body = decodeRequestBody(b.value.value);
  if (!body.ok) return badValue(body.reason);
  const answerKey = decodeAnswerKey(k.value.value);
  if (!answerKey.ok) return badValue(answerKey.reason);
  return ok({ ...parts.value, id, body: body.value, answerKey: answerKey.value });
}

/** One request by its id, with its body and answer key, or null when there is none. */
export async function readRequest(context: ChainContext, id: bigint, options: ReadOptions = {}): Promise<ReaderResult<ChainRequest | null, "bad_request_id">> {
  if (!isRequestId(id)) return badInput("bad_request_id");
  const programId = programIdIn(context, REQUESTS_PROGRAM);
  if (programId === null) return notDeployed();
  return loadRequest(context.explorer, programId, id, options);
}

/** One business's answer to one request, or null when it gave none. */
export async function readAnswer(context: ChainContext, request: bigint, business: string, options?: ReadOptions): Promise<ReaderResult<ChainAnswer | null, "bad_request_id" | "bad_address">> {
  if (!isRequestId(request)) return badInput("bad_request_id");
  if (!isAddress(business)) return badInput("bad_address");
  const key = answerRefText(request, business);
  const decode = (v: AleoValue): Result<ChainAnswer, string> => {
    const a = decodeAnswerValue(v);
    return a.ok ? ok({ ...a.value, request, business }) : a;
  };
  return readMapping(context, REQUESTS_PROGRAM, "answers", key === null ? fail("bad_request_id" as const) : ok(key), decode, options);
}

const notDeployed = (): NotDeployed => ({ ok: false, reason: "not_deployed", program: REQUESTS_PROGRAM });

async function countOf(explorer: Explorer, programId: string, mapping: "board_count" | "field_count" | "answer_count", key: string, o: ReadOptions): Promise<Ok<number | null> | Fail<"bad_count"> | ReadFailure> {
  const r = await explorer.mapping(programId, mapping, key, o);
  if (!r.ok) return r;
  if (!r.value.present) return ok(null);
  const n = smallIn(r.value.value, "u32");
  return n === null ? fail("bad_count") : ok(n);
}

function requestSource(
  explorer: Explorer,
  programId: string,
  count: (o: ReadOptions) => Promise<Ok<number | null> | Fail<"bad_count"> | ReadFailure>,
  slotKey: (index: number) => string | null,
  slotMapping: "board_at" | "field_at",
): ListSource<ChainRequest> {
  const ids = new Map<string, bigint>();
  return {
    count,
    async idAt(index, o) {
      const key = slotKey(index);
      if (key === null) return { ok: false, reason: "bad_id" };
      const r = await explorer.mapping(programId, slotMapping, key, o);
      if (!r.ok) return r;
      if (!r.value.present) return ok(null);
      const id = decodeId(r.value.value);
      if (id === null) return { ok: false, reason: "bad_id" };
      const text = lit("field", id);
      ids.set(text, id);
      return ok(text);
    },
    async item(text, o) {
      const id = ids.get(text);
      if (id === undefined) return { ok: false, reason: "bad_item" };
      const loaded = await loadRequest(explorer, programId, id, o);
      if (!loaded.ok) return loaded.reason === "bad_value" ? { ok: false, reason: "bad_item" } : (loaded as ReadFailure);
      return loaded;
    },
  };
}

export type RequestPageOptions = ReadOptions & { readonly size: number; readonly before?: number; readonly concurrency?: number };

const pageOptions = (o: RequestPageOptions) => ({
  size: o.size,
  ...(o.before !== undefined ? { before: o.before } : {}),
  ...(o.concurrency !== undefined ? { concurrency: o.concurrency } : {}),
  ...(o.signal ? { signal: o.signal } : {}),
});

type RequestPage = Promise<Ok<Page<ChainRequest>> | PageFailure | NotDeployed>;

/** A page of every request, newest first: `board_count[0u8]`, then `board_at[n - 1]` down. One bad request is a gap at its place. */
export async function readRequestBoardPage(context: ChainContext, options: RequestPageOptions): RequestPage {
  const programId = programIdIn(context, REQUESTS_PROGRAM);
  if (programId === null) return notDeployed();
  const explorer = context.explorer;
  const source = requestSource(explorer, programId, (o) => countOf(explorer, programId, "board_count", lit("u8", 0), o), (i) => lit("u32", i), "board_at");
  return readPage(source, pageOptions(options));
}

/** A page of one field of work's requests, newest first: `field_count[f]`, then `field_at[{f, i}]`. */
export async function readFieldRequests(context: ChainContext, fieldOfWork: number, options: RequestPageOptions): Promise<Awaited<RequestPage> | ReturnType<typeof badInput<"bad_field_of_work">>> {
  if (!isWhole(fieldOfWork, 1, 255)) return badInput("bad_field_of_work");
  const programId = programIdIn(context, REQUESTS_PROGRAM);
  if (programId === null) return notDeployed();
  const explorer = context.explorer;
  const source = requestSource(explorer, programId, (o) => countOf(explorer, programId, "field_count", lit("u8", fieldOfWork), o), (i) => requestFieldSlotText(fieldOfWork, i), "field_at");
  return readPage(source, pageOptions(options));
}

/** A page of one request's answers, newest first: `answer_count[id]`, then `answer_at[{id, i}]` for the account, then `answers[{id, account}]`. */
export async function readAnswersPage(context: ChainContext, request: bigint, options: RequestPageOptions): Promise<Ok<Page<ChainAnswer>> | PageFailure | NotDeployed | ReturnType<typeof badInput<"bad_request_id">>> {
  if (!isRequestId(request)) return badInput("bad_request_id");
  const programId = programIdIn(context, REQUESTS_PROGRAM);
  if (programId === null) return notDeployed();
  const explorer = context.explorer;
  const source: ListSource<ChainAnswer> = {
    count: (o) => countOf(explorer, programId, "answer_count", lit("field", request), o),
    async idAt(index, o) {
      const key = answerSlotText(request, index);
      if (key === null) return { ok: false, reason: "bad_id" };
      const r = await explorer.mapping(programId, "answer_at", key, o);
      if (!r.ok) return r;
      if (!r.value.present) return ok(null);
      const business = addressIn(r.value.value);
      return business === null ? { ok: false, reason: "bad_id" } : ok(business);
    },
    async item(business, o) {
      const key = answerRefText(request, business);
      if (key === null) return { ok: false, reason: "bad_item" };
      const r = await explorer.mapping(programId, "answers", key, o);
      if (!r.ok) return r;
      if (!r.value.present) return ok(null);
      const a = decodeAnswerValue(r.value.value);
      return a.ok ? ok({ ...a.value, request, business }) : { ok: false, reason: "bad_item" };
    },
  };
  return readPage(source, pageOptions(options));
}

export type RequestSettings = {
  /** The request fee setting; `post` runs only while it is 0. */
  readonly requestFee: bigint;
  readonly postingAllowed: boolean;
};

/** `settings`: the request fee (unset: 0). */
export async function readRequestSettings(context: ChainContext, options?: ReadOptions): Promise<ReaderResult<RequestSettings>> {
  const u64 = (v: AleoValue): Result<bigint, string> => {
    const n = numberIn(v, "u64");
    return n === null ? fail("wrong_type") : ok(n);
  };
  const fee = await readMapping(context, REQUESTS_PROGRAM, "settings", ok(lit("u8", SETTING_REQUEST_FEE)), u64, options);
  if (!fee.ok) return fee;
  const requestFee = fee.value ?? 0n;
  return ok({ requestFee, postingAllowed: requestFee === 0n });
}
