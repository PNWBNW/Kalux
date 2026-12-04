// Names at setup: the rule as the person types, the reserved list, availability on the chain, and
// the register request. Every place this app turns a name into something a program takes, or a
// key it reads, is here and goes through @kalux/chain's bindings (registerInputs, readOwnerOf,
// readReserved, readRelease), which in turn go through chain's name_key.ts.
//
// Whether the names program takes a name in the clear or a hash of it is open (PLAN.md, decision
// 12). Today it takes the name in the clear. A switch to a hash changes chain's name_key.ts; if the
// hash needs the kind of account, `availability` gains the kind here and nothing else in the app
// changes.

import { type ChainContext, NAMES_PROGRAM, programTable, readOwnerOf, readRelease, readReserved, registerInputs } from "@kalux/chain";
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
  | { readonly state: "ok"; readonly name: Name };

/**
 * What a person typed, checked as they type: the rule (core), then the reserved lists (the app's own
 * words, then the names kept for businesses), then the names they already know (none at setup).
 * Nothing here reads the chain.
 */
export function checkTypedName(typed: string, known: readonly string[] = []): TypedName {
  if (typed.trim().length === 0) return { state: "empty" };
  const parsed = normalizeName(typed);
  if (!parsed.ok) return { state: "bad", problem: parsed.reason, message: NAME_PROBLEM_TEXT[parsed.reason] };
  const name = parsed.value;
  const word = reservedMatch(name);
  if (word !== null) return { state: "reserved", name, word, exact: word === name, kept: "app" };
  const business = businessMatch(name);
  if (business !== null) return { state: "reserved", name, word: business.entry, exact: business.exact, kept: "business" };
  const like = lookAlikeOf(name, known);
  if (like !== null) return { state: "look_alike", name, like };
  return { state: "ok", name };
}

export type Availability =
  /** The names program is not live on this network: nothing was read. */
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
 * Whether `name` can be registered by `me`, read from the chain. The explorer's operator sees the
 * name being asked about. When the program is absent from the table nothing is sent.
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
  const release = await readRelease(context, name, read);
  if (!release.ok) return { state: "unreadable", why: release.reason };
  if (release.value !== null && release.value.by !== me) {
    const height = await context.explorer.latestHeight(read);
    if (!height.ok) return { state: "unreadable", why: height.reason };
    if (height.value < release.value.holdEndsAt) return { state: "held" };
  }
  return { state: "free" };
}

/**
 * The register request for the wallet's one write path. The fee is public: `register` already
 * puts the caller's address beside the name in public, so a public fee shows nothing more.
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
