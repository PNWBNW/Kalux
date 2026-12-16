"use client";

// The interview message (docs/architecture/HANDOFF.md, part 6, slice H9). The business proposes an
// interview in a conversation an application began: when, where and a note, sent as one sealed
// message (one approval in Shield; a long note may go as pages, and the form says so before it is
// sent). Either side then sees the three texts in the conversation. `where` is drawn as plain text
// with a button that copies it, never as a link, whatever it holds: no <a>, no href, and the page
// asks phones not to turn numbers or addresses into links (app/layout.tsx, formatDetection).
// The app hosts nothing beyond this: no call, no calendar entry, no reminder.

import { CalendarClock, Copy } from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";
import { type Conversation, MAX_INTERVIEW_LINE_BYTES, MAX_NOTE_BYTES, type MessageBody, byteLength } from "@kalux/core";
import { type InterviewField, type InterviewInput, type InterviewProblem, cleanInterview, interviewGoes, interviewOpen, interviewProblems } from "../../apply/interview";
import { FieldError, TextField } from "../app/Field";
import { MESSAGES } from "../messages/copy";
import type { MessagesModel } from "../messages/model";
import { Button } from "../ui/Button";
import { APPLY } from "./copy";

const I = APPLY.interview;

const TEXTAREA =
  "mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger disabled:opacity-45";

const EMPTY: InterviewInput = { when: "", where: "", note: "" };

/** The words for a field's problem. */
function problemWords(p: InterviewProblem): string {
  if (p.code === "too_long") return p.field === "note" ? I.problems.tooLongNote : I.problems.tooLongLine;
  return I.problems[p.code];
}

/** The words for how a send ended, or null when it went (or its state already shows below). */
export function interviewLine(r: Awaited<ReturnType<MessagesModel["interview"]>>): string | null {
  if (r.ok || r.shown) return null;
  return r.reason in I.refusal ? I.refusal[r.reason as keyof typeof I.refusal] : MESSAGES.errors.generic;
}

/** The form, on the business's side of a conversation an application began, while the application is open. */
export function InterviewForm({ conversation, model }: { conversation: Conversation; model: MessagesModel }) {
  const id = useId();
  const [input, setInput] = useState<InterviewInput>(EMPTY);
  const [shownProblems, setShownProblems] = useState<readonly InterviewProblem[]>([]);
  const [line, setLine] = useState<{ ok: boolean; text: string } | null>(null);
  if (!interviewOpen(conversation) || !conversation.application) return null;
  const postingId = conversation.application.postingId;
  const running = model.stage !== "idle";
  const closed = !model.lettersOpen || !model.connected;
  const clean = cleanInterview(input);
  const goes = interviewGoes(postingId, input);
  const problemOf = (field: InterviewField) => {
    const p = shownProblems.find((x) => x.field === field);
    return p ? problemWords(p) : undefined;
  };
  const set = (field: InterviewField, value: string) => {
    setInput((v) => ({ ...v, [field]: value }));
    setShownProblems((ps) => ps.filter((p) => p.field !== field));
    setLine(null);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (running || closed) return;
    const problems = interviewProblems(input);
    setShownProblems(problems);
    if (problems.length > 0) {
      setLine({ ok: false, text: I.fix });
      return;
    }
    const r = await model.interview(conversation.id, input);
    if (r.ok) {
      setInput(EMPTY);
      setLine({ ok: true, text: I.sent });
    } else {
      const words = interviewLine(r);
      setLine(words ? { ok: false, text: words } : null);
    }
  }

  const noteError = problemOf("note");
  return (
    <section aria-labelledby={`${id}-title`} className="mt-6 rounded-md border border-line p-4 sm:p-5">
      <h2 id={`${id}-title`} className="flex items-center gap-2 text-step-1 font-bold">
        <CalendarClock aria-hidden="true" size={20} strokeWidth={1.75} />
        {I.title}
      </h2>
      <p className="mt-2 max-w-text">{I.lead}</p>
      <p className="mt-1 max-w-text text-step--1 text-muted">{I.nothing}</p>
      {closed ? <p className="mt-2 max-w-text text-step--1 font-medium">{I.refusal.closed}</p> : null}
      <form onSubmit={submit} noValidate className="mt-4 grid gap-5">
        <TextField
          id={`${id}-when`}
          label={I.when}
          hint={I.whenHint}
          value={input.when}
          onChange={(e) => set("when", e.target.value)}
          error={problemOf("when")}
          note={I.count(byteLength(clean.when), MAX_INTERVIEW_LINE_BYTES)}
          disabled={closed}
        />
        <TextField
          id={`${id}-where`}
          label={I.where}
          hint={I.whereHint}
          value={input.where}
          onChange={(e) => set("where", e.target.value)}
          error={problemOf("where")}
          note={I.count(byteLength(clean.where), MAX_INTERVIEW_LINE_BYTES)}
          disabled={closed}
        />
        <div>
          <label htmlFor={`${id}-note`} className="block font-semibold text-text">
            {I.note}
          </label>
          <p id={`${id}-note-hint`} className="mt-1 max-w-text text-step--1 text-muted">
            {I.noteHint}
          </p>
          <textarea
            id={`${id}-note`}
            rows={4}
            value={input.note}
            onChange={(e) => set("note", e.target.value)}
            disabled={closed}
            aria-invalid={noteError ? true : undefined}
            aria-describedby={`${id}-note-hint ${id}-note-count${noteError ? ` ${id}-note-error` : ""}`}
            className={TEXTAREA}
          />
          {noteError ? <FieldError id={`${id}-note-error`}>{noteError}</FieldError> : null}
          <p id={`${id}-note-count`} className="mt-2 text-step--1 text-muted" aria-live="polite">
            {I.count(byteLength(clean.note), MAX_NOTE_BYTES)}
          </p>
        </div>
        <p className="max-w-text text-step--1 font-medium">{goes === "letter" ? I.oneApproval : I.pages}</p>
        <div>
          <Button type="submit" disabled={running || closed}>
            {running ? I.sending : I.send}
          </Button>
        </div>
      </form>
      {line ? (
        <p role={line.ok ? "status" : "alert"} className={`mt-3 max-w-text text-step--1 font-medium ${line.ok ? "text-text" : "text-danger"}`}>
          {line.text}
        </p>
      ) : null}
    </section>
  );
}

/** An interview message in the conversation, as either side sees it: three texts, `where` to copy and never a link. */
export function InterviewShown({ body }: { body: MessageBody["interview"] }) {
  const id = useId();
  const [copied, setCopied] = useState<string | null>(null);
  const whereRef = useRef<HTMLSpanElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(body.where);
      setCopied(I.shown.copied);
    } catch {
      setCopied(I.shown.copyFailed);
      const node = whereRef.current;
      const selection = typeof window === "undefined" ? null : window.getSelection();
      if (node && selection) {
        const range = document.createRange();
        range.selectNodeContents(node);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }
  }
  return (
    <div className="mt-1">
      <p className="font-semibold">{I.shown.title}</p>
      <dl className="mt-2 grid gap-2">
        <div>
          <dt className="text-step--1 font-semibold text-muted">{I.shown.when}</dt>
          <dd className="whitespace-pre-wrap break-words text-text">{body.when}</dd>
        </div>
        <div>
          <dt id={`${id}-where`} className="text-step--1 font-semibold text-muted">
            {I.shown.where}
          </dt>
          <dd>
            <span ref={whereRef} className="block select-text whitespace-pre-wrap text-text [overflow-wrap:anywhere]">
              {body.where}
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-2">
              <Button variant="quiet" aria-describedby={`${id}-where`} onClick={() => void copy()}>
                <Copy aria-hidden="true" size={16} strokeWidth={1.75} />
                {I.shown.copy}
              </Button>
              {copied ? (
                <span role="status" className="text-step--1">
                  {copied}
                </span>
              ) : null}
            </span>
            <span className="block text-step--1 text-muted">{I.shown.asText}</span>
          </dd>
        </div>
        {body.note ? (
          <div>
            <dt className="text-step--1 font-semibold text-muted">{I.shown.note}</dt>
            <dd className="whitespace-pre-wrap break-words text-text">{body.note}</dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}

/** The one line a pending interview shows while it is on its way. */
export function interviewPending(body: MessageBody["interview"]): string {
  return I.pending(body.when);
}
