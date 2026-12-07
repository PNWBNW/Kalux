"use client";

// The sample build's source.ts. The screenshot run copies this file over source.ts in a throwaway
// copy of the app, and builds that copy; the app itself never imports it. Every label then reads
// the made-up marks in sample_marks.ts through @kalux/chain's own readers, and carries the Sample
// tag.

import type { ChainContext } from "@kalux/chain";
import { sampleMarksChain } from "./sample_marks";

let made: ChainContext | null = null;

export function useMarkChain(): ChainContext | null {
  made ??= sampleMarksChain({ delayMs: 150 });
  return made;
}

export const SAMPLE_BUILD: boolean = true;
