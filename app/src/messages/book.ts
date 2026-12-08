// What this account keeps about its conversations, read from the vault and written back: the
// collections core describes (`keys`, `conversations`, `conversation.<id>`, the pages of older
// messages) and this app's own two: the outbox and what it keeps about hellos (seen.ts).
// Everything here runs inside one vault transaction, so a read and the write that follows it
// cannot be split by another tab's write.
//
// The working copy is immutable: a change makes new values, and only collections whose value
// changed are written. A conversation or the keys collection that does not read is never written
// over: the keys stop everything (nothing can be sealed or opened without them), a damaged
// conversation is left out and reported.

import {
  type Conversation,
  type ConversationIndex,
  type ConversationLine,
  type Keys,
  type LocalId,
  MAX_CONVERSATIONS,
  MAX_PAGES,
  MAX_TOTAL_PAGES,
  type StoredMessage,
  conversationCollection,
  conversationPageCollection,
  emptyKeys,
  pageOut,
  readCollection,
} from "@kalux/core";
import { VaultError, type VaultTransaction } from "@kalux/vault";
import { EMPTY_OUTBOX, OUTBOX_COLLECTION, type Outbox, parseOutbox } from "./outbox";
import { EMPTY_SEEN, SEEN_COLLECTION, type Seen, parseSeen } from "./seen";

export const KEYS_COLLECTION = "keys";
export const INDEX_COLLECTION = "conversations";

export type Book = {
  readonly keys: Keys;
  readonly index: ConversationIndex;
  readonly conversations: ReadonlyMap<LocalId, Conversation>;
  readonly outbox: Outbox;
  readonly seen: Seen;
  /** Conversations named by the index whose collection did not read. Never written over. */
  readonly damaged: readonly LocalId[];
};

export type BookRead = { readonly ok: true; readonly book: Book } | { readonly ok: false; readonly reason: "keys_damaged" | "index_damaged" | "outbox_damaged" | "seen_damaged" };

/**
 * Whether an error from a vault read is a stored row that will not open: a ciphertext that does
 * not authenticate (DAMAGED) or an older one put back (ROLLED_BACK). Such a row costs its own
 * collection only. Every other error (locked, missing, busy, timed out) is not one.
 */
export const isUnreadableRow = (error: unknown): boolean => error instanceof VaultError && (error.code === "DAMAGED" || error.code === "ROLLED_BACK");

/** Reads every conversation this account keeps. Missing collections read as empty. */
export async function readBook(tx: Pick<VaultTransaction, "read">): Promise<BookRead> {
  const rawKeys = await tx.read(KEYS_COLLECTION);
  let keys = emptyKeys();
  if (rawKeys !== undefined) {
    const read = readCollection(KEYS_COLLECTION, rawKeys);
    if (!read.ok || read.value.kind !== "keys") return { ok: false, reason: "keys_damaged" };
    keys = read.value.value;
  }
  const rawIndex = await tx.read(INDEX_COLLECTION);
  let index: ConversationIndex = { v: 1, entries: [] };
  if (rawIndex !== undefined) {
    const read = readCollection(INDEX_COLLECTION, rawIndex);
    if (!read.ok || read.value.kind !== "conversations") return { ok: false, reason: "index_damaged" };
    index = read.value.value;
  }
  const outbox = parseOutbox(await tx.read(OUTBOX_COLLECTION));
  if (outbox === null) return { ok: false, reason: "outbox_damaged" };
  const seen = parseSeen(await tx.read(SEEN_COLLECTION));
  if (seen === null) return { ok: false, reason: "seen_damaged" };
  const conversations = new Map<LocalId, Conversation>();
  const damaged: LocalId[] = [];
  for (const line of index.entries) {
    const name = conversationCollection(line.id);
    let raw: unknown;
    try {
      raw = await tx.read(name);
    } catch (error) {
      // A row that will not open costs this conversation only; any other error still stops the read.
      if (!isUnreadableRow(error)) throw error;
      damaged.push(line.id);
      continue;
    }
    const read = raw === undefined ? null : readCollection(name, raw);
    if (read && read.ok && read.value.kind === "conversation") conversations.set(line.id, read.value.value);
    else damaged.push(line.id);
  }
  return { ok: true, book: { keys, index, conversations, outbox, seen, damaged } };
}

/** The time a conversation last changed: its newest message, or `fallback` when it has none. */
export const lastAtOf = (c: Conversation, fallback: number): number => c.messages.reduce((t, m) => Math.max(t, m.at), fallback);

/** The index line for a conversation, keeping the unread count of the line before and adding `newUnread`. */
export function lineFor(c: Conversation, before: ConversationLine | undefined, newUnread: number, now: number): ConversationLine {
  return {
    id: c.id,
    them: { name: c.them.name, address: c.them.address },
    postingId: c.application?.postingId ?? null,
    hello: c.hello.status,
    lastAt: lastAtOf(c, before?.lastAt ?? now),
    unread: (before?.unread ?? 0) + newUnread,
  };
}

/** The book with one conversation put in (or replaced), its index line kept up. */
export function putConversation(book: Book, c: Conversation, newUnread: number, now: number): Book {
  const before = book.index.entries.find((e) => e.id === c.id);
  const line = lineFor(c, before, newUnread, now);
  const entries = before ? book.index.entries.map((e) => (e.id === c.id ? line : e)) : [...book.index.entries, line];
  const conversations = new Map(book.conversations);
  conversations.set(c.id, c);
  return { ...book, conversations, index: { v: 1, entries } };
}

/** Whether another conversation fits in the index. */
export const hasRoom = (book: Book): boolean => book.index.entries.length < MAX_CONVERSATIONS;

export function markRead(book: Book, id: LocalId): Book {
  if (!book.index.entries.some((e) => e.id === id && e.unread > 0)) return book;
  return { ...book, index: { v: 1, entries: book.index.entries.map((e) => (e.id === id ? { ...e, unread: 0 } : e)) } };
}

/** A conversation moved to a page of older messages, to be written beside the book. */
export type PendingPage = { readonly conversationId: LocalId; readonly messages: readonly StoredMessage[] };

/** Splits a full conversation (core's `pageOut`); the page is written with the book. */
export function pageOutOf(book: Book, c: Conversation, now: number): { book: Book; page: PendingPage } | null {
  const split = pageOut(c);
  if (!split) return null;
  return { book: putConversation(book, split.conversation, 0, now), page: { conversationId: c.id, messages: split.page } };
}

const PAGE_NAME = /^conversation\.([0-9a-f]{32})\.(\d+)$/;

/** This app's own collections, which core's count of the vault's room does not include ("applying" is the applications', app/src/apply; "posting_sends" the postings', app/src/post; "job_offer_sends" the job offers', app/src/reviews; "review_sends" the reviews', app/src/reviews; "credential_sends" the credentials', app/src/credentials; "mark_asks" and "mark_accepts" the marks', app/src/marks; "opportunity_sends", "opportunity_responding", "opportunity_received" and "opportunity_private" the opportunities', app/src/opportunities; "requests" the requests', app/src/requests; "listing_sends" a listing on its way, app/src/directory; "send_leases" the send locks without Web Locks, app/src/locks). own_collections.test.ts fails on one left out. */
export const OWN_COLLECTIONS = [OUTBOX_COLLECTION, SEEN_COLLECTION, "applying", "posting_sends", "job_offer_sends", "review_sends", "credential_sends", "mark_asks", "mark_accepts", "opportunity_sends", "opportunity_responding", "requests", "send_leases", "mark_evidence", "opportunity_received", "opportunity_private", "listing_sends"] as const;

/**
 * Writes what changed between `before` and `after`, and the pages split off. A page is kept
 * under the conversation's next page number. When that conversation already has MAX_PAGES pages,
 * or the account has MAX_TOTAL_PAGES, the page is not kept: its 200 messages are given up (see
 * README, Limits).
 */
export function writeBook(tx: Pick<VaultTransaction, "write" | "list">, before: Book, after: Book, pages: readonly PendingPage[] = []): { pagesDropped: number } {
  if (after.keys !== before.keys) tx.write(KEYS_COLLECTION, after.keys);
  if (after.index !== before.index) tx.write(INDEX_COLLECTION, after.index);
  if (after.outbox !== before.outbox) tx.write(OUTBOX_COLLECTION, after.outbox);
  if (after.seen !== before.seen) tx.write(SEEN_COLLECTION, after.seen);
  for (const [id, c] of after.conversations) {
    if (before.conversations.get(id) !== c && !before.damaged.includes(id)) tx.write(conversationCollection(id), c);
  }
  let pagesDropped = 0;
  if (pages.length > 0) {
    const names = tx.list();
    const pageNames = names.filter((n) => PAGE_NAME.test(n));
    let total = pageNames.length;
    for (const page of pages) {
      const mine = names.filter((n) => n.startsWith(`${conversationCollection(page.conversationId)}.`));
      const n = mine.length;
      if (n >= MAX_PAGES || total >= MAX_TOTAL_PAGES - OWN_COLLECTIONS.length) {
        pagesDropped++;
        continue;
      }
      const name = conversationPageCollection(page.conversationId, n);
      tx.write(name, { v: 1, conversationId: page.conversationId, page: n, messages: page.messages });
      names.push(name);
      total++;
    }
  }
  return { pagesDropped };
}

export const EMPTY_BOOK: Book = { keys: emptyKeys(), index: { v: 1, entries: [] }, conversations: new Map(), outbox: EMPTY_OUTBOX, seen: EMPTY_SEEN, damaged: [] };
