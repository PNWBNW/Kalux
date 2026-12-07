"use client";

// The pages of asking for a name or a mark, and of accepting one (business-mark.md, slice M5):
// "Your mark" (the mark waiting on this business's name, the form to get one, the requests kept on
// this device) and "Ask for your name" (for a name the name step keeps back for the business it
// names). Building a token signs and sends nothing; accepting is the one write, and it stops
// before signing while the marks program is not live. Every page renders while the programs are
// absent, and then says what opens when they are live.

import Link from "next/link";
import { type FormEvent, useCallback, useId, useState } from "react";
import { PRODUCT_NAME } from "@kalux/core";
import { type AskKind, type MarkAsk, askToken, domainAsTyped } from "../../marks/ask";
import type { OwnMark } from "../../marks/accept";
import { EmptyState } from "../app/EmptyState";
import { Banner, CheckField, TextField } from "../app/Field";
import { StepHeading } from "../app/StepFrame";
import { Button } from "../ui/Button";
import { SampleTag } from "../ui/Tag";
import { MARK_ACCEPT_WAIT_MS } from "../../marks/pending";
import { ASK, askRefusalLine, markerOf, tokenPlaces } from "./ask_copy";
import { type ActResult, type MarkAsksModel, useMarkAsks } from "./ask_model";
import { MarkPanel } from "./MarkPanel";
import { MARKS_PATHS } from "./paths";

const when = (at: number) => new Date(at).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

function Sample({ model }: { model: MarkAsksModel }) {
  return model.sample ? <SampleTag label={ASK.sample} /> : null;
}

function SectionHeading({ id, children, model }: { id: string; children: string; model: MarkAsksModel }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h2 id={id} className="text-step-2 font-bold">
        {children}
      </h2>
      <Sample model={model} />
    </div>
  );
}

/** "Your mark": the mark on this business's name, the form to get one, and the kept requests. */
export function YourMarkPage() {
  const model = useMarkAsks();
  return (
    <div className="page py-8 lg:py-12">
      <section aria-labelledby="mine-title" className="max-w-3xl">
        <div className="flex flex-wrap items-center gap-3">
          <StepHeading id="mine-title">{ASK.mine.heading}</StepHeading>
          <Sample model={model} />
        </div>
        <p className="mt-4 max-w-lead text-step-1 text-muted">{ASK.mine.lead(PRODUCT_NAME)}</p>
        {model.role !== null && model.role !== "business" ? (
          <div className="mt-6">
            <EmptyState title={ASK.mine.notBusiness} line={ASK.mine.notBusinessLine} />
          </div>
        ) : (
          <>
            <OwnSection model={model} />
            {model.name !== null ? (
              <section aria-labelledby="get-title" className="mt-10">
                <SectionHeading id="get-title" model={model}>
                  {ASK.mine.getHeading}
                </SectionHeading>
                <p className="mt-2 max-w-text text-muted">{ASK.mine.getLead}</p>
                <AskForm kind="mark" initialName="" model={model} />
              </section>
            ) : (
              <section aria-labelledby="ask-name-title" className="mt-10">
                <SectionHeading id="ask-name-title" model={model}>
                  {ASK.mine.askNameHeading}
                </SectionHeading>
                <p className="mt-2 max-w-text text-muted">{ASK.mine.askNameLead}</p>
                <p className="mt-3">
                  <Link href={MARKS_PATHS.askName} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
                    {ASK.mine.askNameLink}
                  </Link>
                </p>
              </section>
            )}
            <Requests model={model} />
          </>
        )}
      </section>
    </div>
  );
}

/** "Ask for your name": `initialName` is the name the name step linked here with, if any. */
export function AskNamePage({ initialName }: { initialName: string }) {
  const model = useMarkAsks();
  return (
    <div className="page py-8 lg:py-12">
      <section aria-labelledby="ask-title" className="max-w-3xl">
        <div className="flex flex-wrap items-center gap-3">
          <StepHeading id="ask-title">{ASK.askName.heading}</StepHeading>
          <Sample model={model} />
        </div>
        <p className="mt-4 max-w-lead text-step-1 text-muted">{ASK.askName.lead(PRODUCT_NAME)}</p>
        {model.role !== null && model.role !== "business" ? (
          <div className="mt-6">
            <EmptyState title={ASK.refusal.not_business} />
          </div>
        ) : model.name !== null ? (
          <div className="mt-6">
            <EmptyState title={ASK.askName.nameFirst} line={ASK.refusal.has_name(model.name)}>
              <p className="mt-3">
                <Link href={MARKS_PATHS.mine} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
                  {ASK.askName.toMine}
                </Link>
              </p>
            </EmptyState>
          </div>
        ) : (
          <>
            <AskForm kind="name" initialName={initialName} model={model} />
            <Requests model={model} />
            <p className="mt-8">
              <Link href={MARKS_PATHS.mine} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
                {ASK.askName.toMine}
              </Link>
            </p>
          </>
        )}
      </section>
    </div>
  );
}

/** The mark on this business's own name, as read, and the accept. */
function OwnSection({ model }: { model: MarkAsksModel }) {
  const own = model.own;
  const O = ASK.own;
  const name = model.name ?? "";
  const plain = (title: string, kind: "info" | "error" = "info") => (
    <div className="mt-6">
      <Banner kind={kind} title={title} />
    </div>
  );
  if (!model.marksLive || own?.kind === "not_live")
    return (
      <div className="mt-6">
        <EmptyState title={O.notLiveTitle} line={O.notLive} tag={ASK.beingBuilt} />
      </div>
    );
  if (own === undefined) return <p className="mt-6 text-muted">{O.reading}</p>;
  switch (own.kind) {
    case "no_name":
      return plain(O.noName);
    case "failed":
      return (
        <div className="mt-6">
          <Banner kind="error" title={O.failed} />
          <Button variant="secondary" className="mt-3" onClick={() => void model.refresh()}>
            {O.readAgain}
          </Button>
        </div>
      );
    case "none":
      return plain(O.none(name));
    case "not_held":
      return plain(O.notHeld(name));
    case "other_holder":
      return plain(O.otherHolder(name));
    case "ended":
      return plain(own.by === "holder" ? O.endedHolder : O.endedMarker);
    case "expired":
      return plain(O.expired);
    case "accepted":
      return (
        <div className="mt-6">
          <p>{O.accepted}</p>
          <MarkPanel name={name} account={model.wallet} />
        </div>
      );
    case "waiting":
      return <Waiting model={model} own={own} />;
  }
}

function Waiting({ model, own }: { model: MarkAsksModel; own: Extract<OwnMark, { kind: "waiting" }> }) {
  const O = ASK.own;
  const [result, setResult] = useState<ActResult | null>(null);
  const accept = useCallback(async () => {
    setResult(null);
    setResult(await model.accept());
  }, [model]);
  // The words are drawn only for a mark that would show: one that would not (a look-alike domain
  // among them) is never drawn in the label's own form.
  const shown = own.wouldNotShow === null ? own.shown : null;
  const held = model.pending?.kind === "holding";
  const mayLand = model.pending?.kind === "may_land" || model.pending?.kind === "damaged";
  return (
    <section aria-labelledby="waiting-title" className="mt-10">
      <SectionHeading id="waiting-title" model={model}>
        {ASK.mine.waitingHeading}
      </SectionHeading>
      <p className="mt-2 max-w-text text-muted">{O.waitingLead}</p>
      {shown ? (
        <div className="mt-4 rounded-md border border-line-strong bg-surface p-5">
          <p className="text-step--1 text-muted">{O.label}</p>
          <p className="mt-1 font-semibold">{shown.label.line}</p>
          {shown.label.second ? <p className="text-step--1 text-muted">{shown.label.second}</p> : null}
          <h3 className="mt-4 font-semibold">{O.checked}</h3>
          <ul className="mt-2 grid list-disc gap-1 pl-5 text-step--1">
            {shown.sentences.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="mt-4 max-w-text break-words text-step--1 text-muted">{O.marked(own.mark.by, own.mark.markedAt, own.mark.expiresAt, markerOf(own.wouldNotShow))}</p>
      {own.wouldNotShow !== null ? (
        <div className="mt-4">
          <Banner kind="warning" title={O.wouldNotShow}>
            {O.why[own.wouldNotShow]}
          </Banner>
        </div>
      ) : held ? (
        <div className="mt-4">
          <Banner kind="info" title={O.pendingHolding}>
            {O.pendingHoldingLine(MARK_ACCEPT_WAIT_MS / 60_000)}
          </Banner>
          <Button variant="secondary" className="mt-3" disabled={model.busy} aria-disabled={model.busy} onClick={() => void model.refresh()}>
            {O.readAgain}
          </Button>
        </div>
      ) : (
        <div className="mt-4">
          {mayLand ? (
            <div className="mb-4">
              <Banner kind="warning" title={O.pendingMayLand} />
            </div>
          ) : null}
          <p className="max-w-text">{O.acceptPublic}</p>
          {!model.connected ? <p className="mt-3 text-step--1 text-muted">{O.connect}</p> : null}
          <Button className="mt-4" disabled={model.busy || !model.connected} aria-disabled={model.busy || !model.connected} onClick={() => void accept()}>
            {model.busy ? O.accepting : O.accept}
          </Button>
        </div>
      )}
      {result ? (
        <div className="mt-4">
          <Banner kind={result.ok ? "success" : "error"} title={result.line} />
        </div>
      ) : null}
    </section>
  );
}

/** Build the token for a request, after the note on what it makes public. */
function AskForm({ kind, initialName, model }: { kind: AskKind; initialName: string; model: MarkAsksModel }) {
  const id = useId();
  const [typedName, setTypedName] = useState(initialName);
  const [typedDomain, setTypedDomain] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [mustTick, setMustTick] = useState(false);
  const [line, setLine] = useState<ActResult | null>(null);
  const submit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      setLine(null);
      if (!understood) return setMustTick(true);
      const r = await model.keep({ kind, typedName, typedDomain: domainAsTyped(typedDomain) });
      setLine(r.ok ? { ok: true, line: ASK.form.kept } : { ok: false, line: askRefusalLine(r.refusal) });
    },
    [understood, model, kind, typedName, typedDomain],
  );
  const N = ASK.publicNote;
  return (
    <form className="mt-6 grid gap-6" onSubmit={(e) => void submit(e)} noValidate>
      {kind === "name" ? (
        <TextField
          id={`${id}-name`}
          label={ASK.form.name}
          hint={ASK.form.nameHint}
          value={typedName}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => setTypedName(e.target.value)}
        />
      ) : null}
      <TextField
        id={`${id}-domain`}
        label={ASK.form.domain}
        hint={ASK.form.domainHint}
        value={typedDomain}
        inputMode="url"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        onChange={(e) => setTypedDomain(e.target.value)}
      />
      <div className="rounded-md border border-line-strong bg-surface p-5">
        <h3 className="font-semibold">{N.title}</h3>
        <ul className="mt-2 grid list-disc gap-2 pl-5 text-step--1 text-muted">
          {N.lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <CheckField
          id={`${id}-understand`}
          className="mt-4"
          label={N.understand}
          checked={understood}
          error={mustTick && !understood ? N.mustUnderstand : undefined}
          onChange={(e) => setUnderstood(e.target.checked)}
        />
      </div>
      <div>
        <Button type="submit" disabled={model.busy} aria-disabled={model.busy}>
          {model.busy ? ASK.form.building : ASK.form.build}
        </Button>
      </div>
      {line ? <Banner kind={line.ok ? "success" : "error"} title={line.line} /> : null}
    </form>
  );
}

/** The requests kept on this device, newest first, each with its token. */
function Requests({ model }: { model: MarkAsksModel }) {
  const R = ASK.request;
  return (
    <section aria-labelledby="requests-title" className="mt-10">
      <SectionHeading id="requests-title" model={model}>
        {R.heading}
      </SectionHeading>
      {model.asks === undefined ? (
        <p className="mt-4 text-muted">{ASK.own.reading}</p>
      ) : model.asks === null ? (
        <div className="mt-4">
          <Banner kind="error" title={ASK.refusal.damaged} />
        </div>
      ) : model.asks.asks.length === 0 ? (
        <p className="mt-4 text-muted">{R.none}</p>
      ) : (
        <ul aria-label={R.heading} className="mt-4 grid gap-4">
          {model.asks.asks.map((ask) => (
            <Request key={`${ask.kind} ${ask.name} ${ask.domain}`} ask={ask} model={model} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Request({ ask, model }: { ask: MarkAsk; model: MarkAsksModel }) {
  const R = ASK.request;
  const token = askToken(ask);
  const places = tokenPlaces(ask.domain);
  const [line, setLine] = useState<ActResult | null>(null);
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(token);
      setLine({ ok: true, line: R.copied });
    } catch {
      setLine({ ok: false, line: R.copyFailed });
    }
  }, [token, R]);
  const remove = useCallback(async () => setLine(await model.remove(ask)), [model, ask]);
  return (
    <li className="rounded-md border border-line-strong bg-surface p-5">
      <div className="flex flex-wrap items-center gap-3">
        <p className="font-semibold">{ask.kind === "name" ? R.kindName(ask.name) : R.kindMark(ask.name)}</p>
        <Sample model={model} />
      </div>
      <p className="mt-1 text-step--1 text-muted">
        {ask.domain}. {R.keptAt(when(ask.at))}
      </p>
      {ask.official ? <p className="mt-2 text-step--1 text-muted">{R.official}</p> : null}
      <h3 className="mt-4 font-semibold">{R.token}</h3>
      <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-sm border border-line bg-bg p-3 text-step--1">
        <code>{token}</code>
      </pre>
      <div className="mt-3 flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => void copy()}>
          {R.copy}
        </Button>
        <Button variant="quiet" onClick={() => void remove()}>
          {R.remove(ask.domain)}
        </Button>
      </div>
      {line ? <p className={`mt-2 text-step--1 ${line.ok ? "text-muted" : "text-danger"}`} role="status">{line.line}</p> : null}
      <dl className="mt-4 grid gap-2 text-step--1">
        <dt className="text-muted">{R.publishFile}</dt>
        <dd className="break-all font-mono">{places.file}</dd>
        <dt className="text-muted">{R.publishDns}</dt>
        <dd className="break-all font-mono">{places.dns}</dd>
      </dl>
      <p className="mt-3 max-w-text text-step--1 text-muted">{R.fileNote}</p>
      <p className="mt-3 max-w-text text-step--1">{ask.kind === "name" ? R.sendName : R.sendMark}</p>
      <p className="mt-2 max-w-text text-step--1 text-muted">{ask.kind === "name" ? R.nextName(ask.name) : R.nextMark}</p>
    </li>
  );
}
