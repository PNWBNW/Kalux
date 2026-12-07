// The opportunities board, apart from the screen: reading it from the chain a page at a time,
// newest first, keeping the pages read, and what the board shows of them. Reads go through chain's
// opportunities readers only (`readOpportunityBoardPage` for every opportunity,
// `readFieldOpportunities` for one field). The view of a field merges that field's index with field
// 0's ("open to any field") by when each was posted, newest first, so a business sees everything
// open to it; field 0 alone shows only those open to any field.
//
// One opportunity that cannot be read, or whose words or facts this app could not have written, is
// a gap at its place, never a blank board. What the board leaves out, and why:
//
//   removed    never shown, never counted: the program's administrator took it down, or this app's
//              hide list names it or its business name (./hide_list.ts, PLAN decision 4)
//   closed     left out, counted
//   expired    left out, counted (from its end height on)
//   name       its business name is no longer held by the account that posted it, or could not be
//              checked: hidden unless the person asks, counted, and marked when shown
//   kept back  its business name reads like a name this app keeps back (../account/chain_names.ts),
//              unless the account the admin kept it for holds it: left out, counted (D14)

import {
  type ChainContext,
  type ChainOpportunity,
  type FieldCursor,
  type GapReason,
  NAMES_PROGRAM,
  OPPORTUNITIES_PROGRAM,
  type PageEntry,
  fieldToPostingId,
  opportunityStatusAt,
  programTable,
  readFieldOpportunities,
  readOpportunityBoardPage,
} from "@kalux/chain";
import { FIELDS_OF_WORK, type Opportunity, opportunityFieldCode } from "@kalux/core";
import { checkChainNames, trustOf } from "../account/chain_names";
import { HIDE_LIST, type HideList, isHidden } from "./hide_list";
import { opportunityOf } from "./service";

/** Opportunities read a page at a time. */
export const BOARD_PAGE = 12;
const CONCURRENCY = 4;

/** Which board: every opportunity, or the view of one field (0: only those open to any field). */
export type BoardWhich = { readonly kind: "all" } | { readonly kind: "field"; readonly field: number };

export const ALL: BoardWhich = Object.freeze({ kind: "all" });

/** The view of a field of work by its key ("none" is the view of field 0 alone). Null for a key core does not know. */
export function fieldView(key: string): BoardWhich | null {
  if (!FIELDS_OF_WORK.isKey(key)) return null;
  return { kind: "field", field: opportunityFieldCode(key) };
}

/** Whether the opportunities program and the names program it checks are both in the table. */
export function boardLive(chain: ChainContext): boolean {
  const table = chain.table ?? programTable(chain.explorer.network);
  return table[OPPORTUNITIES_PROGRAM].present && table[NAMES_PROGRAM].present;
}

export type BoardEntry =
  | { readonly kind: "item"; readonly key: string; readonly opportunity: ChainOpportunity; readonly read: Opportunity }
  | { readonly kind: "gap"; readonly key: string; readonly reason: GapReason | "unreadable" };

export type BoardList = {
  readonly which: BoardWhich;
  /** How many opportunities the lists read had ever had, at the first page. */
  readonly total: number;
  /** Newest first, each once. */
  readonly entries: readonly BoardEntry[];
  /** Where the next, older page starts, or null when everything has been read. */
  readonly next: number | FieldCursor | null;
  /** The height every status was worked out at: the chain's height at the first page. */
  readonly height: number;
};

export type Failure = { readonly reason: string };

export type Outcome<T> =
  | { readonly kind: "ok"; readonly value: T }
  | { readonly kind: "not_live" }
  | { readonly kind: "aborted" }
  | { readonly kind: "failed"; readonly failure: Failure };

const failed = (reason: string): Outcome<never> => (reason === "aborted" ? { kind: "aborted" } : reason === "not_deployed" ? { kind: "not_live" } : { kind: "failed", failure: { reason } });

/** The status an opportunity shows here: the chain's, with the hide list read as removed. */
export function shownStatus(o: ChainOpportunity, hide: HideList): ChainOpportunity["status"] {
  const hidden = isHidden(hide, o.key.poster, fieldToPostingId(o.key.id), o.business);
  return opportunityStatusAt(o.stored, o.expiresAt, o.height, hidden);
}

async function entryOf(key: string, e: PageEntry<ChainOpportunity>, hide: HideList): Promise<BoardEntry> {
  if (e.kind === "gap") return { kind: "gap", key, reason: e.reason };
  const read = await opportunityOf(e.item).catch(() => null);
  // An id this app never makes, or words and facts it could not have written: a gap at its place.
  if (read === null || fieldToPostingId(e.item.key.id) === null) return { kind: "gap", key, reason: "unreadable" };
  return { kind: "item", key, opportunity: { ...e.item, status: shownStatus(e.item, hide) }, read };
}

export type ReadOptions = { readonly signal?: AbortSignal; readonly hide?: HideList };

/**
 * The next page of a board: the first when `list` is null. The chain's height is read with the first
 * page and every later page works its statuses out at that same height.
 */
export async function readBoard(chain: ChainContext, which: BoardWhich, list: BoardList | null, options: ReadOptions = {}): Promise<Outcome<BoardList>> {
  if (!boardLive(chain)) return { kind: "not_live" };
  if (list !== null && list.next === null) return { kind: "ok", value: list };
  const hide = options.hide ?? HIDE_LIST;
  const signal = options.signal;
  let height = list?.height;
  if (height === undefined) {
    const h = await chain.explorer.latestHeight(signal ? { signal } : {});
    if (!h.ok) return failed(h.reason);
    height = h.value;
  }
  const base = { size: BOARD_PAGE, concurrency: CONCURRENCY, height, ...(signal ? { signal } : {}) };
  let entries: BoardEntry[];
  let next: BoardList["next"];
  let total: number;
  if (which.kind === "all") {
    const before = typeof list?.next === "number" ? list.next : undefined;
    const page = await readOpportunityBoardPage(chain, { ...base, ...(before !== undefined ? { before } : {}) });
    if (signal?.aborted) return { kind: "aborted" };
    if (!page.ok) return failed(page.reason);
    entries = await Promise.all(page.value.entries.map((e) => entryOf(`all:${e.index}`, e, hide)));
    next = page.value.next;
    total = page.value.total;
  } else {
    const before = list?.next !== null && typeof list?.next === "object" ? list.next : undefined;
    const page = await readFieldOpportunities(chain, which.field, { ...base, ...(before ? { before } : {}) });
    if (signal?.aborted) return { kind: "aborted" };
    if (!page.ok) return failed(page.reason);
    entries = await Promise.all(page.value.entries.map((e) => entryOf(`${e.from}:${e.entry.index}`, e.entry, hide)));
    next = page.value.next;
    total = (page.value.totals.field ?? 0) + (page.value.totals.any ?? 0);
  }
  // Every business name that reads like one this app keeps back: whether the account it was kept for holds it.
  const pairs = entries.flatMap((e) => (e.kind === "item" ? [{ name: e.opportunity.business, account: e.opportunity.key.poster }] : []));
  await checkChainNames(chain, pairs, { ...(signal ? { signal } : {}), fresh: list === null });
  if (signal?.aborted) return { kind: "aborted" };
  const seen = new Set(list?.entries.map((e) => e.key) ?? []);
  return {
    kind: "ok",
    value: { which, total: list?.total ?? total, entries: [...(list?.entries ?? []), ...entries.filter((e) => !seen.has(e.key))], next, height: list?.height ?? height },
  };
}

export type BoardRow =
  | { readonly kind: "item"; readonly key: string; readonly opportunity: ChainOpportunity; readonly read: Opportunity }
  | { readonly kind: "gap"; readonly key: string };

export type BoardView = {
  readonly rows: readonly BoardRow[];
  /** Open opportunities shown. */
  readonly shown: number;
  /** Closed or expired ones read and left out. */
  readonly ended: number;
  /** Open ones whose business name is not held by their poster, or could not be checked: hidden unless asked for. */
  readonly hiddenByName: number;
  /** Of those, how many are shown because the person asked. */
  readonly shownByName: number;
  /** Open ones under a name this app keeps back: never shown here. */
  readonly keptBack: number;
  /** Places that could not be read. */
  readonly gaps: number;
};

/** What the board shows of the opportunities read so far. */
export function boardView(list: BoardList, showNameNotHeld: boolean): BoardView {
  const rows: BoardRow[] = [];
  let shown = 0;
  let ended = 0;
  let hiddenByName = 0;
  let shownByName = 0;
  let keptBack = 0;
  let gaps = 0;
  for (const e of list.entries) {
    if (e.kind === "gap") {
      gaps++;
      rows.push({ kind: "gap", key: e.key });
      continue;
    }
    const o = e.opportunity;
    if (o.status === "removed") continue;
    if (o.status !== "open") {
      ended++;
      continue;
    }
    if (trustOf(o.business, o.key.poster) === "refused") {
      keptBack++;
      continue;
    }
    if (o.businessName !== "held") {
      if (!showNameNotHeld) {
        hiddenByName++;
        continue;
      }
      shownByName++;
    }
    shown++;
    rows.push({ kind: "item", key: e.key, opportunity: o, read: e.read });
  }
  return { rows, shown, ended, hiddenByName, shownByName, keptBack, gaps };
}

/** How many of the opportunities have been read so far (a field's view counts both its lists). */
export function readSoFar(list: BoardList): number {
  if (list.next === null) return list.total;
  if (typeof list.next === "number") return list.total - list.next;
  return list.total - list.next.field - list.next.any;
}
