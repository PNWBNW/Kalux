"use client";

// The jobs pages' reads, as React state: each read is stopped when the page it belongs to goes
// away or starts another, and a stopped read never writes to the screen.

import type { ChainContext, ChainPosting } from "@kalux/chain";
import type { PostingId } from "@kalux/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Failure, type ListKind, type PostingList, nextPage, readOne } from "./board";

export type ListPhase = "first" | "idle" | "more" | "failed" | "not_live";

export type ListState = { readonly list: PostingList | null; readonly phase: ListPhase; readonly failure: Failure | null };

const START: ListState = { list: null, phase: "first", failure: null };

/** A list of postings read a page at a time: the first page at once, the next on `more()`. */
export function usePostingList(chain: ChainContext | null, which: ListKind | null): { state: ListState; more: () => void; retry: () => void } {
  const [state, setState] = useState<ListState>(START);
  const running = useRef<AbortController | null>(null);
  const key = which === null ? "" : which.kind === "board" ? "board" : `business:${which.account}`;
  // The list to read, kept by its key so a new object for the same list does not start it again.
  const whichRef = useRef(which);
  whichRef.current = which;

  const load = useCallback(
    (from: PostingList | null) => {
      const which = whichRef.current;
      if (!chain || !which || key === "") return;
      running.current?.abort();
      const stop = new AbortController();
      running.current = stop;
      setState((s) => ({ list: from ? s.list : null, phase: from ? "more" : "first", failure: null }));
      void nextPage(chain, which, from, stop.signal).then((r) => {
        if (stop.signal.aborted || r.kind === "aborted") return;
        if (r.kind === "ok") setState({ list: r.value, phase: "idle", failure: null });
        else if (r.kind === "not_live") setState({ list: null, phase: "not_live", failure: null });
        else setState((s) => ({ list: s.list, phase: "failed", failure: r.failure }));
      });
    },
    [chain, key],
  );

  useEffect(() => {
    load(null);
    return () => running.current?.abort();
  }, [load]);

  const more = useCallback(() => load(state.list), [load, state.list]);
  return { state, more, retry: more };
}

export type OneState =
  | { readonly phase: "loading" }
  | { readonly phase: "ready"; readonly posting: ChainPosting | null }
  | { readonly phase: "not_live" }
  | { readonly phase: "failed"; readonly failure: Failure };

/** One posting, read when its address is known; null for an address the query did not give. */
export function usePosting(chain: ChainContext | null, poster: string | null, id: PostingId | null): { state: OneState; retry: () => void } {
  const [state, setState] = useState<OneState>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!chain || !poster || !id) return;
    const stop = new AbortController();
    setState({ phase: "loading" });
    void readOne(chain, poster, id, stop.signal).then((r) => {
      if (stop.signal.aborted || r.kind === "aborted") return;
      if (r.kind === "ok") setState({ phase: "ready", posting: r.value });
      else if (r.kind === "not_live") setState({ phase: "not_live" });
      else setState({ phase: "failed", failure: r.failure });
    });
    return () => stop.abort();
  }, [chain, poster, id, attempt]);
  return { state, retry: () => setAttempt((n) => n + 1) };
}
