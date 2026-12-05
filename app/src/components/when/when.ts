// When something on the chain happened, in words: from the block's own timestamp once it has been
// read from the network, and from block heights at a fixed pace until then (or when it cannot be).
//
// Two kinds of answer, never mixed up:
//
//   read       the block's timestamp, as its header records it. "3 days ago", "December 1, 2026".
//   estimate   counted from block heights at SECONDS_PER_BLOCK. Blocks come faster than that (2.1
//              to 2.5 s on 2026-12-04), so an estimate runs old; it says "about", and it never
//              becomes a date: a date counted back that way can name the wrong day or month.
//
// Pure: the time now, the time zone and the block times are all given.

import { ago as estimateAgo, roughly } from "../jobs/board";

/** What is known of a block's time: its timestamp (whole seconds since 1970 UTC), or nothing yet. */
export type BlockTimeOf = { readonly kind: "read"; readonly timestamp: number } | { readonly kind: "estimate" };

export const ESTIMATE: BlockTimeOf = Object.freeze({ kind: "estimate" });

const HOUR = 3_600;
const DAY = 86_400;

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n.toLocaleString("en-US")} ${many}`);

/** Whole seconds between a block's timestamp and now; never below 0 (a device clock a little behind). */
const since = (timestamp: number, nowMs: number): number => Math.max(0, Math.floor(nowMs / 1000) - timestamp);

/** A length of time already passed, in whole units, rounded down so it never says more than it was. */
export function elapsed(seconds: number): string {
  if (seconds < HOUR) return "less than an hour";
  if (seconds < DAY) return count(Math.floor(seconds / HOUR), "hour", "hours");
  return count(Math.floor(seconds / DAY), "day", "days");
}

/**
 * How long ago the block at `at` was made. With its time read: "3 days ago". Without it: the
 * estimate from heights, seen from `height` (the chain's height when the page was read), "about 3
 * days ago".
 */
export function agoWords(at: number, height: number, time: BlockTimeOf, nowMs: number): string {
  if (time.kind === "read") return `${elapsed(since(time.timestamp, nowMs))} ago`;
  return estimateAgo(at, height);
}

/** A block's day as a date in the given time zone (the device's own when left out): "December 1, 2026". */
export function dateWords(timestamp: number, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric", ...(timeZone ? { timeZone } : {}) }).format(new Date(timestamp * 1000));
}

/** The date and time as a machine reads it, for a `<time>` element's dateTime. */
export const isoOf = (timestamp: number): string => new Date(timestamp * 1000).toISOString();

/**
 * Since when, for a card: the date its block was made, once read. Until then an estimate of how
 * long ago, from the chain's height when that is known ("about 3 days ago"), never a date; and
 * with neither, null (the card then shows only its block).
 */
export function sinceWords(at: number, height: number | null, time: BlockTimeOf, timeZone?: string): string | null {
  if (time.kind === "read") return dateWords(time.timestamp, timeZone);
  if (height === null) return null;
  return at >= height ? "just now" : `${roughly(height - at)} ago`;
}
