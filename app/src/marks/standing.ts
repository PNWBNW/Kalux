// Whether a page shows a business mark beside an account, and what with (business-mark.md, slice
// M4). Every page that shows a business asks this module, passing the account it shows: a
// posting's or listing's poster, the account that sent an answer, the other side of a
// conversation, the holder on a profile's card.
//
// The rule itself is chain's `markStanding`, through `readMarkStanding`: a mark shows only when it
// says shown. This module only turns its answer into what a page draws:
//
//   not_live  the marks program is not in the table this build reads: nothing is drawn and
//             nothing is read (the real build today, until the program is deployed)
//   none      no mark the app shows: none, one of the six rules hides it, or the name and domain
//             fail the marking rule (markFitsName, below). Nothing is drawn: most honest
//             businesses have no mark, so its absence is never a warning
//   failed    a read failed, or the network holds something the program could not have written:
//             the page says it could not check (core's MARK_COULD_NOT_CHECK), never "no mark"
//   shown     the label and its panel
//
// A failed read is never remembered: the next page asks again.

import { type ChainContext, type ChainMarker, type MarkShown, isAddress, readMarkStanding, readMarker, readOwnerOf, readReservedFor } from "@kalux/chain";
import { nameRefusal, planMark } from "@kalux/core";
import { marksLive, namesLive } from "./live";

export type MarkView =
  | { readonly kind: "not_live" }
  | { readonly kind: "none" }
  | { readonly kind: "failed" }
  | {
      readonly kind: "shown";
      readonly mark: MarkShown;
      /** The network the mark was read on: a mark made on testnet means nothing on mainnet. */
      readonly network: "testnet" | "mainnet";
      /** When a marker's end was ignored (rule 6): who ended it, at which block, and from which block the admin retired that marker. */
      readonly endIgnored: { readonly by: string; readonly at: number; readonly voidFrom: number } | null;
    };

/**
 * Whether a mark the six rules show also passes the marking rule a marker's page runs before it
 * writes (core's `planMark`, D16): neither the name nor the domain's first label matches the app's
 * own words or the business list, unless the official-domain check (4) is set and both are exact
 * forms on one organisation's line. The program cannot hold the list, so a careless or stolen marker
 * key could still write a look-alike (`paypa1` with `paypa1.com`); the viewer's app hides it here.
 * A mark with no domain is held to the name alone, as setup would refuse it (core's `nameRefusal`).
 */
export function markFitsName(name: string, shown: MarkShown): boolean {
  if (shown.domain === null) return nameRefusal(name) === null;
  return planMark({ name, account: shown.mark.holder, marker: shown.mark.by, domain: shown.domain, checks: shown.mark.checks }).ok;
}

/** What a read is told: `signal` stops it, `height` judges at a given height (tests). */
export type MarkReadOptions = { readonly signal?: AbortSignal; readonly height?: number };

/**
 * The mark to show beside `account` for the name `name`, or why there is none; "aborted" when the
 * signal stopped it. A name that is not a valid name, or an account that is not an address, has
 * no mark (the program keys marks by valid names only) and nothing is read for it.
 */
export async function readMarkView(chain: ChainContext | null, name: string, account: string | null, options: MarkReadOptions = {}): Promise<MarkView | "aborted"> {
  if (!marksLive(chain)) return { kind: "not_live" };
  if (account === null || !isAddress(account)) return { kind: "none" };
  const read = { ...(options.signal ? { signal: options.signal } : {}) };
  const r = await readMarkStanding(chain, name, account, { ...read, ...(options.height !== undefined ? { height: options.height } : {}) });
  if (options.signal?.aborted) return "aborted";
  if (!r.ok) {
    if (r.reason === "aborted") return "aborted";
    if (r.reason === "not_deployed") return { kind: "not_live" };
    if (r.reason === "bad_input") return { kind: "none" };
    return { kind: "failed" };
  }
  const standing = r.value;
  if (!standing.shown || !markFitsName(name, standing)) return { kind: "none" };
  let endIgnored: { by: string; at: number; voidFrom: number } | null = null;
  const m = standing.mark;
  if (standing.endIgnored && m.endedBy !== null) {
    // readMarkStanding read this entry to decide rule 6; it is in the explorer's cache.
    const ender = await readMarker(chain, m.endedBy, read);
    if (options.signal?.aborted) return "aborted";
    if (!ender.ok) return ender.reason === "aborted" ? "aborted" : { kind: "failed" };
    const entry: ChainMarker | null = ender.value;
    if (entry === null || entry.voidFrom > m.endedAt) return { kind: "failed" };
    endIgnored = { by: m.endedBy, at: m.endedAt, voidFrom: entry.voidFrom };
  }
  return { kind: "shown", mark: standing, network: chain.explorer.network.name, endIgnored };
}

/** D14: whether the admin kept this name for the account that holds it now. */
export type AdminKept = "kept" | "not_kept" | "failed" | "not_live";

/**
 * Whether `reserved_for[key]` and `owner_of[key]` both name `account` (the names program keeps
 * `reserved_for` after the account registers the name). Only the profile asks, and only when no
 * mark shows: the line is never a label, and says nothing about what was checked.
 */
export async function readAdminKept(chain: ChainContext | null, name: string, account: string | null, options: MarkReadOptions = {}): Promise<AdminKept | "aborted"> {
  if (!namesLive(chain)) return "not_live";
  if (account === null || !isAddress(account)) return "not_kept";
  const read = { ...(options.signal ? { signal: options.signal } : {}) };
  const [keptFor, owner] = await Promise.all([readReservedFor(chain, name, read), readOwnerOf(chain, name, read)]);
  if (options.signal?.aborted) return "aborted";
  for (const r of [keptFor, owner]) {
    if (r.ok) continue;
    if (r.reason === "aborted") return "aborted";
    if (r.reason === "not_deployed") return "not_live";
    if (r.reason === "bad_input") return "not_kept";
    return "failed";
  }
  return keptFor.ok && owner.ok && keptFor.value === account && owner.value === account ? "kept" : "not_kept";
}
