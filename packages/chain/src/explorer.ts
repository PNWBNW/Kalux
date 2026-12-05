// The explorer client: the one place this app reads the Aleo network from.
//
// Every read is a GET of public data from the network's explorer (networks.ts), and every answer
// is a typed result: the promise never rejects. What it does with each request, in order:
//
//   1. The address is built only from a valid program id, identifier, literal or transaction id
//      (explorer_paths.ts); anything else is refused before any request ("bad_request").
//   2. A cached answer still within its lifetime is returned at once (unless the read asks to be
//      fresh). Lifetimes depend on the kind of read (DEFAULT_CACHE_MS).
//   3. An identical request already in flight is joined, so ten callers asking for one value make
//      one request. One caller giving up does not stop it for the others; the request is stopped
//      only when every caller waiting on it has given up.
//   4. The request waits for a place under the concurrency limit, then runs with a timeout.
//   5. A network error, a 429 or a 5xx is tried again, up to `maxAttempts` attempts in all, after
//      an exponential wait with jitter (backoff.ts) or the Retry-After the explorer asks for when
//      that is longer. A Retry-After beyond `maxRetryAfterMs` ends the read at once with the wait
//      it asked for ("rate_limited"). A timeout, a 400 or any other 4xx is not tried again.
//   6. The client holds back as a whole, not only per read. A 429 or any Retry-After sets a time
//      before which no read of this client sends anything. And after `breakerThreshold` failed
//      attempts in a row (network errors, timeouts, 5xx), across every read, the client sends
//      nothing for `breakerCooldownMs`: reads in that time end at once as "unavailable".
//      Block reads (a block's time) are the exception on two counts: they wait for places of
//      their own (`maxBlockConcurrent`), and their attempts never count toward that pause. A block
//      is a large answer only a page's dates need, so slow block reads never hold up or pause
//      the reads a page works from. They still wait out a pause or a hold like every read.
//   7. A JSON null where a value would be is "absent", not a failure. So is a 404 for a program,
//      its edition, a transaction or a block, which the explorer answers when it has none. For a mapping
//      value and the block height a 404 is "http_error": the explorer answers an unset key with
//      null, so a 404 there means something else went wrong. A body of another shape is
//      "bad_body", and so is one over MAX_BODY_BYTES, which stops being read at that point.

import { isTransactionId } from "./address";
import { backoffDelay, parseRetryAfter } from "./backoff";
import { type Clock, systemClock } from "./clock";
import { type PathFailure, type ReadPath, blockPath, editionPath, heightPath, isHeight, mappingPath, programPath, transactionPath, urlOf } from "./explorer_paths";
import { createLimiter } from "./limiter";
import { NETWORKS, type Network, type NetworkName } from "./networks";
import { createReadCache } from "./read_cache";
import { ChainError, type Ok, ok } from "./result";
import { type AleoValue, parseValue } from "./value";

export type ReadKind = ReadPath["kind"];

export type ReadFailureReason =
  | "bad_request" // the address could not be built from what was given; nothing was sent
  | "aborted" // the caller's signal aborted
  | "timeout" // the explorer did not answer in time
  | "network" // the request could not be made, after every retry
  | "rate_limited" // 429 after every retry, or the explorer asked for a wait beyond the cap
  | "server_error" // 5xx, after every retry
  | "unavailable" // the client is pausing after many failures in a row; nothing was sent
  | "http_error" // another status the read cannot use (400, 403, ...)
  | "bad_body" // an answer that is not what this read expects
  | "unexpected"; // a fault inside this client; reported, never thrown

export type ReadFailure = {
  readonly ok: false;
  readonly reason: ReadFailureReason;
  /** The HTTP status of the last answer, when there was one. */
  readonly status?: number;
  /** The wait the explorer asked for in its last Retry-After, or what is left of the client's pause, in milliseconds. */
  readonly retryAfterMs?: number;
  /** Why the address was refused, for "bad_request". */
  readonly path?: PathFailure;
  /** Requests made for this read (0 when it was refused, aborted before sending, or answered from the cache). */
  readonly attempts: number;
};

export type ReadResult<T> = Ok<T> | ReadFailure;

/** A value the network does not hold: an unset mapping key, an undeployed program, an unknown transaction. */
export type Absent = { readonly present: false };

export type MappingValue = Absent | { readonly present: true; readonly text: string; readonly value: AleoValue };
export type ProgramText = Absent | { readonly present: true; readonly text: string };
export type ProgramEdition = Absent | { readonly present: true; readonly edition: number };
/** A transaction once it is in a block: accepted, or rejected (its fee still paid). Absent until then, and for one that was aborted or never sent. */
export type TransactionStatus = Absent | { readonly present: true; readonly status: "accepted" | "rejected"; readonly type: "execute" | "deploy" | "fee" };
/**
 * When a block was made: its height and the timestamp in its header, in whole seconds since
 * 1970-01-01 UTC, as the block itself records it. Absent for a height the network has not reached.
 */
export type BlockTime = Absent | { readonly present: true; readonly height: number; readonly timestamp: number };

export type ReadOptions = {
  readonly signal?: AbortSignal;
  /** Skip the cache and any request already in flight: ask the network now. The answer still refreshes the cache. */
  readonly fresh?: boolean;
};

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type ExplorerOptions = {
  readonly network: Network;
  /** The fetch to use; the standard one in the app, a fake in the tests. */
  readonly fetch: FetchLike;
  readonly clock?: Clock;
  /** A random number in [0, 1), for the jitter. */
  readonly random?: () => number;
  readonly timeoutMs?: number;
  /** Attempts per read, the first included. */
  readonly maxAttempts?: number;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly maxRetryAfterMs?: number;
  /** Requests in flight at once, across every read of this client except block reads. */
  readonly maxConcurrent?: number;
  /** Block reads in flight at once; they have places of their own, apart from `maxConcurrent`. */
  readonly maxBlockConcurrent?: number;
  /** Failed attempts in a row, across every read, after which the client pauses. */
  readonly breakerThreshold?: number;
  /** How long that pause lasts, in milliseconds. */
  readonly breakerCooldownMs?: number;
  readonly maxCacheEntries?: number;
  /** Cache lifetimes by kind of read, in milliseconds; 0 turns the cache off for that kind. */
  readonly cacheMs?: Partial<Record<ReadKind, number>>;
};

export type Explorer = {
  readonly network: Network;
  /** One value of a public mapping, by program id, mapping name and key literal. */
  mapping(programId: string, mapping: string, key: string, options?: ReadOptions): Promise<ReadResult<MappingValue>>;
  /** A program's text as deployed. */
  programText(programId: string, options?: ReadOptions): Promise<ReadResult<ProgramText>>;
  /** A program's latest edition. */
  programEdition(programId: string, options?: ReadOptions): Promise<ReadResult<ProgramEdition>>;
  /** The height of the latest block. */
  latestHeight(options?: ReadOptions): Promise<ReadResult<number>>;
  /** Whether a transaction is in a block, and how it ended. */
  transactionStatus(transactionId: string, options?: ReadOptions): Promise<ReadResult<TransactionStatus>>;
  /** When the block at `height` was made, from its header. */
  blockTime(height: number, options?: ReadOptions): Promise<ReadResult<BlockTime>>;
  /** Forget every cached answer. */
  clearCache(): void;
};

export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_ATTEMPTS = 4;
export const DEFAULT_BASE_DELAY_MS = 500;
export const DEFAULT_MAX_DELAY_MS = 8_000;
export const DEFAULT_MAX_RETRY_AFTER_MS = 30_000;
export const DEFAULT_MAX_CONCURRENT = 6;
export const DEFAULT_MAX_BLOCK_CONCURRENT = 2;
export const DEFAULT_MAX_CACHE_ENTRIES = 500;
export const DEFAULT_BREAKER_THRESHOLD = 8;
export const DEFAULT_BREAKER_COOLDOWN_MS = 10_000;
export const DEFAULT_CACHE_MS: Readonly<Record<ReadKind, number>> = Object.freeze({
  mapping: 5_000,
  program: 10 * 60_000,
  edition: 30_000,
  height: 1_000,
  transaction: 3_000,
  // A block's header never changes once the block is in the chain. An absent block (a height not
  // reached yet) is never cached: it will be there in a few seconds.
  block: 60 * 60_000,
});
/** The longest body read, in bytes; a program's text is at most about 2 million, and a block was 140 to 230 thousand on 2026-12-04. */
export const MAX_BODY_BYTES = 4 * 1024 * 1024;

type Decoded<T> = { readonly ok: true; readonly value: T } | { readonly ok: false };
type Decoder<T> = (json: unknown) => Decoded<T>;

const ABSENT: Absent = Object.freeze({ present: false });
const yes = <T>(value: T): Decoded<T> => ({ ok: true, value });
const no: Decoded<never> = { ok: false };

const failure = (reason: ReadFailureReason, attempts: number, extra: Partial<Omit<ReadFailure, "ok" | "reason" | "attempts">> = {}): ReadFailure => ({ ok: false, reason, attempts, ...extra });

const ABORTED = Symbol("aborted");
const whenAborted = (signal: AbortSignal): Promise<typeof ABORTED> =>
  new Promise((resolve) => {
    if (signal.aborted) resolve(ABORTED);
    else signal.addEventListener("abort", () => resolve(ABORTED), { once: true });
  });

function positive(name: string, value: number | undefined, fallback: number, allowZero = false): number {
  const v = value ?? fallback;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || (!allowZero && v === 0)) throw new ChainError("bad_option", `${name} must be a positive number`);
  return v;
}

function count(name: string, value: number | undefined, fallback: number): number {
  const v = value ?? fallback;
  if (!Number.isSafeInteger(v) || v < 1) throw new ChainError("bad_option", `${name} must be a whole number of at least 1`);
  return v;
}

const ABSENT_ON_404: ReadonlySet<ReadKind> = new Set<ReadKind>(["program", "edition", "transaction", "block"]);

const cancelBody = (response: Response): void => {
  try {
    void response.body?.cancel().then(undefined, () => undefined);
  } catch {
    // a body already locked or used; nothing to cancel
  }
};

type Body = { readonly kind: "text"; readonly text: string } | { readonly kind: "too_large" } | { readonly kind: "not_utf8" } | typeof ABORTED;

/**
 * Reads a body as UTF-8 text, at most MAX_BODY_BYTES. A declared length over the limit is refused
 * before reading; otherwise the stream is read chunk by chunk and cancelled once it passes the limit,
 * so a body of any size costs at most the limit in memory. Throws when the body cannot be read.
 */
async function readBody(response: Response, aborted: Promise<typeof ABORTED>): Promise<Body> {
  const declared = response.headers.get("content-length");
  if (declared !== null && /^\s*\d+\s*$/.test(declared) && Number(declared) > MAX_BODY_BYTES) {
    cancelBody(response);
    return { kind: "too_large" };
  }
  const parts: Uint8Array[] = [];
  let total = 0;
  if (response.body === null) {
    const text = await Promise.race([response.text(), aborted]);
    if (text === ABORTED) return ABORTED;
    const bytes = new TextEncoder().encode(text);
    if (bytes.length > MAX_BODY_BYTES) return { kind: "too_large" };
    return { kind: "text", text };
  }
  const reader = response.body.getReader();
  const stop = () => void reader.cancel().then(undefined, () => undefined);
  for (;;) {
    const step = await Promise.race([reader.read(), aborted]);
    if (step === ABORTED) {
      stop();
      return ABORTED;
    }
    if (step.done) break;
    total += step.value.byteLength;
    if (total > MAX_BODY_BYTES) {
      stop();
      return { kind: "too_large" };
    }
    parts.push(step.value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.byteLength;
  }
  try {
    return { kind: "text", text: new TextDecoder("utf-8", { fatal: true }).decode(all) };
  } catch {
    return { kind: "not_utf8" };
  }
}

type Attempt =
  | { readonly kind: "done"; readonly result: ReadResult<unknown> }
  | { readonly kind: "retry"; readonly reason: "network" | "rate_limited" | "server_error"; readonly status?: number; readonly retryAfterMs?: number }
  | { readonly kind: "stop"; readonly reason: "aborted" | "timeout"; readonly status?: number };

type Shared = { promise: Promise<ReadResult<unknown>>; waiters: number; readonly controller: AbortController };

export function createExplorer(options: ExplorerOptions): Explorer {
  const network = options?.network;
  // Only one of the two networks themselves: a copy whose name and base disagree would read one
  // network and check the other's pins.
  if (!network || !Object.hasOwn(NETWORKS, network.name) || NETWORKS[network.name as NetworkName] !== network) throw new ChainError("bad_option", "The network must be one of NETWORKS");
  if (typeof options.fetch !== "function") throw new ChainError("bad_option", "The explorer client needs a fetch");
  const doFetch = options.fetch;
  const clock = options.clock ?? systemClock;
  const random = options.random ?? Math.random;
  const timeoutMs = positive("timeoutMs", options.timeoutMs, DEFAULT_TIMEOUT_MS);
  const maxAttempts = count("maxAttempts", options.maxAttempts, DEFAULT_MAX_ATTEMPTS);
  const backoff = { baseDelayMs: positive("baseDelayMs", options.baseDelayMs, DEFAULT_BASE_DELAY_MS), maxDelayMs: positive("maxDelayMs", options.maxDelayMs, DEFAULT_MAX_DELAY_MS) };
  const maxRetryAfterMs = positive("maxRetryAfterMs", options.maxRetryAfterMs, DEFAULT_MAX_RETRY_AFTER_MS, true);
  const limiter = createLimiter(count("maxConcurrent", options.maxConcurrent, DEFAULT_MAX_CONCURRENT));
  const blockLimiter = createLimiter(count("maxBlockConcurrent", options.maxBlockConcurrent, DEFAULT_MAX_BLOCK_CONCURRENT));
  const cache = createReadCache<unknown>(count("maxCacheEntries", options.maxCacheEntries, DEFAULT_MAX_CACHE_ENTRIES));
  const breakerThreshold = count("breakerThreshold", options.breakerThreshold, DEFAULT_BREAKER_THRESHOLD);
  const breakerCooldownMs = positive("breakerCooldownMs", options.breakerCooldownMs, DEFAULT_BREAKER_COOLDOWN_MS);
  const cacheMs: Record<ReadKind, number> = { ...DEFAULT_CACHE_MS };
  for (const [kind, ms] of Object.entries(options.cacheMs ?? {})) cacheMs[kind as ReadKind] = positive(`cacheMs.${kind}`, ms, 0, true);
  const inFlight = new Map<string, Shared>();

  // Client-wide state: no request before `notBefore` (set by a 429 or a Retry-After), none before
  // `pausedUntil` (set after `breakerThreshold` failed attempts in a row).
  let notBefore = 0;
  let pausedUntil = 0;
  let failuresInRow = 0;

  // Cache writes in the order requests started: a slow, older answer never replaces a newer one.
  // Each key is tracked only while a request for it is in flight.
  let sequence = 0;
  const pending = new Map<string, { open: number; written: number }>();

  /** One request, with the timeout, classified. */
  async function attempt<T>(path: ReadPath, decode: Decoder<T>, signal: AbortSignal): Promise<Attempt> {
    const controller = new AbortController();
    const stopTimer = new AbortController();
    let timedOut = false;
    const onAbort = () => controller.abort();
    signal.addEventListener("abort", onAbort, { once: true });
    void clock.sleep(timeoutMs, stopTimer.signal).then(() => {
      if (stopTimer.signal.aborted) return;
      timedOut = true;
      controller.abort();
    });
    const aborted = whenAborted(controller.signal);
    const stopped = (): Attempt => ({ kind: "stop", reason: signal.aborted ? "aborted" : "timeout" });
    try {
      let response: Response | typeof ABORTED;
      try {
        response = await Promise.race([
          doFetch(urlOf(network, path), {
            method: "GET",
            headers: { Accept: "application/json" },
            credentials: "omit",
            cache: "no-store",
            redirect: "error",
            referrerPolicy: "no-referrer",
            signal: controller.signal,
          }),
          aborted,
        ]);
      } catch {
        return controller.signal.aborted ? stopped() : { kind: "retry", reason: "network" };
      }
      if (response === ABORTED) return stopped();
      const status = response.status;
      if (status === 429 || (status >= 500 && status <= 599)) {
        const after = parseRetryAfter(response.headers.get("retry-after"), clock.now());
        void response.body?.cancel().then(undefined, () => undefined);
        return { kind: "retry", reason: status === 429 ? "rate_limited" : "server_error", status, ...(after === null ? {} : { retryAfterMs: after }) };
      }
      if (status === 404 && ABSENT_ON_404.has(path.kind)) {
        cancelBody(response);
        return { kind: "done", result: ok(ABSENT) };
      }
      if (status !== 200) {
        cancelBody(response);
        return { kind: "done", result: failure("http_error", 0, { status }) };
      }
      let body: Body;
      try {
        body = await readBody(response, aborted);
      } catch {
        return controller.signal.aborted ? stopped() : { kind: "retry", reason: "network", status };
      }
      if (body === ABORTED) return stopped();
      if (body.kind !== "text") return { kind: "done", result: failure("bad_body", 0, { status }) };
      let json: unknown;
      try {
        json = JSON.parse(body.text);
      } catch {
        return { kind: "done", result: failure("bad_body", 0, { status }) };
      }
      const decoded = decode(json);
      return { kind: "done", result: decoded.ok ? ok(decoded.value) : failure("bad_body", 0, { status }) };
    } finally {
      stopTimer.abort();
      signal.removeEventListener("abort", onAbort);
    }
  }

  /**
   * Waits until this client may send, then takes a place under the concurrency limit. Answers the
   * place's release, or a failure when the client is pausing, when the explorer asked for a wait
   * beyond the cap, or when the signal aborts. `sent` is how many requests this read has made.
   */
  async function admit(kind: ReadKind, signal: AbortSignal, sent: number): Promise<(() => void) | ReadFailure> {
    for (;;) {
      const now = clock.now();
      if (now < pausedUntil) return failure("unavailable", sent, { retryAfterMs: pausedUntil - now });
      const wait = notBefore - now;
      if (wait > maxRetryAfterMs) return failure("rate_limited", sent, { retryAfterMs: wait });
      if (wait > 0) {
        await clock.sleep(wait, signal);
        if (signal.aborted) return failure("aborted", sent);
        continue;
      }
      const release = await (kind === "block" ? blockLimiter : limiter).acquire(signal);
      if (!release) return failure("aborted", sent);
      // The wait for a place may have outlasted a pause or a hold set meanwhile.
      const later = clock.now();
      if (later < pausedUntil || later < notBefore) {
        release();
        continue;
      }
      return release;
    }
  }

  /** Counts an attempt's outcome toward the client-wide pause. A block read's never counts. */
  function record(kind: ReadKind, outcome: Attempt): void {
    if (kind === "block") return;
    if (outcome.kind === "done") {
      failuresInRow = 0;
      return;
    }
    const failed = (outcome.kind === "retry" && outcome.reason !== "rate_limited") || (outcome.kind === "stop" && outcome.reason === "timeout");
    if (!failed) return;
    failuresInRow++;
    if (failuresInRow >= breakerThreshold) {
      pausedUntil = Math.max(pausedUntil, clock.now() + breakerCooldownMs);
      // After the pause, one more failure starts the next pause; one answer ends the run.
      failuresInRow = breakerThreshold - 1;
    }
  }

  /** Every attempt of one read, with the waits between them. */
  async function run<T>(path: ReadPath, decode: Decoder<T>, signal: AbortSignal): Promise<ReadResult<unknown>> {
    for (let n = 1; ; n++) {
      const release = await admit(path.kind, signal, n - 1);
      if (typeof release !== "function") return release;
      let outcome: Attempt;
      try {
        outcome = await attempt(path, decode, signal);
      } finally {
        release();
      }
      record(path.kind, outcome);
      if (outcome.kind === "done") return outcome.result.ok ? outcome.result : { ...outcome.result, attempts: n };
      const extra = { ...(outcome.status === undefined ? {} : { status: outcome.status }), ...(outcome.kind === "retry" && outcome.retryAfterMs !== undefined ? { retryAfterMs: outcome.retryAfterMs } : {}) };
      if (outcome.kind === "stop") return failure(outcome.reason, n, extra);
      const backoffMs = backoffDelay(n - 1, backoff, random());
      if (outcome.reason === "rate_limited" || outcome.retryAfterMs !== undefined) {
        // Every read of this client holds back, not only this one.
        notBefore = Math.max(notBefore, clock.now() + Math.max(backoffMs, outcome.retryAfterMs ?? 0));
      }
      if (outcome.retryAfterMs !== undefined && outcome.retryAfterMs > maxRetryAfterMs) return failure("rate_limited", n, extra);
      if (n >= maxAttempts) return failure(outcome.reason, n, extra);
      await clock.sleep(Math.max(backoffMs, outcome.retryAfterMs ?? 0), signal);
      if (signal.aborted) return failure("aborted", n, extra);
    }
  }

  /** A caller's wait on a shared request; giving up leaves it running for the others. */
  function join(shared: Shared, signal: AbortSignal | undefined): Promise<ReadResult<unknown>> {
    shared.waiters++;
    if (!signal) return shared.promise;
    if (signal.aborted) {
      leave(shared);
      return Promise.resolve(failure("aborted", 0));
    }
    return new Promise((resolve) => {
      const onAbort = () => {
        leave(shared);
        resolve(failure("aborted", 0));
      };
      signal.addEventListener("abort", onAbort, { once: true });
      void shared.promise.then((result) => {
        signal.removeEventListener("abort", onAbort);
        resolve(result);
      });
    });
  }

  function leave(shared: Shared): void {
    shared.waiters--;
    if (shared.waiters <= 0) shared.controller.abort();
  }

  async function read<T>(built: { ok: true; value: ReadPath } | { ok: false; reason: PathFailure }, decode: Decoder<T>, options: ReadOptions = {}): Promise<ReadResult<T>> {
    try {
      if (!built.ok) return failure("bad_request", 0, { path: built.reason });
      const path = built.value;
      const key = path.path;
      if (options.signal?.aborted) return failure("aborted", 0);
      if (!options.fresh) {
        const cached = cache.get(key, clock.now());
        if (cached !== undefined) return ok(cached as T);
        const existing = inFlight.get(key);
        if (existing && !existing.controller.signal.aborted) return (await join(existing, options.signal)) as ReadResult<T>;
      }
      const controller = new AbortController();
      const shared: Shared = { promise: Promise.resolve(failure("unexpected", 0)), waiters: 0, controller };
      const seq = ++sequence;
      const track = pending.get(key) ?? { open: 0, written: 0 };
      track.open++;
      pending.set(key, track);
      const settle = () => {
        if (inFlight.get(key) === shared) inFlight.delete(key);
        track.open--;
        if (track.open === 0 && pending.get(key) === track) pending.delete(key);
      };
      shared.promise = run(path, decode, controller.signal).then(
        (result) => {
          if (result.ok && cacheMs[path.kind] > 0 && seq > track.written && !(path.kind === "block" && isAbsent(result.value))) {
            track.written = seq;
            cache.set(key, result.value, clock.now() + cacheMs[path.kind]);
          }
          settle();
          return result;
        },
        () => {
          settle();
          return failure("unexpected", 0);
        },
      );
      if (!options.fresh) inFlight.set(key, shared);
      return (await join(shared, options.signal)) as ReadResult<T>;
    } catch {
      return failure("unexpected", 0);
    }
  }

  return {
    network,
    mapping: (programId, mapping, key, opts) => read(mappingPath(programId, mapping, key), decodeMapping, opts),
    programText: (programId, opts) => read(programPath(programId), decodeProgram, opts),
    programEdition: (programId, opts) => read(editionPath(programId), decodeEdition, opts),
    latestHeight: (opts) => read({ ok: true, value: heightPath() }, decodeHeight, opts),
    transactionStatus: (id, opts) => read(isTransactionId(id) ? transactionPath(id) : { ok: false, reason: "bad_transaction_id" }, decodeTransaction, opts),
    blockTime: (height, opts) => read(blockPath(height), decodeBlockTime(height, network), opts),
    clearCache: () => cache.clear(),
  };
}

// What each read expects the explorer's JSON to be (checked against the live explorer, README).

const isAbsent = (value: unknown): boolean => typeof value === "object" && value !== null && (value as { present?: unknown }).present === false;

function decodeMapping(json: unknown): Decoded<MappingValue> {
  if (json === null) return yes(ABSENT);
  if (typeof json !== "string") return no;
  const value = parseValue(json);
  return value.ok ? yes({ present: true, text: json, value: value.value }) : no;
}

function decodeProgram(json: unknown): Decoded<ProgramText> {
  if (json === null) return yes(ABSENT);
  return typeof json === "string" && /^\s*(import|program)\s/.test(json) ? yes({ present: true, text: json }) : no;
}

function decodeEdition(json: unknown): Decoded<ProgramEdition> {
  if (json === null) return yes(ABSENT);
  return typeof json === "number" && Number.isInteger(json) && json >= 0 && json <= 0xffff ? yes({ present: true, edition: json }) : no;
}

function decodeHeight(json: unknown): Decoded<number> {
  return typeof json === "number" && Number.isSafeInteger(json) && json >= 0 && json <= 0xffff_ffff ? yes(json) : no;
}

function decodeTransaction(json: unknown): Decoded<TransactionStatus> {
  if (json === null) return yes(ABSENT);
  if (typeof json !== "object" || Array.isArray(json)) return no;
  const { status, type } = json as { status?: unknown; type?: unknown };
  if (status !== "accepted" && status !== "rejected") return no;
  if (type !== "execute" && type !== "deploy" && type !== "fee") return no;
  return yes({ present: true, status, type });
}

/**
 * The latest block timestamp taken as real: 2100-01-01 UTC. The earliest is the network's own
 * genesis timestamp (`Network.genesisTimestamp`). Outside them the answer is not a block of this
 * network. A time inside them can still be in the future; the caller compares it with its clock.
 */
export const MAX_BLOCK_TIMESTAMP = 4_102_444_800;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * A block as the explorer sends it: an object whose `header.metadata` holds `network`, `height` and
 * `timestamp` (whole seconds). The network must be the client's and the height the one asked for,
 * so an answer for another block or another network is never taken for this one. Everything else
 * in the block is ignored.
 */
function decodeBlockTime(height: number, net: Network): Decoder<BlockTime> {
  return (json) => {
    if (json === null) return yes(ABSENT);
    if (!isObject(json) || !isObject(json.header) || !isObject(json.header.metadata)) return no;
    const { network, height: at, timestamp } = json.header.metadata;
    if (network !== net.networkId || !isHeight(at) || at !== height) return no;
    if (typeof timestamp !== "number" || !Number.isSafeInteger(timestamp) || timestamp < net.genesisTimestamp || timestamp > MAX_BLOCK_TIMESTAMP) return no;
    return yes({ present: true, height, timestamp });
  };
}
