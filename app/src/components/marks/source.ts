"use client";

// Where a mark is read from: the open account's chain (the app's own explorer client and program
// table), in which the marks program is absent until it is deployed, so today no page reads or
// draws a mark, and none is guessed.
//
// sample_source.ts has the same exports and reads the made-up marks in sample_marks.ts instead.
// Nothing in the app imports it: the screenshot run copies it over this file in a throwaway copy
// of the app before building it there, so the real build never holds the sample (marks.test.tsx
// holds that).

import type { ChainContext } from "@kalux/chain";
import { useAccountIfAny } from "../app/session";

export function useMarkChain(): ChainContext | null {
  return useAccountIfAny()?.chain ?? null;
}

/** Whether this build shows the sample marks. False here, in every real build. */
export const SAMPLE_BUILD: boolean = false;
