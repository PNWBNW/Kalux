// What this app keeps about applications beside core's collections, in a vault collection of its
// own ("applying"), sealed like every other:
//
//   - Applications sealed and handed to Shield, not yet seen on chain (the entries). Like the
//     messages outbox: the sealed bytes are kept until every call has landed, and a retry sends
//     the same bytes, never a new seal. A second seal would carry a second one-time key, and the
//     business would see two applications.
//   - The title of each posting applied to, by posting id, so "Your applications" can name the
//     job. Core's `applications` collection keeps the posting id, the conversation and the time.
//
// The pair key an application makes is never kept here: it goes in core's `keys` collection,
// under the conversation's id, like every other pair key.

import { type LocalId, type Message, type Name, type PostingId, isLocalId, isName, isPostingId, parseMessage } from "@kalux/core";
import { fromBase64Url } from "@kalux/crypto";
import type { OutboxProblem } from "../messages/outbox";

export const APPLYING_COLLECTION = "applying";
/** The most applications waiting at once. Far more than a person sends before one lands. */
export const MAX_APPLYING = 50;
/** The most posting titles kept: one per application, as core's `applications` allows. */
export const MAX_TITLES = 1_000;
const TITLE_BYTES = 120;

/** Where an entry is. "waiting": sealed, not yet handed to Shield, or handed and the page was closed. */
export type ApplyingStatus = "waiting" | "asking" | "failed" | "given_up";

export type ApplyingEntry = {
  /** The conversation the application becomes once it is on chain. */
  readonly conversationId: LocalId;
  readonly postingId: PostingId;
  /** The account that posted the job: the letter goes to it. */
  readonly poster: string;
  /** The business name on the posting. */
  readonly business: Name;
  readonly message: Message<"application">;
  /** base64url of the 32-byte lookup id (crypto's `applicationLookupId`). */
  readonly lookupId: string;
  /** base64url of the parcel: the one-time public key, then the sealed application. */
  readonly sealed: string;
  /** This side's side in the conversation that follows. */
  readonly mySide: "low" | "high";
  /** How many of the calls have landed (a long application goes as pages, one call each). */
  readonly done: number;
  readonly status: ApplyingStatus;
  readonly problem: OutboxProblem | null;
  /**
   * Set once an attempt may have reached the chain (Shield's answer was unknown, or a page landed),
   * and never cleared: a later attempt that surely failed does not undo it. While it is set, giving
   * up keeps the marker, so this app never seals a second application to the posting.
   */
  readonly mayHaveLanded: boolean;
  /** When it was sealed, by this device's clock. */
  readonly at: number;
};

export type Applying = { readonly v: 1; readonly entries: readonly ApplyingEntry[]; readonly titles: Readonly<Record<string, string>> };

export const EMPTY_APPLYING: Applying = { v: 1, entries: [], titles: {} };

const STATUSES: readonly ApplyingStatus[] = ["waiting", "asking", "failed", "given_up"];
const PROBLEMS: readonly OutboxProblem[] = ["declined", "not_allowed", "refused", "rejected", "wallet_failed", "uncertain"];
const ADDRESS = /^aleo1[02-9ac-hj-np-z]{58}$/;
const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysAre = (r: Record<string, unknown>, keys: string) => Object.keys(r).sort().join(",") === keys;
const isB64 = (v: unknown, length?: number): v is string => {
  const b = fromBase64Url(v);
  return b !== null && b.length > 0 && (length === undefined || b.length === length);
};
const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isTitle = (v: unknown): v is string => typeof v === "string" && v.length > 0 && new TextEncoder().encode(v).length <= TITLE_BYTES;

function parseEntry(raw: unknown): ApplyingEntry | null {
  if (!isRecordOf(raw) || !keysAre(raw, "at,business,conversationId,done,lookupId,mayHaveLanded,message,mySide,poster,postingId,problem,sealed,status")) return null;
  if (!isLocalId(raw.conversationId) || !isPostingId(raw.postingId) || typeof raw.poster !== "string" || !ADDRESS.test(raw.poster) || !isName(raw.business)) return null;
  const message = parseMessage(raw.message);
  if (!message.ok || message.value.kind !== "application" || message.value.body.postingId !== raw.postingId) return null;
  if (!isB64(raw.lookupId, 32) || !isB64(raw.sealed) || (raw.mySide !== "low" && raw.mySide !== "high")) return null;
  if (!isWhole(raw.done) || !isWhole(raw.at) || !STATUSES.includes(raw.status as ApplyingStatus)) return null;
  if (!(raw.problem === null || PROBLEMS.includes(raw.problem as OutboxProblem)) || typeof raw.mayHaveLanded !== "boolean") return null;
  return {
    conversationId: raw.conversationId,
    postingId: raw.postingId,
    poster: raw.poster,
    business: raw.business,
    message: message.value as Message<"application">,
    lookupId: raw.lookupId,
    sealed: raw.sealed,
    mySide: raw.mySide,
    done: raw.done,
    status: raw.status as ApplyingStatus,
    problem: raw.problem as OutboxProblem | null,
    mayHaveLanded: raw.mayHaveLanded,
    at: raw.at,
  };
}

/** The collection read back from the vault, or null when it is damaged. A missing one is empty. */
export function parseApplying(raw: unknown): Applying | null {
  if (raw === undefined) return EMPTY_APPLYING;
  if (!isRecordOf(raw) || !keysAre(raw, "entries,titles,v") || raw.v !== 1) return null;
  if (!Array.isArray(raw.entries) || raw.entries.length > MAX_APPLYING || !isRecordOf(raw.titles)) return null;
  const entries: ApplyingEntry[] = [];
  for (let i = 0; i < raw.entries.length; i++) {
    if (!Object.hasOwn(raw.entries, i)) return null;
    const e = parseEntry(raw.entries[i]);
    if (!e || entries.some((x) => x.conversationId === e.conversationId || x.postingId === e.postingId)) return null;
    entries.push(e);
  }
  const titleKeys = Object.keys(raw.titles);
  if (titleKeys.length > MAX_TITLES) return null;
  const titles: Record<string, string> = {};
  for (const k of titleKeys) {
    const t = raw.titles[k];
    if (!isPostingId(k) || !isTitle(t)) return null;
    titles[k] = t;
  }
  return { v: 1, entries, titles };
}

export const entryFor = (applying: Applying, conversationId: LocalId): ApplyingEntry | undefined => applying.entries.find((e) => e.conversationId === conversationId);

export const withEntry = (applying: Applying, entry: ApplyingEntry): Applying => ({
  ...applying,
  entries: [...applying.entries.filter((e) => e.conversationId !== entry.conversationId), entry],
});

export const withoutEntry = (applying: Applying, conversationId: LocalId): Applying => ({ ...applying, entries: applying.entries.filter((e) => e.conversationId !== conversationId) });

/** The title kept for a posting, cut to what a card shows. */
export function withTitle(applying: Applying, postingId: PostingId, title: string): Applying {
  const bytes = new TextEncoder().encode(title);
  let kept = title;
  if (bytes.length > TITLE_BYTES) kept = new TextDecoder().decode(bytes.slice(0, TITLE_BYTES)).replace(/�+$/, "");
  if (!isTitle(kept) || (Object.keys(applying.titles).length >= MAX_TITLES && !(postingId in applying.titles))) return applying;
  return { ...applying, titles: { ...applying.titles, [postingId]: kept } };
}

export function withoutTitle(applying: Applying, postingId: PostingId): Applying {
  if (!(postingId in applying.titles)) return applying;
  const titles = { ...applying.titles };
  delete titles[postingId];
  return { ...applying, titles };
}
