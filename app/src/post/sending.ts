// What this app keeps about a business's postings beside core's collections, in a vault collection
// of its own ("posting_sends"), sealed like every other: each post, edit or close handed to Shield
// and not yet seen on chain. One entry per posting at a time.
//
// The entry holds what is needed to send the same call again: the posting as the form gave it and
// the days, or nothing for a close. The posting's hiring key is never kept here: both private
// halves (the P-256 pair and the ML-KEM-768 seed) go in core's `keys` collection under the
// posting id, and the posting itself in core's `postings` collection, before anything is sent.

import { isTransactionId } from "@kalux/chain";
import { type JobPosting, type Name, type PostingId, isName, isPostingId, validateJobPosting } from "@kalux/core";
import type { OutboxProblem } from "../messages/outbox";

export const SENDS_COLLECTION = "posting_sends";
/** The most entries waiting at once. A business has at most 25 postings open by default. */
export const MAX_SENDS = 50;
/**
 * The most transaction ids kept for one post. Each is a try Shield answered without saying how it
 * ended; a post tried this many times is not tried again (`too_many_tries`): it is given up, and
 * cleared once the chain shows it never landed.
 */
export const MAX_TX_IDS = 16;

export type SendAction = "post" | "update" | "close";

/**
 * Where an entry is. "waiting": kept, not yet handed to Shield, or handed and the page was closed.
 * "given_up": a post the business gave up that may still land; nothing sends it again, and its
 * seeds and line stay until the chain shows it landed (it becomes a posting) or never landed (it
 * can be cleared: `clearGivenUp`).
 */
export type SendStatus = "waiting" | "asking" | "failed" | "given_up";

/**
 * The last try that may still reach the chain: when Shield was asked (or when its answer came back
 * unknown), and the transaction id when Shield gave one. Null when no try is outstanding: none was
 * made yet, or the last one surely did not land.
 */
export type LastTry = { readonly at: number; readonly transactionId: string | null };

export type SendEntry = {
  readonly postingId: PostingId;
  readonly action: SendAction;
  /** The business name the posting goes under (a post's input; kept for the others to show). */
  readonly business: Name;
  /** The posting as it will read on the board; null for a close. */
  readonly posting: JobPosting | null;
  /** How many days it stays open from the block it lands in; null for a close. */
  readonly days: number | null;
  readonly status: SendStatus;
  readonly problem: OutboxProblem | null;
  /** The refusal, in this app's words, when the problem is "refused". */
  readonly detail: string | null;
  /**
   * Set once an attempt may have reached the chain (Shield's answer was unknown, or the page went
   * away while Shield was asking), and never cleared. While it is set, the chain is read before
   * anything is sent again, and discarding a post keeps its hiring key.
   */
  readonly mayHaveLanded: boolean;
  /** The last try that may still be on its way to a block; Try again does not sign while it may. */
  readonly lastTry: LastTry | null;
  /**
   * For an edit: the posting's `updated_at` height as the chain showed it when the edit was kept.
   * The edit is on chain only once that height has moved (a renewal with the same words changes
   * nothing else that can be told apart). Null for a post or a close.
   */
  readonly baseUpdatedAt: number | null;
  /**
   * For a post: the highest `valid_until` of every try handed to Shield, the last block any of them
   * may land in (kalux_jobs_v1 refuses a post in a later block). Written before Shield is asked.
   * Null when no try was handed to Shield, and always for an edit or a close.
   */
  readonly landBy: number | null;
  /**
   * For a post: the transaction id of every try Shield gave one for, oldest first, kept through
   * later tries and through giving up. Before a post is cleared each is looked up, so a try the
   * explorer shows accepted keeps the hiring key even when the posting does not read yet. Always
   * empty for an edit or a close.
   */
  readonly txIds: readonly string[];
  /** When it was kept, by this device's clock. */
  readonly at: number;
};

export type Sends = { readonly v: 1; readonly entries: readonly SendEntry[] };

export const EMPTY_SENDS: Sends = { v: 1, entries: [] };

const ACTIONS: readonly SendAction[] = ["post", "update", "close"];
const STATUSES: readonly SendStatus[] = ["waiting", "asking", "failed", "given_up"];
const KEYS = "action,at,baseUpdatedAt,business,days,detail,landBy,lastTry,mayHaveLanded,posting,postingId,problem,status,txIds";
/** The shape round seven kept, before `landBy` and `txIds`: read as no bound known, and the last try's id as the only one. */
const KEYS_BEFORE_BOUND = "action,at,baseUpdatedAt,business,days,detail,lastTry,mayHaveLanded,posting,postingId,problem,status";
const MAX_HEIGHT = 0xffff_ffff;
const PROBLEMS: readonly OutboxProblem[] = ["declined", "not_allowed", "refused", "rejected", "wallet_failed", "uncertain"];
const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysAre = (r: Record<string, unknown>, keys: string) => Object.keys(r).sort().join(",") === keys;
const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const DETAIL = /^[a-z_]{1,40}$/;

/** A posting as kept, read back through core's form check, so only a posting the form takes is ever sent again. */
export function postingBack(raw: unknown): JobPosting | null {
  if (!isRecordOf(raw) || !keysAre(raw, "description,fieldOfWork,jobKind,location,pay,placeType,title")) return null;
  const pay = raw.pay;
  if (!isRecordOf(pay) || !keysAre(pay, "currency,maxCents,minCents,type")) return null;
  const checked = validateJobPosting({ ...raw, payType: pay.type, currency: pay.type === "not-shown" ? undefined : pay.currency, payMin: pay.minCents, payMax: pay.maxCents });
  if (!checked.ok) return null;
  const p = checked.value;
  // The kept form must be exactly the cleaned one: nothing the check would have changed.
  if (p.title !== raw.title || p.location !== raw.location || p.description !== raw.description || p.pay.currency !== pay.currency) return null;
  return p;
}

/** A posting in the plain shape kept in the vault. */
export const postingOut = (p: JobPosting): JobPosting => ({
  title: p.title,
  location: p.location,
  description: p.description,
  fieldOfWork: p.fieldOfWork,
  jobKind: p.jobKind,
  placeType: p.placeType,
  pay: { type: p.pay.type, currency: p.pay.currency, minCents: p.pay.minCents, maxCents: p.pay.maxCents },
});

function parseLastTry(raw: unknown): LastTry | null | undefined {
  if (raw === null) return null;
  if (!isRecordOf(raw) || !keysAre(raw, "at,transactionId") || !isWhole(raw.at)) return undefined;
  if (!(raw.transactionId === null || isTransactionId(raw.transactionId))) return undefined;
  return { at: raw.at, transactionId: raw.transactionId };
}

function parseTxIds(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_TX_IDS) return null;
  const ids: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const id: unknown = raw[i];
    if (!Object.hasOwn(raw, i) || !isTransactionId(id) || ids.includes(id)) return null;
    ids.push(id);
  }
  return ids;
}

function parseEntry(raw: unknown): SendEntry | null {
  if (!isRecordOf(raw)) return null;
  const bounded = keysAre(raw, KEYS);
  if (!bounded && !keysAre(raw, KEYS_BEFORE_BOUND)) return null;
  if (!isPostingId(raw.postingId) || !ACTIONS.includes(raw.action as SendAction) || !isName(raw.business)) return null;
  const action = raw.action as SendAction;
  let posting: JobPosting | null = null;
  if (action === "close") {
    if (raw.posting !== null || raw.days !== null) return null;
  } else {
    posting = postingBack(raw.posting);
    if (posting === null || !isWhole(raw.days) || raw.days < 1 || raw.days > 30) return null;
  }
  if (!STATUSES.includes(raw.status as SendStatus) || !(raw.problem === null || PROBLEMS.includes(raw.problem as OutboxProblem))) return null;
  if (!(raw.detail === null || (typeof raw.detail === "string" && DETAIL.test(raw.detail)))) return null;
  if (typeof raw.mayHaveLanded !== "boolean" || !isWhole(raw.at)) return null;
  // An edit carries the height it was kept against; a post or a close carries none.
  if (action === "update" ? !isWhole(raw.baseUpdatedAt) : raw.baseUpdatedAt !== null) return null;
  const lastTry = parseLastTry(raw.lastTry);
  if (lastTry === undefined) return null;
  const landBy = bounded ? raw.landBy : null;
  const txIds = bounded ? parseTxIds(raw.txIds) : lastTry?.transactionId && action === "post" ? [lastTry.transactionId] : [];
  // Only a post keeps transaction ids.
  if (txIds === null || (action !== "post" && txIds.length > 0)) return null;
  // Only a post carries a bound; a given-up entry is always a post.
  if (!(landBy === null || (action === "post" && isWhole(landBy) && landBy <= MAX_HEIGHT))) return null;
  if (raw.status === "given_up" && action !== "post") return null;
  return {
    postingId: raw.postingId,
    action,
    business: raw.business,
    posting,
    days: action === "close" ? null : (raw.days as number),
    status: raw.status as SendStatus,
    problem: raw.problem as OutboxProblem | null,
    detail: raw.detail as string | null,
    mayHaveLanded: raw.mayHaveLanded,
    lastTry,
    baseUpdatedAt: action === "update" ? (raw.baseUpdatedAt as number) : null,
    landBy: landBy as number | null,
    txIds,
    at: raw.at,
  };
}

/** The collection read back from the vault, or null when it is damaged. A missing one is empty. */
export function parseSends(raw: unknown): Sends | null {
  if (raw === undefined) return EMPTY_SENDS;
  if (!isRecordOf(raw) || !keysAre(raw, "entries,v") || raw.v !== 1 || !Array.isArray(raw.entries) || raw.entries.length > MAX_SENDS) return null;
  const entries: SendEntry[] = [];
  for (let i = 0; i < raw.entries.length; i++) {
    if (!Object.hasOwn(raw.entries, i)) return null;
    const e = parseEntry(raw.entries[i]);
    if (!e || entries.some((x) => x.postingId === e.postingId)) return null;
    entries.push(e);
  }
  return { v: 1, entries };
}

export const sendFor = (sends: Sends, postingId: PostingId): SendEntry | undefined => sends.entries.find((e) => e.postingId === postingId);

export const withSend = (sends: Sends, entry: SendEntry): Sends => ({ v: 1, entries: [...sends.entries.filter((e) => e.postingId !== entry.postingId), entry] });

export const withoutSend = (sends: Sends, postingId: PostingId): Sends => ({ v: 1, entries: sends.entries.filter((e) => e.postingId !== postingId) });

/** Posts that may still land and so count toward the cap of open postings: every post entry except one that surely failed (a given-up one counts until it is cleared). */
export const postsOnTheirWay = (sends: Sends, except?: PostingId): number =>
  sends.entries.filter((e) => e.action === "post" && e.postingId !== except && (e.status !== "failed" || e.mayHaveLanded)).length;
