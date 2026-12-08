// The words for when something on the chain happened.
//
// Rules (when.test.tsx holds them): a time read from a block's own timestamp is said plainly; a
// time worked out from block heights says "about" and is never a date; no em dash; no word from
// fishing.

import { BLOCKS_PER_DAY } from "@kalux/chain";
import { SECONDS_PER_BLOCK } from "../jobs/board";

export const WHEN = {
  /** Under a list or a page whose past times come from block times. */
  note: `Past times come from each block's own time on the network. Until that is read, or if it cannot be, a time is worked out from block heights at about ${SECONDS_PER_BLOCK} seconds a block and is an estimate. Times still to come are estimates too: worked out from the pace the chain kept over its last ${BLOCKS_PER_DAY.toLocaleString("en-US")} blocks, or counted in days of ${BLOCKS_PER_DAY.toLocaleString("en-US")} blocks when that pace cannot be read.`,
  /** A posting's or listing's page: how long ago, and the day. */
  agoOn: (ago: string, date: string) => `${ago}, on ${date}`,
  card: {
    /** The card's row for when it was issued. */
    since: "Card issued",
    /** The card's row for its block. */
    block: "Block",
    blockNumber: (h: number) => h.toLocaleString("en-US"),
    /** Under the card, once its block's time is read. */
    readNote: "The date is the one the card's block records.",
    /** Under the card, while its block's time is not read. */
    estimateNote: "The block's own time has not been read, so how long ago is an estimate from block heights, not a date.",
    /** Under the card, with neither. */
    blockOnlyNote: "The block's own time has not been read yet.",
  },
} as const;
