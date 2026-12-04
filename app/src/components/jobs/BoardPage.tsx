"use client";

import { useState } from "react";
import { EmptyState } from "../app/EmptyState";
import { useAccount } from "../app/session";
import { Button } from "../ui/Button";
import { type Filters, NO_FILTERS, PAGE_SIZE, boardView, isFiltered, readSoFar } from "./board";
import { JOBS } from "./copy";
import { FilterBar } from "./Filters";
import { JobsFrame } from "./JobsFrame";
import { FailureBanner, GapCard, JobsPage, JobsTabs, NotLive, Reading, SampleNotice } from "./parts";
import { PostingCard } from "./PostingCard";
import { type ListState, usePostingList } from "./reads";
import { SAMPLE_BUILD, useJobsSource } from "./source";

// The job board: every posting on the chain, newest first, a page at a time. Filters sort through
// what has been read. A posting that cannot be read is a marked gap at its place.

export type BoardBodyProps = {
  readonly state: ListState;
  readonly filters: Filters;
  readonly onFilters: (f: Filters) => void;
  readonly showByName: boolean;
  readonly onShowByName: (show: boolean) => void;
  readonly onMore: () => void;
  readonly onRetry: () => void;
};

/** The board as it stands: what has been read, the filters, and where the reading is. No reads of its own. */
export function BoardBody({ state, filters, onFilters, showByName, onShowByName, onMore, onRetry }: BoardBodyProps) {
  const { list, phase, failure } = state;
  if (phase === "not_live") return <NotLive />;
  if (list === null) {
    if (phase === "failed" && failure) return <FailureBanner failure={failure} onRetry={onRetry} />;
    return <Reading label={JOBS.board.loading} count={PAGE_SIZE} />;
  }
  if (list.total === 0) return <EmptyState title={JOBS.board.empty.title} line={JOBS.board.empty.line} />;

  const view = boardView(list, filters, showByName);
  const nothingFits = view.rows.length === 0;
  return (
    <div>
      <FilterBar value={filters} onChange={onFilters} />
      <div className="mt-6 space-y-1 text-step--1" role="status" aria-live="polite">
        <p className="font-semibold text-text">
          {JOBS.board.where(readSoFar(list), list.total)} {JOBS.board.showing(view.shown)}
        </p>
        {view.ended > 0 ? <p className="text-muted">{JOBS.board.ended(view.ended)}</p> : null}
      </div>
      {view.hiddenByName > 0 || view.shownByName > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-step--1">
          {view.hiddenByName > 0 ? <p className="text-muted">{JOBS.board.hiddenByName(view.hiddenByName)}</p> : null}
          <Button variant="quiet" className="px-0" aria-pressed={showByName} onClick={() => onShowByName(!showByName)}>
            {showByName ? JOBS.board.hide : JOBS.board.show}
          </Button>
        </div>
      ) : null}
      <p className="mt-1 max-w-text text-step--1 text-muted">{JOBS.timeNote}</p>

      {nothingFits && isFiltered(filters) ? (
        <div className="mt-6">
          <EmptyState title={JOBS.board.noMatch.title} line={JOBS.board.noMatch.line} />
        </div>
      ) : null}
      <ul className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {view.rows.map((row) =>
          row.kind === "gap" ? (
            <li key={`gap-${row.index}`}>
              <GapCard index={row.index} reason={row.reason} {...(row.failure ? { failure: row.failure } : {})} />
            </li>
          ) : (
            <li key={`${row.posting.key.poster}-${row.posting.key.id}`}>
              <PostingCard posting={row.posting} name={row.name} />
            </li>
          ),
        )}
      </ul>
      {phase === "more" ? (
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
          <p className="text-step--1 text-muted">{JOBS.board.end}</p>
        ) : phase !== "failed" ? (
          <Button variant="secondary" onClick={onMore} disabled={phase === "more"} aria-busy={phase === "more" ? true : undefined}>
            {phase === "more" ? JOBS.board.loadingMore : JOBS.board.loadMore}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function Board() {
  const account = useAccount();
  const source = useJobsSource();
  const { state, more, retry } = usePostingList(source.chain, { kind: "board" });
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [showByName, setShowByName] = useState(false);
  const business = account.status === "in" && account.session?.role === "business";
  return (
    <JobsPage>
      {business ? <JobsTabs /> : null}
      {SAMPLE_BUILD ? (
        <div className="mb-6">
          <SampleNotice />
        </div>
      ) : null}
      <h1 className="text-step-4 font-extrabold">{JOBS.board.heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{JOBS.board.lead}</p>
      <div className="mt-8">
        {source.chain === null ? (
          <Reading label={JOBS.board.loading} count={PAGE_SIZE} />
        ) : (
          <BoardBody state={state} filters={filters} onFilters={setFilters} showByName={showByName} onShowByName={setShowByName} onMore={more} onRetry={retry} />
        )}
      </div>
    </JobsPage>
  );
}

export function BoardPage() {
  return (
    <JobsFrame>
      <Board />
    </JobsFrame>
  );
}
