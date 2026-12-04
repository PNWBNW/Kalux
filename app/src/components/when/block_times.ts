// The block times a page has read, kept for as long as the explorer client lives (the tab).
//
// Each height is read once, through @kalux/chain's explorer (its cache, sharing, concurrency
// limit, backoff and timeout), and kept: a block's timestamp never changes once it is in the chain.
// A read that fails, or a block the explorer does not have yet, leaves that height on the
// estimate; it may be asked again after RETRY_MS, so one failure never blanks a page and an outage
// is not asked over and over. The chain's latest height is kept the same way, for an estimate
// that has no page height to count from (a card).

import type { Explorer } from "@kalux/chain";
import { type BlockTimeOf, ESTIMATE } from "./when";

/** How long a height whose read failed waits before it may be asked again. */
export const RETRY_MS = 60_000;
/** How long the latest height is kept. */
export const LATEST_MS = 60_000;

type Entry =
  | { readonly state: "reading" }
  | { readonly state: "read"; readonly timestamp: number }
  | { readonly state: "failed"; readonly at: number };

export type BlockTimes = {
  /** What is known of `height` now: its timestamp once read, the estimate until then. */
  timeOf(height: number): BlockTimeOf;
  /** Starts reading `height` unless it is read, being read, or failed less than RETRY_MS ago. */
  want(height: number): void;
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

  async function read(height: number): Promise<void> {
    entries.set(height, { state: "reading" });
    let entry: Entry;
    try {
      const r = await explorer.blockTime(height);
      entry = r.ok && r.value.present ? { state: "read", timestamp: r.value.timestamp } : { state: "failed", at: now() };
    } catch {
      entry = { state: "failed", at: now() };
    }
    entries.set(height, entry);
    changed();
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
      if (!Number.isSafeInteger(height) || height < 0) return;
      const e = entries.get(height);
      if (e?.state === "read" || e?.state === "reading") return;
      if (e?.state === "failed" && now() - e.at < RETRY_MS) return;
      void read(height);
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
