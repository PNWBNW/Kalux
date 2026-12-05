"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useReducer, useSyncExternalStore } from "react";
import { type AddressParams, addressOf } from "./fragment";

// A page's identifiers, read from the fragment of its address, and read again whenever the
// fragment changes without a reload:
// - typed or pasted in the address bar, or Back and Forward: the browser's hashchange and popstate;
// - a link in the app to the same page with other identifiers: the router changes the address
//   after it renders, so the page asks again once that is done. The router gives a new
//   `useSearchParams()` object on every change of address, the fragment included, which is the
//   signal; the query itself is not read.
//
// `useAddress` calls `useSearchParams`, so a page that uses it renders it inside a Suspense boundary,
// as the pages did before: the static export then renders it in the browser only.

/** What `useAddress` needs of a window: its address, and the two events that say it changed. */
export type AddressWindow = {
  readonly location: { readonly href: string };
  addEventListener(type: "hashchange" | "popstate", listener: () => void): void;
  removeEventListener(type: "hashchange" | "popstate", listener: () => void): void;
};

/** Calls `onChange` when the browser changes the address without a reload; returns how to stop. */
export function watchAddress(win: AddressWindow, onChange: () => void): () => void {
  win.addEventListener("hashchange", onChange);
  win.addEventListener("popstate", onChange);
  return () => {
    win.removeEventListener("hashchange", onChange);
    win.removeEventListener("popstate", onChange);
  };
}

/**
 * Whether the address moved on from the one the page last read with no event to say so: the
 * router's own navigation to the same page, seen after it has rendered.
 */
export const movedOn = (read: string | null, win: AddressWindow): boolean => read !== null && win.location.href !== read;

const subscribe = (onChange: () => void): (() => void) => watchAddress(window, onChange);
const currentHref = (): string => window.location.href;
const notInBrowser = (): null => null;

/**
 * The identifiers of this page's address, from its fragment; null until the page runs in a
 * browser. A change of fragment gives a new value without a reload.
 */
export function useAddress(): AddressParams | null {
  const navigated = useSearchParams();
  const href = useSyncExternalStore(subscribe, currentHref, notInBrowser);
  const [, readAgain] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (movedOn(href, window)) readAgain();
  }, [navigated, href]);
  return useMemo(() => (href === null ? null : addressOf(href)), [href]);
}
