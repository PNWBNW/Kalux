// Made-up block times for the sample build and the tests, never for the real one.
//
// The sample chains (jobs/sample_board.ts, directory/sample_directory.ts) answer `block/<height>`
// from here: a block shaped like the explorer's, whose timestamp counts back from the moment the
// sample was made at SAMPLE_SECONDS_PER_BLOCK, close to the pace testnet kept on 2026-12-04
// (2.45 s). The real build never holds this file: only those two files import it (when.test.tsx
// holds that, and that the exported site carries its marker nowhere).

import { NETWORKS } from "@kalux/chain";

/** The sample chain's pace, in seconds a block. */
export const SAMPLE_SECONDS_PER_BLOCK = 2.45;

/** A marker in every sample block, so a test can prove the real build holds none. */
export const SAMPLE_BLOCK_MARKER = "sample-block-time";

const BLOCK = /^block\/(\d+)$/;

/**
 * The explorer's answer for `path` when it asks for one block, or undefined for any other path.
 * Heights above `tip` are not made yet (null, as the explorer's 404 reads); `missing` heights
 * answer null too, to show a block whose time could not be read.
 */
export function sampleBlockAnswer(path: string, tip: number, nowSeconds: number, missing: ReadonlySet<number> = new Set()): unknown {
  const m = BLOCK.exec(path);
  if (!m) return undefined;
  const height = Number(m[1]);
  if (height > tip || missing.has(height)) return null;
  return {
    block_hash: SAMPLE_BLOCK_MARKER,
    header: { metadata: { network: NETWORKS.testnet.networkId, height, timestamp: Math.round(nowSeconds - (tip - height) * SAMPLE_SECONDS_PER_BLOCK) } },
  };
}
