"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ChainContext, ListingKey } from "@kalux/chain";
import { FIELDS_OF_WORK, type ListingField, type Problem } from "@kalux/core";
import { type ListKind, type ReadListing, type Row, listingIdText, ownRows, readSoFar } from "../../directory/directory";
import { type GiveUpResult, type KeptPublish, type KeptRead, type ListingDraft, type PublishDeps, type PublishRoom, draftProblems, giveUpPublish, loadPublishing, publishListing, publishRoom, retryPublish, updateListing, withdrawListing } from "../../directory/publish";
import type { WriteOutcome } from "../../directory/writes";
import { holdLock } from "../../locks/hold";
import { useAccount } from "../app/session";
import { PATHS } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { Banner, CheckField, FieldError, TextField } from "../app/Field";
import { JobsFrame } from "../jobs/JobsFrame";
import { Reading } from "../jobs/parts";
import { TEXTAREA } from "../resume/parts";
import { Button, buttonClass } from "../ui/Button";
import { SampleTag } from "../ui/Tag";
import { DIRECTORY } from "./copy";
import { BlockTimesProvider } from "../when/When";
import { WHEN } from "../when/copy";
import { DIRECTORY_PATHS } from "./paths";
import { type DirectoryModel, useDirectoryModel } from "./model";
import { DirectoryPageFrame, DirectoryTabs, FailureBanner, ListFoot, ListingGrid, NotLive, OutcomeBanner, RefreshButton, SampleNotice, useMoreFocus } from "./parts";
import { type ListState, useListingList } from "./reads";
import { SAMPLE_BUILD } from "./source";

// A business's own listings: the form to publish one (or edit one), and every listing it
// published, listed or not, read through the listings program's index of each account's listings.
// Every write goes through the wallet's one write path, refused before Shield is asked when the
// chain already says the program would refuse it (../../directory/publish.ts).

const EMPTY: ListingDraft = { headline: "", area: "", description: "", takingClients: true };

const problemFor = (problems: readonly Problem<ListingField>[], field: ListingField) => problems.find((p) => p.field === field)?.message;

export type FormProps = {
  readonly heading: string;
  readonly draft: ListingDraft;
  readonly onDraft: (d: ListingDraft) => void;
  /** The field of work the listing goes under, from the business name. */
  readonly field: string | null;
  readonly problems: readonly Problem<ListingField>[];
  readonly submit: string;
  readonly busyLabel: string;
  readonly busy: boolean;
  /** Why nothing can be sent now, in place of the button. */
  readonly blocked: string | null;
  readonly onSubmit: () => void;
  readonly onCancel?: () => void;
  /** Moves focus to the form's heading when it opens, as Edit does. */
  readonly focusHeading?: boolean;
};

/** The listing form: headline, area, description, taking clients, and the public warning before anything is signed. */
export function ListingForm({ heading, draft, onDraft, field, problems, submit, busyLabel, busy, blocked, onSubmit, onCancel, focusHeading = false }: FormProps) {
  const id = useId();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    if (focusHeading) headingRef.current?.focus();
  }, [focusHeading]);
  const descError = problemFor(problems, "description");
  return (
    <form
      noValidate
      aria-labelledby={`${id}-heading`}
      className="max-w-2xl space-y-6 rounded-md border border-line bg-surface p-5 sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onSubmit();
      }}
    >
      <h2 ref={headingRef} id={`${id}-heading`} tabIndex={-1} className="text-step-2 font-bold outline-none">
        {heading}
      </h2>
      {field ? <p className="text-step--1 text-muted">{DIRECTORY.form.field(field)}</p> : null}
      <TextField id={`${id}-headline`} label={DIRECTORY.form.headline} hint={DIRECTORY.form.headlineHint} error={problemFor(problems, "headline")} value={draft.headline} onChange={(e) => onDraft({ ...draft, headline: e.target.value })} />
      <TextField id={`${id}-area`} label={DIRECTORY.form.area} hint={DIRECTORY.form.areaHint} error={problemFor(problems, "area")} value={draft.area} onChange={(e) => onDraft({ ...draft, area: e.target.value })} />
      <div>
        <label htmlFor={`${id}-description`} className="block font-semibold text-text">
          {DIRECTORY.form.description}
        </label>
        <p id={`${id}-description-hint`} className="mt-1 max-w-text text-step--1 text-muted">
          {DIRECTORY.form.descriptionHint}
        </p>
        <textarea
          id={`${id}-description`}
          rows={6}
          aria-invalid={descError ? true : undefined}
          aria-describedby={`${id}-description-hint${descError ? ` ${id}-description-error` : ""}`}
          className={TEXTAREA}
          value={draft.description}
          onChange={(e) => onDraft({ ...draft, description: e.target.value })}
        />
        {descError ? <FieldError id={`${id}-description-error`}>{descError}</FieldError> : null}
      </div>
      <CheckField id={`${id}-taking`} label={DIRECTORY.form.taking} hint={DIRECTORY.form.takingHint} checked={draft.takingClients} onChange={(e) => onDraft({ ...draft, takingClients: e.target.checked })} />
      <Banner kind="info">
        <p>{DIRECTORY.form.public}</p>
      </Banner>
      {blocked ? <p className="text-step--1 font-medium text-text">{blocked}</p> : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" aria-disabled={busy || blocked !== null ? true : undefined} aria-busy={busy ? true : undefined} disabled={blocked !== null}>
          {busy ? busyLabel : submit}
        </Button>
        {onCancel ? (
          <Button variant="secondary" onClick={onCancel}>
            {DIRECTORY.form.cancel}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** Asks before withdrawing: the listing leaves the directory, and what it said stays in the chain's history. */
export function WithdrawConfirm({ headline, busy, onYes, onNo }: { headline: string; busy: boolean; onYes: () => void; onNo: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} role="group" aria-labelledby="withdraw-title" className="max-w-2xl rounded-md border border-warning bg-surface p-5 outline-none">
      <p id="withdraw-title" className="font-semibold">
        {DIRECTORY.withdraw.title}
      </p>
      <p dir="auto" className="mt-1 font-medium [overflow-wrap:anywhere]">
        {headline}
      </p>
      <p className="mt-2 max-w-text text-step--1 text-muted">{DIRECTORY.withdraw.line}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button aria-busy={busy ? true : undefined} aria-disabled={busy ? true : undefined} onClick={() => (busy ? undefined : onYes())}>
          {DIRECTORY.withdraw.yes}
        </Button>
        <Button variant="secondary" onClick={onNo}>
          {DIRECTORY.withdraw.no}
        </Button>
      </div>
    </div>
  );
}

/** The list as it stands, with Edit and Withdraw on each listed listing. No reads of its own. */
export function OwnList({ state, onMore, onRetry, onRefresh, onEdit, onWithdraw }: { state: ListState; onMore: () => void; onRetry: () => void; onRefresh: () => void; onEdit?: (item: ReadListing) => void; onWithdraw?: (item: ReadListing) => void }) {
  const { list, phase, failure } = state;
  const rows = list === null ? NO_ROWS : ownRows(list);
  const focus = useMoreFocus(list, rows, phase);
  if (phase === "not_live") return <NotLive />;
  if (list === null) {
    if (phase === "failed" && failure) return <FailureBanner failure={failure} onRetry={onRetry} />;
    return <Reading label={DIRECTORY.yours.loading} count={3} />;
  }
  if (list.total === 0) return <EmptyState title={DIRECTORY.yours.empty.title} line={DIRECTORY.yours.empty.line} />;
  return (
    <div>
      <p className="text-step--1 font-semibold" role="status" aria-live="polite">
        {DIRECTORY.yours.where(readSoFar(list), list.total)}
      </p>
      <p className="mt-1 max-w-text text-step--1 text-muted">{WHEN.note}</p>
      <div className="mt-1 text-step--1">
        <RefreshButton phase={phase} label={DIRECTORY.yours.refresh} busyLabel={DIRECTORY.yours.refreshing} onRefresh={onRefresh} />
      </div>
      <ListingGrid
        rows={rows}
        total={list.total}
        height={list.height}
        showStatus
        gridRef={focus.gridRef}
        actions={(row) =>
          row.item.listing.stored === "listed" && (onEdit || onWithdraw) ? (
            <>
              {onEdit ? (
                <Button variant="secondary" onClick={() => onEdit(row.item)}>
                  {DIRECTORY.yours.edit}
                </Button>
              ) : null}
              {onWithdraw ? (
                <Button variant="quiet" onClick={() => onWithdraw(row.item)}>
                  {DIRECTORY.yours.withdraw}
                </Button>
              ) : null}
            </>
          ) : null
        }
      />
      <ListFoot list={list} phase={phase} failure={failure} end={DIRECTORY.yours.end} footRef={focus.footRef} onMore={onMore} onRetry={onRetry} beforeMore={focus.beforeMore} />
    </div>
  );
}

const NO_ROWS: readonly Row[] = [];

/** The words for how the kept listing's last try ended. */
function keptState(kept: KeptPublish): string {
  const s = DIRECTORY.kept.states;
  if (kept.status === "asking") return s.asking;
  if (kept.problem === "uncertain") return kept.detail === "wallet_error" ? s.walletError : s.uncertain;
  // The last try surely sent nothing or surely ended, but an earlier one may still land: say both.
  if (kept.mayLand) return DIRECTORY.kept.earlier[kept.problem ?? "refused"];
  return kept.problem ? s[kept.problem] : s.refused;
}

/**
 * The listing kept before Shield was asked and not yet seen on chain: what it says, how its last
 * try ended, Try again (the same listing, under the same id) and Give up (only when it surely never
 * reached the network).
 */
export function KeptPanel({ kept, sample = false, busy, blocked, note, onRetry, onGiveUp }: { kept: KeptPublish; sample?: boolean; busy: "retry" | "give_up" | null; blocked: string | null; note: string | null; onRetry: () => void; onGiveUp: () => void }) {
  const off = busy !== null || blocked !== null;
  return (
    <section aria-labelledby="kept-title" className="max-w-2xl rounded-md border border-warning bg-surface p-5 sm:p-6">
      <h2 id="kept-title" className="flex flex-wrap items-center gap-2 text-step-2 font-bold">
        {sample ? <SampleTag label={DIRECTORY.sample.tag} /> : null}
        {DIRECTORY.kept.heading}
      </h2>
      <p className="mt-1 max-w-text text-step--1 text-muted">{sample ? DIRECTORY.kept.sampleNote : DIRECTORY.kept.lead}</p>
      {kept.text ? (
        <div className="mt-4">
          <p dir="auto" className="font-semibold [overflow-wrap:anywhere]">
            {kept.text.headline}
          </p>
          <p dir="auto" className="text-step--1 text-muted [overflow-wrap:anywhere]">
            {kept.text.area} · {kept.takingClients ? DIRECTORY.kept.taking : DIRECTORY.kept.notTaking}
          </p>
        </div>
      ) : (
        <p className="mt-4 text-step--1 text-muted">{DIRECTORY.kept.unreadable}</p>
      )}
      <p className="mt-3 font-medium" role="status" aria-live="polite">
        {keptState(kept)}
      </p>
      {note ? <p className="mt-2 text-step--1 font-medium text-text">{note}</p> : null}
      <p className="mt-2 max-w-text text-step--1 text-muted">{kept.mayLand ? DIRECTORY.kept.mayLandNote : DIRECTORY.kept.retryNote}</p>
      {blocked ? <p className="mt-2 text-step--1 font-medium text-text">{blocked}</p> : null}
      <div className="mt-4 flex flex-wrap gap-3">
        <Button aria-busy={busy === "retry" ? true : undefined} aria-disabled={off ? true : undefined} disabled={blocked !== null} onClick={() => (off ? undefined : onRetry())}>
          {busy === "retry" ? DIRECTORY.kept.retrying : DIRECTORY.kept.retry}
        </Button>
        {kept.mayLand ? null : (
          <Button variant="secondary" aria-busy={busy === "give_up" ? true : undefined} aria-disabled={busy !== null ? true : undefined} onClick={() => (busy !== null ? undefined : onGiveUp())}>
            {busy === "give_up" ? DIRECTORY.kept.givingUp : DIRECTORY.kept.giveUp}
          </Button>
        )}
      </div>
    </section>
  );
}

/** The kept listing, read from the vault (and the chain, when it may have landed) on opening and after each action. */
function useKept(deps: PublishDeps | null, version: number): KeptRead | null {
  const [kept, setKept] = useState<KeptRead | null>(null);
  useEffect(() => {
    if (!deps) return;
    let current = true;
    void loadPublishing(deps).then((r) => {
      if (current) setKept(r);
    });
    return () => {
      current = false;
    };
  }, [deps, version]);
  return kept;
}

/** Why nothing can be signed now, or null: Shield must be connected to the account linked to this one. */
export function walletBlock(model: Pick<DirectoryModel, "wallet" | "sample">): string | null {
  if (model.wallet === "connected") return null;
  return model.wallet === "other" ? DIRECTORY.wallet.other : DIRECTORY.wallet.none;
}

function useRoom(chain: ChainContext | null, name: string | null, linked: string | null, version: number): PublishRoom | null {
  const [room, setRoom] = useState<PublishRoom | null>(null);
  useEffect(() => {
    if (!chain) return;
    let current = true;
    setRoom(null);
    void publishRoom(chain, name, linked).then((r) => {
      if (current) setRoom(r);
    });
    return () => {
      current = false;
    };
  }, [chain, name, linked, version]);
  return room;
}

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

type Editing = { readonly key: ListingKey; readonly field: string } | null;

function Yours() {
  const model = useDirectoryModel();
  const { source, deps, linked, name, role } = model;
  const { session } = useAccount();
  const publishDeps = useMemo<PublishDeps | null>(() => (deps && session ? { ...deps, session, now: () => Date.now(), lock: holdLock(session) } : null), [deps, session]);
  const which: ListKind | null = role === "business" && linked ? { kind: "business", account: linked } : null;
  const list = useListingList(source.chain, which);
  const [version, setVersion] = useState(0);
  const room = useRoom(source.chain, name, linked, version);
  const [draft, setDraft] = useState<ListingDraft>(EMPTY);
  const [editing, setEditing] = useState<Editing>(null);
  const [withdrawing, setWithdrawing] = useState<ReadListing | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ result: WriteOutcome<string>; done: string } | null>(null);
  const [tried, setTried] = useState(false);
  const keptRead = useKept(publishDeps, version);
  const [keptBusy, setKeptBusy] = useState<"retry" | "give_up" | null>(null);
  const [keptNote, setKeptNote] = useState<string | null>(null);
  const kept = keptRead?.ok ? keptRead.kept : null;
  const sampleKept = kept === null && publishDeps === null ? source.sampleKept : null;
  const field = editing?.field ?? (room?.state === "open" ? (FIELDS_OF_WORK.byKey(room.field)?.label ?? null) : null);
  const fieldKey = room?.state === "open" ? room.field : "general-construction";
  const problems = useMemo(() => (tried ? draftProblems(draft, fieldKey) : []), [tried, draft, fieldKey]);
  const { refresh } = list;

  const finish = useCallback(
    (result: WriteOutcome<string>, done: string) => {
      setOutcome({ result, done });
      // The kept listing is read again after every write: it may have been kept, finished or replaced.
      setVersion((v) => v + 1);
      if (result.state === "done") {
        setDraft(EMPTY);
        setEditing(null);
        setWithdrawing(null);
        setTried(false);
        setVersion((v) => v + 1);
        refresh();
      }
    },
    [refresh],
  );

  async function retryKept() {
    if (!publishDeps) return;
    setKeptBusy("retry");
    setOutcome(null);
    setKeptNote(null);
    try {
      const result = await retryPublish(publishDeps, linked);
      finish(result, DIRECTORY.kept.landed);
    } finally {
      setKeptBusy(null);
    }
  }

  async function giveUpKept() {
    if (!publishDeps) return;
    setKeptBusy("give_up");
    setOutcome(null);
    setKeptNote(null);
    try {
      const result: GiveUpResult = await giveUpPublish(publishDeps);
      if (result.ok) {
        setKeptNote(null);
        setOutcome({ result: { state: "done" }, done: result.landed ? DIRECTORY.kept.landed : DIRECTORY.kept.givenUp });
        refresh();
      } else setKeptNote(DIRECTORY.kept.giveUpRefused[result.reason]);
      setVersion((v) => v + 1);
    } finally {
      setKeptBusy(null);
    }
  }

  /** After Cancel or No, focus goes to the list the person came from, not to the top of the page. */
  function backToList() {
    requestAnimationFrame(() => document.getElementById("own-title")?.focus());
  }

  async function submit() {
    setTried(true);
    if (!deps || draftProblems(draft, fieldKey).length > 0) return;
    if (!editing && !publishDeps) return;
    setBusy(true);
    setOutcome(null);
    setKeptNote(null);
    try {
      if (editing) finish(await updateListing(deps, linked, editing.key, draft), DIRECTORY.outcome.saved);
      else if (publishDeps) finish(await publishListing(publishDeps, { name, linked }, draft, random), DIRECTORY.outcome.published);
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(item: ReadListing) {
    if (!deps) return;
    setBusy(true);
    setOutcome(null);
    try {
      finish(await withdrawListing(deps, linked, item.listing.key), DIRECTORY.outcome.withdrawn);
    } finally {
      setBusy(false);
    }
  }

  let body;
  if (role !== "business") {
    body = (
      <EmptyState title={DIRECTORY.yours.notBusiness.title} line={DIRECTORY.yours.notBusiness.line}>
        <Link href={DIRECTORY_PATHS.all} className={buttonClass("secondary", "medium", "mt-4")}>
          {DIRECTORY.yours.open}
        </Link>
      </EmptyState>
    );
  } else if (linked === null) {
    body = (
      <EmptyState title={DIRECTORY.yours.noWallet.title} line={DIRECTORY.yours.noWallet.line}>
        <Link href={PATHS.side} className={buttonClass("secondary", "medium", "mt-4")}>
          {DIRECTORY.yours.noWallet.back}
        </Link>
      </EmptyState>
    );
  } else if (source.chain === null) {
    body = <Reading label={DIRECTORY.yours.loading} count={3} />;
  } else if (room?.state === "not_live" || list.state.phase === "not_live") {
    body = <NotLive />;
  } else {
    const pending = !editing && (kept?.mayLand ?? false) ? DIRECTORY.kept.blocked : null;
    const blocked = walletBlock(model) ?? pending ?? (room === null ? null : room.state === "refused" && !editing ? (DIRECTORY.refusals[room.reason] ?? null) : null);
    const shownKept = kept ?? sampleKept;
    body = (
      <div className="space-y-8">
        {room?.state === "open" ? <p className="text-step--1 font-semibold">{DIRECTORY.yours.room(room.listed, room.cap)}</p> : null}
        {outcome ? <OutcomeBanner outcome={outcome.result} done={outcome.done} /> : null}
        {keptRead?.ok && keptRead.landed && !outcome ? <Banner kind="success" title={DIRECTORY.kept.landed} /> : null}
        {keptRead && !keptRead.ok ? <Banner kind="warning" title={keptRead.reason === "damaged" ? DIRECTORY.kept.damaged : DIRECTORY.refusals.vault} /> : null}
        {shownKept ? <KeptPanel kept={shownKept} sample={shownKept === sampleKept} busy={keptBusy} blocked={walletBlock(model)} note={keptNote} onRetry={() => void retryKept()} onGiveUp={() => void giveUpKept()} /> : null}
        {withdrawing ? (
          <WithdrawConfirm headline={withdrawing.text.headline} busy={busy} onYes={() => void withdraw(withdrawing)} onNo={() => {
              setWithdrawing(null);
              backToList();
            }} />
        ) : (
          <ListingForm
            key={editing ? `edit-${listingIdText(editing.key.id)}` : "new"}
            focusHeading={editing !== null}
            heading={editing ? DIRECTORY.form.editHeading : DIRECTORY.form.newHeading}
            draft={draft}
            onDraft={setDraft}
            field={field}
            problems={problems}
            submit={editing ? DIRECTORY.form.save : DIRECTORY.form.publish}
            busyLabel={editing ? DIRECTORY.form.saving : DIRECTORY.form.publishing}
            busy={busy}
            blocked={blocked}
            onSubmit={() => void submit()}
            {...(editing
              ? {
                  onCancel: () => {
                    setEditing(null);
                    setDraft(EMPTY);
                    setTried(false);
                    backToList();
                  },
                }
              : {})}
          />
        )}
        <section aria-labelledby="own-title">
          <h2 id="own-title" tabIndex={-1} className="mb-3 text-step-3 font-bold outline-none">
            {DIRECTORY.yours.heading}
          </h2>
          <OwnList
            state={list.state}
            onMore={list.more}
            onRetry={list.retry}
            onRefresh={list.refresh}
            onEdit={(item) => {
              setWithdrawing(null);
              setEditing({ key: item.listing.key, field: FIELDS_OF_WORK.byCode(item.listing.fieldOfWork)?.label ?? "" });
              setDraft({ headline: item.text.headline, area: item.text.area, description: item.text.description, takingClients: item.listing.takingClients });
              setTried(false);
            }}
            onWithdraw={(item) => {
              setEditing(null);
              setWithdrawing(item);
            }}
          />
        </section>
      </div>
    );
  }

  return (
    <DirectoryPageFrame>
      {role ? <DirectoryTabs business={role === "business"} /> : null}
      {SAMPLE_BUILD ? <SampleNotice /> : null}
      <h1 className="text-step-4 font-extrabold">{DIRECTORY.yours.heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{DIRECTORY.yours.lead}</p>
      {model.sample && role === "business" ? (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-step--1 text-muted">
          <SampleTag label={DIRECTORY.sample.tag} />
          {DIRECTORY.yours.sampleAccount}
        </p>
      ) : null}
      <div className="mt-8">
        <BlockTimesProvider chain={source.chain}>{body}</BlockTimesProvider>
      </div>
    </DirectoryPageFrame>
  );
}

export function YourListingsPage() {
  return (
    <JobsFrame needsAccount>
      <Yours />
    </JobsFrame>
  );
}
