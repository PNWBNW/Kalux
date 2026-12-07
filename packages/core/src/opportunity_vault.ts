// ---------------------------------------------------------------------------
// The vault collection behind opportunities (collections.ts routes it; the
// program is `kalux_opportunities_v1`, not deployed yet). One collection,
// `opportunities`, with three lists, since a business both posts and responds:
//
//   posted     the opportunities this business posted: the id and the title,
//              written before Shield is asked to post it, so a lock, a reload
//              or a second tab never loses one. The response key's private
//              halves are not here: they are in the `keys` collection
//              (`opportunity` and `kemOpportunity`, by opportunity id), with
//              every key an opportunity ever had, for good.
//   responded  the responses this business sent: to which poster and
//              opportunity, the conversation that followed and when. Beside
//              them, the responded markers (crypto's `respondedMarker`, as
//              base64url), one per opportunity responded to: they let an
//              honest app refuse a second response, and nothing enforces it.
//   received   the responses this business admitted, one per conversation: the
//              opportunity, the account that sent it (the hello's `from`), the
//              name it carried and the block height at which that name was
//              checked as held by that account, a business. The verdict is kept
//              and never checked again, so a later read keeps it.
//
// How a post, an edit or a close is tried, retried and given up is the app's
// to keep, beside this, as it is for postings ("opportunity_sends", the app's
// own collection).
// ---------------------------------------------------------------------------

import { fromBase64Url } from "@kalux/crypto";
import { isAddress } from "./conversation";
import { type LocalId, type PostingId, isLocalId, isPostingId } from "./ids";
import { type Name, isName } from "./names";
import { OPPORTUNITY_TEXT_RULES } from "./opportunity";
import { type Result, fail, hasOnlyKeys, isRecord, ok } from "./result";
import { isClean, textProblems } from "./text";

/** The most opportunities one business keeps, open, closed or past their end, for good. */
export const MAX_MY_OPPORTUNITIES = 1_000;
/** The most response keys one opportunity keeps: the one it was posted with and every replacement (`update`). */
export const MAX_RESPONSE_KEYS = 16;
/** The most responses one business keeps as sent. */
export const MAX_SENT_RESPONSES = 1_000;
/** The most responses one business keeps as admitted: one per conversation, so as many as conversations (collections.ts, MAX_CONVERSATIONS). */
export const MAX_RECEIVED_RESPONSES = 1_500;
/** A responded marker: 32 bytes. */
export const RESPONDED_MARKER_BYTES = 32;

const isTime = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isTitle = (v: unknown): v is string =>
  typeof v === "string" && isClean(v, OPPORTUNITY_TEXT_RULES.title) && textProblems("x", "x", v, OPPORTUNITY_TEXT_RULES.title).length === 0;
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

export type PostedOpportunity = {
  readonly opportunityId: PostingId;
  /** The title as last posted or edited. */
  readonly title: string;
  readonly createdAt: number;
};

export type SentResponse = {
  /** The poster's account, as its address text. */
  readonly poster: string;
  readonly opportunityId: PostingId;
  readonly conversationId: LocalId;
  readonly sentAt: number;
};

export type AdmittedResponse = {
  readonly conversationId: LocalId;
  readonly opportunityId: PostingId;
  /** The account that sent the hello (its `from`). */
  readonly from: string;
  /** The name the response carried, held by `from` when it was checked. */
  readonly name: Name;
  /** The block height the name was checked at. */
  readonly checkedAt: number;
};

export type Opportunities = {
  readonly v: 1;
  readonly posted: readonly PostedOpportunity[];
  readonly responded: readonly SentResponse[];
  /** Responded markers (`respondedMarker`), as base64url, one per opportunity responded to. */
  readonly markers: readonly string[];
  readonly received: readonly AdmittedResponse[];
};

export const EMPTY_OPPORTUNITIES: Opportunities = Object.freeze({
  v: 1,
  posted: Object.freeze([]),
  responded: Object.freeze([]),
  markers: Object.freeze([]),
  received: Object.freeze([]),
}) as Opportunities;

const posted = (p: unknown): PostedOpportunity | null =>
  isRecord(p) && hasOnlyKeys(p, ["opportunityId", "title", "createdAt"]) && isPostingId(p.opportunityId) && isTitle(p.title) && isTime(p.createdAt)
    ? { opportunityId: p.opportunityId, title: p.title, createdAt: p.createdAt }
    : null;

const sent = (s: unknown): SentResponse | null =>
  isRecord(s) && hasOnlyKeys(s, ["poster", "opportunityId", "conversationId", "sentAt"]) && isAddress(s.poster) && isPostingId(s.opportunityId) && isLocalId(s.conversationId) && isTime(s.sentAt)
    ? { poster: s.poster, opportunityId: s.opportunityId, conversationId: s.conversationId, sentAt: s.sentAt }
    : null;

const admitted = (r: unknown): AdmittedResponse | null =>
  isRecord(r) &&
  hasOnlyKeys(r, ["conversationId", "opportunityId", "from", "name", "checkedAt"]) &&
  isLocalId(r.conversationId) &&
  isPostingId(r.opportunityId) &&
  isAddress(r.from) &&
  isName(r.name) &&
  isTime(r.checkedAt)
    ? { conversationId: r.conversationId, opportunityId: r.opportunityId, from: r.from, name: r.name, checkedAt: r.checkedAt }
    : null;

const marker = (m: unknown): string | null => (fromBase64Url(m)?.length === RESPONDED_MARKER_BYTES ? (m as string) : null);

export function parseOpportunities(raw: unknown): Result<Opportunities, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "posted", "responded", "markers", "received"]) || raw.v !== 1) return fail("damaged");
  const p = listOf(raw.posted, MAX_MY_OPPORTUNITIES, posted);
  const s = listOf(raw.responded, MAX_SENT_RESPONSES, sent);
  const m = listOf(raw.markers, MAX_SENT_RESPONSES, marker);
  const r = listOf(raw.received, MAX_RECEIVED_RESPONSES, admitted);
  if (!p || !s || !m || !r) return fail("damaged");
  if (!unique(p.map((e) => e.opportunityId))) return fail("damaged");
  // Ids are per account, so a response is named by the poster and the id together.
  if (!unique(s.map((e) => `${e.poster}:${e.opportunityId}`)) || !unique(s.map((e) => e.conversationId)) || !unique(m)) return fail("damaged");
  if (!unique(r.map((e) => e.conversationId))) return fail("damaged");
  return ok({ v: 1, posted: p, responded: s, markers: m, received: r });
}

/** Whether a marker is already kept: the app's check before letting a business respond twice. */
export const hasResponded = (opportunities: Opportunities, responded: string): boolean => opportunities.markers.includes(responded);
