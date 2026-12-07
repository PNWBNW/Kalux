"use client";

import { Check, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ChainPosting } from "@kalux/chain";
import { MAX_NOTE_BYTES, type ResumeFact, checkResumeDisclosure, rootText, takesApplications } from "@kalux/core";
import { utf8 } from "@kalux/crypto";
import { type MyApplicationRow, type Received, myApplicationRows, receivedOn } from "../../apply/view";
import { draftApplication, toApply } from "../../apply/service";
import { type Room, factCosts, measureRoom } from "../../apply/room";
import { type CredentialPick, type KeptToAttach, presentationBytes } from "../../apply/credentials";
import type { ReaderOutcome } from "../../credentials/reader";
import { AttachCredentials, CredentialsPreview, DropLine, ReceivedCredentials } from "./AttachCredentials";
import { APPLY_CREDENTIALS } from "./credentials_copy";
import { EMPTY_KEPT, type Kept, rootOf, showKept } from "../../resume/service";
import { PATHS } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { Banner } from "../app/Field";
import { JOBS } from "../jobs/copy";
import { JOBS_PATHS, logInFor, postingHref } from "../jobs/paths";
import { threadHref } from "../messages/copy";
import { Button, buttonClass } from "../ui/Button";
import { SampleTag, StateTag, StatusTag, VisibilityTag } from "../ui/Tag";
import { RESUME } from "../resume/copy";
import { FactPicker, FactText, ReaderView } from "../resume/parts";
import { RESUME_PATHS } from "../resume/paths";
import { APPLY } from "./copy";
import { APPLY_FACTS } from "./facts_copy";
import { type ApplyModel, type ApplyResult, type Presented, useApplyModel } from "./model";
import { NameText, RefusedLine, shownText, useShownName } from "../names/ChainName";

// The application parts of a posting's page and "Your applications": the Apply panel, where one
// application stands, and the applications a business received on its own posting. Each reads the
// application model when there is one (an open account) and offers nothing that sends when there
// is not, or while the letters program is absent.

const LINK = "mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4";
const TEXTAREA =
  "mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger disabled:opacity-45";

/** The Sample label, when the model is the sample fixture. */
export function SampleMark({ model }: { model: ApplyModel | null }) {
  return model?.sample ? (
    <div className="mb-4 flex flex-wrap items-start gap-3 rounded-md border border-dashed border-line-strong bg-surface p-4">
      <SampleTag label={APPLY.sample} />
      <p className="min-w-0 flex-1 text-step--1 text-muted">{APPLY.sampleNote}</p>
    </div>
  ) : null;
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
  return (
    (APPLY.panel.refusal as Record<string, string>)[r.reason] ??
    APPLY.panel.refusedOther[r.reason] ??
    APPLY_FACTS.refusal[r.reason] ??
    (APPLY_CREDENTIALS.refusal as Record<string, string>)[r.reason] ??
    APPLY.panel.refusedGeneric
  );
}

/**
 * What the form starts from before its own reads, for a page rendered without a browser (the tests):
 * the credentials as made for `initialCredentials`, and the business's check of them.
 */
export type CredentialsPreset = { readonly presented: Presented; readonly outcomes: readonly ReaderOutcome[] | null };

const picksKey = (picks: readonly CredentialPick[]) => JSON.stringify(picks);
const NO_KEPT: readonly KeptToAttach[] = [];

/** The form: a note, the resume facts and credentials to attach, exactly what will be sent and to whom, and Send. */
export function ApplyForm({
  posting,
  model,
  initialNote = "",
  initialChosen = [],
  initialCredentials = [],
  preset,
}: {
  posting: ChainPosting;
  model: ApplyModel;
  initialNote?: string;
  initialChosen?: readonly number[];
  initialCredentials?: readonly CredentialPick[];
  preset?: CredentialsPreset;
}) {
  const id = useId();
  const [note, setNote] = useState(initialNote);
  const [chosen, setChosen] = useState<ReadonlySet<number>>(() => new Set(initialChosen));
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const me = model.me;
  const kept = model.data?.resume ?? EMPTY_KEPT;
  const target = toApply(posting);
  const business = useShownName(posting.business, posting.key.poster);

  // A choice is of places in one list: when the list changes (another tab edited it), start again,
  // and say so when there were picks to clear.
  const [cleared, setCleared] = useState(false);
  const listKey = kept.facts.map((f) => JSON.stringify(f)).join("\n");
  const lastList = useRef(listKey);
  useEffect(() => {
    if (lastList.current === listKey) return;
    lastList.current = listKey;
    setCleared(chosen.size > 0);
    setChosen(new Set());
  }, [listKey]);

  // Credentials: the picks in the order attached, those no longer kept here left out (another tab).
  // Null when the collection did not read: none can be attached, and the panel says so.
  const credentialsDamaged = model.data?.credentials === null;
  const keptCredentials = model.data?.credentials ?? NO_KEPT;
  const [credPicks, setCredPicks] = useState<readonly CredentialPick[]>(initialCredentials);
  const picks = useMemo(() => credPicks.filter((p) => keptCredentials.some((k) => k.ref === p.ref)), [credPicks, keptCredentials]);
  const key = picksKey(picks);
  const [presented, setPresented] = useState<{ key: string; result: Presented } | null>(() => (preset ? { key: picksKey(initialCredentials), result: preset.presented } : null));
  const [outcomes, setOutcomes] = useState<{ key: string; list: readonly ReaderOutcome[] } | null>(() =>
    preset?.outcomes ? { key: picksKey(initialCredentials), list: preset.outcomes } : null,
  );
  const present = model.present;
  const checkCredentials = model.checkCredentials;
  const myAddress = me?.address ?? null;
  // Made from the vault each time the picks change: the very presentations Send will make again.
  useEffect(() => {
    if (presented?.key === key) return;
    let stop = false;
    if (picks.length === 0) {
      setPresented({ key, result: { ok: true, credentials: [] } });
      return;
    }
    present(picks)
      .then((result) => {
        if (!stop) setPresented({ key, result });
      })
      .catch(() => {
        if (!stop) setPresented({ key, result: { ok: false, reason: "unexpected" } });
      });
    return () => {
      stop = true;
    };
    // `key` stands for the picks' contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, present]);
  const current = presented?.key === key ? presented.result : null;
  const credentials = current?.ok ? current.credentials : [];
  // The business's own check, run on those very presentations, with this account as the sender.
  useEffect(() => {
    if (!current?.ok || current.credentials.length === 0 || outcomes?.key === key) return;
    let stop = false;
    checkCredentials(current.credentials, myAddress)
      .then((list) => {
        if (!stop) setOutcomes({ key, list });
      })
      .catch(() => {
        if (!stop) setOutcomes({ key, list: current.credentials.map(() => ({ state: "unknown", reason: "unreadable" }) as const) });
      });
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, key, checkCredentials, myAddress]);
  const sizes = useMemo(() => new Map(picks.flatMap((p, i) => (credentials[i] ? [[p.ref, presentationBytes(credentials[i])] as const] : []))), [picks, credentials]);
  const credentialsReady = picks.length === 0 || current?.ok === true;
  const credentialsRefused = current && !current.ok ? ((APPLY_CREDENTIALS.refusal as Record<string, string>)[current.reason] ?? APPLY.panel.refusedGeneric) : null;

  const picked = useMemo(() => [...chosen].filter((i) => i < kept.facts.length).sort((a, b) => a - b), [chosen, kept]);
  const costs = useMemo(() => factCosts(kept), [kept]);
  const shown = useMemo(() => (kept.commitment && picked.length > 0 ? showKept(kept, picked) : null), [kept, picked]);
  // The business's own check, on the very text that will go.
  const reader = useMemo(() => (shown?.ok ? checkResumeDisclosure(shown.value.text) : null), [shown]);
  const disclosure = shown?.ok ? shown.value.disclosure : null;
  const factsReady = picked.length === 0 || disclosure !== null;
  const draft = me ? draftApplication(me, target, { note, disclosure, credentials }) : null;
  const room = me?.name ? measureRoom(target.postingId, me.name, note, costs, picked, picks.map((p) => sizes.get(p.ref) ?? 0)) : null;
  const noteBytes = utf8(note).length;
  const over = noteBytes - MAX_NOTE_BYTES;
  const canSend = model.lettersOpen && model.connected && draft?.ok === true && factsReady && credentialsReady && !busy && model.stage === "idle";

  async function send() {
    if (!canSend) return;
    setBusy(true);
    setRefused(null);
    try {
      const r = await model.apply(target, { note, facts: picked.map((i) => kept.facts[i] as ResumeFact), credentials: picks });
      if (!r.ok && !r.shown) setRefused(refusalText(r));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="max-w-text text-muted [overflow-wrap:anywhere]">{APPLY.panel.to(shownText(business))}</p>
      <RefusedLine shown={business} />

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

      <div className="mt-6">
        <AttachFacts
          id={id}
          model={model}
          kept={kept}
          chosen={chosen}
          picked={picked}
          room={room}
          cleared={cleared}
          onChange={(next) => {
            setCleared(false);
            setChosen(next);
          }}
        />
      </div>

      {model.data ? (
        <div className="mt-6">
          <AttachCredentials id={id} kept={keptCredentials} damaged={credentialsDamaged} picks={picks} sizes={sizes} onChange={setCredPicks} />
          {room && picks.length > 0 ? <p className="mt-3 text-step--1 text-text">{APPLY_CREDENTIALS.roomLine(room.credentials)}</p> : null}
        </div>
      ) : null}

      <section aria-labelledby={`${id}-preview`} className="mt-6 rounded-md border border-line bg-bg p-4">
        <h3 id={`${id}-preview`} className="text-step-1 font-bold">
          {APPLY.panel.previewTitle}
        </h3>
        <dl className="mt-3 border-b border-line">
          <Row term={APPLY.panel.previewTo}>
            <NameText shown={business} />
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
          <Row term={APPLY_FACTS.preview.facts}>{picked.length === 0 ? APPLY_FACTS.preview.none : APPLY_FACTS.preview.count(picked.length)}</Row>
          <Row term={APPLY_CREDENTIALS.preview.row}>{picks.length === 0 ? APPLY_CREDENTIALS.preview.none : APPLY_CREDENTIALS.preview.count(picks.length)}</Row>
        </dl>
        {draft?.ok ? <p className="mt-3 max-w-text text-step--1 text-muted">{APPLY.panel.oneLetter}</p> : null}
        <p className="mt-2 max-w-text text-step--1 text-muted">{APPLY.panel.whoReads}</p>
        <p className="mt-2 max-w-text text-step--1 text-muted">{APPLY.panel.prover}</p>
      </section>

      <CredentialsPreview id={id} count={credentials.length} outcomes={outcomes?.key === key ? outcomes.list : null} />

      {reader ? (
        <section aria-labelledby={`${id}-reader`} className="mt-6 rounded-md border border-line bg-bg p-4">
          <h3 id={`${id}-reader`} className="text-step-1 font-bold">
            {APPLY_FACTS.preview.readerHeading}
          </h3>
          <p className="mt-1 max-w-text text-step--1 text-muted">{APPLY_FACTS.preview.readerText}</p>
          <div className="mt-4">
            <ReaderView result={reader} headingLevel={4} />
          </div>
        </section>
      ) : null}

      {kept.facts.length > 0 ? (
        <section aria-labelledby={`${id}-hidden`} className="mt-6">
          <div className="flex flex-wrap items-center gap-3">
            <h3 id={`${id}-hidden`} className="text-step-1 font-bold">
              {APPLY_FACTS.preview.hiddenHeading}
            </h3>
            <VisibilityTag kind="private" label={RESUME.kept} />
          </div>
          <p className="mt-2 max-w-text text-step--1 text-muted">{APPLY_FACTS.preview.hidden(kept.facts.length - picked.length)}</p>
          {picked.length < kept.facts.length ? (
            <ul className="mt-3 grid gap-2">
              {kept.facts.flatMap((fact, i) =>
                chosen.has(i) ? [] : [
                  <li key={i} className="rounded-md border border-dashed border-line-strong px-4 py-3">
                    <FactText fact={fact} />
                  </li>,
                ],
              )}
            </ul>
          ) : null}
        </section>
      ) : null}

      {draft && !draft.ok ? (
        <div className="mt-4">
          <Banner kind="warning">
            <p>{APPLY.panel.refusal[draft.reason]}</p>
            {draft.reason === "too_long" ? <DropLine room={room} picks={picks} kept={keptCredentials} facts={kept.facts} /> : null}
          </Banner>
        </div>
      ) : credentialsRefused ? (
        <div className="mt-4">
          <Banner kind="warning">
            <p>{credentialsRefused}</p>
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

/**
 * Picking resume facts to attach: the same picker as Show facts, the room left in one signed
 * record, the resume's root with what it links, and "Make a new root". The resume's root is made
 * when the first fact is picked, kept in the vault before anything is shown.
 */
function AttachFacts({
  id,
  model,
  kept,
  chosen,
  picked,
  room,
  cleared = false,
  onChange,
}: {
  id: string;
  model: ApplyModel;
  kept: Kept;
  chosen: ReadonlySet<number>;
  picked: readonly number[];
  room: Room | null;
  /** Whether the picks were just cleared because the resume changed in another tab. */
  cleared?: boolean;
  onChange: (next: ReadonlySet<number>) => void;
}) {
  const [preparing, setPreparing] = useState(false);
  const [prepareFailed, setPrepareFailed] = useState(false);
  const [rootSaid, setRootSaid] = useState<string | null>(null);
  const [renewing, setRenewing] = useState(false);

  if (model.data === null) return null;
  if (kept.facts.length === 0) {
    return (
      <div>
        <p className="font-semibold text-text">{APPLY_FACTS.legend}</p>
        <p className="mt-1 max-w-text text-step--1 text-muted">{APPLY_FACTS.noResume}</p>
        <Link href={RESUME_PATHS.mine} className={LINK}>
          {APPLY_FACTS.addFacts}
        </Link>
      </div>
    );
  }

  async function prepare() {
    setPreparing(true);
    setPrepareFailed(false);
    try {
      const out = await model.prepareResume();
      // Changed in another tab: the page reads it again and clears the picks, and says so.
      setPrepareFailed(!out.ok && out.reason !== "changed_elsewhere");
    } catch {
      setPrepareFailed(true);
    } finally {
      setPreparing(false);
    }
  }

  async function renew() {
    setRenewing(true);
    setRootSaid(null);
    try {
      const out = await model.newRoot();
      setRootSaid(out.ok ? APPLY_FACTS.root.renewed : out.reason === "changed_elsewhere" ? APPLY_FACTS.root.changedElsewhere : APPLY_FACTS.root.renewFailed);
    } catch {
      setRootSaid(APPLY_FACTS.root.renewFailed);
    } finally {
      setRenewing(false);
    }
  }

  const root = rootOf(kept);
  return (
    <div>
      <FactPicker
        id={`${id}-facts`}
        facts={kept.facts}
        chosen={chosen}
        legend={APPLY_FACTS.legend}
        legendClass="font-semibold text-text"
        hint={APPLY_FACTS.hint}
        extra={(i) => (room && !chosen.has(i) && room.tooBig.has(i) ? APPLY_FACTS.room.tooBig : null)}
        onChange={(next) => {
          onChange(next);
          if (next.size > 0 && !kept.commitment && !preparing) void prepare();
        }}
      />

      {room ? (
        <div className="mt-4 rounded-md border border-line bg-surface p-4">
          <p className="font-semibold text-text">{APPLY_FACTS.room.heading}</p>
          <p className={`mt-1 text-step--1 ${room.left < 0 ? "font-medium text-danger" : "text-text"}`}>
            {room.left < 0 ? APPLY_FACTS.room.over(-room.left, room.mostFit, picked.length) : `${APPLY_FACTS.room.fits(room.left, room.limit)} ${picked.length === 0 ? APPLY_FACTS.room.none(room.mostFit) : APPLY_FACTS.room.more(room.moreFit)}`}
          </p>
          <p className="mt-1 max-w-text text-step--1 text-muted">{APPLY_FACTS.room.why}</p>
        </div>
      ) : null}

      <section aria-labelledby={`${id}-root`} className="mt-4 rounded-md border border-line bg-surface p-4">
        <h3 id={`${id}-root`} className="font-semibold text-text">
          {APPLY_FACTS.root.heading}
        </h3>
        {preparing ? (
          <p role="status" className="mt-1 text-step--1 text-muted">
            {APPLY_FACTS.preparing}
          </p>
        ) : prepareFailed ? (
          <div className="mt-2">
            <Banner kind="warning">
              <p>{APPLY_FACTS.prepareFailed}</p>
              <Button variant="secondary" className="mt-3" onClick={() => void prepare()}>
                {APPLY_FACTS.tryAgain}
              </Button>
            </Banner>
          </div>
        ) : root ? (
          <p className="mt-1 max-w-[20ch] font-mono text-step-0 break-words text-text sm:max-w-[40ch]">{rootText(root)}</p>
        ) : (
          <p className="mt-1 text-step--1 text-muted">{APPLY_FACTS.root.none}</p>
        )}
        <p className="mt-2 max-w-text text-step--1 text-muted">{APPLY_FACTS.root.linked}</p>
        {root ? (
          <div className="mt-3">
            <Button variant="secondary" aria-describedby={`${id}-renew-hint`} disabled={renewing || preparing} onClick={() => void renew()}>
              {APPLY_FACTS.root.newRoot}
            </Button>
            <p id={`${id}-renew-hint`} className="mt-2 max-w-text text-step--1 text-muted">
              {APPLY_FACTS.root.newRootHint}
            </p>
          </div>
        ) : null}
        <p role="status" aria-live="polite" className="mt-2 min-h-6 text-step--1 font-medium">
          {[rootSaid, cleared ? APPLY_FACTS.root.picksCleared : null].filter((t) => t !== null).join(" ")}
        </p>
      </section>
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
              </dl>
              <ReceivedFacts row={r} />
              <ReceivedCredentialsSection row={r} model={model} />
              <Link href={threadHref(r.conversationId)} className={LINK}>
                {APPLY.received.open}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Limits heading={APPLY_FACTS.received.limitsHeading} items={[...RESUME.reader.limits, ...APPLY_FACTS.received.limits]} />
      <Limits heading={APPLY.received.limits.heading} items={APPLY.received.limits.items} />
    </section>
  );
}

/**
 * The resume facts attached to one application received, as the reader's check found them: the
 * facts proven to belong to the resume behind the full root and the rest hidden, or the whole set
 * shown as failed. The rest of the application reads either way.
 */
function ReceivedFacts({ row }: { row: Received }) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-facts`} className="mt-4">
      <h3 id={`${id}-facts`} className="text-step-1 font-bold [overflow-wrap:anywhere]">
        {APPLY_FACTS.received.heading} <bdi>{row.name}</bdi>
      </h3>
      {row.attached === null ? (
        <p className="mt-2 text-muted">{APPLY_FACTS.received.none}</p>
      ) : (
        <div className="mt-3">
          <ReaderView
            result={row.attached}
            headingLevel={4}
            limits={false}
            rootExtra={<SameRoot row={row} />}
          />
          {row.attached.ok ? (
            <p className="mt-3 max-w-text text-step--1 text-muted">{APPLY_FACTS.received.notTrue(APPLY_FACTS.received.limitsHeading)}</p>
          ) : (
            <p className="mt-2 max-w-text text-step--1 text-muted">{APPLY_FACTS.received.failed}</p>
          )}
        </div>
      )}
    </section>
  );
}

/** The credentials attached to one application received, under the name it claims. */
function ReceivedCredentialsSection({ row, model }: { row: Received; model: ApplyModel }) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-creds`} className="mt-4">
      <h3 id={`${id}-creds`} className="text-step-1 font-bold [overflow-wrap:anywhere]">
        {APPLY_CREDENTIALS.received.heading} <bdi>{row.name}</bdi>
      </h3>
      <ReceivedCredentials row={row} model={model} />
    </section>
  );
}

/**
 * Other applications on this posting under the same root. Under other names it is a warning, next
 * to the application: one applicant may carry another person's facts, or one person holds both
 * names. Under this same name it is a plain note.
 */
function SameRoot({ row }: { row: Received }) {
  if (row.otherNames.length > 0) {
    return (
      <p className="mt-2 flex max-w-text items-start gap-2 rounded-sm border border-warning px-3 py-2 text-step--1 font-medium text-text [overflow-wrap:anywhere]">
        <TriangleAlert aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" />
        <span>{APPLY_FACTS.received.otherNames(row.otherNames)}</span>
      </p>
    );
  }
  if (row.sameName) return <p className="mt-1 max-w-text text-step--1 font-medium text-text">{APPLY_FACTS.received.sameName}</p>;
  return null;
}

/** Where an application went: the business name, or the account in its place with the plain line. */
function MineAt({ business, poster }: { business: string; poster: string | null }) {
  const shown = useShownName(business, poster);
  return (
    <>
      {APPLY.mine.at(shownText(shown))}
      <RefusedLine shown={shown} />
    </>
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
              <p className="mt-1 text-muted [overflow-wrap:anywhere]">{r.business === null ? APPLY.mine.at(null) : <MineAt business={r.business} poster={r.poster} />}</p>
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
