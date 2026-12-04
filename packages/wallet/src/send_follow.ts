// Following a sent transaction to a final status, as the second half of the write path (send.ts).
//
// Shield answers a write with a handle. That handle is either the transaction's id on chain
// (`at1...`) or a handle of Shield's own while it is still proving or sending, so the wallet is
// asked for the id until it gives one. Once the id is known, the explorer, through
// @kalux/chain's client, says whether the transaction is in a block and how it ended. The wallet
// is still asked each round, because it is the only one that can say a transaction failed before
// it ever reached the chain (a proof that could not be built, for example).
//
// If the wallet says "rejected" once the id is known, the explorer is given two more rounds to
// find the transaction; when it still has no answer, the wallet's word is final. (How the
// explorer answers for a rejected execution has not been checked against a real one.)
//
// The waits grow from `firstDelayMs` by half each round up to `maxDelayMs`, and the whole follow
// stops after `timeLimitMs` with "unknown": the transaction may still land later. The time left
// bounds each question to the wallet and each explorer read, so the follow ends at the limit, not
// a round after it. A signal stops it at once, also with "unknown". When the handle is Shield's
// own and Shield is gone (disconnected, or no wallet was given), nothing can turn it into a chain
// id, so the follow ends at once with "unknown" ("wallet_gone"). Every outcome is a result; the
// promise never rejects.
//
// Each round sends the transaction id to the explorer's operator, from this browser's address.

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
  | { readonly outcome: "unknown"; readonly handle: string; readonly transactionId: string | null; readonly why: UnknownWhy };

/** Why a follow ended without a final answer. "wallet_gone": the handle is Shield's own and Shield can no longer be asked for the chain id. */
export type UnknownWhy = "time_limit" | "cancelled" | "unexpected" | "wallet_gone";

export type FollowDeps = {
  readonly explorer: Explorer;
  /** The wallet that sent it, asked for the chain id and for failures it alone sees. */
  readonly port?: Pick<ShieldPort, "connected" | "transactionStatus"> | null;
  readonly clock?: Clock;
};

const FAILED_IN_WALLET = new Set(["failed", "aborted", "expired", "cancelled", "refunded"]);

/** Rounds the explorer gets, after the wallet says rejected, before the wallet's word is taken. */
const ROUNDS_AFTER_WALLET_REJECTED = 2;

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

/** One fresh explorer read, stopped when `ms` pass or the signal aborts; null when it was stopped. */
async function readUntil(explorer: Explorer, id: string, ms: number, clock: Clock, signal: AbortSignal | undefined) {
  const stop = new AbortController();
  const onAbort = () => stop.abort();
  if (signal?.aborted) stop.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  const timer = new AbortController();
  void clock.sleep(ms, timer.signal).then(() => {
    if (!timer.signal.aborted) stop.abort();
  });
  try {
    const read = await explorer.transactionStatus(id, { fresh: true, signal: stop.signal });
    return stop.signal.aborted ? null : read;
  } finally {
    timer.abort();
    signal?.removeEventListener("abort", onAbort);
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
  const unknown = (why: UnknownWhy): FollowResult => ({ outcome: "unknown", handle, transactionId, why });
  let roundsSinceWalletRejected = -1;

  try {
    const start = clock.now();
    const left = () => limit - (clock.now() - start);
    for (;;) {
      if (signal?.aborted) return unknown("cancelled");
      if (!transactionId && !deps.port?.connected) return unknown("wallet_gone");

      const word = await askWallet(deps, handle, Math.max(1, Math.min(walletTimeout, left())), clock, signal);
      if (signal?.aborted) return unknown("cancelled");
      if (word) {
        if (word.transactionId && !transactionId) transactionId = word.transactionId;
        if (FAILED_IN_WALLET.has(word.status)) return { outcome: "failed", handle, transactionId, walletStatus: word.status };
        if (word.status === "rejected") {
          if (!transactionId) return { outcome: "rejected", handle, transactionId: null };
          if (roundsSinceWalletRejected < 0) roundsSinceWalletRejected = 0;
        }
      }

      if (transactionId) {
        const read = await readUntil(deps.explorer, transactionId, Math.max(1, left()), clock, signal);
        if (signal?.aborted) return unknown("cancelled");
        if (read && read.ok && read.value.present) {
          return read.value.status === "accepted" ? { outcome: "accepted", handle, transactionId } : { outcome: "rejected", handle, transactionId };
        }
        // Not in a block yet, or the read failed: try again next round, unless the wallet already said rejected.
        if (roundsSinceWalletRejected >= 0 && ++roundsSinceWalletRejected > ROUNDS_AFTER_WALLET_REJECTED) return { outcome: "rejected", handle, transactionId };
      }

      if (left() <= 0) return unknown("time_limit");
      await clock.sleep(Math.min(delay, left()), signal);
      delay = Math.min(Math.round(delay * 1.5), maxDelay);
    }
  } catch {
    return unknown(signal?.aborted ? "cancelled" : "unexpected");
  }
}
