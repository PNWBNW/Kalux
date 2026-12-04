"use client";

// The sample build's source.ts. The browser tests copy this file over source.ts in a throwaway copy
// of the app, and build that copy; the app itself never imports it. Every page then reads the
// made-up directory in sample_directory.ts through @kalux/chain's own readers, and says it is a
// sample.

import type { ChainContext } from "@kalux/chain";
import { useEffect, useState } from "react";
import { SAMPLE_BUSINESS, SAMPLE_BUSINESS_NAME, sampleChain } from "./sample_directory";

export type DirectorySource = {
  readonly chain: ChainContext | null;
  readonly sampleBusiness: string | null;
  readonly sampleName: string | null;
};

let made: Promise<ChainContext> | null = null;

export function useDirectorySource(): DirectorySource {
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
  return { chain, sampleBusiness: SAMPLE_BUSINESS, sampleName: SAMPLE_BUSINESS_NAME };
}

export const SAMPLE_BUILD: boolean = true;
