"use client";

// Where the directory pages read the chain from: the app's own explorer client and program table,
// which list the listings and cards programs as absent until they are deployed, so today every
// page says what opens when they are.
//
// sample_source.ts has the same exports and reads a made-up sample directory instead. Nothing in
// the app imports it: the browser tests copy it over this file in a throwaway copy of the app
// before building it there, so the real build never holds the sample (directory.test.tsx holds
// that).

import type { ChainContext } from "@kalux/chain";
import type { KeptPublish } from "../../directory/publish";
import { useAccount } from "../app/session";

export type DirectorySource = {
  /** What to read by, or null while it is being made. */
  readonly chain: ChainContext | null;
  /** In the sample build only: the made-up business account and name the account's own pages fall back to. */
  readonly sampleBusiness: string | null;
  readonly sampleName: string | null;
  /** In the sample build only: a made-up listing waiting to be sent, shown on "Your listings". */
  readonly sampleKept: KeptPublish | null;
};

export function useDirectorySource(): DirectorySource {
  const account = useAccount();
  return { chain: account.chain, sampleBusiness: null, sampleName: null, sampleKept: null };
}

/** Whether this build shows the sample directory. False here, in every real build. */
export const SAMPLE_BUILD: boolean = false;
