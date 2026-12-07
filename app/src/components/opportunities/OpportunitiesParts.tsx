"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { OPPORTUNITY_BLOCKS_PER_DAY } from "@kalux/chain";
import { FIELDS_OF_WORK, MAX_RESPONSE_KEYS, OPPORTUNITY_DIRECTIONS, OPPORTUNITY_KINDS, OPPORTUNITY_PLACES, type OpportunityId, VALUE_TYPES } from "@kalux/core";
import { utf8 } from "@kalux/crypto";
import { type FormField, type OpportunityForm, centsOf, checkForm } from "../../opportunities/form";
import { SETTLED_BLOCKS, keyCount } from "../../opportunities/service";
import type { SendEntry } from "../../opportunities/sending";
import { lockKind } from "../../locks/hold";
import { PATHS } from "../app/AppShell";
import { Banner, CheckField, FieldError, SelectField, TextField } from "../app/Field";
import { CURRENCY } from "../jobs/currency_copy";
import { Button, buttonClass } from "../ui/Button";
import { SampleTag, VisibilityTag } from "../ui/Tag";
import { DAYS, OPPORTUNITIES, refusalText } from "./copy";
import { type ActResult, type ClearResult, type OpportunitiesModel, type Row } from "./model";
import { type CardView, OpportunityCard, viewOf } from "./OpportunityCard";
import { OPPORTUNITIES_PATHS, closeHref, editHref } from "./paths";

// The parts the opportunity pages share: the Sample label, the banners for a program not live or
// Shield not connected, the count against the cap, the changes on their way with Try again and
// Give up, the form with its preview, what is public, the close confirmation and the business's
// own list.

const O = OPPORTUNITIES;
const LINK = "mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4";
const ACTION = "inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4";
const TEXTAREA =
  "mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger disabled:opacity-45";

/** The Sample label, when the model is the sample fixture. */
export function SampleMark({ model }: { model: OpportunitiesModel | null }) {
  return model?.sample ? (
    <div className="mb-6 flex flex-wrap items-start gap-3 rounded-md border border-dashed border-line-strong bg-surface p-4">
      <SampleTag label={O.sample} />
      <p className="min-w-0 flex-1 text-step--1 text-muted">{O.sampleNote}</p>
    </div>
  ) : null;
}

/** Why nothing can be sent from here now, when that is so. */
export function SendBanners({ model }: { model: OpportunitiesModel }) {
  if (!model.live) {
    return (
      <Banner kind="info" title={O.closed.title}>
        <p>{O.closed.text}</p>
      </Banner>
    );
  }
  const wallet = model.otherWallet ? O.otherWallet : !model.connected ? O.noWallet : null;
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

/** How many opportunities are open against the cap, or why it could not be read. */
export function StandingLine({ model }: { model: OpportunitiesModel }) {
  const { phase, standing } = model.standing;
  if (!model.live) return null;
  return (
    <div className="text-step--1" role="status" aria-live="polite">
      {phase === "reading" || phase === "idle" ? (
        <p className="text-muted">{O.standing.reading}</p>
      ) : phase === "failed" || !standing ? (
        <div>
          <p className="text-muted">{O.standing.failed}</p>
          <Button variant="quiet" className="px-0!" onClick={() => void model.checkStanding()}>
            {O.standing.readAgain}
          </Button>
        </div>
      ) : (
        <p className="font-semibold">{O.standing.count(standing.openOnChain, standing.onTheirWay, standing.openCap)}</p>
      )}
    </div>
  );
}

/** What the send running in this tab is doing. */
export function runningWords(stage: OpportunitiesModel["stage"]): string {
  if (stage === "asking_wallet") return O.stage.asking;
  if (stage === "following") return O.stage.following;
  if (stage === "wallet_still_open") return O.stage.stillOpen;
  return O.stage.checking;
}

/** Where a kept change stands, in words. */
export function entryWords(entry: SendEntry, stage: OpportunitiesModel["stage"]): string {
  if (entry.status === "failed") {
    const why = entry.problem === "refused" && entry.detail ? refusalText(entry.detail) : O.stage.problem[entry.problem ?? "uncertain"];
    // Shield did not say: it may have been sent, so it is not called "not sent".
    return entry.problem === "uncertain" || entry.problem === null ? `${O.stage.unknown}. ${why}` : `${O.stage.failed}. ${why}`;
  }
  if (stage !== "idle") return runningWords(stage);
  return entry.status === "waiting" ? O.stage.waiting : O.stage.unfinished;
}

/** What Give up does to an entry, in words. */
export function discardNote(entry: SendEntry): string {
  if (entry.action === "post") return O.stage.discardPost;
  const maybe = entry.mayHaveLanded || entry.status === "asking";
  return maybe && entry.landBy !== null ? O.stage.discardChangeMaybe(entry.landBy + SETTLED_BLOCKS + 1) : O.stage.discardChange;
}

const titleOf = (model: OpportunitiesModel, entry: SendEntry): string =>
  entry.opportunity?.title ?? model.data?.opportunities.posted.find((p) => p.opportunityId === entry.opportunityId)?.title ?? entry.opportunityId.slice(0, 12);

type Said = { readonly words: string; readonly alert: boolean };

/** What the list says once a Try again or a Give up ends: the entry it was about, by title. */
export function actWords(act: "retry" | "discard", title: string, r: ActResult): Said | null {
  if (!r.ok) {
    if (r.shown) return null;
    if (act === "discard" && r.reason === "may_still_land" && r.after !== undefined) return { words: O.stage.notGivenUp(title, r.after), alert: false };
    return { words: refusalText(r.reason), alert: true };
  }
  if (act === "retry") return { words: O.stage.retried(title), alert: false };
  return { words: r.kept ? O.stage.discardedKept(title) : O.stage.discarded(title), alert: false };
}

/** What the list says once Check and clear ends. */
export function clearWords(title: string, r: ClearResult): Said {
  if (r.ok) return { words: r.result === "cleared" ? O.givenUp.cleared(title) : O.givenUp.landed(title), alert: false };
  if (r.reason === "may_still_land" && r.after !== undefined) return { words: O.givenUp.notYet(title, r.after), alert: false };
  return { words: refusalText(r.reason), alert: true };
}

/** Whether this browser holds locks across tabs itself, read once the page is in the browser. */
function useLease(): boolean {
  const [lease, setLease] = useState(false);
  useEffect(() => setLease(lockKind() === "vault_lease"), []);
  return lease;
}

/**
 * The changes this account keeps that the chain does not have yet, each with Try again and Give up
 * once it has stopped, and a post given up that may still land with Check and clear. One polite
 * live region speaks for the list.
 */
export function PendingList({ model, only }: { model: OpportunitiesModel; only?: OpportunityId }) {
  const [said, setSaid] = useState<Said | null>(null);
  const [clearing, setClearing] = useState<OpportunityId | null>(null);
  const lease = useLease();
  const entries = (model.data?.sends.entries ?? []).filter((e) => only === undefined || e.opportunityId === only);
  if (entries.length === 0 && said === null) return null;
  const running = model.stage !== "idle";
  async function act(kind: "retry" | "discard", entry: SendEntry) {
    setSaid(null);
    const title = titleOf(model, entry);
    const r = await (kind === "retry" ? model.retry(entry.opportunityId) : model.discard(entry.opportunityId));
    setSaid(actWords(kind, title, r));
  }
  async function clear(entry: SendEntry) {
    setSaid(null);
    setClearing(entry.opportunityId);
    try {
      setSaid(clearWords(titleOf(model, entry), await model.clear(entry.opportunityId)));
    } finally {
      setClearing(null);
    }
  }
  return (
    <section aria-labelledby="pending-title" className="rounded-md border border-line bg-surface p-4 sm:p-5">
      <h2 id="pending-title" className="text-step-1 font-bold">
        {O.yours.pendingHeading}
      </h2>
      <p className="mt-1 max-w-text text-step--1 text-muted">{O.yours.pendingText}</p>
      {lease ? <p className="mt-1 max-w-text text-step--1 text-muted">{O.oneTab}</p> : null}
      {entries.length === 0 ? <p className="mt-3 text-step--1">{O.yours.pendingNone}</p> : null}
      <ul className="mt-3 grid gap-3">
        {entries.map((e) => {
          if (e.status === "given_up") {
            const busy = clearing === e.opportunityId;
            return (
              <li key={e.opportunityId} className="border-t border-line pt-3">
                <p className="font-semibold [overflow-wrap:anywhere]">
                  <span className="mr-2 inline-flex min-h-6 items-center rounded-sm border border-warning px-2 text-step--1 font-medium">{O.givenUp.tag}</span>
                  <bdi dir="auto">{titleOf(model, e)}</bdi>
                </p>
                <p className="mt-1 max-w-text text-step--1">{e.landBy === null ? O.givenUp.unbounded : O.givenUp.line(e.landBy)}</p>
                {e.landBy !== null ? <p className="mt-1 max-w-text text-step--1 text-muted">{O.givenUp.how}</p> : null}
                {e.landBy !== null && model.live ? (
                  <div className="mt-2">
                    <Button variant="secondary" aria-busy={busy ? true : undefined} aria-disabled={busy ? true : undefined} onClick={() => (busy ? undefined : void clear(e))}>
                      {busy ? O.givenUp.checking : O.givenUp.clear}
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          }
          const stopped = e.status === "failed" || !running;
          return (
            <li key={e.opportunityId} className="border-t border-line pt-3">
              <p className="font-semibold [overflow-wrap:anywhere]">
                <span className="mr-2 inline-flex min-h-6 items-center rounded-sm border border-line px-2 text-step--1 font-medium">{O.stage.action[e.action]}</span>
                <bdi dir="auto">{titleOf(model, e)}</bdi>
              </p>
              <p className="mt-1 text-step--1">{entryWords(e, model.stage)}</p>
              {stopped ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {model.live && model.connected ? (
                    <Button variant="secondary" disabled={running} onClick={() => void act("retry", e)}>
                      {O.stage.retry}
                    </Button>
                  ) : null}
                  <Button variant="quiet" disabled={running} onClick={() => void act("discard", e)}>
                    {O.stage.discard}
                  </Button>
                </div>
              ) : null}
              {stopped ? <p className="mt-1 max-w-text text-step--1 text-muted">{discardNote(e)}</p> : null}
            </li>
          );
        })}
      </ul>
      <div role="status" aria-live="polite">
        {said && !said.alert ? <p className="mt-2 text-step--1 font-medium">{said.words}</p> : null}
      </div>
      <div role="alert">{said?.alert ? <p className="mt-2 text-step--1 font-medium text-danger">{said.words}</p> : null}</div>
    </section>
  );
}

/** The form's opportunity as a card would show it, at `height`, for the preview. Null until the lists are chosen. */
export function previewView(form: OpportunityForm, business: string, poster: string, height: number, days: number): CardView | null {
  if (!OPPORTUNITY_KINDS.isKey(form.kind) || !OPPORTUNITY_DIRECTIONS.isKey(form.direction) || !OPPORTUNITY_PLACES.isKey(form.place) || !VALUE_TYPES.isKey(form.valueType)) return null;
  const field = FIELDS_OF_WORK.isKey(form.fieldOfWork) ? form.fieldOfWork : "none";
  const min = centsOf(form.valueMin);
  const max = centsOf(form.valueMax);
  const value =
    form.valueType === "not-shown" || typeof max !== "number" || (min !== undefined && typeof min !== "number")
      ? { type: "not-shown" as const, currency: "none" as const, min: 0, max: 0 }
      : { type: form.valueType, currency: form.currency as "usd", min: min ?? 0, max };
  return {
    title: form.title.trim() || O.preview.placeholderTitle,
    area: form.area.trim(),
    description: form.description.trim(),
    fieldOfWork: field,
    kind: form.kind,
    direction: form.direction,
    place: form.place,
    value,
    business,
    poster,
    postedAt: height,
    expiresAt: height + days * OPPORTUNITY_BLOCKS_PER_DAY,
    height,
    status: "open",
    businessName: "held",
  };
}

/** The card as other businesses will see it, then the description. Nothing in it can be focused or followed. */
export function Preview({ view }: { view: CardView | null }) {
  return (
    <section aria-labelledby="preview-title" className="min-w-0">
      <h2 id="preview-title" className="text-step-2 font-bold">
        {O.preview.heading}
      </h2>
      <p className="mt-1 max-w-text text-step--1 text-muted">{O.preview.text}</p>
      {view === null ? (
        <p className="mt-4 rounded-md border border-dashed border-line-strong bg-surface p-4 text-step--1 text-muted">{O.preview.empty}</p>
      ) : (
        <div className="mt-4" inert>
          <OpportunityCard view={view} />
          {view.description ? (
            <div className="mt-4 rounded-md border border-line bg-surface p-5">
              <p className="font-bold">{O.preview.about}</p>
              <p dir="auto" className="mt-2 max-w-text whitespace-pre-line [overflow-wrap:anywhere]">
                {view.description}
              </p>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

/** What goes public with an opportunity, and what stays in this account. */
export function PublicNote() {
  return (
    <section aria-labelledby="public-title" className="rounded-md border border-line bg-bg p-4 sm:p-5">
      <h2 id="public-title" className="flex flex-wrap items-center gap-2 text-step-1 font-bold">
        {O.publicNote.heading}
        <VisibilityTag kind="public" label={O.publicNote.tag} />
      </h2>
      <ul className="mt-3 grid list-disc gap-1 pl-5 text-step--1">
        {O.publicNote.items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <h3 className="mt-4 font-bold">{O.publicNote.privateHeading}</h3>
      <ul className="mt-2 grid list-disc gap-1 pl-5 text-step--1">
        {O.publicNote.privateItems.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <p className="mt-3 max-w-text text-step--1 text-muted">{O.publicNote.prover}</p>
    </section>
  );
}

/** A finished send: what the chain now has, and where to go. */
export function Done({ kind }: { kind: "post" | "edit" | "close" }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} className="max-w-3xl outline-none">
      <Banner kind="success" title={O.done[kind].title}>
        <p>{O.done[kind].text}</p>
        <Link href={OPPORTUNITIES_PATHS.yours} className={LINK}>
          {O.done.yours}
        </Link>
      </Banner>
    </div>
  );
}

/** Whether a press of a send button may start a send: none running in this form, and none in this tab. */
export const mayStartSend = (busy: boolean, stage: OpportunitiesModel["stage"]): boolean => !busy && stage === "idle";

/** Where the send button was, once a post is kept: the entry under On their way is the post now. */
export function KeptLine() {
  return (
    <p className="mt-6 max-w-text font-medium" role="status">
      {O.send.kept}
    </p>
  );
}

/** The send button and what the send is doing. Not shown while nothing can be sent. */
function SendRow({ label, model, busy, onSend }: { label: string; model: OpportunitiesModel; busy: boolean; onSend: () => void }) {
  if (!model.live || !model.connected) return null;
  const ready = model.stage === "idle";
  return (
    <div className="mt-6">
      <p className="mb-3 max-w-text text-step--1 text-muted">{O.send.oneApproval}</p>
      <Button variant="primary" size="large" aria-disabled={!ready || busy ? true : undefined} aria-busy={busy ? true : undefined} onClick={onSend}>
        {busy ? O.send.sending : label}
      </Button>
      {busy ? (
        <p className="mt-3 font-medium" role="status" aria-live="polite">
          {runningWords(model.stage)}
        </p>
      ) : null}
    </div>
  );
}

const FIELD_ORDER: readonly FormField[] = ["title", "fieldOfWork", "kind", "direction", "place", "area", "description", "valueType", "currency", "valueMin", "valueMax", "days"];

function Options({ list }: { list: { readonly entries: readonly { readonly key: string; readonly label: string }[] } }) {
  return (
    <>
      {list.entries.map((k) => (
        <option key={k.key} value={k.key}>
          {k.label}
        </option>
      ))}
    </>
  );
}

/**
 * The opportunity form, with its preview and what is public. "post" makes a new opportunity; "edit"
 * changes `opportunityId`, whose field of work stays as posted, under the key it has or a new one.
 * Errors show once a send was tried, next to each field, and focus goes to the first.
 */
export function OpportunityFormView({
  model,
  mode,
  initial,
  opportunityId,
  height,
  canSend = true,
  keyLocked = false,
  onDone,
}: {
  model: OpportunitiesModel;
  mode: "post" | "edit";
  initial: OpportunityForm;
  opportunityId?: OpportunityId;
  height: number;
  canSend?: boolean;
  /** For an edit from a device that keeps none of the opportunity's keys: a new key is made, and the box cannot be unticked. */
  keyLocked?: boolean;
  onDone: (id: OpportunityId) => void;
}) {
  const id = useId();
  const [form, setForm] = useState<OpportunityForm>(initial);
  const [ownNewKey, setNewKey] = useState(false);
  const newKey = keyLocked || ownNewKey;
  // Once a post is kept, its entry under On their way is the post: the form does not send again.
  const [kept, setKept] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [bytes, setBytes] = useState<{ ok: true; bytes: number } | { ok: false } | null>(null);
  const checked = checkForm(form);
  const days = checked.ok ? checked.days : Math.min(30, Math.max(1, Number(form.days) || 30));
  const problems = tried && !checked.ok ? checked.problems : {};
  const me = model.me;
  const preview = previewView(form, me?.name ?? "", me?.address ?? "", height, days);
  const opportunity = checked.ok ? checked.opportunity : null;
  const descriptionBytes = utf8(form.description).length;
  const keys = mode === "edit" && opportunityId && model.data ? keyCount(model.data.keys, opportunityId) : 0;

  // How much of the program's room the packed text takes, measured as the form changes.
  const measuring = useRef(0);
  const opportunityKey = opportunity ? JSON.stringify(opportunity) : null;
  useEffect(() => {
    if (!opportunity) {
      setBytes(null);
      return;
    }
    const n = ++measuring.current;
    const timer = setTimeout(() => {
      void model.measure(opportunity).then((r) => {
        if (n === measuring.current) setBytes(r.ok ? r : { ok: false });
      });
    }, 150);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opportunityKey]);

  const set = (field: keyof OpportunityForm) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const err = (field: FormField) => problems[field];

  async function send() {
    if (!mayStartSend(busy, model.stage) || kept) return;
    setRefused(null);
    if (!checked.ok) {
      setTried(true);
      const first = FIELD_ORDER.find((f) => f in checked.problems);
      if (first) requestAnimationFrame(() => document.getElementById(`${id}-${first}`)?.focus());
      return;
    }
    if (!canSend || (bytes !== null && !bytes.ok)) return;
    setBusy(true);
    try {
      const r =
        mode === "post"
          ? await model.post(checked.opportunity, checked.days)
          : opportunityId
            ? await model.edit(opportunityId, checked.opportunity, checked.days, newKey)
            : { ok: false as const, reason: "no_opportunity" };
      if (r.ok) onDone(r.opportunityId);
      else if (!r.shown) setRefused(refusalText(r.reason));
      else if (mode === "post") setKept(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <form
        noValidate
        className="min-w-0"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <div className="grid gap-6">
          <TextField id={`${id}-title`} label={O.form.title} hint={O.form.titleHint} value={form.title} onChange={set("title")} error={err("title")} autoComplete="off" dir="auto" />
          {mode === "post" ? (
            <SelectField id={`${id}-fieldOfWork`} label={O.form.fieldOfWork} hint={O.form.fieldHint} value={form.fieldOfWork} onChange={set("fieldOfWork")} error={err("fieldOfWork")}>
              <option value="">{O.form.choose}</option>
              <option value="none">{O.form.anyField}</option>
              {FIELDS_OF_WORK.entries
                .filter((f) => f.key !== "none")
                .map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
            </SelectField>
          ) : (
            <div>
              <p className="font-semibold">{O.form.fieldOfWork}</p>
              <p className="mt-1">{form.fieldOfWork === "none" ? O.form.anyField : (FIELDS_OF_WORK.byKey(form.fieldOfWork)?.label ?? form.fieldOfWork)}</p>
              <p className="mt-1 max-w-text text-step--1 text-muted">{O.form.fieldFixed}</p>
            </div>
          )}
          <div className="grid gap-6 sm:grid-cols-2">
            <SelectField id={`${id}-kind`} label={O.form.kind} value={form.kind} onChange={set("kind")} error={err("kind")}>
              <option value="">{O.form.choose}</option>
              <Options list={OPPORTUNITY_KINDS} />
            </SelectField>
            <SelectField id={`${id}-direction`} label={O.form.direction} value={form.direction} onChange={set("direction")} error={err("direction")}>
              <option value="">{O.form.choose}</option>
              <Options list={OPPORTUNITY_DIRECTIONS} />
            </SelectField>
          </div>
          <SelectField id={`${id}-place`} label={O.form.place} value={form.place} onChange={set("place")} error={err("place")}>
            <option value="">{O.form.choose}</option>
            <Options list={OPPORTUNITY_PLACES} />
          </SelectField>
          <TextField id={`${id}-area`} label={O.form.area} hint={O.form.areaHint} value={form.area} onChange={set("area")} error={err("area")} autoComplete="off" dir="auto" />
          <div>
            <label htmlFor={`${id}-description`} className="block font-semibold text-text">
              {O.form.description}
            </label>
            <p id={`${id}-description-hint`} className="mt-1 max-w-text text-step--1 text-muted">
              {O.form.descriptionHint}
            </p>
            <textarea
              id={`${id}-description`}
              rows={8}
              dir="auto"
              value={form.description}
              onChange={set("description")}
              aria-invalid={err("description") ? true : undefined}
              aria-describedby={`${id}-description-hint ${id}-description-count${err("description") ? ` ${id}-description-error` : ""}`}
              className={TEXTAREA}
            />
            <p id={`${id}-description-count`} className="mt-1 text-step--1 text-muted">
              {O.form.descriptionCount(descriptionBytes)}
            </p>
            {err("description") ? <FieldError id={`${id}-description-error`}>{err("description")}</FieldError> : null}
          </div>
          <fieldset className="grid gap-4">
            <legend className="sr-only">{O.form.valueType}</legend>
            <SelectField id={`${id}-valueType`} label={O.form.valueType} hint={O.form.valueTypeHint} value={form.valueType} onChange={set("valueType")} error={err("valueType")}>
              <Options list={VALUE_TYPES} />
            </SelectField>
            {form.valueType !== "not-shown" ? (
              <>
                <SelectField id={`${id}-currency`} label={CURRENCY.form.label} hint={CURRENCY.form.hint} value={form.currency} onChange={set("currency")} error={err("currency")} className="max-w-xs">
                  {CURRENCY.form.offered.map((c) => (
                    <option key={c} value={c}>
                      {CURRENCY.form.option(c)}
                    </option>
                  ))}
                </SelectField>
                <div className="grid gap-6 sm:grid-cols-2">
                  <TextField id={`${id}-valueMin`} label={O.form.valueMin} hint={O.form.valueMinHint} value={form.valueMin} onChange={set("valueMin")} error={err("valueMin")} inputMode="decimal" autoComplete="off" />
                  <TextField id={`${id}-valueMax`} label={O.form.valueMax} value={form.valueMax} onChange={set("valueMax")} error={err("valueMax")} inputMode="decimal" autoComplete="off" />
                </div>
              </>
            ) : null}
          </fieldset>
          <SelectField id={`${id}-days`} label={O.form.days} hint={O.form.daysHint} value={form.days} onChange={set("days")} error={err("days")} className="max-w-xs">
            {DAYS.map((d) => (
              <option key={d} value={String(d)}>
                {O.form.daysOption(d)}
              </option>
            ))}
          </SelectField>
        </div>

        <p className={`mt-6 text-step--1 ${bytes && !bytes.ok ? "font-medium text-danger" : "text-muted"}`} aria-live="polite">
          {opportunity === null ? "" : bytes === null ? O.form.measuring : bytes.ok ? O.form.fit(bytes.bytes) : O.form.tooLong}
        </p>
        {mode === "post" ? (
          <p className="mt-2 max-w-text text-step--1 text-muted">{O.key.made}</p>
        ) : (
          <div className="mt-4 grid gap-2">
            <p className="max-w-text text-step--1 text-muted">{O.key.kept(keys)}</p>
            {keys >= MAX_RESPONSE_KEYS ? (
              <p className="max-w-text text-step--1">{O.key.full}</p>
            ) : (
              <CheckField
                id={`${id}-newKey`}
                label={O.key.newKey}
                hint={keyLocked ? `${O.key.newKeyHint} ${O.key.noKey.locked}` : O.key.newKeyHint}
                checked={newKey}
                disabled={keyLocked}
                onChange={(e) => setNewKey(e.target.checked)}
              />
            )}
            {!newKey ? <p className="max-w-text text-step--1 text-muted">{O.key.same}</p> : null}
          </div>
        )}
        {tried && !checked.ok ? (
          <div className="mt-4">
            <Banner kind="error">
              <p>{O.form.fixFirst}</p>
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
        {kept ? <KeptLine /> : canSend ? <SendRow label={mode === "post" ? O.send.post : O.send.edit} model={model} busy={busy} onSend={() => void send()} /> : null}
      </form>

      <div className="grid content-start gap-6">
        <Preview view={preview} />
        <PublicNote />
      </div>
    </div>
  );
}

/** Days left on an opportunity, as the edit form's days: at least 1, at most 30. */
export const daysLeft = (row: Row): number => Math.min(30, Math.max(1, Math.ceil((row.chain.expiresAt - row.chain.height) / OPPORTUNITY_BLOCKS_PER_DAY)));

/** The close confirmation: the opportunity, why closing is for good, a box to tick, and the button. */
export function CloseConfirm({ model, id: opportunityId, row, onDone }: { model: OpportunitiesModel; id: OpportunityId; row: Row; onDone: (id: OpportunityId) => void }) {
  const id = useId();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const view = viewOf(row);

  async function send() {
    if (!mayStartSend(busy, model.stage)) return;
    setRefused(null);
    if (!sure) {
      setTried(true);
      document.getElementById(`${id}-sure`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const r = await model.close(opportunityId);
      if (r.ok) onDone(r.opportunityId);
      else if (!r.shown) setRefused(refusalText(r.reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <CloseLayout card={view ? <OpportunityCard view={view} showStatus /> : null}>
      <Banner kind="warning" title={O.close.warningTitle}>
        <ul className="grid list-disc gap-1 pl-5">
          {O.close.warning.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </Banner>
      <p className="mt-4 max-w-text">{O.close.keeps}</p>
      {row.chain.status === "expired" ? <p className="mt-2 max-w-text text-step--1 text-muted">{O.close.expired}</p> : null}
      <CheckField
        id={`${id}-sure`}
        className="mt-6"
        label={O.close.confirm}
        hint={O.close.confirmHint}
        checked={sure}
        onChange={(e) => setSure(e.target.checked)}
        error={tried && !sure ? O.close.confirmHint : undefined}
      />
      {refused ? (
        <div className="mt-4">
          <Banner kind="error">
            <p>{refused}</p>
          </Banner>
        </div>
      ) : null}
      <SendRow label={O.send.close} model={model} busy={busy} onSend={() => void send()} />
    </CloseLayout>
  );
}

function CloseLayout({ card, children }: { card: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="min-w-0">{children}</div>
      {card ? (
        <div className="min-w-0" inert>
          {card}
        </div>
      ) : null}
    </div>
  );
}

/** An opportunity's actions on "Your opportunities": Edit and Close while it may take them. */
export function Actions({ model, id, row }: { model: OpportunitiesModel; id: OpportunityId; row: Row }) {
  const pending = model.data?.sends.entries.some((e) => e.opportunityId === id) ?? false;
  // A device that keeps none of its keys can still change it, with a new key (the edit page says so).
  const canEdit = row.chain.status === "open" && model.data !== null && !pending && row.read !== null;
  const canClose = row.chain.stored === "open" && !pending;
  if (!canEdit && !canClose) return null;
  return (
    <div role="group" aria-label={O.yours.actionsFor(row.read?.title ?? id.slice(0, 12))} className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
      {canEdit ? (
        <Link href={editHref(id)} className={ACTION}>
          {O.yours.edit}
        </Link>
      ) : null}
      {canClose ? (
        <Link href={closeHref(id)} className={ACTION}>
          {O.yours.close}
        </Link>
      ) : null}
    </div>
  );
}

/** "Post an opportunity", the way to the form. */
export function PostButton() {
  return (
    <Link href={OPPORTUNITIES_PATHS.new} className={buttonClass("primary", "medium")}>
      {O.yours.post}
    </Link>
  );
}
