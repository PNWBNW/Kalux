// The reservation checker: reads the chain for the keys of chosen batches and says which are
// still missing.
//
// It only reads. Every request is a GET of public data through packages/chain's explorer client,
// handed in by the caller; nothing here signs, sends or holds a key.
//
// WHAT A KEY CAN BE (packages/chain `readReservationState`)
//   reserved   the admin's reservation holds: nobody may register the name;
//   kept       reserved for one account (the admin's other reservation): only it may;
//   held       an account holds the name, and the reservation does not;
//   free       none of these: MISSING. Sending its batch again reserves it, unless a release
//              hold covers it.
//   A kept key is not missing: sending its batch again would skip it, and only the account it is
//   kept for may register it.
//   A held key is not missing either, since a resend would skip it too, but it keeps the verdict
//   from being done. Before registration opens it cannot happen (registering needs registration
//   open, and the admin's own claim keeps the reservation, so it reads as reserved); after, it
//   means an account registered a name of the list that was never reserved. Either way someone
//   must look before registration opens or stays open.
//
// PAGING
//   The batches are read a page at a time (`pageBatches`, 4 unless told: 64 keys). Inside a page
//   the reads go out together and the explorer client holds them to its own limit (6 at once).
//
// RETRY
//   The explorer client already tries each request up to 4 times with a growing wait, honours
//   Retry-After, and pauses as a whole after many failures in a row. On top of that, a page's
//   reads that still failed for a passing reason (timeout, network, rate limit, server error, the
//   client's pause) are asked again, up to `rounds` rounds in all (3 unless told), after a wait:
//   `waitMs` doubled each round, or the wait the explorer asked for when that is longer.
//
// THE VERDICT
//   done             every chosen key was read, and none is missing or held;
//   missing          every chosen key was read, and some are missing (their batches are listed
//                    to send again) or held (listed, but not to send again);
//   could_not_check  any key could not be read, or there was no key to read. The check stops at
//                    the first page it cannot finish, says why, and never answers "done" or
//                    "missing" for a list it did not read in full. What it did read is still
//                    reported.

import { type Clock, type Explorer, type ReadFailureReason, type ReservationState, readReservationState, systemClock } from "../../packages/chain/src/index";
import type { Batch } from "./batch_file";

export const DEFAULT_PAGE_BATCHES = 4;
export const DEFAULT_ROUNDS = 3;
export const DEFAULT_WAIT_MS = 5_000;
/** The longest one wait between rounds. */
export const MAX_WAIT_MS = 60_000;

/** Reasons a read may pass on its own: these are asked again. Any other ends the check. */
const PASSING: readonly string[] = ["timeout", "network", "rate_limited", "server_error", "unavailable"] satisfies readonly ReadFailureReason[];

export type Verdict = "done" | "missing" | "could_not_check";

/** One key of a batch: the batch's number, its slot from 1, the key, and its name when known. */
export type KeyAt = { readonly batch: number; readonly slot: number; readonly key: bigint; readonly name: string | null };

export type Stopped = {
  /** The first batch of the page the check stopped in; 0 when no key was chosen. */
  readonly batch: number;
  /** The read's reason (packages/chain `ReadFailureReason`, or `bad_value`, `bad_input`), or `no_keys` when no key was chosen. */
  readonly reason: string;
  /** The explorer's last HTTP status for that read, when there was one. */
  readonly status?: number;
  /** How many keys of that page could not be read. */
  readonly keys: number;
};

export type Report = {
  readonly verdict: Verdict;
  /** The numbers of the batches chosen, in order. */
  readonly chosen: readonly number[];
  /** How many keys the chosen batches hold. */
  readonly keys: number;
  /** How many keys were read. */
  readonly read: number;
  readonly reserved: number;
  readonly kept: readonly KeyAt[];
  readonly held: readonly KeyAt[];
  readonly missing: readonly KeyAt[];
  /** The numbers of the batches with a missing key, in order: the ones to send again. */
  readonly resend: readonly number[];
  /** Why the check stopped early; null when every key was read. */
  readonly stopped: Stopped | null;
  /** The numbers of the batches not read in full. */
  readonly notRead: readonly number[];
};

export type Progress = { readonly page: number; readonly pages: number; readonly firstBatch: number; readonly lastBatch: number; readonly read: number; readonly missing: number };

export type CheckOptions = {
  readonly explorer: Explorer;
  /** The batches to read, as the batch file gives them. */
  readonly batches: readonly Batch[];
  readonly clock?: Clock;
  readonly pageBatches?: number;
  readonly rounds?: number;
  readonly waitMs?: number;
  readonly signal?: AbortSignal;
  /** Told after each page read in full. */
  readonly onPage?: (progress: Progress) => void;
};

const whole = (value: number | undefined, fallback: number, min: number, max: number): number =>
  value !== undefined && Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback;

export async function checkReserved(options: CheckOptions): Promise<Report> {
  const { explorer, batches, signal } = options;
  const clock = options.clock ?? systemClock;
  const pageBatches = whole(options.pageBatches, DEFAULT_PAGE_BATCHES, 1, 64);
  const rounds = whole(options.rounds, DEFAULT_ROUNDS, 1, 10);
  const waitMs = whole(options.waitMs, DEFAULT_WAIT_MS, 0, MAX_WAIT_MS);

  const chosen = batches.map((b) => b.number);
  const keys = batches.reduce((n, b) => n + b.keys.length, 0);
  const counts = { read: 0, reserved: 0 };
  const kept: KeyAt[] = [];
  const held: KeyAt[] = [];
  const missing: KeyAt[] = [];
  let stopped: Stopped | null = null;
  let notRead: number[] = [];
  const pages = Math.ceil(batches.length / pageBatches);
  // No key to read is never done: a list that came out empty must not pass for a list read in full.
  if (keys === 0) {
    return { verdict: "could_not_check", chosen, keys, read: 0, reserved: 0, kept, held, missing, resend: [], stopped: { batch: 0, reason: "no_keys", keys: 0 }, notRead: chosen };
  }

  const place = (at: KeyAt, state: ReservationState) => {
    counts.read++;
    if (state === "reserved") counts.reserved++;
    else if (state === "kept") kept.push(at);
    else if (state === "held") held.push(at);
    else missing.push(at);
  };

  for (let page = 0; page < pages && stopped === null; page++) {
    const slice = batches.slice(page * pageBatches, (page + 1) * pageBatches);
    let pending: KeyAt[] = slice.flatMap((b) => b.keys.map((key, i) => ({ batch: b.number, slot: i + 1, key, name: b.names?.[i] ?? null })));
    const states = new Map<KeyAt, ReservationState>();
    let why: { reason: string; status?: number } | null = null;
    let final = false;
    for (let round = 1; pending.length > 0; round++) {
      const answers = await Promise.all(pending.map((at) => readReservationState(explorer, at.key, { fresh: true, ...(signal ? { signal } : {}) })));
      const failed: KeyAt[] = [];
      let wait = waitMs * 2 ** (round - 1);
      why = null;
      answers.forEach((answer, i) => {
        const at = pending[i]!;
        if (answer.ok) {
          states.set(at, answer.value);
          return;
        }
        failed.push(at);
        const status = "status" in answer ? answer.status : undefined;
        const passing = PASSING.includes(answer.reason);
        // The reason reported is the first failure that will not pass, or else the first failure.
        if (why === null || (!passing && !final)) why = { reason: answer.reason, ...(status === undefined ? {} : { status }) };
        if (!passing) final = true;
        if ("retryAfterMs" in answer && answer.retryAfterMs !== undefined) wait = Math.max(wait, answer.retryAfterMs);
      });
      pending = failed;
      if (pending.length === 0 || final || round >= rounds || signal?.aborted) break;
      await clock.sleep(Math.min(wait, MAX_WAIT_MS), signal);
    }
    // What the page did read is counted, in the order of the list, whether or not the page finished.
    for (const [at, state] of [...states.entries()].sort((x, y) => x[0].batch - y[0].batch || x[0].slot - y[0].slot)) place(at, state);
    if (pending.length > 0) {
      const cause: { reason: string; status?: number } = why ?? { reason: "aborted" };
      stopped = { batch: slice[0]!.number, reason: cause.reason, ...(cause.status === undefined ? {} : { status: cause.status }), keys: pending.length };
      const unfinished = new Set(pending.map((at) => at.batch));
      notRead = [...slice.filter((b) => unfinished.has(b.number)).map((b) => b.number), ...batches.slice((page + 1) * pageBatches).map((b) => b.number)];
      break;
    }
    options.onPage?.({ page: page + 1, pages, firstBatch: slice[0]!.number, lastBatch: slice[slice.length - 1]!.number, read: counts.read, missing: missing.length });
  }

  const resend = [...new Set(missing.map((at) => at.batch))].sort((a, b) => a - b);
  // A held key is not sent again, but it is not done either.
  const verdict: Verdict = stopped !== null ? "could_not_check" : missing.length > 0 || held.length > 0 ? "missing" : "done";
  return { verdict, chosen, keys, read: counts.read, reserved: counts.reserved, kept, held, missing, resend, stopped, notRead };
}
