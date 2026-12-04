// The lists read so far, kept in this tab's memory so that going back from a posting finds the
// board as it was left: every page read, and where the person had scrolled to. Nothing is written
// to storage (rule K-07): a reload, another tab or a closed tab starts again from the first page.
//
// A kept list is used for at most half an hour. After that every status on it is too old to show,
// since they were all worked out at the chain's height when its first page was read.

import type { ChainContext } from "@kalux/chain";
import type { PostingList } from "./board";

/** How long a kept list may be shown again. */
export const KEEP_FOR_MS = 30 * 60 * 1000;

type Kept = { readonly list: PostingList; readonly at: number; readonly scrollY: number | null };

// By the chain context the list was read through, so lists read on another network never mix.
const kept = new WeakMap<ChainContext, Map<string, Kept>>();

function lists(chain: ChainContext): Map<string, Kept> {
  let map = kept.get(chain);
  if (!map) {
    map = new Map();
    kept.set(chain, map);
  }
  return map;
}

/** The list kept for `key`, or null when there is none or it is too old (it is then dropped). */
export function keptList(chain: ChainContext, key: string, now: number = Date.now()): PostingList | null {
  const k = lists(chain).get(key);
  if (!k) return null;
  if (now - k.at >= KEEP_FOR_MS) {
    lists(chain).delete(key);
    return null;
  }
  return k.list;
}

/**
 * Keeps `list` for `key`. A list read on from the kept one keeps its first read's time, since its
 * statuses are still worked out at that height; a list started again gets a new time.
 */
export function keepList(chain: ChainContext, key: string, list: PostingList, now: number = Date.now()): void {
  const before = lists(chain).get(key);
  const same = before !== undefined && before.list.height === list.height && before.list.total === list.total;
  lists(chain).set(key, { list, at: same ? before.at : now, scrollY: same ? before.scrollY : null });
}

export function dropList(chain: ChainContext, key: string): void {
  lists(chain).delete(key);
}

/** Notes where the person had scrolled to, as they leave the list for a posting. */
export function keepScroll(chain: ChainContext, key: string, scrollY: number): void {
  const k = lists(chain).get(key);
  if (k) lists(chain).set(key, { ...k, scrollY });
}

/** Where to scroll back to, once: the note is cleared as it is read. */
export function takeScroll(chain: ChainContext, key: string): number | null {
  const k = lists(chain).get(key);
  if (!k || k.scrollY === null) return null;
  lists(chain).set(key, { ...k, scrollY: null });
  return k.scrollY;
}
