"use client";

import { ArrowLeft, Globe } from "lucide-react";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { type ChainPosting, HIRING_ALGS_SEALABLE } from "@kalux/chain";
import { PATHS } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { Banner } from "../app/Field";
import { useAccount } from "../app/session";
import { buttonClass } from "../ui/Button";
import { ApplyArea } from "../apply/ApplyParts";
import { RemovedPosting } from "../post/RemovedPosting";
import { LiveApply } from "../apply/model";
import { Ago, BlockTimesProvider, usePace } from "../when/When";
import { WHEN } from "../when/copy";
import { useAddress } from "../address/useAddress";
import { type PostingQuery, endsIn, parsePostingQuery, payText } from "./board";
import { JOBS } from "./copy";
import { CURRENCY, HIRING_KEY } from "./currency_copy";
import { JobsFrame } from "./JobsFrame";
import { FailureBanner, JobsPage, NotLive, SampleNotice } from "./parts";
import { JOBS_PATHS } from "./paths";
import { StatusMark, labelOf } from "./PostingCard";
import { type OneState, usePosting } from "./reads";
import { SAMPLE_BUILD, useJobsSource } from "./source";
import { NameText, RefusedLine, useShownName } from "../names/ChainName";
import { MarkPanel } from "../marks/MarkPanel";

// One posting, by the account that posted it and its id in the address. Anyone can open it. The
// address is checked before anything is read; a removed posting's words are never shown, except
// its title to the business that posted it, with the applications it received. The application
// parts (applying, or the applications a business received) are in ../apply.

function Fact({ term, children, dir }: { term: string; children: ReactNode; dir?: "auto" }) {
  return (
    <div className="border-t border-line py-3 sm:grid sm:grid-cols-[12rem_1fr] sm:gap-4">
      <dt className="text-step--1 font-semibold text-muted">{term}</dt>
      <dd dir={dir} className="mt-1 min-w-0 [overflow-wrap:anywhere] sm:mt-0">
        {children}
      </dd>
    </div>
  );
}

/** A posting that was read, every fact of it. */
export function PostingDetail({ posting, signedIn, applyOpen = false }: { posting: ChainPosting; signedIn: boolean; applyOpen?: boolean }) {
  const p = posting.posting;
  const pay = payText(p.pay);
  const shown = useShownName(posting.business, posting.key.poster);
  const pace = usePace();
  return (
    <article aria-labelledby="posting-title">
      <div className="flex flex-wrap items-center gap-2">
        <StatusMark status={posting.status} />
        <span className="inline-flex min-h-6 items-center gap-1.5 rounded-sm border border-line px-2 text-step--1 font-medium text-text">
          <Globe aria-hidden="true" size={14} strokeWidth={1.75} className="shrink-0" />
          {JOBS.posting.public}
        </span>
      </div>
      <p className="mt-2 max-w-text text-step--1 text-muted">{JOBS.unchecked}</p>
      <h1 id="posting-title" dir="auto" className="mt-4 text-step-4 font-extrabold [overflow-wrap:anywhere]">
        {p.title}
      </h1>
      <p className="mt-2 text-step-1 text-muted [overflow-wrap:anywhere]">
        <NameText shown={shown} />
      </p>
      <RefusedLine shown={shown} />
      <MarkPanel name={posting.business} account={posting.key.poster} />

      {posting.businessName !== "held" ? (
        <div className="mt-6 max-w-2xl">
          <Banner kind="warning" title={posting.businessName === "not_held" ? JOBS.posting.nameNotHeld.title : JOBS.posting.nameUnchecked.title}>
            <p>{posting.businessName === "not_held" ? JOBS.posting.nameNotHeld.line : JOBS.posting.nameUnchecked.line}</p>
          </Banner>
        </div>
      ) : null}

      {!HIRING_ALGS_SEALABLE.includes(posting.hiringAlg) ? (
        <div className="mt-6 max-w-2xl">
          <Banner kind="info" title={HIRING_KEY.notYet.title}>
            <p>{HIRING_KEY.notYet.text}</p>
          </Banner>
        </div>
      ) : null}

      <div className="mt-8">
        <ApplyArea posting={posting} signedIn={signedIn} applyOpen={applyOpen} />
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <section aria-labelledby="about-title" className="min-w-0">
          <h2 id="about-title" className="text-step-3 font-bold">
            {JOBS.posting.about}
          </h2>
          <p dir="auto" className="mt-4 max-w-text whitespace-pre-line [overflow-wrap:anywhere]">
            {p.description}
          </p>
        </section>
        <section aria-labelledby="facts-title" className="min-w-0">
          <h2 id="facts-title" className="text-step-3 font-bold">
            {JOBS.posting.facts}
          </h2>
          <dl className="mt-4 border-b border-line">
            <Fact term={JOBS.posting.business}>
              <NameText shown={shown} />
            </Fact>
            <Fact term={JOBS.posting.jobKind}>{labelOf.jobKind(p.jobKind)}</Fact>
            <Fact term={JOBS.posting.placeType}>{labelOf.placeType(p.placeType)}</Fact>
            {p.location ? (
              <Fact term={JOBS.posting.location} dir="auto">
                {p.location}
              </Fact>
            ) : (
              <Fact term={JOBS.posting.location}>{JOBS.posting.noLocation}</Fact>
            )}
            <Fact term={JOBS.posting.fieldOfWork}>{labelOf.fieldOfWork(p.fieldOfWork)}</Fact>
            <Fact term={JOBS.posting.pay}>{pay ?? JOBS.card.noPay}</Fact>
            <Fact term={CURRENCY.term}>{p.pay.currency === "none" ? CURRENCY.none : CURRENCY.name(p.pay.currency)}</Fact>
            <Fact term={JOBS.posting.statusLabel}>{JOBS.posting.status[posting.status]}</Fact>
            <Fact term={JOBS.posting.posted}>
              <Ago at={posting.postedAt} height={posting.height} withDate />
            </Fact>
            {posting.updatedAt !== posting.postedAt ? <Fact term={JOBS.posting.updated}>
                <Ago at={posting.updatedAt} height={posting.height} withDate />
              </Fact> : null}
            {posting.status === "open" ? <Fact term={JOBS.posting.closes}>{endsIn(posting.expiresAt, posting.height, pace)}</Fact> : null}
            <Fact term={JOBS.posting.poster}>
              <span className="font-mono text-step--1 break-all">{posting.key.poster}</span>
            </Fact>
            <Fact term={JOBS.posting.id}>
              <span className="font-mono text-step--1 break-all">{posting.key.id}</span>
            </Fact>
          </dl>
          <p className="mt-3 text-step--1 text-muted">{WHEN.note}</p>
        </section>
      </div>
    </article>
  );
}

/** What the posting page shows for a read's state. No reads of its own. */
export function PostingBody({ state, onRetry, signedIn }: { state: OneState; onRetry: () => void; signedIn: boolean }) {
  if (state.phase === "not_live") return <NotLive />;
  if (state.phase === "failed") {
    return (
      <div className="max-w-2xl">
        <FailureBanner failure={state.failure} onRetry={onRetry} />
      </div>
    );
  }
  if (state.phase === "loading") {
    return (
      <div aria-busy="true" className="min-h-96">
        <p role="status" className="sr-only">
          {JOBS.posting.loading}
        </p>
        <div aria-hidden="true">
          <div className="h-6 w-40 rounded-sm bg-sunk" />
          <div className="mt-5 h-12 w-3/4 rounded-sm bg-sunk" />
          <div className="mt-3 h-6 w-1/3 rounded-sm bg-sunk" />
          <div className="mt-8 h-13 w-32 rounded-md bg-sunk" />
        </div>
      </div>
    );
  }
  if (state.posting === null) return <EmptyState title={JOBS.posting.none.title} line={JOBS.posting.none.line} />;
  // Removed: only "removed" for anyone else; the business that posted it still reaches its applications.
  if (state.posting.status === "removed") return <RemovedPosting posting={state.posting} />;
  return <PostingDetail posting={state.posting} signedIn={signedIn} />;
}

export function BadLink({ problem }: { problem: "missing" | "bad_poster" | "bad_id" }) {
  return (
    <EmptyState title={JOBS.posting.badLink.title} line={`${JOBS.posting.badLink[problem]} ${JOBS.posting.badLink.line}`}>
      <Link href={JOBS_PATHS.board} className={buttonClass("secondary", "medium", "mt-4")}>
        {JOBS.posting.back}
      </Link>
    </EmptyState>
  );
}

// The posting named after "#" in the address. Another posting named there (a link, Back, or an
// edit of the address) starts its page afresh, with nothing kept from the one before.
export function PostingFromAddress() {
  const address = useAddress();
  if (address === null) return null;
  const query = parsePostingQuery(address);
  return <PostingAt key={query.ok ? `${query.poster}#${query.id}` : query.problem} query={query} />;
}

function PostingAt({ query }: { query: PostingQuery }) {
  const source = useJobsSource();
  const account = useAccount();
  const { state, retry } = usePosting(source.chain, query.ok ? query.poster : null, query.ok ? query.id : null);
  if (!query.ok) return <BadLink problem={query.problem} />;
  const body = <PostingBody state={source.chain === null ? { phase: "loading" } : state} onRetry={retry} signedIn={account.status === "in"} />;
  // With an open account, the application parts read and send through the live model.
  return <BlockTimesProvider chain={source.chain}>{account.status === "in" ? <LiveApply>{body}</LiveApply> : body}</BlockTimesProvider>;
}

function Posting() {
  return (
    <JobsPage>
      {SAMPLE_BUILD ? (
        <div className="mb-6">
          <SampleNotice />
        </div>
      ) : null}
      <Link href={JOBS_PATHS.board} className="mb-6 inline-flex min-h-11 items-center gap-2 font-semibold text-primary hover:underline">
        <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} />
        {JOBS.posting.back}
      </Link>
      <Suspense fallback={null}>
        <PostingFromAddress />
      </Suspense>
    </JobsPage>
  );
}

export function PostingPage() {
  return (
    <JobsFrame>
      <Posting />
    </JobsFrame>
  );
}
