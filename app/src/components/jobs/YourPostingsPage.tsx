"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { ChainPosting } from "@kalux/chain";
import { PATHS } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { useAccount } from "../app/session";
import { buttonClass } from "../ui/Button";
import { SampleTag } from "../ui/Tag";
import { LivePost } from "../post/model";
import { CardActions, PostButton, PostTools } from "../post/PostParts";
import { POST } from "../post/copy";
import { type ListKind, type Row, ownView, readSoFar } from "./board";
import { JOBS } from "./copy";
import { JobsFrame } from "./JobsFrame";
import { ListFoot, PostingGrid, RefreshButton, useMoreFocus } from "./ListParts";
import { FailureBanner, JobsPage, JobsTabs, NotLive, Reading, SampleNotice } from "./parts";
import { JOBS_PATHS } from "./paths";
import { type ListState, usePostingList } from "./reads";
import { SAMPLE_BUILD, useJobsSource } from "./source";

// A business's own postings, read through the jobs program's index of each account's postings:
// every one it made, open or not, with its status. Needs the business's account and the Shield
// account linked to it, since postings are listed by the account that made them.

/** The list as it stands. No reads of its own. */
export function OwnList({
  state,
  onMore,
  onRetry,
  onRefresh = noop,
  onOpen,
  actions,
  empty,
}: {
  state: ListState;
  onMore: () => void;
  onRetry: () => void;
  onRefresh?: () => void;
  onOpen?: () => void;
  /** Links under each card (posting's applications, edit, close). */
  actions?: (posting: ChainPosting) => ReactNode;
  /** What shows when the business has posted nothing, in place of the board's link. */
  empty?: ReactNode;
}) {
  const { list, phase, failure } = state;
  const rows = list === null ? NO_ROWS : ownView(list);
  const focus = useMoreFocus(list, rows, phase);
  if (phase === "not_live") return <NotLive />;
  if (list === null) {
    if (phase === "failed" && failure) return <FailureBanner failure={failure} onRetry={onRetry} />;
    return <Reading label={JOBS.yours.loading} count={3} />;
  }
  if (list.total === 0) {
    if (empty) return <>{empty}</>;
    return (
      <EmptyState title={JOBS.yours.empty.title} line={JOBS.yours.empty.line} tag={JOBS.beingBuilt}>
        <Link href={JOBS_PATHS.board} className={buttonClass("secondary", "medium", "mt-4")}>
          {JOBS.yours.open}
        </Link>
      </EmptyState>
    );
  }
  return (
    <div>
      <div className="space-y-1 text-step--1" role="status" aria-live="polite">
        <p className="font-semibold">{JOBS.yours.where(readSoFar(list), list.total)}</p>
      </div>
      <p className="mt-1 max-w-text text-step--1 text-muted">{JOBS.timeNote}</p>
      <div className="mt-1 text-step--1">
        <RefreshButton phase={phase} label={JOBS.yours.refresh} busyLabel={JOBS.yours.refreshing} onRefresh={onRefresh} />
      </div>
      <PostingGrid rows={rows} total={list.total} showStatus gridRef={focus.gridRef} {...(onOpen ? { onOpen } : {})} {...(actions ? { actions } : {})} />
      <ListFoot list={list} phase={phase} failure={failure} end={JOBS.yours.end} footRef={focus.footRef} onMore={onMore} onRetry={onRetry} beforeMore={focus.beforeMore} />
    </div>
  );
}

const noop = () => {};
const NO_ROWS: readonly Row[] = [];

function Yours() {
  const account = useAccount();
  const source = useJobsSource();
  const role = account.session?.role ?? null;
  const linked = account.state?.setup.wallet ?? null;
  const owner = role === "business" ? (linked ?? source.sampleBusiness) : null;
  const which: ListKind | null = owner ? { kind: "business", account: owner } : null;
  const { state, more, retry, refresh, leaving } = usePostingList(source.chain, which);

  let body;
  if (role !== "business") {
    body = (
      <EmptyState title={JOBS.yours.notBusiness.title} line={JOBS.yours.notBusiness.line}>
        <Link href={JOBS_PATHS.board} className={buttonClass("secondary", "medium", "mt-4")}>
          {JOBS.yours.open}
        </Link>
      </EmptyState>
    );
  } else if (owner === null) {
    body =
      source.chain === null && SAMPLE_BUILD ? (
        <Reading label={JOBS.yours.loading} count={3} />
      ) : (
        <EmptyState title={JOBS.yours.noWallet.title} line={JOBS.yours.noWallet.line}>
          <Link href={PATHS.side} className={buttonClass("secondary", "medium", "mt-4")}>
            {JOBS.yours.noWallet.back}
          </Link>
        </EmptyState>
      );
  } else {
    body = (
      <OwnList
        state={source.chain === null ? { list: null, phase: "first", failure: null } : state}
        onMore={more}
        onRetry={retry}
        onRefresh={refresh}
        onOpen={leaving}
        actions={(p) => <CardActions posting={p} />}
        empty={
          <EmptyState title={POST.yours.empty.title} line={POST.yours.empty.line}>
            <div className="mt-4">
              <PostButton />
            </div>
          </EmptyState>
        }
      />
    );
  }

  return (
    <JobsPage>
      {role === "business" ? <JobsTabs /> : null}
      {SAMPLE_BUILD ? (
        <div className="mb-6">
          <SampleNotice />
        </div>
      ) : null}
      <h1 className="text-step-4 font-extrabold">{JOBS.yours.heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{JOBS.yours.lead}</p>
      {SAMPLE_BUILD && linked === null && owner !== null ? (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-step--1 text-muted">
          <SampleTag label={JOBS.sample.tag} />
          {JOBS.yours.sampleAccount}
        </p>
      ) : null}
      {role === "business" ? (
        <div className="mt-6">
          <PostTools />
        </div>
      ) : null}
      <div className="mt-8">{body}</div>
    </JobsPage>
  );
}

export function YourPostingsPage() {
  return (
    <JobsFrame needsAccount>
      <LivePost>
        <Yours />
      </LivePost>
    </JobsFrame>
  );
}
