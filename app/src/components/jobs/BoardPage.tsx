"use client";

import { useState } from "react";
import { EmptyState } from "../app/EmptyState";
import { useAccount } from "../app/session";
import { Button } from "../ui/Button";
import { type Filters, NO_FILTERS, PAGE_SIZE, type Row, boardView, isFiltered, noneOpen, readSoFar } from "./board";
import { JOBS } from "./copy";
import { Ago, BlockTimesProvider } from "../when/When";
import { WHEN } from "../when/copy";
import { FilterBar } from "./Filters";
import { JobsFrame } from "./JobsFrame";
import { ListFoot, PostingGrid, RefreshButton, useMoreFocus } from "./ListParts";
import { FailureBanner, JobsPage, JobsTabs, NotLive, Reading, SampleNotice } from "./parts";
import { type ListState, usePostingList } from "./reads";
import { SAMPLE_BUILD, useJobsSource } from "./source";
import { CHAIN_NAME } from "../names/copy";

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
  readonly onRefresh?: () => void;
  /** Called as the person opens a posting from the list, so coming back finds the same place. */
  readonly onOpen?: () => void;
};

/** The board as it stands: what has been read, the filters, and where the reading is. No reads of its own. */
export function BoardBody({ state, filters, onFilters, showByName, onShowByName, onMore, onRetry, onRefresh = noop, onOpen }: BoardBodyProps) {
  const { list, phase, failure } = state;
  const view = list === null ? null : boardView(list, filters, showByName);
  const focus = useMoreFocus(list, view?.rows ?? NO_ROWS, phase);
  if (phase === "not_live") return <NotLive />;
  if (list === null || view === null) {
    if (phase === "failed" && failure) return <FailureBanner failure={failure} onRetry={onRetry} />;
    return <Reading label={JOBS.board.loading} count={PAGE_SIZE} />;
  }
  if (list.total === 0) return <EmptyState title={JOBS.board.empty.title} line={JOBS.board.empty.line} />;

  const nothingFits = view.shown === 0;
  return (
    <div>
      <FilterBar value={filters} onChange={onFilters} />
      <h2 className="sr-only">{JOBS.board.listHeading}</h2>
      <div className="mt-6 space-y-1 text-step--1" role="status" aria-live="polite">
        <p className="font-semibold text-text">
          {JOBS.board.where(readSoFar(list), list.total)} {JOBS.board.showing(view.shown)}
        </p>
        {view.ended > 0 ? <p className="text-muted">{JOBS.board.ended(view.ended)}</p> : null}
        {view.keptBack > 0 ? <p className="text-muted">{CHAIN_NAME.hidden.postings(view.keptBack)}</p> : null}
        {noneOpen(list, view, filters) ? <p className="text-muted">{JOBS.board.noneOpen(list.next !== null)}</p> : null}
      </div>
      {view.hiddenByName > 0 || view.shownByName > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-step--1">
          {view.hiddenByName > 0 ? <p className="text-muted">{JOBS.board.hiddenByName(view.hiddenByName)}</p> : null}
          <Button variant="quiet" className="px-0!" onClick={() => onShowByName(!showByName)}>
            {showByName ? JOBS.board.hide : JOBS.board.show}
          </Button>
        </div>
      ) : null}
      <p className="mt-1 max-w-text text-step--1 text-muted">{WHEN.note}</p>
      <div className="mt-1 text-step--1">
        <RefreshButton phase={phase} label={JOBS.board.refresh} busyLabel={JOBS.board.refreshing} onRefresh={onRefresh} />
      </div>

      {nothingFits && isFiltered(filters) ? (
        <div className="mt-6">
          <EmptyState title={JOBS.board.noMatch.title} line={JOBS.board.noMatch.line} />
        </div>
      ) : null}
      <PostingGrid rows={view.rows} total={list.total} gridRef={focus.gridRef} {...(onOpen ? { onOpen } : {})} />
      <ListFoot list={list} phase={phase} failure={failure} end={JOBS.board.end} footRef={focus.footRef} onMore={onMore} onRetry={onRetry} beforeMore={focus.beforeMore} />
    </div>
  );
}

const noop = () => {};
const NO_ROWS: readonly Row[] = [];

const BOARD = { kind: "board" } as const;

function Board() {
  const account = useAccount();
  const source = useJobsSource();
  const { state, more, retry, refresh, leaving } = usePostingList(source.chain, BOARD);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [showByName, setShowByName] = useState(false);
  const business = account.status === "in" && account.session?.role === "business";
  return (
    <JobsPage>
      {business ? <JobsTabs /> : account.status === "in" && account.session?.role === "worker" ? <JobsTabs kind="person" /> : null}
      {SAMPLE_BUILD ? (
        <div className="mb-6">
          <SampleNotice />
        </div>
      ) : null}
      <h1 className="text-step-4 font-extrabold">{JOBS.board.heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{JOBS.board.lead}</p>
      <p className="mt-2 max-w-lead text-muted">{JOBS.unchecked}</p>
      <div className="mt-8">
        {source.chain === null ? (
          <Reading label={JOBS.board.loading} count={PAGE_SIZE} />
        ) : (
          <BlockTimesProvider chain={source.chain}>
            <BoardBody state={state} filters={filters} onFilters={setFilters} showByName={showByName} onShowByName={setShowByName} onMore={more} onRetry={retry} onRefresh={refresh} onOpen={leaving} />
          </BlockTimesProvider>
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
