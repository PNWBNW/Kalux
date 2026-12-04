"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useReducer, useSyncExternalStore } from "react";
import { type AddressKey, type AddressParams, type Rewrite, addressOf, movedToFragment } from "./fragment";

// A page's identifiers, read from the fragment of its address, and read again whenever the
// fragment changes without a reload:
// - typed or pasted in the address bar, or Back and Forward: the browser's hashchange and popstate;
// - a link in the app to the same page with other identifiers: the router changes the address
//   after it renders, so the page asks again once that is done. The router gives a new
//   `useSearchParams()` object on every change of address, the fragment included, which is the
//   signal; the query itself is never read here.
//
// A page opened from an old link (identifiers in the query) reads them all the same, and soon
// after its address is replaced with the fragment form (`useMoveToFragment`), without a reload
// and without a new history entry.
//
// The hook calls `useSearchParams`, so a page that uses it renders it inside a Suspense boundary,
// as the pages did before: the static export then renders it in the browser only.

function subscribe(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
  };
}

const currentHref = (): string => window.location.href;
const notInBrowser = (): null => null;

/**
 * Replaces an old link's address with the fragment form, once the router is listening (the next
 * task after the page is shown), keeping the history entry. Runs again when `href` changes.
 */
export function useMoveToFragment(keys: readonly AddressKey[], rewrite?: Rewrite, href?: string | null): void {
  const joined = keys.join(",");
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const to = movedToFragment(window.location.href, joined.split(",") as AddressKey[], rewrite);
      // A null state lets the router copy its own state into the entry and take the new address.
      if (to !== null) window.history.replaceState(null, "", to);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [joined, rewrite, href]);
}

/**
 * The identifiers of this page's address, from its fragment; null until the page runs in a
 * browser. A change of fragment gives a new value without a reload.
 */
export function useAddress(keys: readonly AddressKey[]): AddressParams | null {
  const navigated = useSearchParams();
  const href = useSyncExternalStore(subscribe, currentHref, notInBrowser);
  const [, readAgain] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (href !== null && window.location.href !== href) readAgain();
  }, [navigated, href]);
  useMoveToFragment(keys, undefined, href);
  const joined = keys.join(",");
  return useMemo(() => (href === null ? null : addressOf(href, joined.split(",") as AddressKey[])), [href, joined]);
}
