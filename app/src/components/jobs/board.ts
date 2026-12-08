// The job board's logic, apart from the screen: reading a page of postings from the chain, keeping
// the pages read so far, what the list shows of them, the filters, and the words for pay and time.
//
// Reads go through @kalux/chain's jobs readers only. One posting that cannot be read is a gap at
// its place, never a blank board. What the board leaves out, and why:
//
//   removed    never shown, never counted (the program's admin took it down)
//   closed     left out of the board, counted
//   expired    left out of the board, counted (from its end height on, exactly)
//   name       a posting whose business name is no longer held by the account that posted it, or
//              could not be checked: hidden unless the person asks, counted, and marked when shown
//   kept back  a posting whose business name reads like a name this app keeps back (the setup
//              check, ../../account/chain_names.ts), unless the account the admin kept it for holds
//              it: left out, counted, never shown on the board (D14). Its own page marks it.

import {
  BLOCKS_PER_DAY,
  type ChainContext,
  type ChainPosting,
  type GapReason,
  JOBS_PROGRAM,
  type Page,
  type PageFailure,
  type ReaderFailure,
  isAddress,
  programTable,
  readBoardPage,
  readBusinessPostings,
  readPosting,
} from "@kalux/chain";
import { type AmountCurrency, type FieldOfWork, type JobKind, PAY_TYPES, type PayRange, type PlaceType, type PostingId, formatAmount, parsePostingId } from "@kalux/core";
import { CURRENCY } from "./currency_copy";
import { untilWords } from "../when/days";
import { withPace } from "../when/days_copy";
import { checkChainName, checkChainNames, trustOf } from "../../account/chain_names";

/** Postings read a page at a time. */
export const PAGE_SIZE = 12;

/** Postings read at once inside a page. */
const CONCURRENCY = 4;

/** Seconds a block is taken to last when a height becomes a time: a day is 28,800 blocks. */
export const SECONDS_PER_BLOCK = 86_400 / BLOCKS_PER_DAY;
const BLOCKS_PER_HOUR = BLOCKS_PER_DAY / 24;

/** Whether the jobs program is in the program table this context reads by. Until it is, nothing is read. */
export function jobsLive(context: ChainContext): boolean {
  const table = context.table ?? programTable(context.explorer.network);
  return table[JOBS_PROGRAM].present;
}

// Reading

/** Why a read ended without an answer. `retryAfterMs` and `status` come from the explorer client when it had them. */
export type Failure = { readonly reason: string; readonly problem?: string; readonly retryAfterMs?: number; readonly status?: number };

export type Outcome<T> =
  | { readonly kind: "ok"; readonly value: T }
  /** The jobs program is not in the table: nothing was read. */
  | { readonly kind: "not_live" }
  /** The read was stopped (the person moved on): nothing to show. */
  | { readonly kind: "aborted" }
  | { readonly kind: "failed"; readonly failure: Failure };

/** A read's failure as the screen needs it. */
export function failureOf(f: ReaderFailure | PageFailure): Outcome<never> {
  if (f.reason === "aborted") return { kind: "aborted" };
  if (f.reason === "not_deployed") return { kind: "not_live" };
  const out: { reason: string; problem?: string; retryAfterMs?: number; status?: number } = { reason: f.reason };
  if ("problem" in f && typeof f.problem === "string") out.problem = f.problem;
  if ("retryAfterMs" in f && typeof f.retryAfterMs === "number") out.retryAfterMs = f.retryAfterMs;
  if ("status" in f && typeof f.status === "number") out.status = f.status;
  return { kind: "failed", failure: out };
}

export type ListEntry =
  | { readonly kind: "posting"; readonly index: number; readonly posting: ChainPosting }
  | { readonly kind: "gap"; readonly index: number; readonly reason: GapReason; readonly failure?: string };

/** The pages of one list read so far: newest first, each index once. */
export type PostingList = {
  /** How many postings the list had when its first page was read. */
  readonly total: number;
  readonly entries: readonly ListEntry[];
  /** Where the next, older page starts, or null when the oldest has been read. */
  readonly next: number | null;
  /** The height every status on the list was worked out at: the chain's height at the first page. */
  readonly height: number;
};

/** Which list to read: the whole board, or one account's own postings. */
export type ListKind = { readonly kind: "board" } | { readonly kind: "business"; readonly account: string };

/** A page added to the list: entries by index, so a page read twice is kept once, newest first. */
export function addPage(list: PostingList | null, page: Page<ChainPosting>, height: number): PostingList {
  const byIndex = new Map<number, ListEntry>();
  for (const e of list?.entries ?? []) byIndex.set(e.index, e);
  for (const e of page.entries) {
    byIndex.set(
      e.index,
      e.kind === "item"
        ? { kind: "posting", index: e.index, posting: e.item }
        : { kind: "gap", index: e.index, reason: e.reason, ...(e.failure ? { failure: e.failure.reason } : {}) },
    );
  }
  const entries = [...byIndex.values()].sort((a, b) => b.index - a.index);
  return { total: list?.total ?? page.total, entries, next: page.next, height: list?.height ?? height };
}

/** How many of the list's postings have been read: from the newest down to where the next page starts. */
export const readSoFar = (list: PostingList): number => list.total - (list.next ?? 0);

/**
 * The next page of a list: the first when `list` is null. The chain's height is read once, with
 * the first page, and every later page works its statuses out at that same height, so one list
 * never mixes two moments. Abort `signal` to stop it: the answer is then `aborted`, and nothing
 * already read is lost.
 */
export async function nextPage(context: ChainContext, which: ListKind, list: PostingList | null, signal?: AbortSignal): Promise<Outcome<PostingList>> {
  if (!jobsLive(context)) return { kind: "not_live" };
  if (list !== null && list.next === null) return { kind: "ok", value: list };
  let height = list?.height;
  if (height === undefined) {
    const h = await context.explorer.latestHeight(signal ? { signal } : {});
    if (!h.ok) return failureOf(h);
    height = h.value;
  }
  const options = { size: PAGE_SIZE, concurrency: CONCURRENCY, height, ...(list?.next != null ? { before: list.next } : {}), ...(signal ? { signal } : {}) };
  const page = which.kind === "board" ? await readBoardPage(context, options) : await readBusinessPostings(context, which.account, options);
  if (signal?.aborted) return { kind: "aborted" };
  if (!page.ok) return failureOf(page);
  // Every refused business name on the page: whether the account it was kept for holds it.
  // A first page (and reading the list again) asks afresh, so an exemption the admin has since
  // ended with `unreserve` does not outlive it in this tab.
  const pairs = page.value.entries.flatMap((e) => (e.kind === "item" ? [{ name: e.item.business, account: e.item.key.poster }] : []));
  await checkChainNames(context, pairs, { ...(signal ? { signal } : {}), fresh: list === null });
  if (signal?.aborted) return { kind: "aborted" };
  return { kind: "ok", value: addPage(list, page.value, height) };
}

// What the board shows

export type Filters = {
  readonly jobKind: JobKind | "";
  readonly placeType: PlaceType | "";
  readonly fieldOfWork: Exclude<FieldOfWork, "none"> | "";
  readonly payShown: boolean;
};

export const NO_FILTERS: Filters = Object.freeze({ jobKind: "", placeType: "", fieldOfWork: "", payShown: false });

export const isFiltered = (f: Filters): boolean => f.jobKind !== "" || f.placeType !== "" || f.fieldOfWork !== "" || f.payShown;

/** Whether a posting fits the filters. Gaps have no facts and are never filtered out. */
export function fits(p: ChainPosting, f: Filters): boolean {
  const facts = p.posting;
  if (f.jobKind !== "" && facts.jobKind !== f.jobKind) return false;
  if (f.placeType !== "" && facts.placeType !== f.placeType) return false;
  if (f.fieldOfWork !== "" && facts.fieldOfWork !== f.fieldOfWork) return false;
  if (f.payShown && facts.pay.type === "not-shown") return false;
  return true;
}

export type Row =
  | { readonly kind: "posting"; readonly index: number; readonly posting: ChainPosting; readonly name: "held" | "not_held" | "unchecked" }
  | { readonly kind: "gap"; readonly index: number; readonly reason: GapReason; readonly failure?: string };

export type BoardView = {
  /** What the list shows, newest first. */
  readonly rows: readonly Row[];
  /** Open postings shown. */
  readonly shown: number;
  /** Open postings that fit the filters but carry a business name not held by their poster (or not checked), and are hidden. */
  readonly hiddenByName: number;
  /** Of those, how many are shown because the person asked. */
  readonly shownByName: number;
  /** Open postings that fit the filters but carry a business name this app keeps back: never shown here. */
  readonly keptBack: number;
  /** Closed or expired postings read and left out. */
  readonly ended: number;
  /** Open postings read that the filters leave out. */
  readonly filteredOut: number;
  /** Postings that could not be read. */
  readonly gaps: number;
};

/** What the board shows of the postings read so far. */
export function boardView(list: PostingList, filters: Filters, showNameNotHeld: boolean): BoardView {
  const rows: Row[] = [];
  let shown = 0;
  let hiddenByName = 0;
  let shownByName = 0;
  let keptBack = 0;
  let ended = 0;
  let filteredOut = 0;
  let gaps = 0;
  for (const e of list.entries) {
    if (e.kind === "gap") {
      gaps++;
      rows.push({ kind: "gap", index: e.index, reason: e.reason, ...(e.failure ? { failure: e.failure } : {}) });
      continue;
    }
    const p = e.posting;
    if (p.status === "removed") continue;
    if (p.status !== "open") {
      ended++;
      continue;
    }
    if (!fits(p, filters)) {
      filteredOut++;
      continue;
    }
    if (trustOf(p.business, p.key.poster) === "refused") {
      keptBack++;
      continue;
    }
    if (p.businessName !== "held") {
      if (!showNameNotHeld) {
        hiddenByName++;
        continue;
      }
      shownByName++;
    }
    shown++;
    rows.push({ kind: "posting", index: e.index, posting: p, name: p.businessName });
  }
  return { rows, shown, hiddenByName: showNameNotHeld ? 0 : hiddenByName, shownByName, keptBack, ended, filteredOut, gaps };
}

/**
 * Whether nothing on the board is shown because every posting read so far has ended or was removed.
 * Not when an open posting was left out for its name (each of those has its own line), and not
 * when the filters are on.
 */
export const noneOpen = (list: PostingList, view: BoardView, filters: Filters): boolean =>
  list.total > 0 && view.rows.length === 0 && view.keptBack === 0 && view.hiddenByName === 0 && !isFiltered(filters);

/** The first row read after `before`, the index the last page stopped at: where the person goes after "Load more". Null when none of them is shown. */
export function firstNewRow(rows: readonly Row[], before: number): Row | null {
  return rows.find((r) => r.index < before) ?? null;
}

/** A business's own list: every posting it made, whatever its status, and the gaps. */
export function ownView(list: PostingList): Row[] {
  return list.entries.map((e) => (e.kind === "gap" ? { kind: "gap", index: e.index, reason: e.reason, ...(e.failure ? { failure: e.failure } : {}) } : { kind: "posting", index: e.index, posting: e.posting, name: e.posting.businessName }));
}

// Words for pay and time

/** An amount in cents as dollars: whole dollars without cents, "$1,250" or "$25.50" (core's `formatAmount`). */
export function formatCents(cents: number): string {
  return formatAmount("usd", cents);
}

/**
 * The pay a posting shows, with core's label for how it is given and the currency's name
 * ("$25 to $35 an hour, in US dollars"), or null when it shows none.
 */
export function payText(pay: PayRange): string | null {
  if (pay.type === "not-shown" || pay.currency === "none") return null;
  const label = PAY_TYPES.byKey(pay.type)?.label ?? "";
  const per = label.charAt(0).toLowerCase() + label.slice(1);
  const money = (units: number) => formatAmount(pay.currency as AmountCurrency, units);
  const amount =
    pay.minCents === pay.maxCents ? `${money(pay.maxCents)} ${per}` : pay.minCents === 0 ? `Up to ${money(pay.maxCents)} ${per}` : `${money(pay.minCents)} to ${money(pay.maxCents)} ${per}`;
  return CURRENCY.withCurrency(amount, pay.currency);
}

/** A number of blocks as a rough length of time, at about 3 seconds a block. */
export function roughly(blocks: number): string {
  if (blocks < BLOCKS_PER_HOUR) return "less than an hour";
  if (blocks < BLOCKS_PER_DAY) {
    const hours = Math.round(blocks / BLOCKS_PER_HOUR);
    return hours === 1 ? "about an hour" : `about ${hours} hours`;
  }
  const days = Math.round(blocks / BLOCKS_PER_DAY);
  return days === 1 ? "about a day" : `about ${days} days`;
}

/** How long ago a height was, seen from `height`. */
export const ago = (at: number, height: number): string => (at >= height ? "just now" : `${roughly(height - at)} ago`);

/**
 * When a posting (or an opportunity) ends, seen from `height`: at the chain's measured pace when
 * it is known (`pace`, seconds a block), or else in days of 28,800 blocks, with the pace measured
 * on testnet (days_copy.ts). Never 28,800 blocks taken for 24 hours.
 */
export function endsIn(expiresAt: number, height: number, pace: number | null): string {
  if (expiresAt <= height) return "ended";
  const until = untilWords(expiresAt - height, pace);
  return withPace(until, `in ${until.words}`);
}

// One posting's address

export type PostingQuery =
  | { readonly ok: true; readonly poster: string; readonly id: PostingId }
  | { readonly ok: false; readonly problem: "missing" | "bad_poster" | "bad_id" };

/** The poster and id a posting page's address names after "#", checked before anything is read. */
export function parsePostingQuery(params: { get(name: string): string | null } | null): PostingQuery {
  const poster = params?.get("poster") ?? null;
  const id = params?.get("id") ?? null;
  if (poster === null || id === null || poster === "" || id === "") return { ok: false, problem: "missing" };
  if (!isAddress(poster)) return { ok: false, problem: "bad_poster" };
  const parsed = parsePostingId(id);
  if (!parsed.ok) return { ok: false, problem: "bad_id" };
  return { ok: true, poster, id: parsed.value };
}

/**
 * One posting by its checked address, at the chain's height now; null when the network holds no
 * such posting. Abort `signal` to stop it.
 */
export async function readOne(context: ChainContext, poster: string, id: PostingId, signal?: AbortSignal): Promise<Outcome<ChainPosting | null>> {
  if (!jobsLive(context)) return { kind: "not_live" };
  const read = await readPosting(context, poster, id, signal ? { signal } : {});
  if (signal?.aborted) return { kind: "aborted" };
  if (!read.ok) return failureOf(read);
  if (read.value !== null) await checkChainName(context, read.value.business, read.value.key.poster, signal ? { signal } : {});
  if (signal?.aborted) return { kind: "aborted" };
  return { kind: "ok", value: read.value };
}
