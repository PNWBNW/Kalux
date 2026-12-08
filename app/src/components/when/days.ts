// How long until a height, in words, for every countdown a page shows (days left to accept an
// offer, to review a job, until a posting or an opportunity closes, until a mark ends).
//
// The programs count a day as 28,800 blocks, which is 24 hours only at one block every 3 seconds.
// Blocks come faster than that (testnet made one about every 2.18 seconds on 2026-12-08), so a
// program's "day" is about 17 hours today. A countdown therefore never divides by 28,800 and calls
// the result days:
//
//   measured   the pace the chain kept over its last 28,800 blocks, read from two blocks' own
//              times (block_times.ts). "about 5 days", "about 17 hours".
//   block days the pace could not be read. The words count days of 28,800 blocks and say so
//              ("about 7 days of 28,800 blocks"); the page adds the pace measured on testnet and
//              that this is likely less time (days_copy.ts).
//
// Pure: the pace is given.

import { BLOCKS_PER_DAY } from "@kalux/chain";

/** A length still to come, in words, and whether it comes from the measured pace. */
export type Until = { readonly measured: boolean; readonly words: string };

const HOUR_S = 3_600;
const DAY_S = 86_400;
/** An hour of blocks at the slowest pace the programs assume (3 seconds a block). */
const HOUR_BLOCKS = BLOCKS_PER_DAY / 24;
const BLOCKS = BLOCKS_PER_DAY.toLocaleString("en-US");

/** Seconds a block below or above which a pace is not believed (a wrong or hostile explorer). */
export const PACE_MIN_S = 0.5;
export const PACE_MAX_S = 30;

/** Whether `pace` (seconds a block) is one a countdown may use. */
export const usablePace = (pace: number | null): pace is number => pace !== null && Number.isFinite(pace) && pace >= PACE_MIN_S && pace <= PACE_MAX_S;

/** A length of time still to come, rounded, always "about" (or "less than an hour"). */
export function ahead(seconds: number): string {
  if (seconds < HOUR_S) return "less than an hour";
  if (seconds < DAY_S) {
    const hours = Math.round(seconds / HOUR_S);
    return hours === 1 ? "about an hour" : hours === 24 ? "about a day" : `about ${hours} hours`;
  }
  const days = Math.round(seconds / DAY_S);
  return days === 1 ? "about a day" : `about ${days.toLocaleString("en-US")} days`;
}

/**
 * How long `blocks` blocks from now is. With a usable pace: that many blocks at that pace ("about
 * 5 days"). Without one: counted in days of 28,800 blocks, which says so ("about 7 days of 28,800
 * blocks"), never as if those were 24-hour days.
 */
export function untilWords(blocks: number, pace: number | null): Until {
  const b = Math.max(0, blocks);
  if (usablePace(pace)) return { measured: true, words: ahead(b * pace) };
  // Fewer blocks than an hour at 3 seconds is less than an hour at any faster pace too.
  if (b < HOUR_BLOCKS) return { measured: false, words: "less than an hour" };
  if (b < BLOCKS_PER_DAY) return { measured: false, words: `less than a day of ${BLOCKS} blocks` };
  const days = Math.round(b / BLOCKS_PER_DAY);
  return { measured: false, words: days === 1 ? `about 1 day of ${BLOCKS} blocks` : `about ${days.toLocaleString("en-US")} days of ${BLOCKS} blocks` };
}

/** How long a program day (28,800 blocks) is at `pace`, in whole hours. */
export const dayHours = (pace: number): number => Math.round((BLOCKS_PER_DAY * pace) / HOUR_S);
