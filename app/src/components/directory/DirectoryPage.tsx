"use client";

import { useId, useMemo, useState } from "react";
import { FIELDS_OF_WORK } from "@kalux/core";
import { type ListKind, PAGE_SIZE, type Row, directoryView, readSoFar } from "../../directory/directory";
import { EmptyState } from "../app/EmptyState";
import { SelectField } from "../app/Field";
import { useAccount } from "../app/session";
import { JobsFrame } from "../jobs/JobsFrame";
import { Reading } from "../jobs/parts";
import { Button } from "../ui/Button";
import { DIRECTORY } from "./copy";
import { Ago, BlockTimesProvider } from "../when/When";
import { WHEN } from "../when/copy";
import { DirectoryPageFrame, DirectoryTabs, FailureBanner, ListFoot, ListingGrid, NotLive, RefreshButton, SampleNotice, fieldLabel, useMoreFocus } from "./parts";
import { type ListState, useListingList } from "./reads";
import { SAMPLE_BUILD, useDirectorySource } from "./source";
import { CHAIN_NAME } from "../names/copy";

// The directory: every listing on the chain, or one field of work's, newest first, a page at a
// time, read through the listings program's own indexes. A listing that cannot be read is a marked
// gap at its place; a listing whose business name is no longer held in its field is hidden unless
// the person asks.

const FIELDS = FIELDS_OF_WORK.entries.filter((f) => f.key !== "none");

export type DirectoryBodyProps = {
  readonly state: ListState;
  /** The field of work's code, or 0 for every field. */
  readonly field: number;
  readonly showByName: boolean;
  readonly onShowByName: (show: boolean) => void;
  readonly onMore: () => void;
  readonly onRetry: () => void;
  readonly onRefresh?: () => void;
};

/** The list as it stands. No reads of its own. */
export function DirectoryBody({ state, field, showByName, onShowByName, onMore, onRetry, onRefresh = noop }: DirectoryBodyProps) {
  const { list, phase, failure } = state;
  const view = list === null ? null : directoryView(list, showByName);
  const focus = useMoreFocus(list, view?.rows ?? NO_ROWS, phase);
  if (phase === "not_live") return <NotLive />;
  if (list === null || view === null) {
    if (phase === "failed" && failure) return <FailureBanner failure={failure} onRetry={onRetry} />;
    return <Reading label={DIRECTORY.directory.loading} count={6} />;
  }
  if (list.total === 0) {
    const empty = field === 0 ? DIRECTORY.directory.empty : DIRECTORY.directory.emptyField(fieldLabel(field));
    return <EmptyState title={empty.title} line={empty.line} />;
  }
  return (
    <div>
      <h2 className="sr-only">{DIRECTORY.directory.listHeading}</h2>
      <div className="space-y-1 text-step--1" role="status" aria-live="polite">
        <p className="font-semibold text-text">
          {DIRECTORY.directory.where(readSoFar(list), list.total)} {DIRECTORY.directory.showing(view.shown)}
        </p>
        {view.withdrawn > 0 ? <p className="text-muted">{DIRECTORY.directory.withdrawn(view.withdrawn)}</p> : null}
        {view.keptBack > 0 ? <p className="text-muted">{CHAIN_NAME.hidden.listings(view.keptBack)}</p> : null}
        {view.shown === 0 ? <p className="text-muted">{DIRECTORY.directory.noneShown(list.next !== null)}</p> : null}
      </div>
      {view.hiddenByName > 0 || view.shownByName > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-step--1">
          {view.hiddenByName > 0 ? <p className="text-muted">{DIRECTORY.directory.hiddenByName(view.hiddenByName)}</p> : null}
          <Button variant="quiet" className="px-0!" onClick={() => onShowByName(!showByName)}>
            {showByName ? DIRECTORY.directory.hide : DIRECTORY.directory.show}
          </Button>
        </div>
      ) : null}
      <p className="mt-1 max-w-text text-step--1 text-muted">{WHEN.note}</p>
      <div className="mt-1 text-step--1">
        <RefreshButton phase={phase} label={DIRECTORY.directory.refresh} busyLabel={DIRECTORY.directory.refreshing} onRefresh={onRefresh} />
      </div>
      <ListingGrid rows={view.rows} total={list.total} height={list.height} gridRef={focus.gridRef} />
      <ListFoot list={list} phase={phase} failure={failure} end={DIRECTORY.directory.end} footRef={focus.footRef} onMore={onMore} onRetry={onRetry} beforeMore={focus.beforeMore} />
    </div>
  );
}

const noop = () => {};
const NO_ROWS: readonly Row[] = [];

/** The field of work chooser: every field, or one. Choosing one reads that field's own list. */
export function FieldChooser({ value, onChange }: { value: number; onChange: (code: number) => void }) {
  const id = useId();
  return (
    <SelectField id={`${id}-field`} label={DIRECTORY.directory.field} hint={DIRECTORY.directory.fieldNote} className="max-w-sm" value={String(value)} onChange={(e) => onChange(Number(e.target.value))}>
      <option value="0">{DIRECTORY.directory.any}</option>
      {FIELDS.map((f) => (
        <option key={f.key} value={String(f.code)}>
          {f.label}
        </option>
      ))}
    </SelectField>
  );
}

function Directory() {
  const account = useAccount();
  const source = useDirectorySource();
  const [field, setField] = useState(0);
  const which = useMemo<ListKind>(() => (field === 0 ? { kind: "all" } : { kind: "field", field }), [field]);
  const { state, more, retry, refresh } = useListingList(source.chain, which);
  const [showByName, setShowByName] = useState(false);
  const signedIn = account.status === "in";
  return (
    <DirectoryPageFrame>
      {signedIn ? <DirectoryTabs business={account.session?.role === "business"} /> : null}
      {SAMPLE_BUILD ? <SampleNotice /> : null}
      <h1 className="text-step-4 font-extrabold">{DIRECTORY.directory.heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{DIRECTORY.directory.lead}</p>
      <p className="mt-2 max-w-lead text-muted">{DIRECTORY.unchecked}</p>
      {state.phase !== "not_live" ? (
        <div className="mt-8">
          <FieldChooser value={field} onChange={setField} />
        </div>
      ) : null}
      <div className="mt-8">
        {source.chain === null ? (
          <Reading label={DIRECTORY.directory.loading} count={PAGE_SIZE / 2} />
        ) : (
          <BlockTimesProvider chain={source.chain}>
            <DirectoryBody state={state} field={field} showByName={showByName} onShowByName={setShowByName} onMore={more} onRetry={retry} onRefresh={refresh} />
          </BlockTimesProvider>
        )}
      </div>
    </DirectoryPageFrame>
  );
}

export function DirectoryPage() {
  return (
    <JobsFrame>
      <Directory />
    </JobsFrame>
  );
}
