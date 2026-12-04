// The names program: who owns which name, and what kind of account it is (programs/README.md,
// its section). Its function table, an input builder per function, and readers of its six
// mappings.

import { ACCOUNT_KINDS, type AccountKind, FIELDS_OF_WORK, type FieldOfWork } from "@kalux/core";
import { isAddress } from "../address";
import type { ReadOptions } from "../explorer";
import type { NameFailure } from "../name";
import { NAMES_PROGRAM } from "../program_names";
import { type Result, fail, ok } from "../result";
import type { AleoValue } from "../value";
import { type Call, type ChainContext, type FunctionSpec, type MappingSpec, type ReaderResult, addressIn, exactStruct, lit, readMapping, smallIn } from "./binding";
import { nameFromValue, nameInput, nameMappingKey } from "./name_key";

export const KIND_BUSINESS = 1;
export const KIND_PERSON = 2;
/** About one block every 3 seconds. */
export const BLOCKS_PER_DAY = 28_800;
/** A released name is held for its last owner for 365 days of blocks. */
export const RELEASE_HOLD_BLOCKS = 365 * BLOCKS_PER_DAY;

const pub = (name: string, type: string) => ({ name, type, visibility: "public" }) as const;

/** Every function of the names program, with its inputs in order. All are public. */
export const NAMES_FUNCTIONS = {
  register: { inputs: [pub("name", "field"), pub("kind", "u8"), pub("field_of_work", "u8")] },
  release: { inputs: [] },
  reserve: { inputs: [pub("name", "field")] },
  unreserve: { inputs: [pub("name", "field")] },
  claim_reserved: { inputs: [pub("name", "field"), pub("kind", "u8"), pub("field_of_work", "u8")] },
  assert_business: { inputs: [pub("name", "field"), pub("account", "address")] },
  assert_person: { inputs: [pub("name", "field"), pub("account", "address")] },
} as const satisfies Record<string, FunctionSpec>;

export type NamesFunction = keyof typeof NAMES_FUNCTIONS;

/** The names program's mappings, key and value types as the program declares them. */
export const NAMES_MAPPINGS = {
  owner_of: { key: "field", value: "address" },
  name_of: { key: "address", value: "field" },
  info: { key: "field", value: "NameInfo" },
  account_kind: { key: "address", value: "u8" },
  reserved: { key: "field", value: "bool" },
  released: { key: "field", value: "Release" },
} as const satisfies Record<string, MappingSpec>;

/** The program's structs: each member's name and Leo type, in order. The decoders read their types from here. */
export const NAME_INFO_STRUCT = { kind: "u8", field_of_work: "u8", registered_at: "u32" } as const;
export const RELEASE_STRUCT = { by: "address", height: "u32" } as const;

export type NamesCall = Call<typeof NAMES_PROGRAM, NamesFunction>;

export type NamesInputFailure = NameFailure | "bad_kind" | "bad_field_of_work" | "kind_and_field_do_not_fit" | "bad_address";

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
 * `register(name, kind, field_of_work)`: registers the name to the signer. Refuses a name that
 * breaks the rule, an unknown kind or field, and a kind and field that do not fit. The program
 * also refuses, in its on-chain code only: a reserved name, a name someone holds, a name inside
 * another account's release hold, a signer that already holds a name, and a signer whose kind,
 * fixed by its first registration, is the other one.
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

/**
 * `reserve(name)`, the admin's. Refuses a name that breaks the rule. On chain only: a call that is
 * not the admin's own, a name someone holds, a name released less than 365 days ago.
 */
export function reserveInputs(name: string): Result<NamesCall, NamesInputFailure> {
  const n = nameInput(name);
  return n.ok ? ok(call("reserve", [n.value])) : n;
}

/**
 * `unreserve(name)`, the admin's. The program checks no name rule here; this builder still refuses
 * a name that breaks it, since no such name can be reserved. On chain only: a call that is not the
 * admin's own, a name that is not reserved.
 */
export function unreserveInputs(name: string): Result<NamesCall, NamesInputFailure> {
  const n = nameInput(name);
  return n.ok ? ok(call("unreserve", [n.value])) : n;
}

/**
 * `claim_reserved(name, kind, field_of_work)`, the admin's. The program checks the kind and field
 * here, and not the name (only a valid name can be reserved); this builder refuses a bad name too.
 * On chain only: a call that is not the admin's own, a name that is not reserved, and every
 * on-chain rule of `register` but the reservation.
 */
export function claimReservedInputs(name: string, kind: AccountKind, fieldOfWork: FieldOfWork): Result<NamesCall, NamesInputFailure> {
  const n = nameInput(name);
  if (!n.ok) return n;
  const k = kindInputs(kind, fieldOfWork);
  if (!k.ok) return k;
  return ok(call("claim_reserved", [n.value, ...k.value]));
}

function assertInputs(fn: "assert_business" | "assert_person", name: string, account: string): Result<NamesCall, NamesInputFailure> {
  const n = nameInput(name);
  if (!n.ok) return n;
  if (!isAddress(account)) return fail("bad_address");
  return ok(call(fn, [n.value, account]));
}

/** `assert_business(name, account)`. On chain only: fails unless the account owns the name and it is a business name. */
export const assertBusinessInputs = (name: string, account: string) => assertInputs("assert_business", name, account);

/** `assert_person(name, account)`. On chain only: fails unless the account owns the name and it is a person's name. */
export const assertPersonInputs = (name: string, account: string) => assertInputs("assert_person", name, account);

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

/** `owner_of[name]`: the account that holds the name, or null when nobody does. */
export function readOwnerOf(context: ChainContext, name: string, options?: ReadOptions): NameReader<string> {
  return readMapping(context, NAMES_PROGRAM, "owner_of", nameMappingKey(name), decodeAddress, options);
}

/** `name_of[account]`: the name the account holds now, or null. A field that is not a valid name is `bad_value`, never shown. */
export function readNameOf(context: ChainContext, account: string, options?: ReadOptions): NameReader<string> {
  return readMapping(context, NAMES_PROGRAM, "name_of", addressKey(account), (v) => nameFromValue(v), options);
}

/** `info[name]`: the kind, field of work and registration height of a held name, or null. */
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

/** `reserved[name]`: true while the admin reserves the name. The program removes the key on unreserve, so an unset key reads as false. */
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
 * `released[name]`: who released the name last, when, and when the hold ends; null when it was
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
