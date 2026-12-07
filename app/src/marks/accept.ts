// A mark waiting for its holder (business-mark.md, slice M5, decision D13): the business reads the
// mark a marker made on the name it holds, sees its words, and accepts it on chain. Only then does
// any page show it.
//
// What the holder accepts is exactly what it read. `accept_mark` takes the mark's checks, domain
// length, domain and evidence as inputs, and the program's on-chain code asserts each equals the
// mark it holds (DECISIONS.md, addendum of 2026-12-06). The inputs here are always the ones of the
// mark the page showed (chain's `acceptMarkInputs` on that mark, never on a later read), so a mark
// a marker swaps between the read and the accept makes the accept fail on chain. The mark is also
// read again just before Shield is asked: one that changed by then is shown afresh and nothing is
// signed.
//
// The app accepts only a mark it would show once accepted: chain's six rules (`markStanding`, with
// the accept assumed at the latest height) and the viewer's marking rule (`markFitsName`). A mark
// no page would draw is refused before signing, with why: accepting it would be a public statement
// by the business that nobody is ever shown.

import { type ChainContext, type ChainMark, type MarkShown, acceptMarkInputs, isAddress, markStanding, readMark, readMarker, readNameInfo, readOwnerOf } from "@kalux/chain";
import { isName } from "@kalux/core";
import { marksLive } from "./live";
import type { MarksPort, SendOutcome } from "./port";
import { markFitsName } from "./standing";

/** Why a waiting mark cannot be accepted here: it would show on no page. */
export type WouldNotShow =
  /** The marker that made it is not in the markers mapping. */
  | "marker_unknown"
  /** The admin retired that marker at or before the mark. */
  | "marker_void"
  /** It holds a check this app has no words for. */
  | "unknown_check"
  /** Its domain is not one this app shows (core's domain rule and the public suffix rule). */
  | "bad_domain"
  /** The name and the domain fail the marking rule (a look-alike). */
  | "look_alike";

export type OwnMark =
  /** The marks or names program is not in this build's table: nothing was read. */
  | { readonly kind: "not_live" }
  /** This account keeps no business name. */
  | { readonly kind: "no_name" }
  /** A read failed: the page says it could not check, never that there is no mark. */
  | { readonly kind: "failed" }
  | { readonly kind: "none" }
  /** The chain says this account does not hold the name now, or holds it as a person's. */
  | { readonly kind: "not_held" }
  /** The mark under this name is for another account (one that held the name before, or another the marker named). */
  | { readonly kind: "other_holder" }
  | { readonly kind: "ended"; readonly by: "holder" | "marker" }
  | { readonly kind: "expired" }
  /** Accepted already: the page draws it as every other page does. */
  | { readonly kind: "accepted" }
  | {
      readonly kind: "waiting";
      readonly mark: ChainMark;
      /** The words, when the app has words for it (null for an unknown check or a domain it does not show). */
      readonly shown: MarkShown | null;
      readonly height: number;
      readonly network: "testnet" | "mainnet";
      /** Null when it can be accepted here. */
      readonly wouldNotShow: WouldNotShow | null;
    };

export type OwnMarkOptions = { readonly signal?: AbortSignal; readonly height?: number };

/**
 * The mark on `name`, the business name this account holds, as its holder `me` sees it. Every read
 * is fresh. Nothing is read in a build whose table lacks the marks or names program.
 */
export async function readOwnMark(chain: ChainContext | null, name: string | null, me: string | null, options: OwnMarkOptions = {}): Promise<OwnMark> {
  if (!marksLive(chain)) return { kind: "not_live" };
  if (name === null || !isName(name) || me === null || !isAddress(me)) return { kind: "no_name" };
  const read = { fresh: true, ...(options.signal ? { signal: options.signal } : {}) };
  const got = await readMark(chain, name, read);
  if (!got.ok) return got.reason === "not_deployed" ? { kind: "not_live" } : got.reason === "bad_input" ? { kind: "no_name" } : { kind: "failed" };
  const m = got.value;
  if (m === null) return { kind: "none" };
  if (m.holder !== me) return { kind: "other_holder" };
  if (m.endedBy !== null) return { kind: "ended", by: m.endedBy === m.holder ? "holder" : "marker" };
  if (m.acceptedAt !== 0) return { kind: "accepted" };
  const [height, owner, info, marker] = await Promise.all([
    options.height !== undefined ? Promise.resolve({ ok: true as const, value: options.height }) : chain.explorer.latestHeight(read),
    readOwnerOf(chain, name, read),
    readNameInfo(chain, name, read),
    readMarker(chain, m.by, read),
  ]);
  if (!height.ok || !owner.ok || !info.ok || !marker.ok) return { kind: "failed" };
  if (height.value >= m.expiresAt) return { kind: "expired" };
  if (owner.value !== me || info.value?.kind !== "business") return { kind: "not_held" };
  // Judged as it would be once accepted now: the accept lands at a height at or above this one.
  const once = markStanding({
    mark: { ...m, acceptedAt: Math.max(height.value, m.markedAt, 1) },
    name: { owner: owner.value, kind: info.value.kind },
    marker: marker.value,
    ender: undefined,
    height: height.value,
    shown: me,
  });
  const network = chain.explorer.network.name;
  const waiting = (shown: MarkShown | null, wouldNotShow: WouldNotShow | null): OwnMark => ({ kind: "waiting", mark: m, shown, height: height.value, network, wouldNotShow });
  if (!once.shown) {
    switch (once.reason) {
      case "marker_unknown":
      case "marker_void":
      case "unknown_check":
      case "bad_domain":
        return waiting(null, once.reason);
      case "expired":
        return { kind: "expired" };
      default:
        // Rules 1 to 3 were read above; a marker entry that was not given cannot happen here.
        return { kind: "failed" };
    }
  }
  return waiting(once, markFitsName(name, once) ? null : "look_alike");
}

/** Every member of two marks equal: the mark read again is the one the page showed. */
export function sameMark(a: ChainMark, b: ChainMark): boolean {
  return (
    a.holder === b.holder &&
    a.by === b.by &&
    a.checks === b.checks &&
    a.domainLength === b.domainLength &&
    a.domainFields.length === b.domainFields.length &&
    a.domainFields.every((f, i) => f === b.domainFields[i]) &&
    a.evidence === b.evidence &&
    a.markedAt === b.markedAt &&
    a.expiresAt === b.expiresAt &&
    a.acceptedAt === b.acceptedAt &&
    a.endedAt === b.endedAt &&
    a.endedBy === b.endedBy
  );
}

export type AcceptRefusal =
  /** The marks or names program is not live: nothing was read, built or signed. */
  | "not_live"
  /** Read again, the mark is no longer one waiting to be accepted (`now` says what it is). */
  | "not_waiting"
  /** Read again, the mark is not the one the page showed: shown afresh, nothing signed. */
  | "changed"
  /** It would show on no page (`now` says why). */
  | "would_not_show"
  /** Chain's builder refused the mark (already accepted or ended, or not a mark it decoded). */
  | "not_acceptable";

export type AcceptDone =
  | { readonly ok: false; readonly reason: AcceptRefusal; readonly now: OwnMark | null }
  /** Shield was asked. `accepted`: on chain, and read back accepted. `unconfirmed`: on chain, not read back accepted yet. */
  | { readonly ok: true; readonly outcome: { readonly kind: "accepted" } | { readonly kind: "unconfirmed" } | Exclude<SendOutcome, { kind: "on_chain" }> };

export type AcceptDeps = { readonly chain: ChainContext | null; readonly port: MarksPort };

/**
 * Accepts the mark the page showed (`shown`, from `readOwnMark`), for the name this account holds.
 * Refuses before anything is signed: not live; the mark read again is not waiting, is another
 * mark, or would show on no page. Then one approval in Shield, with the shown mark's own values.
 */
export async function acceptMark(deps: AcceptDeps, name: string, me: string, shown: ChainMark, options: OwnMarkOptions = {}): Promise<AcceptDone> {
  if (!marksLive(deps.chain)) return { ok: false, reason: "not_live", now: null };
  const now = await readOwnMark(deps.chain, name, me, options);
  if (now.kind === "not_live") return { ok: false, reason: "not_live", now: null };
  if (now.kind !== "waiting") return { ok: false, reason: "not_waiting", now };
  if (!sameMark(now.mark, shown)) return { ok: false, reason: "changed", now };
  if (now.wouldNotShow !== null) return { ok: false, reason: "would_not_show", now };
  const call = acceptMarkInputs(shown);
  if (!call.ok) return { ok: false, reason: "not_acceptable", now };
  const sent = await deps.port.send(call.value);
  if (sent.kind === "not_sent" && sent.problem === "refused" && sent.detail === "not_in_table") return { ok: false, reason: "not_live", now: null };
  if (sent.kind !== "on_chain") return { ok: true, outcome: sent };
  const after = await readOwnMark(deps.chain, name, me, options);
  return { ok: true, outcome: after.kind === "accepted" ? { kind: "accepted" } : { kind: "unconfirmed" } };
}
