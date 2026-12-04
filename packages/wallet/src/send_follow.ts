// Following a sent transaction to a final status, as the second half of the write path (send.ts).
//
// Shield answers a write with a handle. That handle is either the transaction's id on chain
// (`at1...`) or a handle of Shield's own while it is still proving or sending, so the wallet is
// asked for the id until it gives one. Once the id is known, the explorer, through
// @kalux/chain's client, says whether the transaction is in a block and how it ended. The wallet
// is still asked each round, because it is the only one that can say a transaction failed before
// it ever reached the chain (a proof that could not be built, for example).
//
// The waits grow from `firstDelayMs` by half each round up to `maxDelayMs`, and the whole follow
// stops after `timeLimitMs` with "unknown": the transaction may still land later. A signal stops
// it at once, also with "unknown". Every outcome is a result; the promise never rejects.

import { type Clock, type Explorer, isTransactionId, systemClock } from "@kalux/chain";
import type { ShieldPort } from "./port";

export const DEFAULT_TIME_LIMIT_MS = 5 * 60_000;
export const DEFAULT_FIRST_DELAY_MS = 2_000;
export const DEFAULT_MAX_DELAY_MS = 15_000;
/** How long one question to the wallet may take before the round goes on without its answer. */
export const DEFAULT_WALLET_TIMEOUT_MS = 10_000;

export type FollowOptions = {
  readonly signal?: AbortSignal;
  readonly timeLimitMs?: number;
  readonly firstDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly walletTimeoutMs?: number;
};

export type FollowResult =
  /** In a block and accepted. */
  | { readonly outcome: "accepted"; readonly handle: string; readonly transactionId: string }
  /** In a block and rejected (its fee is still paid), or the wallet reports it rejected before an id was known. */
  | { readonly outcome: "rejected"; readonly handle: string; readonly transactionId: string | null }
  /** The wallet reports it failed before reaching the chain; `walletStatus` is the wallet's word for it. */
  | { readonly outcome: "failed"; readonly handle: string; readonly transactionId: string | null; readonly walletStatus: string }
  /** No final answer: the time limit passed, or the follow was cancelled. The transaction may still land. */
  | { readonly outcome: "unknown"; readonly handle: string; readonly transactionId: string | null; readonly why: "time_limit" | "cancelled" | "unexpected" };

export type FollowDeps = {
  readonly explorer: Explorer;
  /** The wallet that sent it, asked for the chain id and for failures it alone sees. */
  readonly port?: Pick<ShieldPort, "connected" | "transactionStatus"> | null;
  readonly clock?: Clock;
};

const FAILED_IN_WALLET = new Set(["failed", "aborted", "expired", "cancelled", "refunded"]);

/** Resolves with the promise's value, or null once `ms` pass or the signal aborts first. */
async function within<T>(promise: Promise<T>, ms: number, clock: Clock, signal: AbortSignal | undefined): Promise<T | null> {
  const stop = new AbortController();
  const onAbort = () => stop.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    return await Promise.race([promise, clock.sleep(ms, stop.signal).then(() => null)]);
  } finally {
    stop.abort();
    signal?.removeEventListener("abort", onAbort);
  }
}

type WalletWord = { readonly status: string; readonly transactionId: string | null } | null;

async function askWallet(deps: FollowDeps, handle: string, ms: number, clock: Clock, signal: AbortSignal | undefined): Promise<WalletWord> {
  const port = deps.port;
  if (!port || !port.connected) return null;
  try {
    const answer = await within(Promise.resolve(port.transactionStatus(handle)), ms, clock, signal);
    if (!answer || typeof answer.status !== "string") return null;
    const id = isTransactionId(answer.transactionId) ? answer.transactionId : null;
    return { status: answer.status.trim().toLowerCase(), transactionId: id };
  } catch {
    return null; // the wallet could not answer this round; the explorer may still
  }
}

/** Follows a handle from the wallet to a final status. Never rejects. */
export async function followTransaction(deps: FollowDeps, handle: string, options: FollowOptions = {}): Promise<FollowResult> {
  const clock = deps.clock ?? systemClock;
  const { signal } = options;
  const limit = Math.max(0, options.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS);
  const maxDelay = Math.max(1, options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS);
  const walletTimeout = Math.max(1, options.walletTimeoutMs ?? DEFAULT_WALLET_TIMEOUT_MS);
  let delay = Math.min(Math.max(1, options.firstDelayMs ?? DEFAULT_FIRST_DELAY_MS), maxDelay);
  let transactionId: string | null = isTransactionId(handle) ? handle : null;
  const unknown = (why: "time_limit" | "cancelled" | "unexpected"): FollowResult => ({ outcome: "unknown", handle, transactionId, why });

  try {
    const start = clock.now();
    for (;;) {
      if (signal?.aborted) return unknown("cancelled");

      const word = await askWallet(deps, handle, walletTimeout, clock, signal);
      if (signal?.aborted) return unknown("cancelled");
      if (word) {
        if (word.transactionId && !transactionId) transactionId = word.transactionId;
        if (FAILED_IN_WALLET.has(word.status)) return { outcome: "failed", handle, transactionId, walletStatus: word.status };
        if (word.status === "rejected" && !transactionId) return { outcome: "rejected", handle, transactionId: null };
      }

      if (transactionId) {
        const read = await deps.explorer.transactionStatus(transactionId, { fresh: true, ...(signal ? { signal } : {}) });
        if (signal?.aborted) return unknown("cancelled");
        if (read.ok && read.value.present) {
          return read.value.status === "accepted" ? { outcome: "accepted", handle, transactionId } : { outcome: "rejected", handle, transactionId };
        }
        // Not in a block yet, or the read failed: try again next round.
      }

      const left = limit - (clock.now() - start);
      if (left <= 0) return unknown("time_limit");
      await clock.sleep(Math.min(delay, left), signal);
      delay = Math.min(Math.round(delay * 1.5), maxDelay);
    }
  } catch {
    return unknown(signal?.aborted ? "cancelled" : "unexpected");
  }
}
