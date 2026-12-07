// What this app keeps about reviews and replies on their way, beside core's `reviews` collection,
// in a vault collection of its own ("review_sends"), sealed like every other (rule K-07).
//
//   authored  one entry for each review, revision or withdrawal this account handed to Shield and
//             has not yet seen on chain, by the job id. The change itself is already in core's
//             `reviews` (`written`, with `onChain` false) before Shield is asked; this entry says
//             how the last try ended and, for a revision or a withdrawal, what the kept review
//             was before (`prior`), so giving up a change that surely never went puts it back.
//   replies   one entry for each reply this business handed to Shield and has not yet seen on
//             chain, by the job id and the revision of the review it answers. The reply's words
//             are in core's `reviews` (`replies`, with `onChain` false) before Shield is asked.
//
// A change is the job's one change on its way: a second waits until the first is on chain, given
// up, or surely never sent.

import { isTransactionId } from "@kalux/chain";
import { type WrittenReview, isJobId, parseReviews } from "@kalux/core";
import type { OutboxProblem } from "../messages/outbox";

export const REVIEW_SENDS_COLLECTION = "review_sends";
export const MAX_AUTHOR_SENDS = 200;
export const MAX_REPLY_SENDS = 200;
/** The most transaction ids kept for one entry; one tried that many times is not tried again. */
export const MAX_REVIEW_TX_IDS = 16;

/** What an author's entry sends: the review itself, its one revision, or its withdrawal. */
export type AuthorChange = "write" | "revise" | "withdraw";

/**
 * "asking": handed to Shield, no answer kept yet. "failed": the last try did not land, or may not
 * have. "given_up": given up while it may still land; nothing sends it again, and it is finished
 * when the chain shows it.
 */
export type ReviewSendStatus = "asking" | "failed" | "given_up";

/** The last try that may still reach the chain: when Shield was asked, and the transaction id when Shield gave one. */
export type ReviewTry = { readonly at: number; readonly transactionId: string | null };

export type AuthorSend = {
  readonly job: string;
  readonly change: AuthorChange;
  readonly status: ReviewSendStatus;
  readonly problem: OutboxProblem | null;
  /** Set once a try may have reached the chain, never cleared. While set, the chain is read before anything is sent again. */
  readonly mayHaveLanded: boolean;
  readonly lastTry: ReviewTry | null;
  /** For a review: the highest `valid_until` of every try handed to Shield; no try lands after it. Null for a revision or a withdrawal, which name none. */
  readonly landBy: number | null;
  readonly txIds: readonly string[];
  /** For a revision or a withdrawal: the kept review before it, as it was on chain. Null for a review. */
  readonly prior: WrittenReview | null;
};

export type ReplySend = {
  readonly job: string;
  /** The revision of the review the reply answers. */
  readonly revision: 0 | 1;
  readonly status: ReviewSendStatus;
  readonly problem: OutboxProblem | null;
  readonly mayHaveLanded: boolean;
  readonly lastTry: ReviewTry | null;
  readonly txIds: readonly string[];
};

export type ReviewSends = { readonly v: 1; readonly authored: readonly AuthorSend[]; readonly replies: readonly ReplySend[] };

export const EMPTY_REVIEW_SENDS: ReviewSends = { v: 1, authored: [], replies: [] };

const CHANGES: readonly AuthorChange[] = ["write", "revise", "withdraw"];
const STATUSES: readonly ReviewSendStatus[] = ["asking", "failed", "given_up"];
const PROBLEMS: readonly OutboxProblem[] = ["declined", "not_allowed", "refused", "rejected", "wallet_failed", "uncertain"];
const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysAre = (r: Record<string, unknown>, keys: string) => Object.keys(r).sort().join(",") === keys;
const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isProblem = (v: unknown) => v === null || PROBLEMS.includes(v as OutboxProblem);
const isTry = (v: unknown): v is ReviewTry => v === null || (isRecordOf(v) && keysAre(v, "at,transactionId") && isWhole(v.at) && (v.transactionId === null || isTransactionId(v.transactionId)));
const isTxIds = (v: unknown): v is string[] => Array.isArray(v) && v.length <= MAX_REVIEW_TX_IDS && v.every((t) => isTransactionId(t)) && new Set(v).size === v.length;

/** A kept review, by core's own rule for the `written` list. */
function isWritten(v: unknown): v is WrittenReview {
  return parseReviews({ v: 1, written: [v], replies: [] }).ok;
}

function isAuthorSend(r: unknown): r is AuthorSend {
  if (!isRecordOf(r) || !keysAre(r, "change,job,landBy,lastTry,mayHaveLanded,prior,problem,status,txIds")) return false;
  if (!isJobId(r.job) || !CHANGES.includes(r.change as AuthorChange) || !STATUSES.includes(r.status as ReviewSendStatus)) return false;
  if (!isProblem(r.problem) || typeof r.mayHaveLanded !== "boolean" || !isTry(r.lastTry) || !isTxIds(r.txIds)) return false;
  // A review names the last block it may land in; a revision or a withdrawal names none, and keeps the review before it.
  if (r.change === "write") return (r.landBy === null || isWhole(r.landBy)) && r.prior === null;
  return r.landBy === null && isWritten(r.prior) && (r.prior as WrittenReview).job === r.job;
}

function isReplySend(r: unknown): r is ReplySend {
  if (!isRecordOf(r) || !keysAre(r, "job,lastTry,mayHaveLanded,problem,revision,status,txIds")) return false;
  return isJobId(r.job) && (r.revision === 0 || r.revision === 1) && STATUSES.includes(r.status as ReviewSendStatus) && isProblem(r.problem) && typeof r.mayHaveLanded === "boolean" && isTry(r.lastTry) && isTxIds(r.txIds);
}

/** The collection as read from the vault: EMPTY_REVIEW_SENDS when there is none, null when it is damaged. */
export function parseReviewSends(raw: unknown): ReviewSends | null {
  if (raw === undefined) return EMPTY_REVIEW_SENDS;
  if (!isRecordOf(raw) || !keysAre(raw, "authored,replies,v") || raw.v !== 1) return null;
  const { authored, replies } = raw;
  if (!Array.isArray(authored) || authored.length > MAX_AUTHOR_SENDS || !authored.every(isAuthorSend)) return null;
  if (!Array.isArray(replies) || replies.length > MAX_REPLY_SENDS || !replies.every(isReplySend)) return null;
  if (new Set(authored.map((a) => a.job)).size !== authored.length || new Set(replies.map((r) => `${r.job}.${r.revision}`)).size !== replies.length) return null;
  return { v: 1, authored, replies };
}

export const authorSendOf = (s: ReviewSends, job: string): AuthorSend | null => s.authored.find((a) => a.job === job) ?? null;
export const replySendOf = (s: ReviewSends, job: string, revision: 0 | 1): ReplySend | null => s.replies.find((r) => r.job === job && r.revision === revision) ?? null;
export const withAuthorSend = (s: ReviewSends, e: AuthorSend): ReviewSends => ({ ...s, authored: [...s.authored.filter((a) => a.job !== e.job), e] });
export const withoutAuthorSend = (s: ReviewSends, job: string): ReviewSends => ({ ...s, authored: s.authored.filter((a) => a.job !== job) });
export const withReplySend = (s: ReviewSends, e: ReplySend): ReviewSends => ({ ...s, replies: [...s.replies.filter((r) => !(r.job === e.job && r.revision === e.revision)), e] });
export const withoutReplySend = (s: ReviewSends, job: string, revision: 0 | 1): ReviewSends => ({ ...s, replies: s.replies.filter((r) => !(r.job === job && r.revision === revision)) });

/** The ids kept after a try that gave one: the new one added once, oldest first. */
export const withReviewTxId = (ids: readonly string[], id: string | null): readonly string[] => (id === null || ids.includes(id) ? ids : [...ids, id].slice(-MAX_REVIEW_TX_IDS));
