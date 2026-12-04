"use client";

import { ArrowLeft, Ban, MessageSquarePlus, RefreshCw } from "lucide-react";
import Link from "next/link";
import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import { type Conversation, type LocalId, type StoredMessage, byteLength, cleanLine, MAX_HELLO_LINE_BYTES, parseLocalId } from "@kalux/core";
import type { OutboxEntry } from "../../messages/outbox";
import { countText } from "../../messages/composer";
import { type ListRow, type Thread, listRows, previewOf, threadOf } from "../../messages/view";
import { PATHS } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { Banner, FieldError, TextField } from "../app/Field";
import { StepHeading } from "../app/StepFrame";
import { Button, buttonClass } from "../ui/Button";
import { SampleTag, StatusTag } from "../ui/Tag";
import { MESSAGES, MESSAGES_PATHS, threadHref } from "./copy";
import { type MessagesModel, useMessages } from "./model";

// The messages pages: the list of conversations, a new conversation by name, and one
// conversation with its hello, its messages, what is on its way and the composer. Every page
// renders while the programs are absent, and then says what opens when they are live.

const statusKey = (c: Pick<Conversation, "hello" | "link">, confirmed: boolean): keyof typeof MESSAGES.hello.status =>
  c.link === "application" && !confirmed
    ? "application_unconfirmed"
    : c.hello.status === "requested" ? (c.hello.by === "me" ? "requested_me" : "requested_them") : c.hello.status === "connected" && !confirmed ? "waiting_first" : c.hello.status;

const rowStatus = (row: ListRow): string =>
  row.application && !row.confirmed
    ? MESSAGES.hello.status.application_unconfirmed
    : row.hello === "requested"
    ? row.requestedBy === "me"
      ? MESSAGES.hello.status.requested_me
      : MESSAGES.hello.status.requested_them
    : row.hello === "connected" && !row.confirmed
      ? MESSAGES.hello.status.waiting_first
      : MESSAGES.hello.status[row.hello];

/** An error said where screen readers hear it. */
function ActError({ id, text }: { id: string; text: string | null }) {
  return <div role="alert">{text ? <FieldError id={id}>{text}</FieldError> : null}</div>;
}

/** The banners every messages page shows above its content, in order of what matters most. */
export function Notices({ model, needNames = false }: { model: MessagesModel; needNames?: boolean }) {
  return (
    <div className="grid gap-4">
      {model.sample ? (
        <Banner title={MESSAGES.sample}>
          <p>{MESSAGES.sampleNote}</p>
        </Banner>
      ) : null}
      {model.problem ? (
        <Banner kind="error" title={MESSAGES.damaged.title}>
          <p>{MESSAGES.damaged.text}</p>
        </Banner>
      ) : null}
      {!model.lettersOpen ? (
        <Banner kind="info" title={MESSAGES.closed.title}>
          <p>{MESSAGES.closed.text}</p>
        </Banner>
      ) : model.otherWallet ? (
        <Banner kind="warning" title={MESSAGES.otherWallet.title}>
          <p>{MESSAGES.otherWallet.text}</p>
          <Link href={PATHS.account} className="mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
            {MESSAGES.otherWallet.action}
          </Link>
        </Banner>
      ) : !model.connected ? (
        <Banner kind="warning" title={MESSAGES.noWallet.title}>
          <p>{MESSAGES.noWallet.text}</p>
          <Link href={PATHS.account} className="mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
            {MESSAGES.noWallet.action}
          </Link>
        </Banner>
      ) : null}
      {needNames && !model.namesOpen ? (
        <Banner kind="info" title={MESSAGES.namesClosed.title}>
          <p>{MESSAGES.namesClosed.text}</p>
        </Banner>
      ) : null}
    </div>
  );
}

function CheckButton({ model }: { model: MessagesModel }) {
  const { check } = model;
  const r = check.report;
  const said = check.failed
    ? MESSAGES.check.failed
    : r
      ? [r.added + r.recovered > 0 ? MESSAGES.check.found(r.added + r.recovered) : "", r.hellos > 0 ? MESSAGES.check.hellos(r.hellos) : "", r.incomplete > 0 ? MESSAGES.check.waiting(r.incomplete) : ""].filter(Boolean).join(" ") || MESSAGES.check.none
      : "";
  if (!model.lettersOpen || !model.connected) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="secondary" onClick={() => void model.checkLetters()} disabled={check.busy}>
        <RefreshCw aria-hidden="true" size={18} strokeWidth={1.75} />
        {check.busy ? MESSAGES.check.busy : MESSAGES.check.action}
      </Button>
      <p className="text-step--1 text-muted" aria-live="polite">
        {said}
      </p>
    </div>
  );
}

export function Privacy() {
  return (
    <section aria-labelledby="messages-privacy" className="mt-12 max-w-2xl border-t border-line pt-6">
      <h2 id="messages-privacy" className="text-step-1 font-bold">
        {MESSAGES.privacy.heading}
      </h2>
      <ul className="mt-3 grid gap-2 text-step--1 text-muted">
        {MESSAGES.privacy.items.map((item) => (
          <li key={item} className="max-w-text">
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- The list ---------------------------------------------------------------------------------

function previewText(row: ListRow): string {
  if (!row.preview) return MESSAGES.list.noMessages;
  const label = row.preview.kind === "hello" && !row.preview.mine && !row.confirmed ? MESSAGES.list.helloUnconfirmed : MESSAGES.list.hello;
  const text = row.preview.kind === "hello" ? (row.preview.text ? `${label}: ${row.preview.text}` : label) : row.preview.text;
  return row.preview.mine ? `${MESSAGES.list.you} ${text}` : text;
}

export function ConversationList({ rows }: { rows: readonly ListRow[] }) {
  if (rows.length === 0) return <EmptyState title={MESSAGES.list.empty} line={MESSAGES.list.emptyLine} />;
  return (
    <ul aria-label={MESSAGES.list.label} className="divide-y divide-line overflow-hidden rounded-md border border-line bg-surface">
      {rows.map((row) => (
        <li key={row.id}>
          <Link href={threadHref(row.id)} className="flex min-h-16 items-start gap-4 p-4 hover:bg-sunk focus-visible:bg-sunk sm:p-5">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-semibold text-text">{row.name ?? MESSAGES.list.unnamed}</span>
                <span className="text-step--1 text-muted">{rowStatus(row)}</span>
              </p>
              <p className="mt-1 truncate text-step--1 text-muted">{previewText(row)}</p>
              {row.waiting > 0 ? <p className="mt-1 text-step--1 font-medium text-text">{row.failed ? MESSAGES.list.failed : MESSAGES.list.waiting(row.waiting)}</p> : null}
            </div>
            {row.unread > 0 ? (
              <span className="inline-flex min-h-6 shrink-0 items-center rounded-sm bg-primary px-2 text-step--1 font-semibold text-on-primary">{MESSAGES.list.unread(row.unread)}</span>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function MessagesList() {
  const model = useMessages();
  const rows = model.book ? listRows(model.book) : [];
  return (
    <div className="page py-8 lg:py-12">
      <section aria-labelledby="messages-title" className="max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <StepHeading id="messages-title">{MESSAGES.list.heading}</StepHeading>
            {model.sample ? <SampleTag label={MESSAGES.sample} /> : null}
          </div>
          <Link href={MESSAGES_PATHS.start} className={buttonClass("primary")}>
            <MessageSquarePlus aria-hidden="true" size={18} strokeWidth={1.75} />
            {MESSAGES.list.start}
          </Link>
        </div>
        <p className="mt-4 max-w-lead text-step-1 text-muted">{MESSAGES.list.text}</p>
        <div className="mt-6">
          <Notices model={model} />
        </div>
        <div className="mt-6">
          <CheckButton model={model} />
        </div>
        <div className="mt-6">{model.book || model.problem ? <ConversationList rows={rows} /> : null}</div>
      </section>
      <Privacy />
    </div>
  );
}

// ---- Starting ---------------------------------------------------------------------------------

export function StartConversation() {
  const model = useMessages();
  const id = useId();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closed = !model.namesOpen;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (closed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await model.start(typed);
      if (r.ok) model.go(threadHref(r.id));
      else setError((MESSAGES.start.refusal as Record<string, string>)[r.reason] ?? MESSAGES.start.other);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page py-8 lg:py-12">
      <section aria-labelledby="start-title" className="max-w-2xl">
        <Link href={MESSAGES_PATHS.list} className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary">
          <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} />
          {MESSAGES.thread.back}
        </Link>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <StepHeading id="start-title">{MESSAGES.start.heading}</StepHeading>
          {model.sample ? <SampleTag label={MESSAGES.sample} /> : null}
        </div>
        <p className="mt-4 max-w-lead text-step-1 text-muted">{MESSAGES.start.text}</p>
        <div className="mt-6">
          <Notices model={model} needNames />
        </div>
        <form onSubmit={submit} className="mt-6 grid gap-4" noValidate>
          <TextField
            id={`${id}-name`}
            label={MESSAGES.start.label}
            hint={MESSAGES.start.hint}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={closed}
            error={error ?? undefined}
          />
          <div>
            <Button type="submit" disabled={closed || busy || typed.trim() === ""}>
              {busy ? MESSAGES.start.busy : MESSAGES.start.action}
            </Button>
          </div>
        </form>
      </section>
      <Privacy />
    </div>
  );
}

// ---- One conversation -------------------------------------------------------------------------

function MessageItem({ item, them, confirmed }: { item: StoredMessage; them: string; confirmed: boolean }) {
  const p = previewOf(item);
  const isHello = item.message.kind === "hello";
  const body = p.kind === "other" ? MESSAGES.thread.unknownKind : p.text;
  return (
    <li className={`flex ${item.mine ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[85%] rounded-md border p-3 sm:max-w-[70%] ${item.mine ? "border-primary bg-surface" : "border-line bg-sunk"}`}>
        <p className="text-step--1 font-semibold text-muted">
          {item.mine ? MESSAGES.thread.mine : them}
          {isHello ? ` · ${!item.mine && !confirmed ? MESSAGES.thread.helloUnconfirmed : MESSAGES.thread.helloMessage}` : ""}
        </p>
        {body ? <p className="mt-1 whitespace-pre-wrap break-words text-text">{body}</p> : null}
        {item.conflict ? <p className="mt-1 text-step--1 text-muted">{MESSAGES.thread.crossed}</p> : null}
        {item.mine ? (
          <p className="mt-2">
            <StatusTag label={MESSAGES.thread.onChain} />
          </p>
        ) : null}
      </div>
    </li>
  );
}

function pendingWords(entry: OutboxEntry, stage: MessagesModel["stage"]): string {
  if (entry.status === "failed") return `${MESSAGES.sending.failed}. ${MESSAGES.sending.problem[entry.problem ?? "uncertain"]}`;
  if (entry.status === "given_up") return MESSAGES.sending.givenUp;
  if (entry.status === "waiting") return MESSAGES.sending.waiting;
  // asking or sent: the live stage while a send is running, else it stopped part way.
  if (stage === "checking") return MESSAGES.sending.checking;
  if (stage === "asking_wallet") return MESSAGES.sending.asking;
  if (stage === "following") return MESSAGES.sending.following;
  if (stage === "wallet_still_open") return MESSAGES.sending.stillOpen;
  return MESSAGES.sending.unfinished;
}

export function PendingList({ pending, model }: { pending: readonly OutboxEntry[]; model: MessagesModel }) {
  if (pending.length === 0) return null;
  const running = model.stage !== "idle";
  return (
    <ul className="mt-4 grid gap-3" aria-live="polite">
      {pending.map((entry) => {
        const text = entry.message.kind === "text" ? entry.message.body.text : entry.message.kind === "hello" ? MESSAGES.thread.helloMessage : "";
        const stopped = entry.status === "failed" || ((entry.status === "asking" || entry.status === "sent" || entry.status === "waiting") && !running);
        return (
          <li key={entry.id} className="flex justify-end">
            <div className="max-w-[85%] rounded-md border border-dashed border-line-strong bg-surface p-3 sm:max-w-[70%]">
              <p className="whitespace-pre-wrap break-words text-text">{text}</p>
              <p className="mt-2 text-step--1 font-medium text-text">{pendingWords(entry, model.stage)}</p>
              {stopped ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="secondary" disabled={running || !model.lettersOpen || !model.connected} onClick={() => void model.retry(entry.id)}>
                    {MESSAGES.sending.retry}
                  </Button>
                  <Button variant="quiet" disabled={running} onClick={() => void model.giveUp(entry.id)}>
                    {MESSAGES.sending.giveUp}
                  </Button>
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function Composer({ id, model, blocked, confirmed = true, application = false }: { id: LocalId; model: MessagesModel; blocked: boolean; confirmed?: boolean; application?: boolean }) {
  const fieldId = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const count = countText(text);
  const running = model.stage !== "idle";
  const closedWhy = blocked
    ? MESSAGES.composer.blocked
    : !model.lettersOpen
      ? MESSAGES.composer.closed
      : !model.connected
        ? MESSAGES.composer.notConnected
        : !confirmed
          ? application
            ? MESSAGES.composer.notConfirmedApplication
            : MESSAGES.composer.notConfirmed
          : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (closedWhy || count.empty || count.over || running) return;
    setError(null);
    const sent = text;
    const r = await model.send(id, sent);
    if (r.ok) setText("");
    else if (!r.shown) setError(MESSAGES.errors.generic);
  }

  const countId = `${fieldId}-count`;
  return (
    <form onSubmit={submit} className="mt-6 border-t border-line pt-6" noValidate>
      <label htmlFor={fieldId} className="block font-semibold text-text">
        {MESSAGES.composer.label}
      </label>
      {closedWhy ? (
        <p id={`${fieldId}-closed`} className="mt-1 max-w-text text-step--1 text-muted">
          {closedWhy}
        </p>
      ) : null}
      <textarea
        id={fieldId}
        rows={4}
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={closedWhy !== null}
        aria-invalid={count.over ? true : undefined}
        aria-describedby={[closedWhy ? `${fieldId}-closed` : "", countId].filter(Boolean).join(" ")}
        className="mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger disabled:opacity-45"
      />
      <div id={countId} className="mt-2 text-step--1" aria-live="polite">
        {count.over ? <FieldError id={`${fieldId}-over`}>{MESSAGES.composer.over(-count.left)}</FieldError> : <p className="text-muted">{MESSAGES.composer.count(count.bytes)}</p>}
        {!count.over && count.goes === "maybe_page" ? <p className="mt-1 max-w-text text-muted">{MESSAGES.composer.page}</p> : null}
      </div>
      <ActError id={`${fieldId}-error`} text={error} />
      <div className="mt-3">
        <Button type="submit" disabled={closedWhy !== null || count.empty || count.over || running}>
          {running ? MESSAGES.composer.sending : MESSAGES.composer.send}
        </Button>
      </div>
    </form>
  );
}

function HelloPanel({ thread, model }: { thread: Thread; model: MessagesModel }) {
  const fieldId = useId();
  const [line, setLine] = useState("");
  const [error, setError] = useState<string | null>(null);
  const c = thread.conversation;
  const name = c.them.name ?? MESSAGES.list.unnamed;
  const tooLong = byteLength(cleanLine(line)) > MAX_HELLO_LINE_BYTES;
  const running = model.stage !== "idle";
  const canSend = model.lettersOpen && model.connected && !running && !tooLong;
  const status = statusKey(c, thread.confirmed);
  const answering = thread.actions.includes("answer_hello");

  async function hello(e: FormEvent) {
    e.preventDefault();
    if (!canSend) return;
    setError(null);
    const r = await model.sayHello(c.id, line);
    if (r.ok) setLine("");
    else if (!r.shown) setError(MESSAGES.errors.generic);
  }

  async function decline() {
    setError(null);
    const r = await model.move(c.id, "decline");
    if (!r.ok) setError(MESSAGES.errors.generic);
  }

  if (status === "connected") return null;
  if (status === "application_unconfirmed") {
    return (
      <section aria-labelledby={`${fieldId}-h`} className="mt-6 rounded-md border border-line bg-surface p-5">
        <h2 id={`${fieldId}-h`} className="font-semibold [overflow-wrap:anywhere]">
          {MESSAGES.application.heading(name)}
        </h2>
        <p className="mt-1 max-w-text text-step--1 text-muted">{MESSAGES.application.text(name)}</p>
      </section>
    );
  }
  if (status === "blocked") {
    return (
      <section aria-labelledby={`${fieldId}-h`} className="mt-6 rounded-md border border-line bg-surface p-5">
        <h2 id={`${fieldId}-h`} className="font-semibold">
          {MESSAGES.hello.blockedHeading(name)}
        </h2>
        <p className="mt-1 max-w-text text-step--1 text-muted">{MESSAGES.hello.blockedText}</p>
        <Button variant="secondary" className="mt-3" onClick={() => void model.move(c.id, "unblock")}>
          {MESSAGES.actions.unblock}
        </Button>
      </section>
    );
  }

  if (status === "stranger" && !thread.actions.includes("say_hello")) return null;

  // Their hellos still to be told apart: the one the conversation holds, then the others.
  const held = [...c.messages].reverse().find((m) => !m.mine && m.message.kind === "hello");
  const lines = [...(held && status === "requested_them" ? [previewOf(held).text] : []), ...thread.others.map((o) => o.hello.body.line)];
  const lineList =
    lines.some((l) => l !== "") ? (
      <ul className="mt-2 grid gap-1 text-step--1 text-muted">
        {lines.map((l, i) =>
          l ? (
            <li key={i}>
              {MESSAGES.hello.theirLine} <span className="whitespace-pre-wrap break-words text-text">{l}</span>
            </li>
          ) : null,
        )}
      </ul>
    ) : null;

  let heading: string;
  let text: ReactNode;
  if (status === "requested_me") {
    heading = answering ? MESSAGES.hello.otherHeading(name) : MESSAGES.hello.waitingHeading;
    text = answering ? MESSAGES.hello.otherText(name) : MESSAGES.hello.waitingText(name);
  } else if (status === "waiting_first") {
    heading = answering ? MESSAGES.hello.otherHeading(name) : MESSAGES.hello.firstHeading;
    text = MESSAGES.hello.firstText(name);
  } else if (status === "requested_them") {
    heading = MESSAGES.hello.theirsHeading(name, lines.length);
    text = MESSAGES.hello.unconfirmedText(name);
  } else {
    heading = MESSAGES.hello.sayHeading;
    text = MESSAGES.hello.sayText(name);
  }
  const offersForm = status === "stranger" ? thread.actions.includes("say_hello") : answering;

  return (
    <section aria-labelledby={`${fieldId}-h`} className="mt-6 rounded-md border border-line bg-surface p-5">
      <h2 id={`${fieldId}-h`} className="font-semibold">
        {heading}
      </h2>
      <p className="mt-1 max-w-text text-step--1 text-muted">{text}</p>
      {status !== "stranger" ? lineList : null}
      {offersForm ? (
        <form onSubmit={hello} className="mt-4 grid gap-3" noValidate>
          <TextField
            id={`${fieldId}-line`}
            label={MESSAGES.hello.lineLabel}
            hint={MESSAGES.hello.lineHint}
            value={line}
            onChange={(e) => setLine(e.target.value)}
            disabled={!model.lettersOpen}
            error={tooLong ? MESSAGES.composer.over(byteLength(cleanLine(line)) - MAX_HELLO_LINE_BYTES) : undefined}
          />
          {!model.lettersOpen ? <p className="text-step--1 text-muted">{MESSAGES.composer.closed}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!canSend}>
              {running ? MESSAGES.hello.sending : status === "requested_them" ? MESSAGES.hello.answer : status === "stranger" ? MESSAGES.hello.send : MESSAGES.hello.answerAgain}
            </Button>
            {thread.actions.includes("decline") ? (
              <Button variant="secondary" disabled={running} onClick={() => void decline()}>
                {MESSAGES.hello.decline}
              </Button>
            ) : null}
          </div>
        </form>
      ) : null}
      <ActError id={`${fieldId}-error`} text={error} />
    </section>
  );
}

export function ThreadView({ id }: { id: LocalId | null }) {
  const model = useMessages();
  const thread = id && model.book ? threadOf(model.book, id) : null;
  const unread = thread?.unread ?? 0;
  const { markRead } = model;
  useEffect(() => {
    if (id && unread > 0) void markRead(id);
  }, [id, unread, markRead]);

  if (!model.book && !model.problem) return null;
  if (!thread || !id) {
    return (
      <div className="page py-8 lg:py-12">
        <Link href={MESSAGES_PATHS.list} className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary">
          <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} />
          {MESSAGES.thread.back}
        </Link>
        <div className="mt-6 max-w-2xl">
          <Notices model={model} />
          <div className="mt-6">
            <EmptyState title={MESSAGES.thread.notFound} line={MESSAGES.thread.notFoundLine} />
          </div>
        </div>
      </div>
    );
  }
  const c = thread.conversation;
  const name = c.them.name ?? MESSAGES.list.unnamed;
  const blocked = c.hello.status === "blocked";
  return (
    <div className="page py-8 lg:py-12">
      <section aria-labelledby="thread-title" className="max-w-3xl">
        <Link href={MESSAGES_PATHS.list} className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary">
          <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} />
          {MESSAGES.thread.back}
        </Link>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <StepHeading id="thread-title">{name}</StepHeading>
            {model.sample ? <SampleTag label={MESSAGES.sample} /> : null}
          </div>
          {!blocked ? (
            <Button variant="secondary" onClick={() => void model.move(c.id, "block")}>
              <Ban aria-hidden="true" size={18} strokeWidth={1.75} />
              {MESSAGES.actions.block}
            </Button>
          ) : null}
        </div>
        <p className="mt-2 text-step--1 text-muted">{MESSAGES.hello.status[statusKey(c, thread.confirmed)]}</p>
        <div className="mt-6">
          <Notices model={model} />
        </div>
        <HelloPanel thread={thread} model={model} />
        <h2 className="sr-only">{MESSAGES.thread.messages}</h2>
        {thread.messages.length === 0 && thread.pending.length === 0 ? <p className="mt-6 text-muted">{MESSAGES.thread.empty}</p> : null}
        <ol aria-label={MESSAGES.thread.messages} className="mt-6 grid gap-3">
          {thread.messages.map((m) => (
            <MessageItem key={m.message.id} item={m} them={c.link === "application" && !thread.confirmed ? MESSAGES.thread.saysFrom(name) : name} confirmed={thread.confirmed} />
          ))}
        </ol>
        <PendingList pending={thread.pending} model={model} />
        {c.hello.status === "connected" || blocked ? <Composer id={c.id} model={model} blocked={blocked} confirmed={thread.confirmed} application={c.link === "application"} /> : null}
      </section>
      <Privacy />
    </div>
  );
}

/** The id in the page's query, or null when it is not one. */
export function idFromQuery(value: string | null): LocalId | null {
  const parsed = parseLocalId(value);
  return parsed.ok ? parsed.value : null;
}
