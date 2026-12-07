"use client";

// The reviews on a business's profile, read from the chain only (reviews/profile.ts): the count and
// the average of the shown reviews read so far, each shown review with the label every review
// carries and the business's reply, the limits line, the moved-name mark when the name was held by
// another account before, and the timing and proving-service notice. Withdrawn and removed reviews
// and their replies are left out and counted as left out; a review that does not read is a gap.
// Nothing here names who wrote a review. While the reviews program is absent, it says so.

import { RefreshCw } from "lucide-react";
import type { ChainContext } from "@kalux/chain";
import { useCallback, useEffect, useId, useState } from "react";
import { type ProfileReviewsRead, type ReviewsPageRead, readAccountReviews, readProfileReviews, summarize } from "../../reviews/profile";
import { Banner } from "../app/Field";
import { Button } from "../ui/Button";
import { SampleTag, StateTag } from "../ui/Tag";
import { BlockTimesProvider } from "../when/When";
import { MOVED_MARK, READER_NOTICE, REVIEWS, REVIEW_LIMITS } from "./review_copy";
import { GapView, ShownReviewView, Stars } from "./review_parts";

/** Where the profile's reviews stand: one of the read's states, or still loading. */
export type ProfileReviewsPhase = "loading" | Exclude<ProfileReviewsRead["state"], "read"> | "read";

export type ProfileReviewsViewProps = {
  readonly phase: ProfileReviewsPhase;
  readonly pages: readonly ReviewsPageRead[];
  readonly height: number | null;
  readonly busy: boolean;
  readonly sample?: boolean;
  /** The last "Show more" did not read. */
  readonly moreFailed?: boolean;
  readonly onMore: () => void;
  readonly onRetry: () => void;
};

/** What a profile shows of its reviews, for a state and the pages read. No reads of its own. */
export function ProfileReviewsView({ phase, pages, height, busy, sample = false, moreFailed = false, onMore, onRetry }: ProfileReviewsViewProps) {
  const titleId = useId();
  // A name nobody holds says so above; there is nothing to add here.
  if (phase === "no_name") return null;
  const sum = summarize(pages);
  const last = pages[pages.length - 1];
  const more = last !== undefined && last.next !== null;
  const moved = pages[0]?.moved ?? false;
  return (
    <section aria-labelledby={titleId} className="mt-10 max-w-3xl">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={titleId} className="text-step-2 font-bold">
          {REVIEWS.profile.title}
        </h2>
        {sample ? <SampleTag label={REVIEWS.sample} /> : null}
        {phase === "not_live" ? <StateTag label={REVIEWS.beingBuilt} /> : null}
      </div>
      {phase === "not_live" ? <p className="mt-3 max-w-text text-muted">{REVIEWS.profile.notLive}</p> : null}
      {phase === "person" ? <p className="mt-3 max-w-text text-muted">{REVIEWS.profile.person}</p> : null}
      {phase === "loading" ? (
        <div aria-busy="true" className="mt-3 min-h-24">
          <p role="status" className="sr-only">
            {REVIEWS.profile.loading}
          </p>
          <div aria-hidden="true" className="h-20 rounded-md bg-sunk" />
        </div>
      ) : null}
      {phase === "failed" ? (
        <div className="mt-3">
          <Banner kind="error" title={REVIEWS.profile.failed} />
          <div className="mt-3">
            <Button variant="secondary" onClick={onRetry}>
              <RefreshCw aria-hidden="true" size={18} strokeWidth={1.75} />
              {REVIEWS.profile.retry}
            </Button>
          </div>
        </div>
      ) : null}
      {phase === "read" ? (
        <>
          {moved ? (
            <Banner kind="info" className="mt-3">
              {MOVED_MARK}
            </Banner>
          ) : null}
          <div className="mt-4 rounded-md border border-line p-4">
            {sum.average !== null ? (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-step-2 font-bold">{sum.average.toFixed(1)}</span>
                {/* Whole stars only, never rounded up; the average beside them and the sentence below carry the number. */}
                <Stars n={Math.floor(sum.average)} size={20} hidden />
                <span className="text-muted">({sum.shown.toLocaleString("en-US")})</span>
              </p>
            ) : null}
            <p className={sum.average !== null ? "mt-2 font-semibold" : "font-semibold"}>
              {sum.shown === 0 ? REVIEWS.profile.none : `${REVIEWS.profile.count(sum.shown)}. ${REVIEWS.profile.average(sum.average ?? 0)}.`}
            </p>
            {more ? <p className="mt-1 text-step--1 text-muted">{REVIEWS.profile.soFar}</p> : null}
            <p className="mt-1 max-w-text text-step--1 text-muted">{REVIEWS.profile.averageRule}</p>
            {sum.leftOut > 0 ? <p className="mt-1 text-step--1 text-muted">{REVIEWS.profile.leftOut(sum.leftOut)}</p> : null}
            {sum.gaps > 0 ? <p className="mt-1 text-step--1 text-muted">{REVIEWS.profile.gaps(sum.gaps)}</p> : null}
          </div>
          <p className="mt-4 max-w-text text-step--1">{REVIEW_LIMITS}</p>
          <p className="mt-2 max-w-text text-step--1 text-muted">{READER_NOTICE}</p>
          {sum.shown + sum.gaps > 0 ? (
            <ul className="mt-4 grid gap-3">
              {pages.flatMap((p) =>
                p.entries.map((e) => <li key={`${p.account}-${e.index}`}>{e.kind === "review" ? <ShownReviewView review={e.review} height={height} /> : <GapView />}</li>),
              )}
            </ul>
          ) : null}
          {more ? (
            <div className="mt-4">
              <Button variant="secondary" disabled={busy} onClick={onMore}>
                {REVIEWS.profile.more}
              </Button>
              {moreFailed ? (
                <p role="alert" className="mt-2 text-step--1 font-medium text-danger">
                  {REVIEWS.profile.failed}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

type Loaded = { readonly phase: ProfileReviewsPhase; readonly pages: readonly ReviewsPageRead[] };

/** The reviews under a profile's name, read live from `chain`, a page at a time. */
export function ProfileReviews({ name, chain }: { name: string; chain: ChainContext }) {
  const [loaded, setLoaded] = useState<Loaded>({ phase: "loading", pages: [] });
  const [height, setHeight] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const stop = new AbortController();
    setLoaded({ phase: "loading", pages: [] });
    void (async () => {
      try {
        const r = await readProfileReviews(chain, name, undefined, stop.signal);
        if (stop.signal.aborted) return;
        setLoaded(r.state === "read" ? { phase: "read", pages: [r.page] } : { phase: r.state, pages: [] });
        if (r.state === "read") {
          const h = await chain.explorer.latestHeight();
          if (!stop.signal.aborted && h.ok) setHeight(h.value);
        }
      } catch {
        if (!stop.signal.aborted) setLoaded({ phase: "failed", pages: [] });
      }
    })();
    return () => stop.abort();
  }, [chain, name, attempt]);

  const more = useCallback(async () => {
    const last = loaded.pages[loaded.pages.length - 1];
    if (!last || last.next === null || busy) return;
    setBusy(true);
    setMoreFailed(false);
    try {
      const r = await readAccountReviews(chain, last.account, last.moved, last.next);
      // A page that does not read leaves the pages read so far as they are, and says so.
      if (r.state === "read") setLoaded((l) => ({ phase: "read", pages: [...l.pages, r.page] }));
      else setMoreFailed(true);
    } catch {
      setMoreFailed(true);
    } finally {
      setBusy(false);
    }
  }, [chain, loaded.pages, busy]);

  return (
    <BlockTimesProvider chain={chain}>
      <ProfileReviewsView phase={loaded.phase} pages={loaded.pages} height={height} busy={busy} moreFailed={moreFailed} onMore={() => void more()} onRetry={() => setAttempt((a) => a + 1)} />
    </BlockTimesProvider>
  );
}
