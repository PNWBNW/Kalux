"use client";

import { Check, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { ChainPosting } from "@kalux/chain";
import { RESUME_FACT_KINDS, RESUME_GROUP_LABELS, RESUME_GROUPS, type ResumeFact, type ResumeGroup, takesApplications } from "@kalux/core";
import { utf8 } from "@kalux/crypto";
import { MAX_NOTE_BYTES } from "@kalux/core";
import { type MyApplicationRow, myApplicationRows, receivedOn } from "../../apply/view";
import { draftApplication, toApply } from "../../apply/service";
import { PATHS } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { Banner, CheckField } from "../app/Field";
import { JOBS } from "../jobs/copy";
import { JOBS_PATHS, logInFor, postingHref } from "../jobs/paths";
import { threadHref } from "../messages/copy";
import { Button, buttonClass } from "../ui/Button";
import { SampleTag, StateTag, StatusTag } from "../ui/Tag";
import { APPLY } from "./copy";
import { type ApplyModel, type ApplyResult, useApplyModel } from "./model";

// The application parts of a posting's page and "Your applications": the Apply panel, where one
// application stands, and the applications a business received on its own posting. Each reads the
// application model when there is one (an open account) and offers nothing that sends when there
// is not, or while the letters program is absent.

const LINK = "mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4";
const TEXTAREA =
  "mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger disabled:opacity-45";

const groupOf = (f: ResumeFact): ResumeGroup => RESUME_FACT_KINDS[f.kind].group as ResumeGroup;
const factText = (f: ResumeFact) =>
  Object.values(f.fields)
    .filter((v) => v !== "")
    .join(", ");

/** The Sample label, when the model is the sample fixture. */
export function SampleMark({ model }: { model: ApplyModel | null }) {
  return model?.sample ? (
    <div className="mb-4 flex flex-wrap items-start gap-3 rounded-md border border-dashed border-line-strong bg-surface p-4">
      <SampleTag label={APPLY.sample} />
      <p className="min-w-0 flex-1 text-step--1 text-muted">{APPLY.sampleNote}</p>
    </div>
  ) : null;
}

function FactsList({ facts, empty }: { facts: readonly ResumeFact[]; empty: string }) {
  if (facts.length === 0) return <>{empty}</>;
  return (
    <ul className="grid gap-1">
      {facts.map((f, i) => (
        <li key={i} dir="auto" className="[overflow-wrap:anywhere]">
          <span className="font-semibold">{RESUME_GROUP_LABELS[groupOf(f)]}:</span> {factText(f)}
        </li>
      ))}
    </ul>
  );
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="border-t border-line py-2 sm:grid sm:grid-cols-[11rem_1fr] sm:gap-4">
      <dt className="text-step--1 font-semibold text-muted">{term}</dt>
      <dd className="mt-1 min-w-0 [overflow-wrap:anywhere] sm:mt-0">{children}</dd>
    </div>
  );
}

function stageWords(row: Extract<MyApplicationRow, { kind: "pending" }>, stage: ApplyModel["stage"]): string {
  if (row.status === "failed") return `${APPLY.stage.failed}. ${APPLY.stage.problem[row.problem ?? "uncertain"]}`;
  if (row.status === "given_up") return `${APPLY.stage.givenUp}. ${APPLY.stage.givenUpText}`;
  if (row.status === "waiting" && stage === "idle") return APPLY.stage.waiting;
  if (stage === "checking") return APPLY.stage.checking;
  if (stage === "asking_wallet") return APPLY.stage.asking;
  if (stage === "following") return APPLY.stage.following;
  if (stage === "wallet_still_open") return APPLY.stage.stillOpen;
  return APPLY.stage.unfinished;
}

/** What the send running in this tab is doing. */
function runningWords(stage: ApplyModel["stage"]): string {
  if (stage === "asking_wallet") return APPLY.stage.asking;
  if (stage === "following") return APPLY.stage.following;
  if (stage === "wallet_still_open") return APPLY.stage.stillOpen;
  return APPLY.stage.checking;
}

/**
 * Where an application on its way stands, with Try again and Give up once it has stopped in this
 * tab. Another tab sending the same application holds its lock, so a press here is refused and says
 * so. `live`: this row's words are the page's one live region (a page with one row); a list keeps
 * one region of its own, so rows do not each speak.
 */
export function PendingControls({ row, model, live = false }: { row: Extract<MyApplicationRow, { kind: "pending" }>; model: ApplyModel; live?: boolean }) {
  const [said, setSaid] = useState<string | null>(null);
  const running = model.stage !== "idle";
  const stopped = row.status === "failed" || ((row.status === "asking" || row.status === "waiting") && !running);
  async function act(run: () => Promise<ApplyResult>) {
    setSaid(null);
    const r = await run();
    if (!r.ok && !r.shown) setSaid(refusalText(r));
  }
  return (
    <div>
      <p className="font-medium" {...(live ? { role: "status", "aria-live": "polite" as const } : {})}>
        {stageWords(row, model.stage)}
      </p>
      {stopped ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {model.lettersOpen && model.connected ? (
            <Button variant="secondary" disabled={running} onClick={() => void act(() => model.retry(row.conversationId))}>
              {APPLY.stage.retry}
            </Button>
          ) : null}
          <Button variant="quiet" disabled={running} onClick={() => void act(() => model.giveUp(row.conversationId))}>
            {APPLY.stage.giveUp}
          </Button>
        </div>
      ) : null}
      <div role="alert">{said ? <p className="mt-2 text-step--1 font-medium text-danger">{said}</p> : null}</div>
    </div>
  );
}

function mineFor(model: ApplyModel | null, postingId: string): MyApplicationRow | null {
  if (!model?.data) return null;
  return myApplicationRows(model.data.book, model.data.applications, model.data.applying).find((r) => r.postingId === postingId) ?? null;
}

/** This account's application to the posting on the page. */
function MineHere({ row, model }: { row: MyApplicationRow; model: ApplyModel }) {
  if (row.kind === "pending") {
    return (
      <section aria-labelledby="mine-title" className="max-w-2xl rounded-md border border-line-strong bg-surface p-5">
        <h2 id="mine-title" className="text-step-2 font-bold">
          {APPLY.panel.pendingTitle}
        </h2>
        <div className="mt-3">
          <PendingControls row={row} model={model} live />
        </div>
      </section>
    );
  }
  return (
    <section aria-labelledby="mine-title" className="max-w-2xl rounded-md border border-line-strong bg-surface p-5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusTag label={APPLY.stage.onChain} />
      </div>
      <h2 id="mine-title" className="mt-3 text-step-2 font-bold">
        {APPLY.panel.applied.title}
      </h2>
      <p className="mt-2 max-w-text text-muted">{APPLY.panel.applied.text}</p>
      <dl className="mt-3">
        <Row term={APPLY.panel.applied.state}>{APPLY.mine.state(row.state)}</Row>
      </dl>
      <div className="mt-3 flex flex-wrap gap-x-6">
        <Link href={threadHref(row.conversationId)} className={LINK}>
          {APPLY.panel.applied.thread}
        </Link>
        <Link href={JOBS_PATHS.applications} className={LINK}>
          {APPLY.panel.applied.all}
        </Link>
      </div>
    </section>
  );
}

function refusalText(r: Extract<ApplyResult, { ok: false }>): string {
  return (APPLY.panel.refusal as Record<string, string>)[r.reason] ?? APPLY.panel.refusedOther[r.reason] ?? APPLY.panel.refusedGeneric;
}

/** The form: a note, the resume parts to include, exactly what will be sent and to whom, and Send. */
export function ApplyForm({ posting, model }: { posting: ChainPosting; model: ApplyModel }) {
  const id = useId();
  const [note, setNote] = useState("");
  const [groups, setGroups] = useState<ReadonlySet<ResumeGroup>>(new Set());
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const me = model.me;
  const resume = model.data?.resume ?? [];
  const facts = resume.filter((f) => groups.has(groupOf(f)));
  const counts = new Map<ResumeGroup, number>();
  for (const f of resume) counts.set(groupOf(f), (counts.get(groupOf(f)) ?? 0) + 1);
  const target = toApply(posting);
  const draft = me ? draftApplication(me, target, { note, facts }) : null;
  const noteBytes = utf8(note).length;
  const over = noteBytes - MAX_NOTE_BYTES;
  const canSend = model.lettersOpen && model.connected && draft?.ok === true && !busy && model.stage === "idle";

  async function send() {
    if (!canSend) return;
    setBusy(true);
    setRefused(null);
    try {
      const r = await model.apply(target, { note, facts });
      if (!r.ok && !r.shown) setRefused(refusalText(r));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="max-w-text text-muted">{APPLY.panel.to(posting.business)}</p>

      {!model.lettersOpen ? (
        <div className="mt-4">
          <Banner kind="info" title={APPLY.panel.closedTitle}>
            <p>{APPLY.panel.closedText}</p>
          </Banner>
        </div>
      ) : model.otherWallet ? (
        <div className="mt-4">
          <Banner kind="warning" title={APPLY.panel.otherWallet.title}>
            <p>{APPLY.panel.otherWallet.text}</p>
            <Link href={PATHS.account} className={LINK}>
              {APPLY.panel.otherWallet.action}
            </Link>
          </Banner>
        </div>
      ) : !model.connected ? (
        <div className="mt-4">
          <Banner kind="warning" title={APPLY.panel.noWallet.title}>
            <p>{APPLY.panel.noWallet.text}</p>
            <Link href={PATHS.account} className={LINK}>
              {APPLY.panel.noWallet.action}
            </Link>
          </Banner>
        </div>
      ) : null}

      <div className="mt-5">
        <label htmlFor={`${id}-note`} className="block font-semibold text-text">
          {APPLY.panel.noteLabel}
        </label>
        <p id={`${id}-note-hint`} className="mt-1 max-w-text text-step--1 text-muted">
          {APPLY.panel.noteHint}
        </p>
        <textarea
          id={`${id}-note`}
          rows={4}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-describedby={`${id}-note-hint ${id}-note-count`}
          aria-invalid={over > 0 ? true : undefined}
          className={TEXTAREA}
        />
        <p id={`${id}-note-count`} className={`mt-1 text-step--1 ${over > 0 ? "font-medium text-danger" : "text-muted"}`}>
          {over > 0 ? APPLY.panel.noteOver(over) : APPLY.panel.noteCount(noteBytes)}
        </p>
      </div>

      {resume.length > 0 ? (
        <fieldset className="mt-5">
          <legend className="font-semibold text-text">{APPLY.panel.factsLegend}</legend>
          <p className="mt-1 max-w-text text-step--1 text-muted">{APPLY.panel.factsHint}</p>
          <div className="mt-3 grid gap-3">
            {RESUME_GROUPS.filter((g) => counts.has(g)).map((g) => (
              <CheckField
                key={g}
                id={`${id}-group-${g}`}
                label={RESUME_GROUP_LABELS[g]}
                hint={APPLY.panel.factsCount(counts.get(g) ?? 0)}
                checked={groups.has(g)}
                onChange={(e) => {
                  const next = new Set(groups);
                  if (e.target.checked) next.add(g);
                  else next.delete(g);
                  setGroups(next);
                }}
              />
            ))}
          </div>
        </fieldset>
      ) : (
        <p className="mt-5 max-w-text text-step--1 text-muted">{APPLY.panel.noResume}</p>
      )}

      <section aria-labelledby={`${id}-preview`} className="mt-6 rounded-md border border-line bg-bg p-4">
        <h3 id={`${id}-preview`} className="text-step-1 font-bold">
          {APPLY.panel.previewTitle}
        </h3>
        <dl className="mt-3 border-b border-line">
          <Row term={APPLY.panel.previewTo}>
            <bdi>{posting.business}</bdi>
          </Row>
          <Row term={APPLY.panel.previewAccount}>
            <span className="font-mono text-step--1 break-all">{posting.key.poster}</span>
          </Row>
          <Row term={APPLY.panel.previewPosting}>
            <span dir="auto">{posting.posting.title}</span>
          </Row>
          <Row term={APPLY.panel.previewId}>
            <span className="font-mono text-step--1 break-all">{posting.key.id}</span>
          </Row>
          <Row term={APPLY.panel.previewName}>{me?.name ?? ""}</Row>
          <Row term={APPLY.panel.previewNote}>
            {note.trim() === "" ? (
              APPLY.panel.previewNoNote
            ) : (
              <span dir="auto" className="whitespace-pre-line">
                {note}
              </span>
            )}
          </Row>
          <Row term={APPLY.panel.previewFacts}>
            <FactsList facts={facts} empty={APPLY.panel.previewNoFacts} />
          </Row>
        </dl>
        {draft?.ok ? <p className="mt-3 max-w-text text-step--1 text-muted">{draft.draft.calls === 1 ? APPLY.panel.oneLetter : APPLY.panel.pages(draft.draft.calls)}</p> : null}
        <p className="mt-2 max-w-text text-step--1 text-muted">{APPLY.panel.whoReads}</p>
        <p className="mt-2 max-w-text text-step--1 text-muted">{APPLY.panel.prover}</p>
      </section>

      {draft && !draft.ok ? (
        <div className="mt-4">
          <Banner kind="warning">
            <p>{APPLY.panel.refusal[draft.reason]}</p>
          </Banner>
        </div>
      ) : null}
      {refused ? (
        <div className="mt-4">
          <Banner kind="error">
            <p>{refused}</p>
          </Banner>
        </div>
      ) : null}

      <p className="mt-4 max-w-text text-step--1 text-muted">{APPLY.panel.once}</p>
      {model.lettersOpen && model.connected ? (
        <div className="mt-4">
          <Button
            variant="primary"
            size="large"
            aria-disabled={!canSend ? true : undefined}
            aria-busy={busy ? true : undefined}
            onClick={() => void send()}
          >
            {busy ? APPLY.panel.sending : APPLY.panel.send}
          </Button>
          {busy ? (
            <p className="mt-3 font-medium" role="status" aria-live="polite">
              {runningWords(model.stage)}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** What the panel holds for whoever is looking. */
function PanelBody({ posting, model, signedIn }: { posting: ChainPosting; model: ApplyModel | null; signedIn: boolean }) {
  if (!signedIn) {
    return (
      <div>
        <p className="font-semibold">{APPLY.panel.visitorTitle}</p>
        <p className="mt-1 max-w-text text-muted">{APPLY.panel.visitorText}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href={logInFor(posting.key, PATHS.login)} className={buttonClass("secondary")}>
            {APPLY.panel.logIn}
          </Link>
          <Link href={PATHS.setup} className={buttonClass("quiet")}>
            {APPLY.panel.create}
          </Link>
        </div>
      </div>
    );
  }
  if (model === null) {
    return (
      <Banner kind="info" title={APPLY.panel.closedTitle}>
        <p>{APPLY.panel.closedText}</p>
      </Banner>
    );
  }
  if (model.problem) {
    return (
      <Banner kind="error">
        <p>{APPLY.panel.damaged}</p>
      </Banner>
    );
  }
  if (model.me && model.me.kind !== "person") {
    return (
      <div>
        <p className="font-semibold">{APPLY.panel.businessTitle}</p>
        <p className="mt-1 max-w-text text-muted">{APPLY.panel.businessText}</p>
      </div>
    );
  }
  return <ApplyForm posting={posting} model={model} />;
}

/**
 * The application part of a posting's page. The business that posted it sees the applications it
 * received; someone who applied sees where theirs stands; on an open posting anyone else gets the
 * Apply button and its panel.
 */
export function ApplyArea({ posting, signedIn, applyOpen = false }: { posting: ChainPosting; signedIn: boolean; applyOpen?: boolean }) {
  const model = useApplyModel();
  const id = useId();
  const [open, setOpen] = useState(applyOpen);
  const panelRef = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (open && opened.current) panelRef.current?.querySelector<HTMLElement>("h2")?.focus();
    opened.current = true;
  }, [open]);

  if (model?.me && model.me.address === posting.key.poster) return <ReceivedOn posting={posting} model={model} />;
  const mine = mineFor(model, posting.key.id);
  if (mine && model) return <MineHere row={mine} model={model} />;
  if (!takesApplications(posting.status)) {
    return (
      <p className="flex items-start gap-2 font-semibold">
        <TriangleAlert aria-hidden="true" size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" />
        <span>{JOBS.posting.ended}</span>
      </p>
    );
  }
  return (
    <div>
      <Button variant="primary" size="large" aria-expanded={open} aria-controls={`${id}-panel`} onClick={() => setOpen(!open)}>
        {APPLY.panel.open}
      </Button>
      <div id={`${id}-panel`} ref={panelRef} hidden={!open} className="mt-4 max-w-2xl">
        <section aria-labelledby={`${id}-title`} className="rounded-md border border-line-strong bg-surface p-5">
          <div className="flex items-start justify-between gap-3">
            <h2 id={`${id}-title`} tabIndex={-1} className="text-step-2 font-bold outline-none">
              {APPLY.panel.title}
            </h2>
            <button type="button" onClick={() => setOpen(false)} aria-label={APPLY.panel.close} className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted hover:text-primary">
              <X aria-hidden="true" size={20} strokeWidth={1.75} />
            </button>
          </div>
          <div className="mt-3">
            <PanelBody posting={posting} model={model} signedIn={signedIn} />
          </div>
        </section>
      </div>
    </div>
  );
}

function Limits({ heading, items }: { heading: string; items: readonly string[] }) {
  return (
    <section className="mt-6 max-w-2xl" aria-label={heading}>
      <p className="font-semibold">{heading}</p>
      <ul className="mt-2 grid list-disc gap-2 pl-5 text-step--1 text-muted">
        {items.map((t) => (
          <li key={t} className="max-w-text">
            {t}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The applications a business received on one of its postings, opened in its browser. */
export function ReceivedOn({ posting, model }: { posting: ChainPosting; model: ApplyModel }) {
  const data = model.data;
  const hasKey = data ? posting.key.id in data.book.keys.hiring : true;
  const list = data?.lists[posting.key.id] ?? null;
  const rows = data && list ? receivedOn(data.book, list) : [];
  const report = model.received.report;
  const dropped = report ? report.duplicates + report.ignored + report.refusedNames + report.forged : 0;
  return (
    <section aria-labelledby="received-title">
      <h2 id="received-title" className="text-step-3 font-bold">
        {APPLY.received.heading}
      </h2>
      <p className="mt-2 max-w-text text-muted">{APPLY.received.text}</p>

      {!model.lettersOpen ? (
        <p className="mt-4 flex flex-wrap items-center gap-3 text-step--1">
          <StateTag label={APPLY.beingBuilt} />
          <span className="max-w-text">{APPLY.received.closed}</span>
        </p>
      ) : !model.connected ? (
        <div className="mt-4 max-w-2xl">
          <Banner kind="warning">
            <p>{APPLY.received.noWallet}</p>
            <Link href={PATHS.account} className={LINK}>
              {APPLY.panel.noWallet.action}
            </Link>
          </Banner>
        </div>
      ) : (
        <div className="mt-4">
          <Button variant="secondary" aria-busy={model.received.busy ? true : undefined} aria-disabled={model.received.busy ? true : undefined} onClick={() => void (model.received.busy ? null : model.checkApplications())}>
            {model.received.busy ? APPLY.received.checking : APPLY.received.check}
          </Button>
          <div role="status" aria-live="polite" className="mt-2 text-step--1">
            {model.received.failed ? <p className="font-medium text-danger">{APPLY.received.failed}</p> : null}
            {report ? <p>{report.added > 0 ? APPLY.received.found(report.added) : APPLY.received.none}</p> : null}
            {report && report.repeats > 0 ? <p>{APPLY.received.repeats(report.repeats)}</p> : null}
            {dropped > 0 ? <p className="text-muted">{APPLY.received.dropped(dropped)}</p> : null}
          </div>
        </div>
      )}

      {!hasKey ? (
        <div className="mt-6 max-w-2xl">
          <EmptyState title={APPLY.received.notKept.title} line={APPLY.received.notKept.line} />
        </div>
      ) : rows.length === 0 ? (
        <p className="mt-6 text-muted">{APPLY.received.none}</p>
      ) : (
        <ul className="mt-6 grid gap-4" aria-label={APPLY.received.heading}>
          {rows.map((r) => (
            <li key={r.conversationId} className="min-w-0 rounded-md border border-line-strong bg-surface p-5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-step-1 font-bold [overflow-wrap:anywhere]">
                  {APPLY.received.claimed} <bdi>{r.name}</bdi>
                </p>
                {r.second ? (
                  <span className="inline-flex min-h-6 items-center gap-1.5 rounded-sm border border-warning px-2 text-step--1 font-medium">
                    <TriangleAlert aria-hidden="true" size={14} strokeWidth={1.75} className="shrink-0 text-warning" />
                    {APPLY.received.second}
                  </span>
                ) : null}
                {r.unread > 0 ? <span className="rounded-sm bg-sunk px-2 text-step--1 font-semibold">{APPLY.received.unread(r.unread)}</span> : null}
              </div>
              <dl className="mt-3 border-b border-line">
                <Row term={APPLY.received.state}>{APPLY.mine.state(r.state)}</Row>
                <Row term={APPLY.received.note}>
                  {r.note === "" ? (
                    APPLY.received.noNote
                  ) : (
                    <span dir="auto" className="whitespace-pre-line">
                      {r.note}
                    </span>
                  )}
                </Row>
                <Row term={APPLY.received.facts}>
                  <FactsList facts={r.facts} empty={APPLY.received.noFacts} />
                </Row>
              </dl>
              <Link href={threadHref(r.conversationId)} className={LINK}>
                {APPLY.received.open}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Limits heading={APPLY.received.limits.heading} items={APPLY.received.limits.items} />
    </section>
  );
}

/** "Your applications": every application of this account, with where each stands. */
export function MyApplications({ model }: { model: ApplyModel | null }) {
  if (model?.me && model.me.kind !== "person") return <EmptyState title={APPLY.mine.notPerson.title} line={APPLY.mine.notPerson.line} />;
  if (model?.problem) {
    return (
      <Banner kind="error">
        <p>{APPLY.panel.damaged}</p>
      </Banner>
    );
  }
  const data = model?.data ?? null;
  const rows = data ? myApplicationRows(data.book, data.applications, data.applying) : [];
  return (
    <div>
      {model && !model.lettersOpen ? (
        <div className="mb-6 max-w-2xl">
          <Banner kind="info" title={APPLY.panel.closedTitle}>
            <p>{APPLY.mine.closed}</p>
          </Banner>
        </div>
      ) : null}
      <p role="status" aria-live="polite" className="sr-only">
        {model && model.stage !== "idle" ? runningWords(model.stage) : ""}
      </p>
      {data === null ? (
        <p role="status" className="text-muted" aria-busy="true">
          {APPLY.stage.waiting}
        </p>
      ) : rows.length === 0 ? (
        <EmptyState title={APPLY.mine.empty} line={APPLY.mine.emptyLine}>
          <Link href={JOBS_PATHS.board} className={buttonClass("secondary", "medium", "mt-4")}>
            {APPLY.mine.board}
          </Link>
        </EmptyState>
      ) : (
        <ul className="grid gap-4" aria-label={APPLY.mine.label}>
          {rows.map((r) => (
            <li key={r.conversationId} className="min-w-0 rounded-md border border-line-strong bg-surface p-5">
              <div className="flex flex-wrap items-center gap-2">
                {r.kind === "sent" ? <StatusTag label={APPLY.stage.onChain} /> : <span className="inline-flex min-h-6 items-center rounded-sm border border-line px-2 text-step--1 font-medium">{APPLY.stage.status[r.status]}</span>}
                {r.kind === "sent" ? (
                  <span className="inline-flex min-h-6 items-center gap-1.5 rounded-sm border border-line px-2 text-step--1 font-medium">
                    <Check aria-hidden="true" size={14} strokeWidth={1.75} />
                    {APPLY.mine.state(r.state)}
                  </span>
                ) : null}
              </div>
              <p dir="auto" className="mt-3 text-step-1 font-bold [overflow-wrap:anywhere]">
                {APPLY.mine.job(r.title)}
              </p>
              <p className="mt-1 text-muted [overflow-wrap:anywhere]">{APPLY.mine.at(r.business)}</p>
              {r.kind === "pending" && model ? (
                <div className="mt-3">
                  <PendingControls row={r} model={model} live={false} />
                </div>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-x-6">
                {r.poster ? (
                  <Link href={postingHref({ poster: r.poster, id: r.postingId })} className={LINK}>
                    {APPLY.mine.posting}
                  </Link>
                ) : null}
                {r.kind === "sent" && r.hasConversation ? (
                  <Link href={threadHref(r.conversationId)} className={LINK}>
                    {APPLY.mine.thread}
                  </Link>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Limits heading={APPLY.limits.heading} items={APPLY.limits.items} />
    </div>
  );
}
