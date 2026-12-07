"use client";

import { ArrowLeft, CircleAlert, MapPin } from "lucide-react";
import Link from "next/link";
import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import { FIELDS_OF_WORK, type FieldOfWork, type Problem, type RequestField, type RequestInput, REQUEST_TEXT_LIMITS } from "@kalux/core";
import { utf8 } from "@kalux/crypto";
import { MAX_ANSWER_TEXT_BYTES } from "../../requests/answer_seal";
import type { MyRequest, PrivateRequest } from "../../requests/kept";
import { type BoardRow, DEFAULT_DAYS, type Draft, type MineRow, type ReadAnswer } from "../../requests/service";
import { PATHS } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { Banner, FieldError, RadioGroup, SelectField, TextField } from "../app/Field";
import { threadHref } from "../messages/copy";
import { Button, buttonClass } from "../ui/Button";
import { Card } from "../ui/Card";
import { Chip, SampleTag, StateTag, StatusTag, VisibilityTag } from "../ui/Tag";
import { REQUESTS, REQUESTS_PATHS, requestHref } from "./copy";
import { type ActResult, type OneRead, type RequestsModel, useRequests } from "./model";
import { RefusedLine, shownText, useShownName } from "../names/ChainName";
import { MarkPanel } from "../marks/MarkPanel";
import { CHAIN_NAME } from "../names/copy";

// The requests pages: "Requests" (a customer's own requests with their answers, or a business's
// board of its field), "Write a request" (on the board, or privately to businesses picked) and
// one request with the answer form. Each reads the requests model; nothing here sends anything
// itself, and nothing that sends is offered while the requests program is absent.

const R = REQUESTS;
const LINK = "inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4";
const TEXTAREA =
  "mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger disabled:opacity-45";

const fieldLabel = (key: FieldOfWork | null | undefined) => (key ? (FIELDS_OF_WORK.byKey(key)?.label ?? key) : "");
const fieldByCode = (code: number) => FIELDS_OF_WORK.byCode(code);
const block = (h: number) => h.toLocaleString("en-US");
const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const reasonText = (reason: string) => R.refusal[reason] ?? R.stage.problem[reason as keyof typeof R.stage.problem] ?? R.refusedGeneric;

// ---- Small shared parts ---------------------------------------------------------------------------

export function Page({ children }: { children: ReactNode }) {
  return <div className="page py-8 lg:py-12">{children}</div>;
}

function SampleMark({ model }: { model: RequestsModel }) {
  return model.sample ? (
    <div className="mb-4 flex flex-wrap items-start gap-3 rounded-md border border-dashed border-line-strong bg-surface p-4">
      <SampleTag label={R.sample} />
      <p className="min-w-0 flex-1 text-step--1 text-muted">{R.sampleNote}</p>
    </div>
  ) : null;
}

/** Why nothing sends right now, when that is so: the program is absent, or Shield is not the linked account. */
function SendState({ model }: { model: RequestsModel }) {
  if (!model.live) return <EmptyState title={R.notLive.title} line={R.notLive.line} tag={R.beingBuilt} />;
  if (model.otherWallet)
    return (
      <Banner kind="warning" title={R.otherWallet.title}>
        <p>{R.otherWallet.text}</p>
        <Link href={PATHS.account} className={LINK}>
          {R.otherWallet.action}
        </Link>
      </Banner>
    );
  if (!model.connected)
    return (
      <Banner kind="info" title={R.noWallet.title}>
        <p>{R.noWallet.text}</p>
        <Link href={PATHS.account} className={LINK}>
          {R.noWallet.action}
        </Link>
      </Banner>
    );
  return null;
}

function StageLine({ model }: { model: RequestsModel }) {
  if (model.stage === "idle") return null;
  return (
    <p role="status" className="mt-3 text-step--1 text-muted">
      {R.stage[model.stage]}
    </p>
  );
}

function Refusal({ result }: { result: ActResult | null }) {
  if (!result || result.ok) return null;
  return (
    <Banner kind="error" className="mt-4">
      <p role="alert">{reasonText(result.reason)}</p>
    </Banner>
  );
}

function Area({ area }: { area: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-muted">
      <MapPin aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0" />
      <span dir="auto" className="[overflow-wrap:anywhere]">
        {area}
      </span>
    </span>
  );
}

function Limits() {
  return (
    <section aria-labelledby="requests-limits" className="mt-12 max-w-text">
      <h2 id="requests-limits" className="text-step-2 font-bold">
        {R.limits.heading}
      </h2>
      <ul className="mt-3 grid list-disc gap-2 pl-5 text-step--1 text-muted">
        {R.limits.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

/** One action button that shows its own result. */
function Act({ label, busyLabel, run, variant = "secondary", disabled = false }: { label: string; busyLabel: string; run: () => Promise<ActResult>; variant?: "primary" | "secondary" | "quiet"; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActResult | null>(null);
  return (
    <div>
      <Button
        variant={variant}
        disabled={disabled || busy}
        onClick={async () => {
          setBusy(true);
          setResult(null);
          try {
            setResult(await run());
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? busyLabel : label}
      </Button>
      {result && !result.ok && !result.shown ? <p role="alert" className="mt-2 text-step--1 text-danger">{reasonText(result.reason)}</p> : null}
    </div>
  );
}

// ---- "Requests": the place each account kind sees ----------------------------------------------

export function RequestsHome() {
  const model = useRequests();
  return (
    <Page>
      <SampleMark model={model} />
      {model.problem ? (
        <Banner kind="error" className="mb-6">
          <p>{R.damaged}</p>
        </Banner>
      ) : null}
      {model.role === "customer" ? <MineView model={model} /> : model.role === "business" ? <BoardView model={model} /> : model.role === "worker" ? <EmptyState title={R.worker.title} line={R.worker.line} /> : null}
      {model.role === "customer" || model.role === "business" ? <Limits /> : null}
    </Page>
  );
}

// ---- A customer's own requests ------------------------------------------------------------------

function MineView({ model }: { model: RequestsModel }) {
  const mine = model.kept?.mine ?? [];
  const rows: readonly MineRow[] = model.mine.rows ?? mine.map((kept) => ({ kept, onChain: null, answers: [], answersTotal: 0, answersNext: null }));
  const priv = model.kept?.private ?? [];
  const [forwarded, setForwarded] = useState<string | null>(null);
  return (
    <section aria-labelledby="mine-title">
      <h1 id="mine-title" className="text-step-4 font-extrabold">
        {R.mine.heading}
      </h1>
      <p className="mt-2 max-w-text text-muted">{R.mine.text}</p>
      <p className="mt-4">
        <Link href={REQUESTS_PATHS.new} className={buttonClass("primary")}>
          {R.mine.write}
        </Link>
      </p>
      <div className="mt-6">
        <SendState model={model} />
      </div>
      {model.mine.failure ? (
        <Banner kind="error" className="mt-6" title={R.reading}>
          <p>{reasonText(model.mine.failure)}</p>
          <Button variant="secondary" className="mt-3" onClick={() => void model.refresh()}>
            {R.retry}
          </Button>
        </Banner>
      ) : null}
      {rows.length === 0 && priv.length === 0 ? (
        <div className="mt-8">
          <EmptyState title={R.mine.empty} line={R.mine.emptyLine} />
        </div>
      ) : null}
      {rows.length > 0 ? (
        <section aria-labelledby="mine-board" className="mt-10">
          <h2 id="mine-board" className="text-step-2 font-bold">
            {R.mine.board}
          </h2>
          <ul className="mt-4 grid gap-6">
            {[...rows].reverse().map((row) => (
              <li key={row.kept.id}>
                <MineCard model={model} row={row} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {priv.length > 0 ? (
        <section aria-labelledby="mine-private" className="mt-10">
          <h2 id="mine-private" className="text-step-2 font-bold">
            {R.mine.private}
          </h2>
          {model.lettersOpen && model.connected ? (
            <div className="mt-3">
              <Act
                label={R.mine.forward}
                busyLabel={R.mine.forwarding}
                run={async () => {
                  const r = await model.forward();
                  if (r.ok) setForwarded(R.mine.forwarded(r.sent));
                  return r.ok ? { ok: true } : r;
                }}
              />
              {forwarded ? (
                <p role="status" className="mt-2 text-step--1 text-muted">
                  {forwarded}
                </p>
              ) : null}
            </div>
          ) : null}
          <ul className="mt-4 grid gap-6">
            {[...priv].reverse().map((p) => (
              <li key={p.id}>
                <PrivateCard request={p} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}

function statusOf(row: MineRow): keyof typeof R.mine.status {
  const k = row.kept;
  if (k.post !== "on_chain") return k.post === "asking" ? "asking" : k.post === "failed" ? "failed" : "waiting";
  if (row.onChain === null) return k.close === "on_chain" ? "closed" : "unread";
  return row.onChain.status;
}

function MineCard({ model, row }: { model: RequestsModel; row: MineRow }) {
  const k: MyRequest = row.kept;
  const status = statusOf(row);
  const titleId = `mine-${k.id.slice(0, 12)}`;
  const posted = k.post === "on_chain";
  const canClose = model.live && model.connected && posted && status !== "closed" && status !== "removed" && status !== "absent";
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 id={titleId} dir="auto" className="min-w-0 text-step-1 font-bold [overflow-wrap:anywhere]">
          {k.title}
        </h3>
        {status === "open" ? <StatusTag label={R.mine.status.open} /> : <Chip>{R.mine.status[status]}</Chip>}
      </div>
      <p dir="auto" className="mt-3 whitespace-pre-line border-l-2 border-line-strong pl-4 [overflow-wrap:anywhere]">
        {k.description}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-step--1">
        <Chip>{fieldLabel(k.fieldOfWork)}</Chip>
        <Area area={k.area} />
        <span className="text-muted">{posted ? R.mine.posted(day(k.at)) : R.mine.written(day(k.at))}</span>
        {row.onChain?.expiresAt ? <span className="text-muted">{R.mine.expires(block(row.onChain.expiresAt))}</span> : null}
      </div>
      {status === "absent" ? <p className="mt-3 text-step--1 text-muted">{R.mine.absentLine}</p> : null}
      {k.postProblem ? <p className="mt-3 text-step--1 text-danger">{R.stage.problem[k.postProblem]}</p> : null}
      {!posted && model.live && model.connected ? (
        <div className="mt-4 flex flex-wrap items-start gap-4">
          <div>
            <Act label={R.mine.retryPost} busyLabel={R.preview.posting} run={() => model.retryPost(k.id)} variant="primary" disabled={model.stage !== "idle"} />
            <p className="mt-1 max-w-text text-step--1 text-muted">{R.mine.retryPostNote}</p>
          </div>
          {k.post === "failed" && !k.mayHaveLanded ? (
            <div>
              <Act label={R.mine.giveUp} busyLabel={R.mine.giveUp} run={() => model.giveUpPost(k.id)} variant="quiet" />
              <p className="mt-1 max-w-text text-step--1 text-muted">{R.mine.giveUpNote}</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {posted ? (
        <section aria-labelledby={`${titleId}-answers`} className="mt-6 border-t border-line pt-4">
          <h4 id={`${titleId}-answers`} className="font-bold">
            {R.mine.answers(row.answersTotal)}
          </h4>
          <AnswersList model={model} row={row} />
        </section>
      ) : null}

      {status === "closed" ? <p className="mt-4 text-step--1 text-muted">{R.mine.closedLine}</p> : null}
      {k.closeProblem ? <p className="mt-3 text-step--1 text-danger">{R.stage.problem[k.closeProblem]}</p> : null}
      {canClose ? (
        <div className="mt-6 border-t border-line pt-4">
          <p className="font-semibold">{R.mine.closeTitle}</p>
          <p className="mt-1 max-w-text text-step--1 text-muted">{R.mine.closeText}</p>
          <div className="mt-3">
            <Act label={R.mine.close} busyLabel={R.mine.closing} run={() => model.close(k.id)} />
          </div>
        </div>
      ) : null}
    </Card>
  );
}

/** A request's answers, newest first, with older ones read on demand. Every entry is listed, opened or not. */
function AnswersList({ model, row }: { model: RequestsModel; row: MineRow }) {
  const [older, setOlder] = useState<readonly ReadAnswer[]>([]);
  const [next, setNext] = useState<number | null>(row.answersNext);
  const answers = [...row.answers, ...older];
  return (
    <>
      {answers.length < row.answersTotal ? <p className="mt-1 text-step--1 text-muted">{R.mine.moreAnswers(answers.length, row.answersTotal)}</p> : null}
      {answers.length > 0 ? (
        <ul className="mt-3 grid gap-4">
          {answers.map((a) => (
            <li key={a.kind === "gap" ? `gap-${a.index}` : a.business} className="rounded-md border border-line bg-bg p-4">
              <AnswerItem model={model} answer={a} />
            </li>
          ))}
        </ul>
      ) : null}
      {next !== null && model.live ? (
        <div className="mt-4">
          <Act
            label={R.mine.olderAnswers}
            busyLabel={R.mine.readingAnswers}
            run={async () => {
              const r = await model.olderAnswers(row.kept.id, next);
              if (!r.ok) return r;
              setOlder((o) => [...o, ...r.answers]);
              setNext(r.next);
              return { ok: true };
            }}
          />
        </div>
      ) : null}
    </>
  );
}

function AnswerItem({ model, answer: a }: { model: RequestsModel; answer: ReadAnswer }) {
  if (a.kind !== "opened")
    return (
      <p className="flex items-start gap-2 text-step--1">
        <CircleAlert aria-hidden="true" size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" />
        <span>{a.kind === "gap" ? R.mine.answerGap : a.reason === "wrong_name" ? R.mine.wrongName : R.mine.unopened}</span>
      </p>
    );
  return <OpenedAnswerItem model={model} answer={a} />;
}

/** An answer that opened: the name it gives (through the chain-name check, with the account that sent it), its words, and what can follow. */
function OpenedAnswerItem({ model, answer: a }: { model: RequestsModel; answer: Extract<ReadAnswer, { kind: "opened" }> }) {
  const shown = useShownName(a.answer.from, a.business);
  return (
    <>
      <p className="font-semibold [overflow-wrap:anywhere]">{R.mine.answerFrom(shownText(shown))}</p>
      <RefusedLine shown={shown} />
      <MarkPanel name={a.answer.from} account={a.business} />
      {shown.kind === "name" ? <p className="mt-1 text-step--1 text-muted">{R.mine.nameChecked}</p> : null}
      <p dir="auto" className="mt-3 whitespace-pre-line [overflow-wrap:anywhere]">
        {a.answer.text}
      </p>
      <p className="mt-3 text-step--1 text-muted">{R.mine.answeredAt(block(a.answeredAt))}</p>
      {model.lettersOpen && model.connected ? (
        <div className="mt-4 border-t border-line pt-4">
          <p className="font-semibold">{R.mine.continueTitle}</p>
          <p className="mt-1 max-w-text text-step--1 text-muted">{R.mine.continueText}</p>
          <div className="mt-3">
            <Act label={R.mine.continue} busyLabel={R.mine.continuing} run={() => model.continueWith(a.answer.from)} />
          </div>
        </div>
      ) : null}
    </>
  );
}

function PrivateCard({ request }: { request: PrivateRequest }) {
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 dir="auto" className="min-w-0 text-step-1 font-bold [overflow-wrap:anywhere]">
          {request.title}
        </h3>
        <VisibilityTag kind="private" label={R.mine.privateTo(request.to.length)} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-step--1">
        <Chip>{fieldLabel(request.fieldOfWork)}</Chip>
        <Area area={request.area} />
        <span className="text-muted">{day(request.at)}</span>
      </div>
      <ul className="mt-4 grid gap-2 border-t border-line pt-4">
        {request.to.map((t) => (
          <li key={t.name} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <span className="font-semibold">{t.name}</span>
            <span className="text-step--1 text-muted">
              {R.mine.toState[t.state]}
              {t.problem ? ` ${R.toProblem[t.problem] ?? reasonText(t.problem)}` : ""}
            </span>
            {t.conversationId ? (
              <Link href={threadHref(t.conversationId)} className={`${LINK} text-step--1`}>
                {R.mine.thread}
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---- A business's board of its field -------------------------------------------------------------

function BoardView({ model }: { model: RequestsModel }) {
  const f = model.field;
  const label = f && f.ok ? (f.field ? fieldLabel(f.field) : String(f.code)) : model.sample ? "" : null;
  const b = model.board;
  return (
    <section aria-labelledby="board-title">
      <h1 id="board-title" className="text-step-4 font-extrabold">
        {label ? R.board.heading(label) : R.nav}
      </h1>
      <p className="mt-2 max-w-text text-muted">{R.board.text}</p>
      <div className="mt-6">
        <SendState model={model} />
      </div>
      {model.live && f && !f.ok ? (
        <div className="mt-6">
          {f.reason === "unreadable" ? (
            <Banner kind="error">
              <p>{R.board.fieldUnread}</p>
              <Button variant="secondary" className="mt-3" onClick={() => void model.refresh()}>
                {R.retry}
              </Button>
            </Banner>
          ) : (
            <EmptyState title={R.board.noField.title} line={R.board.noField.line} />
          )}
        </div>
      ) : null}
      {b.failure ? (
        <Banner kind="error" className="mt-6">
          <p>{reasonText(b.failure)}</p>
          <Button variant="secondary" className="mt-3" onClick={() => void model.refresh()} disabled={b.busy}>
            {R.retry}
          </Button>
        </Banner>
      ) : null}
      {model.live && f?.ok ? (
        <>
          {b.rows.length === 0 && !b.busy && !b.failure ? (
            <div className="mt-6">
              <EmptyState title={R.board.empty} line={R.board.emptyLine} />
            </div>
          ) : null}
          {b.busy && b.rows.length === 0 ? (
            <p role="status" className="mt-6 text-muted">
              {R.reading}
            </p>
          ) : null}
          {b.rows.length > 0 ? (
            <ul aria-label={R.board.label} className="mt-6 grid gap-6 md:grid-cols-2">
              {b.rows.map((row) => (
                <li key={row.kind === "request" ? row.id : `gap-${row.index}`}>
                  <BoardCard row={row} height={b.height} />
                </li>
              ))}
            </ul>
          ) : null}
          {b.hidden > 0 ? <p className="mt-4 text-step--1 text-muted">{R.board.hidden(b.hidden)}</p> : null}
          {b.next !== null ? (
            <Button variant="secondary" className="mt-6" disabled={b.busy} onClick={() => void model.loadMore()}>
              {b.busy ? R.reading : R.board.more}
            </Button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function BoardCard({ row, height }: { row: BoardRow; height: number | null }) {
  if (row.kind === "gap")
    return (
      <div className="flex h-full flex-col rounded-md border border-dashed border-line-strong bg-surface p-5">
        <p className="flex items-start gap-2 font-semibold">
          <CircleAlert aria-hidden="true" size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" />
          <span>{R.board.gap}</span>
        </p>
        <p className="mt-2 text-step--1 text-muted">{R.board.gapLine(row.index)}</p>
      </div>
    );
  const answered = row.answered;
  return (
    <Card className="flex h-full flex-col">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 dir="auto" className="min-w-0 text-step-1 font-bold [overflow-wrap:anywhere]">
          {row.text.title}
        </h2>
        {answered ? answered.state === "on_chain" ? <StatusTag label={R.board.answered} /> : <Chip>{R.board.answering}</Chip> : null}
      </div>
      <p dir="auto" className="mt-3 line-clamp-4 whitespace-pre-line border-l-2 border-line-strong pl-4 [overflow-wrap:anywhere]">
        {row.text.description}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-step--1">
        <Area area={row.text.area} />
        {height !== null ? <span className="text-muted">{R.board.ends(block(row.expiresAt))}</span> : null}
      </div>
      <p className="mt-auto pt-4">
        <Link href={requestHref(row.id)} className={buttonClass("secondary")}>
          {R.board.open}
          <span className="sr-only">: {row.text.title}</span>
        </Link>
      </p>
    </Card>
  );
}

// ---- Writing a request ----------------------------------------------------------------------------

type Mode = "board" | "private";

function problemFor(problems: readonly Problem<RequestField | "days">[] | null, field: RequestField | "days"): string | undefined {
  const p = problems?.find((x) => x.field === field);
  return p?.message;
}

export function WriteRequest() {
  const model = useRequests();
  const id = useId();
  const [title, setTitle] = useState("");
  const [field, setField] = useState<FieldOfWork | "">("");
  const [area, setArea] = useState("");
  const [description, setDescription] = useState("");
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [mode, setMode] = useState<Mode>("board");
  const [problems, setProblems] = useState<readonly Problem<RequestField | "days">[] | null>(null);
  const [tooLong, setTooLong] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [checking, setChecking] = useState(false);
  const input: RequestInput = { title, fieldOfWork: field, area, description };

  if (model.role !== null && model.role !== "customer")
    return (
      <Page>
        <SampleMark model={model} />
        <EmptyState title={R.worker.title} line={R.refusal.not_a_customer} />
      </Page>
    );

  async function check(e: FormEvent) {
    e.preventDefault();
    setChecking(true);
    try {
      const d = await model.draft(input, days);
      if (d.ok) {
        setProblems(null);
        setTooLong(false);
        setDraft(d.draft);
      } else if ("problems" in d) {
        setProblems(d.problems);
        setTooLong(false);
      } else setTooLong(true);
    } finally {
      setChecking(false);
    }
  }

  return (
    <Page>
      <SampleMark model={model} />
      <p>
        <Link href={REQUESTS_PATHS.home} className={LINK}>
          <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} className="mr-1" />
          {R.mine.heading}
        </Link>
      </p>
      <h1 className="mt-2 text-step-4 font-extrabold">{R.write.heading}</h1>
      <p className="mt-2 max-w-text text-muted">{R.write.text}</p>
      <div className="mt-6 max-w-text">
        <SendState model={model} />
      </div>
      {draft === null ? (
        <form onSubmit={check} noValidate className="mt-8 grid max-w-text gap-6">
          <TextField id={`${id}-title`} label={R.write.title} hint={R.write.titleHint} value={title} maxLength={REQUEST_TEXT_LIMITS.title} onChange={(e) => setTitle(e.target.value)} error={problemFor(problems, "title")} />
          <SelectField id={`${id}-field`} label={R.write.field} hint={R.write.fieldHint} value={field} onChange={(e) => setField(e.target.value as FieldOfWork | "")} error={problemFor(problems, "fieldOfWork")}>
            <option value="">{R.write.fieldPick}</option>
            {FIELDS_OF_WORK.entries
              .filter((f) => f.key !== "none")
              .map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
          </SelectField>
          <TextField id={`${id}-area`} label={R.write.area} hint={R.write.areaHint} value={area} maxLength={REQUEST_TEXT_LIMITS.area} onChange={(e) => setArea(e.target.value)} error={problemFor(problems, "area")} />
          <div>
            <label htmlFor={`${id}-description`} className="block font-semibold">
              {R.write.description}
            </label>
            <p id={`${id}-description-hint`} className="mt-1 text-step--1 text-muted">
              {R.write.descriptionHint}
            </p>
            <textarea
              id={`${id}-description`}
              rows={6}
              value={description}
              maxLength={REQUEST_TEXT_LIMITS.description}
              onChange={(e) => setDescription(e.target.value)}
              aria-invalid={problemFor(problems, "description") ? true : undefined}
              aria-describedby={`${id}-description-hint${problemFor(problems, "description") ? ` ${id}-description-error` : ""}`}
              className={TEXTAREA}
            />
            {problemFor(problems, "description") ? <FieldError id={`${id}-description-error`}>{problemFor(problems, "description")}</FieldError> : null}
          </div>
          <RadioGroup<Mode>
            name={`${id}-mode`}
            legend={R.write.how}
            value={mode}
            onChange={setMode}
            options={[
              { value: "board", label: R.write.onBoard, line: R.write.onBoardLine },
              { value: "private", label: R.write.privately, line: R.write.privatelyLine },
            ]}
          />
          {mode === "board" ? (
            <SelectField id={`${id}-days`} label={R.write.days} hint={R.write.daysHint} value={String(days)} onChange={(e) => setDays(Number(e.target.value))} error={problemFor(problems, "days")}>
              {[1, 3, 7, 14, 21, 30].map((d) => (
                <option key={d} value={d}>
                  {R.write.dayCount(d)}
                </option>
              ))}
            </SelectField>
          ) : null}
          {tooLong ? (
            <Banner kind="error">
              <p>{R.write.tooLong}</p>
            </Banner>
          ) : null}
          <div>
            <Button type="submit" disabled={checking}>
              {mode === "board" ? R.write.check : R.write.checkPrivate}
            </Button>
          </div>
        </form>
      ) : mode === "board" ? (
        <BoardPreview model={model} draft={draft} days={days} input={input} onEdit={() => setDraft(null)} />
      ) : (
        <PrivateSend model={model} draft={draft} input={input} onEdit={() => setDraft(null)} />
      )}
    </Page>
  );
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-t border-line py-3 sm:grid-cols-[12rem_1fr] sm:gap-4">
      <dt className="font-semibold">{term}</dt>
      <dd dir="auto" className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">
        {children}
      </dd>
    </div>
  );
}

function DraftRows({ draft, days }: { draft: Draft; days: number | null }) {
  return (
    <dl className="mt-4">
      <Row term={R.preview.title}>{draft.request.title}</Row>
      <Row term={R.preview.field}>{fieldLabel(draft.request.fieldOfWork)}</Row>
      <Row term={R.preview.area}>{draft.request.area}</Row>
      <Row term={R.preview.description}>{draft.request.description}</Row>
      {days !== null ? <Row term={R.preview.days}>{R.write.dayCount(days)}</Row> : null}
      {days !== null ? <Row term={R.preview.key}>{R.preview.keyLine}</Row> : null}
    </dl>
  );
}

export function BoardPreview({ model, draft, days, input, onEdit }: { model: RequestsModel; draft: Draft; days: number; input: RequestInput; onEdit: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActResult | null>(null);
  const canSend = model.live && model.connected;
  if (result?.ok)
    return (
      <div className="mt-8 max-w-text">
        <Banner kind="success" title={R.preview.posted}>
          <p>{R.preview.postedLine}</p>
        </Banner>
        <p className="mt-4">
          <Link href={REQUESTS_PATHS.home} className={buttonClass("secondary")}>
            {R.preview.open}
          </Link>
        </p>
      </div>
    );
  return (
    <section aria-labelledby="preview-title" className="mt-8 max-w-text">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="preview-title" className="text-step-2 font-bold">
          {R.preview.heading}
        </h2>
        <VisibilityTag kind="public" label={R.preview.publicTag} />
      </div>
      <p className="mt-2 text-muted">{R.preview.text}</p>
      <DraftRows draft={draft} days={days} />
      <h3 className="mt-6 font-bold">{R.preview.notPublic}</h3>
      <ul className="mt-2 grid list-disc gap-2 pl-5 text-step--1 text-muted">
        {R.preview.notPublicItems.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
      <p className="mt-4 text-step--1 text-muted">{R.preview.shield}</p>
      <div className="mt-6 rounded-md border border-line bg-surface p-4">
        <p className="font-semibold">{R.fee.heading}</p>
        <p className="mt-1 text-step--1 text-muted">{R.fee.text}</p>
        <p className="mt-2 text-step--1 text-muted">{R.fee.unknown}</p>
      </div>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button
          disabled={!canSend || busy}
          onClick={async () => {
            setBusy(true);
            setResult(null);
            try {
              setResult(await model.post(input, days));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? R.preview.posting : R.preview.post}
        </Button>
        <Button variant="secondary" onClick={onEdit} disabled={busy}>
          {R.preview.edit}
        </Button>
      </div>
      {!model.live ? <p className="mt-3 text-step--1 text-muted">{R.notLive.line}</p> : null}
      <StageLine model={model} />
      <Refusal result={result} />
    </section>
  );
}

export function PrivateSend({ model, draft, input, onEdit }: { model: RequestsModel; draft: Draft; input: RequestInput; onEdit: () => void }) {
  const id = useId();
  const [names, setNames] = useState("");
  const [listed, setListed] = useState<readonly string[] | null>(null);
  const [keptBack, setKeptBack] = useState(0);
  const [listFailure, setListFailure] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActResult | null>(null);
  const canSend = model.lettersOpen && model.connected;
  const picked = names
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const add = (name: string) => setNames((now) => (picked.includes(name) ? now : [...picked, name].join("\n")));
  if (result?.ok)
    return (
      <div className="mt-8 max-w-text">
        <Banner kind="success" title={R.privately.sent}>
          <p>{R.privately.sentLine}</p>
        </Banner>
        <p className="mt-4">
          <Link href={REQUESTS_PATHS.home} className={buttonClass("secondary")}>
            {R.preview.open}
          </Link>
        </p>
      </div>
    );
  return (
    <section aria-labelledby="private-title" className="mt-8 max-w-text">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="private-title" className="text-step-2 font-bold">
          {R.privately.heading}
        </h2>
        <VisibilityTag kind="private" label={R.write.privately} />
      </div>
      <p className="mt-2 text-muted">{R.privately.text}</p>
      <DraftRows draft={draft} days={null} />
      <h3 className="mt-6 font-bold">{R.privately.how}</h3>
      <ul className="mt-2 grid list-disc gap-2 pl-5 text-step--1 text-muted">
        {R.privately.howItems.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
      <div className="mt-6">
        <label htmlFor={`${id}-names`} className="block font-semibold">
          {R.privately.names}
        </label>
        <p id={`${id}-names-hint`} className="mt-1 text-step--1 text-muted">
          {R.privately.namesHint}
        </p>
        <textarea id={`${id}-names`} rows={4} value={names} onChange={(e) => setNames(e.target.value)} aria-describedby={`${id}-names-hint`} className={TEXTAREA} spellCheck={false} autoCapitalize="none" />
      </div>
      <div className="mt-6 rounded-md border border-line bg-surface p-4">
        <p className="font-semibold">{R.privately.fromListings}</p>
        <p className="mt-1 text-step--1 text-muted">{R.privately.fromListingsLine}</p>
        {model.listingsOpen ? (
          <Button
            variant="secondary"
            className="mt-3"
            disabled={loading}
            onClick={async () => {
              setLoading(true);
              setListFailure(null);
              try {
                const r = await model.businessesIn(draft.fieldCode);
                if (r.ok) {
                  setListed(r.names);
                  setKeptBack(r.keptBack ?? 0);
                }
                else setListFailure(r.reason);
              } finally {
                setLoading(false);
              }
            }}
          >
            {loading ? R.privately.loading : R.privately.load}
          </Button>
        ) : (
          <p className="mt-2 text-step--1 text-muted">{R.privately.listingsNotLive}</p>
        )}
        {listFailure ? <p className="mt-2 text-step--1 text-danger">{reasonText(listFailure)}</p> : null}
        {listed !== null && keptBack > 0 ? <p className="mt-2 text-step--1 text-muted">{CHAIN_NAME.hidden.businesses(keptBack)}</p> : null}
        {listed !== null ? (
          listed.length === 0 ? (
            <p className="mt-3 text-step--1 text-muted">{R.privately.noneListed}</p>
          ) : (
            <ul className="mt-3 flex flex-wrap gap-2">
              {listed.map((name) => (
                <li key={name}>
                  <Button variant="secondary" onClick={() => add(name)} disabled={picked.includes(name)} aria-pressed={picked.includes(name)}>
                    {R.privately.pick(name)}
                  </Button>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </div>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button
          disabled={!canSend || busy}
          onClick={async () => {
            setBusy(true);
            setResult(null);
            try {
              setResult(await model.sendPrivately(input, picked));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? R.privately.sending : R.privately.send}
        </Button>
        <Button variant="secondary" onClick={onEdit} disabled={busy}>
          {R.preview.edit}
        </Button>
      </div>
      {!model.lettersOpen ? <p className="mt-3 text-step--1 text-muted">{R.privately.lettersClosed}</p> : null}
      <StageLine model={model} />
      <Refusal result={result} />
    </section>
  );
}

// ---- One request, and answering it ----------------------------------------------------------------

/**
 * The id a request page's address names after "#", or null when it is not one. Only the one way
 * the app writes an id is taken (decimal, no leading zero), so one request has one address and the
 * page matches it against the ids kept in the vault.
 */
export const idFromAddress = (v: string | null): string | null => (v !== null && /^(0|[1-9][0-9]{0,79})$/.test(v) ? v : null);

export function OneRequest({ id }: { id: string | null }) {
  const { readOne, live } = useRequests();
  const [read, setRead] = useState<OneRead | null>(null);
  useEffect(() => {
    if (id === null || !live) return;
    let on = true;
    void readOne(id).then((r) => {
      if (on) setRead(r);
    });
    return () => {
      on = false;
    };
  }, [id, live, readOne]);
  return <OneRequestView id={id} read={read} />;
}

/** One request's page once read (or while reading: `read` null). */
export function OneRequestView({ id, read }: { id: string | null; read: OneRead | null }) {
  const model = useRequests();
  const back = (
    <p>
      <Link href={REQUESTS_PATHS.home} className={LINK}>
        <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} className="mr-1" />
        {R.one.back}
      </Link>
    </p>
  );
  if (id === null)
    return (
      <Page>
        <SampleMark model={model} />
        {back}
        <Banner kind="error" className="mt-4">
          <p>{R.one.badId}</p>
        </Banner>
      </Page>
    );
  if (!model.live)
    return (
      <Page>
        <SampleMark model={model} />
        {back}
        <div className="mt-4">
          <SendState model={model} />
        </div>
      </Page>
    );
  if (read === null)
    return (
      <Page>
        <SampleMark model={model} />
        {back}
        <p role="status" className="mt-4 text-muted">
          {R.reading}
        </p>
      </Page>
    );
  if (!read.ok)
    return (
      <Page>
        <SampleMark model={model} />
        {back}
        <Banner kind="error" className="mt-4">
          <p>{read.reason === "no_request" ? R.one.missing : read.reason === "unreadable_words" ? R.one.unreadableWords : R.one.unreadable}</p>
        </Banner>
      </Page>
    );
  const r = read.request;
  const ended = r.stored === "open" && read.height >= r.expiresAt;
  const field = fieldByCode(r.fieldOfWork);
  const mineToo = model.kept?.mine.some((m) => m.id === id) ?? false;
  const answered = model.kept?.answered.find((a) => a.request === id) ?? null;
  return (
    <Page>
      <SampleMark model={model} />
      {back}
      <article aria-labelledby="request-title" className="mt-4 max-w-text">
        <h1 id="request-title" dir="auto" className="text-step-4 font-extrabold [overflow-wrap:anywhere]">
          {read.text.title}
        </h1>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-step--1">
          <Chip>{field ? field.label : String(r.fieldOfWork)}</Chip>
          <Area area={read.text.area} />
          <span className="text-muted">{R.board.ends(block(r.expiresAt))}</span>
          <VisibilityTag kind="public" label={R.preview.publicTag} />
        </div>
        <p dir="auto" className="mt-6 whitespace-pre-line border-l-2 border-line-strong pl-4 text-step-1 [overflow-wrap:anywhere]">
          {read.text.description}
        </p>
      </article>
      <div className="mt-10 max-w-text">
        {r.stored === "closed" || r.stored === "removed" ? (
          <Banner kind="info">
            <p>{R.one.closed}</p>
          </Banner>
        ) : ended ? (
          <Banner kind="info">
            <p>{R.one.expired}</p>
          </Banner>
        ) : mineToo ? (
          <Banner kind="info">
            <p>{R.one.yours}</p>
          </Banner>
        ) : model.role === "business" && model.field?.ok && model.field.code !== r.fieldOfWork && !answered ? (
          <Banner kind="info">
            <p>{R.one.outsideField}</p>
          </Banner>
        ) : model.role === "business" ? (
          <AnswerForm model={model} id={id} answered={answered} />
        ) : (
          <Banner kind="info">
            <p>{R.answer.notBusiness}</p>
          </Banner>
        )}
      </div>
    </Page>
  );
}

function AnswerForm({ model, id, answered }: { model: RequestsModel; id: string; answered: { state: string; mayHaveLanded: boolean } | null }) {
  const fid = useId();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActResult | null>(null);
  const bytes = utf8(text).length;
  const over = bytes - MAX_ANSWER_TEXT_BYTES;
  const canSend = model.live && model.connected;
  if (answered?.state === "on_chain" || result?.ok)
    return (
      <Banner kind="success" title={result?.ok ? R.answer.sent : R.answer.once}>
        <p>{R.answer.sentLine}</p>
      </Banner>
    );
  if (answered)
    return (
      <section aria-labelledby={`${fid}-pending`}>
        <h2 id={`${fid}-pending`} className="text-step-2 font-bold">
          {R.board.answering}
        </h2>
        <StageLine model={model} />
        <div className="mt-4 flex flex-wrap items-start gap-4">
          <div>
            <Act label={R.answer.retry} busyLabel={R.answer.sending} run={() => model.retryAnswer(id)} variant="primary" disabled={!canSend || model.stage !== "idle"} />
            <p className="mt-1 max-w-text text-step--1 text-muted">{R.answer.retryNote}</p>
          </div>
          {answered.state === "failed" && !answered.mayHaveLanded ? (
            <div>
              <Act label={R.answer.giveUp} busyLabel={R.answer.giveUp} run={() => model.giveUpAnswer(id)} variant="quiet" />
              <p className="mt-1 max-w-text text-step--1 text-muted">{R.answer.giveUpNote}</p>
            </div>
          ) : null}
        </div>
      </section>
    );
  return (
    <section aria-labelledby={`${fid}-title`}>
      <h2 id={`${fid}-title`} className="text-step-2 font-bold">
        {R.answer.heading}
      </h2>
      <p className="mt-2 text-muted">{R.answer.text}</p>
      <div className="mt-4">
        <SendState model={model} />
      </div>
      <form
        className="mt-6"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setResult(null);
          try {
            setResult(await model.answer(id, text));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label htmlFor={`${fid}-text`} className="block font-semibold">
          {R.answer.label}
        </label>
        <p id={`${fid}-hint`} className="mt-1 text-step--1 text-muted">
          {R.answer.hint}
        </p>
        <textarea id={`${fid}-text`} rows={6} value={text} onChange={(e) => setText(e.target.value)} aria-invalid={over > 0 ? true : undefined} aria-describedby={`${fid}-hint ${fid}-count`} className={TEXTAREA} />
        <p id={`${fid}-count`} aria-live="polite" className={`mt-2 text-step--1 ${over > 0 ? "text-danger" : "text-muted"}`}>
          {R.answer.count(bytes)}
        </p>
        <div className="mt-4 grid gap-2 rounded-md border border-line bg-surface p-4 text-step--1">
          <p className="flex flex-wrap items-center gap-2">
            <VisibilityTag kind="private" label={R.answer.label} />
          </p>
          <p className="text-muted">{R.answer.sealed}</p>
          <p className="mt-2 flex flex-wrap items-center gap-2">
            <VisibilityTag kind="public" label={R.preview.publicTag} />
          </p>
          <p className="text-muted">{R.answer.public}</p>
          <p className="mt-2 text-muted">{R.answer.shield}</p>
        </div>
        <div className="mt-6">
          <Button type="submit" disabled={!canSend || busy || over > 0 || text.trim() === ""}>
            {busy ? R.answer.sending : R.answer.send}
          </Button>
        </div>
        <StageLine model={model} />
        <Refusal result={result} />
      </form>
      {!model.live ? <StateTag label={R.beingBuilt} className="mt-4" /> : null}
    </section>
  );
}
