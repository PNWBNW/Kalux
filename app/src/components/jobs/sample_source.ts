"use client";

// The sample build's source.ts. The browser tests copy this file over source.ts in a throwaway
// copy of the app, and build that copy; the app itself never imports it. Every page then reads the
// made-up board in sample_board.ts through @kalux/chain's own readers, and says it is a sample.

import type { ChainContext } from "@kalux/chain";
import { useEffect, useState } from "react";
import { SAMPLE_BUSINESS, sampleChain } from "./sample_board";

export type JobsSource = {
  readonly chain: ChainContext | null;
  readonly sampleBusiness: string | null;
};

let made: Promise<ChainContext> | null = null;

export function useJobsSource(): JobsSource {
  const [chain, setChain] = useState<ChainContext | null>(null);
  useEffect(() => {
    let current = true;
    made ??= sampleChain({ delayMs: 150 });
    void made.then((c) => {
      if (current) setChain(c);
    });
    return () => {
      current = false;
    };
  }, []);
  return { chain, sampleBusiness: SAMPLE_BUSINESS };
}

export const SAMPLE_BUILD: boolean = true;
