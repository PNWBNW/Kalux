"use client";

// The jobs pages' reads, as React state: each read is stopped when the page it belongs to goes
// away or starts another, and a stopped read never writes to the screen.

import type { ChainContext, ChainPosting } from "@kalux/chain";
import type { PostingId } from "@kalux/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Failure, type ListKind, type PostingList, nextPage, readOne } from "./board";
import { dropList, keepList, keepScroll, keptList, takeScroll } from "./list_cache";

export type ListPhase = "first" | "idle" | "more" | "refresh" | "failed" | "not_live";

export type ListState = { readonly list: PostingList | null; readonly phase: ListPhase; readonly failure: Failure | null };

const START: ListState = { list: null, phase: "first", failure: null };

/** Whether a read is under way that a second press of "Load more" or "Read again" should wait for. */
export const busy = (phase: ListPhase): boolean => phase === "first" || phase === "more" || phase === "refresh";

/** The key a list is kept under in this tab's memory. */
export const listKey = (which: ListKind | null): string => (which === null ? "" : which.kind === "board" ? "board" : `business:${which.account}`);

export type PostingListHandle = {
  readonly state: ListState;
  /** Reads the next, older page. Does nothing while a read is under way. */
  readonly more: () => void;
  /** Starts the list again from the newest posting, at the chain's height now, keeping what is shown until it arrives. */
  readonly refresh: () => void;
  /** Tries the read that failed again. */
  readonly retry: () => void;
  /** Notes where the person had scrolled to, as they open a posting from the list. */
  readonly leaving: () => void;
};

/**
 * A list of postings read a page at a time: the first page at once, the next on `more()`. The pages
 * read are kept in this tab's memory (list_cache.ts), so coming back to the list shows it as it was
 * left, at the same place, without reading it again.
 */
export function usePostingList(chain: ChainContext | null, which: ListKind | null): PostingListHandle {
  const [state, setState] = useState<ListState>(START);
  const running = useRef<AbortController | null>(null);
  const key = listKey(which);
  // The list to read, kept by its key so a new object for the same list does not start it again.
  const whichRef = useRef(which);
  whichRef.current = which;
  const stateRef = useRef(state);
  stateRef.current = state;
  const failed = useRef<"more" | "refresh">("more");
  const restore = useRef(false);

  const load = useCallback(
    (mode: "first" | "more" | "refresh") => {
      const which = whichRef.current;
      if (!chain || !which || key === "") return;
      const from = mode === "more" ? stateRef.current.list : null;
      running.current?.abort();
      const stop = new AbortController();
      running.current = stop;
      setState((s) => ({ list: mode === "first" ? null : s.list, phase: mode === "more" && s.list === null ? "first" : mode, failure: null }));
      void nextPage(chain, which, from, stop.signal).then((r) => {
        if (stop.signal.aborted || r.kind === "aborted") return;
        if (r.kind === "ok") {
          keepList(chain, key, r.value);
          setState({ list: r.value, phase: "idle", failure: null });
        } else if (r.kind === "not_live") {
          dropList(chain, key);
          setState({ list: null, phase: "not_live", failure: null });
        } else {
          failed.current = mode === "refresh" ? "refresh" : "more";
          setState((s) => ({ list: s.list, phase: "failed", failure: r.failure }));
        }
      });
    },
    [chain, key],
  );

  useEffect(() => {
    if (!chain || key === "") return;
    const kept = keptList(chain, key);
    if (kept) {
      restore.current = true;
      setState({ list: kept, phase: "idle", failure: null });
    } else {
      load("first");
    }
    return () => running.current?.abort();
  }, [chain, key, load]);

  // Back at a kept list: once its rows are on the screen, scroll to where the person left it.
  useEffect(() => {
    if (!restore.current || !chain || state.list === null) return;
    restore.current = false;
    const y = takeScroll(chain, key);
    if (y !== null && typeof window !== "undefined") window.requestAnimationFrame(() => window.scrollTo(0, y));
  }, [chain, key, state.list]);

  const more = useCallback(() => {
    if (!busy(stateRef.current.phase)) load("more");
  }, [load]);
  const refresh = useCallback(() => {
    if (!busy(stateRef.current.phase)) load("refresh");
  }, [load]);
  const retry = useCallback(() => load(failed.current === "refresh" ? "refresh" : "more"), [load]);
  const leaving = useCallback(() => {
    if (chain && key !== "" && typeof window !== "undefined") keepScroll(chain, key, window.scrollY);
  }, [chain, key]);
  return { state, more, refresh, retry, leaving };
}

export type OneState =
  | { readonly phase: "loading" }
  | { readonly phase: "ready"; readonly posting: ChainPosting | null }
  | { readonly phase: "not_live" }
  | { readonly phase: "failed"; readonly failure: Failure };

/** One posting, read when its address is known; null for an address the fragment did not give. */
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
