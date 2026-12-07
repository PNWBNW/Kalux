// The directory of business listings, apart from the screen: reading a page of listings from the
// chain's indexes, keeping the pages read so far, and what the directory shows of them.
//
// Reads go through @kalux/chain's listings readers only: the whole directory (`board_count`,
// `board_at`), one field of work (`field_count`, `field_at`) or one business account
// (`business_count`, `business_at`), newest first, a page at a time. One listing that cannot be
// read, or a listed one whose words this app could not have written, is a gap at its place, never a
// blank page. The status is looked at before the words, so a withdrawn or removed listing is left out
// whatever its words are. What the directory leaves out, and why:
//
//   removed    never shown, never counted (the program's admin took it down), even when its words
//              do not read
//   withdrawn  left out, counted (its business took it down), even when its words do not read
//   name       a listing whose business name is no longer held by the account that published it
//              in the listing's field of work, or could not be checked: hidden unless the person
//              asks, counted, and marked when shown
//   kept back  a listing whose business name reads like a name this app keeps back (the setup
//              check, ../account/chain_names.ts), unless the account the admin kept it for holds
//              it: left out, counted, never shown in the directory (D14). Its own page marks it.

import {
  type ChainContext,
  type ChainListing,
  type GapReason,
  LISTINGS_PROGRAM,
  type ListingKey,
  type NameCheck,
  type Page,
  type PageFailure,
  type ReaderFailure,
  isAddress,
  isListingId,
  programTable,
  readBusinessListings,
  readFieldListings,
  readListing,
  readListingBoardPage,
} from "@kalux/chain";
import type { ListingBody } from "@kalux/core";
import { readListingText } from "./listing_text";
import { checkChainName, checkChainNames, trustOf } from "../account/chain_names";

/** Listings read a page at a time. */
export const PAGE_SIZE = 12;

/** Listings read at once inside a page. */
const CONCURRENCY = 4;

/** Whether the listings program is in the program table this context reads by. Until it is, nothing is read. */
export function listingsLive(context: ChainContext): boolean {
  const table = context.table ?? programTable(context.explorer.network);
  return table[LISTINGS_PROGRAM].present;
}

// Reading

/** Why a read ended without an answer. `retryAfterMs` and `status` come from the explorer client when it had them. */
export type Failure = { readonly reason: string; readonly problem?: string; readonly retryAfterMs?: number; readonly status?: number };

export type Outcome<T> =
  | { readonly kind: "ok"; readonly value: T }
  /** The listings program is not in the table: nothing was read. */
  | { readonly kind: "not_live" }
  /** The read was stopped (the person moved on): nothing to show. */
  | { readonly kind: "aborted" }
  | { readonly kind: "failed"; readonly failure: Failure };

export function failureOf(f: ReaderFailure | PageFailure): Outcome<never> {
  if (f.reason === "aborted") return { kind: "aborted" };
  if (f.reason === "not_deployed") return { kind: "not_live" };
  const out: { reason: string; problem?: string; retryAfterMs?: number; status?: number } = { reason: f.reason };
  if ("problem" in f && typeof f.problem === "string") out.problem = f.problem;
  if ("retryAfterMs" in f && typeof f.retryAfterMs === "number") out.retryAfterMs = f.retryAfterMs;
  if ("status" in f && typeof f.status === "number") out.status = f.status;
  return { kind: "failed", failure: out };
}

/** A listing that was read, with its words decoded. */
export type ReadListing = { readonly listing: ChainListing; readonly text: ListingBody };

/** A listing as a list keeps it: `text` null when its words do not read, so its status still decides what is shown. */
export type ReadEntry = { readonly listing: ChainListing; readonly text: ListingBody | null };

export type ListEntry =
  | { readonly kind: "listing"; readonly index: number; readonly item: ReadEntry }
  | { readonly kind: "gap"; readonly index: number; readonly reason: GapReason; readonly failure?: string };

/** The pages of one list read so far: newest first, each index once. */
export type ListingList = {
  /** How many listings the list had when its first page was read. */
  readonly total: number;
  readonly entries: readonly ListEntry[];
  /** Where the next, older page starts, or null when the oldest has been read. */
  readonly next: number | null;
  /** The chain's height when the first page was read: every "how long ago" on the list is seen from it. */
  readonly height: number;
};

/** Which list to read: the whole directory, one field of work (its code, 1 to 255), or one business account's own listings. */
export type ListKind = { readonly kind: "all" } | { readonly kind: "field"; readonly field: number } | { readonly kind: "business"; readonly account: string };

/** The key a list is kept under in this tab's memory. */
export const listKey = (which: ListKind | null): string =>
  which === null ? "" : which.kind === "all" ? "listings:all" : which.kind === "field" ? `listings:field:${which.field}` : `listings:business:${which.account}`;

/** A page added to the list: entries by index, so a page read twice is kept once, newest first. Words that do not decode are kept as null, with the listing's status. */
export async function addPage(list: ListingList | null, page: Page<ChainListing>, height: number): Promise<ListingList> {
  const byIndex = new Map<number, ListEntry>();
  for (const e of list?.entries ?? []) byIndex.set(e.index, e);
  for (const e of page.entries) {
    if (e.kind === "gap") {
      byIndex.set(e.index, { kind: "gap", index: e.index, reason: e.reason, ...(e.failure ? { failure: e.failure.reason } : {}) });
      continue;
    }
    const text = await readListingText(e.item.body);
    byIndex.set(e.index, { kind: "listing", index: e.index, item: { listing: e.item, text: text.ok ? text.text : null } });
  }
  const entries = [...byIndex.values()].sort((a, b) => b.index - a.index);
  return { total: list?.total ?? page.total, entries, next: page.next, height: list?.height ?? height };
}

/** How many of the list's listings have been read: from the newest down to where the next page starts. */
export const readSoFar = (list: ListingList): number => list.total - (list.next ?? 0);

/**
 * The next page of a list: the first when `list` is null. The chain's height is read once, with the
 * first page. Abort `signal` to stop it: the answer is then `aborted`, and nothing read is lost.
 */
export async function nextPage(context: ChainContext, which: ListKind, list: ListingList | null, signal?: AbortSignal): Promise<Outcome<ListingList>> {
  if (!listingsLive(context)) return { kind: "not_live" };
  if (list !== null && list.next === null) return { kind: "ok", value: list };
  let height = list?.height;
  if (height === undefined) {
    const h = await context.explorer.latestHeight(signal ? { signal } : {});
    if (!h.ok) return failureOf(h);
    height = h.value;
  }
  const options = { size: PAGE_SIZE, concurrency: CONCURRENCY, ...(list?.next != null ? { before: list.next } : {}), ...(signal ? { signal } : {}) };
  const page =
    which.kind === "all"
      ? await readListingBoardPage(context, options)
      : which.kind === "field"
        ? await readFieldListings(context, which.field, options)
        : await readBusinessListings(context, which.account, options);
  if (signal?.aborted) return { kind: "aborted" };
  if (!page.ok) return failureOf(page);
  // Every refused business name on the page: whether the account it was kept for holds it.
  // A first page (and reading the list again) asks afresh, so an exemption the admin has since
  // ended with `unreserve` does not outlive it in this tab.
  const pairs = page.value.entries.flatMap((e) => (e.kind === "item" ? [{ name: e.item.business, account: e.item.key.poster }] : []));
  await checkChainNames(context, pairs, { ...(signal ? { signal } : {}), fresh: list === null });
  if (signal?.aborted) return { kind: "aborted" };
  return { kind: "ok", value: await addPage(list, page.value, height) };
}

// What the directory shows

export type Row =
  | { readonly kind: "listing"; readonly index: number; readonly item: ReadListing; readonly name: NameCheck }
  | { readonly kind: "gap"; readonly index: number; readonly reason: GapReason; readonly failure?: string };

export type DirectoryView = {
  readonly rows: readonly Row[];
  /** Listings shown. */
  readonly shown: number;
  /** Listed listings whose business name is not held by their publisher in their field (or not checked), hidden. */
  readonly hiddenByName: number;
  /** Of those, how many are shown because the person asked. */
  readonly shownByName: number;
  /** Listed listings under a business name this app keeps back: never shown here. */
  readonly keptBack: number;
  /** Listings read that their business withdrew. */
  readonly withdrawn: number;
  /** Listings that could not be read, or listed ones whose words do not read. */
  readonly gaps: number;
};

const gapRow = (e: Extract<ListEntry, { kind: "gap" }>): Row => ({ kind: "gap", index: e.index, reason: e.reason, ...(e.failure ? { failure: e.failure } : {}) });

/** What the directory shows of the listings read so far. */
export function directoryView(list: ListingList, showNameNotHeld: boolean): DirectoryView {
  const rows: Row[] = [];
  let shown = 0;
  let hiddenByName = 0;
  let shownByName = 0;
  let keptBack = 0;
  let withdrawn = 0;
  let gaps = 0;
  for (const e of list.entries) {
    if (e.kind === "gap") {
      gaps++;
      rows.push(gapRow(e));
      continue;
    }
    const l = e.item.listing;
    if (l.stored === "removed") continue;
    if (l.stored === "withdrawn") {
      withdrawn++;
      continue;
    }
    const text = e.item.text;
    if (text === null) {
      gaps++;
      rows.push({ kind: "gap", index: e.index, reason: "bad_item" });
      continue;
    }
    if (trustOf(l.business, l.key.poster) === "refused") {
      keptBack++;
      continue;
    }
    if (l.businessName !== "held") {
      if (!showNameNotHeld) {
        hiddenByName++;
        continue;
      }
      shownByName++;
    }
    shown++;
    rows.push({ kind: "listing", index: e.index, item: { listing: l, text }, name: l.businessName });
  }
  return { rows, shown, hiddenByName, shownByName, keptBack, withdrawn, gaps };
}

/**
 * A business's own list: every listing it published, whatever its status, and the gaps. A listed
 * one whose words do not read is a gap; a withdrawn or removed one whose words do not read is left
 * out, as there is nothing to show of it and nothing left to do with it.
 */
export function ownRows(list: ListingList): Row[] {
  return list.entries.flatMap((e): Row[] => {
    if (e.kind === "gap") return [gapRow(e)];
    const { listing, text } = e.item;
    if (text === null) return listing.stored === "listed" ? [{ kind: "gap", index: e.index, reason: "bad_item" }] : [];
    return [{ kind: "listing", index: e.index, item: { listing, text }, name: listing.businessName }];
  });
}

/** The first row read after `before`, where the last page stopped: where focus goes after "Load more". */
export function firstNewRow(rows: readonly Row[], before: number): Row | null {
  return rows.find((r) => r.index < before) ?? null;
}

// One listing's address

const DECIMAL = /^[1-9][0-9]{0,75}$/;

/** A listing id as the address writes it: decimal, as the program stores it. */
export const listingIdText = (id: bigint): string => id.toString(10);

export type ListingQuery =
  | { readonly ok: true; readonly poster: string; readonly id: bigint }
  | { readonly ok: false; readonly problem: "missing" | "bad_poster" | "bad_id" };

/** The poster and id a listing page's address names after "#", checked before anything is read. */
export function parseListingQuery(params: { get(name: string): string | null } | null): ListingQuery {
  const poster = params?.get("poster") ?? null;
  const id = params?.get("id") ?? null;
  if (poster === null || id === null || poster === "" || id === "") return { ok: false, problem: "missing" };
  if (!isAddress(poster)) return { ok: false, problem: "bad_poster" };
  if (!DECIMAL.test(id)) return { ok: false, problem: "bad_id" };
  const n = BigInt(id);
  return isListingId(n) ? { ok: true, poster, id: n } : { ok: false, problem: "bad_id" };
}

export type OneListing = { readonly item: ReadListing | null | "removed" | "bad"; readonly height: number };

/**
 * One listing by its checked address, with the chain's height now; `item` null when the network
 * holds none, "removed" when the program's admin removed it (its words are never decoded), "bad"
 * when its words do not read.
 */
export async function readOne(context: ChainContext, key: ListingKey, signal?: AbortSignal): Promise<Outcome<OneListing>> {
  if (!listingsLive(context)) return { kind: "not_live" };
  const options = signal ? { signal } : {};
  const [h, read] = await Promise.all([context.explorer.latestHeight(options), readListing(context, key.poster, key.id, options)]);
  if (signal?.aborted) return { kind: "aborted" };
  if (!h.ok) return failureOf(h);
  // A listed listing whose stored body packing could not have made: its words do not read.
  if (!read.ok && read.reason === "bad_value") return { kind: "ok", value: { item: "bad", height: h.value } };
  if (!read.ok) return failureOf(read);
  if (read.value === null) return { kind: "ok", value: { item: null, height: h.value } };
  if (read.value.stored === "removed") return { kind: "ok", value: { item: "removed", height: h.value } };
  await checkChainName(context, read.value.business, read.value.key.poster, options);
  if (signal?.aborted) return { kind: "aborted" };
  const text = await readListingText(read.value.body);
  return { kind: "ok", value: text.ok ? { item: { listing: read.value, text: text.text }, height: h.value } : { item: "bad", height: h.value } };
}
