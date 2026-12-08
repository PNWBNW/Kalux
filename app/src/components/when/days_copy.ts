// The words every page uses for a program's "day" and for a countdown whose pace was not read.
//
// Rules (days.test.ts holds them): a length offered in days says once that a day here is 28,800
// blocks and about how long that is at the pace measured on testnet; a countdown either comes from
// the pace read from the chain or says it is counted in days of 28,800 blocks and that blocks come
// faster today. No em dash; no word from fishing.

import { BLOCKS_PER_DAY } from "@kalux/chain";
import { type Until, dayHours } from "./days";

/** The pace testnet kept over the 28,800 blocks before 2026-12-08 (blocks 22,311,548 to 22,340,348). */
export const MEASURED_PACE = { seconds: 2.18, on: "December 8, 2026" } as const;

const BLOCKS = BLOCKS_PER_DAY.toLocaleString("en-US");

export const DAY_WORDS = {
  /** The blocks in a program day, as written: "28,800". */
  blocks: BLOCKS,
  /** Said once wherever a page offers a length in days. */
  dayHere: `A day here is ${BLOCKS} blocks, about ${dayHours(MEASURED_PACE.seconds)} hours at today's pace (a block about every ${MEASURED_PACE.seconds.toFixed(1)} seconds on testnet, ${MEASURED_PACE.on}), not 24 hours.`,
  /** After a countdown counted in days of 28,800 blocks, because the pace could not be read. */
  faster: "Blocks come faster than one every 3 seconds today, so that is less time.",
  /** A number of program days, exactly: "7 days of 28,800 blocks". */
  blockDays: (days: number) => (days === 1 ? `1 day of ${BLOCKS} blocks` : `${days.toLocaleString("en-US")} days of ${BLOCKS} blocks`),
} as const;

/** How many 24-hour days `days` program days come to at the measured pace, rounded. */
export const realDays = (days: number): number => Math.round((days * BLOCKS_PER_DAY * MEASURED_PACE.seconds) / 86_400);

/** The first letter in capitals. */
export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A countdown sentence, with the line that blocks come faster today when its pace was not read. */
export const withPace = (until: Until, sentence: string): string => (until.measured ? sentence : `${sentence}. ${DAY_WORDS.faster}`);
