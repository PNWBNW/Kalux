"use client";

// The offer form in a conversation (docs/architecture/HANDOFF.md, parts 2, 4, 5 and 9): the kind
// the other side's account allows, the terms of that kind with every field of part 4, the letter,
// the deadline as a whole number of days, 1 to 365, and the partner app from the list read on chain
// (active ones only; "No partner app" always). The fields are checked here by the limits the reader
// enforces (reviews/terms_form.ts); the send itself, the message then the offer, goes through the
// offers model, which refuses before Shield while the programs are absent.

import { type FormEvent, useId, useState } from "react";
import {
  type Conversation,
  NO_PARTNER,
  TERMS_CLOSES,
  TERMS_CUSTOMER_PRICE_TYPES_UP_TO,
  TERMS_EMPLOYMENT_TYPES,
  TERMS_PAY_FREQUENCIES,
  TERMS_PAY_TYPES,
  TERMS_PRICE_TYPES,
  TERMS_PROVIDERS,
  TERMS_RELATIONSHIPS,
  TERMS_WEEKDAYS,
  type TermsKind,
  byteLength,
} from "@kalux/core";
import { EMPTY_TERMS_FORM, type TermsField, type TermsForm, checkTermsForm, kindsOfAccount } from "../../reviews/terms_form";
import { Banner, CheckField, FieldError, RadioGroup, SelectField, TextField } from "../app/Field";
import { Button } from "../ui/Button";
import { CheckList } from "../ui/CheckList";
import { OFFERS } from "./copy";
import type { ActResult, OffersModel } from "./model";

const TEXTAREA =
  "mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger disabled:opacity-45";

const F = OFFERS.form;

type Option = { readonly code: number; readonly label: string };

function Choose({ id, label, hint, value, options, onChange, error }: { id: string; label: string; hint?: string; value: string; options: readonly Option[]; onChange: (v: string) => void; error?: string }) {
  return (
    <SelectField id={id} label={label} hint={hint} value={value} onChange={(e) => onChange(e.target.value)} error={error}>
      <option value="">{F.choose}</option>
      {options.map((o) => (
        <option key={o.code} value={String(o.code)}>
          {o.label}
        </option>
      ))}
    </SelectField>
  );
}

function Block({ id, label, hint, value, rows, onChange, error }: { id: string; label: string; hint: string; value: string; rows: number; onChange: (v: string) => void; error?: string }) {
  return (
    <div>
      <label htmlFor={id} className="block font-semibold text-text">
        {label}
      </label>
      <p id={`${id}-hint`} className="mt-1 max-w-text text-step--1 text-muted">
        {hint}
      </p>
      <textarea
        id={id}
        rows={rows}
        dir="auto"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
        className={TEXTAREA}
      />
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </div>
  );
}

/** The kinds this conversation's other side may be offered, with the one picked: a person's account picks 1 or 2, a business's has 3 only. */
function KindChoice({ name, kinds, kind, setKind, known }: { name: string; kinds: readonly TermsKind[]; kind: TermsKind; setKind: (k: TermsKind) => void; known: boolean }) {
  if (kinds.length === 1) {
    return (
      <div>
        <p className="font-semibold">{F.kindLegend}</p>
        <p className="mt-1 max-w-text">{F.kinds[kind].label}</p>
        <p className="mt-1 max-w-text text-step--1 text-muted">{kind === 3 ? F.kindBusiness : F.kinds[kind].line}</p>
      </div>
    );
  }
  return (
    <div>
      <RadioGroup<string>
        name={`${name}-kind`}
        legend={F.kindLegend}
        options={kinds.map((k) => ({ value: String(k), label: F.kinds[k].label, line: F.kinds[k].line }))}
        value={String(kind)}
        onChange={(v) => setKind(Number(v) as TermsKind)}
      />
      {!known ? <p className="mt-2 max-w-text text-step--1 text-muted">{F.kindUnknown}</p> : null}
    </div>
  );
}

/**
 * The form. `earlier` is whether this conversation already holds an offer of this business: the
 * form then says a new offer does not cancel it. `onSent` gets how a send ended when it reached
 * the model (the panel shows the line and closes the form on success).
 */
export function OfferForm({ conversation: c, model, earlier, onSent, onClose }: { conversation: Conversation; model: OffersModel; earlier: boolean; onSent: (r: ActResult) => void; onClose: () => void }) {
  const id = useId();
  const [form, setForm] = useState<TermsForm>(EMPTY_TERMS_FORM);
  const [picked, setPicked] = useState<TermsKind | null>(null);
  const [partner, setPartner] = useState<string>(String(NO_PARTNER));
  const [problems, setProblems] = useState<Partial<Record<TermsField, string>>>({});
  const [result, setResult] = useState<ActResult | null>(null);

  const kinds = kindsOfAccount(model.form.theirKind);
  const kind: TermsKind = picked !== null && kinds.includes(picked) ? picked : (kinds[0] as TermsKind);
  const active = (model.form.partners ?? []).filter((p) => p.status === "active");
  // A partner no longer offered (retired since the form opened) falls back to none.
  const partnerId = active.some((p) => String(p.id) === partner) ? Number(partner) : NO_PARTNER;
  const busy = model.stage !== "idle";
  const listRead = model.form.partners !== null;
  const canSend = model.live && model.connected && !busy && listRead && !model.form.reading;

  const set = (field: TermsField) => (v: string) => setForm((f) => ({ ...f, [field]: v }));
  const err = (field: TermsField) => problems[field];
  const f = (name: TermsField) => `${id}-${name}`;
  const toggleDay = (code: number) => setForm((x) => ({ ...x, workDays: x.workDays.includes(code) ? x.workDays.filter((d) => d !== code) : [...x.workDays, code].sort() }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSend) return;
    setResult(null);
    const checked = checkTermsForm(kind, form);
    if (!checked.ok) {
      setProblems(checked.problems);
      setResult({ ok: false, line: F.fix });
      return;
    }
    setProblems({});
    const r = await model.send(c.id, { kind, draft: checked.draft, days: checked.days, partner: partnerId });
    if (r.ok) onSent(r);
    else setResult(r);
  }

  const prices = TERMS_PRICE_TYPES.entries.filter((p) => kind === 3 || p.code <= TERMS_CUSTOMER_PRICE_TYPES_UP_TO);
  const letterBytes = byteLength(form.letter);

  return (
    <form className="mt-4 grid gap-5 rounded-md border border-line p-4" onSubmit={submit} noValidate>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-step-1 font-bold">{F.heading}</h3>
        <Button type="button" variant="quiet" className="ml-auto" onClick={onClose}>
          {F.close}
        </Button>
      </div>
      <p className="max-w-text">{OFFERS.send.lead}</p>
      <Banner kind="warning" title={OFFERS.send.warning} />
      {earlier ? <Banner kind="info" title={F.earlier} /> : null}

      <KindChoice name={id} kinds={kinds} kind={kind} setKind={setPicked} known={model.form.theirKind !== null} />

      <fieldset className="grid gap-4">
        <legend className="text-step-0 font-bold">{F.termsTitle}</legend>
        <p className="max-w-text text-step--1 text-muted">{F.termsLead}</p>
        <TextField id={f("title")} label={F.title} hint={F.titleHint} value={form.title} onChange={(e) => set("title")(e.target.value)} error={err("title")} autoComplete="off" dir="auto" />

        {kind === 1 ? (
          <>
            <Choose id={f("employmentType")} label={F.employmentType} value={form.employmentType} options={TERMS_EMPLOYMENT_TYPES.entries} onChange={set("employmentType")} error={err("employmentType")} />
            <Choose id={f("payType")} label={F.payType} value={form.payType} options={TERMS_PAY_TYPES.entries} onChange={set("payType")} error={err("payType")} />
            <TextField id={f("rate")} label={F.rate} hint={F.rateHint} value={form.rate} onChange={(e) => set("rate")(e.target.value)} error={err("rate")} inputMode="decimal" autoComplete="off" />
            <Choose id={f("payFrequency")} label={F.payFrequency} value={form.payFrequency} options={TERMS_PAY_FREQUENCIES.entries} onChange={set("payFrequency")} error={err("payFrequency")} />
            <TextField id={f("startDate")} type="date" label={F.startDate} value={form.startDate} onChange={(e) => set("startDate")(e.target.value)} error={err("startDate")} />
            <fieldset aria-describedby={`${f("hours")}-legend-hint${err("hours") ? ` ${f("hours")}-group-error` : ""}`}>
              <legend className="font-semibold text-text">{F.hoursLegend}</legend>
              <p id={`${f("hours")}-legend-hint`} className="mt-1 max-w-text text-step--1 text-muted">
                {F.hoursHint}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-3 sm:max-w-sm">
                <TextField id={f("hours")} label={F.hours} value={form.hours} onChange={(e) => set("hours")(e.target.value)} inputMode="numeric" autoComplete="off" />
                <TextField id={f("minutes")} label={F.minutes} value={form.minutes} onChange={(e) => set("minutes")(e.target.value)} inputMode="numeric" autoComplete="off" />
              </div>
              {err("hours") ? <FieldError id={`${f("hours")}-group-error`}>{err("hours")}</FieldError> : null}
            </fieldset>
            <Choose id={f("weekStart")} label={F.weekStart} value={form.weekStart} options={TERMS_WEEKDAYS.entries} onChange={set("weekStart")} error={err("weekStart")} />
            <fieldset>
              <legend className="font-semibold text-text">{F.workDaysLegend}</legend>
              <p className="mt-1 max-w-text text-step--1 text-muted">{F.workDaysHint}</p>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {TERMS_WEEKDAYS.entries.map((d) => (
                  <CheckField key={d.code} id={`${f("workDays")}-${d.code}`} label={d.label} checked={form.workDays.includes(d.code)} onChange={() => toggleDay(d.code)} />
                ))}
              </div>
              {err("workDays") ? <FieldError id={`${f("workDays")}-error`}>{err("workDays")}</FieldError> : null}
            </fieldset>
          </>
        ) : (
          <>
            {kind === 3 ? (
              <>
                <Choose id={f("relationship")} label={F.relationship} value={form.relationship} options={TERMS_RELATIONSHIPS.entries} onChange={set("relationship")} error={err("relationship")} />
                <RadioGroup<string>
                  name={f("provider")}
                  legend={F.provider}
                  options={TERMS_PROVIDERS.entries.map((p) => ({ value: String(p.code), label: p.label }))}
                  value={form.provider === "" ? null : form.provider}
                  onChange={set("provider")}
                  error={err("provider")}
                />
              </>
            ) : null}
            <Block id={f("scope")} label={F.scope} hint={F.scopeHint} rows={5} value={form.scope} onChange={set("scope")} error={err("scope")} />
            <Choose id={f("priceType")} label={F.priceType} value={form.priceType} options={prices} onChange={set("priceType")} error={err("priceType")} />
            <TextField id={f("amount")} label={F.amount} hint={F.amountHint} value={form.amount} onChange={(e) => set("amount")(e.target.value)} error={err("amount")} inputMode="decimal" autoComplete="off" />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField id={f("startDate")} type="date" label={F.startDateOptional} value={form.startDate} onChange={(e) => set("startDate")(e.target.value)} error={err("startDate")} />
              <TextField id={f("endDate")} type="date" label={F.endDateOptional} value={form.endDate} onChange={(e) => set("endDate")(e.target.value)} error={err("endDate")} />
            </div>
            {kind === 2 ? (
              <>
                <Choose id={f("closes")} label={F.closes} value={form.closes} options={TERMS_CLOSES.entries} onChange={set("closes")} error={err("closes")} />
                {form.closes === "4" ? (
                  <TextField id={f("warrantyDays")} label={F.warrantyDays} value={form.warrantyDays} onChange={(e) => set("warrantyDays")(e.target.value)} error={err("warrantyDays")} inputMode="numeric" autoComplete="off" />
                ) : null}
              </>
            ) : (
              <TextField id={f("netDays")} label={F.netDays} hint={F.netDaysHint} value={form.netDays} onChange={(e) => set("netDays")(e.target.value)} error={err("netDays")} inputMode="numeric" autoComplete="off" />
            )}
          </>
        )}
        <Block id={f("letter")} label={F.letter} hint={F.letterHint(letterBytes)} rows={5} value={form.letter} onChange={set("letter")} error={err("letter")} />
      </fieldset>

      <TextField id={f("days")} label={F.daysLabel} hint={F.daysHint} value={form.days} onChange={(e) => set("days")(e.target.value)} error={err("days")} inputMode="numeric" autoComplete="off" className="max-w-md" />

      <div>
        <RadioGroup<string>
          name={`${id}-partner`}
          legend={F.partnerLegend}
          options={[{ value: String(NO_PARTNER), label: F.noPartner, line: F.noPartnerLine }, ...active.map((p) => ({ value: String(p.id), label: p.name, line: p.line }))]}
          value={String(partnerId)}
          onChange={setPartner}
        />
        <p className="mt-2 max-w-text text-step--1 text-muted">{F.partnerHint}</p>
        {model.form.reading ? <p className="mt-2 max-w-text text-step--1 text-muted">{F.reading}</p> : null}
        {model.form.line ? <p className={`mt-2 max-w-text text-step--1 ${model.live ? "font-medium text-danger" : "text-muted"}`}>{model.form.line}</p> : null}
      </div>

      <div>
        <p className="max-w-text font-medium">{F.money}</p>
        <p className="mt-2 max-w-text text-step--1">{F.final}</p>
        <h4 className="mt-3 font-semibold">{F.whatTitle}</h4>
        <CheckList items={F.what} className="mt-2 text-step--1" />
        <p className="mt-3 max-w-text text-step--1">{F.approvals}</p>
      </div>

      <div>
        <Button type="submit" disabled={!canSend}>
          {busy ? F.sending : F.button}
        </Button>
        {!model.live ? <p className="mt-2 text-step--1 text-muted">{OFFERS.notLiveSend}</p> : null}
        {result ? (
          <p role={result.ok ? "status" : "alert"} className={`mt-3 max-w-text text-step--1 font-medium ${result.ok ? "text-text" : "text-danger"}`}>
            {result.line}
          </p>
        ) : null}
      </div>
    </form>
  );
}
