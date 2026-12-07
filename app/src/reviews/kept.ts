// What this app keeps about job offers on their way, beside core's `jobs` collection, in a vault
// collection of its own ("job_offer_sends"), sealed like every other (rule K-07).
//
//   offers   one entry for each offer this business handed to Shield and has not yet seen on
//            chain, by the offer's local reference in core's `jobs` (where its nonce and `about`
//            are kept, before Shield is asked). The entry says how the last try ended.
//   accepts  one entry for each acceptance this account handed to Shield whose ticket it has not
//            yet read, by the offer id ("landed" once the chain is known to have it). It carries what core's `jobs` will keep once the ticket is
//            read (the conversation, the business account, `about`, the deadline): a received job
//            is kept there by its job id, which only exists once `accept` has run.
//
// The salt of an acceptance is not kept: it is made afresh for each try, and the JobOffer record
// can be spent only once, so two tries can never both land.

import { isAddress, isTransactionId } from "@kalux/chain";
import { type LocalId, isAcceptBy, isJobId, isLocalId } from "@kalux/core";
import { fromBase64Url } from "@kalux/crypto";
import type { OutboxProblem } from "../messages/outbox";

export const SENDS_COLLECTION = "job_offer_sends";
export const MAX_OFFER_SENDS = 200;
export const MAX_ACCEPT_SENDS = 200;
/** The most transaction ids kept for one entry; one tried that many times is not tried again. */
export const MAX_TX_IDS = 16;

/** "asking": handed to Shield, no answer kept yet. "failed": the last try did not land, or may not have. "given_up": an offer given up that may still land; nothing sends it again. */
export type SendStatus = "asking" | "failed" | "given_up";

/** The last try that may still reach the chain: when Shield was asked, and the transaction id when Shield gave one. */
export type LastTry = { readonly at: number; readonly transactionId: string | null };

export type OfferSend = {
  readonly ref: LocalId;
  readonly status: SendStatus;
  readonly problem: OutboxProblem | null;
  /** Set once a try may have reached the chain, never cleared. While set, the chain is read before anything is sent again. */
  readonly mayHaveLanded: boolean;
  readonly lastTry: LastTry | null;
  readonly txIds: readonly string[];
};

export type AcceptSend = {
  /** The offer id, as the decimal text of its field. */
  readonly offerId: string;
  readonly conversationId: LocalId;
  /** The business account the offer came from. */
  readonly from: string;
  /** base64url of the offer's 32 bytes of `about`. */
  readonly about: string;
  readonly acceptBy: number;
  /** As for an offer, and "landed": Shield, or the explorer, said a try is on chain; its ticket is not read yet. Nothing is signed for it again. */
  readonly status: Exclude<SendStatus, "given_up"> | "landed";
  readonly problem: OutboxProblem | null;
  readonly mayHaveLanded: boolean;
  readonly lastTry: LastTry | null;
  /** The highest `valid_until` of every try handed to Shield: no try lands after it. */
  readonly landBy: number | null;
  readonly txIds: readonly string[];
};

export type Sends = { readonly v: 1; readonly offers: readonly OfferSend[]; readonly accepts: readonly AcceptSend[] };

export const EMPTY_SENDS: Sends = { v: 1, offers: [], accepts: [] };

const STATUSES: readonly SendStatus[] = ["asking", "failed", "given_up"];
const PROBLEMS: readonly OutboxProblem[] = ["declined", "not_allowed", "refused", "rejected", "wallet_failed", "uncertain"];
const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysAre = (r: Record<string, unknown>, keys: string) => Object.keys(r).sort().join(",") === keys;
const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isProblem = (v: unknown) => v === null || PROBLEMS.includes(v as OutboxProblem);
const isTry = (v: unknown): v is LastTry => v === null || (isRecordOf(v) && keysAre(v, "at,transactionId") && isWhole(v.at) && (v.transactionId === null || isTransactionId(v.transactionId)));
const isTxIds = (v: unknown): v is string[] => Array.isArray(v) && v.length <= MAX_TX_IDS && v.every((t) => isTransactionId(t)) && new Set(v).size === v.length;

function isOfferSend(r: unknown): r is OfferSend {
  if (!isRecordOf(r) || !keysAre(r, "lastTry,mayHaveLanded,problem,ref,status,txIds")) return false;
  return isLocalId(r.ref) && STATUSES.includes(r.status as SendStatus) && isProblem(r.problem) && typeof r.mayHaveLanded === "boolean" && isTry(r.lastTry) && isTxIds(r.txIds);
}

function isAcceptSend(r: unknown): r is AcceptSend {
  if (!isRecordOf(r) || !keysAre(r, "about,acceptBy,conversationId,from,landBy,lastTry,mayHaveLanded,offerId,problem,status,txIds")) return false;
  return (
    isJobId(r.offerId) &&
    isLocalId(r.conversationId) &&
    typeof r.from === "string" &&
    isAddress(r.from) &&
    fromBase64Url(r.about)?.length === 32 &&
    isAcceptBy(r.acceptBy) &&
    (r.status === "asking" || r.status === "failed" || r.status === "landed") &&
    isProblem(r.problem) &&
    typeof r.mayHaveLanded === "boolean" &&
    isTry(r.lastTry) &&
    (r.landBy === null || isWhole(r.landBy)) &&
    isTxIds(r.txIds)
  );
}

/** The collection as read from the vault: EMPTY_SENDS when there is none, null when it is damaged. */
export function parseSends(raw: unknown): Sends | null {
  if (raw === undefined) return EMPTY_SENDS;
  if (!isRecordOf(raw) || !keysAre(raw, "accepts,offers,v") || raw.v !== 1) return null;
  const { offers, accepts } = raw;
  if (!Array.isArray(offers) || offers.length > MAX_OFFER_SENDS || !offers.every(isOfferSend)) return null;
  if (!Array.isArray(accepts) || accepts.length > MAX_ACCEPT_SENDS || !accepts.every(isAcceptSend)) return null;
  if (new Set(offers.map((o) => o.ref)).size !== offers.length || new Set(accepts.map((a) => a.offerId)).size !== accepts.length) return null;
  return { v: 1, offers, accepts };
}

export const offerSendOf = (s: Sends, ref: LocalId): OfferSend | null => s.offers.find((o) => o.ref === ref) ?? null;
export const acceptSendOf = (s: Sends, offerId: string): AcceptSend | null => s.accepts.find((a) => a.offerId === offerId) ?? null;
export const withOfferSend = (s: Sends, e: OfferSend): Sends => ({ ...s, offers: [...s.offers.filter((o) => o.ref !== e.ref), e] });
export const withoutOfferSend = (s: Sends, ref: LocalId): Sends => ({ ...s, offers: s.offers.filter((o) => o.ref !== ref) });
export const withAcceptSend = (s: Sends, e: AcceptSend): Sends => ({ ...s, accepts: [...s.accepts.filter((a) => a.offerId !== e.offerId), e] });
export const withoutAcceptSend = (s: Sends, offerId: string): Sends => ({ ...s, accepts: s.accepts.filter((a) => a.offerId !== offerId) });

/** The ids kept after a try that gave one: the new one added once, oldest first. */
export const withTxId = (ids: readonly string[], id: string | null): readonly string[] => (id === null || ids.includes(id) ? ids : [...ids, id].slice(-MAX_TX_IDS));
