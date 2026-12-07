// What this app keeps about the responses a business sends, beside core's `opportunities`
// collection, in a vault collection of its own ("opportunity_responding"), sealed like every other:
//
//   entries  responses sealed and handed to Shield, not yet seen on chain. As an application
//            (../apply/applying.ts): the sealed bytes are kept until the hello lands, and Try again
//            sends the same bytes, never a new seal. A second seal would carry a second one-time key,
//            and the poster would see two responses.
//   landed   responses on chain: the words sent, the opportunity's title and this side's side of
//            the pair key, by the conversation they start. Core's `opportunities` collection keeps
//            the record of each (`responded`: the poster, the opportunity, the conversation, when)
//            and the responded markers. The conversation itself is made with responses received,
//            the next slice; until then the pair key waits in core's `keys` collection under the
//            conversation's id, like every other pair key, and is never kept here.

import { type LocalId, type Message, type Name, type OpportunityId, isLocalId, isName, isOpportunityId, parseMessage } from "@kalux/core";
import { fromBase64Url } from "@kalux/crypto";
import type { OutboxProblem } from "../messages/outbox";

export const RESPONDING_COLLECTION = "opportunity_responding";
/** The most responses waiting at once. */
export const MAX_RESPONDING = 50;
/** The most landed responses kept with their words: as many as core keeps as sent. */
export const MAX_LANDED = 1_000;
const TITLE_BYTES = 120;

export type RespondingStatus = "waiting" | "asking" | "failed" | "given_up";

export type RespondingEntry = {
  /** The conversation the response starts once it is on chain. */
  readonly conversationId: LocalId;
  readonly poster: string;
  readonly opportunityId: OpportunityId;
  /** The business name on the opportunity. */
  readonly business: Name;
  readonly title: string;
  readonly message: Message<"opportunity_response">;
  /** base64url of the 32-byte lookup id (crypto's `opportunityLookupId`: the poster's). */
  readonly lookupId: string;
  /** base64url of the parcel: the hybrid answer, then the sealed response. */
  readonly sealed: string;
  readonly mySide: "low" | "high";
  readonly status: RespondingStatus;
  readonly problem: OutboxProblem | null;
  /** The refusal, in this app's words, when Try again was refused before Shield was asked. */
  readonly detail: string | null;
  /** Set once an attempt may have reached the chain, and never cleared. */
  readonly mayHaveLanded: boolean;
  readonly at: number;
};

export type LandedResponse = {
  readonly conversationId: LocalId;
  readonly poster: string;
  readonly opportunityId: OpportunityId;
  readonly business: Name;
  readonly title: string;
  readonly message: Message<"opportunity_response">;
  readonly mySide: "low" | "high";
  readonly at: number;
};

export type Responding = { readonly v: 1; readonly entries: readonly RespondingEntry[]; readonly landed: readonly LandedResponse[] };

export const EMPTY_RESPONDING: Responding = { v: 1, entries: [], landed: [] };

const STATUSES: readonly RespondingStatus[] = ["waiting", "asking", "failed", "given_up"];
const PROBLEMS: readonly OutboxProblem[] = ["declined", "not_allowed", "refused", "rejected", "wallet_failed", "uncertain"];
const ADDRESS = /^aleo1[02-9ac-hj-np-z]{58}$/;
const DETAIL = /^[a-z_]{1,40}$/;
const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysAre = (r: Record<string, unknown>, keys: string) => Object.keys(r).sort().join(",") === keys;
const isB64 = (v: unknown, length?: number): v is string => {
  const b = fromBase64Url(v);
  return b !== null && b.length > 0 && (length === undefined || b.length === length);
};
const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isTitle = (v: unknown): v is string => typeof v === "string" && v.length > 0 && new TextEncoder().encode(v).length <= TITLE_BYTES;

/** A title cut to what this collection keeps. */
export function keptTitle(title: string): string {
  const bytes = new TextEncoder().encode(title);
  if (bytes.length <= TITLE_BYTES) return title;
  return new TextDecoder().decode(bytes.slice(0, TITLE_BYTES)).replace(/�+$/, "");
}

function responseOf(raw: unknown, poster: unknown, id: unknown): Message<"opportunity_response"> | null {
  const m = parseMessage(raw);
  if (!m.ok || m.value.kind !== "opportunity_response" || m.value.body.poster !== poster || m.value.body.opportunityId !== id) return null;
  return m.value as Message<"opportunity_response">;
}

function parseEntry(raw: unknown): RespondingEntry | null {
  if (!isRecordOf(raw) || !keysAre(raw, "at,business,conversationId,detail,lookupId,mayHaveLanded,message,mySide,opportunityId,poster,problem,sealed,status,title")) return null;
  if (!isLocalId(raw.conversationId) || typeof raw.poster !== "string" || !ADDRESS.test(raw.poster) || !isOpportunityId(raw.opportunityId) || !isName(raw.business) || !isTitle(raw.title)) return null;
  const message = responseOf(raw.message, raw.poster, raw.opportunityId);
  if (!message || !isB64(raw.lookupId, 32) || !isB64(raw.sealed) || (raw.mySide !== "low" && raw.mySide !== "high")) return null;
  if (!isWhole(raw.at) || !STATUSES.includes(raw.status as RespondingStatus) || typeof raw.mayHaveLanded !== "boolean") return null;
  if (!(raw.problem === null || PROBLEMS.includes(raw.problem as OutboxProblem)) || !(raw.detail === null || (typeof raw.detail === "string" && DETAIL.test(raw.detail)))) return null;
  return {
    conversationId: raw.conversationId,
    poster: raw.poster,
    opportunityId: raw.opportunityId,
    business: raw.business,
    title: raw.title,
    message,
    lookupId: raw.lookupId,
    sealed: raw.sealed,
    mySide: raw.mySide,
    status: raw.status as RespondingStatus,
    problem: raw.problem as OutboxProblem | null,
    detail: raw.detail as string | null,
    mayHaveLanded: raw.mayHaveLanded,
    at: raw.at,
  };
}

function parseLanded(raw: unknown): LandedResponse | null {
  if (!isRecordOf(raw) || !keysAre(raw, "at,business,conversationId,message,mySide,opportunityId,poster,title")) return null;
  if (!isLocalId(raw.conversationId) || typeof raw.poster !== "string" || !ADDRESS.test(raw.poster) || !isOpportunityId(raw.opportunityId) || !isName(raw.business) || !isTitle(raw.title)) return null;
  const message = responseOf(raw.message, raw.poster, raw.opportunityId);
  if (!message || (raw.mySide !== "low" && raw.mySide !== "high") || !isWhole(raw.at)) return null;
  return { conversationId: raw.conversationId, poster: raw.poster, opportunityId: raw.opportunityId, business: raw.business, title: raw.title, message, mySide: raw.mySide, at: raw.at };
}

const sameOpportunity = (a: { poster: string; opportunityId: string }, b: { poster: string; opportunityId: string }) => a.poster === b.poster && a.opportunityId === b.opportunityId;

/** The collection read back from the vault, or null when it is damaged. A missing one is empty. */
export function parseResponding(raw: unknown): Responding | null {
  if (raw === undefined) return EMPTY_RESPONDING;
  if (!isRecordOf(raw) || !keysAre(raw, "entries,landed,v") || raw.v !== 1) return null;
  if (!Array.isArray(raw.entries) || raw.entries.length > MAX_RESPONDING || !Array.isArray(raw.landed) || raw.landed.length > MAX_LANDED) return null;
  const entries: RespondingEntry[] = [];
  for (let i = 0; i < raw.entries.length; i++) {
    if (!Object.hasOwn(raw.entries, i)) return null;
    const e = parseEntry(raw.entries[i]);
    if (!e || entries.some((x) => x.conversationId === e.conversationId || sameOpportunity(x, e))) return null;
    entries.push(e);
  }
  const landed: LandedResponse[] = [];
  for (let i = 0; i < raw.landed.length; i++) {
    if (!Object.hasOwn(raw.landed, i)) return null;
    const l = parseLanded(raw.landed[i]);
    if (!l || landed.some((x) => x.conversationId === l.conversationId) || entries.some((x) => x.conversationId === l.conversationId)) return null;
    landed.push(l);
  }
  return { v: 1, entries, landed };
}

export const entryFor = (r: Responding, conversationId: LocalId): RespondingEntry | undefined => r.entries.find((e) => e.conversationId === conversationId);

export const withEntry = (r: Responding, entry: RespondingEntry): Responding => ({ ...r, entries: [...r.entries.filter((e) => e.conversationId !== entry.conversationId), entry] });

export const withoutEntry = (r: Responding, conversationId: LocalId): Responding => ({ ...r, entries: r.entries.filter((e) => e.conversationId !== conversationId) });

/** The response landed: out of the entries, into the landed list (once). */
export function withLanded(r: Responding, entry: RespondingEntry, at: number): Responding {
  const entries = r.entries.filter((e) => e.conversationId !== entry.conversationId);
  if (r.landed.some((l) => l.conversationId === entry.conversationId) || r.landed.length >= MAX_LANDED) return { ...r, entries };
  const { conversationId, poster, opportunityId, business, title, message, mySide } = entry;
  return { v: 1, entries, landed: [...r.landed, { conversationId, poster, opportunityId, business, title, message, mySide, at }] };
}
