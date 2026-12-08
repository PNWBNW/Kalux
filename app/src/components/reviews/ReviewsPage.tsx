"use client";

// The "Reviews" page. A customer reviews each job it accepted a job offer for: stars, tags from the
// list and words, with what is public, the timing and proving-service notice and an optional link
// to tell the business first; then revises it once, or withdraws it. A business reads the reviews
// of its account and replies once to each version. Retry and give up sit beside each change that
// did not reach the chain. Every action goes through the reviews model (review_model.tsx); nothing
// here sends anything itself, and nothing that sends is offered while the reviews program is absent.

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useId, useState } from "react";
import { REVIEW_TAGS, type ReceivedJob, type ReviewField, type ReviewTag, type WrittenReview, reviewOpenUntil, tagsFromByte } from "@kalux/core";
import type { ReviewsPageRead, ShownReview } from "../../reviews/profile";
import { summarize } from "../../reviews/profile";
import type { AuthorSend, ReplySend } from "../../reviews/review_sends";
import { ACCEPT_WINDOW_BLOCKS, beforeBound } from "../../reviews/service";
import { EmptyState } from "../app/EmptyState";
import { Banner, CheckField, FieldError, RadioGroup } from "../app/Field";
import { threadHref } from "../messages/copy";
import { ChainName } from "../names/ChainName";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { CheckList } from "../ui/CheckList";
import { Chip, SampleTag, StateTag, StatusTag } from "../ui/Tag";
import { OFFERS_PATHS } from "./copy";
import type { ReviewAct, ReviewForm, ReviewsModel } from "./review_model";
import { useReviews } from "./review_model";
import { REVIEWS, REVIEW_LIMITS, WRITER_NOTICE } from "./review_copy";
import { useUntil } from "../when/When";
import { ActLine, GapView, LINK, ShownReviewView, Stars, TEXTAREA, TagChips, Words } from "./review_parts";

const problemOf = (r: ReviewAct | null, field: ReviewField): string | null => r?.problems?.find((p) => p.field === field)?.message ?? null;

function Tags({ model }: { model: ReviewsModel }) {
  return (
    <>
      {model.sample ? <SampleTag label={REVIEWS.sample} /> : null}
      {!model.live ? <StateTag label={REVIEWS.beingBuilt} /> : null}
    </>
  );
}

function WalletLine({ model }: { model: ReviewsModel }) {
  if (!model.live) return <p className="mt-3 max-w-text text-step--1 text-muted">{REVIEWS.notLive}</p>;
  if (model.otherWallet) return <p className="mt-3 max-w-text text-step--1 text-muted">{REVIEWS.wallet.other}</p>;
  if (!model.connected) return <p className="mt-3 max-w-text text-step--1 text-muted">{REVIEWS.wallet.none}</p>;
  return null;
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mt-10">
      <h2 id={id} className="text-step-2 font-bold">
        {title}
      </h2>
      {children}
    </section>
  );
}

// ---- The form -----------------------------------------------------------------------------------

/** Stars, tags and words, with what is public. Used to write a review and to revise it. */
export function ReviewFormView({
  model,
  initial,
  submit,
  onSubmit,
  onCancel,
}: {
  model: ReviewsModel;
  initial: ReviewForm;
  submit: string;
  onSubmit: (form: ReviewForm) => Promise<ReviewAct>;
  onCancel?: () => void;
}) {
  const id = useId();
  const [form, setForm] = useState<ReviewForm>(initial);
  const [result, setResult] = useState<ReviewAct | null>(null);
  const busy = model.stage !== "idle";
  const can = model.live && model.connected && !busy && form.stars !== null;
  const wordsError = problemOf(result, "words");
  const tagsError = problemOf(result, "tags");
  const toggle = (t: ReviewTag, on: boolean) => setForm((f) => ({ ...f, tags: REVIEW_TAGS.keys.filter((k) => (k === t ? on : f.tags.includes(k))) }));
  return (
    <form
      className="mt-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!can) return;
        setResult(null);
        setResult(await onSubmit(form));
      }}
    >
      <div className="max-w-md">
        <RadioGroup<string>
          name={`${id}-stars`}
          legend={REVIEWS.form.starsLegend}
          options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: REVIEWS.stars.option(n) }))}
          value={form.stars === null ? null : String(form.stars)}
          onChange={(v) => setForm((f) => ({ ...f, stars: Number(v) }))}
          error={problemOf(result, "stars")}
        />
      </div>
      <fieldset className="mt-4" aria-describedby={tagsError ? `${id}-tags-error` : undefined}>
        <legend className="font-semibold">{REVIEWS.form.tagsLegend}</legend>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {REVIEW_TAGS.entries.map((t) => (
            <CheckField key={t.key} id={`${id}-tag-${t.key}`} label={t.label} checked={form.tags.includes(t.key)} onChange={(e) => toggle(t.key, e.currentTarget.checked)} />
          ))}
        </div>
        {tagsError ? <FieldError id={`${id}-tags-error`}>{tagsError}</FieldError> : null}
      </fieldset>
      <div className="mt-4">
        <label htmlFor={`${id}-words`} className="font-semibold">
          {REVIEWS.form.wordsLabel}
        </label>
        <p id={`${id}-words-hint`} className="mt-1 max-w-text text-step--1 text-muted">
          {REVIEWS.form.wordsHint}
        </p>
        <textarea
          id={`${id}-words`}
          rows={5}
          value={form.words}
          onChange={(e) => {
            // Read now: the event's target is gone by the time React runs the update.
            const words = e.currentTarget.value;
            setForm((f) => ({ ...f, words }));
          }}
          aria-invalid={wordsError ? true : undefined}
          aria-describedby={`${id}-words-hint${wordsError ? ` ${id}-words-error` : ""}`}
          className={TEXTAREA}
        />
        {wordsError ? <FieldError id={`${id}-words-error`}>{wordsError}</FieldError> : null}
      </div>
      <h4 className="mt-4 font-semibold">{REVIEWS.form.whatTitle}</h4>
      <CheckList items={REVIEWS.form.what} className="mt-2 text-step--1" />
      <WalletLine model={model} />
      <div className="mt-4 flex flex-wrap gap-3">
        <Button type="submit" disabled={!can}>
          {busy ? REVIEWS.form.sending : submit}
        </Button>
        {onCancel ? (
          <Button variant="quiet" onClick={onCancel}>
            {REVIEWS.revise.cancel}
          </Button>
        ) : null}
      </div>
      {!model.live ? <p className="mt-2 text-step--1 text-muted">{REVIEWS.notLiveSend}</p> : null}
      <ActLine result={result} />
    </form>
  );
}

// ---- The customer -------------------------------------------------------------------------------

type YourState = keyof typeof REVIEWS.yours.states;

/** Where the account's own review stands, from what it keeps. */
export function yourState(w: WrittenReview, entry: AuthorSend | null): YourState {
  if (entry) {
    if (entry.status === "given_up") return "given_up";
    if (entry.status === "asking") return "asking";
    return entry.mayHaveLanded ? "uncertain" : "failed";
  }
  if (!w.onChain) return "failed";
  if (w.withdrawn) return "withdrawn";
  return w.revision === 1 ? "revised" : "posted";
}

const SETTLED_STATES: readonly YourState[] = ["posted", "revised", "withdrawn"];

/** The form's starting point for a revision: the kept review as it is. */
const formOf = (w: WrittenReview): ReviewForm => {
  const tags = tagsFromByte(w.tags);
  return { stars: w.stars, tags: tags.ok ? tags.value : [], words: w.words };
};

function YourReview({ written: w, model }: { written: WrittenReview; model: ReviewsModel }) {
  const [result, setResult] = useState<ReviewAct | null>(null);
  const [revising, setRevising] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const entry = model.store?.sends.authored.find((a) => a.job === w.job) ?? null;
  const state = yourState(w, entry);
  const busy = model.stage !== "idle";
  const ready = model.live && model.connected && !busy;
  const settled = entry === null && w.onChain && !w.withdrawn;
  // A revision given up never holds up a withdrawal: both spend the same record, so at most one lands.
  const canWithdraw = settled || (entry !== null && entry.change === "revise" && entry.status === "given_up" && entry.prior !== null && !entry.prior.withdrawn);
  const tags = tagsFromByte(w.tags);
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-semibold">{REVIEWS.yours.title}</h4>
        {SETTLED_STATES.includes(state) ? <StatusTag label={REVIEWS.yours.states[state]} /> : <Chip>{REVIEWS.yours.states[state]}</Chip>}
        {entry ? <span className="text-step--1 text-muted">{REVIEWS.yours.change[entry.change]}</span> : null}
      </div>
      {w.withdrawn && entry === null ? (
        <p className="mt-2 max-w-text">{REVIEWS.yours.withdrawnLine}</p>
      ) : (
        <div className="mt-2">
          <Stars n={w.stars} />
          <TagChips tags={tags.ok ? tags.value : []} />
          <Words text={w.words} />
        </div>
      )}
      {entry?.problem && state === "failed" ? <p className="mt-2 max-w-text text-step--1">{REVIEWS.outcome[entry.problem]}</p> : null}
      {state === "uncertain" ? <p className="mt-2 max-w-text text-step--1">{REVIEWS.outcome.uncertain}</p> : null}
      {state === "given_up" ? <p className="mt-2 max-w-text text-step--1 text-muted">{REVIEWS.yours.givenUpLine}</p> : null}
      {entry && (state === "failed" || state === "uncertain" || state === "asking") ? (
        <div className="mt-3 flex flex-wrap gap-3">
          <Button variant="secondary" disabled={!ready} onClick={async () => setResult(await model.retry(w.job))}>
            <RefreshCw aria-hidden="true" size={18} strokeWidth={1.75} />
            {REVIEWS.yours.retry}
          </Button>
          <Button variant="quiet" disabled={!ready} onClick={async () => setResult(await model.giveUp(w.job))}>
            {REVIEWS.yours.giveUp}
          </Button>
        </div>
      ) : null}
      {settled && w.revision === 1 ? <p className="mt-2 max-w-text text-step--1 text-muted">{REVIEWS.yours.revisedLine}</p> : null}
      {canWithdraw && !revising && !confirming ? (
        <div className="mt-3 flex flex-wrap gap-3">
          {settled && w.revision === 0 ? (
            <Button variant="secondary" disabled={!ready} onClick={() => setRevising(true)}>
              {REVIEWS.revise.button}
            </Button>
          ) : null}
          <Button variant="quiet" disabled={!ready} onClick={() => setConfirming(true)}>
            {REVIEWS.withdraw.button}
          </Button>
        </div>
      ) : null}
      {settled && w.revision === 0 && revising ? (
        <div className="mt-3">
          <p className="max-w-text text-step--1">{REVIEWS.revise.line}</p>
          <ReviewFormView
            model={model}
            initial={formOf(w)}
            submit={REVIEWS.revise.submit}
            onSubmit={async (form) => {
              const r = await model.revise(w.job, form);
              if (r.ok) setRevising(false);
              setResult(r);
              return r;
            }}
            onCancel={() => setRevising(false)}
          />
        </div>
      ) : null}
      {canWithdraw && confirming ? (
        <div className="mt-3">
          <Banner kind="warning" title={REVIEWS.withdraw.confirm} />
          <div className="mt-3 flex flex-wrap gap-3">
            <Button
              variant="secondary"
              disabled={!ready}
              onClick={async () => {
                const r = await model.withdraw(w.job);
                setConfirming(false);
                setResult(r);
              }}
            >
              {REVIEWS.withdraw.yes}
            </Button>
            <Button variant="quiet" onClick={() => setConfirming(false)}>
              {REVIEWS.withdraw.cancel}
            </Button>
          </div>
        </div>
      ) : null}
      {!revising ? <ActLine result={result} /> : null}
    </div>
  );
}

function PartyName({ model, job }: { model: ReviewsModel; job: ReceivedJob }) {
  const p = model.parties.find((x) => x.id === job.conversationId);
  if (!p || p.name === null) return <span>{REVIEWS.page.unnamed}</span>;
  return <ChainName name={p.name} account={p.account} />;
}

function JobReview({ job, model }: { job: ReceivedJob; model: ReviewsModel }) {
  const written = model.store?.reviews.written.find((w) => w.job === job.job) ?? null;
  const closes = reviewOpenUntil(job.acceptBy);
  const open = model.height === null || beforeBound(model.height, closes);
  const left = useUntil(model.height === null ? 0 : Math.max(0, closes - ACCEPT_WINDOW_BLOCKS - model.height));
  return (
    <li>
      <Card>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="text-step-1 font-bold">
            <PartyName model={model} job={job} />
          </h3>
          <Link href={threadHref(job.conversationId)} className={LINK}>
            {REVIEWS.page.open}
          </Link>
        </div>
        {written === null && model.height !== null ? <p className="mt-1 text-step--1 text-muted">{open ? REVIEWS.window.left(left) : model.height <= closes ? REVIEWS.window.closing : REVIEWS.window.closed}</p> : null}
        {written !== null ? (
          <YourReview written={written} model={model} />
        ) : open ? (
          <>
            <p className="mt-3 max-w-text text-step--1">
              <Link href={threadHref(job.conversationId)} className={LINK}>
                {REVIEWS.form.tellFirst}
              </Link>
              <span className="block text-muted">{REVIEWS.form.tellFirstLine}</span>
            </p>
            <ReviewFormView model={model} initial={{ stars: null, tags: [], words: "" }} submit={REVIEWS.form.button} onSubmit={(form) => model.write(job.job, form)} />
          </>
        ) : null}
      </Card>
    </li>
  );
}

// ---- The business -------------------------------------------------------------------------------

type ReplyState = keyof typeof REVIEWS.reply.states;

export function replyState(entry: ReplySend | null, onChain: boolean): ReplyState {
  if (!entry) return onChain ? "posted" : "failed";
  if (entry.status === "given_up") return "given_up";
  if (entry.status === "asking") return "asking";
  return entry.mayHaveLanded ? "uncertain" : "failed";
}

function ReplyPart({ review, model }: { review: ShownReview; model: ReviewsModel }) {
  const id = useId();
  const [words, setWords] = useState("");
  const [result, setResult] = useState<ReviewAct | null>(null);
  const busy = model.stage !== "idle";
  const ready = model.live && model.connected && !busy;
  // The chain's reply to this revision is drawn with the review; nothing more is offered.
  if (review.reply !== null && review.reply.revision === review.revision) return null;
  const kept = model.store?.reviews.replies.find((r) => r.job === review.job && r.revision === review.revision) ?? null;
  const entry = model.store?.sends.replies.find((r) => r.job === review.job && r.revision === review.revision) ?? null;
  if (kept && (entry || !kept.onChain)) {
    const state = replyState(entry, kept.onChain);
    return (
      <div className="mt-4 border-l-2 border-line-strong pl-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-step--1 font-semibold">{REVIEWS.reply.yours}</p>
          <Chip>{REVIEWS.reply.states[state]}</Chip>
        </div>
        <Words text={kept.words} />
        {entry?.problem && state === "failed" ? <p className="mt-2 max-w-text text-step--1">{REVIEWS.outcome[entry.problem]}</p> : null}
        {state === "uncertain" ? <p className="mt-2 max-w-text text-step--1">{REVIEWS.outcome.uncertain}</p> : null}
        {state === "given_up" ? <p className="mt-2 max-w-text text-step--1 text-muted">{REVIEWS.yours.givenUpLine}</p> : null}
        {entry && state !== "given_up" ? (
          <div className="mt-3 flex flex-wrap gap-3">
            <Button variant="secondary" disabled={!ready} onClick={async () => setResult(await model.retryReply(review.job, review.revision))}>
              <RefreshCw aria-hidden="true" size={18} strokeWidth={1.75} />
              {REVIEWS.yours.retry}
            </Button>
            <Button variant="quiet" disabled={!ready} onClick={async () => setResult(await model.giveUpReply(review.job, review.revision))}>
              {REVIEWS.yours.giveUp}
            </Button>
          </div>
        ) : null}
        <ActLine result={result} />
      </div>
    );
  }
  const wordsError = problemOf(result, "words");
  return (
    <form
      className="mt-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready || words.trim() === "") return;
        setResult(null);
        const r = await model.reply(review.job, words);
        if (r.ok) setWords("");
        setResult(r);
      }}
    >
      <label htmlFor={`${id}-reply`} className="font-semibold">
        {REVIEWS.reply.label}
      </label>
      <p id={`${id}-reply-hint`} className="mt-1 max-w-text text-step--1 text-muted">
        {REVIEWS.reply.hint}
      </p>
      <textarea
        id={`${id}-reply`}
        rows={3}
        value={words}
        onChange={(e) => setWords(e.currentTarget.value)}
        aria-invalid={wordsError ? true : undefined}
        aria-describedby={`${id}-reply-hint${wordsError ? ` ${id}-reply-error` : ""}`}
        className={TEXTAREA}
      />
      {wordsError ? <FieldError id={`${id}-reply-error`}>{wordsError}</FieldError> : null}
      <p className="mt-3 font-semibold">{REVIEWS.reply.whatTitle}</p>
      <CheckList items={REVIEWS.reply.what} className="mt-2 text-step--1" />
      <div className="mt-3">
        <Button type="submit" disabled={!ready || words.trim() === ""}>
          {busy ? REVIEWS.reply.sending : REVIEWS.reply.button}
        </Button>
      </div>
      <ActLine result={result} />
    </form>
  );
}

function OwnReviews({ model }: { model: ReviewsModel }) {
  const own = model.own;
  const sum = summarize(own.pages);
  const last: ReviewsPageRead | undefined = own.pages[own.pages.length - 1];
  if (!model.live || own.phase === "not_live") return <p className="mt-3 max-w-text text-muted">{REVIEWS.profile.notLive}</p>;
  if (own.phase === "failed" && own.pages.length === 0) return <Banner kind="error" className="mt-3" title={REVIEWS.profile.failed} />;
  if (own.phase !== "read") {
    return (
      <p role="status" className="mt-3 text-muted">
        {REVIEWS.profile.loading}
      </p>
    );
  }
  return (
    <>
      <p className="mt-3 font-semibold">{sum.shown === 0 ? REVIEWS.page.noneAbout : `${REVIEWS.profile.count(sum.shown)}. ${REVIEWS.profile.average(sum.average ?? 0)}.`}</p>
      {sum.leftOut > 0 ? <p className="mt-1 text-step--1 text-muted">{REVIEWS.profile.leftOut(sum.leftOut)}</p> : null}
      <ul className="mt-4 grid gap-3">
        {own.pages.flatMap((p) =>
          p.entries.map((e) => (
            <li key={`${p.account}-${e.index}`}>
              {e.kind === "review" ? (
                <ShownReviewView review={e.review} height={model.height}>
                  <ReplyPart review={e.review} model={model} />
                </ShownReviewView>
              ) : (
                <GapView />
              )}
            </li>
          )),
        )}
      </ul>
      {last && last.next !== null ? (
        <div className="mt-4">
          <Button variant="secondary" onClick={() => void model.moreOwn()}>
            {REVIEWS.profile.more}
          </Button>
        </div>
      ) : null}
    </>
  );
}

// ---- The page -----------------------------------------------------------------------------------

/** The "Reviews" page. Block times come from a BlockTimesProvider above it, when there is one. */
export function ReviewsPage() {
  const model = useReviews();
  const [checked, setChecked] = useState<ReviewAct | null>(null);
  const business = model.kind === "business";
  const jobs = (model.store?.jobs.received ?? []).filter((r) => r.stage === "accepted");
  const pending = (model.store?.sends.authored.length ?? 0) + (model.store?.sends.replies.length ?? 0) > 0;
  return (
    <div className="page py-8 lg:py-12">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-step-3 font-bold">{REVIEWS.page.title}</h1>
            <Tags model={model} />
          </div>
          <p className="mt-3 max-w-text text-muted">{REVIEWS.page.lead}</p>
          {model.sample ? <p className="mt-3 max-w-text text-step--1 text-muted">{REVIEWS.sampleNote}</p> : null}
          <p className="mt-3 max-w-text text-step--1">{REVIEW_LIMITS}</p>
          {model.problem ? (
            <Banner kind="error" className="mt-3">
              {REVIEWS.refusal.damaged}
            </Banner>
          ) : null}
          <WalletLine model={model} />
          {pending ? (
            <div className="mt-4">
              <Button variant="secondary" disabled={!model.live || !model.connected} onClick={async () => setChecked(await model.check())}>
                {REVIEWS.page.check}
              </Button>
              <p className="mt-1 text-step--1 text-muted">{REVIEWS.page.checkLine}</p>
              <ActLine result={checked} />
            </div>
          ) : null}
          {business ? (
            <Block title={REVIEWS.page.aboutTitle}>
              <OwnReviews model={model} />
            </Block>
          ) : null}
          {!business || jobs.length > 0 ? (
            <Block title={REVIEWS.page.jobsTitle}>
              <p className="mt-3 max-w-text text-step--1 text-muted">{WRITER_NOTICE.join(" ")}</p>
              {jobs.length === 0 ? (
                <div className="mt-3">
                  <EmptyState title={REVIEWS.page.noJobs}>
                    <Link href={OFFERS_PATHS.home} className={LINK}>
                      {REVIEWS.page.offers}
                    </Link>
                  </EmptyState>
                </div>
              ) : (
                <ul className="mt-4 grid gap-4">
                  {jobs.map((j) => (
                    <JobReview key={j.job} job={j} model={model} />
                  ))}
                </ul>
              )}
            </Block>
          ) : null}
      </div>
    </div>
  );
}
