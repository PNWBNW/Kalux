// The admin's part of the marker's page (business-mark.md, slice M6, D8): the three calls the admin
// key is kept for. Shown only to the account every program's admin annotation names, and each one
// planned against the chain, read fresh, before Shield is asked:
//
//   add_marker(marker)              an account becomes a marker. Refused for the zero address, and
//                                   for an account the markers mapping already holds, trusted or
//                                   retired: an account is added once, ever.
//   retire_marker(marker, from)     every mark and end the marker made from that block on stops
//                                   counting. Refused for an account never added, a block above the
//                                   latest, and a block not below the one already stored (it only
//                                   moves earlier).
//   reserve_for(key, account)       the names program keeps a name for one business account, once a
//                                   marker has checked its token (section 5, "A well-known business
//                                   gets its reserved name"). Taken from the business's token, so the
//                                   key is computed from the token's name and the account is the
//                                   token's. Offered only for an organisation's own name on the
//                                   business list that the chain keeps reserved (for nobody, or for
//                                   another account), never for a held name or one in a release
//                                   hold, never for a person's account or the admin's own. A
//                                   marker keeps its record of the token first (marker.ts,
//                                   `keepRecord`); when the admin is a marker itself on this
//                                   device, the call is refused unless that record is here.
//
// Each goes through the wallet's one write path with the caller saying it is the admin (K-09); the
// program still decides on chain. While the programs are not in the build's table nothing is read
// or built.

import {
  type ChainContext,
  type ChainMarker,
  MARKER_TRUSTED,
  ZERO_ADDRESS,
  addMarkerInputs,
  holdIsOver,
  isAddress,
  readAccountKind,
  readMarker,
  readOwnerOf,
  readRelease,
  readReserved,
  readReservedFor,
  reserveForInputs,
  retireMarkerInputs,
} from "@kalux/chain";
import { type MarkNetwork, type MarkTokenFailure, type Name, businessMatch, parseMarkToken } from "@kalux/core";
import { isOrganisationForm } from "./ask";
import { marksLive } from "./live";
import type { KeptEvidence } from "./evidence";
import type { MarkerPort } from "./marker_port";
import { ADMIN_ACCOUNT, isAdminAccount } from "./marker_role";
import type { ReadOptions, WriteOutcome } from "./marker";

export type AdminRefusal =
  | { readonly reason: "not_live" | "not_admin" | "bad_address" | "zero_address" | "unreadable" | "not_buildable" }
  /** add_marker: the markers mapping holds this account already (`voidFrom` MARKER_TRUSTED while trusted). */
  | { readonly reason: "already_added"; readonly voidFrom: number }
  /** retire_marker: the account was never added. */
  | { readonly reason: "never_added" }
  /** retire_marker: not a block height. */
  | { readonly reason: "bad_height" }
  /** retire_marker: the block is above the latest one. */
  | { readonly reason: "above_height"; readonly height: number }
  /** retire_marker: the block is not below the one stored, so it would not move earlier. */
  | { readonly reason: "not_earlier"; readonly stored: number }
  | { readonly reason: "bad_token"; readonly failure: MarkTokenFailure | "empty" }
  | { readonly reason: "other_network"; readonly network: MarkNetwork }
  /** reserve_for: not an organisation's own name on the business list. */
  | { readonly reason: "not_listed" }
  /** reserve_for: the chain does not keep the name reserved (the list is not in yet, or the admin unreserved it). */
  | { readonly reason: "not_reserved" }
  /** reserve_for: the chain keeps it for this account already. */
  | { readonly reason: "already_kept" }
  /** reserve_for: someone holds the name. */
  | { readonly reason: "held" }
  /** reserve_for: released less than 365 days ago; the hold ends at `endsAt`. */
  | { readonly reason: "in_hold"; readonly endsAt: number }
  | { readonly reason: "account_is_person" }
  /** reserve_for: the admin account claims no name (D17). */
  | { readonly reason: "account_is_admin" }
  /** reserve_for: the admin is a marker on this device and keeps no record of this token. */
  | { readonly reason: "no_record" };

type Refused = { ok: false; refusal: AdminRefusal };
const no = (refusal: AdminRefusal): Refused => ({ ok: false, refusal });
const freshRead = (options: ReadOptions) => ({ fresh: true as const, ...(options.signal ? { signal: options.signal } : {}) });

function gate(chain: ChainContext | null, me: string | null): Refused | null {
  if (!marksLive(chain)) return no({ reason: "not_live" });
  if (!isAdminAccount(me)) return no({ reason: "not_admin" });
  return null;
}

const typedAddress = (typed: string): { ok: true; value: string } | Refused => {
  const a = typeof typed === "string" ? typed.trim() : "";
  if (!isAddress(a)) return no({ reason: "bad_address" });
  if (a === ZERO_ADDRESS) return no({ reason: "zero_address" });
  return { ok: true, value: a };
};

// ---------------------------------------------------------------------------
// add_marker
// ---------------------------------------------------------------------------

export type PlannedAdd = { readonly marker: string; readonly self: boolean };

export async function planAddMarker(chain: ChainContext | null, me: string | null, typed: string, options: ReadOptions = {}): Promise<{ ok: true; plan: PlannedAdd } | Refused> {
  const closed = gate(chain, me);
  if (closed) return closed;
  const a = typedAddress(typed);
  if (!a.ok) return a;
  const entry = await readMarker(chain as ChainContext, a.value, freshRead(options));
  if (!entry.ok) return no({ reason: "unreadable" });
  if (entry.value !== null) return no({ reason: "already_added", voidFrom: entry.value.voidFrom });
  return { ok: true, plan: { marker: a.value, self: a.value === me } };
}

// ---------------------------------------------------------------------------
// retire_marker
// ---------------------------------------------------------------------------

export type PlannedRetire = { readonly marker: string; readonly voidFrom: number; readonly entry: ChainMarker; readonly height: number };

export async function planRetireMarker(chain: ChainContext | null, me: string | null, typed: string, typedFrom: string, options: ReadOptions = {}): Promise<{ ok: true; plan: PlannedRetire } | Refused> {
  const closed = gate(chain, me);
  if (closed) return closed;
  const a = typedAddress(typed);
  if (!a.ok) return a;
  const from = typeof typedFrom === "string" ? typedFrom.trim().replace(/[,_\s]/g, "") : "";
  if (!/^(0|[1-9][0-9]{0,9})$/.test(from) || Number(from) >= MARKER_TRUSTED) return no({ reason: "bad_height" });
  const voidFrom = Number(from);
  const c = chain as ChainContext;
  const read = freshRead(options);
  const [entry, height] = await Promise.all([readMarker(c, a.value, read), c.explorer.latestHeight(read)]);
  if (!entry.ok || !height.ok) return no({ reason: "unreadable" });
  if (entry.value === null) return no({ reason: "never_added" });
  if (voidFrom > height.value) return no({ reason: "above_height", height: height.value });
  if (voidFrom >= entry.value.voidFrom) return no({ reason: "not_earlier", stored: entry.value.voidFrom });
  return { ok: true, plan: { marker: a.value, voidFrom, entry: entry.value, height: height.value } };
}

// ---------------------------------------------------------------------------
// reserve_for
// ---------------------------------------------------------------------------

export type PlannedKeep = {
  readonly name: Name;
  readonly account: string;
  /** The account the chain keeps the name for now, when another one: this call moves it. */
  readonly movesFrom: string | null;
};

/**
 * Plans `reserve_for` from a business's token. `records`, when given, are the records this account
 * keeps as a marker on this device: the call is then refused unless one of them is for the token's
 * name and account (the marker's check comes before the admin's write, business-mark.md, section 5).
 * When the admin is not a marker, another account holds the record, and the page says so.
 */
export async function planKeepName(
  chain: ChainContext | null,
  me: string | null,
  typedToken: string,
  options: ReadOptions = {},
  records?: readonly KeptEvidence[],
): Promise<{ ok: true; plan: PlannedKeep } | Refused> {
  const closed = gate(chain, me);
  if (closed) return closed;
  const c = chain as ChainContext;
  const line = typeof typedToken === "string" ? typedToken.trim() : "";
  if (line.length === 0) return no({ reason: "bad_token", failure: "empty" });
  const token = parseMarkToken(line);
  if (!token.ok) return no({ reason: "bad_token", failure: token.reason });
  if (token.value.network !== c.explorer.network.name) return no({ reason: "other_network", network: token.value.network });
  const { name, account } = token.value;
  if (account === ADMIN_ACCOUNT) return no({ reason: "account_is_admin" });
  // Only an organisation's own name on the list: never an impostor form kept around it.
  if (businessMatch(name)?.exact !== true || !isOrganisationForm(name)) return no({ reason: "not_listed" });
  if (records !== undefined && !records.some((e) => e.record.name === name && e.record.account === account && e.record.marker === me)) return no({ reason: "no_record" });
  const read = freshRead(options);
  const [owner, reserved, keptFor, release, kind, height] = await Promise.all([
    readOwnerOf(c, name, read),
    readReserved(c, name, read),
    readReservedFor(c, name, read),
    readRelease(c, name, read),
    readAccountKind(c, account, read),
    c.explorer.latestHeight(read),
  ]);
  if (!owner.ok || !reserved.ok || !keptFor.ok || !release.ok || !kind.ok || !height.ok) return no({ reason: "unreadable" });
  if (owner.value !== null) return no({ reason: "held" });
  if (release.value !== null && !holdIsOver(release.value, height.value)) return no({ reason: "in_hold", endsAt: release.value.holdEndsAt });
  if (keptFor.value === account) return no({ reason: "already_kept" });
  if (!reserved.value && keptFor.value === null) return no({ reason: "not_reserved" });
  if (kind.value === "person") return no({ reason: "account_is_person" });
  return { ok: true, plan: { name, account, movesFrom: keptFor.value } };
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

export type AdminDone = { readonly ok: false; readonly refusal: AdminRefusal } | { readonly ok: true; readonly outcome: WriteOutcome };

type Deps = { readonly chain: ChainContext | null; readonly port: MarkerPort };

async function sendAdmin(deps: Deps, me: string, call: { ok: true; value: Parameters<MarkerPort["send"]>[0] } | { ok: false }, confirm: () => Promise<boolean>): Promise<AdminDone> {
  if (!call.ok) return no({ reason: "not_buildable" });
  const sent = await deps.port.send(call.value, { admin: true, as: me });
  if (sent.kind === "not_sent" && sent.problem === "refused" && sent.detail === "not_in_table") return no({ reason: "not_live" });
  if (sent.kind !== "on_chain") return { ok: true, outcome: sent };
  const done = await confirm().catch(() => false);
  return { ok: true, outcome: { kind: done ? "done" : "unconfirmed" } };
}

/** Adds a marker: planned again fresh, then one approval in Shield, then read back. */
export async function addMarker(deps: Deps, me: string | null, typed: string, options: ReadOptions = {}): Promise<AdminDone> {
  const planned = await planAddMarker(deps.chain, me, typed, options);
  if (!planned.ok) return planned;
  const { marker } = planned.plan;
  return sendAdmin(deps, me as string, addMarkerInputs(marker), async () => {
    const r = await readMarker(deps.chain as ChainContext, marker, freshRead(options));
    return r.ok && r.value !== null && r.value.voidFrom === MARKER_TRUSTED;
  });
}

/** Retires a marker from a block on: planned again fresh, then one approval in Shield, then read back. */
export async function retireMarker(deps: Deps, me: string | null, typed: string, typedFrom: string, options: ReadOptions = {}): Promise<AdminDone> {
  const planned = await planRetireMarker(deps.chain, me, typed, typedFrom, options);
  if (!planned.ok) return planned;
  const { marker, voidFrom } = planned.plan;
  return sendAdmin(deps, me as string, retireMarkerInputs(marker, voidFrom), async () => {
    const r = await readMarker(deps.chain as ChainContext, marker, freshRead(options));
    return r.ok && r.value !== null && r.value.voidFrom === voidFrom;
  });
}

/** Keeps a name for the token's account: planned again fresh, then one approval in Shield, then read back. */
export async function keepName(deps: Deps, me: string | null, typedToken: string, options: ReadOptions = {}, records?: readonly KeptEvidence[]): Promise<AdminDone> {
  const planned = await planKeepName(deps.chain, me, typedToken, options, records);
  if (!planned.ok) return planned;
  const { name, account } = planned.plan;
  return sendAdmin(deps, me as string, reserveForInputs(name, account), async () => {
    const r = await readReservedFor(deps.chain as ChainContext, name, freshRead(options));
    return r.ok && r.value === account;
  });
}
