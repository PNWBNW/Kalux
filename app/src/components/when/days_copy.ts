// The words every page uses for a program's "day" and for a countdown whose pace was not read.
//
// Rules (days.test.tsx holds them): a length offered in days says once that a day here is 28,800
// blocks and about how long that is at the pace measured on testnet; a countdown either comes from
// the pace read from the chain or says it is counted in days of 28,800 blocks, gives the pace
// measured on testnet and when, and says that is likely less time. No em dash; no word from fishing.

import { BLOCKS_PER_DAY } from "@kalux/chain";
import { type Until, dayHours } from "./days";

/** The pace testnet kept over the 28,800 blocks before 2026-12-08 (blocks 22,311,548 to 22,340,348). */
export const MEASURED_PACE = { seconds: 2.18, on: "December 8, 2026" } as const;

const BLOCKS = BLOCKS_PER_DAY.toLocaleString("en-US");

export const DAY_WORDS = {
  /** The blocks in a program day, as written: "28,800". */
  blocks: BLOCKS,
  /** Said once wherever a page offers a length in days. */
  dayHere: `A day here is ${BLOCKS} blocks, about ${dayHours(MEASURED_PACE.seconds)} hours at today's pace (a block about every ${MEASURED_PACE.seconds} seconds on testnet, ${MEASURED_PACE.on}), not 24 hours.`,
  /**
   * After a countdown counted in days of 28,800 blocks, because the pace could not be read (or was
   * not believed). The page does not know the pace then, so it says only what was measured, and when.
   */
  faster: `On testnet a block came about every ${MEASURED_PACE.seconds} seconds on ${MEASURED_PACE.on}, so that is likely less time.`,
  /** A number of program days, exactly: "7 days of 28,800 blocks". */
  blockDays: (days: number) => (days === 1 ? `1 day of ${BLOCKS} blocks` : `${days.toLocaleString("en-US")} days of ${BLOCKS} blocks`),
} as const;

/** How many 24-hour days `days` program days come to at the measured pace, rounded. */
export const realDays = (days: number): number => Math.round((days * BLOCKS_PER_DAY * MEASURED_PACE.seconds) / 86_400);

/**
 * How long `blocks` blocks take at the measured pace, with the count: "about 45 minutes (1,200
 * blocks)" for the last stretch before a deadline in which this app no longer sends an acceptance
 * or a review. Under an hour, rounded to 5 minutes; from an hour, to the hour. Never "about an
 * hour" for 1,200 blocks: at the measured pace 1,200 blocks is 43.6 minutes, said as about 45
 * (rounded to 5 minutes).
 */
export function blocksTime(blocks: number): string {
  const minutes = (blocks * MEASURED_PACE.seconds) / 60;
  const count = `${blocks.toLocaleString("en-US")} ${blocks === 1 ? "block" : "blocks"}`;
  if (minutes < 2.5) return `less than 5 minutes (${count})`;
  if (minutes < 57.5) return `about ${Math.round(minutes / 5) * 5} minutes (${count})`;
  const hours = Math.round(minutes / 60);
  return `about ${hours === 1 ? "an hour" : `${hours.toLocaleString("en-US")} hours`} (${count})`;
}

/** The first letter in capitals. */
export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A countdown sentence, with the line giving the measured pace when its own pace was not read. */
export const withPace = (until: Until, sentence: string): string => (until.measured ? sentence : `${sentence}. ${DAY_WORDS.faster}`);
