"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { type FormEvent, type ReactNode, useCallback, useEffect, useId, useState } from "react";
import {
  CREDENTIAL_FIELDS,
  CREDENTIAL_KINDS,
  type Conversation,
  type CredentialAsk,
  type CredentialFacts,
  type CredentialField,
  type CredentialKind,
  type HeldCredential,
  JOB_KINDS,
  type LocalId,
  type Problem,
  SKILL_LEVELS,
  type VouchedEntry,
  parseLocalId,
} from "@kalux/core";
import type { RevokeReason } from "@kalux/chain";
import { type Arrival, type AskRefusal, type Room, type VouchedRow, WAIT_MS, heldIn, requestIn, vouchedIn } from "../../credentials/service";
import { PATHS } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { Banner, FieldError, SelectField, TextField } from "../app/Field";
import { StepHeading } from "../app/StepFrame";
import { threadHref } from "../messages/copy";
import { shownText, useShownName } from "../names/ChainName";
import { Button, buttonClass } from "../ui/Button";
import { Chip, SampleTag, StateTag, StatusTag, VisibilityTag } from "../ui/Tag";
import { HELD, HELD_PATHS } from "./held_copy";
import { CREDENTIALS, CREDENTIALS_PATHS, LEVEL_LABELS, kindLabel, vouchHref } from "./copy";
import { type CredentialsModel, useCredentials, useCredentialsIfAny } from "./model";

// The credentials pages: the panel in a conversation (a worker asks and keeps; a business sees the
// requests it can answer), the vouching page with its review before signing, and "Credentials you
// vouched" with each status read from the network. Every page renders while the programs are
// absent, and then says what opens when they are live.

const C = CREDENTIALS;

/** Words for a refusal or an outcome, from one of the copy maps, else the generic line. */
const said = (map: Readonly<Record<string, string>>, reason: string): string => map[reason] ?? C.generic;

/** An error said where screen readers hear it. */
function ActLine({ id, text, kind = "error" }: { id: string; text: string | null; kind?: "error" | "done" }) {
  if (!text) return <div role="status" aria-live="polite" />;
  return kind === "error" ? (
    <div role="alert">
      <FieldError id={id}>{text}</FieldError>
    </div>
  ) : (
    <p role="status" aria-live="polite" className="mt-2 text-step--1 font-medium text-text">
      {text}
    </p>
  );
}

/** The banners every credentials page shows above its content, in order of what matters most. */
export function Notices({ model }: { model: Pick<CredentialsModel, "sample" | "problem" | "open" | "otherWallet" | "connected"> }) {
  return (
    <div className="grid gap-4">
      {model.sample ? (
        <Banner title={C.sample}>
          <p>{C.sampleNote}</p>
        </Banner>
      ) : null}
      {model.problem ? <Banner kind="error" title={C.damaged} /> : null}
      {!model.open ? (
        <Banner kind="info" title={C.notLive.title}>
          <p>{C.notLive.text}</p>
        </Banner>
      ) : model.otherWallet ? (
        <Banner kind="warning" title={C.otherWallet.title}>
          <p>{C.otherWallet.text}</p>
          <Link href={PATHS.account} className="mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
            {C.otherWallet.action}
          </Link>
        </Banner>
      ) : !model.connected ? (
        <Banner kind="warning" title={C.noWallet.title}>
          <p>{C.noWallet.text}</p>
          <Link href={PATHS.account} className="mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
            {C.noWallet.action}
          </Link>
        </Banner>
      ) : null}
    </div>
  );
}

/** Whether writes are offered now: the programs are live and Shield is on the linked account. */
const canWrite = (model: Pick<CredentialsModel, "open" | "connected">) => model.open && model.connected;

// ---- The words of a credential -------------------------------------------------------------------

/** One field's value in words: a choice by its label, an empty field said so. */
export function valueText(field: CredentialField, value: string): string {
  if (value === "") return field.name === "to" ? C.facts.stillThere : C.facts.empty;
  if (field.name === "hours") return JOB_KINDS.byKey(value)?.label ?? value;
  if (field.name === "level") return LEVEL_LABELS[value as (typeof SKILL_LEVELS)[number]] ?? value;
  return value;
}

/** A credential's words as a list: its kind, each field of the kind, and its expiry. */
export function FactsList({ facts }: { facts: CredentialFacts }) {
  return (
    <dl className="mt-3 grid gap-x-6 gap-y-2 text-step--1 sm:grid-cols-[max-content_1fr]">
      <dt className="font-semibold text-muted">{C.facts.kind}</dt>
      <dd className="text-text">{kindLabel(facts.kind)}</dd>
      {CREDENTIAL_FIELDS[facts.kind].map((f) => (
        <FactRow key={f.name} label={f.label}>
          {valueText(f, facts.fields[f.name] ?? "")}
        </FactRow>
      ))}
      <FactRow label={C.facts.expires}>{facts.expires === "" ? C.facts.noExpiry : facts.expires}</FactRow>
    </dl>
  );
}

function FactRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="font-semibold text-muted">{label}</dt>
      <dd className="whitespace-pre-wrap break-words text-text">{children}</dd>
    </>
  );
}

// ---- In a conversation ---------------------------------------------------------------------------

/** What the panel shows for one conversation, read by `CredentialPanel` (or given by a test). */
export type PanelData = {
  /** The worker's: why asking is not offered here now, or null. */
  readonly askRefusal: AskRefusal | null;
  readonly held: readonly HeldCredential[];
  readonly arrivals: readonly Arrival[];
  /** The business's: what it vouched in this conversation. */
  readonly vouched: readonly VouchedEntry[];
};

/** The panel in a conversation's page, on the credentials model above it; nothing without one. */
export function ThreadCredentials({ conversation }: { conversation: Conversation }) {
  const model = useCredentialsIfAny();
  return model ? <CredentialPanel conversation={conversation} model={model} /> : null;
}

/** The panel below a connected conversation's messages. */
export function CredentialPanel({ conversation, model }: { conversation: Conversation; model: CredentialsModel }) {
  const [data, setData] = useState<PanelData | null>(null);
  const { kind } = model;
  const load = useCallback(async () => {
    const id = conversation.id;
    if (kind === "business") {
      await model.settle();
      setData({ askRefusal: null, held: [], arrivals: [], vouched: [] });
      return;
    }
    const [refusal, got] = await Promise.all([model.askRoom(id), model.arrivals(id)]);
    setData({ askRefusal: refusal, held: [], arrivals: got.ok ? got.arrivals : [], vouched: [] });
    // `model` changes each render; the conversation and the account kind are what the panel reads for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation, kind]);
  useEffect(() => {
    void load();
  }, [load]);
  if (data === null) return null;
  const store = model.store;
  const full: PanelData = {
    ...data,
    held: store ? heldIn(store, conversation.id) : [],
    vouched: store ? vouchedIn(store, conversation.id) : [],
  };
  return <PanelView conversation={conversation} model={model} data={full} reload={load} />;
}

export function PanelView({ conversation, model, data, reload }: { conversation: Conversation; model: CredentialsModel; data: PanelData; reload?: () => Promise<void> }) {
  const id = useId();
  const c = conversation;
  const them = useShownName(c.them.name ?? "", c.them.address);
  const name = c.them.name === null ? "" : shownText(them);
  if (conversation.hello.status !== "connected") return null;
  return (
    <section aria-labelledby={`${id}-h`} className="mt-6 rounded-md border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={`${id}-h`} className="font-semibold">
          {C.panel.heading}
        </h2>
        {!model.open ? <StateTag label={C.beingBuilt} /> : null}
        {model.sample ? <SampleTag label={C.sample} /> : null}
      </div>
      {model.kind === "business" ? (
        <BusinessPanel conversation={conversation} model={model} data={data} name={name} />
      ) : model.kind === "person" ? (
        <PersonPanel conversation={conversation} model={model} data={data} name={name} reload={reload} />
      ) : null}
    </section>
  );
}

function PersonPanel({ conversation, model, data, name, reload }: { conversation: Conversation; model: CredentialsModel; data: PanelData; name: string; reload?: () => Promise<void> }) {
  const id = useId();
  const [kind, setKind] = useState<CredentialKind>("employment");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const writable = canWrite(model);
  const running = busy !== null || model.stage !== "idle";
  const asks = data.held.filter((h): h is CredentialAsk => h.state === "asked");
  const refusal = data.askRefusal;
  // Refusals that say the panel cannot be used here at all, as against one more ask.
  const shownRefusal = refusal !== null && refusal !== "not_live" ? said(C.panel.person.refusals, refusal) : null;

  async function act(key: string, fn: () => Promise<{ ok: boolean; reason?: string }>, words: Readonly<Record<string, string>>) {
    setBusy(key);
    setError(null);
    try {
      const r = await fn();
      if (!r.ok) setError(said(words, r.reason ?? ""));
      await reload?.();
    } finally {
      setBusy(null);
    }
  }

  async function ask(e: FormEvent) {
    e.preventDefault();
    if (!writable || running || refusal !== null) return;
    await act(
      "ask",
      async () => {
        const r = await model.ask(conversation.id, kind, note);
        if (r.ok) setNote("");
        return r.ok ? { ok: true } : { ok: false, reason: r.reason };
      },
      C.panel.person.refusals,
    );
  }

  return (
    <div>
      <p className="mt-1 max-w-text text-step--1 text-muted">{C.panel.person.text(name)}</p>
      {data.arrivals.length > 0 ? (
        <ul className="mt-4 grid gap-3">
          {data.arrivals.map((a) => (
            <li key={a.messageId} className="rounded-md border border-line p-4">
              <p className="font-semibold">{C.panel.person.arrived(a.facts ? kindLabel(a.facts.kind) : "")}</p>
              {a.facts ? <FactsList facts={a.facts} /> : null}
              <p className="mt-3 max-w-text text-step--1 text-muted">{a.state === "kept" ? C.panel.person.keptLine : said(C.panel.person.states, a.state)}</p>
              {a.state === "kept" ? (
                <Link href={HELD_PATHS.mine} className="mt-1 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
                  {HELD.mine.heading}
                </Link>
              ) : null}
              {a.state === "ready" ? (
                <div className="mt-3">
                  <p className="max-w-text text-step--1 text-muted">{C.panel.person.keepNote}</p>
                  <Button
                    className="mt-3"
                    disabled={!writable || running}
                    onClick={() =>
                      void act(
                        `keep-${a.messageId}`,
                        async () => {
                          const r = await model.keep(conversation.id, a.messageId);
                          return r.ok ? { ok: true } : { ok: false, reason: r.reason };
                        },
                        C.panel.person.refusals,
                      )
                    }
                  >
                    {busy === `keep-${a.messageId}` ? C.panel.person.keeping : C.panel.person.keep}
                  </Button>
                </div>
              ) : null}
              {a.state === "kept" && !a.told ? (
                <div className="mt-3">
                  <p className="max-w-text text-step--1 text-muted">{C.panel.person.tellKeptNote}</p>
                  <Button
                    className="mt-3"
                    variant="secondary"
                    disabled={!writable || running}
                    onClick={() =>
                      void act(
                        `tell-${a.messageId}`,
                        async () => {
                          const r = await model.tellKept(conversation.id, a.messageId);
                          return r.ok ? { ok: true } : { ok: false, reason: r.reason };
                        },
                        C.panel.person.refusals,
                      )
                    }
                  >
                    {busy === `tell-${a.messageId}` ? C.panel.person.telling : C.panel.person.tellKept}
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {asks.length > 0 ? (
        <ul className="mt-4 grid gap-3">
          {asks.map((a) => (
            <li key={a.ref} className="rounded-md border border-dashed border-line-strong p-4">
              <p className="font-semibold">{C.panel.person.asked(kindLabel(a.kind))}</p>
              <p className="mt-1 text-step--1 text-muted">{C.panel.person.askedLine}</p>
              <p className="mt-3 max-w-text text-step--1 text-muted">{C.panel.person.forgetNote}</p>
              <Button variant="quiet" className="mt-2" disabled={running} onClick={() => void act(`forget-${a.ref}`, () => model.forgetAsk(a.ref), C.panel.person.refusals)}>
                {C.panel.person.forget}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {shownRefusal ? (
        <p className="mt-4 max-w-text text-step--1 text-muted">{shownRefusal}</p>
      ) : (
        <form onSubmit={ask} className="mt-4 grid gap-4 border-t border-line pt-4" noValidate aria-label={C.panel.person.form}>
          <SelectField id={`${id}-kind`} label={C.panel.person.kind} value={kind} onChange={(e) => setKind(e.target.value as CredentialKind)} disabled={!writable}>
            {CREDENTIAL_KINDS.map((k) => (
              <option key={k} value={k}>
                {kindLabel(k)}
              </option>
            ))}
          </SelectField>
          <TextField id={`${id}-note`} label={C.panel.person.note} hint={C.panel.person.noteHint} value={note} onChange={(e) => setNote(e.target.value)} disabled={!writable} />
          <p className="max-w-text text-step--1 text-muted">{C.panel.person.askNote}</p>
          <div>
            <Button type="submit" disabled={!writable || running}>
              {busy === "ask" ? C.panel.person.asking : C.panel.person.ask}
            </Button>
          </div>
        </form>
      )}
      <ActLine id={`${id}-error`} text={error} />
    </div>
  );
}

function BusinessPanel({ conversation, model, data, name }: { conversation: Conversation; model: CredentialsModel; data: PanelData; name: string }) {
  const id = useId();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const writable = canWrite(model);
  const running = busy !== null || model.stage !== "idle";
  const requests = conversation.messages.filter((m) => !m.mine && m.message.kind === "vouch_request").flatMap((m) => {
    const r = requestIn(conversation, m.message.id);
    return r ? [r] : [];
  });

  async function deliver(ref: LocalId) {
    setBusy(ref);
    setError(null);
    setDone(null);
    try {
      const r = await model.deliver(ref);
      if (!r.ok) setError(said(C.vouched.refusals, r.reason));
      else if (r.delivery.ok && r.delivery.outcome.kind === "on_chain") setDone(C.vouch.sent);
      else setError(r.delivery.ok ? said(C.vouched.outcome, r.delivery.outcome.kind) : said(C.vouched.refusals, r.delivery.reason));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <p className="mt-1 max-w-text text-step--1 text-muted">{C.panel.business.text(name)}</p>
      {requests.length === 0 ? <p className="mt-4 text-step--1 text-muted">{C.panel.business.none}</p> : null}
      <ul className="mt-4 grid gap-3">
        {requests.map((r) => {
          // The newest entry answering this request (a replaced one is followed by its replacement).
          const entry = [...data.vouched].filter((e) => e.request === r.id).sort((a, b) => b.createdAt - a.createdAt)[0];
          return (
            <li key={r.id} className="rounded-md border border-line p-4">
              <p className="font-semibold">{C.panel.business.request(kindLabel(r.kind))}</p>
              {r.note ? (
                <p className="mt-1 text-step--1 text-muted">
                  {C.panel.business.theirNote}: <span className="whitespace-pre-wrap break-words text-text">{r.note}</span>
                </p>
              ) : null}
              <p className="mt-2 text-step--1 text-muted">{C.panel.business.stage[entry ? entry.stage : "none"]}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {!entry ? (
                  writable ? (
                    <Link href={vouchHref(conversation.id, r.id)} className={buttonClass("primary")}>
                      {C.panel.business.vouch}
                    </Link>
                  ) : (
                    <Button disabled>{C.panel.business.vouch}</Button>
                  )
                ) : null}
                {entry && entry.stage === "issued" ? (
                  <Button disabled={!writable || running} onClick={() => void deliver(entry.ref)}>
                    {busy === entry.ref ? C.panel.business.delivering : C.panel.business.deliver}
                  </Button>
                ) : null}
                {entry ? (
                  <Link href={CREDENTIALS_PATHS.vouched} className={buttonClass("secondary")}>
                    {C.panel.business.list}
                  </Link>
                ) : null}
              </div>
              {entry && entry.stage === "issued" ? <p className="mt-2 max-w-text text-step--1 text-muted">{C.panel.business.deliverNote}</p> : null}
            </li>
          );
        })}
      </ul>
      <ActLine id={`${id}-error`} text={error} />
      <ActLine id={`${id}-done`} text={done} kind="done" />
    </div>
  );
}

// ---- Vouching ------------------------------------------------------------------------------------

/** The identifiers the vouching page's address names after "#": conversation, request and the credential replaced. */
export function vouchTarget(get: (key: string) => string | null): { id: LocalId; request: string; replaces: LocalId | null } | null {
  const id = parseLocalId(get("id"));
  const request = get("request");
  const replacesText = get("replaces");
  const replaces = replacesText === null ? null : parseLocalId(replacesText);
  if (!id.ok || request === null || !/^[A-Za-z0-9_-]{1,64}$/.test(request) || (replaces !== null && !replaces.ok)) return null;
  return { id: id.value, request, replaces: replaces === null ? null : replaces.ok ? replaces.value : null };
}

type FormValues = { readonly expires: string; readonly fields: Readonly<Record<string, string>> };

const emptyValues = (kind: CredentialKind, prefill: CredentialFacts | null): FormValues => ({
  expires: prefill?.expires ?? "",
  fields: Object.fromEntries(CREDENTIAL_FIELDS[kind].map((f) => [f.name, prefill?.fields[f.name] ?? ""])),
});

/** The vouching page: reads the request and every refusal, then the form, the review and the result. */
export function VouchPage({ target }: { target: { id: LocalId; request: string; replaces: LocalId | null } | null }) {
  const model = useCredentials();
  const [room, setRoom] = useState<Room | null>(null);
  useEffect(() => {
    if (!target) return;
    let live = true;
    void model.room(target.id, target.request, target.replaces).then((r) => {
      if (live) setRoom(r);
    });
    return () => {
      live = false;
    };
    // Read once per address: the page is keyed by it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <VouchView target={target} room={target ? room : { ok: false, reason: "no_request" }} model={model} />;
}

export function VouchView({
  target,
  room,
  model,
  start = "form",
  values: given,
}: {
  target: { id: LocalId; request: string; replaces: LocalId | null } | null;
  room: Room | null;
  model: CredentialsModel;
  start?: "form" | "review";
  values?: FormValues;
}) {
  const back = target ? threadHref(target.id) : CREDENTIALS_PATHS.vouched;
  return (
    <div className="page py-8 lg:py-12">
      <section aria-labelledby="vouch-title" className="max-w-3xl">
        <Link href={back} className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary">
          <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} />
          {C.vouch.back}
        </Link>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <StepHeading id="vouch-title">{C.vouch.heading}</StepHeading>
          {model.sample ? <SampleTag label={C.sample} /> : null}
        </div>
        <div className="mt-6">
          <Notices model={model} />
        </div>
        {room === null ? (
          <p className="mt-6 text-muted">{C.reading}</p>
        ) : !room.ok ? (
          <div className="mt-6">
            <Banner kind={room.reason === "not_live" ? "info" : "warning"} title={said(C.vouch.refusals, room.reason)} />
          </div>
        ) : target ? (
          <VouchForm key={room.request.id} target={target} room={room} model={model} start={start} given={given} />
        ) : null}
      </section>
      <Privacy />
    </div>
  );
}

function VouchForm({
  target,
  room,
  model,
  start,
  given,
}: {
  target: { id: LocalId; request: string; replaces: LocalId | null };
  room: Extract<Room, { ok: true }>;
  model: CredentialsModel;
  start: "form" | "review";
  given?: FormValues;
}) {
  const id = useId();
  const shown = useShownName(room.them.name, room.them.address);
  const name = shownText(shown);
  const kind = room.request.kind;
  const [values, setValues] = useState<FormValues>(given ?? emptyValues(kind, room.prefill));
  const [step, setStep] = useState<"form" | "review" | "done">(start);
  const [problems, setProblems] = useState<readonly Problem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ ref: LocalId; outcome: string } | null>(null);
  const [delivered, setDelivered] = useState<string | null>(null);
  const writable = canWrite(model);
  const running = busy || model.stage !== "idle";
  const problemOf = (field: string) => problems.find((p) => p.field === field)?.message;
  const facts: CredentialFacts = { kind, expires: values.expires.trim(), fields: values.fields };

  function review(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setProblems([]);
    setStep("review");
  }

  async function sign() {
    if (!writable || running) return;
    setBusy(true);
    setError(null);
    try {
      const r = await model.vouch(target.id, target.request, { expires: values.expires, fields: values.fields }, target.replaces);
      if (!r.ok) {
        if (r.problems) {
          setProblems(r.problems);
          setStep("form");
        }
        setError(said(C.vouch.refusals, r.reason));
        return;
      }
      const o = r.outcome;
      setResult({ ref: r.ref, outcome: o.kind === "refused" ? o.reason : o.kind });
      setStep("done");
    } finally {
      setBusy(false);
    }
  }

  async function deliver(ref: LocalId) {
    setBusy(true);
    setError(null);
    try {
      const r = await model.deliver(ref);
      if (!r.ok) setError(said(C.vouched.refusals, r.reason));
      else if (r.delivery.ok && r.delivery.outcome.kind === "on_chain") setDelivered(C.vouch.sent);
      else setError(r.delivery.ok ? said(C.vouched.outcome, r.delivery.outcome.kind) : said(C.vouched.refusals, r.delivery.reason));
    } finally {
      setBusy(false);
    }
  }

  const set = (field: string, value: string) => setValues((v) => ({ ...v, fields: { ...v.fields, [field]: value } }));

  return (
    <div className="mt-6">
      <p className="max-w-lead text-step-1 text-muted">{C.vouch.lead(name, kindLabel(kind))}</p>
      {room.request.note ? (
        <p className="mt-3 max-w-text text-step--1 text-muted">
          {C.vouch.theirNote}: <span className="whitespace-pre-wrap break-words text-text">{room.request.note}</span>
        </p>
      ) : null}
      {target.replaces ? <p className="mt-3 max-w-text text-step--1 text-muted">{C.vouch.replacing}</p> : null}

      {step === "form" ? (
        <form onSubmit={review} className="mt-6 grid gap-5" noValidate>
          {CREDENTIAL_FIELDS[kind].map((f) => (
            <FieldInput key={f.name} id={`${id}-${f.name}`} field={f} value={values.fields[f.name] ?? ""} error={problemOf(`fields.${f.name}`)} onChange={(v) => set(f.name, v)} />
          ))}
          <TextField
            id={`${id}-expires`}
            label={C.vouch.expires}
            hint={C.vouch.expiresHint}
            value={values.expires}
            onChange={(e) => setValues((v) => ({ ...v, expires: e.target.value }))}
            inputMode="numeric"
            autoComplete="off"
            error={problemOf("expires")}
          />
          <div>
            <Button type="submit">{C.vouch.review}</Button>
          </div>
          <ActLine id={`${id}-error`} text={error} />
        </form>
      ) : step === "review" ? (
        <div className="mt-6 grid gap-6">
          <div className="rounded-md border border-line bg-surface p-5">
            <h2 className="flex flex-wrap items-center gap-3 font-semibold">
              {C.vouch.theyGet}
              <VisibilityTag kind="private" label={name} />
            </h2>
            <FactsList facts={facts} />
          </div>
          <div className="rounded-md border border-line bg-surface p-5">
            <h2 className="flex flex-wrap items-center gap-3 font-semibold">
              {C.vouch.publicHeading}
              <VisibilityTag kind="public" label={C.vouch.publicTag} />
            </h2>
            <p className="mt-2 max-w-text text-step--1 text-muted">{C.vouch.publicText}</p>
          </div>
          <div className="grid gap-2">
            <h2 className="font-semibold">{C.vouch.reviewHeading}</h2>
            <p className="max-w-text text-text">{C.vouch.standBehind}</p>
            <p className="max-w-text text-step--1 text-muted">{C.vouch.approvals}</p>
            <p className="max-w-text text-step--1 text-muted">{C.vouch.kept}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!writable || running} onClick={() => void sign()}>
              {busy ? C.vouch.signing : C.vouch.sign}
            </Button>
            <Button variant="secondary" disabled={running} onClick={() => setStep("form")}>
              {C.vouch.edit}
            </Button>
          </div>
          <ActLine id={`${id}-error`} text={error} />
        </div>
      ) : result ? (
        <div className="mt-6 grid gap-4">
          <p role="status" className="max-w-text font-medium text-text">
            {C.vouch.outcome[result.outcome] ?? said(C.vouched.refusals, result.outcome)}
          </p>
          <div className="flex flex-wrap gap-2">
            {result.outcome === "on_chain" && delivered === null ? (
              <Button disabled={!writable || running} onClick={() => void deliver(result.ref)}>
                {busy ? C.panel.business.delivering : C.panel.business.deliver}
              </Button>
            ) : null}
            <Link href={CREDENTIALS_PATHS.vouched} className={buttonClass("secondary")}>
              {C.vouch.toList}
            </Link>
          </div>
          {result.outcome === "on_chain" && delivered === null ? <p className="max-w-text text-step--1 text-muted">{C.panel.business.deliverNote}</p> : null}
          <ActLine id={`${id}-done`} text={delivered} kind="done" />
          <ActLine id={`${id}-error`} text={error} />
        </div>
      ) : null}
    </div>
  );
}

function FieldInput({ id, field, value, error, onChange }: { id: string; field: CredentialField; value: string; error?: string; onChange: (v: string) => void }) {
  const spec = field.spec;
  const label = spec.required ? field.label : `${field.label} (optional)`;
  if (spec.type === "choice") {
    const options = field.name === "level" ? SKILL_LEVELS.map((k) => ({ key: k, label: LEVEL_LABELS[k] })) : spec.choices.map((k) => ({ key: k, label: JOB_KINDS.byKey(k)?.label ?? k }));
    return (
      <SelectField id={id} label={label} value={value} onChange={(e) => onChange(e.target.value)} error={error}>
        <option value="">{C.vouch.choose}</option>
        {options.map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
      </SelectField>
    );
  }
  if (spec.type === "block") {
    return (
      <div>
        <label htmlFor={id} className="block font-semibold text-text">
          {label}
        </label>
        <textarea
          id={id}
          rows={4}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger"
        />
        {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
      </div>
    );
  }
  return (
    <TextField
      id={id}
      label={label}
      hint={spec.type === "month" ? C.vouch.monthHint : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      inputMode={spec.type === "month" ? "numeric" : undefined}
      autoComplete="off"
      error={error}
    />
  );
}

// ---- Credentials you vouched ----------------------------------------------------------------------

export function VouchedPage() {
  const model = useCredentials();
  const [rows, setRows] = useState<VouchedRow[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await model.rows();
    if (r.ok) {
      setRows(r.rows);
      setFailure(null);
    } else setFailure(r.reason);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    void model.settle().then(load);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <VouchedView rows={rows} failure={failure} model={model} reload={load} />;
}

export function VouchedView({ rows, failure, model, reload, confirming }: { rows: readonly VouchedRow[] | null; failure: string | null; model: CredentialsModel; reload?: () => Promise<void>; confirming?: { ref: LocalId; why: RevokeReason } }) {
  return (
    <div className="page py-8 lg:py-12">
      <section aria-labelledby="vouched-title" className="max-w-3xl">
        <div className="flex flex-wrap items-center gap-3">
          <StepHeading id="vouched-title">{C.vouched.heading}</StepHeading>
          {model.sample ? <SampleTag label={C.sample} /> : null}
        </div>
        <p className="mt-4 max-w-lead text-step-1 text-muted">{C.vouched.lead}</p>
        <Link href={HELD_PATHS.check} className="mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
          {HELD.mine.checkLink}
        </Link>
        <div className="mt-6">
          <Notices model={model} />
        </div>
        {failure ? (
          <div className="mt-6">
            <Banner kind="error" title={C.damaged} />
          </div>
        ) : rows === null ? (
          <p className="mt-6 text-muted">{C.reading}</p>
        ) : rows.length === 0 ? (
          <div className="mt-6">
            <EmptyState title={C.vouched.empty} line={C.vouched.emptyLine} />
          </div>
        ) : (
          <ul aria-label={C.vouched.heading} className="mt-6 grid gap-4">
            {rows.map((row) => (
              <VouchedItem
                key={row.entry.ref}
                row={row}
                model={model}
                reload={reload}
                confirming={confirming?.ref === row.entry.ref ? confirming.why : null}
                answeredAgain={rows.some((r) => r !== row && r.entry.conversationId === row.entry.conversationId && r.entry.request === row.entry.request && r.entry.createdAt > row.entry.createdAt)}
              />
            ))}
          </ul>
        )}
      </section>
      <Privacy />
    </div>
  );
}

function VouchedItem({
  row,
  model,
  reload,
  confirming: startConfirming,
  answeredAgain,
}: {
  row: VouchedRow;
  model: CredentialsModel;
  reload?: () => Promise<void>;
  confirming: RevokeReason | null;
  /** A newer credential answers the same request: this one was replaced by it. */
  answeredAgain: boolean;
}) {
  const id = useId();
  const [confirming, setConfirming] = useState<RevokeReason | null>(startConfirming);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const writable = canWrite(model);
  const running = busy !== null || model.stage !== "idle";
  const { entry, chain, send, delivery } = row;
  const shown = useShownName(row.theirName ?? "", entry.subject);
  const state = chain.state;
  const statusLabel = C.vouched.status[state];

  async function act(key: string, fn: () => Promise<{ ok: true; text: string } | { ok: false; reason: string }>) {
    setBusy(key);
    setError(null);
    setDone(null);
    try {
      const r = await fn();
      if (r.ok) setDone(r.text);
      else setError(said(C.vouched.refusals, r.reason));
      setConfirming(null);
      await reload?.();
    } finally {
      setBusy(null);
    }
  }

  const fromOutcome = (o: { kind: string; reason?: string; problem?: string }) =>
    o.kind === "refused" ? { ok: false as const, reason: o.reason ?? "" } : o.kind === "on_chain" ? { ok: true as const, text: C.vouched.outcome.on_chain as string } : { ok: false as const, reason: o.kind === "maybe" ? "maybe" : (o.problem ?? "") };

  const sendWords = send ? (send.status === "asking" ? C.vouched.send.asking : send.problem === "uncertain" ? C.vouched.send.uncertain : C.vouched.send.failed) : null;
  // A saved entry can always be tried again or given up, unless Shield was asked for it less than
  // WAIT_MS ago and its answer is not known here yet (the service refuses then too).
  const stopped = model.stage === "idle" && (send === null || send.status !== "asking" || Date.now() - send.at >= WAIT_MS);
  const mayDeliver = entry.seed !== null && (entry.stage === "issued" || (entry.stage === "delivered" && delivery === "lost"));

  return (
    <li className="rounded-md border border-line bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold [overflow-wrap:anywhere]">{row.theirName ? C.vouched.for(shownText(shown)) : C.vouched.unnamed}</p>
          <p className="mt-1 text-step--1 text-muted">
            {C.vouched.stage[entry.stage]}
            {entry.stage === "issued" || delivery === "on_its_way" || delivery === "lost" ? ` ${C.vouched.delivery[delivery]}` : ""}
          </p>
        </div>
        {state === "not_live" ? <StateTag label={statusLabel} /> : state === "active" ? <StatusTag label={statusLabel} /> : <Chip>{statusLabel}</Chip>}
      </div>
      {row.facts ? <FactsList facts={row.facts} /> : null}
      {chain.state === "active" || chain.state === "replaced" || chain.state === "withdrawn" ? (
        <p className="mt-3 text-step--1 text-muted">
          {C.vouched.issuedAt(chain.issuedAt)}
          {chain.state !== "active" ? ` · ${C.vouched.changedAt(chain.changedAt)}` : ""}
          {chain.nameHeld === "not_held" ? ` · ${C.vouched.nameNotHeld}` : ""}
        </p>
      ) : chain.state === "not_on_chain" ? (
        <p className="mt-3 text-step--1 text-muted">{C.vouched.notOnChain}</p>
      ) : null}
      {sendWords ? <p className="mt-2 text-step--1 font-medium text-text">{sendWords}</p> : null}

      {confirming ? (
        <div className="mt-4 rounded-md border border-line-strong p-4" role="group" aria-labelledby={`${id}-confirm`}>
          <p id={`${id}-confirm`} className="font-semibold">
            {C.vouched.revoke[confirming].title}
          </p>
          <p className="mt-1 max-w-text text-step--1 text-muted">{C.vouched.revoke[confirming].text}</p>
          <p className="mt-2 max-w-text text-step--1 text-muted">{C.vouched.revoke.approval}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              disabled={!writable || running}
              onClick={() =>
                void act("revoke", async () => {
                  const r = await model.revoke(entry.ref, confirming);
                  const o = fromOutcome(r as { kind: string; reason?: string; problem?: string });
                  if (o.ok && confirming === "replaced") model.go(vouchHref(entry.conversationId, entry.request, entry.ref));
                  return o.ok ? o : { ok: false, reason: o.reason === "maybe" ? "maybe" : o.reason };
                })
              }
            >
              {busy === "revoke" ? C.vouched.revoke.busy : C.vouched.revoke[confirming].yes}
            </Button>
            <Button variant="secondary" disabled={running} onClick={() => setConfirming(null)}>
              {C.vouched.revoke.no}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {entry.stage === "saved" && stopped ? (
            <>
              <Button variant="secondary" disabled={!writable || running} onClick={() => void act("retry", async () => fromOutcome((await model.sendIssue(entry.ref)) as { kind: string }))}>
                {C.vouched.tryAgain}
              </Button>
              <Button
                variant="quiet"
                disabled={running}
                onClick={() =>
                  void act("giveup", async () => {
                    const r = await model.giveUp(entry.ref);
                    return r.ok ? { ok: true, text: (r.kept ? C.vouched.outcome.found : C.vouched.outcome.given_up) as string } : r;
                  })
                }
              >
                {C.vouched.giveUp}
              </Button>
            </>
          ) : null}
          {mayDeliver ? (
            <Button
              disabled={!writable || running}
              onClick={() =>
                void act("deliver", async () => {
                  const r = await model.deliver(entry.ref);
                  if (!r.ok) return r;
                  if (r.delivery.ok && r.delivery.outcome.kind === "on_chain") return { ok: true, text: C.vouched.outcome.delivered as string };
                  return { ok: false, reason: r.delivery.ok ? r.delivery.outcome.kind : r.delivery.reason };
                })
              }
            >
              {entry.stage === "delivered" ? C.vouched.deliverAgain : C.vouched.deliver}
            </Button>
          ) : null}
          {state === "active" ? (
            <>
              <Button variant="secondary" disabled={!writable || running} onClick={() => setConfirming("replaced")}>
                {C.vouched.replace}
              </Button>
              <Button variant="secondary" disabled={!writable || running} onClick={() => setConfirming("withdrawn")}>
                {C.vouched.withdraw}
              </Button>
            </>
          ) : null}
          {state === "replaced" && !answeredAgain ? (
            <Link href={vouchHref(entry.conversationId, entry.request, entry.ref)} className={buttonClass("primary")}>
              {C.vouched.writeNew}
            </Link>
          ) : null}
          {state === "replaced" || state === "withdrawn" ? (
            <Button
              variant="quiet"
              disabled={running}
              onClick={() =>
                void act("clear", async () => {
                  const r = await model.clear(entry.ref);
                  return r.ok ? { ok: true, text: C.vouched.outcome.cleared as string } : r;
                })
              }
            >
              {C.vouched.clear}
            </Button>
          ) : null}
        </div>
      )}
      {entry.stage === "saved" && stopped ? <p className="mt-2 max-w-text text-step--1 text-muted">{C.vouched.tryAgainNote}</p> : null}
      <ActLine id={`${id}-error`} text={error} />
      <ActLine id={`${id}-done`} text={done} kind="done" />
    </li>
  );
}

export function Privacy() {
  return (
    <section aria-labelledby="credentials-privacy" className="mt-12 max-w-2xl border-t border-line pt-6">
      <h2 id="credentials-privacy" className="text-step-1 font-bold">
        {C.privacy.heading}
      </h2>
      <ul className="mt-3 grid gap-2 text-step--1 text-muted">
        {C.privacy.items.map((item) => (
          <li key={item} className="max-w-text">
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}
