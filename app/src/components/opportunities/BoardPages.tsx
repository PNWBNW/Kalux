"use client";

import { ArrowLeft, CircleAlert } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { FIELDS_OF_WORK, type LocalId, MAX_NOTE_BYTES, type OpportunityId } from "@kalux/core";
import { utf8 } from "@kalux/crypto";
import { ALL, type BoardWhich, boardView, readSoFar } from "../../opportunities/board";
import { HIDE_LIST } from "../../opportunities/hide_list";
import { type OpportunityToRespond, draftResponse, respondedTo, toRespond } from "../../opportunities/respond";
import type { LandedResponse, RespondingEntry } from "../../opportunities/responding";
import { idOfChain } from "../../opportunities/service";
import { AppShell, PATHS } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { Banner, SelectField } from "../app/Field";
import { NameText, RefusedLine, shownText, useShownName } from "../names/ChainName";
import { Button } from "../ui/Button";
import { SampleTag, StateTag, VisibilityTag } from "../ui/Tag";
import { OPPORTUNITIES } from "./copy";
import type { Row } from "./model";
import { OpportunityCard, viewOf } from "./OpportunityCard";
import { OPPORTUNITIES_PATHS } from "./paths";
import { RESPOND, respondRefusalText } from "./respond_copy";
import { LiveResponding, type RespondModel, type RespondResult, useRespondModel } from "./respond_model";

// The board of open opportunities (on the Opportunities home), one opportunity opened in place of
// the board's list with Respond, and "Your responses". Each reads and sends through the respond
// model (respond_model.tsx). With the programs absent, as on the real build today, the board says so
// and reads nothing, and the Respond panel shows what would be sent and sends nothing. An
// opportunity has no address of its own yet: a link to one needs a new address builder, which
// components/address checks. Responses received are on their own page (ReceivedPages.tsx).

const O = OPPORTUNITIES;
const R = RESPOND;
const LINK = "mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4";
const TEXTAREA =
  "mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger disabled:opacity-45";

const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** The Sample label, when the model is the sample fixture. */
export function BoardSampleMark({ model }: { model: RespondModel | null }) {
  return model?.sample ? (
    <div className="mb-6 flex flex-wrap items-start gap-3 rounded-md border border-dashed border-line-strong bg-surface p-4">
      <SampleTag label={O.sample} />
      <p className="min-w-0 flex-1 text-step--1 text-muted">{R.sampleNote}</p>
    </div>
  ) : null;
}

// ---- The board --------------------------------------------------------------------------------

/** The select's value for a board, and back. */
export const whichKey = (w: BoardWhich): string => (w.kind === "all" ? "all" : (FIELDS_OF_WORK.byCode(w.field)?.key ?? "all"));
export function whichOf(key: string): BoardWhich {
  const e = FIELDS_OF_WORK.byKey(key);
  return e ? { kind: "field", field: e.code } : ALL;
}

function Gap() {
  return (
    <div className="flex h-full min-h-60 flex-col rounded-md border border-dashed border-line-strong bg-surface p-5 text-text">
      <p className="flex items-start gap-2 font-semibold">
        <CircleAlert aria-hidden="true" size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" />
        <span>{R.board.gap}</span>
      </p>
    </div>
  );
}

/** The opportunity open in place of the board's list: its row and id, and the board entry's key to return focus to. */
export type Opened = { readonly key: string; readonly row: Row; readonly id: OpportunityId };

const openId = (key: string) => `open-${key.replace(/[^\w-]/g, "-")}`;

/** The board: every open opportunity, or a field's view, newest first, a page at a time. A card opens the opportunity in place, with Respond. */
export function Board({ initialOpen = null }: { initialOpen?: Opened | null }) {
  const model = useRespondModel();
  const [showHidden, setShowHidden] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(initialOpen);
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const live = model?.live === true;
  const readBoard = model?.readBoard;
  useEffect(() => {
    if (live && readBoard && model?.board.phase === "idle") void readBoard(ALL);
    // Read once the programs are there; the model's functions are made again on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);
  // Back on the list, focus goes to the card that was opened.
  useEffect(() => {
    if (opened !== null || returnTo === null) return;
    document.getElementById(openId(returnTo))?.focus();
    setReturnTo(null);
  }, [opened, returnTo]);
  if (!model) return null;
  if (opened) {
    return (
      <OpportunityView
        model={model}
        row={opened.row}
        id={opened.id}
        onBack={() => {
          setReturnTo(opened.key);
          setOpened(null);
        }}
      />
    );
  }
  const b = model.board;
  const view = b.list ? boardView(b.list, showHidden) : null;
  return (
    <section aria-labelledby="board-title">
      <h2 id="board-title" className="text-step-3 font-extrabold">
        {R.board.heading}
      </h2>
      <p className="mt-2 max-w-lead text-muted">{R.board.lead}</p>
      {!model.live ? (
        <div className="mt-6 max-w-3xl">
          <EmptyState title={R.board.notLive.title} line={R.board.notLive.line} tag={O.beingBuilt} />
        </div>
      ) : (
        <>
          <SelectField id="board-which" label={R.board.which} className="mt-6 max-w-md" value={whichKey(b.which)} onChange={(e) => void model.readBoard(whichOf(e.target.value))}>
            <option value="all">{R.board.all}</option>
            {FIELDS_OF_WORK.entries.map((f) => (
              <option key={f.key} value={f.key}>
                {f.key === "none" ? R.board.anyOnly : R.board.field(f.label)}
              </option>
            ))}
          </SelectField>
          <div className="mt-6" aria-live="polite">
            {b.phase === "failed" && !b.list ? (
              <Banner kind="error">
                <p>{R.board.failed}</p>
                <Button variant="secondary" className="mt-3" onClick={() => void model.readBoard(b.which)}>
                  {R.board.readAgain}
                </Button>
              </Banner>
            ) : !view ? (
              <p role="status" className="text-muted">
                {R.board.reading}
              </p>
            ) : (
              <>
                {view.rows.length === 0 ? (
                  <EmptyState title={R.board.empty.title} line={R.board.empty.line} />
                ) : (
                  <ul className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
                    {view.rows.map((r) => {
                      if (r.kind === "gap") {
                        return (
                          <li key={r.key}>
                            <Gap />
                          </li>
                        );
                      }
                      const id = idOfChain(r.opportunity);
                      const row: Row = { chain: r.opportunity, read: r.read };
                      const card = viewOf(row);
                      return <li key={r.key}>{card && id ? <OpportunityCard view={card} openId={openId(r.key)} onOpen={() => setOpened({ key: r.key, row, id })} /> : <Gap />}</li>;
                    })}
                  </ul>
                )}
                <div className="mt-4 grid max-w-text gap-1 text-step--1 text-muted">
                  {b.list ? <p>{R.board.readCount(readSoFar(b.list), b.list.total)}</p> : null}
                  {view.ended > 0 ? <p>{R.board.ended(view.ended)}</p> : null}
                  {view.keptBack > 0 ? <p>{R.board.keptBack(view.keptBack)}</p> : null}
                  {view.hiddenByName > 0 || view.shownByName > 0 ? (
                    <div>
                      <p>{showHidden ? R.board.shownByName(view.shownByName) : R.board.hiddenByName(view.hiddenByName)}</p>
                      <Button variant="quiet" className="px-0!" aria-pressed={showHidden} onClick={() => setShowHidden((s) => !s)}>
                        {showHidden ? R.board.hideHidden : R.board.showHidden}
                      </Button>
                    </div>
                  ) : null}
                  <p>{R.board.hideList}</p>
                </div>
                {b.phase === "failed" ? (
                  <p role="alert" className="mt-4 text-step--1 font-medium text-danger">
                    {R.board.failed}
                  </p>
                ) : null}
                {b.list && b.list.next !== null ? (
                  <Button variant="secondary" className="mt-6" disabled={b.phase === "reading"} onClick={() => void model.readBoard(b.which, true)}>
                    {R.board.more}
                  </Button>
                ) : null}
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

// ---- One opportunity --------------------------------------------------------------------------

function TermRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-t border-line py-2 sm:grid-cols-[12rem_1fr] sm:gap-4">
      <dt className="font-semibold">{term}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function Notes({ heading, items, tag }: { heading: string; items: readonly string[]; tag?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rounded-md border border-line bg-bg p-4 sm:p-5">
      <h4 id={id} className="flex flex-wrap items-center gap-2 text-step-1 font-bold">
        {heading}
        {tag ? <VisibilityTag kind="public" label={tag} /> : null}
      </h4>
      <ul className="mt-3 grid list-disc gap-1 pl-5 text-step--1">
        {items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </section>
  );
}

/** Why nothing can be sent from here now, when that is so. */
function RespondBanners({ model }: { model: RespondModel }) {
  if (!model.canRespond) {
    return (
      <Banner kind="info" title={R.respond.closed.title}>
        <p>{R.respond.closed.text}</p>
      </Banner>
    );
  }
  const wallet = model.otherWallet ? R.respond.otherWallet : !model.connected ? R.respond.noWallet : null;
  if (!wallet) return null;
  return (
    <Banner kind="warning" title={wallet.title}>
      <p>{wallet.text}</p>
      <Link href={PATHS.account} className={LINK}>
        {wallet.action}
      </Link>
    </Banner>
  );
}

function runningWords(stage: RespondModel["stage"]): string {
  if (stage === "asking_wallet") return R.stage.asking;
  if (stage === "following") return R.stage.following;
  if (stage === "wallet_still_open") return R.stage.stillOpen;
  return R.stage.checking;
}

/** The Respond form: the note, exactly what will be sent, what is public, the private fee, and Send. */
export function RespondForm({ model, o, initialNote = "" }: { model: RespondModel; o: OpportunityToRespond; initialNote?: string }) {
  const id = useId();
  const [note, setNote] = useState(initialNote);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RespondResult | null>(null);
  const business = useShownName(o.business, o.poster);
  const me = model.me;
  const draft = me ? draftResponse(me, o, { note, listing: null }) : null;
  const noteBytes = utf8(note).length;
  const over = noteBytes - MAX_NOTE_BYTES;
  const blocked = draft && !draft.ok && draft.reason !== "too_long" && draft.reason !== "bad_note" ? draft.reason : null;
  const canSend = model.canRespond && model.connected && draft?.ok === true && !busy && model.stage === "idle";

  async function send() {
    if (!canSend) return;
    setBusy(true);
    setResult(null);
    try {
      setResult(await model.respond(o, { note, listing: null }));
    } finally {
      setBusy(false);
    }
  }

  if (result?.ok) {
    return (
      <Banner kind="success" title={R.respond.done.title}>
        <p>{R.respond.done.text}</p>
        <Link href={OPPORTUNITIES_PATHS.sent} className={LINK}>
          {R.respond.yours}
        </Link>
      </Banner>
    );
  }
  if (result && !result.ok && result.shown) {
    return (
      <p className="max-w-text font-medium" role="status">
        {R.respond.kept}{" "}
        <Link href={OPPORTUNITIES_PATHS.sent} className="font-semibold text-primary underline underline-offset-4">
          {R.respond.yours}
        </Link>
      </p>
    );
  }

  return (
    <div>
      <div className="grid gap-4 empty:hidden">
        <RespondBanners model={model} />
      </div>
      {blocked ? (
        <div className="mt-4">
          <Banner kind="warning">
            <p>{respondRefusalText(blocked)}</p>
          </Banner>
        </div>
      ) : null}
      <div className="mt-5">
        <label htmlFor={`${id}-note`} className="block font-semibold text-text">
          {R.respond.noteLabel}
        </label>
        <p id={`${id}-note-hint`} className="mt-1 max-w-text text-step--1 text-muted">
          {R.respond.noteHint}
        </p>
        <textarea
          id={`${id}-note`}
          rows={5}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-describedby={`${id}-note-hint ${id}-note-count`}
          aria-invalid={over > 0 ? true : undefined}
          className={TEXTAREA}
        />
        <p id={`${id}-note-count`} className={`mt-1 text-step--1 ${over > 0 ? "font-medium text-danger" : "text-muted"}`}>
          {over > 0 ? R.respond.noteOver(over) : R.respond.noteCount(noteBytes)}
        </p>
      </div>

      <section aria-labelledby={`${id}-preview`} className="mt-6 rounded-md border border-line bg-bg p-4">
        <h4 id={`${id}-preview`} className="text-step-1 font-bold">
          {R.respond.previewTitle}
        </h4>
        <dl className="mt-3 border-b border-line">
          <TermRow term={R.respond.previewTo}>
            <NameText shown={business} />
          </TermRow>
          <TermRow term={R.respond.previewAccount}>
            <span className="font-mono text-step--1 break-all">{o.poster}</span>
          </TermRow>
          <TermRow term={R.respond.previewOpportunity}>
            <span dir="auto">{o.title}</span>
          </TermRow>
          <TermRow term={R.respond.previewName}>{me?.name ?? ""}</TermRow>
          <TermRow term={R.respond.previewNote}>
            {note.trim() === "" ? (
              R.respond.previewNoNote
            ) : (
              <span dir="auto" className="whitespace-pre-line">
                {note}
              </span>
            )}
          </TermRow>
        </dl>
        <p className="mt-3 max-w-text text-step--1 text-muted">{R.respond.oneHello}</p>
      </section>

      <div className="mt-6 grid gap-4">
        <Notes heading={R.before.heading} items={R.before.items} tag={R.before.tag} />
        <section aria-labelledby={`${id}-fee`} className="rounded-md border border-line bg-bg p-4 sm:p-5">
          <h4 id={`${id}-fee`} className="text-step-1 font-bold">
            {R.fee.heading}
          </h4>
          <p className="mt-2 max-w-text text-step--1">{R.fee.text}</p>
          <p className="mt-2 max-w-text text-step--1 text-muted">{R.fee.unknown}</p>
        </section>
        <Notes heading={R.limits.heading} items={R.limits.items} />
      </div>

      {model.canRespond && model.connected ? (
        <div className="mt-6">
          <p className="mb-3 max-w-text text-step--1 text-muted">{R.respond.once}</p>
          <Button variant="primary" size="large" aria-disabled={!canSend ? true : undefined} aria-busy={busy ? true : undefined} onClick={() => void send()}>
            {busy ? R.respond.sending : R.respond.send}
          </Button>
          {busy ? (
            <p className="mt-3 font-medium" role="status" aria-live="polite">
              {runningWords(model.stage)}
            </p>
          ) : null}
          {result && !result.ok ? (
            <p role="alert" className="mt-3 max-w-text font-medium text-danger">
              {respondRefusalText(result.reason)}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Where this business stands with the opportunity, or the form. */
export function RespondArea({ model, row, id }: { model: RespondModel; row: Row; id: OpportunityId }) {
  const poster = row.chain.key.poster;
  const sentLink = (
    <Link href={OPPORTUNITIES_PATHS.sent} className={LINK}>
      {R.respond.yours}
    </Link>
  );
  let body: ReactNode;
  if (model.me === null) body = <EmptyState title={R.respond.noName.title} line={R.respond.noName.line} />;
  else if (model.me.kind !== "business") body = <EmptyState title={R.respond.notBusiness.title} line={R.respond.notBusiness.line} />;
  else if (poster === model.me.address) body = <p className="max-w-text">{R.respond.own}</p>;
  else if (model.data && model.data.responding.entries.some((e) => e.poster === poster && e.opportunityId === id)) {
    body = (
      <div>
        <p className="max-w-text font-medium">{R.respond.onItsWay}</p>
        {sentLink}
      </div>
    );
  } else if (model.data && respondedTo(model.data, poster, id)) {
    body = (
      <div>
        <p className="max-w-text font-medium">{R.respond.responded}</p>
        {sentLink}
      </div>
    );
  } else if (row.chain.status !== "open" || row.read === null) body = <p className="max-w-text">{R.respond.notOpen}</p>;
  else body = <RespondForm model={model} o={toRespond(row.chain, id, row.read.title, HIDE_LIST)} />;
  return (
    <section aria-labelledby="respond-title" className="rounded-md border border-line bg-surface p-5">
      <h3 id="respond-title" className="text-step-2 font-bold">
        {R.respond.heading}
      </h3>
      <p className="mt-2 max-w-text text-muted">{R.respond.lead}</p>
      <div className="mt-4">{body}</div>
    </section>
  );
}

/** One opportunity, open in place of the board's list: the card, what it is about, and Respond. */
export function OpportunityView({ model, row, id, onBack }: { model: RespondModel; row: Row; id: OpportunityId; onBack: () => void }) {
  const heading = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => heading.current?.focus(), []);
  const card = viewOf(row);
  return (
    <section aria-labelledby="opened-title">
      <button type="button" onClick={onBack} className="mb-6 inline-flex min-h-11 items-center gap-2 font-semibold text-primary hover:underline">
        <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} />
        {R.one.back}
      </button>
      <h2 id="opened-title" ref={heading} tabIndex={-1} className="sr-only">
        {R.one.heading}
      </h2>
      {model.problem ? (
        <div className="mb-6 max-w-3xl">
          <Banner kind="error">
            <p>{R.refusal.damaged}</p>
          </Banner>
        </div>
      ) : null}
      {card === null || row.read === null ? (
        <EmptyState title={R.one.unread.title} line={R.one.unread.line} />
      ) : (
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="min-w-0">
            <OpportunityCard view={card} showStatus />
            <section aria-labelledby="about-title" className="mt-6">
              <h3 id="about-title" className="text-step-1 font-bold">
                {R.one.about}
              </h3>
              <p dir="auto" className="mt-2 max-w-text whitespace-pre-line [overflow-wrap:anywhere]">
                {row.read.description}
              </p>
            </section>
          </div>
          <div className="min-w-0">
            <RespondArea model={model} row={row} id={id} />
          </div>
        </div>
      )}
    </section>
  );
}

// ---- Your responses ---------------------------------------------------------------------------

function entryWords(entry: RespondingEntry, stage: RespondModel["stage"]): string {
  if (entry.status === "given_up") return R.stage.givenUpLine;
  if (entry.status === "failed") {
    const why = entry.problem === "refused" && entry.detail ? respondRefusalText(entry.detail) : R.stage.problem[entry.problem ?? "uncertain"];
    return entry.problem === "uncertain" || entry.problem === null ? `${R.stage.unknown}. ${why}` : `${R.stage.failed}. ${why}`;
  }
  if (stage !== "idle") return runningWords(stage);
  return entry.status === "waiting" ? R.stage.waiting : R.stage.unfinished;
}

function ToLine({ shown }: { shown: ReturnType<typeof useShownName> }) {
  return (
    <>
      <p className="mt-1 text-muted [overflow-wrap:anywhere]">{R.sent.to(shownText(shown))}</p>
      <RefusedLine shown={shown} />
    </>
  );
}

function PendingEntry({ model, entry }: { model: RespondModel; entry: RespondingEntry }) {
  const shown = useShownName(entry.business, entry.poster);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ words: string; alert: boolean } | null>(null);
  const maybe = entry.mayHaveLanded || entry.problem === "uncertain" || entry.status === "asking";
  async function act(kind: "retry" | "discard", id: LocalId) {
    setBusy(true);
    setSaid(null);
    try {
      const r = kind === "retry" ? await model.retry(id) : await model.giveUp(id);
      if (r.ok) setSaid({ words: kind === "retry" ? R.stage.retried(entry.title) : r.kept ? R.stage.discardedKept(entry.title) : R.stage.discarded(entry.title), alert: false });
      else if (!r.shown) setSaid({ words: respondRefusalText(r.reason), alert: true });
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="rounded-md border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start gap-2">
        <h3 dir="auto" className="min-w-0 flex-1 font-bold [overflow-wrap:anywhere]">
          {entry.title}
        </h3>
        {entry.status === "given_up" ? <StateTag label={R.stage.givenUp} /> : null}
      </div>
      <ToLine shown={shown} />
      <p className="mt-2 max-w-text text-step--1">{entryWords(entry, model.stage)}</p>
      {entry.status !== "given_up" ? (
        <>
          <p className="mt-2 max-w-text text-step--1 text-muted">{maybe ? R.stage.discardMaybe : R.stage.discardNote}</p>
          <div className="mt-3 flex flex-wrap gap-3">
            {model.canRespond && model.connected ? (
              <Button variant="secondary" disabled={busy || model.stage !== "idle"} onClick={() => void act("retry", entry.conversationId)}>
                {R.stage.retry}
              </Button>
            ) : null}
            <Button variant="quiet" disabled={busy} onClick={() => void act("discard", entry.conversationId)}>
              {R.stage.discard}
            </Button>
          </div>
        </>
      ) : null}
      {said ? (
        <p role={said.alert ? "alert" : "status"} className={`mt-3 text-step--1 font-medium ${said.alert ? "text-danger" : ""}`}>
          {said.words}
        </p>
      ) : null}
    </li>
  );
}

function SentEntry({ landed }: { landed: LandedResponse }) {
  const shown = useShownName(landed.business, landed.poster);
  const note = landed.message.body.note;
  return (
    <li className="rounded-md border border-line bg-surface p-4">
      <h3 dir="auto" className="font-bold [overflow-wrap:anywhere]">
        {landed.title}
      </h3>
      <ToLine shown={shown} />
      <p className="mt-2 text-step--1 text-muted">{R.sent.readAt(day(landed.at))}</p>
      <p className="mt-3 text-step--1 font-semibold">{R.sent.note}</p>
      <p dir="auto" className="mt-1 max-w-text whitespace-pre-line [overflow-wrap:anywhere]">
        {note.trim() === "" ? R.sent.noNote : note}
      </p>
    </li>
  );
}

/** "Your responses": the ones on their way, with Try again and Give up, then the ones on chain. */
export function SentBody() {
  const model = useRespondModel();
  if (!model) return null;
  if (model.me === null) return <EmptyState title={R.respond.noName.title} line={R.respond.noName.line} />;
  if (model.me.kind !== "business") return <EmptyState title={R.sent.notBusiness.title} line={R.sent.notBusiness.line} />;
  const entries = model.data?.responding.entries ?? [];
  const landed = [...(model.data?.responding.landed ?? [])].reverse();
  return (
    <div>
      <BoardSampleMark model={model} />
      <h1 className="text-step-4 font-extrabold">{R.sent.heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{R.sent.lead}</p>
      <div className="mt-6 grid max-w-3xl gap-4 empty:hidden">
        <RespondBanners model={model} />
        {model.problem ? (
          <Banner kind="error">
            <p>{R.refusal.damaged}</p>
          </Banner>
        ) : null}
      </div>
      {entries.length === 0 && landed.length === 0 ? (
        <div className="mt-8 max-w-3xl">
          <EmptyState title={R.sent.empty.title} line={R.sent.empty.line} />
        </div>
      ) : null}
      {entries.length > 0 ? (
        <section aria-labelledby="pending-title" className="mt-8 max-w-3xl">
          <h2 id="pending-title" className="text-step-2 font-bold">
            {R.sent.pendingHeading}
          </h2>
          <p className="mt-1 text-step--1 text-muted">{R.sent.pendingText}</p>
          <ul className="mt-4 grid gap-4">
            {entries.map((e) => (
              <PendingEntry key={e.conversationId} model={model} entry={e} />
            ))}
          </ul>
        </section>
      ) : null}
      {landed.length > 0 ? (
        <section aria-labelledby="sent-title" className="mt-8 max-w-3xl">
          <h2 id="sent-title" className="text-step-2 font-bold">
            {R.sent.sentHeading}
          </h2>
          <p className="mt-1 text-step--1 text-muted">{R.sent.answers}</p>
          <ul className="mt-4 grid gap-4">
            {landed.map((l) => (
              <SentEntry key={l.conversationId} landed={l} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

// ---- Frames and routes ------------------------------------------------------------------------

function BackToBoard() {
  return (
    <Link href={OPPORTUNITIES_PATHS.home} className="mb-6 inline-flex min-h-11 items-center gap-2 font-semibold text-primary hover:underline">
      <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} />
      {R.one.back}
    </Link>
  );
}

/** The frame of "Your responses". Exported for the sample, which puts its own model above it. */
export function BoardFrame({ back = false, children }: { back?: boolean; children: ReactNode }) {
  return (
    <AppShell place="inside">
      <div className="page py-8 lg:py-12">
        {back ? <BackToBoard /> : null}
        {children}
      </div>
    </AppShell>
  );
}

// The route of "Your responses", on the open account (LiveResponding). Nothing here imports the
// sample fixture (sample_responses.ts): only sample.tsx does, for screenshots, never a route.

function Live({ back = false, children }: { back?: boolean; children: ReactNode }) {
  return (
    <AppShell place="inside">
      <LiveResponding>
        <div className="page py-8 lg:py-12">
          {back ? <BackToBoard /> : null}
          {children}
        </div>
      </LiveResponding>
    </AppShell>
  );
}

export const YourResponsesRoute = () => (
  <Live back>
    <SentBody />
  </Live>
);
