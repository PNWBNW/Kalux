"use client";

// The directory pages' reads, as React state: each read is stopped when the page it belongs to
// goes away or starts another, and a stopped read never writes to the screen.

import type { ChainContext, ListingKey } from "@kalux/chain";
import { useCallback, useEffect, useRef, useState } from "react";
import { type OwnCard, type ProfileCard, readOwnCard, readProfileCard } from "../../directory/card";
import { type Failure, type ListKind, type ListingList, type OneListing, listKey, nextPage, readOne } from "../../directory/directory";

export type ListPhase = "first" | "idle" | "more" | "refresh" | "failed" | "not_live";

export type ListState = { readonly list: ListingList | null; readonly phase: ListPhase; readonly failure: Failure | null };

const START: ListState = { list: null, phase: "first", failure: null };

/** Whether a read is under way that a second press of "Load more" or "Read again" should wait for. */
export const busy = (phase: ListPhase): boolean => phase === "first" || phase === "more" || phase === "refresh";

export type ListingListHandle = {
  readonly state: ListState;
  readonly more: () => void;
  readonly refresh: () => void;
  readonly retry: () => void;
};

/** A list of listings read a page at a time: the first page at once, the next on `more()`. */
export function useListingList(chain: ChainContext | null, which: ListKind | null): ListingListHandle {
  const [state, setState] = useState<ListState>(START);
  const running = useRef<AbortController | null>(null);
  const key = listKey(which);
  const whichRef = useRef(which);
  whichRef.current = which;
  const stateRef = useRef(state);
  stateRef.current = state;
  const failed = useRef<"more" | "refresh">("more");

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
        if (r.kind === "ok") setState({ list: r.value, phase: "idle", failure: null });
        else if (r.kind === "not_live") setState({ list: null, phase: "not_live", failure: null });
        else {
          failed.current = mode === "refresh" ? "refresh" : "more";
          setState((s) => ({ list: s.list, phase: "failed", failure: r.failure }));
        }
      });
    },
    [chain, key],
  );

  useEffect(() => {
    if (!chain || key === "") return;
    load("first");
    return () => running.current?.abort();
  }, [chain, key, load]);

  const more = useCallback(() => {
    if (!busy(stateRef.current.phase)) load("more");
  }, [load]);
  const refresh = useCallback(() => {
    if (!busy(stateRef.current.phase)) load("refresh");
  }, [load]);
  const retry = useCallback(() => {
    if (stateRef.current.list === null) load("first");
    else load(failed.current);
  }, [load]);
  return { state, more, refresh, retry };
}

/** One read that gives one value: loading, failed, not live, or done. */
export type OneState<T> =
  | { readonly phase: "loading" }
  | { readonly phase: "not_live" }
  | { readonly phase: "failed"; readonly failure: Failure }
  | { readonly phase: "done"; readonly value: T };

type Outcome<T> = { kind: "ok"; value: T } | { kind: "not_live" } | { kind: "aborted" } | { kind: "failed"; failure: Failure };

/** Runs `read` whenever `key` changes, and again on `retry()`. Null `key`: nothing is read. */
function useOne<T>(key: string | null, read: ((signal: AbortSignal) => Promise<Outcome<T>>) | null): { state: OneState<T>; retry: () => void } {
  const [state, setState] = useState<OneState<T>>({ phase: "loading" });
  const [round, setRound] = useState(0);
  const readRef = useRef(read);
  readRef.current = read;
  useEffect(() => {
    const fn = readRef.current;
    if (key === null || fn === null) return;
    const stop = new AbortController();
    setState({ phase: "loading" });
    void fn(stop.signal).then((r) => {
      if (stop.signal.aborted || r.kind === "aborted") return;
      if (r.kind === "ok") setState({ phase: "done", value: r.value });
      else if (r.kind === "not_live") setState({ phase: "not_live" });
      else setState({ phase: "failed", failure: r.failure });
    });
    return () => stop.abort();
  }, [key, round]);
  return { state, retry: useCallback(() => setRound((n) => n + 1), []) };
}

/** One listing by its checked address. */
export function useListing(chain: ChainContext | null, key: ListingKey | null) {
  const k = chain && key ? `${key.poster}:${key.id}` : null;
  return useOne<OneListing>(k, chain && key ? (signal) => readOne(chain, key, signal) : null);
}

/** The card under a registered name, as a profile shows it. */
export function useProfileCard(chain: ChainContext | null, name: string | null) {
  return useOne<ProfileCard>(chain && name ? name : null, chain && name ? (signal) => readProfileCard(chain, name, Date.now(), signal) : null);
}

/** This account's own card. `version` reads it again when it changes (after a write). */
export function useOwnCard(chain: ChainContext | null, name: string | null, linked: string | null, version: number) {
  return useOne<OwnCard>(chain ? `${name}:${linked}:${version}` : null, chain ? (signal) => readOwnCard(chain, name, linked, Date.now(), signal) : null);
}
