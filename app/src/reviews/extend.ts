// Extending an offer (docs/architecture/HANDOFF.md, parts 2 and 5): the business moves its offer's
// deadline later with `extend`, which spends the OfferCopy it holds and makes a slip for the other
// side and a new copy for itself. One approval each time.
//
// The new deadline is made as an offer's is: a whole day (a multiple of 28,800), 1 to 365 days of
// blocks after the height read (core's `acceptByFor`), and later than every copy's. Extend spends
// the unspent copy with the latest `accept_by`, so a new slip is later than every copy. It is not
// offered once a JobAccepted with the offer id is read, nor before the offer is on chain.
//
// The vault keeps an entry in `job_offer_sends` before Shield is asked, with the deadline, so a
// try again sends the same deadline. A late extension is harmless: the network refuses a copy
// already spent, and checkOffersSent keeps the new copy's deadline whenever it is read, here or
// on another device. So giving up forgets the entry.

import { type LocalId, MAX_EARLIER_DEADLINES, type OfferedJob, acceptByFor, isOfferDayCount } from "@kalux/core";
import { extendInputs } from "@kalux/chain";
import { type ExtendSend, MAX_EXTEND_SENDS, extendSendOf, withExtendSend, withTxId, withoutExtendSend } from "./kept";
import type { SendOutcome, SendStage } from "./port";
import {
  type HeldCopy,
  type OffersDeps,
  RESEND_WAIT_MS,
  change,
  copiesOf,
  height,
  held,
  loadStore,
  offerFromChain,
  offerLock,
  offersOpen,
  readCopies,
  withOffered,
} from "./service";

/** Why nothing was sent. Each is decided before Shield is asked. */
export type ExtendRefusal =
  | "not_live"
  | "chain_unreadable"
  | "records_unreadable"
  | "damaged"
  | "full"
  | "in_progress"
  | "bad_days"
  | "bad_input"
  /** No offer kept with this reference. */
  | "no_offer"
  /** A JobAccepted with the offer id is read: nothing is left to extend. */
  | "already_accepted"
  /** No unspent copy of the offer is in this account's records: it is not on chain yet, or every copy is spent. */
  | "not_on_chain"
  /** The deadline asked for is not later than the latest copy's. */
  | "not_later"
  /** An earlier try was handed to Shield less than RESEND_WAIT_MS ago. */
  | "still_pending"
  /** No extension entry to send again or give up. */
  | "no_entry";

export type ExtendDone = { readonly ok: true; readonly ref: LocalId; readonly acceptBy: number; readonly outcome: SendOutcome } | { readonly ok: false; readonly reason: ExtendRefusal };

/** The copy Extend spends: the unspent one with the latest `accept_by`. */
export function latestCopy(copies: readonly HeldCopy[]): HeldCopy | null {
  let best: HeldCopy | null = null;
  for (const c of copies) if (c.unspent && (best === null || c.acceptBy > best.acceptBy)) best = c;
  return best;
}

type Ready = { readonly offered: OfferedJob; readonly copy: HeldCopy };

/** Reads the business's records and brings the offer up to date; the copy Extend would spend, or why there is none. */
async function ready(deps: OffersDeps, ref: LocalId): Promise<{ ok: true; value: Ready } | { ok: false; reason: ExtendRefusal }> {
  const store = await loadStore(deps.session);
  if (!store) return { ok: false, reason: "damaged" };
  const kept = store.jobs.offered.find((o) => o.ref === ref);
  if (!kept) return { ok: false, reason: "no_offer" };
  if (kept.accepted) return { ok: false, reason: "already_accepted" };
  const read = await readCopies(deps);
  if (!read.ok) return { ok: false, reason: "records_unreadable" };
  const usedJobs = new Set(store.jobs.offered.flatMap((o) => (o.job === null || o.ref === ref ? [] : [o.job])));
  const offered = offerFromChain(kept, read.copies, read.accepted, usedJobs);
  if (offered !== kept) {
    const r = await change<null, never>(deps.session, deps.now(), (s) => {
      const now = s.jobs.offered.find((o) => o.ref === ref);
      if (!now) return { store: s, value: null };
      const ext = extendSendOf(s.sends, ref);
      const sends = ext && offered.acceptBy >= ext.acceptBy ? withoutExtendSend(s.sends, ref) : s.sends;
      return { store: { jobs: withOffered(s.jobs, offered), sends }, value: null };
    });
    if (!r.ok) return r;
  }
  if (offered.accepted) return { ok: false, reason: "already_accepted" };
  const copy = latestCopy(copiesOf(read.copies, offered));
  return copy ? { ok: true, value: { offered, copy } } : { ok: false, reason: "not_on_chain" };
}

/** Asks Shield for `extend` to `acceptBy` with the entry kept first; keeps how it ended. */
async function send(deps: OffersDeps, at: Ready, acceptBy: number, onStage?: (stage: SendStage) => void): Promise<ExtendDone> {
  const { offered, copy } = at;
  if (acceptBy <= copy.acceptBy || acceptBy <= offered.acceptBy) return { ok: false, reason: "not_later" };
  const call = extendInputs(copy.record, acceptBy);
  if (!call.ok) return { ok: false, reason: call.reason === "not_later" ? "not_later" : "bad_input" };
  const started = deps.now();
  const kept = await change<null, ExtendRefusal>(deps.session, started, (s) => {
    const now = extendSendOf(s.sends, offered.ref);
    if (!now && s.sends.extends.length >= MAX_EXTEND_SENDS) return { refused: "full" };
    const entry: ExtendSend = {
      ref: offered.ref,
      acceptBy,
      status: "asking",
      problem: null,
      mayHaveLanded: now?.mayHaveLanded ?? false,
      lastTry: { at: started, transactionId: null },
      txIds: now?.acceptBy === acceptBy ? now.txIds : [],
    };
    return { store: { ...s, sends: withExtendSend(s.sends, entry) }, value: null };
  });
  if (!kept.ok) return kept;
  const outcome = await deps.port.send(call.value, onStage);
  const ended = deps.now();
  await change<null, never>(deps.session, ended, (s) => {
    const now = extendSendOf(s.sends, offered.ref);
    if (!now) return { store: s, value: null };
    if (outcome.kind === "on_chain") {
      const o = s.jobs.offered.find((x) => x.ref === offered.ref);
      const jobs = o && o.acceptBy < acceptBy ? withOffered(s.jobs, { ...o, earlier: [...o.earlier, o.acceptBy].slice(-MAX_EARLIER_DEADLINES), acceptBy }) : s.jobs;
      return { store: { jobs, sends: withoutExtendSend(s.sends, offered.ref) }, value: null };
    }
    const next: ExtendSend =
      outcome.kind === "not_sent"
        ? { ...now, status: "failed", problem: outcome.problem, lastTry: now.mayHaveLanded ? now.lastTry : null }
        : { ...now, status: "failed", problem: "uncertain", mayHaveLanded: true, lastTry: { at: now.lastTry?.at ?? ended, transactionId: outcome.transactionId }, txIds: withTxId(now.txIds, outcome.transactionId) };
    return { store: { ...s, sends: withExtendSend(s.sends, next) }, value: null };
  });
  return { ok: true, ref: offered.ref, acceptBy, outcome };
}

/** Whether an entry's last try was handed to Shield so lately that it may still be on its way. */
const pending = (deps: Pick<OffersDeps, "now">, e: ExtendSend | null): boolean => e !== null && e.status === "asking" && e.lastTry !== null && deps.now() - e.lastTry.at < RESEND_WAIT_MS;

/**
 * Moves a kept offer's deadline later: to the first whole day at least `days` (1 to 365) of blocks
 * after the height read, which must be later than every copy's. Refuses before Shield is asked:
 * see ExtendRefusal.
 */
export async function extendOffer(deps: OffersDeps, ref: LocalId, days: number, onStage?: (stage: SendStage) => void): Promise<ExtendDone> {
  if (!offersOpen(deps.chain)) return { ok: false, reason: "not_live" };
  if (!isOfferDayCount(days)) return { ok: false, reason: "bad_days" };
  return held<ExtendDone, ExtendRefusal>(deps, offerLock(ref), async (): Promise<ExtendDone> => {
    const store = await loadStore(deps.session);
    if (!store) return { ok: false, reason: "damaged" };
    if (pending(deps, extendSendOf(store.sends, ref))) return { ok: false, reason: "still_pending" };
    const r = await ready(deps, ref);
    if (!r.ok) return r;
    const h = await height(deps.chain);
    if (h === null) return { ok: false, reason: "chain_unreadable" };
    const acceptBy = acceptByFor(h, days);
    if (acceptBy === null) return { ok: false, reason: "bad_days" };
    return send(deps, r.value, acceptBy, onStage);
  });
}

/** Sends a failed extension again, to the deadline kept with it, spending the latest copy as read now. */
export async function retryExtend(deps: OffersDeps, ref: LocalId, onStage?: (stage: SendStage) => void): Promise<ExtendDone> {
  if (!offersOpen(deps.chain)) return { ok: false, reason: "not_live" };
  return held<ExtendDone, ExtendRefusal>(deps, offerLock(ref), async (): Promise<ExtendDone> => {
    const store = await loadStore(deps.session);
    if (!store) return { ok: false, reason: "damaged" };
    const entry = extendSendOf(store.sends, ref);
    if (!entry) return { ok: false, reason: "no_entry" };
    if (pending(deps, entry)) return { ok: false, reason: "still_pending" };
    const r = await ready(deps, ref);
    if (!r.ok) return r;
    // Read on chain already (here or on another device): nothing is sent again.
    if (r.value.offered.acceptBy >= entry.acceptBy) return { ok: true, ref, acceptBy: r.value.offered.acceptBy, outcome: { kind: "on_chain" } };
    return send(deps, r.value, entry.acceptBy, onStage);
  });
}

/** Forgets an extension entry that did not go. A try that lands later anyway is read as the offer's deadline by checkOffersSent. */
export async function giveUpExtend(deps: OffersDeps, ref: LocalId): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: ExtendRefusal }> {
  return held<{ ok: true } | { ok: false; reason: ExtendRefusal }, ExtendRefusal>(deps, offerLock(ref), async () => {
    const r = await change<null, ExtendRefusal>(deps.session, deps.now(), (s) => {
      const now = extendSendOf(s.sends, ref);
      if (!now) return { refused: "no_entry" };
      if (pending(deps, now)) return { refused: "still_pending" };
      return { store: { ...s, sends: withoutExtendSend(s.sends, ref) }, value: null };
    });
    return r.ok ? { ok: true } : r;
  });
}
