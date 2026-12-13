"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { PLACES } from "./copy";

// The app's places, in the second row of the top bar. From 640px every place sits in the row.
// Below that the row has room for three: the places a person goes back to most (Messages and
// Profile, as docs/design/DESIGN.md asks) stay, and the rest fold into one button that opens a short list
// under it. The button is named for the current page when that page is one of the folded places,
// and marked current like a link; otherwise it says "More".
//
// A plain disclosure, like the landing page's menu (layout/PhoneMenu.tsx): aria-expanded on the
// button, no focus trap; it closes on Escape (focus back to the button), on a choice, on a press
// outside it, or when focus leaves it.

export type Place = {
  readonly href: string;
  readonly label: string;
  /** Other paths that belong to this place (the card pages belong to the directory). */
  readonly also?: readonly string[];
};

/** Whether `pathname` is in `place`: its own path or one under it, or one of its other paths. */
export function isCurrent(place: Place, pathname: string): boolean {
  const path = pathname.endsWith("/") ? pathname : `${pathname}/`;
  return [place.href, ...(place.also ?? [])].some((p) => path.startsWith(p));
}

/** The current place's href, the first that matches, or null. */
export function currentPlace(places: readonly Place[], pathname: string): string | null {
  return places.find((p) => isCurrent(p, pathname))?.href ?? null;
}

const LINK =
  "inline-flex min-h-11 items-center whitespace-nowrap border-b-2 border-transparent px-3 text-step--1 font-semibold text-muted hover:text-primary aria-[current=page]:border-primary aria-[current=page]:text-text";

/**
 * `places` in order; the last `keep` of them stay in the row on a phone and the others fold into
 * the button. With `keep` equal to the number of places nothing folds.
 */
export function PlacesNav({ label, places, pathname, keep }: { label: string; places: readonly Place[]; pathname: string; keep: number }) {
  const current = currentPlace(places, pathname);
  const folded = places.slice(0, Math.max(0, places.length - keep));
  const kept = places.slice(places.length - Math.min(keep, places.length));
  const link = (p: Place, extra = "") => (
    <Link href={p.href} aria-current={p.href === current ? "page" : undefined} className={`${LINK} ${extra}`}>
      {p.label}
    </Link>
  );
  return (
    <nav aria-label={label} className="border-t border-line">
      {/* From 640px: every place in one row. */}
      <ul className={`page ${folded.length > 0 ? "hidden sm:flex" : "flex"} flex-wrap gap-x-1`}>
        {places.map((p) => (
          <li key={p.href}>{link(p)}</li>
        ))}
      </ul>
      {/* Below 640px: the folded places behind one button, then the kept ones. */}
      {folded.length > 0 ? (
        // Wraps rather than run off the side when the text is large: the row may become two.
        <div className="page flex flex-wrap items-center justify-between gap-1 sm:hidden">
          <FoldedPlaces places={folded} current={current} />
          <ul className="flex flex-wrap gap-x-1">
            {kept.map((p) => (
              <li key={p.href}>{link(p)}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </nav>
  );
}

function FoldedPlaces({ places, current }: { places: readonly Place[]; current: string | null }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLUListElement>(null);
  const listId = useId();
  const here = places.find((p) => p.href === current) ?? null;

  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) => target instanceof Node && (button.current?.contains(target) || panel.current?.contains(target));
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    const onPress = (event: PointerEvent) => {
      if (!inside(event.target)) setOpen(false);
    };
    const onFocus = (event: FocusEvent) => {
      if (!inside(event.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
      document.removeEventListener("focusin", onFocus);
    };
  }, [open]);

  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        data-current={here ? "true" : undefined}
        onClick={() => setOpen((was) => !was)}
        className="inline-flex min-h-11 cursor-pointer items-center gap-1 whitespace-nowrap border-b-2 border-transparent px-3 text-step--1 font-semibold text-muted hover:text-primary data-[current=true]:border-primary data-[current=true]:text-text"
      >
        <span>{here ? here.label : PLACES.more}</span>
        {here ? <span className="sr-only">, {PLACES.moreLabel}</span> : null}
        {open ? <ChevronUp aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0" /> : <ChevronDown aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0" />}
      </button>
      <ul
        ref={panel}
        id={listId}
        aria-label={PLACES.moreLabel}
        hidden={!open}
        className="absolute left-0 top-full z-50 mt-1 min-w-48 rounded-md border border-line bg-surface py-1 shadow-float"
      >
        {places.map((p) => (
          <li key={p.href}>
            <Link
              href={p.href}
              aria-current={p.href === current ? "page" : undefined}
              onClick={() => setOpen(false)}
              className="flex min-h-11 items-center px-4 font-medium text-text hover:text-primary aria-[current=page]:font-bold aria-[current=page]:text-primary"
            >
              {p.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
