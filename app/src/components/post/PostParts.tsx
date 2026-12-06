"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { BLOCKS_PER_DAY, type ChainPosting } from "@kalux/chain";
import { FIELDS_OF_WORK, JOB_KINDS, type JobPosting, PAY_TYPES, PLACE_TYPES, type PostingId } from "@kalux/core";
import { HYBRID_ALG, fromHex, utf8 } from "@kalux/crypto";
import { type FormField, type PostingForm, centsOf, checkForm } from "../../post/form";
import { hasKey } from "../../post/service";
import type { SendEntry } from "../../post/sending";
import { PATHS } from "../app/AppShell";
import { Banner, CheckField, FieldError, SelectField, TextField } from "../app/Field";
import { PostingCard } from "../jobs/PostingCard";
import { CURRENCY } from "../jobs/currency_copy";
import { JOBS_PATHS, postingHref } from "../jobs/paths";
import { Button, buttonClass } from "../ui/Button";
import { SampleTag, VisibilityTag } from "../ui/Tag";
import { lockKind } from "../../locks/hold";
import { DAYS, POST, postRefusalText } from "./copy";
import { POST_ENDS } from "./ends_copy";
import { type ClearResult, type PostModel, type PostResult, usePostModel } from "./model";
import { POST_PATHS, closeHref, editHref } from "./paths";

// The parts the posting pages share: the Sample label, the banners for a program not live or
// Shield not connected, the count against the cap, the changes on their way with Try again and
// Give up, the form with its preview, what is public, and the close confirmation.

const LINK = "mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4";
const TEXTAREA =
  "mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger disabled:opacity-45";

/** The Sample label, when the model is the sample fixture. */
export function SampleMark({ model }: { model: PostModel | null }) {
  return model?.sample ? (
    <div className="mb-6 flex flex-wrap items-start gap-3 rounded-md border border-dashed border-line-strong bg-surface p-4">
      <SampleTag label={POST.sample} />
      <p className="min-w-0 flex-1 text-step--1 text-muted">{POST.sampleNote}</p>
    </div>
  ) : null;
}

/** Why nothing can be sent from here now, when that is so. */
export function SendBanners({ model }: { model: PostModel }) {
  if (!model.jobsOpen) {
    return (
      <Banner kind="info" title={POST.closed.title}>
        <p>{POST.closed.text}</p>
      </Banner>
    );
  }
  if (model.otherWallet) {
    return (
      <Banner kind="warning" title={POST.otherWallet.title}>
        <p>{POST.otherWallet.text}</p>
        <Link href={PATHS.account} className={LINK}>
          {POST.otherWallet.action}
        </Link>
      </Banner>
    );
  }
  if (!model.connected) {
    return (
      <Banner kind="warning" title={POST.noWallet.title}>
        <p>{POST.noWallet.text}</p>
        <Link href={PATHS.account} className={LINK}>
          {POST.noWallet.action}
        </Link>
      </Banner>
    );
  }
  return null;
}

/** How many postings are open against the cap, or why it could not be read. */
export function StandingLine({ model }: { model: PostModel }) {
  const { phase, standing } = model.standing;
  if (!model.jobsOpen) return null;
  return (
    <div className="text-step--1" role="status" aria-live="polite">
      {phase === "reading" || phase === "idle" ? (
        <p className="text-muted">{POST.standing.reading}</p>
      ) : phase === "failed" || !standing ? (
        <div>
          <p className="text-muted">{POST.standing.failed}</p>
          <Button variant="quiet" className="px-0!" onClick={() => void model.checkStanding()}>
            {POST.standing.readAgain}
          </Button>
        </div>
      ) : (
        <p className="font-semibold">{POST.standing.count(standing.openOnChain, standing.onTheirWay, standing.openCap)}</p>
      )}
    </div>
  );
}

/** What the send running in this tab is doing. */
export function runningWords(stage: PostModel["stage"]): string {
  if (stage === "asking_wallet") return POST.stage.asking;
  if (stage === "following") return POST.stage.following;
  if (stage === "wallet_still_open") return POST.stage.stillOpen;
  return POST.stage.checking;
}

/** Where a kept change stands, in words. */
export function entryWords(entry: SendEntry, stage: PostModel["stage"]): string {
  if (entry.status === "failed") {
    const why = entry.problem === "refused" && entry.detail ? postRefusalText(entry.detail) : POST.stage.problem[entry.problem ?? "uncertain"];
    // Shield did not say: it may have been sent, so it is not called "not sent".
    return entry.problem === "uncertain" || entry.problem === null ? `${POST.stage.unknown}. ${why}` : `${POST.stage.failed}. ${why}`;
  }
  if (stage !== "idle") return runningWords(stage);
  return entry.status === "waiting" ? POST.stage.waiting : POST.stage.unfinished;
}

const titleOf = (model: PostModel, entry: SendEntry): string =>
  entry.posting?.title ?? model.data?.postings.entries.find((p) => p.postingId === entry.postingId)?.title ?? entry.postingId.slice(0, 12);

/** What the list says once a Try again or a Give up ends: the entry it was about, by title. */
export function actWords(act: "retry" | "discard", title: string, r: PostResult): { readonly words: string; readonly alert: boolean } | null {
  if (!r.ok) return r.shown ? null : { words: postRefusalText(r.reason), alert: true };
  if (act === "retry") return { words: POST.stage.retried(title), alert: false };
  return { words: r.kept ? POST.stage.discardedKept(title) : POST.stage.discarded(title), alert: false };
}

/** What the list says once Check and clear ends. */
export function clearWords(title: string, r: ClearResult): { readonly words: string; readonly alert: boolean } {
  if (r.ok) return { words: r.result === "cleared" ? POST_ENDS.givenUp.cleared(title) : POST_ENDS.givenUp.landed(title), alert: false };
  if (r.reason === "may_still_land" && r.after !== undefined) return { words: POST_ENDS.givenUp.notYet(title, r.after), alert: false };
  return { words: postRefusalText(r.reason), alert: true };
}

/** Whether this browser holds locks across tabs itself, read once the page is in the browser (the built page has no browser to ask). */
function useLease(): boolean {
  const [lease, setLease] = useState(false);
  useEffect(() => setLease(lockKind() === "vault_lease"), []);
  return lease;
}

/** A post given up that may still land: where it stands, how it is cleared, and Check and clear. */
function GivenUpRow({ entry, model, busy, onClear }: { entry: SendEntry; model: PostModel; busy: boolean; onClear: () => void }) {
  return (
    <>
      <p className="mt-1 max-w-text text-step--1">{entry.landBy === null ? POST_ENDS.givenUp.unbounded : POST_ENDS.givenUp.line(entry.landBy)}</p>
      {entry.landBy !== null ? <p className="mt-1 max-w-text text-step--1 text-muted">{POST_ENDS.givenUp.how}</p> : null}
      {entry.landBy !== null && model.jobsOpen ? (
        <div className="mt-2">
          <Button variant="secondary" aria-busy={busy ? true : undefined} aria-disabled={busy ? true : undefined} onClick={() => (busy ? undefined : onClear())}>
            {busy ? POST_ENDS.givenUp.checking : POST_ENDS.givenUp.clear}
          </Button>
        </div>
      ) : null}
    </>
  );
}

/**
 * The changes this account keeps that the chain does not have yet, each with Try again and Give up
 * once it has stopped, and a post given up that may still land with Check and clear. One polite
 * live region speaks for the list: it says how the last action ended, so a re-read does not
 * announce every entry again.
 */
export function PendingList({ model, only }: { model: PostModel; only?: PostingId }) {
  const [said, setSaid] = useState<{ readonly words: string; readonly alert: boolean } | null>(null);
  const [clearing, setClearing] = useState<PostingId | null>(null);
  const lease = useLease();
  const entries = (model.data?.sends.entries ?? []).filter((e) => only === undefined || e.postingId === only);
  if (entries.length === 0 && said === null) return null;
  const running = model.stage !== "idle";
  async function act(kind: "retry" | "discard", entry: SendEntry) {
    setSaid(null);
    const title = titleOf(model, entry);
    const r = await (kind === "retry" ? model.retry(entry.postingId) : model.discard(entry.postingId));
    setSaid(actWords(kind, title, r));
  }
  async function clear(entry: SendEntry) {
    setSaid(null);
    setClearing(entry.postingId);
    const title = titleOf(model, entry);
    try {
      setSaid(clearWords(title, await model.clear(entry.postingId)));
    } finally {
      setClearing(null);
    }
  }
  return (
    <section aria-labelledby="pending-title" className="rounded-md border border-line bg-surface p-4 sm:p-5">
      <h2 id="pending-title" className="text-step-1 font-bold">
        {POST.yours.pendingHeading}
      </h2>
      <p className="mt-1 max-w-text text-step--1 text-muted">{POST.yours.pendingText}</p>
      {lease ? <p className="mt-1 max-w-text text-step--1 text-muted">{POST_ENDS.oneTab.lease}</p> : null}
      {entries.length === 0 ? <p className="mt-3 text-step--1">{POST.yours.pendingNone}</p> : null}
      <ul className="mt-3 grid gap-3">
        {entries.map((e) => {
          if (e.status === "given_up") {
            return (
              <li key={e.postingId} className="border-t border-line pt-3">
                <p className="font-semibold [overflow-wrap:anywhere]">
                  <span className="mr-2 inline-flex min-h-6 items-center rounded-sm border border-warning px-2 text-step--1 font-medium">{POST_ENDS.givenUp.tag}</span>
                  <bdi dir="auto">{titleOf(model, e)}</bdi>
                </p>
                <GivenUpRow entry={e} model={model} busy={clearing === e.postingId} onClear={() => void clear(e)} />
              </li>
            );
          }
          const stopped = e.status === "failed" || !running;
          return (
            <li key={e.postingId} className="border-t border-line pt-3">
              <p className="font-semibold [overflow-wrap:anywhere]">
                <span className="mr-2 inline-flex min-h-6 items-center rounded-sm border border-line px-2 text-step--1 font-medium">{POST.stage.action[e.action]}</span>
                <bdi dir="auto">{titleOf(model, e)}</bdi>
              </p>
              <p className="mt-1 text-step--1">{entryWords(e, model.stage)}</p>
              {stopped ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {model.jobsOpen && model.connected ? (
                    <Button variant="secondary" disabled={running} onClick={() => void act("retry", e)}>
                      {POST.stage.retry}
                    </Button>
                  ) : null}
                  <Button variant="quiet" disabled={running} onClick={() => void act("discard", e)}>
                    {POST.stage.discard}
                  </Button>
                </div>
              ) : null}
              {stopped && e.action === "post" ? <p className="mt-1 max-w-text text-step--1 text-muted">{POST.stage.discardPost}</p> : null}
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

/** A P-256 point no one holds, standing in for the hiring key in the preview: the preview shows no key. */
const PREVIEW_KEY = fromHex("036b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296") as Uint8Array;
const PREVIEW_ID = "00".repeat(31) as PostingId;

/** The form's posting as the board would read it, at `height`, for the preview. */
export function previewPosting(form: PostingForm, business: string, poster: string, height: number, days: number): ChainPosting | null {
  if (!JOB_KINDS.isKey(form.jobKind) || !PLACE_TYPES.isKey(form.placeType) || !FIELDS_OF_WORK.isKey(form.fieldOfWork) || !PAY_TYPES.isKey(form.payType)) return null;
  const min = centsOf(form.payMin);
  const max = centsOf(form.payMax);
  const pay =
    form.payType === "not-shown" || typeof max !== "number" || (min !== undefined && typeof min !== "number")
      ? { type: "not-shown" as const, currency: "none" as const, minCents: 0, maxCents: 0 }
      : { type: form.payType, currency: form.currency, minCents: min ?? 0, maxCents: max };
  const posting = {
    title: form.title.trim() || POST.preview.placeholderTitle,
    location: form.location.trim(),
    description: form.description.trim(),
    fieldOfWork: form.fieldOfWork,
    jobKind: form.jobKind,
    placeType: form.placeType,
    pay,
    hiringKey: PREVIEW_KEY,
  } as ChainPosting["posting"];
  return {
    key: { poster, id: PREVIEW_ID },
    business,
    posting,
    hiringOffer: new Uint8Array(0),
    hiringAlg: HYBRID_ALG.P256_ML_KEM_768,
    postedAt: height,
    updatedAt: height,
    expiresAt: height + days * BLOCKS_PER_DAY,
    stored: "open",
    status: "open",
    height,
    businessName: "held",
  };
}

/** The card as the board shows it, then the description as the posting's page shows it. Nothing in it can be focused or followed. */
export function Preview({ posting }: { posting: ChainPosting | null }) {
  return (
    <section aria-labelledby="preview-title" className="min-w-0">
      <h2 id="preview-title" className="text-step-2 font-bold">
        {POST.preview.heading}
      </h2>
      <p className="mt-1 max-w-text text-step--1 text-muted">{POST.preview.text}</p>
      {posting === null ? (
        <p className="mt-4 rounded-md border border-dashed border-line-strong bg-surface p-4 text-step--1 text-muted">{POST.preview.empty}</p>
      ) : (
        <div className="mt-4" inert>
          <PostingCard posting={posting} name="held" />
          {posting.posting.description ? (
            <div className="mt-4 rounded-md border border-line bg-surface p-5">
              <p className="font-bold">{POST.preview.about}</p>
              <p dir="auto" className="mt-2 max-w-text whitespace-pre-line [overflow-wrap:anywhere]">
                {posting.posting.description}
              </p>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

/** What goes public with a posting, and what stays in this account. */
export function PublicNote() {
  return (
    <section aria-labelledby="public-title" className="rounded-md border border-line bg-bg p-4 sm:p-5">
      <h2 id="public-title" className="flex flex-wrap items-center gap-2 text-step-1 font-bold">
        {POST.publicNote.heading}
        <VisibilityTag kind="public" label={POST.publicNote.tag} />
      </h2>
      <ul className="mt-3 grid list-disc gap-1 pl-5 text-step--1">
        {POST.publicNote.items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <h3 className="mt-4 font-bold">{POST.publicNote.privateHeading}</h3>
      <ul className="mt-2 grid list-disc gap-1 pl-5 text-step--1">
        {POST.publicNote.privateItems.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <p className="mt-3 max-w-text text-step--1 text-muted">{POST.publicNote.prover}</p>
    </section>
  );
}

/** A finished send: what the chain now has, and where to go. */
export function Done({ kind, postingId, poster }: { kind: "post" | "edit" | "close"; postingId: PostingId; poster: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} className="outline-none">
      <Banner kind="success" title={POST.done[kind].title}>
        <p>{POST.done[kind].text}</p>
        <div className="mt-2 flex flex-wrap gap-x-4">
          <Link href={postingHref({ poster, id: postingId })} className={LINK}>
            {POST.done.open}
          </Link>
          <Link href={JOBS_PATHS.yours} className={LINK}>
            {POST.done.yours}
          </Link>
        </div>
      </Banner>
    </div>
  );
}

/** The send button and what the send is doing, with a refusal in words. */
function SendRow({ label, model, busy, onSend, ready, extra }: { label: string; model: PostModel; busy: boolean; onSend: () => void; ready: boolean; extra?: ReactNode }) {
  if (!model.jobsOpen || !model.connected) return null;
  return (
    <div className="mt-6">
      <p className="mb-3 max-w-text text-step--1 text-muted">{POST.send.oneApproval}</p>
      {extra}
      <Button variant="primary" size="large" aria-disabled={!ready || busy ? true : undefined} aria-busy={busy ? true : undefined} onClick={onSend}>
        {busy ? POST.send.sending : label}
      </Button>
      {busy ? (
        <p className="mt-3 font-medium" role="status" aria-live="polite">
          {runningWords(model.stage)}
        </p>
      ) : null}
    </div>
  );
}

const FIELD_ORDER: readonly FormField[] = ["title", "location", "description", "fieldOfWork", "jobKind", "placeType", "payType", "currency", "payMin", "payMax", "days"];

/**
 * The posting form, with its preview and what is public. "post" makes a new posting; "edit" changes
 * `postingId`, which this device must hold the key of. Errors show once a send was tried, next to
 * each field, and focus goes to the first.
 */
export function PostForm({
  model,
  mode,
  initial,
  postingId,
  height,
  canSend = true,
  onDone,
}: {
  model: PostModel;
  mode: "post" | "edit";
  initial: PostingForm;
  postingId?: PostingId;
  height: number;
  canSend?: boolean;
  onDone: (id: PostingId) => void;
}) {
  const id = useId();
  const [form, setForm] = useState<PostingForm>(initial);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [bytes, setBytes] = useState<{ ok: true; bytes: number } | { ok: false } | null>(null);
  const checked = checkForm(form);
  const days = checked.ok ? checked.days : Math.min(30, Math.max(1, Number(form.days) || 30));
  const problems = tried && !checked.ok ? checked.problems : {};
  const me = model.me;
  const preview = previewPosting(form, me?.name ?? "", me?.address ?? "", height, days);
  const posting: JobPosting | null = checked.ok ? checked.posting : null;
  const descriptionBytes = utf8(form.description).length;

  // How much of the program's room the packed text takes, measured as the form changes.
  const measuring = useRef(0);
  const postingKey = posting ? JSON.stringify(posting) : null;
  useEffect(() => {
    if (!posting) {
      setBytes(null);
      return;
    }
    const n = ++measuring.current;
    const timer = setTimeout(() => {
      void model.measure(posting).then((r) => {
        if (n === measuring.current) setBytes(r.ok ? r : { ok: false });
      });
    }, 150);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postingKey]);

  const set = (field: keyof PostingForm) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const err = (field: FormField) => problems[field];

  async function send() {
    if (busy) return;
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
      const r = mode === "post" ? await model.post(checked.posting, checked.days) : postingId ? await model.edit(postingId, checked.posting, checked.days) : { ok: false as const, reason: "no_posting" };
      if (r.ok) onDone(r.postingId);
      else if (!r.shown) setRefused(postRefusalText(r.reason));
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
          <TextField id={`${id}-title`} label={POST.form.title} hint={POST.form.titleHint} value={form.title} onChange={set("title")} error={err("title")} autoComplete="off" dir="auto" />
          <SelectField id={`${id}-fieldOfWork`} label={POST.form.fieldOfWork} value={form.fieldOfWork} onChange={set("fieldOfWork")} error={err("fieldOfWork")}>
            <option value="">{POST.form.choose}</option>
            {FIELDS_OF_WORK.entries
              .filter((f) => f.key !== "none")
              .map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
          </SelectField>
          <div className="grid gap-6 sm:grid-cols-2">
            <SelectField id={`${id}-jobKind`} label={POST.form.jobKind} value={form.jobKind} onChange={set("jobKind")} error={err("jobKind")}>
              <option value="">{POST.form.choose}</option>
              {JOB_KINDS.entries.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </SelectField>
            <SelectField id={`${id}-placeType`} label={POST.form.placeType} value={form.placeType} onChange={set("placeType")} error={err("placeType")}>
              <option value="">{POST.form.choose}</option>
              {PLACE_TYPES.entries.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </SelectField>
          </div>
          <TextField id={`${id}-location`} label={POST.form.location} hint={POST.form.locationHint} value={form.location} onChange={set("location")} error={err("location")} autoComplete="off" dir="auto" />
          <div>
            <label htmlFor={`${id}-description`} className="block font-semibold text-text">
              {POST.form.description}
            </label>
            <p id={`${id}-description-hint`} className="mt-1 max-w-text text-step--1 text-muted">
              {POST.form.descriptionHint}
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
              {POST.form.descriptionCount(descriptionBytes)}
            </p>
            {err("description") ? <FieldError id={`${id}-description-error`}>{err("description")}</FieldError> : null}
          </div>
          <fieldset className="grid gap-4">
            <legend className="sr-only">{POST.form.payType}</legend>
            <SelectField id={`${id}-payType`} label={POST.form.payType} hint={POST.form.payTypeHint} value={form.payType} onChange={set("payType")} error={err("payType")}>
              {PAY_TYPES.entries.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </SelectField>
            {form.payType !== "not-shown" ? (
              <SelectField id={`${id}-currency`} label={CURRENCY.form.label} hint={CURRENCY.form.hint} value={form.currency} onChange={set("currency")} error={err("currency")} className="max-w-xs">
                {CURRENCY.form.offered.map((c) => (
                  <option key={c} value={c}>
                    {CURRENCY.form.option(c)}
                  </option>
                ))}
              </SelectField>
            ) : null}
            {form.payType !== "not-shown" ? (
              <div className="grid gap-6 sm:grid-cols-2">
                <TextField id={`${id}-payMin`} label={POST.form.payMin} hint={POST.form.payMinHint} value={form.payMin} onChange={set("payMin")} error={err("payMin")} inputMode="decimal" autoComplete="off" />
                <TextField id={`${id}-payMax`} label={POST.form.payMax} value={form.payMax} onChange={set("payMax")} error={err("payMax")} inputMode="decimal" autoComplete="off" />
              </div>
            ) : null}
          </fieldset>
          <SelectField id={`${id}-days`} label={POST.form.days} hint={POST.form.daysHint} value={form.days} onChange={set("days")} error={err("days")} className="max-w-xs">
            {DAYS.map((d) => (
              <option key={d} value={String(d)}>
                {POST.form.daysOption(d)}
              </option>
            ))}
          </SelectField>
        </div>

        <p className={`mt-6 text-step--1 ${bytes && !bytes.ok ? "font-medium text-danger" : "text-muted"}`} aria-live="polite">
          {posting === null ? "" : bytes === null ? POST.form.measuring : bytes.ok ? POST.form.fit(bytes.bytes) : POST.form.tooLong}
        </p>
        <p className="mt-2 max-w-text text-step--1 text-muted">{mode === "post" ? POST.key.made : POST.key.same}</p>
        {tried && !checked.ok ? (
          <div className="mt-4">
            <Banner kind="error">
              <p>{POST.form.fixFirst}</p>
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
        {canSend ? <SendRow label={mode === "post" ? POST.send.post : POST.send.edit} model={model} busy={busy} ready={model.stage === "idle"} onSend={() => void send()} /> : null}
      </form>

      <div className="grid content-start gap-6">
        <Preview posting={preview} />
        <PublicNote />
      </div>
    </div>
  );
}

/** Days left on a posting, as the edit form's days: at least 1, at most 30. */
export const daysLeft = (p: ChainPosting): number => Math.min(30, Math.max(1, Math.ceil((p.expiresAt - p.height) / BLOCKS_PER_DAY)));

/** The close confirmation: the posting, why closing is for good, a box to tick, and the button. */
export function CloseConfirm({ model, posting, onDone }: { model: PostModel; posting: ChainPosting; onDone: (id: PostingId) => void }) {
  const id = useId();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  async function send() {
    if (busy) return;
    setRefused(null);
    if (!sure) {
      setTried(true);
      document.getElementById(`${id}-sure`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const r = await model.close(posting.key.id);
      if (r.ok) onDone(r.postingId);
      else if (!r.shown) setRefused(postRefusalText(r.reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="min-w-0">
        <Banner kind="warning" title={POST.close.warningTitle}>
          <ul className="grid list-disc gap-1 pl-5">
            {POST.close.warning.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </Banner>
        <p className="mt-4 max-w-text">{POST.close.keeps}</p>
        {posting.status === "expired" ? <p className="mt-2 max-w-text text-step--1 text-muted">{POST.close.expired}</p> : null}
        <CheckField
          id={`${id}-sure`}
          className="mt-6"
          label={POST.close.confirm}
          hint={POST.close.confirmHint}
          checked={sure}
          onChange={(e) => setSure(e.target.checked)}
          error={tried && !sure ? POST.close.confirmHint : undefined}
        />
        {refused ? (
          <div className="mt-4">
            <Banner kind="error">
              <p>{refused}</p>
            </Banner>
          </div>
        ) : null}
        <SendRow label={POST.send.close} model={model} busy={busy} ready={model.stage === "idle"} onSend={() => void send()} />
      </div>
      <div className="min-w-0" inert>
        <PostingCard posting={posting} name={posting.businessName} showStatus />
      </div>
    </div>
  );
}

/** A posting's actions on "Your postings": its applications, and Edit and Close while it may take them. */
export function PostingActions({ model, posting }: { model: PostModel | null; posting: ChainPosting }) {
  const id = posting.key.id;
  const pending = model?.data?.sends.entries.some((e) => e.postingId === id) ?? false;
  const keyHere = model?.data ? hasKey(model.data.keys, id) : false;
  const canEdit = posting.status === "open" && keyHere && !pending;
  const canClose = posting.stored === "open" && !pending;
  return (
    <div role="group" aria-label={POST.yours.actionsFor(posting.posting.title)} className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
      <Link href={postingHref(posting.key)} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
        {POST.yours.applications}
      </Link>
      {canEdit ? (
        <Link href={editHref(id)} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
          {POST.yours.edit}
        </Link>
      ) : null}
      {canClose ? (
        <Link href={closeHref(id)} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
          {POST.yours.close}
        </Link>
      ) : null}
    </div>
  );
}

/** A card's actions, from the posting model above it. */
export function CardActions({ posting }: { posting: ChainPosting }) {
  return <PostingActions model={usePostModel()} posting={posting} />;
}

/** What "Your postings" adds above the list: the way to post, the count against the cap, the changes on their way. */
export function PostTools() {
  const model = usePostModel();
  if (!model || model.me?.kind !== "business") return null;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <PostButton />
        <StandingLine model={model} />
      </div>
      {model.problem ? (
        <Banner kind="error">
          <p>{POST.damaged}</p>
        </Banner>
      ) : null}
      <div className="max-w-3xl empty:hidden">
        <PendingList model={model} />
      </div>
    </div>
  );
}

/** "Post a job", the way to the form. */
export function PostButton() {
  return (
    <Link href={POST_PATHS.new} className={buttonClass("primary", "medium")}>
      {POST.yours.post}
    </Link>
  );
}
