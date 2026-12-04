"use client";

import { type ReactNode, type RefObject, useCallback, useEffect, useRef } from "react";
import type { ChainPosting } from "@kalux/chain";
import { Button } from "../ui/Button";
import { type Failure, type PostingList, type Row, firstNewRow } from "./board";
import { JOBS } from "./copy";
import { FailureBanner, GapCard, Reading } from "./parts";
import { PostingCard } from "./PostingCard";
import { type ListPhase, busy } from "./reads";

// What the board and a business's own list share: the grid of cards, the foot of the list (the
// next page, the end, a failure), and where keyboard focus goes after "Load more".
//
// "Load more" never turns itself off while it reads: a button that is turned off loses focus, and
// a keyboard user would be put back at the top of the page. It says it is busy and ignores a
// second press. When the page arrives, focus moves to the first posting it added; when nothing it
// added is shown, focus stays in the foot (the button, the retry, or the line saying the list ends).

/** The grid of cards. Each column can shrink below its content, so one long word never widens the list. */
export function PostingGrid({
  rows,
  total,
  showStatus = false,
  gridRef,
  onOpen,
  actions,
}: {
  rows: readonly Row[];
  total: number;
  showStatus?: boolean;
  gridRef?: RefObject<HTMLUListElement | null>;
  onOpen?: () => void;
  /** Links under each card, for the account that posted it (Your postings). */
  actions?: (posting: ChainPosting) => ReactNode;
}) {
  return (
    <ul
      ref={gridRef}
      className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3"
      onClickCapture={(e) => {
        if (onOpen && e.target instanceof Element && e.target.closest("a")) onOpen();
      }}
    >
      {rows.map((row) =>
        row.kind === "gap" ? (
          <li key={`gap-${row.index}`} data-index={row.index} tabIndex={-1} className="min-w-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid">
            <GapCard index={row.index} total={total} reason={row.reason} {...(row.failure ? { failure: row.failure } : {})} />
          </li>
        ) : (
          <li key={`${row.posting.key.poster}-${row.posting.key.id}`} data-index={row.index} className={actions ? "flex min-w-0 flex-col" : "min-w-0"}>
            {actions ? (
              <>
                <div className="flex-1">
                  <PostingCard posting={row.posting} name={row.name} showStatus={showStatus} />
                </div>
                {actions(row.posting)}
              </>
            ) : (
              <PostingCard posting={row.posting} name={row.name} showStatus={showStatus} />
            )}
          </li>
        ),
      )}
    </ul>
  );
}

/** Keeps keyboard focus in place across "Load more". */
export function useMoreFocus(list: PostingList | null, rows: readonly Row[], phase: ListPhase) {
  const gridRef = useRef<HTMLUListElement | null>(null);
  const footRef = useRef<HTMLDivElement | null>(null);
  // Where the last page stopped, while a page asked for from the foot is being read.
  const waiting = useRef<number | null>(null);

  const beforeMore = useCallback(() => {
    const active = typeof document === "undefined" ? null : document.activeElement;
    waiting.current = list?.next != null && active && footRef.current?.contains(active) ? list.next : null;
  }, [list]);

  useEffect(() => {
    const before = waiting.current;
    if (before === null || phase === "more") return;
    waiting.current = null;
    const active = document.activeElement;
    // The person has moved on to something else while the page was read: leave them there.
    if (active && active !== document.body && !footRef.current?.contains(active)) return;
    const row = phase === "idle" ? firstNewRow(rows, before) : null;
    const li = row ? gridRef.current?.querySelector<HTMLElement>(`li[data-index="${row.index}"]`) : null;
    const target = li?.querySelector<HTMLElement>("a") ?? li ?? footRef.current?.querySelector<HTMLElement>("button, [tabindex='-1']");
    target?.focus();
  }, [phase, rows]);

  return { gridRef, footRef, beforeMore };
}

/** The foot of a list: placeholders while the next page is read, a failure with its retry, then "Load more" or the end. */
export function ListFoot({
  list,
  phase,
  failure,
  end,
  footRef,
  onMore,
  onRetry,
  beforeMore,
}: {
  list: PostingList;
  phase: ListPhase;
  failure: Failure | null;
  end: string;
  footRef: RefObject<HTMLDivElement | null>;
  onMore: () => void;
  onRetry: () => void;
  beforeMore: () => void;
}) {
  const reading = phase === "more";
  return (
    <div ref={footRef}>
      {reading ? (
        <div className="mt-4">
          <Reading label={JOBS.board.loadingMore} count={3} />
        </div>
      ) : null}
      {phase === "failed" && failure ? (
        <div className="mt-6 max-w-2xl">
          <FailureBanner failure={failure} onRetry={onRetry} />
        </div>
      ) : null}
      <div className="mt-8 flex min-h-11 flex-wrap items-center gap-4">
        {list.next === null ? (
          <p tabIndex={-1} className="rounded-sm text-step--1 text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid">
            {end}
          </p>
        ) : phase !== "failed" ? (
          <Button
            variant="secondary"
            aria-disabled={busy(phase) ? true : undefined}
            aria-busy={reading ? true : undefined}
            onClick={() => {
              if (busy(phase)) return;
              beforeMore();
              onMore();
            }}
          >
            {reading ? JOBS.board.loadingMore : JOBS.board.loadMore}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** "Read again": starts the list from the newest posting at the chain's height now. Stays on the screen while it reads, so focus stays on it. */
export function RefreshButton({ phase, label, busyLabel, onRefresh }: { phase: ListPhase; label: string; busyLabel: string; onRefresh: () => void }) {
  const refreshing = phase === "refresh";
  return (
    <Button
      variant="quiet"
      className="px-0!"
      aria-disabled={busy(phase) ? true : undefined}
      aria-busy={refreshing ? true : undefined}
      onClick={() => {
        if (!busy(phase)) onRefresh();
      }}
    >
      {refreshing ? busyLabel : label}
    </Button>
  );
}
