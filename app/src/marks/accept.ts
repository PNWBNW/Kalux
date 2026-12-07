// A mark waiting for its holder (business-mark.md, slice M5, decision D13): the business reads the
// mark a marker made on the name it holds, sees its words, and accepts it on chain. Only then does
// any page show it.
//
// What the holder accepts is exactly what it read. `accept_mark` takes the mark's checks, domain
// length, domain and evidence as inputs, and the program's on-chain code asserts each equals the
// mark it holds (DECISIONS.md, addendum of 2026-12-06). The inputs here are always the ones of the
// mark the page showed (chain's `acceptMarkInputs` on that mark, never on a later read), so a mark
// whose checks, domain or evidence a marker changes between the read and the accept makes the
// accept fail on chain. The program binds only those four: who made the mark, when it was made and
// when it ends are not inputs, so a mark written again with the same four (the same marker renewing
// it for fewer days, or another marker) is accepted in its place. The app narrows that window from
// both ends: the mark is read again just before Shield is asked, and one that changed by then is
// shown afresh and nothing is signed; and once the accept reaches the chain, the mark is read again
// and compared with the one the page showed on every member (`readAfterAccept`), so the page never
// says the mark it showed now shows when another was accepted.
//
// The app accepts only a mark it would show once accepted: chain's six rules (`markStanding`, with
// the accept assumed at the latest height) and the viewer's marking rule (`markFitsName`). A mark
// no page would draw is refused before signing, with why: accepting it would be a public statement
// by the business that nobody is ever shown.

import { type ChainContext, type ChainMark, type MarkShown, acceptMarkInputs, isAddress, markStanding, readMark, readMarkStanding, readMarker, readNameInfo, readOwnerOf } from "@kalux/chain";
import { isName } from "@kalux/core";
import type { VaultSession } from "@kalux/vault";
import { marksLive } from "./live";
import type { MarksPort, SendOutcome } from "./port";
import { type PendingAccept, clearPending, keepPending, sameWaiting, settlePending } from "./pending";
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
  // A mark that fails the viewer's marking rule shows on no page: its words are not given either,
  // so the page never draws a look-alike domain in the label's own form.
  return markFitsName(name, once) ? waiting(once, null) : waiting(null, "look_alike");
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
  | "not_acceptable"
  /** An earlier accept of this same mark may still land (pending.ts): nothing signed. */
  | "pending"
  /** The accept could not be kept on this device before Shield was asked: nothing signed. */
  | "not_kept";

/**
 * How an accept that reached the chain reads afterwards:
 *   - "accepted": the mark read again is the one the page showed, accepted, and it shows by
 *     chain's six rules and the viewer's marking rule;
 *   - "accepted_other": a mark on the name is accepted, but it is not the one the page showed. The
 *     accept binds only the checks, the domain and the evidence, so who made the mark, when it was
 *     made and when it ends can change while Shield is asking;
 *   - "accepted_hidden": the mark the page showed is accepted, and no page shows it now;
 *   - "unconfirmed": not read back accepted yet (or the read failed).
 */
export type AcceptedOutcome = { readonly kind: "accepted" } | { readonly kind: "accepted_other" } | { readonly kind: "accepted_hidden" } | { readonly kind: "unconfirmed" };

export type AcceptDone =
  | { readonly ok: false; readonly reason: AcceptRefusal; readonly now: OwnMark | null }
  /** Shield was asked. */
  | { readonly ok: true; readonly outcome: AcceptedOutcome | Exclude<SendOutcome, { kind: "on_chain" }> };

export type AcceptDeps = {
  readonly chain: ChainContext | null;
  readonly port: MarksPort;
  /** The open account's vault: the accept that may still land is kept there (pending.ts). */
  readonly session: Pick<VaultSession, "transaction">;
  /** This device's clock, in milliseconds. */
  readonly now?: () => number;
};

/**
 * The mark on `name` read again after an accept reached the chain, against the mark the page showed
 * (`shown`). Every read is fresh.
 */
export async function readAfterAccept(chain: ChainContext, name: string, me: string, shown: ChainMark, options: OwnMarkOptions = {}): Promise<AcceptedOutcome> {
  const read = { fresh: true, ...(options.signal ? { signal: options.signal } : {}) };
  const got = await readMark(chain, name, read);
  if (!got.ok || got.value === null || got.value.acceptedAt === 0) return { kind: "unconfirmed" };
  if (!sameWaiting(got.value, shown)) return { kind: "accepted_other" };
  const standing = await readMarkStanding(chain, name, me, read);
  if (!standing.ok) return { kind: "unconfirmed" };
  const s = standing.value;
  if (!s.shown) return { kind: "accepted_hidden" };
  // Read once more by the standing reader: it must still be the mark the page showed.
  if (!sameWaiting(s.mark, shown)) return { kind: "accepted_other" };
  return markFitsName(name, s) ? { kind: "accepted" } : { kind: "accepted_hidden" };
}

/**
 * Accepts the mark the page showed (`shown`, from `readOwnMark`), for the name this account holds.
 * Refuses before anything is signed: not live; an earlier accept of this mark may still land; the
 * mark read again is not waiting, is another mark, or would show on no page; the accept could not
 * be kept on this device. Then one approval in Shield, with the shown mark's own values. What
 * reached the chain is read again and compared with the mark the page showed.
 */
export async function acceptMark(deps: AcceptDeps, name: string, me: string, shown: ChainMark, options: OwnMarkOptions = {}): Promise<AcceptDone> {
  if (!marksLive(deps.chain)) return { ok: false, reason: "not_live", now: null };
  const clock = deps.now ?? Date.now;
  const now = await readOwnMark(deps.chain, name, me, options);
  if (now.kind === "not_live") return { ok: false, reason: "not_live", now: null };
  const pending = await settlePending(deps.session, name, now, clock());
  if (pending.kind === "holding") return { ok: false, reason: "pending", now };
  if (now.kind !== "waiting") return { ok: false, reason: "not_waiting", now };
  if (!sameMark(now.mark, shown)) return { ok: false, reason: "changed", now };
  if (now.wouldNotShow !== null) return { ok: false, reason: "would_not_show", now };
  const call = acceptMarkInputs(shown);
  if (!call.ok || !isName(name)) return { ok: false, reason: "not_acceptable", now };
  // Kept before Shield is asked: from here the accept may land at any later time.
  const kept: PendingAccept = { name, mark: shown, at: clock() };
  if (!(await keepPending(deps.session, kept))) return { ok: false, reason: "not_kept", now };
  const sent = await deps.port.send(call.value);
  if (sent.kind === "not_sent") {
    // Shield did not send it, or the network refused it: it cannot land.
    await clearPending(deps.session, kept).catch(() => undefined);
    if (sent.problem === "refused" && sent.detail === "not_in_table") return { ok: false, reason: "not_live", now: null };
    return { ok: true, outcome: sent };
  }
  // It may still land: kept, so the page does not offer Accept again for a while.
  if (sent.kind === "maybe") return { ok: true, outcome: sent };
  const after = await readAfterAccept(deps.chain, name, me, shown, options).catch((): AcceptedOutcome => ({ kind: "unconfirmed" }));
  // Landed: nothing may still land. Not read back yet: kept until a read shows it.
  if (after.kind !== "unconfirmed") await clearPending(deps.session, kept).catch(() => undefined);
  return { ok: true, outcome: after };
}
