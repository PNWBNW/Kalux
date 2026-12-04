// The block times a page has read, kept for as long as the explorer client lives (the tab).
//
// Each height is read once, through @kalux/chain's explorer (its cache, sharing, concurrency
// limit, backoff and timeout), and kept: a block's timestamp never changes once it is in the chain.
// A read that fails, or a block the explorer does not have yet, leaves that height on the
// estimate; it may be asked again after RETRY_MS, so one failure never blanks a page and an outage
// is not asked over and over. The chain's latest height is kept the same way, for an estimate
// that has no page height to count from (a card).
//
// Two more rules:
//   - A time is kept only when it cannot be in the future: at most AHEAD_S seconds past this
//     device's clock. An explorer that answers a later time (a wrong one, or a hostile one, which
//     can echo the network and height back) leaves the height on the estimate, as a failed read,
//     so a page never shows a date it cannot know. Times before the network's first block are
//     refused by @kalux/chain itself.
//   - A read is wanted by the Ago or card that shows it. When the last one goes (the page is left),
//     the read is stopped through its AbortSignal, so it frees its place for the next page's
//     reads, and the height may be asked again later.

import type { Explorer } from "@kalux/chain";
import { type BlockTimeOf, ESTIMATE } from "./when";

/** How long a height whose read failed waits before it may be asked again. */
export const RETRY_MS = 60_000;
/** How long the latest height is kept. */
export const LATEST_MS = 60_000;
/** How far past this device's clock a block time may be and still be kept, in seconds (a clock a little behind). */
export const AHEAD_S = 600;

type Reading = { readonly state: "reading"; readonly controller: AbortController; wanters: number };
type Entry =
  | Reading
  | { readonly state: "read"; readonly timestamp: number }
  | { readonly state: "failed"; readonly at: number };

export type BlockTimes = {
  /** What is known of `height` now: its timestamp once read, the estimate until then. */
  timeOf(height: number): BlockTimeOf;
  /**
   * Starts reading `height` unless it is read, being read, or failed less than RETRY_MS ago.
   * Answers the call that says it is no longer wanted; once every caller has made it, a read
   * still under way is stopped.
   */
  want(height: number): () => void;
  /** The chain's latest height as last read, or null. */
  latestHeight(): number | null;
  /** Reads the latest height unless it was read, or tried, less than LATEST_MS ago. */
  wantLatest(): void;
  /** Called after any answer arrives. Returns the call that stops it. */
  subscribe(listener: () => void): () => void;
  /** Counts each change, for React's useSyncExternalStore. */
  version(): number;
};

export type BlockTimesOptions = { readonly now?: () => number };

export function createBlockTimes(explorer: Explorer, options: BlockTimesOptions = {}): BlockTimes {
  const now = options.now ?? Date.now;
  const entries = new Map<number, Entry>();
  const listeners = new Set<() => void>();
  let changes = 0;
  let latest: { value: number | null; at: number; reading: boolean } = { value: null, at: -Infinity, reading: false };

  const changed = () => {
    changes++;
    for (const listener of [...listeners]) listener();
  };

  /** A time that is not ahead of this device's clock by more than AHEAD_S. */
  const possible = (timestamp: number): boolean => timestamp <= Math.floor(now() / 1000) + AHEAD_S;

  async function read(height: number, reading: Reading): Promise<void> {
    let entry: Entry;
    try {
      const r = await explorer.blockTime(height, { signal: reading.controller.signal });
      entry = r.ok && r.value.present && possible(r.value.timestamp) ? { state: "read", timestamp: r.value.timestamp } : { state: "failed", at: now() };
    } catch {
      entry = { state: "failed", at: now() };
    }
    // Stopped because no one wants it any more: it was already let go, and nothing has changed.
    if (entries.get(height) !== reading) return;
    entries.set(height, entry);
    changed();
  }

  const noOp = () => {};

  /** The call that lets `reading` go for one caller; the last one stops it and forgets the height. */
  function letGo(height: number, reading: Reading): () => void {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      reading.wanters--;
      if (reading.wanters > 0 || entries.get(height) !== reading) return;
      entries.delete(height);
      reading.controller.abort();
    };
  }

  async function readLatest(): Promise<void> {
    latest = { ...latest, reading: true };
    try {
      const r = await explorer.latestHeight();
      latest = r.ok ? { value: r.value, at: now(), reading: false } : { ...latest, at: now(), reading: false };
    } catch {
      latest = { ...latest, at: now(), reading: false };
    }
    changed();
  }

  return {
    timeOf(height) {
      const e = entries.get(height);
      return e?.state === "read" ? { kind: "read", timestamp: e.timestamp } : ESTIMATE;
    },
    want(height) {
      if (!Number.isSafeInteger(height) || height < 0) return noOp;
      const e = entries.get(height);
      if (e?.state === "read") return noOp;
      if (e?.state === "reading") {
        e.wanters++;
        return letGo(height, e);
      }
      if (e?.state === "failed" && now() - e.at < RETRY_MS) return noOp;
      const reading: Reading = { state: "reading", controller: new AbortController(), wanters: 1 };
      entries.set(height, reading);
      void read(height, reading);
      return letGo(height, reading);
    },
    latestHeight: () => latest.value,
    wantLatest() {
      if (!latest.reading && now() - latest.at >= LATEST_MS) void readLatest();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => changes,
  };
}

// One store per explorer client, so every page reading through the same client shares what is read.
const stores = new WeakMap<Explorer, BlockTimes>();

export function blockTimesFor(explorer: Explorer): BlockTimes {
  let store = stores.get(explorer);
  if (!store) {
    store = createBlockTimes(explorer);
    stores.set(explorer, store);
  }
  return store;
}
