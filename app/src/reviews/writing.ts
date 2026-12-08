// Writing reviews and replies, over the vault, chain's readers and bindings, and the reviews port
// (the wallet's one write path and record reader). Every change to what the account keeps is one
// vault transaction: read, decide, write. Waiting on Shield or the explorer happens between
// transactions, and nothing random is drawn inside one.
//
// The customer of an accepted job offer writes one review with the ticket the acceptance gave it,
// revises it once, and may withdraw it. Each of the three spends a record of the reviews program
// (the ReviewTicket, then the Authored record each change gives back), which the wallet lists
// through `spendableRecords`, and each goes with a private fee only (port.ts). Before Shield is
// asked: the words pass core's review rules (`validateReview`, then `packReviewWords`, which runs
// the personal-detail check again and fits them to 992 bytes); the chain is read fresh (no review
// of the job yet, the business account is a business's, the window is open); and the change is
// kept in core's `reviews` collection, with an entry in `review_sends`, in one vault transaction.
//
// The business replies once to each revision of a review about it (`reply`, private fee). Before
// Shield is asked: the words pass `validateReply` and `packReplyWords`; the chain says the review
// is shown, is about this account, and has no reply to its revision; and the reply is kept in
// core's `reviews` (`replies`) with an entry in `review_sends`.
//
// Retry and give up follow the job offers (service.ts): an earlier try that may have landed is
// looked for on chain, by the review itself and by the transaction ids Shield gave, before
// anything is signed again; a try that surely never went is forgotten on give up; one that may
// still land is marked given up, never sent again, and finished once the chain shows it.
//
// Nothing here names the reviewer: the review is kept by its job id, with the business account it
// is about; the customer's account is never read, kept or shown with it.

import {
  AUTHORED_RECORD,
  type ChainContext,
  type ChainReview,
  type ListedRecord,
  REVIEW_TICKET_RECORD,
  decodeAuthoredRecord,
  decodeReviewTicketRecord,
  readAccountKind,
  readReview,
  replyInputs,
  reviewInputs,
  reviseInputs,
  withdrawReviewInputs,
} from "@kalux/chain";
import {
  EMPTY_JOBS,
  EMPTY_REVIEWS,
  type Jobs,
  MAX_SENT_REPLIES,
  MAX_WRITTEN_REVIEWS,
  type Problem,
  type ReviewField,
  type ReviewInput,
  type Reviews,
  type SentReply,
  type WrittenReview,
  isAcceptBy,
  packReplyWords,
  packReviewWords,
  readCollection,
  reviewOpenUntil,
  validateReply,
  validateReview,
} from "@kalux/core";
import type { VaultTransaction } from "@kalux/vault";
import { spendableRecords } from "@kalux/wallet";
import type { OutboxProblem } from "../messages/outbox";
import type { ReviewsPort, SendOutcome, SendStage } from "./port";
import {
  type AuthorChange,
  type AuthorSend,
  EMPTY_REVIEW_SENDS,
  MAX_AUTHOR_SENDS,
  MAX_REPLY_SENDS,
  MAX_REVIEW_TX_IDS,
  REVIEW_SENDS_COLLECTION,
  type ReplySend,
  type ReviewSends,
  authorSendOf,
  parseReviewSends,
  replySendOf,
  withAuthorSend,
  withReplySend,
  withReviewTxId,
  withoutAuthorSend,
  withoutReplySend,
} from "./review_sends";
import { ACCEPT_WINDOW_BLOCKS, JOBS_COLLECTION, type OffersDeps, RESEND_WAIT_MS, SETTLED_BLOCKS, anyAccepted, beforeBound, held, height, offersOpen, tryState } from "./service";

export const REVIEWS_COLLECTION = "reviews";

/** The deps a review or a reply needs: the job offers' own. */
export type ReviewsDeps = OffersDeps;

/** The lock a review's changes hold, named for its job id. */
export const reviewLock = (job: string): string => `kalux-review-${job}`;
/** The lock a reply holds, named for its job id and the revision it answers. */
export const replyLock = (job: string, revision: 0 | 1): string => `kalux-reply-${job}-${revision}`;

/** Why nothing was sent. Each is decided before Shield is asked. */
export type ReviewRefusal =
  | "not_live"
  | "chain_unreadable"
  | "records_unreadable"
  | "damaged"
  /** The words, stars or tags do not pass core's review rules (`problems` says which). */
  | "bad_words"
  /** The words hold what reads as a street address, an email address or a phone number. */
  | "personal_detail"
  /** The words do not fit 992 bytes once packed. */
  | "too_long"
  /** No accepted job with that id is kept in this account. */
  | "no_job"
  /** The record this change spends is not in the account's records (spent, or not read yet). */
  | "no_record"
  /** There is no review of the job, on chain or kept. */
  | "no_review"
  | "already_reviewed"
  | "already_revised"
  | "already_withdrawn"
  /** The admin removed the review: nothing more can be done with it. */
  | "removed"
  /** The account the job was with is a person's on chain, which is never reviewed. */
  | "person_account"
  /** The account the job was with is not a business on chain. */
  | "not_a_business"
  /** ACCEPT_WINDOW_BLOCKS or fewer are left before the review window closes (beforeBound), or it has closed. */
  | "past_window"
  /** A reply: the review is not about this account. */
  | "not_yours"
  /** A reply: the review is withdrawn or removed. */
  | "not_shown"
  | "already_replied"
  | "bad_input"
  | "full"
  | "in_progress"
  | "no_entry"
  | "still_pending"
  | "given_up"
  | "too_many_tries";

export type ReviewDone =
  | { readonly ok: true; readonly job: string; readonly outcome: SendOutcome }
  | { readonly ok: false; readonly reason: ReviewRefusal; readonly problems?: readonly Problem<ReviewField>[] };

export type ReviewGiveUp = { readonly ok: true; readonly result: "removed" | "landed" | "given_up" } | { readonly ok: false; readonly reason: ReviewRefusal };

// ---- The working copy --------------------------------------------------------------------------

export type ReviewStore = { readonly jobs: Jobs; readonly reviews: Reviews; readonly sends: ReviewSends };

async function readStore(tx: Pick<VaultTransaction, "read">): Promise<ReviewStore | null> {
  let jobs: Jobs = EMPTY_JOBS;
  const rawJobs = await tx.read(JOBS_COLLECTION);
  if (rawJobs !== undefined) {
    const r = readCollection(JOBS_COLLECTION, rawJobs);
    if (!r.ok || r.value.kind !== "jobs") return null;
    jobs = r.value.value;
  }
  let reviews: Reviews = EMPTY_REVIEWS;
  const rawReviews = await tx.read(REVIEWS_COLLECTION);
  if (rawReviews !== undefined) {
    const r = readCollection(REVIEWS_COLLECTION, rawReviews);
    if (!r.ok || r.value.kind !== "reviews") return null;
    reviews = r.value.value;
  }
  const sends = parseReviewSends(await tx.read(REVIEW_SENDS_COLLECTION));
  return sends === null ? null : { jobs, reviews, sends };
}

/** Whether what would be written reads back: a value that would not would lock the account out of its reviews. */
function storeReads(store: ReviewStore): boolean {
  if (parseReviewSends(store.sends) === null) return false;
  const r = readCollection(REVIEWS_COLLECTION, store.reviews);
  return r.ok && r.value.kind === "reviews";
}

type Work<T, R> = { readonly store: ReviewStore; readonly value: T } | { readonly refused: R };

/** One vault transaction over the working copy. The jobs are read only. A result that would not read back is refused as "damaged". */
async function change<T, R extends string>(session: ReviewsDeps["session"], fn: (store: ReviewStore) => Work<T, R>): Promise<{ ok: true; value: T } | { ok: false; reason: R | "damaged" }> {
  return session.transaction(async (tx) => {
    const read = await readStore(tx);
    if (!read) return { ok: false as const, reason: "damaged" as const };
    const out = fn(read);
    if ("refused" in out) return { ok: false as const, reason: out.refused };
    if ((out.store.reviews !== read.reviews || out.store.sends !== read.sends) && !storeReads(out.store)) return { ok: false as const, reason: "damaged" as const };
    if (out.store.reviews !== read.reviews) tx.write(REVIEWS_COLLECTION, out.store.reviews);
    if (out.store.sends !== read.sends) tx.write(REVIEW_SENDS_COLLECTION, out.store.sends);
    return { ok: true as const, value: out.value };
  });
}

/** Everything kept about reviews, read once. Null when a collection is damaged. */
export async function loadReviewStore(session: ReviewsDeps["session"]): Promise<ReviewStore | null> {
  return session.transaction((tx) => readStore(tx));
}

const writtenOf = (r: Reviews, job: string): WrittenReview | null => r.written.find((w) => w.job === job) ?? null;
const withWritten = (r: Reviews, w: WrittenReview): Reviews => ({ ...r, written: [...r.written.filter((x) => x.job !== w.job), w] });
const withoutWritten = (r: Reviews, job: string): Reviews => ({ ...r, written: r.written.filter((x) => x.job !== job) });
const replyOf = (r: Reviews, job: string, revision: 0 | 1): SentReply | null => r.replies.find((x) => x.job === job && x.revision === revision) ?? null;
const withReply = (r: Reviews, p: SentReply): Reviews => ({ ...r, replies: [...r.replies.filter((x) => !(x.job === p.job && x.revision === p.revision)), p] });
const withoutReply = (r: Reviews, job: string, revision: 0 | 1): Reviews => ({ ...r, replies: r.replies.filter((x) => !(x.job === job && x.revision === revision)) });

// ---- Reading ----------------------------------------------------------------------------------

/** The review of a job, read fresh. "unreadable" when the chain could not say. */
async function chainReview(chain: ChainContext, job: string): Promise<ChainReview | null | "unreadable"> {
  let id: bigint;
  try {
    id = BigInt(job);
  } catch {
    return "unreadable";
  }
  const r = await readReview(chain, id, { fresh: true });
  return r.ok ? r.value : "unreadable";
}

type Listed<T> = { readonly record: ListedRecord; readonly value: T };

async function records(deps: Pick<ReviewsDeps, "port">): Promise<readonly unknown[] | null> {
  const read = await deps.port.records();
  return read.ok ? read.records : null;
}

/** The unspent ReviewTicket for a job, as the wallet lists it. */
function ticketFor(deps: Pick<ReviewsDeps, "me" | "chain">, all: readonly unknown[], job: string) {
  for (const r of spendableRecords(all, REVIEW_TICKET_RECORD, deps.me.address, deps.chain.explorer.network)) {
    const d = decodeReviewTicketRecord(r);
    if (d.ok && d.value.owner === deps.me.address && d.value.job.toString() === job) return { record: r as unknown as ListedRecord, value: d.value };
  }
  return null;
}

/** The unspent Authored record for a job with the highest revision: the one the next change spends. */
function authoredFor(deps: Pick<ReviewsDeps, "me" | "chain">, all: readonly unknown[], job: string): Listed<{ revision: 0 | 1 }> | null {
  let best: Listed<{ revision: 0 | 1 }> | null = null;
  for (const r of spendableRecords(all, AUTHORED_RECORD, deps.me.address, deps.chain.explorer.network)) {
    const d = decodeAuthoredRecord(r);
    if (!d.ok || d.value.owner !== deps.me.address || d.value.job.toString() !== job) continue;
    if (best === null || d.value.revision > best.value.revision) best = { record: r as unknown as ListedRecord, value: { revision: d.value.revision } };
  }
  return best;
}

type Words = { readonly ok: true; readonly stars: number; readonly tags: number; readonly words: string; readonly packed: Uint8Array } | { readonly ok: false; readonly reason: ReviewRefusal; readonly problems?: readonly Problem<ReviewField>[] };

/** A review's stars, tags and words through core's rules, then packed for the chain. */
async function reviewWords(input: ReviewInput): Promise<Words> {
  const v = validateReview(input);
  if (!v.ok) return { ok: false, reason: "bad_words", problems: v.problems };
  const packed = await packReviewWords(v.value.words);
  if (!packed.ok) return { ok: false, reason: packed.reason === "bad_text" ? "bad_words" : packed.reason };
  return { ok: true, stars: v.value.stars, tags: v.value.tagByte, words: v.value.words, packed: packed.value };
}

/** Whether a change of an author's entry shows on chain. */
function authorLanded(change: AuthorChange, review: ChainReview | null): boolean {
  if (review === null) return false;
  if (change === "write") return true;
  if (change === "revise") return review.revision === 1;
  return review.state === "withdrawn";
}

/** Whether a change that has not landed never can: the program refuses it with the review as it is. A review's own window is checked by height. */
function authorCannotLand(change: AuthorChange, review: ChainReview | null): boolean {
  if (change === "write") return false;
  if (review === null) return true;
  if (change === "revise") return review.state !== "shown";
  return review.state === "removed";
}

/** Whether a try of an entry was ever handed to Shield (and so may be on its way). */
const handed = (e: { mayHaveLanded: boolean; status: string; lastTry: unknown }): boolean => e.mayHaveLanded || e.status === "asking" || e.status === "given_up" || e.lastTry !== null;

/**
 * Whether the chain refused every try of an entry, so none can land: the last try has a
 * transaction id that reads as rejected, and so does every id kept. A rejected transaction is in a
 * block for good and never becomes accepted. False when any try is unaccounted for (no id, or an id
 * the chain does not hold yet); null when the explorer could not be read.
 */
async function allRejected(deps: Pick<ReviewsDeps, "chain" | "now">, e: { readonly lastTry: { at: number; transactionId: string | null } | null; readonly txIds: readonly string[] }): Promise<boolean | null> {
  if (e.lastTry === null || e.lastTry.transactionId === null || e.txIds.length === 0) return false;
  const last = await tryState(deps, e.lastTry);
  if (last === null) return null;
  if (last !== "rejected") return false;
  for (const id of e.txIds) {
    const tx = await deps.chain.explorer.transactionStatus(id, { fresh: true });
    if (!tx.ok) return null;
    if (!tx.value.present || tx.value.status === "accepted") return false;
  }
  return true;
}

/** Whether two reads of an entry are the same entry, unchanged: the check before acting on what was read outside the transaction. */
const sameTries = (a: { status: string; lastTry: { at: number } | null; txIds: readonly string[] }, b: { status: string; lastTry: { at: number } | null; txIds: readonly string[] }): boolean =>
  a.status === b.status && a.lastTry?.at === b.lastTry?.at && a.txIds.join(",") === b.txIds.join(",");

// ---- The author: finishing and forgetting --------------------------------------------------------

function finishAuthor(s: ReviewStore, job: string): ReviewStore {
  const w = writtenOf(s.reviews, job);
  const reviews = w && !w.onChain ? withWritten(s.reviews, { ...w, onChain: true }) : s.reviews;
  return { ...s, reviews, sends: withoutAuthorSend(s.sends, job) };
}

function forgetAuthor(s: ReviewStore, e: AuthorSend): ReviewStore {
  const reviews = e.prior === null ? withoutWritten(s.reviews, e.job) : withWritten(s.reviews, e.prior);
  return { ...s, reviews, sends: withoutAuthorSend(s.sends, e.job) };
}

async function finishedAuthor(deps: ReviewsDeps, job: string): Promise<ReviewDone> {
  await change<null, never>(deps.session, (s) => ({ store: authorSendOf(s.sends, job) ? finishAuthor(s, job) : s, value: null }));
  return { ok: true, job, outcome: { kind: "on_chain" } };
}

/** Hands one call to Shield and keeps how it ended. */
async function handAuthor(deps: ReviewsDeps, job: string, call: Parameters<ReviewsPort["send"]>[0], onStage?: (stage: SendStage) => void): Promise<ReviewDone> {
  const outcome = await deps.port.send(call, onStage);
  const at = deps.now();
  await change<null, never>(deps.session, (s) => {
    const now = authorSendOf(s.sends, job);
    if (!now) return { store: s, value: null };
    if (outcome.kind === "on_chain") return { store: finishAuthor(s, job), value: null };
    const next: AuthorSend =
      outcome.kind === "not_sent"
        ? { ...now, status: "failed", problem: outcome.problem as OutboxProblem, lastTry: now.mayHaveLanded ? now.lastTry : null }
        : { ...now, status: "failed", problem: "uncertain", mayHaveLanded: true, lastTry: { at: now.lastTry?.at ?? at, transactionId: outcome.transactionId }, txIds: withReviewTxId(now.txIds, outcome.transactionId) };
    return { store: { ...s, sends: withAuthorSend(s.sends, next) }, value: null };
  });
  return { ok: true, job, outcome };
}

// ---- The author: the three changes ---------------------------------------------------------------

/** The call of a review of `job`, and its `valid_until`, from what is kept and the records: the checks a review makes before Shield is asked. */
async function writeCall(deps: ReviewsDeps, job: string, words: { stars: number; tags: number; packed: Uint8Array }): Promise<{ ok: true; call: Parameters<ReviewsPort["send"]>[0]; business: string; acceptBy: number; validUntil: number } | { ok: false; reason: ReviewRefusal }> {
  const all = await records(deps);
  if (all === null) return { ok: false, reason: "records_unreadable" };
  const store = await loadReviewStore(deps.session);
  if (!store) return { ok: false, reason: "damaged" };
  const received = store.jobs.received.find((r) => r.job === job && r.stage === "accepted");
  if (!received) return { ok: false, reason: "no_job" };
  const ticket = ticketFor(deps, all, job);
  const review = await chainReview(deps.chain, job);
  if (review === "unreadable") return { ok: false, reason: "chain_unreadable" };
  if (review !== null) return { ok: false, reason: "already_reviewed" };
  if (!ticket) return { ok: false, reason: "no_record" };
  // The ticket must be the kept job's: the same business and deadline as the offer accepted.
  if (ticket.value.business !== received.business || ticket.value.acceptBy !== received.acceptBy || !isAcceptBy(ticket.value.acceptBy)) return { ok: false, reason: "bad_input" };
  const [kind, h] = await Promise.all([readAccountKind(deps.chain, ticket.value.business, { fresh: true }), height(deps.chain)]);
  if (!kind.ok || h === null) return { ok: false, reason: kind.ok || kind.reason !== "not_deployed" ? "chain_unreadable" : "not_live" };
  if (kind.value === "person") return { ok: false, reason: "person_account" };
  if (kind.value !== "business") return { ok: false, reason: "not_a_business" };
  const closes = reviewOpenUntil(ticket.value.acceptBy);
  // Never the end of the window itself, which would give the offer's deadline away.
  if (!beforeBound(h, closes)) return { ok: false, reason: "past_window" };
  const validUntil = h + ACCEPT_WINDOW_BLOCKS;
  const call = reviewInputs(ticket.record, { stars: words.stars, tags: words.tags, words: words.packed, validUntil });
  if (!call.ok) return { ok: false, reason: call.reason === "past_review_window" ? "past_window" : "bad_input" };
  return { ok: true, call: call.value, business: ticket.value.business, acceptBy: ticket.value.acceptBy, validUntil };
}

/**
 * Writes the review of an accepted job: stars, tags and words, checked by core's rules and packed
 * before anything else. Refuses before Shield is asked: see ReviewRefusal. The review is in the
 * vault (`onChain` false), with an entry marked "asking", before Shield is asked.
 */
export async function writeReview(deps: ReviewsDeps, job: string, input: ReviewInput, onStage?: (stage: SendStage) => void): Promise<ReviewDone> {
  if (!offersOpen(deps.chain)) return { ok: false, reason: "not_live" };
  const words = await reviewWords(input);
  if (!words.ok) return words;
  return held(deps, reviewLock(job), async (): Promise<ReviewDone> => {
    const store = await loadReviewStore(deps.session);
    if (!store) return { ok: false, reason: "damaged" };
    if (writtenOf(store.reviews, job)) return { ok: false, reason: "already_reviewed" };
    if (authorSendOf(store.sends, job)) return { ok: false, reason: "in_progress" };
    const made = await writeCall(deps, job, words);
    if (!made.ok) return made;
    const at = deps.now();
    const kept = await change<null, ReviewRefusal>(deps.session, (s) => {
      if (writtenOf(s.reviews, job)) return { refused: "already_reviewed" };
      if (authorSendOf(s.sends, job)) return { refused: "in_progress" };
      if (s.reviews.written.length >= MAX_WRITTEN_REVIEWS || s.sends.authored.length >= MAX_AUTHOR_SENDS) return { refused: "full" };
      const written: WrittenReview = { job, business: made.business, acceptBy: made.acceptBy, stars: words.stars, tags: words.tags, words: words.words, revision: 0, withdrawn: false, onChain: false, at };
      const entry: AuthorSend = { job, change: "write", status: "asking", problem: null, mayHaveLanded: false, lastTry: { at, transactionId: null }, landBy: made.validUntil, txIds: [], prior: null };
      return { store: { ...s, reviews: withWritten(s.reviews, written), sends: withAuthorSend(s.sends, entry) }, value: null };
    });
    if (!kept.ok) return kept;
    return handAuthor(deps, job, made.call, onStage);
  });
}

/**
 * The kept review a revision or a withdrawal starts from: on chain, shown, and with no change on its
 * way. One exception: a withdrawal may follow a revision that was given up, starting from the review
 * before it. Both spend the same Authored record, so at most one of the two can land, and the
 * author's right to withdraw is never held up by a revision that may never land.
 */
function startingPoint(store: ReviewStore, job: string, change: "revise" | "withdraw"): WrittenReview | ReviewRefusal {
  const w = writtenOf(store.reviews, job);
  if (!w) return "no_review";
  const e = authorSendOf(store.sends, job);
  if (e && change === "withdraw" && e.change === "revise" && e.status === "given_up" && e.prior !== null) return e.prior.withdrawn ? "already_withdrawn" : e.prior;
  if (e || !w.onChain) return "in_progress";
  if (w.withdrawn) return "already_withdrawn";
  return w;
}

/** The chain's side of a revision or a withdrawal: the review there, shown. */
function chainAllows(review: ChainReview | null | "unreadable", change: "revise" | "withdraw"): ReviewRefusal | null {
  if (review === "unreadable") return "chain_unreadable";
  if (review === null) return "no_review";
  if (review.state === "removed") return "removed";
  if (review.state === "withdrawn") return "already_withdrawn";
  if (change === "revise" && review.revision >= 1) return "already_revised";
  return null;
}

/** Revises a review once: new stars, tags and words, checked as a review's are. Spends the Authored record of revision 0. */
export async function reviseReview(deps: ReviewsDeps, job: string, input: ReviewInput, onStage?: (stage: SendStage) => void): Promise<ReviewDone> {
  if (!offersOpen(deps.chain)) return { ok: false, reason: "not_live" };
  const words = await reviewWords(input);
  if (!words.ok) return words;
  return held(deps, reviewLock(job), async (): Promise<ReviewDone> => {
    const store = await loadReviewStore(deps.session);
    if (!store) return { ok: false, reason: "damaged" };
    const start = startingPoint(store, job, "revise");
    if (typeof start === "string") return { ok: false, reason: start };
    if (start.revision >= 1) return { ok: false, reason: "already_revised" };
    const all = await records(deps);
    if (all === null) return { ok: false, reason: "records_unreadable" };
    const refused = chainAllows(await chainReview(deps.chain, job), "revise");
    if (refused) return { ok: false, reason: refused };
    const authored = authoredFor(deps, all, job);
    if (!authored || authored.value.revision !== 0) return { ok: false, reason: authored ? "already_revised" : "no_record" };
    const call = reviseInputs(authored.record, { stars: words.stars, tags: words.tags, words: words.packed });
    if (!call.ok) return { ok: false, reason: call.reason === "already_revised" ? "already_revised" : "bad_input" };
    const at = deps.now();
    const kept = await change<null, ReviewRefusal>(deps.session, (s) => {
      const now = startingPoint(s, job, "revise");
      if (typeof now === "string") return { refused: now };
      if (s.sends.authored.length >= MAX_AUTHOR_SENDS) return { refused: "full" };
      const next: WrittenReview = { ...now, stars: words.stars, tags: words.tags, words: words.words, revision: 1, onChain: false, at };
      const entry: AuthorSend = { job, change: "revise", status: "asking", problem: null, mayHaveLanded: false, lastTry: { at, transactionId: null }, landBy: null, txIds: [], prior: now };
      return { store: { ...s, reviews: withWritten(s.reviews, next), sends: withAuthorSend(s.sends, entry) }, value: null };
    });
    if (!kept.ok) return kept;
    return handAuthor(deps, job, call.value, onStage);
  });
}

/** Withdraws a review: its stars, tags and words are cleared on chain (the chain's history keeps them), and its reply is hidden. */
export async function withdrawReview(deps: ReviewsDeps, job: string, onStage?: (stage: SendStage) => void): Promise<ReviewDone> {
  if (!offersOpen(deps.chain)) return { ok: false, reason: "not_live" };
  return held(deps, reviewLock(job), async (): Promise<ReviewDone> => {
    const store = await loadReviewStore(deps.session);
    if (!store) return { ok: false, reason: "damaged" };
    const start = startingPoint(store, job, "withdraw");
    if (typeof start === "string") return { ok: false, reason: start };
    const all = await records(deps);
    if (all === null) return { ok: false, reason: "records_unreadable" };
    const review = await chainReview(deps.chain, job);
    const refused = chainAllows(review, "withdraw");
    if (refused) return { ok: false, reason: refused };
    // A revision given up that the chain now shows is finished first, so the withdrawal starts from it.
    const pending = authorSendOf(store.sends, job);
    if (pending && review !== "unreadable" && authorLanded(pending.change, review)) await finishedAuthor(deps, job);
    const authored = authoredFor(deps, all, job);
    if (!authored) return { ok: false, reason: "no_record" };
    const call = withdrawReviewInputs(authored.record);
    if (!call.ok) return { ok: false, reason: "bad_input" };
    const at = deps.now();
    const kept = await change<null, ReviewRefusal>(deps.session, (s) => {
      const now = startingPoint(s, job, "withdraw");
      if (typeof now === "string") return { refused: now };
      const replaced = authorSendOf(s.sends, job);
      if (!replaced && s.sends.authored.length >= MAX_AUTHOR_SENDS) return { refused: "full" };
      const next: WrittenReview = { ...now, stars: 0, tags: 0, words: "", withdrawn: true, onChain: false, at };
      const entry: AuthorSend = { job, change: "withdraw", status: "asking", problem: null, mayHaveLanded: false, lastTry: { at, transactionId: null }, landBy: null, txIds: [], prior: now };
      return { store: { ...s, reviews: withWritten(s.reviews, next), sends: withAuthorSend(s.sends, entry) }, value: null };
    });
    if (!kept.ok) return kept;
    return handAuthor(deps, job, call.value, onStage);
  });
}

/** The call an author's entry sends again, built afresh from what is kept and the records: the same words, never others. */
async function authorCallAgain(deps: ReviewsDeps, e: AuthorSend, w: WrittenReview): Promise<{ ok: true; call: Parameters<ReviewsPort["send"]>[0]; validUntil: number | null } | { ok: false; reason: ReviewRefusal }> {
  if (e.change === "write") {
    const packed = await packReviewWords(w.words);
    if (!packed.ok) return { ok: false, reason: packed.reason === "bad_text" ? "bad_words" : packed.reason };
    const made = await writeCall(deps, e.job, { stars: w.stars, tags: w.tags, packed: packed.value });
    return made.ok ? { ok: true, call: made.call, validUntil: made.validUntil } : made;
  }
  const all = await records(deps);
  if (all === null) return { ok: false, reason: "records_unreadable" };
  const authored = authoredFor(deps, all, e.job);
  if (!authored) return { ok: false, reason: "no_record" };
  if (e.change === "withdraw") {
    const call = withdrawReviewInputs(authored.record);
    return call.ok ? { ok: true, call: call.value, validUntil: null } : { ok: false, reason: "bad_input" };
  }
  if (authored.value.revision !== 0) return { ok: false, reason: "already_revised" };
  const packed = await packReviewWords(w.words);
  if (!packed.ok) return { ok: false, reason: packed.reason === "bad_text" ? "bad_words" : packed.reason };
  const call = reviseInputs(authored.record, { stars: w.stars, tags: w.tags, words: packed.value });
  return call.ok ? { ok: true, call: call.value, validUntil: null } : { ok: false, reason: "bad_input" };
}

/**
 * Sends a failed review, revision or withdrawal again, with the same stars, tags and words. When an
 * earlier try may have landed, the chain is read first (the review itself, then the transaction
 * ids Shield gave): a change found on chain is finished and nothing is sent; one that may still be
 * on its way is left (`still_pending`) until RESEND_WAIT_MS after Shield was asked.
 */
export async function retryReview(deps: ReviewsDeps, job: string, onStage?: (stage: SendStage) => void): Promise<ReviewDone> {
  if (!offersOpen(deps.chain)) return { ok: false, reason: "not_live" };
  return held(deps, reviewLock(job), async (): Promise<ReviewDone> => {
    const store = await loadReviewStore(deps.session);
    if (!store) return { ok: false, reason: "damaged" };
    const entry = authorSendOf(store.sends, job);
    const written = writtenOf(store.reviews, job);
    if (!entry || !written) return { ok: false, reason: "no_entry" };
    if (entry.status === "given_up") return { ok: false, reason: "given_up" };
    if (entry.txIds.length >= MAX_REVIEW_TX_IDS) return { ok: false, reason: "too_many_tries" };
    const review = await chainReview(deps.chain, job);
    if (review === "unreadable") return { ok: false, reason: "chain_unreadable" };
    if (authorLanded(entry.change, review)) return finishedAuthor(deps, job);
    if (handed(entry)) {
      const accepted = await anyAccepted(deps.chain, entry.txIds);
      if (accepted === null) return { ok: false, reason: "chain_unreadable" };
      if (accepted) return finishedAuthor(deps, job);
      if (entry.lastTry !== null) {
        const t = await tryState(deps, entry.lastTry);
        if (t === null) return { ok: false, reason: "chain_unreadable" };
        if (t === "accepted") return finishedAuthor(deps, job);
        if (t === "on_its_way") return { ok: false, reason: "still_pending" };
      }
    }
    if (authorCannotLand(entry.change, review)) return { ok: false, reason: chainAllows(review, entry.change === "revise" ? "revise" : "withdraw") ?? "no_review" };
    const again = await authorCallAgain(deps, entry, written);
    if (!again.ok) return again;
    const at = deps.now();
    const asking = await change<null, ReviewRefusal>(deps.session, (s) => {
      const now = authorSendOf(s.sends, job);
      if (!now) return { refused: "no_entry" };
      if (now.status !== entry.status || now.txIds.length !== entry.txIds.length || now.lastTry?.at !== entry.lastTry?.at) return { refused: "in_progress" };
      const landBy = again.validUntil === null ? now.landBy : Math.max(now.landBy ?? 0, again.validUntil);
      return { store: { ...s, sends: withAuthorSend(s.sends, { ...now, status: "asking", problem: null, lastTry: { at, transactionId: null }, landBy }) }, value: null };
    });
    if (!asking.ok) return asking;
    return handAuthor(deps, job, again.call, onStage);
  });
}

/**
 * Gives up a review, revision or withdrawal that did not go. One surely never sent is forgotten:
 * a review is removed from the vault, a revision or withdrawal puts back the review as it was.
 * One found on chain is finished. One that can no longer land (a review past the last block any
 * try names, a revision of a review no longer shown, a change the chain refused at every try) is
 * forgotten. Any other is marked given up,
 * never sent again, and finished once the chain shows it.
 */
export async function giveUpReview(deps: ReviewsDeps, job: string): Promise<ReviewGiveUp> {
  return held(deps, reviewLock(job), async (): Promise<ReviewGiveUp> => {
    const store = await loadReviewStore(deps.session);
    if (!store) return { ok: false, reason: "damaged" };
    const entry = authorSendOf(store.sends, job);
    if (!entry) return { ok: false, reason: "no_entry" };
    const forget = async (): Promise<ReviewGiveUp> => {
      const r = await change<null, ReviewRefusal>(deps.session, (s) => {
        const now = authorSendOf(s.sends, job);
        if (!now) return { refused: "no_entry" };
        return { store: forgetAuthor(s, now), value: null };
      });
      return r.ok ? { ok: true, result: "removed" } : r;
    };
    if (entry.status === "asking" && entry.lastTry !== null && deps.now() - entry.lastTry.at < RESEND_WAIT_MS) return { ok: false, reason: "still_pending" };
    if (!handed(entry) || (entry.status === "failed" && !entry.mayHaveLanded)) return forget();
    const review = await chainReview(deps.chain, job);
    if (review === "unreadable") return { ok: false, reason: "chain_unreadable" };
    const accepted = authorLanded(entry.change, review) ? true : await anyAccepted(deps.chain, entry.txIds);
    if (accepted === null) return { ok: false, reason: "chain_unreadable" };
    if (accepted) {
      await finishedAuthor(deps, job);
      return { ok: true, result: "landed" };
    }
    if (authorCannotLand(entry.change, review)) return forget();
    const rejected = await allRejected(deps, entry);
    if (rejected === null) return { ok: false, reason: "chain_unreadable" };
    if (rejected) return forget();
    if (entry.change === "write" && entry.landBy !== null) {
      const h = await height(deps.chain);
      if (h === null) return { ok: false, reason: "chain_unreadable" };
      if (h > entry.landBy + SETTLED_BLOCKS) return forget();
    }
    const r = await change<null, ReviewRefusal>(deps.session, (s) => {
      const now = authorSendOf(s.sends, job);
      if (!now) return { refused: "no_entry" };
      return { store: { ...s, sends: withAuthorSend(s.sends, { ...now, status: "given_up", mayHaveLanded: true }) }, value: null };
    });
    return r.ok ? { ok: true, result: "given_up" } : r;
  });
}

// ---- The business: replies -------------------------------------------------------------------------

function finishReply(s: ReviewStore, job: string, revision: 0 | 1): ReviewStore {
  const p = replyOf(s.reviews, job, revision);
  const reviews = p && !p.onChain ? withReply(s.reviews, { ...p, onChain: true }) : s.reviews;
  return { ...s, reviews, sends: withoutReplySend(s.sends, job, revision) };
}

const forgetReply = (s: ReviewStore, job: string, revision: 0 | 1): ReviewStore => ({ ...s, reviews: withoutReply(s.reviews, job, revision), sends: withoutReplySend(s.sends, job, revision) });

const replyLanded = (review: ChainReview | null, revision: 0 | 1): boolean => review !== null && review.reply !== null && review.reply.revision === revision;
const replyCannotLand = (review: ChainReview | null, revision: 0 | 1): boolean => review === null || review.state !== "shown" || review.revision !== revision;

/** The chain's side of a reply: a review about this account, shown, with no reply to its revision. */
function replyAllows(deps: Pick<ReviewsDeps, "me">, review: ChainReview | null | "unreadable"): ReviewRefusal | null {
  if (review === "unreadable") return "chain_unreadable";
  if (review === null) return "no_review";
  if (review.business !== deps.me.address) return "not_yours";
  if (review.state !== "shown") return "not_shown";
  if (replyLanded(review, review.revision)) return "already_replied";
  return null;
}

async function handReply(deps: ReviewsDeps, job: string, revision: 0 | 1, call: Parameters<ReviewsPort["send"]>[0], onStage?: (stage: SendStage) => void): Promise<ReviewDone> {
  const outcome = await deps.port.send(call, onStage);
  const at = deps.now();
  await change<null, never>(deps.session, (s) => {
    const now = replySendOf(s.sends, job, revision);
    if (!now) return { store: s, value: null };
    if (outcome.kind === "on_chain") return { store: finishReply(s, job, revision), value: null };
    const next: ReplySend =
      outcome.kind === "not_sent"
        ? { ...now, status: "failed", problem: outcome.problem as OutboxProblem, lastTry: now.mayHaveLanded ? now.lastTry : null }
        : { ...now, status: "failed", problem: "uncertain", mayHaveLanded: true, lastTry: { at: now.lastTry?.at ?? at, transactionId: outcome.transactionId }, txIds: withReviewTxId(now.txIds, outcome.transactionId) };
    return { store: { ...s, sends: withReplySend(s.sends, next) }, value: null };
  });
  return { ok: true, job, outcome };
}

/** A reply's words through core's rules, then packed for the chain. */
async function replyWords(words: string): Promise<{ ok: true; words: string; packed: Uint8Array } | { ok: false; reason: ReviewRefusal; problems?: readonly Problem<ReviewField>[] }> {
  const v = validateReply({ words });
  if (!v.ok) return { ok: false, reason: "bad_words", problems: v.problems };
  const packed = await packReplyWords(v.value.words);
  if (!packed.ok) return { ok: false, reason: packed.reason === "bad_text" ? "bad_words" : packed.reason };
  return { ok: true, words: v.value.words, packed: packed.value };
}

/**
 * The business's reply to the current revision of a review about it, once. Refuses before Shield is
 * asked: not a business account, words that do not pass core's rules, a review that is not there,
 * not about this account, not shown, or already answered at this revision. The reply is in the
 * vault (`onChain` false), with an entry marked "asking", before Shield is asked.
 */
export async function replyToReview(deps: ReviewsDeps, job: string, text: string, onStage?: (stage: SendStage) => void): Promise<ReviewDone> {
  if (!offersOpen(deps.chain)) return { ok: false, reason: "not_live" };
  if (deps.me.kind !== "business") return { ok: false, reason: "not_a_business" };
  const words = await replyWords(text);
  if (!words.ok) return words;
  let id: bigint;
  try {
    id = BigInt(job);
  } catch {
    return { ok: false, reason: "bad_input" };
  }
  const review = await chainReview(deps.chain, job);
  const refused = replyAllows(deps, review);
  if (refused || review === "unreadable" || review === null) return { ok: false, reason: refused ?? "no_review" };
  const revision = review.revision;
  return held(deps, replyLock(job, revision), async (): Promise<ReviewDone> => {
    const call = replyInputs(id, words.packed);
    if (!call.ok) return { ok: false, reason: "bad_input" };
    const at = deps.now();
    const kept = await change<null, ReviewRefusal>(deps.session, (s) => {
      const mine = replyOf(s.reviews, job, revision);
      if (mine) return { refused: mine.onChain ? "already_replied" : "in_progress" };
      if (replySendOf(s.sends, job, revision)) return { refused: "in_progress" };
      if (s.reviews.replies.length >= MAX_SENT_REPLIES || s.sends.replies.length >= MAX_REPLY_SENDS) return { refused: "full" };
      const reply: SentReply = { job, revision, words: words.words, onChain: false, at };
      const entry: ReplySend = { job, revision, status: "asking", problem: null, mayHaveLanded: false, lastTry: { at, transactionId: null }, txIds: [] };
      return { store: { ...s, reviews: withReply(s.reviews, reply), sends: withReplySend(s.sends, entry) }, value: null };
    });
    if (!kept.ok) return kept;
    return handReply(deps, job, revision, call.value, onStage);
  });
}

/** Sends a failed reply again, with the same words, after looking for an earlier try on chain as `retryReview` does. */
export async function retryReply(deps: ReviewsDeps, job: string, revision: 0 | 1, onStage?: (stage: SendStage) => void): Promise<ReviewDone> {
  if (!offersOpen(deps.chain)) return { ok: false, reason: "not_live" };
  return held(deps, replyLock(job, revision), async (): Promise<ReviewDone> => {
    const store = await loadReviewStore(deps.session);
    if (!store) return { ok: false, reason: "damaged" };
    const entry = replySendOf(store.sends, job, revision);
    const kept = replyOf(store.reviews, job, revision);
    if (!entry || !kept) return { ok: false, reason: "no_entry" };
    if (entry.status === "given_up") return { ok: false, reason: "given_up" };
    if (entry.txIds.length >= MAX_REVIEW_TX_IDS) return { ok: false, reason: "too_many_tries" };
    const review = await chainReview(deps.chain, job);
    if (review === "unreadable") return { ok: false, reason: "chain_unreadable" };
    const done = async (): Promise<ReviewDone> => {
      await change<null, never>(deps.session, (s) => ({ store: replySendOf(s.sends, job, revision) ? finishReply(s, job, revision) : s, value: null }));
      return { ok: true, job, outcome: { kind: "on_chain" } };
    };
    if (replyLanded(review, revision)) return done();
    if (handed(entry)) {
      const accepted = await anyAccepted(deps.chain, entry.txIds);
      if (accepted === null) return { ok: false, reason: "chain_unreadable" };
      if (accepted) return done();
      if (entry.lastTry !== null) {
        const t = await tryState(deps, entry.lastTry);
        if (t === null) return { ok: false, reason: "chain_unreadable" };
        if (t === "accepted") return done();
        if (t === "on_its_way") return { ok: false, reason: "still_pending" };
      }
    }
    if (replyCannotLand(review, revision)) return { ok: false, reason: replyAllows(deps, review) ?? "not_shown" };
    const packed = await packReplyWords(kept.words);
    if (!packed.ok) return { ok: false, reason: packed.reason === "bad_text" ? "bad_words" : packed.reason };
    const call = replyInputs(BigInt(job), packed.value);
    if (!call.ok) return { ok: false, reason: "bad_input" };
    const at = deps.now();
    const asking = await change<null, ReviewRefusal>(deps.session, (s) => {
      const now = replySendOf(s.sends, job, revision);
      if (!now) return { refused: "no_entry" };
      if (now.status !== entry.status || now.txIds.length !== entry.txIds.length || now.lastTry?.at !== entry.lastTry?.at) return { refused: "in_progress" };
      return { store: { ...s, sends: withReplySend(s.sends, { ...now, status: "asking", problem: null, lastTry: { at, transactionId: null } }) }, value: null };
    });
    if (!asking.ok) return asking;
    return handReply(deps, job, revision, call.value, onStage);
  });
}

/** Gives up a reply as `giveUpReview` does: forgotten when surely never sent or no longer able to land, finished when on chain, otherwise marked given up. */
export async function giveUpReply(deps: ReviewsDeps, job: string, revision: 0 | 1): Promise<ReviewGiveUp> {
  return held(deps, replyLock(job, revision), async (): Promise<ReviewGiveUp> => {
    const store = await loadReviewStore(deps.session);
    if (!store) return { ok: false, reason: "damaged" };
    const entry = replySendOf(store.sends, job, revision);
    if (!entry) return { ok: false, reason: "no_entry" };
    const forget = async (): Promise<ReviewGiveUp> => {
      const r = await change<null, ReviewRefusal>(deps.session, (s) => (replySendOf(s.sends, job, revision) ? { store: forgetReply(s, job, revision), value: null } : { refused: "no_entry" }));
      return r.ok ? { ok: true, result: "removed" } : r;
    };
    if (entry.status === "asking" && entry.lastTry !== null && deps.now() - entry.lastTry.at < RESEND_WAIT_MS) return { ok: false, reason: "still_pending" };
    if (!handed(entry) || (entry.status === "failed" && !entry.mayHaveLanded)) return forget();
    const review = await chainReview(deps.chain, job);
    if (review === "unreadable") return { ok: false, reason: "chain_unreadable" };
    const accepted = replyLanded(review, revision) ? true : await anyAccepted(deps.chain, entry.txIds);
    if (accepted === null) return { ok: false, reason: "chain_unreadable" };
    if (accepted) {
      await change<null, never>(deps.session, (s) => ({ store: finishReply(s, job, revision), value: null }));
      return { ok: true, result: "landed" };
    }
    if (replyCannotLand(review, revision)) return forget();
    const rejected = await allRejected(deps, entry);
    if (rejected === null) return { ok: false, reason: "chain_unreadable" };
    if (rejected) return forget();
    const r = await change<null, ReviewRefusal>(deps.session, (s) => {
      const now = replySendOf(s.sends, job, revision);
      if (!now) return { refused: "no_entry" };
      return { store: { ...s, sends: withReplySend(s.sends, { ...now, status: "given_up", mayHaveLanded: true }) }, value: null };
    });
    return r.ok ? { ok: true, result: "given_up" } : r;
  });
}

// ---- Bringing the kept changes up to date -------------------------------------------------------------

/** Whether an entry was read as refused on chain for every try, and is still that same entry. */
const isRefused = <E extends AuthorSend | ReplySend>(read: E | undefined, now: E): boolean => read !== undefined && sameTries(read, now) && (!("change" in read) || !("change" in now) || read.change === now.change);

export type ReviewsCheck = { readonly ok: true; readonly landed: number; readonly cleared: number } | { readonly ok: false; readonly reason: ReviewRefusal };

/**
 * Reads the chain for every change on its way and brings the vault up to date: a change found on
 * chain is finished; a given-up one that can no longer land (a review past the last block its tries
 * named, a revision or a reply whose review moved on, or one the chain refused at every try) is
 * forgotten. Entries the chain does not
 * answer for are left as they are.
 */
export async function checkReviews(deps: ReviewsDeps): Promise<ReviewsCheck> {
  if (!offersOpen(deps.chain)) return { ok: false, reason: "not_live" };
  const store = await loadReviewStore(deps.session);
  if (!store) return { ok: false, reason: "damaged" };
  const jobs = new Set([...store.sends.authored.map((a) => a.job), ...store.sends.replies.map((r) => r.job)]);
  const read = new Map<string, ChainReview | null>();
  for (const job of jobs) {
    const r = await chainReview(deps.chain, job);
    if (r !== "unreadable") read.set(job, r);
  }
  const h = await height(deps.chain);
  // Given-up entries every try of which the chain refused, as read: forgotten below if still the same.
  const refusedAuthor = new Map<string, AuthorSend>();
  const refusedReply = new Map<string, ReplySend>();
  for (const e of store.sends.authored) if (e.status === "given_up" && read.has(e.job) && (await allRejected(deps, e)) === true) refusedAuthor.set(e.job, e);
  for (const e of store.sends.replies) if (e.status === "given_up" && read.has(e.job) && (await allRejected(deps, e)) === true) refusedReply.set(`${e.job}.${e.revision}`, e);
  const r = await change<{ landed: number; cleared: number }, never>(deps.session, (s) => {
    let next = s;
    let landed = 0;
    let cleared = 0;
    for (const e of s.sends.authored) {
      if (!read.has(e.job)) continue;
      const review = read.get(e.job) ?? null;
      if (authorLanded(e.change, review)) {
        next = finishAuthor(next, e.job);
        landed++;
      } else if (e.status === "given_up" && (authorCannotLand(e.change, review) || (e.change === "write" && e.landBy !== null && h !== null && h > e.landBy + SETTLED_BLOCKS) || isRefused(refusedAuthor.get(e.job), e))) {
        next = forgetAuthor(next, e);
        cleared++;
      }
    }
    for (const e of s.sends.replies) {
      if (!read.has(e.job)) continue;
      const review = read.get(e.job) ?? null;
      if (replyLanded(review, e.revision)) {
        next = finishReply(next, e.job, e.revision);
        landed++;
      } else if (e.status === "given_up" && (replyCannotLand(review, e.revision) || isRefused(refusedReply.get(`${e.job}.${e.revision}`), e))) {
        next = forgetReply(next, e.job, e.revision);
        cleared++;
      }
    }
    return { store: next, value: { landed, cleared } };
  });
  return r.ok ? { ok: true, ...r.value } : { ok: false, reason: r.reason };
}
