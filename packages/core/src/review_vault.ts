// ---------------------------------------------------------------------------
// The two vault collections behind job offers and reviews (collections.ts
// routes them; the reviews program is `kalux_reviews_v1`, not deployed yet):
//
//   jobs      offered: the job offers this business made. Each is written
//             before Shield is asked to send it, with the nonce (31 random
//             bytes, the secret half of the job id) and `about` (32 bytes tying
//             the offer to its conversation), so a lock, a reload or a second
//             tab never loses them and a retry sends the same offer. The job id
//             is null until the business's own copy of the offer is read from
//             the chain; `accepted` once its acceptance record is read.
//             received: the job offers this account received and checked, by
//             job id, and how far each got: offered, accepted (the ticket is
//             held) or lapsed (it can no longer be accepted).
//   reviews   written: the reviews this account wrote, by job id, kept before
//             Shield is asked, with the revision being sent (0, then 1 once
//             revised) and whether the latest change is seen on chain.
//             replies: the replies this business wrote, one per job and
//             revision of its review.
//
// An account may be on both sides (a business can be another business's
// customer), so each collection has both lists. How a send is tried, retried
// and given up is the app's to keep, beside these, as it is for postings.
//
// A job id is a field of the reviews program, kept as its decimal text. The
// app never computes one: both sides read it from their records.
//
// Words are kept by their shape only (the text rule: kept form, size, no
// refused character). The personal-detail check is not run here: it is a
// check of common forms that later versions may tighten, and a collection a
// later version cannot read would lock the account out of every review and
// reply in it. The check runs where words are written (`validateReview`,
// `validateReply`), each time they are packed to send (`packReviewWords`,
// `packReplyWords`) and when words are read off chain. So kept words may hold
// a detail a later version finds: they are still read, and packing them again
// refuses them ("personal_detail").
// ---------------------------------------------------------------------------

import { fromBase64Url } from "@kalux/crypto";
import { isAddress } from "./conversation";
import { type LocalId, isLocalId } from "./ids";
import { type Result, fail, hasOnlyKeys, isRecord, ok } from "./result";
import { type OfferDays, REPLY_WORDS_RULE, REVIEW_WORDS_RULE, isAcceptBy, isOfferDays, isStars, isWrittenTagByte } from "./review";
import { type TextRule, isClean, textProblems } from "./text";

export const MAX_OFFERED_JOBS = 1_000;
export const MAX_RECEIVED_JOBS = 1_000;
export const MAX_WRITTEN_REVIEWS = 1_000;
export const MAX_SENT_REPLIES = 2_000;
/** A job's nonce: 31 bytes, one field, not all zero. */
export const JOB_NONCE_BYTES = 31;
/** A job's `about`: 32 bytes, two fields on chain. */
export const JOB_ABOUT_BYTES = 32;
/** The modulus of the field Aleo programs compute in (the chain package's FIELD_MODULUS). */
export const JOB_FIELD_MODULUS = 8444461749428370424248824938781546531375899335154063827935233455917409239041n;

const DECIMAL = /^(0|[1-9][0-9]{0,76})$/;
/** Whether a value is a job id as kept: the decimal text of a field element. */
export const isJobId = (v: unknown): v is string => typeof v === "string" && DECIMAL.test(v) && BigInt(v) < JOB_FIELD_MODULUS;
const isTime = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isBytes = (v: unknown, n: number): v is string => fromBase64Url(v)?.length === n;
const isNonce = (v: unknown): v is string => isBytes(v, JOB_NONCE_BYTES) && (fromBase64Url(v) as Uint8Array).some((b) => b !== 0);
/** Words by their shape only; see the top of this file for why the personal-detail check is not run here. */
const isWords = (v: unknown, rule: TextRule): v is string => typeof v === "string" && isClean(v, rule) && textProblems("x", "x", v, rule).length === 0;
const isRevision = (v: unknown): v is 0 | 1 => v === 0 || v === 1;
const unique = (values: readonly string[]) => new Set(values).size === values.length;

function listOf<T>(raw: unknown, max: number, parse: (v: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw) || raw.length > max) return null;
  const out: T[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (!Object.hasOwn(raw, i)) return null;
    const v = parse(raw[i]);
    if (v === null) return null;
    out.push(v);
  }
  return out;
}

// ---- jobs --------------------------------------------------------------------------------

export type OfferedJob = {
  /** A local reference: the job id is not known until the offer is on chain. */
  readonly ref: LocalId;
  readonly conversationId: LocalId;
  /** The customer's account the offer goes to. */
  readonly customer: string;
  /** base64url of the 31-byte nonce. */
  readonly nonce: string;
  /** base64url of the 32 bytes of `about`. */
  readonly about: string;
  readonly days: OfferDays;
  /** The offer's deadline: a whole day. */
  readonly acceptBy: number;
  /** The job id from the business's copy of the offer, once read; null before. */
  readonly job: string | null;
  /** The customer accepted it (the acceptance record is read). Only with a job id. */
  readonly accepted: boolean;
  /** When it was kept, by this device's clock. */
  readonly at: number;
};

export const RECEIVED_STAGES = ["offered", "accepted", "lapsed"] as const;
export type ReceivedStage = (typeof RECEIVED_STAGES)[number];

export type ReceivedJob = {
  readonly job: string;
  readonly conversationId: LocalId;
  /** The business's account, from the offer record. */
  readonly business: string;
  readonly about: string;
  readonly acceptBy: number;
  readonly stage: ReceivedStage;
  readonly at: number;
};

export type Jobs = { readonly v: 1; readonly offered: readonly OfferedJob[]; readonly received: readonly ReceivedJob[] };

export const EMPTY_JOBS: Jobs = Object.freeze({ v: 1, offered: Object.freeze([]), received: Object.freeze([]) }) as Jobs;

function offeredJob(v: unknown): OfferedJob | null {
  if (!isRecord(v) || !hasOnlyKeys(v, ["ref", "conversationId", "customer", "nonce", "about", "days", "acceptBy", "job", "accepted", "at"])) return null;
  if (!isLocalId(v.ref) || !isLocalId(v.conversationId) || !isAddress(v.customer) || !isNonce(v.nonce) || !isBytes(v.about, JOB_ABOUT_BYTES)) return null;
  if (!isOfferDays(v.days) || !isAcceptBy(v.acceptBy) || !(v.job === null || isJobId(v.job)) || typeof v.accepted !== "boolean" || !isTime(v.at)) return null;
  if (v.accepted && v.job === null) return null;
  return { ref: v.ref, conversationId: v.conversationId, customer: v.customer, nonce: v.nonce, about: v.about, days: v.days, acceptBy: v.acceptBy, job: v.job, accepted: v.accepted, at: v.at };
}

function receivedJob(v: unknown): ReceivedJob | null {
  if (!isRecord(v) || !hasOnlyKeys(v, ["job", "conversationId", "business", "about", "acceptBy", "stage", "at"])) return null;
  if (!isJobId(v.job) || !isLocalId(v.conversationId) || !isAddress(v.business) || !isBytes(v.about, JOB_ABOUT_BYTES)) return null;
  if (!isAcceptBy(v.acceptBy) || !(RECEIVED_STAGES as readonly unknown[]).includes(v.stage) || !isTime(v.at)) return null;
  return { job: v.job, conversationId: v.conversationId, business: v.business, about: v.about, acceptBy: v.acceptBy, stage: v.stage as ReceivedStage, at: v.at };
}

/**
 * The jobs collection. Damaged when: an entry is not of its shape; an offer was accepted with no
 * job id; two offers share a reference, a nonce or a job id; two received offers share a job id.
 */
export function parseJobs(raw: unknown): Result<Jobs, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "offered", "received"]) || raw.v !== 1) return fail("damaged");
  const offered = listOf(raw.offered, MAX_OFFERED_JOBS, offeredJob);
  const received = listOf(raw.received, MAX_RECEIVED_JOBS, receivedJob);
  if (!offered || !received) return fail("damaged");
  const offeredIds = offered.flatMap((o) => (o.job === null ? [] : [o.job]));
  if (!unique(offered.map((o) => o.ref)) || !unique(offered.map((o) => o.nonce)) || !unique(offeredIds) || !unique(received.map((r) => r.job))) return fail("damaged");
  return ok({ v: 1, offered, received });
}

// ---- reviews ------------------------------------------------------------------------------

export type WrittenReview = {
  readonly job: string;
  /** The business account the review is about. */
  readonly business: string;
  /** The offer's deadline: the review can be written until `reviewOpenUntil(acceptBy)`. */
  readonly acceptBy: number;
  readonly stars: number;
  /** The tags' byte, as sent: only bits of the list. */
  readonly tags: number;
  /** In its kept form; may be empty (a rating alone). Empty once withdrawn. Not checked for personal details here: pack them to send. */
  readonly words: string;
  /** 0 for the review, 1 once revised. */
  readonly revision: 0 | 1;
  readonly withdrawn: boolean;
  /** Whether the latest change (written, revised or withdrawn) is seen on chain. */
  readonly onChain: boolean;
  readonly at: number;
};

export type SentReply = {
  readonly job: string;
  /** The revision of the review it answers. */
  readonly revision: 0 | 1;
  readonly words: string;
  readonly onChain: boolean;
  readonly at: number;
};

export type Reviews = { readonly v: 1; readonly written: readonly WrittenReview[]; readonly replies: readonly SentReply[] };

export const EMPTY_REVIEWS: Reviews = Object.freeze({ v: 1, written: Object.freeze([]), replies: Object.freeze([]) }) as Reviews;

function writtenReview(v: unknown): WrittenReview | null {
  if (!isRecord(v) || !hasOnlyKeys(v, ["job", "business", "acceptBy", "stars", "tags", "words", "revision", "withdrawn", "onChain", "at"])) return null;
  if (!isJobId(v.job) || !isAddress(v.business) || !isAcceptBy(v.acceptBy) || !isRevision(v.revision)) return null;
  if (typeof v.withdrawn !== "boolean" || typeof v.onChain !== "boolean" || !isTime(v.at)) return null;
  // A withdrawn review keeps nothing of what it said; a shown one has its stars, tags and words (by their shape).
  if (v.withdrawn) {
    if (v.stars !== 0 || v.tags !== 0 || v.words !== "") return null;
  } else if (!isStars(v.stars) || !isWrittenTagByte(v.tags) || !isWords(v.words, REVIEW_WORDS_RULE)) return null;
  return { job: v.job, business: v.business, acceptBy: v.acceptBy, stars: v.stars as number, tags: v.tags as number, words: v.words as string, revision: v.revision, withdrawn: v.withdrawn, onChain: v.onChain, at: v.at };
}

function sentReply(v: unknown): SentReply | null {
  if (!isRecord(v) || !hasOnlyKeys(v, ["job", "revision", "words", "onChain", "at"])) return null;
  if (!isJobId(v.job) || !isRevision(v.revision) || !isWords(v.words, REPLY_WORDS_RULE) || typeof v.onChain !== "boolean" || !isTime(v.at)) return null;
  return { job: v.job, revision: v.revision, words: v.words, onChain: v.onChain, at: v.at };
}

/** The reviews collection. Damaged when an entry is not of its shape, a job has two reviews, or a job's revision two replies. */
export function parseReviews(raw: unknown): Result<Reviews, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "written", "replies"]) || raw.v !== 1) return fail("damaged");
  const written = listOf(raw.written, MAX_WRITTEN_REVIEWS, writtenReview);
  const replies = listOf(raw.replies, MAX_SENT_REPLIES, sentReply);
  if (!written || !replies || !unique(written.map((w) => w.job)) || !unique(replies.map((r) => `${r.job}.${r.revision}`))) return fail("damaged");
  return ok({ v: 1, written, replies });
}
