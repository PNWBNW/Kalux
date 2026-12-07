// The credentials program: a business's word about work a person did for it (its section in
// programs/README.md). Its functions (from the function table), an input builder for each, and a
// reader of one credential's public entry.
//
// What the program holds is one entry per credential, under the issuing account and the
// credential's id: the key of the business name the issuer held at issue, a status and two
// heights. The words, the person and their account are never on chain. The id is made in the
// browser by @kalux/core (`credential_id.ts`): the worker's lock, then the holder commitment the
// business's app makes from it and the account it is talking to, then the first 31 bytes of a
// hash of the issuer's address, that commitment and the facts' root, read as a little-endian
// number. So an id is from 1 to 2^248 - 1, and to the program it is an opaque field it refuses
// only when 0.

import { CREDENTIAL_ID_LIMIT } from "@kalux/core";
import { isAddress } from "../address";
import type { ReadOptions } from "../explorer";
import { structKey } from "../explorer_paths";
import { CHUNK_LIMIT } from "../field";
import { FUNCTIONS } from "../function_table";
import { CREDENTIALS_PROGRAM, NAMES_PROGRAM } from "../program_names";
import { type Result, fail, ok } from "../result";
import type { AleoValue } from "../value";
import { type Call, type ChainContext, type MappingSpec, type ReaderResult, addressIn, badInput, exactStruct, lit, numberIn, readMapping, smallIn } from "./binding";
import type { NameCheck } from "./jobs";
import { keyLiteral, nameKey } from "./name_key";

export const CREDENTIAL_ACTIVE = 1;
export const CREDENTIAL_REPLACED = 2;
export const CREDENTIAL_WITHDRAWN = 3;

/** Every function of the credentials program, from the function table. Both take public inputs. */
export const CREDENTIALS_FUNCTIONS = FUNCTIONS[CREDENTIALS_PROGRAM];

export type CredentialsFunction = keyof typeof CREDENTIALS_FUNCTIONS;
export type CredentialsCall = Call<typeof CREDENTIALS_PROGRAM, CredentialsFunction>;

/** The credentials program's one mapping, key and value types as the program declares them. */
export const CREDENTIALS_MAPPINGS = {
  credentials: { key: "CredentialKey", value: "Credential" },
} as const satisfies Record<string, MappingSpec>;

/** The program's structs: each member's name and Leo type, in the order the program declares them. */
export const CREDENTIAL_KEY_STRUCT = { issuer: "address", id: "field" } as const;
export const CREDENTIAL_STRUCT = { issuer_key: "field", status: "u8", issued_at: "u32", changed_at: "u32" } as const;

const CREDENTIAL_MEMBERS = Object.keys(CREDENTIAL_STRUCT) as (keyof typeof CREDENTIAL_STRUCT)[];

/**
 * An id this app sends and reads: from 1 to 2^248 - 1, the range of @kalux/core's `credentialId`.
 * The program takes any field but 0; an id of 2^248 or more is no id this app could have made, so
 * the builders refuse it (chosen here).
 */
export const isCredentialId = (id: unknown): id is bigint => typeof id === "bigint" && id > 0n && id < CREDENTIAL_ID_LIMIT;

/** A key of `credentials`: `{issuer: aleo1...,id: 1field}`. Null for an address that is not one or an id out of range. */
export function credentialKeyText(issuer: string, id: bigint): string | null {
  if (!isAddress(issuer) || !isCredentialId(id)) return null;
  return structKey([
    ["issuer", { type: "address", value: issuer }],
    ["id", { type: "field", value: id }],
  ]);
}

// Builders

export type CredentialsInputFailure = "bad_id" | "bad_why";

const call = (fn: CredentialsFunction, inputs: string[]): CredentialsCall => ({ program: CREDENTIALS_PROGRAM, function: fn, inputs });

/**
 * `issue(id)`: an entry under the signer's account. `id` is core's `credentialId` (or a
 * `PreparedCredential`'s `id`). Refuses an id outside 1 to 2^248 - 1. On chain only: a program in
 * the middle, a signer with no name or a name that is not a business's, an id the signer already
 * used (active, replaced or withdrawn).
 */
export function issueCredentialInputs(id: bigint): Result<CredentialsCall, CredentialsInputFailure> {
  return isCredentialId(id) ? ok(call("issue", [lit("field", id)])) : fail("bad_id");
}

/** Why a credential stops being active: a corrected one follows, or the issuer no longer stands behind it. */
export type RevokeReason = "replaced" | "withdrawn";

const WHY: Readonly<Record<RevokeReason, number>> = { replaced: CREDENTIAL_REPLACED, withdrawn: CREDENTIAL_WITHDRAWN };

/**
 * `revoke(id, why)`: marks one of the signer's credentials replaced (2) or withdrawn (3), for
 * good. Refuses an id outside 1 to 2^248 - 1 and any other reason. On chain only: a program in
 * the middle, no credential with this id under the signer, one no longer active.
 */
export function revokeCredentialInputs(id: bigint, why: RevokeReason): Result<CredentialsCall, CredentialsInputFailure> {
  if (!isCredentialId(id)) return fail("bad_id");
  const code = typeof why === "string" && Object.hasOwn(WHY, why) ? WHY[why] : undefined;
  if (code === undefined) return fail("bad_why");
  return ok(call("revoke", [lit("field", id), lit("u8", code)]));
}

// Reading

export type CredentialStatus = "active" | "replaced" | "withdrawn";

export type CredentialParts = {
  /** The key of the business name the issuer held at issue (the names program's). */
  readonly issuerKey: bigint;
  readonly status: CredentialStatus;
  readonly issuedAt: number;
  /** The height of the last status change: the issue's, until it is revoked. */
  readonly changedAt: number;
};

export type ChainCredential = CredentialParts & {
  readonly issuer: string;
  readonly id: bigint;
  /**
   * `held` while `owner_of[issuerKey]` is the issuer; `not_held` once it is not (released, or
   * held by another account after the hold); `unchecked` when the names program could not be
   * read. The credential stays what it was either way: issued while that account held the name.
   */
  readonly issuerName: NameCheck;
};

const STATUSES: Readonly<Record<number, CredentialStatus>> = { [CREDENTIAL_ACTIVE]: "active", [CREDENTIAL_REPLACED]: "replaced", [CREDENTIAL_WITHDRAWN]: "withdrawn" };

/**
 * A `Credential` value, strictly: the four members and nothing else, each of its type, a name key
 * from 1 to 2^248 - 1, a status the program sets, and heights in order (an active credential's
 * two heights equal, since only `revoke` changes `changed_at` and it changes the status too).
 */
export function decodeCredentialValue(value: AleoValue): Result<CredentialParts, string> {
  const s = exactStruct(value, CREDENTIAL_MEMBERS);
  if (!s.ok) return s;
  const m = s.value;
  const issuerKey = numberIn(m.issuer_key, "field");
  const [status, issuedAt, changedAt] = [smallIn(m.status, "u8"), smallIn(m.issued_at, "u32"), smallIn(m.changed_at, "u32")];
  if (issuerKey === null || status === null || issuedAt === null || changedAt === null) return fail("wrong_type");
  if (issuerKey === 0n || issuerKey >= CHUNK_LIMIT) return fail("bad_issuer_key");
  const st = STATUSES[status];
  if (st === undefined) return fail("bad_status");
  if (changedAt < issuedAt) return fail("bad_heights");
  if (st === "active" && changedAt !== issuedAt) return fail("bad_heights");
  return ok({ issuerKey, status: st, issuedAt, changedAt });
}

/**
 * The public entry of the credential `id` issued by `issuer`, or null when that account issued
 * none with that id (never issued, or issued under another account). Refuses an issuer that is
 * not an address and an id outside 1 to 2^248 - 1 before anything is sent.
 */
export async function readCredential(context: ChainContext, issuer: string, id: bigint, options?: ReadOptions): Promise<ReaderResult<ChainCredential | null, "bad_address" | "bad_id">> {
  if (!isAddress(issuer)) return badInput("bad_address");
  if (!isCredentialId(id)) return badInput("bad_id");
  const key = credentialKeyText(issuer, id);
  const r = await readMapping(context, CREDENTIALS_PROGRAM, "credentials", key === null ? fail("bad_id" as const) : ok(key), decodeCredentialValue, options);
  if (!r.ok) return r;
  if (r.value === null) return ok(null);
  const owner = await readMapping(context, NAMES_PROGRAM, "owner_of", keyLiteral(r.value.issuerKey), (v) => {
    const a = addressIn(v);
    return a !== null && isAddress(a) ? ok(a) : fail("not_an_address");
  }, options);
  const issuerName: NameCheck = !owner.ok ? "unchecked" : owner.value === issuer ? "held" : "not_held";
  return ok({ ...r.value, issuer, id, issuerName });
}

/**
 * Whether a credential was issued under the business name `name`: its key equals the entry's
 * `issuerKey`. False for anything that is not a valid name. A reader given an issuer name with a
 * presentation refuses the presentation when this is false.
 */
export function credentialIssuedUnder(credential: Pick<CredentialParts, "issuerKey">, name: string): boolean {
  const key = nameKey(name);
  return key.ok && key.value === credential.issuerKey;
}
