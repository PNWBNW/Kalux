// The names program: who owns which name, and what kind of account it is (programs/README.md,
// its section). Its functions (from the function table), an input builder per function, and readers of its eight
// mappings.
//
// The program stores every name under its key, a hash (name_key.ts); nothing public holds a name.
// Every builder and reader here still takes the name as a string and computes the key itself, so
// a caller never handles a key, except `readNameOf`, which can only give the key back: a key
// cannot be read back into a name.

import { ACCOUNT_KINDS, type AccountKind, FIELDS_OF_WORK, type FieldOfWork } from "@kalux/core";
import { isAddress } from "../address";
import type { ReadOptions } from "../explorer";
import type { NameFailure } from "../name";
import { NAMES_PROGRAM } from "../program_names";
import { type Result, fail, ok } from "../result";
import type { AleoValue } from "../value";
import { FUNCTIONS, RESERVE_BATCH } from "../function_table";
import { type Call, type ChainContext, type MappingSpec, type ReaderResult, addressIn, exactStruct, fieldArray, lit, numberIn, readMapping, smallIn } from "./binding";
import { nameInput, nameKey, nameMappingKey } from "./name_key";
import { ZERO_ADDRESS } from "./letters";
// For readReservationState, at the end of this file.
import type { Explorer } from "../explorer";
import { programId } from "../program_table";
import { badInput, badValue } from "./binding";
import { keyLiteral } from "./name_key";

export const KIND_BUSINESS = 1;
export const KIND_PERSON = 2;
/** About one block every 3 seconds. */
export const BLOCKS_PER_DAY = 28_800;
/** A released name is held for its last owner for 365 days of blocks. */
export const RELEASE_HOLD_BLOCKS = 365 * BLOCKS_PER_DAY;

/** Every function of the names program, from the function table. All take public inputs, except the name itself in `register` and `claim_reserved`. */
export const NAMES_FUNCTIONS = FUNCTIONS[NAMES_PROGRAM];

export type NamesFunction = keyof typeof NAMES_FUNCTIONS;

/** The names program's mappings, key and value types as the program declares them. */
export const NAMES_MAPPINGS = {
  owner_of: { key: "field", value: "address" },
  name_of: { key: "address", value: "field" },
  info: { key: "field", value: "NameInfo" },
  account_kind: { key: "address", value: "u8" },
  reserved: { key: "field", value: "bool" },
  reserved_for: { key: "field", value: "address" },
  released: { key: "field", value: "Release" },
  registration_open: { key: "u8", value: "bool" },
} as const satisfies Record<string, MappingSpec>;

/** The program's structs: each member's name and Leo type, in order. The decoders read their types from here. */
export const NAME_INFO_STRUCT = { kind: "u8", field_of_work: "u8", registered_at: "u32" } as const;
export const RELEASE_STRUCT = { by: "address", height: "u32" } as const;

export type NamesCall = Call<typeof NAMES_PROGRAM, NamesFunction>;

export type NamesInputFailure = NameFailure | "bad_kind" | "bad_field_of_work" | "kind_and_field_do_not_fit" | "bad_address" | "no_names" | "too_many_names";

const call = (fn: NamesFunction, inputs: string[]): NamesCall => ({ program: NAMES_PROGRAM, function: fn, inputs });

/** The kind and field of work as the program's two u8 inputs: a business names a field of work, a person names none. */
function kindInputs(kind: AccountKind, fieldOfWork: FieldOfWork): Result<[string, string], NamesInputFailure> {
  const k = ACCOUNT_KINDS.byKey(kind);
  if (!k) return fail("bad_kind");
  const f = FIELDS_OF_WORK.byKey(fieldOfWork);
  if (!f) return fail("bad_field_of_work");
  const fits = (k.code === KIND_BUSINESS && f.code >= 1) || (k.code === KIND_PERSON && f.code === 0);
  if (!fits) return fail("kind_and_field_do_not_fit");
  return ok([lit("u8", k.code), lit("u8", f.code)]);
}

/**
 * `register(name, kind, field_of_work)`: registers the name to the signer. The name is a private
 * input; the program computes its key and only the key is public. Refuses a name that breaks the
 * rule, an unknown kind or field, and a kind and field that do not fit. The program also refuses,
 * in its on-chain code only: any name while the admin has not opened registration
 * (`readRegistrationOpen`), a reserved name, a name reserved for another account, a name someone
 * holds, a name inside another account's release hold, a signer that already holds a name, and a
 * signer whose kind, fixed by its first registration, is the other one.
 */
export function registerInputs(name: string, kind: AccountKind, fieldOfWork: FieldOfWork): Result<NamesCall, NamesInputFailure> {
  const n = nameInput(name);
  if (!n.ok) return n;
  const k = kindInputs(kind, fieldOfWork);
  if (!k.ok) return k;
  return ok(call("register", [n.value, ...k.value]));
}

/** `release()`: gives up the signer's name. Refused on chain when the signer holds none. */
export function releaseInputs(): NamesCall {
  return call("release", []);
}

/** `open_registration()`, the admin's: opens registration for good. On chain only: a call that is not the admin's own. */
export function openRegistrationInputs(): NamesCall {
  return call("open_registration", []);
}

/**
 * `reserve(key)`, the admin's, for the key of `name`. On chain only: a call that is not the
 * admin's own, a name someone holds, a name released less than 365 days ago, a name reserved for
 * one account.
 */
export function reserveInputs(name: string): Result<NamesCall, NamesInputFailure> {
  const k = nameMappingKey(name);
  return k.ok ? ok(call("reserve", [k.value])) : k;
}

/**
 * `reserve_many(keys)`, the admin's: the keys of 1 to 16 names in one call, the empty slots
 * zero. Refuses no names, more than 16, and any name that breaks the rule. On chain only: a call
 * that is not the admin's own. A key `reserve` would refuse (held, inside a release hold, or
 * reserved for one account) is skipped, not reserved, and the rest are reserved: read `reserved`
 * afterwards to see which were.
 */
export function reserveManyInputs(names: readonly string[]): Result<NamesCall, NamesInputFailure> {
  if (!Array.isArray(names) || names.length === 0) return fail("no_names");
  if (names.length > RESERVE_BATCH) return fail("too_many_names");
  const keys: bigint[] = [];
  for (const name of names) {
    const k = nameKey(name);
    if (!k.ok) return k;
    keys.push(k.value);
  }
  while (keys.length < RESERVE_BATCH) keys.push(0n);
  return ok(call("reserve_many", [fieldArray(keys)]));
}

/**
 * `reserve_for(key, account)`, the admin's: only `account` may register `name`. Refuses a bad
 * name, a bad address and the zero address. On chain only: a call that is not the admin's own, a
 * name someone holds, a name released less than 365 days ago.
 */
export function reserveForInputs(name: string, account: string): Result<NamesCall, NamesInputFailure> {
  const k = nameMappingKey(name);
  if (!k.ok) return k;
  if (!isAddress(account) || account === ZERO_ADDRESS) return fail("bad_address");
  return ok(call("reserve_for", [k.value, account]));
}

/** `unreserve(key)`, the admin's, for the key of `name`. On chain only: a call that is not the admin's own, a key that is not reserved for anyone. */
export function unreserveInputs(name: string): Result<NamesCall, NamesInputFailure> {
  const k = nameMappingKey(name);
  return k.ok ? ok(call("unreserve", [k.value])) : k;
}

/**
 * `claim_reserved(name, kind, field_of_work)`, the admin's. The name is private, as in `register`,
 * and checked the same way. On chain only: a call that is not the admin's own, a name that is not
 * reserved (a reservation for one account does not count), and every on-chain rule of `register`
 * but the reservation.
 */
export function claimReservedInputs(name: string, kind: AccountKind, fieldOfWork: FieldOfWork): Result<NamesCall, NamesInputFailure> {
  const n = nameInput(name);
  if (!n.ok) return n;
  const k = kindInputs(kind, fieldOfWork);
  if (!k.ok) return k;
  return ok(call("claim_reserved", [n.value, ...k.value]));
}

function assertArgs(name: string, account: string): Result<string[], NamesInputFailure> {
  const n = nameMappingKey(name);
  if (!n.ok) return n;
  if (!isAddress(account)) return fail("bad_address");
  return ok([n.value, account]);
}

/** `assert_business(key, account)`, for the key of `name`. On chain only: fails unless the account owns the name and it is a business name. */
export function assertBusinessInputs(name: string, account: string): Result<NamesCall, NamesInputFailure> {
  const a = assertArgs(name, account);
  return a.ok ? ok(call("assert_business", a.value)) : a;
}

/** `assert_person(key, account)`, for the key of `name`. On chain only: fails unless the account owns the name and it is a person's name. */
export function assertPersonInputs(name: string, account: string): Result<NamesCall, NamesInputFailure> {
  const a = assertArgs(name, account);
  return a.ok ? ok(call("assert_person", a.value)) : a;
}

// Readers

export type NameInfo = {
  readonly kind: AccountKind;
  /** The code the program stores: 1 to 255 for a business, 0 for a person. */
  readonly fieldOfWorkCode: number;
  /** The field of work in this app's list, or null for a code the list does not have. */
  readonly fieldOfWork: FieldOfWork | null;
  readonly registeredAt: number;
};

export type Release = {
  /** The account that released the name last. */
  readonly by: string;
  readonly height: number;
  /** From this height on, anyone may register the name (and the admin may reserve it). Before it, only `by`. */
  readonly holdEndsAt: number;
};

type NameReader<T> = Promise<ReaderResult<T | null, NameFailure | "bad_address">>;

const addressKey = (account: string): Result<string, "bad_address"> => (isAddress(account) ? ok(account) : fail("bad_address"));

const decodeAddress = (v: AleoValue): Result<string, string> => {
  const a = addressIn(v);
  return a === null ? fail("not_an_address") : ok(a);
};

const kindOf = (code: number | null): AccountKind | null => (code === KIND_BUSINESS ? "business" : code === KIND_PERSON ? "person" : null);

/** `owner_of[key]`, for the key of `name`: the account that holds the name, or null when nobody does. */
export function readOwnerOf(context: ChainContext, name: string, options?: ReadOptions): NameReader<string> {
  return readMapping(context, NAMES_PROGRAM, "owner_of", nameMappingKey(name), decodeAddress, options);
}

/**
 * `name_of[account]`: the key of the name the account holds now, or null. Only the key: a key
 * cannot be read back into a name. To ask whether an account holds a name it knows, compare with
 * `nameKey(name)`; the app keeps its own name in the vault.
 */
export function readNameOf(context: ChainContext, account: string, options?: ReadOptions): NameReader<bigint> {
  return readMapping(context, NAMES_PROGRAM, "name_of", addressKey(account), decodeKey, options);
}

/** A key as the program writes it: a field below 2^248 (31 bytes of a hash), never 0. */
function decodeKey(v: AleoValue): Result<bigint, string> {
  const n = numberIn(v, "field");
  return n !== null && n > 0n && n < 1n << 248n ? ok(n) : fail("not_a_key");
}

/** `info[key]`, for the key of `name`: the kind, field of work and registration height of a held name, or null. */
export function readNameInfo(context: ChainContext, name: string, options?: ReadOptions): NameReader<NameInfo> {
  return readMapping(context, NAMES_PROGRAM, "info", nameMappingKey(name), decodeNameInfo, options);
}

export function decodeNameInfo(value: AleoValue): Result<NameInfo, string> {
  const t = NAME_INFO_STRUCT;
  const s = exactStruct(value, Object.keys(t) as (keyof typeof t)[]);
  if (!s.ok) return s;
  const kind = kindOf(smallIn(s.value.kind, t.kind));
  const code = smallIn(s.value.field_of_work, t.field_of_work);
  const registeredAt = smallIn(s.value.registered_at, t.registered_at);
  if (kind === null) return fail("bad_kind");
  if (code === null || registeredAt === null) return fail("wrong_type");
  if ((kind === "business") !== code >= 1) return fail("kind_and_field_do_not_fit");
  return ok({ kind, fieldOfWorkCode: code, fieldOfWork: FIELDS_OF_WORK.byCode(code)?.key ?? null, registeredAt });
}

/** `account_kind[account]`: the kind fixed by the account's first registration, kept after a release; null when it never registered. */
export function readAccountKind(context: ChainContext, account: string, options?: ReadOptions): NameReader<AccountKind> {
  return readMapping(
    context,
    NAMES_PROGRAM,
    "account_kind",
    addressKey(account),
    (v) => {
      const kind = kindOf(smallIn(v, NAMES_MAPPINGS.account_kind.value));
      return kind === null ? fail("bad_kind") : ok(kind);
    },
    options,
  );
}

/** `reserved[key]`: true while the admin reserves the name for nobody. The program removes the key on unreserve, so an unset key reads as false. */
export async function readReserved(context: ChainContext, name: string, options?: ReadOptions): Promise<ReaderResult<boolean, NameFailure>> {
  const r = await readMapping(
    context,
    NAMES_PROGRAM,
    "reserved",
    nameMappingKey(name),
    (v) => (v.kind === "literal" && v.literal.type === "bool" && v.visibility === undefined && v.literal.value === true ? ok(true) : fail("not_true")),
    options,
  );
  return r.ok ? ok(r.value ?? false) : r;
}

/**
 * `registration_open[0u8]`: true once the admin has opened registration. Until then `register`
 * refuses every name. Unset reads as false (closed), as the program reads it.
 */
export async function readRegistrationOpen(context: ChainContext, options?: ReadOptions): Promise<ReaderResult<boolean, never>> {
  const r = await readMapping<boolean, never>(
    context,
    NAMES_PROGRAM,
    "registration_open",
    ok(lit("u8", 0)),
    (v) => (v.kind === "literal" && v.literal.type === "bool" && v.visibility === undefined && v.literal.value === true ? ok(true) : fail("not_true")),
    options,
  );
  return r.ok ? ok(r.value ?? false) : r;
}

/** `reserved_for[key]`: the one account that may register the name while the admin reserves it for that account, or null. */
export function readReservedFor(context: ChainContext, name: string, options?: ReadOptions): NameReader<string> {
  return readMapping(context, NAMES_PROGRAM, "reserved_for", nameMappingKey(name), decodeAddress, options);
}

/**
 * `released[key]`: who released the name last, when, and when the hold ends; null when it was
 * never released. The key stays after the name is registered again, so this alone does not say the
 * name is free: read `owner_of` too.
 */
export function readRelease(context: ChainContext, name: string, options?: ReadOptions): NameReader<Release> {
  return readMapping(context, NAMES_PROGRAM, "released", nameMappingKey(name), decodeRelease, options);
}

export function decodeRelease(value: AleoValue): Result<Release, string> {
  const t = RELEASE_STRUCT;
  const s = exactStruct(value, Object.keys(t) as (keyof typeof t)[]);
  if (!s.ok) return s;
  const by = addressIn(s.value.by);
  const height = smallIn(s.value.height, t.height);
  if (by === null || height === null) return fail("wrong_type");
  return ok({ by, height, holdEndsAt: height + RELEASE_HOLD_BLOCKS });
}

/** True when the release hold is over at `height`: the program's own test, `height - release.height >= RELEASE_HOLD_BLOCKS`. */
export const holdIsOver = (release: Release, height: number): boolean => height >= release.holdEndsAt;

// The admin's list, read back by key (scripts/deploy)

/**
 * What the chain holds for one key of the admin's reserved list:
 *   reserved  `reserved[key]` is true: nobody may register the name;
 *   kept      `reserved_for[key]` names the one account that may;
 *   held      `owner_of[key]` names the account that holds the name;
 *   free      none of the three: once registration is open anyone may register the name (only its
 *             last owner while a release hold runs).
 */
export type ReservationState = "reserved" | "kept" | "held" | "free";

/**
 * The state of one key of the admin's reserved list. For the admin's own checks only
 * (scripts/deploy), and unlike the readers above in two ways. It takes the key, not the name: the
 * list is sent and read back as keys. And it reads the program by its id whether or not this
 * build's table lists it as deployed: the list goes in before any build records the deployment,
 * so the table cannot be asked. Nothing the app shows may be read this way.
 *
 * It reads `reserved[key]` and, only when that is unset, `reserved_for[key]` and then
 * `owner_of[key]`: one request for a reserved key, three for a free one. Refuses 0 and anything
 * not below 2^248 before any request. A stored value the program could not have written is
 * `bad_value`; a read that fails is that failure, never "free".
 */
export async function readReservationState(explorer: Explorer, key: bigint, options?: ReadOptions): Promise<ReaderResult<ReservationState, "bad_key">> {
  const literal = keyLiteral(key);
  if (!literal.ok) return badInput(literal.reason);
  const id = programId(NAMES_PROGRAM);
  const read = async (mapping: keyof typeof NAMES_MAPPINGS, accepts: (v: AleoValue) => boolean): Promise<ReaderResult<boolean, never>> => {
    const r = await explorer.mapping(id, mapping, literal.value, options);
    if (!r.ok) return r;
    if (!r.value.present) return ok(false);
    return accepts(r.value.value) ? ok(true) : badValue("wrong_type");
  };
  const reserved = await read("reserved", (v) => v.kind === "literal" && v.literal.type === "bool" && v.visibility === undefined && v.literal.value === true);
  if (!reserved.ok) return reserved;
  if (reserved.value) return ok("reserved");
  const kept = await read("reserved_for", (v) => addressIn(v) !== null);
  if (!kept.ok) return kept;
  if (kept.value) return ok("kept");
  const held = await read("owner_of", (v) => addressIn(v) !== null);
  if (!held.ok) return held;
  return ok(held.value ? "held" : "free");
}
