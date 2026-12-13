// Names at setup: the rule as the person types, the reserved list, availability on the chain, and
// the register request. Every place this app turns a name into something a program takes, or a
// key it reads, is here and goes through @kalux/chain's bindings (registerInputs, readOwnerOf,
// readReserved, readReservedFor, readRelease, readRegistrationOpen), which in turn go through
// chain's name_key.ts.
//
// Names are not a public directory (docs/plan/PLAN.md, decision 12). `register` takes the name as a private
// input and the names program keys every mapping by a hash of it; chain's name_key.ts computes the
// same key here, so these functions still take the name as typed. The explorer's operator sees the
// key being asked about, and anyone can hash a guessed name to find the same key.

import { type ChainContext, NAMES_PROGRAM, isAddress, programTable, readOwnerOf, readRegistrationOpen, readRelease, readReserved, readReservedFor, registerInputs } from "@kalux/chain";
import { type FieldOfWork, NAME_PROBLEM_TEXT, type Name, type NameProblem, lookAlikeOf, normalizeName, reservedMatch } from "@kalux/core";
import type { Role } from "@kalux/vault";
import type { WriteRequest } from "@kalux/wallet";
import { kindOfRole } from "./doors";
import { businessMatch } from "@kalux/core";

/** Whether the names program is in this network's program table: until it is, no name can be registered. */
export function namesOpen(context: ChainContext): boolean {
  const table = context.table ?? programTable(context.explorer.network);
  return table[NAMES_PROGRAM].present;
}

export type TypedName =
  | { readonly state: "empty" }
  | { readonly state: "bad"; readonly problem: NameProblem; readonly message: string }
  /**
   * Reserved: the word it is, or the word it reads too close to (`exact` false). `kept` says for
   * whom: the app's own words, or a name kept for the business it names.
   */
  | { readonly state: "reserved"; readonly name: Name; readonly word: string; readonly exact: boolean; readonly kept: "app" | "business" }
  /** Allowed, but it looks like a name this account already knows. */
  | { readonly state: "look_alike"; readonly name: Name; readonly like: string }
  /** Exactly a name on the business list, which the admin kept for the connected account (`reserved_for`): allowed. */
  | { readonly state: "kept"; readonly name: Name }
  | { readonly state: "ok"; readonly name: Name };

/**
 * What a person typed, checked as they type: the rule (core), then the reserved lists (the app's own
 * words, then the names kept for businesses), then the names they already know (none at setup).
 * Nothing here reads the chain.
 *
 * `keptForYou` holds the names the chain says the admin kept for the connected account
 * (`reserved_for`, read by `readKeptForYou`). A typed name that is exactly one of them and exactly a
 * form on the business list passes as "kept". A look-alike of it, one of the app's own words, and
 * any business name not in `keptForYou` are still refused.
 */
export function checkTypedName(typed: string, known: readonly string[] = [], keptForYou: readonly string[] = []): TypedName {
  if (typed.trim().length === 0) return { state: "empty" };
  const parsed = normalizeName(typed);
  if (!parsed.ok) return { state: "bad", problem: parsed.reason, message: NAME_PROBLEM_TEXT[parsed.reason] };
  const name = parsed.value;
  const word = reservedMatch(name);
  if (word !== null) return { state: "reserved", name, word, exact: word === name, kept: "app" };
  const business = businessMatch(name);
  if (business !== null && business.exact && keptForYou.includes(name)) return { state: "kept", name };
  if (business !== null) return { state: "reserved", name, word: business.entry, exact: business.exact, kept: "business" };
  const like = lookAlikeOf(name, known);
  if (like !== null) return { state: "look_alike", name, like };
  return { state: "ok", name };
}

/**
 * Whether the admin kept `name` for `me` with `reserve_for`, read from the chain, for the name step:
 *   kept        `reserved_for[key]` is `me`; the name is exactly a form on the business list
 *   not_kept    anything else: not a business account, no account linked, a name that is not
 *               exactly on the business list (nothing is read for it), or `reserved_for` names
 *               nobody or another account
 *   not_open    the names program is not in this network's table: nothing is read
 *   unreadable  the read failed: the name stays refused
 * Only a business may be let through: the names program registers a name kept for one account only
 * as a business name (deploy-once S1). The explorer's operator sees the name's key being asked about.
 */
export type KeptForYou = "kept" | "not_kept" | "not_open" | "unreadable";

export async function readKeptForYou(context: ChainContext, name: Name, me: string | null, role: Role, options: { signal?: AbortSignal } = {}): Promise<KeptForYou> {
  if (role !== "business" || me === null || !isAddress(me)) return "not_kept";
  const business = businessMatch(name);
  if (business === null || !business.exact || reservedMatch(name) !== null) return "not_kept";
  if (!namesOpen(context)) return "not_open";
  const read = options.signal ? { signal: options.signal, fresh: true } : { fresh: true };
  const keptFor = await readReservedFor(context, name, read);
  if (!keptFor.ok) return keptFor.reason === "not_deployed" ? "not_open" : "unreadable";
  return keptFor.value === me ? "kept" : "not_kept";
}

export type Availability =
  /** The names program is not live on this network (nothing was read), or its admin has not opened registration yet. */
  | { readonly state: "not_open" }
  | { readonly state: "free" }
  /** The connected account holds it already. */
  | { readonly state: "yours" }
  | { readonly state: "taken" }
  | { readonly state: "reserved" }
  /** Released by another account less than a year ago: only that account may take it back until the hold ends. */
  | { readonly state: "held" }
  | { readonly state: "unreadable"; readonly why: string };

/**
 * Whether `name` can be registered by `me`, read from the chain. A name the admin reserved for `me`
 * alone counts as free for `me` and reserved for everyone else. The explorer's operator sees the
 * name's key being asked about, which anyone can match to a name they guess. When the program is absent from the table nothing is sent.
 */
export async function availability(context: ChainContext, name: Name, me: string | null, options: { signal?: AbortSignal } = {}): Promise<Availability> {
  if (!namesOpen(context)) return { state: "not_open" };
  const read = options.signal ? { signal: options.signal, fresh: true } : { fresh: true };
  const owner = await readOwnerOf(context, name, read);
  if (!owner.ok) return owner.reason === "not_deployed" ? { state: "not_open" } : { state: "unreadable", why: owner.reason };
  if (owner.value !== null) return owner.value === me ? { state: "yours" } : { state: "taken" };
  const reserved = await readReserved(context, name, read);
  if (!reserved.ok) return { state: "unreadable", why: reserved.reason };
  if (reserved.value) return { state: "reserved" };
  const reservedFor = await readReservedFor(context, name, read);
  if (!reservedFor.ok) return { state: "unreadable", why: reservedFor.reason };
  if (reservedFor.value !== null && reservedFor.value !== me) return { state: "reserved" };
  const release = await readRelease(context, name, read);
  if (!release.ok) return { state: "unreadable", why: release.reason };
  if (release.value !== null && release.value.by !== me) {
    const height = await context.explorer.latestHeight(read);
    if (!height.ok) return { state: "unreadable", why: height.reason };
    if (height.value < release.value.holdEndsAt) return { state: "held" };
  }
  // The program refuses every name until its admin opens registration.
  const open = await readRegistrationOpen(context, read);
  if (!open.ok) return { state: "unreadable", why: open.reason };
  if (!open.value) return { state: "not_open" };
  return { state: "free" };
}

/**
 * The register request for the wallet's one write path. The name goes as a private input; the
 * fee is public: `register` already puts the caller's address beside the name's key in public, so
 * a public fee shows nothing more.
 */
export function registerRequest(name: Name, role: Role, fieldOfWork: FieldOfWork): { ok: true; request: WriteRequest } | { ok: false; reason: string } {
  const call = registerInputs(name, kindOfRole(role), role === "business" ? fieldOfWork : "none");
  if (!call.ok) return { ok: false, reason: call.reason };
  return { ok: true, request: { program: call.value.program, function: call.value.function, inputs: call.value.inputs, fee: "public", touches: [] } };
}

/** After a write is accepted: the chain says the name is the connected account's. Only then is it shown as registered. */
export async function confirmRegistered(context: ChainContext, name: Name, me: string): Promise<boolean> {
  const owner = await readOwnerOf(context, name, { fresh: true });
  return owner.ok && owner.value === me;
}
