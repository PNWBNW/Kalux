"use client";

// Where the jobs pages read the chain from: the app's own explorer client and program table,
// which list the jobs program as absent until it is deployed, so today every page says what
// opens when it is.
//
// sample_source.ts has the same exports and reads a made-up sample board instead. Nothing in the
// app imports it: the browser tests copy it over this file in a throwaway copy of the app before
// building it there, so the real build never holds the sample (jobs.test.tsx holds that).

import type { ChainContext } from "@kalux/chain";
import { useAccount } from "../app/session";

export type JobsSource = {
  /** What to read by, or null while it is being made. */
  readonly chain: ChainContext | null;
  /** In the sample build only: the made-up business account "Your postings" falls back to. */
  readonly sampleBusiness: string | null;
};

export function useJobsSource(): JobsSource {
  const account = useAccount();
  return { chain: account.chain, sampleBusiness: null };
}

/** Whether this build shows the sample board. False here, in every real build. */
export const SAMPLE_BUILD: boolean = false;
