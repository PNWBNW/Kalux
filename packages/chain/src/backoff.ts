// How long to wait before trying a read again.
//
// Exponential with jitter: before retry n (0 for the first retry) the ceiling is
// min(maxDelayMs, baseDelayMs * 2^n), and the wait is half the ceiling plus a random share of the
// other half, so it is never zero and two clients drift apart. A Retry-After header from the
// explorer raises the wait to what it asks, when that is within `maxRetryAfterMs`.

export type BackoffSettings = {
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
};

/** The wait before retry `n`, given a random number in [0, 1). */
export function backoffDelay(n: number, settings: BackoffSettings, random: number): number {
  const ceiling = Math.min(settings.maxDelayMs, settings.baseDelayMs * 2 ** n);
  const r = Number.isFinite(random) ? Math.min(Math.max(random, 0), 1) : 0;
  return Math.round(ceiling / 2 + (r * ceiling) / 2);
}

/**
 * A Retry-After header in milliseconds: either whole seconds ("120") or an HTTP date, measured
 * from `nowMs` (the client's clock in epoch milliseconds). Null when absent or unreadable; zero
 * for a date already past.
 */
export function parseRetryAfter(header: string | null, nowMs: number): number | null {
  if (header === null) return null;
  const text = header.trim();
  if (/^\d{1,9}$/.test(text)) return Number(text) * 1000;
  if (!/^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(text)) return null;
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : Math.max(0, at - nowMs);
}
