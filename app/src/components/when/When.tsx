"use client";

import type { ChainContext } from "@kalux/chain";
import { type ReactNode, createContext, useContext, useEffect, useSyncExternalStore } from "react";
import { useAccountIfAny } from "../app/session";
import { type BlockTimes, blockTimesFor } from "./block_times";
import { WHEN } from "./copy";
import { type Until, untilWords } from "./days";
import { type BlockTimeOf, ESTIMATE, agoWords, dateWords, isoOf, sinceWords } from "./when";

// The block times on a page. A page that reads the chain puts its context in a BlockTimesProvider;
// every Ago and CardSince inside it then asks for its own block's time and shows it once read.
// Without a provider (a page that does not read block times, or a test), each shows the estimate.

const BlockTimesContext = createContext<BlockTimes | null>(null);

export function BlockTimesProvider({ chain, children }: { chain: ChainContext | null; children: ReactNode }) {
  const store = chain ? blockTimesFor(chain.explorer) : null;
  return <BlockTimesContext.Provider value={store}>{children}</BlockTimesContext.Provider>;
}

const noSubscribe = () => () => {};
const zero = () => 0;

/** What is known of the block at `height`, asking for it once. */
export function useBlockTime(height: number): BlockTimeOf {
  const store = useContext(BlockTimesContext);
  useSyncExternalStore(store ? store.subscribe : noSubscribe, store ? store.version : zero, zero);
  // Wanted while shown: leaving the page stops a read still under way.
  useEffect(() => store?.want(height), [store, height]);
  return store ? store.timeOf(height) : ESTIMATE;
}

/** The chain's latest height, read once a minute at most while `enabled`, or null. */
function useLatestHeight(enabled: boolean): number | null {
  const store = useContext(BlockTimesContext);
  useSyncExternalStore(store ? store.subscribe : noSubscribe, store ? store.version : zero, zero);
  useEffect(() => {
    if (enabled) store?.wantLatest();
  }, [store, enabled]);
  return store ? store.latestHeight() : null;
}

/**
 * How long ago the block at `at` was made, seen from `height` while its time is not read. With
 * `withDate`, a read time also gives the day ("3 days ago, on December 1, 2026"). `render` puts
 * the words in a sentence ("Listed 3 days ago").
 */
export function Ago({ at, height, withDate = false, render = (w: string) => w }: { at: number; height: number; withDate?: boolean; render?: (words: string) => string }) {
  const time = useBlockTime(at);
  const words = agoWords(at, height, time, Date.now());
  if (time.kind !== "read") return <span data-when="estimate">{render(words)}</span>;
  return (
    <time dateTime={isoOf(time.timestamp)} data-when="read">
      {render(withDate ? WHEN.agoOn(words, dateWords(time.timestamp)) : words)}
    </time>
  );
}

/** A card's "since": the date of its block once read, an estimate of how long ago until then, never an invented date. */
export function useCardSince(issuedAt: number): { readonly words: string | null; readonly time: BlockTimeOf; readonly note: string } {
  const time = useBlockTime(issuedAt);
  // The latest height only serves the estimate: once the block's own time is read it is not asked.
  const height = useLatestHeight(time.kind !== "read");
  const words = sinceWords(issuedAt, height, time);
  const note = time.kind === "read" ? WHEN.card.readNote : words === null ? WHEN.card.blockOnlyNote : WHEN.card.estimateNote;
  return { words, time, note };
}

/**
 * The chain's pace in seconds a block, measured over its last 28,800 blocks, or null until read (or
 * when it cannot be). It is read through the page's BlockTimesProvider, or else through the open
 * account's chain, so a countdown anywhere in the app can ask for it.
 */
export function usePace(): number | null {
  const provided = useContext(BlockTimesContext);
  const account = useAccountIfAny();
  // A sample's account may carry no chain: its countdowns count days of 28,800 blocks.
  const explorer = account?.chain?.explorer;
  const store = provided ?? (explorer ? blockTimesFor(explorer) : null);
  useSyncExternalStore(store ? store.subscribe : noSubscribe, store ? store.version : zero, zero);
  useEffect(() => store?.wantPace(), [store]);
  return store ? store.pace() : null;
}

/** How long `blocks` blocks from now is, at the pace read from the chain, or in days of 28,800 blocks until then. */
export function useUntil(blocks: number): Until {
  return untilWords(blocks, usePace());
}
