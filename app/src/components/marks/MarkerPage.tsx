"use client";

// "Check a business", the marker's page (business-mark.md, slice M6). It reads the marks program
// before it shows anything: the form, the records and ending a mark open only for an account the
// markers mapping holds and the admin has not retired; the admin's part only for the admin's
// account. Every check runs the marking rule (core's planMark) first, then the chain's reads; the
// record is kept on this device before Shield is asked; every write stops before signing while the
// marks program is not live, and then the page says what opens when it is.

import { MARK_MAX_DAYS } from "@kalux/chain";
import { MARK_REDIRECT_STATUSES, MAX_MARK_RESOLVERS, PRODUCT_NAME, markCheckCommands, markCheckSentences } from "@kalux/core";
import { type FormEvent, type ReactNode, useCallback, useId, useMemo, useState } from "react";
import { domainAsTyped } from "../../marks/ask";
import { type KeptView, type MarkForm, MARK_DAYS_OFFERED, type PlannedMark } from "../../marks/marker";
import { EmptyState } from "../app/EmptyState";
import { Banner, CheckField, SelectField, TextField } from "../app/Field";
import { StepHeading } from "../app/StepFrame";
import { Button } from "../ui/Button";
import { SampleTag } from "../ui/Tag";
import { useUntil } from "../when/When";
import { MARKER, RUN_SECOND, adminRefusalLine, keptLine, markerRefusalLine, unmarkRefusalLine } from "./marker_copy";
import { type ActResult, type MarkerModel, useMarker } from "./marker_model";

const TEXTAREA =
  "mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger disabled:opacity-45";
const when = (at: number) => new Date(at).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

function Sample({ model }: { model: MarkerModel }) {
  return model.sample ? <SampleTag label={MARKER.sample} /> : null;
}

function SectionHeading({ id, children, model, level = 2 }: { id: string; children: string; model: MarkerModel; level?: 2 | 3 }) {
  const H = level === 2 ? "h2" : "h3";
  return (
    <div className="flex flex-wrap items-center gap-3">
      <H id={id} className={level === 2 ? "text-step-2 font-bold" : "text-step-1 font-bold"}>
        {children}
      </H>
      <Sample model={model} />
    </div>
  );
}

function Result({ result }: { result: ActResult | null }) {
  if (!result) return null;
  return (
    <div className="mt-4">
      <Banner kind={result.ok ? "success" : "error"} title={result.line}>
        {result.lines && result.lines.length > 0 ? (
          <ul className="grid list-disc gap-1 pl-5">
            {result.lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : null}
      </Banner>
    </div>
  );
}

function TextArea({ id, label, hint, value, onChange, rows = 3 }: { id: string; label: string; hint?: string; value: string; onChange: (v: string) => void; rows?: number }) {
  return (
    <div>
      <label htmlFor={id} className="block font-semibold text-text">
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 max-w-text text-step--1 text-muted">
          {hint}
        </p>
      ) : null}
      <textarea
        id={id}
        rows={rows}
        value={value}
        spellCheck={false}
        autoCapitalize="none"
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={`${TEXTAREA} font-mono text-step--1`}
      />
    </div>
  );
}

/** "Check a business": the role, then what the role may do. */
export function MarkerPage() {
  const model = useMarker();
  return (
    <div className="page py-8 lg:py-12">
      <section aria-labelledby="marker-title" className="max-w-3xl [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-3">
          <StepHeading id="marker-title">{MARKER.heading}</StepHeading>
          <Sample model={model} />
        </div>
        <p className="mt-4 max-w-lead text-step-1 text-muted">{MARKER.lead(PRODUCT_NAME)}</p>
        <Role model={model} />
      </section>
    </div>
  );
}

function Role({ model }: { model: MarkerModel }) {
  const R = MARKER.role;
  const role = model.role;
  if (!model.marksLive || role?.kind === "not_live")
    return (
      <div className="mt-6">
        <EmptyState title={R.notLiveTitle} line={R.notLive} tag={MARKER.beingBuilt} />
      </div>
    );
  if (role === undefined) return <p className="mt-6 text-muted">{R.reading}</p>;
  if (role.kind === "no_wallet")
    return (
      <div className="mt-6">
        <Banner kind="info" title={R.noWallet} />
      </div>
    );
  if (role.kind === "failed")
    return (
      <div className="mt-6">
        <Banner kind="error" title={R.failed} />
        <Button variant="secondary" className="mt-3" onClick={() => void model.refresh()}>
          {R.readAgain}
        </Button>
      </div>
    );
  if (!role.trusted && !role.admin) {
    if (role.entry !== null)
      // A retired marker keeps its records on this device for the hand-over; nothing is made or ended here.
      return (
        <>
          <div className="mt-6">
            <EmptyState title={R.retiredTitle} line={R.retired(role.entry.voidFrom)} />
            <p className="mt-4 max-w-text text-muted">{R.retiredRecords}</p>
          </div>
          <Kept model={model} />
        </>
      );
    return (
      <div className="mt-6">
        <EmptyState title={R.notMarkerTitle} line={R.notMarker(role.account)} />
      </div>
    );
  }
  return (
    <>
      <div className="mt-6">
        <Banner kind="info" title={role.trusted ? (role.admin ? R.youAreAdminAndMarker : R.youAre(role.account)) : R.youAreAdmin} />
      </div>
      {role.trusted ? (
        <>
          <CheckForm model={model} />
          <Kept model={model} />
          <EndByName model={model} />
        </>
      ) : null}
      {role.admin ? <AdminPart model={model} /> : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------

export type FormState = {
  token: string;
  domain: string;
  file: boolean;
  dns: boolean;
  own: boolean;
  register: boolean;
  fileStatus: string;
  wwwStatus: string;
  fileText: string;
  resolvers: string[];
  answers: string[];
  registerText: string;
  contact: string;
  notes: string;
  days: string;
  renew: boolean;
};

export const EMPTY_FORM: FormState = {
  token: "",
  domain: "",
  file: true,
  dns: false,
  own: false,
  register: false,
  fileStatus: "200",
  wwwStatus: "200",
  fileText: "",
  resolvers: Array<string>(MAX_MARK_RESOLVERS).fill(""),
  answers: Array<string>(MAX_MARK_RESOLVERS).fill(""),
  registerText: "",
  contact: "",
  notes: "",
  days: String(MARK_DAYS_OFFERED),
  renew: false,
};

const wholeOr = (s: string, fallback: number) => (/^[0-9]{1,4}$/.test(s.trim()) ? Number(s.trim()) : fallback);

/** The form as the logic takes it. A days value that is not a whole number reads as 0, which the logic refuses. */
export function formOf(s: FormState): MarkForm {
  return {
    token: s.token,
    domain: s.domain,
    checks: { file: s.file, dns: s.dns, official: s.own, register: s.register },
    days: wholeOr(s.days, 0),
    fileStatus: wholeOr(s.fileStatus, 0),
    wwwStatus: wholeOr(s.wwwStatus, 0),
    fileText: s.fileText,
    dns: s.resolvers.map((resolver, i) => ({ resolver, text: s.answers[i] ?? "" })),
    register: s.register ? s.registerText : "",
    contact: s.contact,
    notes: s.notes,
    renew: s.renew,
  };
}

function CheckForm({ model }: { model: MarkerModel }) {
  const id = useId();
  const F = MARKER.form;
  const [s, setS] = useState<FormState>(EMPTY_FORM);
  const [planned, setPlanned] = useState<PlannedMark | null>(null);
  const [result, setResult] = useState<ActResult | null>(null);
  const [checking, setChecking] = useState(false);
  // The renewal box shows once a check found this marker's own mark standing, or once ticked.
  const [renewOffered, setRenewOffered] = useState(false);
  const set = useCallback(<K extends keyof FormState>(key: K, value: FormState[K]) => {
    setS((now) => ({ ...now, [key]: value }));
    setPlanned(null);
  }, []);
  const setRow = (key: "resolvers" | "answers", i: number, value: string) => set(key, s[key].map((v, j) => (j === i ? value : v)));
  const commands = useMemo(() => markCheckCommands(domainAsTyped(s.domain)), [s.domain]);
  const check = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      setResult(null);
      setChecking(true);
      try {
        const p = await model.planMark(formOf(s));
        if (p.ok) setPlanned(p.plan);
        else {
          setPlanned(null);
          if (p.refusal.reason === "already_made") setRenewOffered(true);
          const r = markerRefusalLine(p.refusal);
          setResult({ ok: false, line: r.title, lines: r.lines });
        }
      } finally {
        setChecking(false);
      }
    },
    [model, s],
  );
  const make = useCallback(async () => {
    setResult(null);
    const done = await (planned?.awaitingReserve ? model.keepRecord(formOf(s)) : model.makeMark(formOf(s)));
    setResult(done);
    // After any answer the plan goes: a mark that may still land is never offered again from the same plan.
    setPlanned(null);
    if (done.ok) {
      setS(EMPTY_FORM);
      setRenewOffered(false);
    }
  }, [model, s, planned]);
  const redirect = s.fileStatus !== "200";
  return (
    <section aria-labelledby={`${id}-title`} className="mt-10">
      <SectionHeading id={`${id}-title`} model={model}>
        {F.heading}
      </SectionHeading>
      <p className="mt-2 max-w-text text-muted">{F.lead}</p>
      <form className="mt-6 grid gap-6" onSubmit={(e) => void check(e)} noValidate>
        <TextArea id={`${id}-token`} label={F.token} hint={F.tokenHint} value={s.token} rows={2} onChange={(v) => set("token", v)} />
        <TextField
          id={`${id}-domain`}
          label={F.domain}
          hint={F.domainHint}
          value={s.domain}
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => set("domain", e.target.value)}
        />
        {commands ? (
          <div className="rounded-md border border-line-strong bg-surface p-5">
            <h3 className="font-semibold">{F.commands}</h3>
            <p className="mt-1 text-step--1 text-muted">{F.commandsLead}</p>
            <pre className="mt-3 overflow-x-auto whitespace-pre-wrap break-all rounded-sm border border-line bg-bg p-3 text-step--1">
              <code>{[commands.file, commands.fileWww, commands.dns].join("\n")}</code>
            </pre>
            <p className="mt-2 text-step--1 text-muted">{RUN_SECOND}</p>
          </div>
        ) : null}
        <fieldset className="grid gap-4">
          <legend className="font-semibold text-text">{F.checksLegend}</legend>
          <CheckField id={`${id}-file`} label={F.checkFile} hint={F.checkFileHint} checked={s.file} onChange={(e) => set("file", e.target.checked)} />
          <CheckField id={`${id}-dns`} label={F.checkDns} hint={F.checkDnsHint} checked={s.dns} onChange={(e) => set("dns", e.target.checked)} />
          <CheckField id={`${id}-own`} label={F.checkOwn} hint={F.checkOwnHint} checked={s.own} onChange={(e) => set("own", e.target.checked)} />
          <CheckField id={`${id}-register`} label={F.checkRegister} hint={F.checkRegisterHint} checked={s.register} onChange={(e) => set("register", e.target.checked)} />
        </fieldset>
        {s.file ? (
          <fieldset className="grid gap-4 rounded-md border border-line p-4 sm:p-5">
            <legend className="px-1 font-semibold text-text">{F.fileHeading}</legend>
            <SelectField id={`${id}-status`} label={F.fileStatus} value={s.fileStatus} onChange={(e) => set("fileStatus", e.target.value)}>
              <option value="200">{F.fileStatus200}</option>
              {MARK_REDIRECT_STATUSES.map((st) => (
                <option key={st} value={String(st)}>
                  {F.fileStatusRedirect(st)}
                </option>
              ))}
            </SelectField>
            {redirect ? (
              <TextField id={`${id}-www`} label={F.wwwStatus} value={s.wwwStatus} inputMode="numeric" autoComplete="off" onChange={(e) => set("wwwStatus", e.target.value)} />
            ) : null}
            <TextArea id={`${id}-filetext`} label={F.fileText} hint={F.fileTextHint} value={s.fileText} rows={3} onChange={(v) => set("fileText", v)} />
          </fieldset>
        ) : null}
        {s.dns ? (
          <fieldset className="grid gap-4 rounded-md border border-line p-4 sm:p-5">
            <legend className="px-1 font-semibold text-text">{F.dnsHeading}</legend>
            <p className="text-step--1 text-muted">{F.dnsLead}</p>
            {s.resolvers.map((r, i) => (
              <div key={i} className="grid gap-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
                <TextField id={`${id}-resolver-${i}`} label={F.resolver(i + 1)} value={r} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => setRow("resolvers", i, e.target.value)} />
                <TextArea id={`${id}-answer-${i}`} label={F.resolverText(i + 1)} value={s.answers[i] ?? ""} rows={2} onChange={(v) => setRow("answers", i, v)} />
              </div>
            ))}
          </fieldset>
        ) : null}
        {s.register ? <TextArea id={`${id}-registertext`} label={F.register} value={s.registerText} rows={3} onChange={(v) => set("registerText", v)} /> : null}
        <TextArea id={`${id}-contact`} label={F.contact} hint={F.contactHint} value={s.contact} rows={2} onChange={(v) => set("contact", v)} />
        <TextArea id={`${id}-notes`} label={F.notes} hint={F.notesHint} value={s.notes} rows={2} onChange={(v) => set("notes", v)} />
        <TextField id={`${id}-days`} label={F.days} hint={F.daysHint(MARK_MAX_DAYS)} value={s.days} inputMode="numeric" autoComplete="off" className="max-w-xs" onChange={(e) => set("days", e.target.value)} />
        {renewOffered || s.renew ? <CheckField id={`${id}-renew`} label={F.renew} hint={F.renewHint} checked={s.renew} onChange={(e) => set("renew", e.target.checked)} /> : null}
        <div>
          <Button type="submit" variant="secondary" disabled={checking || model.busy} aria-disabled={checking || model.busy}>
            {checking ? F.checking : F.check}
          </Button>
        </div>
      </form>
      {planned ? <PlanSummary model={model} plan={planned} onMake={() => void make()} /> : null}
      <Result result={result} />
    </section>
  );
}

export function PlanSummary({ model, plan, onMake }: { model: MarkerModel; plan: PlannedMark; onMake: () => void }) {
  const P = MARKER.plan;
  const until = useUntil(plan.expiresAt - plan.height);
  const sentences = markCheckSentences(plan.checks, plan.domain) ?? [];
  const me = model.role?.kind === "read" ? model.role.account : null;
  return (
    <div className="mt-8 rounded-md border border-line-strong bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-step-1 font-bold">{P.heading}</h3>
        <Sample model={model} />
      </div>
      <dl className="mt-4 grid gap-x-6 gap-y-2 text-step--1 sm:grid-cols-[max-content_minmax(0,1fr)]">
        <dt className="text-muted">{P.name}</dt>
        <dd className="font-semibold">{plan.name}</dd>
        <dt className="text-muted">{P.account}</dt>
        <dd className="break-all font-mono">{plan.account}</dd>
        <dt className="text-muted">{P.domain}</dt>
        <dd className="break-all">{plan.domain}</dd>
        <dt className="text-muted">{P.ends}</dt>
        <dd>{P.endsAt(plan.expiresAt, plan.days, until)}</dd>
      </dl>
      <h4 className="mt-4 font-semibold">{P.checked}</h4>
      <ul className="mt-2 grid list-disc gap-1 pl-5 text-step--1">
        {sentences.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {plan.replaces ? <p className="mt-4 text-step--1">{P.replaces(plan.replaces.by, plan.replaces.by === me)}</p> : null}
      {plan.awaitingReserve ? <p className="mt-4 text-step--1">{P.awaitingReserve}</p> : plan.keptNotHeld ? <p className="mt-4 text-step--1">{P.keptNotHeld}</p> : null}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <h4 className="font-semibold">{P.publicTitle}</h4>
          <ul className="mt-2 grid list-disc gap-1 pl-5 text-step--1 text-muted">
            {P.publicLines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="font-semibold">{P.privateTitle}</h4>
          <ul className="mt-2 grid list-disc gap-1 pl-5 text-step--1 text-muted">
            {P.privateLines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      </div>
      <p className="mt-4 max-w-text text-step--1 text-muted">{P.doesNotMean}</p>
      {plan.awaitingReserve ? (
        <Button className="mt-4" disabled={model.busy} aria-disabled={model.busy} onClick={onMake}>
          {model.busy ? P.keeping : P.keep}
        </Button>
      ) : (
        <>
          {!model.connected ? <p className="mt-4 text-step--1 text-muted">{P.connect}</p> : null}
          <Button className="mt-4" disabled={model.busy || !model.connected} aria-disabled={model.busy || !model.connected} onClick={onMake}>
            {model.busy ? P.making : P.make}
          </Button>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The records kept
// ---------------------------------------------------------------------------

function Kept({ model }: { model: MarkerModel }) {
  const K = MARKER.kept;
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className="mt-12">
      <SectionHeading id={`${id}-title`} model={model}>
        {K.heading}
      </SectionHeading>
      <p className="mt-2 max-w-text text-muted">{K.lead}</p>
      {model.kept === undefined ? (
        <p className="mt-4 text-muted">{K.reading}</p>
      ) : model.kept === null ? (
        <div className="mt-4">
          <Banner kind="error" title={K.damaged} />
        </div>
      ) : model.kept.length === 0 ? (
        <p className="mt-4 text-muted">{K.none}</p>
      ) : (
        <ul aria-label={K.heading} className="mt-4 grid gap-4">
          {model.kept.map((v) => (
            <KeptItem key={String(v.entry.commitment)} view={v} model={model} />
          ))}
        </ul>
      )}
    </section>
  );
}

function KeptItem({ view, model }: { view: KeptView; model: MarkerModel }) {
  const K = MARKER.kept;
  const E = MARKER.end;
  const { record } = view.entry;
  const [confirming, setConfirming] = useState(false);
  const [making, setMaking] = useState(false);
  const [result, setResult] = useState<ActResult | null>(null);
  const end = useCallback(async () => {
    setResult(await model.end(record.name));
    setConfirming(false);
  }, [model, record.name]);
  const makeKept = useCallback(async () => {
    setResult(await model.makeKept(view.entry));
    setMaking(false);
  }, [model, view.entry]);
  const remove = useCallback(async () => setResult(await model.remove(view.entry)), [model, view.entry]);
  return (
    <li className="rounded-md border border-line-strong bg-surface p-5">
      <div className="flex flex-wrap items-center gap-3">
        <p className="font-semibold">{K.made(record.name, record.domain)}</p>
        <Sample model={model} />
      </div>
      <p className="mt-1 text-step--1 text-muted">{K.keptAt(when(view.entry.at))}</p>
      <p className="mt-2 text-step--1">{keptLine(view.state)}</p>
      <p className="mt-2 text-step--1 text-muted">{K.commitment}</p>
      <p className="break-all font-mono text-step--1">{String(view.entry.commitment)}</p>
      {!view.canRemove && view.state.kind !== "failed" && view.state.kind !== "not_live" ? <p className="mt-2 text-step--1 text-muted">{K.keepFor}</p> : null}
      <div className="mt-3 flex flex-wrap gap-3">
        {view.canMake && !making ? (
          <Button variant="secondary" disabled={model.busy} aria-disabled={model.busy} onClick={() => setMaking(true)}>
            {K.make(record.name)}
          </Button>
        ) : null}
        {view.canEnd && !confirming ? (
          <Button variant="secondary" disabled={model.busy} aria-disabled={model.busy} onClick={() => setConfirming(true)}>
            {K.end(record.name)}
          </Button>
        ) : null}
        {view.canRemove ? (
          <Button variant="quiet" disabled={model.busy} aria-disabled={model.busy} onClick={() => void remove()}>
            {K.remove(record.name)}
          </Button>
        ) : null}
      </div>
      {making ? (
        <div className="mt-3">
          <p className="max-w-text text-step--1">{K.makePublic}</p>
          <p className="mt-2 max-w-text text-step--1 text-muted">{MARKER.plan.doesNotMean}</p>
          {!model.connected ? <p className="mt-2 text-step--1 text-muted">{MARKER.plan.connect}</p> : null}
          <div className="mt-3 flex flex-wrap gap-3">
            <Button disabled={model.busy || !model.connected} aria-disabled={model.busy || !model.connected} onClick={() => void makeKept()}>
              {model.busy ? MARKER.plan.making : K.make(record.name)}
            </Button>
            <Button variant="quiet" onClick={() => setMaking(false)}>
              {MARKER.cancel}
            </Button>
          </div>
        </div>
      ) : null}
      {confirming ? (
        <div className="mt-3">
          <p className="max-w-text text-step--1">{E.public}</p>
          {!model.connected ? <p className="mt-2 text-step--1 text-muted">{MARKER.plan.connect}</p> : null}
          <div className="mt-3 flex flex-wrap gap-3">
            <Button disabled={model.busy || !model.connected} aria-disabled={model.busy || !model.connected} onClick={() => void end()}>
              {model.busy ? E.ending : E.confirm(record.name)}
            </Button>
            <Button variant="quiet" onClick={() => setConfirming(false)}>
              {MARKER.cancel}
            </Button>
          </div>
        </div>
      ) : null}
      <Result result={result} />
    </li>
  );
}

// ---------------------------------------------------------------------------
// Ending a mark by name
// ---------------------------------------------------------------------------

function EndByName({ model }: { model: MarkerModel }) {
  const E = MARKER.end;
  const id = useId();
  const [name, setName] = useState("");
  const [planned, setPlanned] = useState<Awaited<ReturnType<MarkerModel["planEnd"]>> | null>(null);
  const [result, setResult] = useState<ActResult | null>(null);
  const me = model.role?.kind === "read" ? model.role.account : null;
  const look = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      setResult(null);
      const p = await model.planEnd(name);
      setPlanned(p.ok ? p : null);
      if (!p.ok) setResult({ ok: false, line: unmarkRefusalLine(p.refusal) });
    },
    [model, name],
  );
  const end = useCallback(async () => {
    setResult(await model.end(name));
    setPlanned(null);
  }, [model, name]);
  return (
    <section aria-labelledby={`${id}-title`} className="mt-12">
      <SectionHeading id={`${id}-title`} model={model}>
        {E.heading}
      </SectionHeading>
      <p className="mt-2 max-w-text text-muted">{E.lead}</p>
      <form className="mt-4 grid gap-4" onSubmit={(e) => void look(e)} noValidate>
        <TextField
          id={`${id}-name`}
          label={E.name}
          value={name}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="max-w-md"
          onChange={(e) => {
            setName(e.target.value);
            setPlanned(null);
          }}
        />
        <div>
          <Button type="submit" variant="secondary" disabled={model.busy} aria-disabled={model.busy}>
            {E.check}
          </Button>
        </div>
      </form>
      {planned?.ok ? (
        <Confirm model={model} line={E.summary(planned.plan.name, planned.plan.mark.by, planned.plan.mark.by === me)} extra={planned.plan.expired ? E.expired : null} note={E.public} label={E.confirm(planned.plan.name)} working={E.ending} onConfirm={() => void end()} />
      ) : null}
      <Result result={result} />
    </section>
  );
}

function Confirm({ model, line, extra, note, label, working, onConfirm }: { model: MarkerModel; line: string; extra?: string | null; note: string; label: string; working: string; onConfirm: () => void }) {
  return (
    <div className="mt-4 rounded-md border border-line-strong bg-surface p-5">
      <div className="flex flex-wrap items-center gap-3">
        <p className="break-words font-semibold">{line}</p>
        <Sample model={model} />
      </div>
      {extra ? <p className="mt-2 text-step--1">{extra}</p> : null}
      <p className="mt-2 max-w-text text-step--1 text-muted">{note}</p>
      {!model.connected ? <p className="mt-2 text-step--1 text-muted">{MARKER.plan.connect}</p> : null}
      <Button className="mt-4" disabled={model.busy || !model.connected} aria-disabled={model.busy || !model.connected} onClick={onConfirm}>
        {model.busy ? working : label}
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The admin's part
// ---------------------------------------------------------------------------

function AdminPart({ model }: { model: MarkerModel }) {
  const A = MARKER.admin;
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className="mt-12 border-t border-line pt-10">
      <SectionHeading id={`${id}-title`} model={model}>
        {A.heading}
      </SectionHeading>
      <p className="mt-2 max-w-text text-muted">{A.lead}</p>
      <AddMarker model={model} />
      <RetireMarker model={model} />
      <KeepName model={model} />
    </section>
  );
}

function AdminStep({
  model,
  heading,
  lead,
  children,
  onCheck,
  checkLabel,
  confirm,
  result,
}: {
  model: MarkerModel;
  heading: string;
  lead: string;
  children: ReactNode;
  onCheck: () => Promise<void>;
  checkLabel: string;
  confirm: ReactNode;
  result: ActResult | null;
}) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className="mt-8">
      <SectionHeading id={`${id}-title`} model={model} level={3}>
        {heading}
      </SectionHeading>
      <p className="mt-1 max-w-text text-step--1 text-muted">{lead}</p>
      <form
        className="mt-4 grid gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void onCheck();
        }}
      >
        {children}
        <div>
          <Button type="submit" variant="secondary" disabled={model.busy} aria-disabled={model.busy}>
            {checkLabel}
          </Button>
        </div>
      </form>
      {confirm}
      <Result result={result} />
    </section>
  );
}

function AddMarker({ model }: { model: MarkerModel }) {
  const A = MARKER.admin;
  const id = useId();
  const [typed, setTyped] = useState("");
  const [plan, setPlan] = useState<Awaited<ReturnType<MarkerModel["planAdd"]>> | null>(null);
  const [result, setResult] = useState<ActResult | null>(null);
  return (
    <AdminStep
      model={model}
      heading={A.addHeading}
      lead={A.addLead}
      checkLabel={A.addCheck}
      result={result}
      onCheck={async () => {
        setResult(null);
        const p = await model.planAdd(typed);
        setPlan(p.ok ? p : null);
        if (!p.ok) setResult({ ok: false, line: adminRefusalLine(p.refusal) });
      }}
      confirm={
        plan?.ok ? (
          <Confirm
            model={model}
            line={A.addSummary(plan.plan.marker, plan.plan.self)}
            note={A.note}
            label={A.addConfirm}
            working={A.working}
            onConfirm={() =>
              void model.add(typed).then((r) => {
                setResult(r);
                setPlan(null);
              })
            }
          />
        ) : null
      }
    >
      <TextField id={`${id}-account`} label={A.addField} value={typed} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => (setTyped(e.target.value), setPlan(null))} />
    </AdminStep>
  );
}

function RetireMarker({ model }: { model: MarkerModel }) {
  const A = MARKER.admin;
  const id = useId();
  const [typed, setTyped] = useState("");
  const [from, setFrom] = useState("");
  const [plan, setPlan] = useState<Awaited<ReturnType<MarkerModel["planRetire"]>> | null>(null);
  const [result, setResult] = useState<ActResult | null>(null);
  return (
    <AdminStep
      model={model}
      heading={A.retireHeading}
      lead={A.retireLead}
      checkLabel={A.retireCheck}
      result={result}
      onCheck={async () => {
        setResult(null);
        const p = await model.planRetire(typed, from);
        setPlan(p.ok ? p : null);
        if (!p.ok) setResult({ ok: false, line: adminRefusalLine(p.refusal) });
      }}
      confirm={
        plan?.ok ? (
          <Confirm
            model={model}
            line={A.retireSummary(plan.plan.marker, plan.plan.voidFrom, plan.plan.height)}
            note={A.note}
            label={A.retireConfirm}
            working={A.working}
            onConfirm={() =>
              void model.retire(typed, from).then((r) => {
                setResult(r);
                setPlan(null);
              })
            }
          />
        ) : null
      }
    >
      <TextField id={`${id}-account`} label={A.retireField} value={typed} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => (setTyped(e.target.value), setPlan(null))} />
      <TextField id={`${id}-from`} label={A.retireFrom} hint={A.retireFromHint} value={from} inputMode="numeric" autoComplete="off" className="max-w-xs" onChange={(e) => (setFrom(e.target.value), setPlan(null))} />
    </AdminStep>
  );
}

function KeepName({ model }: { model: MarkerModel }) {
  const A = MARKER.admin;
  const id = useId();
  const [token, setToken] = useState("");
  const [plan, setPlan] = useState<Awaited<ReturnType<MarkerModel["planKeep"]>> | null>(null);
  const [result, setResult] = useState<ActResult | null>(null);
  return (
    <AdminStep
      model={model}
      heading={A.keepHeading}
      lead={model.role?.kind === "read" && !model.role.trusted ? `${A.keepLead} ${A.keepNoRecordHere}` : A.keepLead}
      checkLabel={A.keepCheck}
      result={result}
      onCheck={async () => {
        setResult(null);
        const p = await model.planKeep(token);
        setPlan(p.ok ? p : null);
        if (!p.ok) setResult({ ok: false, line: adminRefusalLine(p.refusal) });
      }}
      confirm={
        plan?.ok ? (
          <Confirm
            model={model}
            line={A.keepSummary(plan.plan.name, plan.plan.account)}
            extra={plan.plan.movesFrom ? A.keepMoves(plan.plan.movesFrom) : null}
            note={A.note}
            label={A.keepConfirm}
            working={A.working}
            onConfirm={() =>
              void model.keep(token).then((r) => {
                setResult(r);
                setPlan(null);
              })
            }
          />
        ) : null
      }
    >
      <TextArea id={`${id}-token`} label={A.keepField} value={token} rows={2} onChange={(v) => (setToken(v), setPlan(null))} />
    </AdminStep>
  );
}

