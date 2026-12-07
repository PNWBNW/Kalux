"use client";

import { ArrowLeft, Info } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useId, useRef, useState } from "react";
import { FIELDS_OF_WORK, type Opportunity, OPPORTUNITY_DIRECTIONS, OPPORTUNITY_KINDS, OPPORTUNITY_PLACES, VALUE_TYPES, normalizeName } from "@kalux/core";
import { toBase64Url, utf8 } from "@kalux/crypto";
import { EMPTY_FORM, type FormField, type OpportunityForm, checkForm } from "../../opportunities/form";
import { MAX_PRIVATE_TO, privateOpportunityText } from "../../opportunities/private";
import type { PrivateOpportunity, PrivateState } from "../../opportunities/private_kept";
import { AppShell, PATHS } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { Banner, FieldError, SelectField, TextField } from "../app/Field";
import { CURRENCY } from "../jobs/currency_copy";
import { threadHref } from "../messages/copy";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Chip, SampleTag, VisibilityTag } from "../ui/Tag";
import { OPPORTUNITIES } from "./copy";
import { labels } from "./OpportunityCard";
import { OPPORTUNITIES_PATHS } from "./paths";
import { PRIVATE, copyProblemText, privateRefusalText } from "./private_copy";
import { LivePrivate, type PrivateModel, usePrivateModel } from "./private_model";

// "Send an opportunity privately": the business writes an opportunity, sees exactly what each
// business will read and the hello that goes first, picks up to ten businesses (typed, or from the
// directory's listings), and sends; below, the private opportunities already sent, with where each
// business's copy is, "Check for answers and send" and Give up. Everything goes through the private
// model (private_model.tsx) and app/src/opportunities/private.ts. With the programs absent, as on
// the real build today, the page shows what would be sent and sends nothing.

const P = PRIVATE;
const O = OPPORTUNITIES;
const LINK = "inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4";
const TEXTAREA =
  "mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger disabled:opacity-45";
const FIELD_ORDER: readonly FormField[] = ["title", "fieldOfWork", "kind", "direction", "place", "area", "description", "valueType", "currency", "valueMin", "valueMax"];

const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** The names as typed: one per line, blank lines left out. */
export const namesIn = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

/** The names picked, counted as sendPrivately counts them: each as it is registered, once. */
export const pickedNames = (text: string): string[] => [
  ...new Set(
    namesIn(text).map((typed) => {
      const n = normalizeName(typed);
      return n.ok ? n.value : typed;
    }),
  ),
];

/** What the page says once an opportunity is kept, by where its copies are: on their way only when one is. */
export function sentBanner(states: readonly PrivateState[]): { kind: "success" | "warning" | "info"; title: string; text: string } {
  if (states.some((s) => s === "hello" || s === "sent")) return { kind: "success", ...P.send.sent };
  if (states.every((s) => s === "refused")) return { kind: "warning", ...P.send.noneCan };
  return { kind: "info", ...P.send.notYet };
}

function SampleMark({ model }: { model: PrivateModel }) {
  return model.sample ? (
    <div className="mb-6 flex flex-wrap items-start gap-3 rounded-md border border-dashed border-line-strong bg-surface p-4">
      <SampleTag label={O.sample} />
      <p className="min-w-0 flex-1 text-step--1 text-muted">{P.sampleNote}</p>
    </div>
  ) : null;
}

/** Why nothing can be sent from here now, when that is so; and a collection that did not read. */
function Banners({ model }: { model: PrivateModel }) {
  const wallet = !model.live ? null : model.otherWallet ? P.otherWallet : !model.connected ? P.noWallet : null;
  return (
    <div className="mt-6 grid max-w-3xl gap-4 empty:hidden">
      {!model.live ? (
        <Banner kind="info" title={P.notLive.title}>
          <p>{P.notLive.text}</p>
        </Banner>
      ) : null}
      {wallet ? (
        <Banner kind="warning" title={wallet.title}>
          <p>{wallet.text}</p>
          <Link href={PATHS.account} className={`mt-2 ${LINK}`}>
            {wallet.action}
          </Link>
        </Banner>
      ) : null}
      {model.problem ? (
        <Banner kind="error">
          <p>{P.damaged}</p>
        </Banner>
      ) : null}
    </div>
  );
}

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

/** The form checked as an opportunity: its days are not asked, since nothing goes on the board. */
const checkWords = (form: OpportunityForm) => checkForm({ ...form, days: "30" });

/** Step one: the opportunity's words and facts, checked by core before the next step. */
export function WordsForm({ initial, onChecked }: { initial: OpportunityForm; onChecked: (form: OpportunityForm, o: Opportunity) => void }) {
  const id = useId();
  const [form, setForm] = useState<OpportunityForm>(initial);
  const [tried, setTried] = useState(false);
  const checked = checkWords(form);
  const problems = tried && !checked.ok ? checked.problems : {};
  const err = (field: FormField) => problems[field];
  const set = (field: keyof OpportunityForm) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [field]: e.target.value }));
  return (
    <form
      noValidate
      className="max-w-3xl"
      onSubmit={(e) => {
        e.preventDefault();
        if (checked.ok) {
          onChecked(form, checked.opportunity);
          return;
        }
        setTried(true);
        const first = FIELD_ORDER.find((f) => f in checked.problems);
        if (first) requestAnimationFrame(() => document.getElementById(`${id}-${first}`)?.focus());
      }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-step-2 font-bold">{P.write.heading}</h2>
        <VisibilityTag kind="private" label={P.privacy.privateTag} />
      </div>
      <p className="mt-2 max-w-text text-muted">{P.write.text}</p>
      <div className="mt-6 grid gap-6">
        <TextField id={`${id}-title`} label={O.form.title} hint={O.form.titleHint} value={form.title} onChange={set("title")} error={err("title")} autoComplete="off" dir="auto" />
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
            {O.form.descriptionCount(utf8(form.description).length)}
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
      </div>
      {tried && !checked.ok ? (
        <div className="mt-6">
          <Banner kind="error">
            <p>{P.write.fixFirst}</p>
          </Banner>
        </div>
      ) : null}
      <div className="mt-6">
        <Button type="submit">{P.write.check}</Button>
      </div>
    </form>
  );
}

function Notes({ heading, items, tag, kind }: { heading: string; items: readonly string[]; tag?: string; kind?: "public" | "private" }) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-bold">{heading}</h3>
        {tag && kind ? <VisibilityTag kind={kind} label={tag} /> : null}
      </div>
      <ul className="mt-2 grid list-disc gap-2 pl-5 text-step--1 text-muted">
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  );
}

/** What is public, what is not, and what Shield's proving service sees. */
export function PrivacyNote() {
  return (
    <Card>
      <h2 className="text-step-1 font-bold">{P.privacy.heading}</h2>
      <div className="mt-4 grid gap-5">
        <Notes heading={P.privacy.publicTag} items={P.privacy.publicItems} tag={P.privacy.publicTag} kind="public" />
        <Notes heading={P.privacy.privateTag} items={P.privacy.privateItems} tag={P.privacy.privateTag} kind="private" />
        <p className="flex items-start gap-2 text-step--1">
          <Info aria-hidden="true" size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-muted" />
          <span>
            {P.privacy.shield} {P.privacy.signed}
          </span>
        </p>
      </div>
    </Card>
  );
}

/** Step two: exactly what each business reads, the hello, how it goes, the businesses, and Send. */
export function CheckAndSend({ model, opportunity, onEdit }: { model: PrivateModel; opportunity: Opportunity; onEdit: () => void }) {
  const id = useId();
  const [names, setNames] = useState("");
  const [listed, setListed] = useState<readonly string[] | null>(null);
  const [keptBack, setKeptBack] = useState(0);
  const [listFailure, setListFailure] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [sent, setSent] = useState<readonly PrivateState[] | null>(null);
  // This attempt's id: sending again with the same words and names goes on with what was kept.
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const picked = pickedNames(names);
  const tooMany = picked.length > MAX_PRIVATE_TO;
  const canSend = model.live && model.connected && model.stage === "idle";
  const add = (name: string) => setNames((now) => (namesIn(now).includes(name) ? now : [...namesIn(now), name].join("\n")));
  const text = privateOpportunityText(opportunity);

  if (sent) {
    const said = sentBanner(sent);
    return (
      <div className="mt-8 max-w-text">
        <Banner kind={said.kind} title={said.title}>
          <p>{said.text}</p>
        </Banner>
      </div>
    );
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <section aria-labelledby={`${id}-preview`} className="min-w-0">
        <h2 id={`${id}-preview`} className="text-step-2 font-bold">
          {P.preview.heading}
        </h2>
        <p className="mt-2 max-w-text text-muted">{P.preview.text}</p>
        <div className="mt-4 rounded-md border border-line bg-surface p-4">
          <p data-private-words dir="auto" className="whitespace-pre-wrap text-step-0 [overflow-wrap:anywhere]">
            {text}
          </p>
        </div>
        <h3 className="mt-6 font-bold">{P.preview.hello}</h3>
        <div className="mt-2 rounded-md border border-line bg-surface p-4">
          <p>{P.preview.helloLine}</p>
        </div>
        <p className="mt-2 max-w-text text-step--1 text-muted">{P.preview.helloNote}</p>
        <div className="mt-4">
          <Button variant="secondary" onClick={onEdit} disabled={busy}>
            {P.preview.edit}
          </Button>
        </div>

        <h2 className="mt-10 text-step-2 font-bold">{P.pick.heading}</h2>
        <div className="mt-4">
          <label htmlFor={`${id}-names`} className="block font-semibold">
            {P.pick.names}
          </label>
          <p id={`${id}-names-hint`} className="mt-1 text-step--1 text-muted">
            {P.pick.namesHint}
          </p>
          <textarea
            id={`${id}-names`}
            rows={4}
            value={names}
            onChange={(e) => setNames(e.target.value)}
            aria-describedby={`${id}-names-hint ${id}-names-count`}
            aria-invalid={tooMany ? true : undefined}
            className={TEXTAREA}
            spellCheck={false}
            autoCapitalize="none"
          />
          <p id={`${id}-names-count`} className={`mt-1 text-step--1 ${tooMany ? "font-medium text-danger" : "text-muted"}`} aria-live="polite">
            {tooMany ? P.pick.tooMany : P.pick.count(picked.length)}
          </p>
        </div>
        <div className="mt-6 rounded-md border border-line bg-surface p-4">
          <p className="font-semibold">{P.pick.fromDirectory}</p>
          <p className="mt-1 text-step--1 text-muted">{P.pick.fromDirectoryLine(opportunity.fieldOfWork === "none")}</p>
          {model.directoryOpen ? (
            <Button
              variant="secondary"
              className="mt-3"
              disabled={loading}
              onClick={async () => {
                setLoading(true);
                setListFailure(null);
                try {
                  const r = await model.businessesFor(opportunity.fieldOfWork);
                  if (r.ok) {
                    setListed(r.names);
                    setKeptBack(r.keptBack);
                  } else setListFailure(r.reason);
                } finally {
                  setLoading(false);
                }
              }}
            >
              {loading ? P.pick.loading : P.pick.load}
            </Button>
          ) : (
            <p className="mt-2 text-step--1 text-muted">{P.pick.directoryNotLive}</p>
          )}
          {listFailure ? <p className="mt-2 text-step--1 text-danger">{privateRefusalText(listFailure)}</p> : null}
          {listed !== null && keptBack > 0 ? <p className="mt-2 text-step--1 text-muted">{P.pick.keptBack(keptBack)}</p> : null}
          {listed !== null ? (
            listed.length === 0 ? (
              <p className="mt-3 text-step--1 text-muted">{P.pick.none}</p>
            ) : (
              <ul className="mt-3 flex flex-wrap gap-2">
                {listed.map((listedName) => (
                  <li key={listedName}>
                    <Button variant="secondary" onClick={() => add(listedName)} aria-pressed={picked.includes(listedName)}>
                      {picked.includes(listedName) ? P.pick.added(listedName) : P.pick.add(listedName)}
                    </Button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </div>

        <div className="mt-8">
          <Notes heading={P.how.heading} items={P.how.items} />
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button
            disabled={!canSend || busy || tooMany}
            onClick={async () => {
              setBusy(true);
              setRefused(null);
              try {
                const key = JSON.stringify([opportunity, picked]);
                if (attempt.current?.key !== key) attempt.current = { key, id: toBase64Url(crypto.getRandomValues(new Uint8Array(16))) };
                const r = await model.send(opportunity, picked, attempt.current.id);
                if (r.ok) setSent(r.states);
                else setRefused(privateRefusalText(r.reason));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? P.send.sending : P.send.button}
          </Button>
        </div>
        {!model.live ? <p className="mt-3 text-step--1 text-muted">{P.send.notLive}</p> : !model.connected ? <p className="mt-3 text-step--1 text-muted">{P.send.noWallet}</p> : null}
        {refused ? (
          <div className="mt-4" role="alert">
            <Banner kind="error">
              <p>{refused}</p>
            </Banner>
          </div>
        ) : null}
      </section>
      <div className="grid content-start gap-6">
        <PrivacyNote />
      </div>
    </div>
  );
}

const mayGiveUp = (state: PrivateState): boolean => state === "start" || state === "hello" || state === "failed";

/** One private opportunity and where each business's copy is. */
export function SentCard({ model, sent, onSaid }: { model: PrivateModel; sent: PrivateOpportunity; onSaid: (words: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const o = sent.opportunity;
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 dir="auto" className="min-w-0 text-step-1 font-bold [overflow-wrap:anywhere]">
          {o.title}
        </h3>
        <VisibilityTag kind="private" label={P.sent.to(sent.to.length)} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-step--1">
        <Chip>{labels.kind(o.kind)}</Chip>
        <Chip>{labels.direction(o.direction)}</Chip>
        <span>{labels.field(o.fieldOfWork)}</span>
        <span className="text-muted">{day(sent.at)}</span>
      </div>
      <ul className="mt-4 grid gap-3 border-t border-line pt-4">
        {sent.to.map((copy) => (
          <li key={copy.name} className="grid gap-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <bdi className="font-semibold [overflow-wrap:anywhere]">{copy.name}</bdi>
              <span className="text-step--1 text-muted">
                {P.sent.state[copy.state]}
                {copy.problem ? ` ${copyProblemText(copy.problem)}` : ""}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4">
              {copy.conversationId ? (
                <Link href={threadHref(copy.conversationId)} aria-label={P.sent.threadWith(copy.name)} className={`${LINK} text-step--1`}>
                  {P.sent.thread}
                </Link>
              ) : null}
              {mayGiveUp(copy.state) ? (
                <Button
                  variant="quiet"
                  aria-label={P.sent.giveUpOn(copy.name)}
                  disabled={busy !== null}
                  onClick={async () => {
                    setBusy(copy.name);
                    try {
                      const r = await model.giveUp(sent.id, copy.name);
                      onSaid(r.ok ? `${copy.name}: ${P.sent.state.given_up}` : `${copy.name}: ${privateRefusalText(r.reason)}`);
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  {busy === copy.name ? P.sent.givingUp : P.sent.giveUp}
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** "Sent privately": every private opportunity kept, newest first, with "Check for answers and send". */
export function SentList({ model }: { model: PrivateModel }) {
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sent = model.kept?.sent ?? [];
  return (
    <section aria-labelledby="private-sent" className="mt-12">
      <h2 id="private-sent" className="text-step-2 font-bold">
        {P.sent.heading}
      </h2>
      <p className="mt-2 max-w-text text-muted">{P.sent.text}</p>
      {sent.length === 0 ? (
        <div className="mt-6 max-w-3xl">
          <EmptyState title={P.sent.empty.title} line={P.sent.empty.line} />
        </div>
      ) : (
        <>
          {model.live && model.connected ? (
            <div className="mt-4">
              <Button
                variant="secondary"
                disabled={busy || model.stage !== "idle"}
                onClick={async () => {
                  setBusy(true);
                  setSaid(null);
                  try {
                    const r = await model.forward();
                    setSaid(r.ok ? `${P.sent.forwarded(r.sent)}${r.read ? "" : ` ${P.sent.notRead}`}` : privateRefusalText(r.reason));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? P.sent.forwarding : P.sent.forward}
              </Button>
            </div>
          ) : null}
          <p role="status" className="mt-2 min-h-6 text-step--1 text-muted">
            {said ?? ""}
          </p>
          <ul className="mt-2 grid max-w-3xl gap-6">
            {[...sent].reverse().map((p) => (
              <li key={p.id}>
                <SentCard model={model} sent={p} onSaid={setSaid} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Limits() {
  return (
    <section aria-labelledby="private-limits" className="mt-12 max-w-text">
      <h2 id="private-limits" className="text-step-1 font-bold">
        {P.limits.heading}
      </h2>
      <ul className="mt-3 grid list-disc gap-2 pl-5 text-step--1 text-muted">
        {P.limits.items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </section>
  );
}

/** The whole page: write, check and send, then what was sent privately. */
export function PrivateBody({ initial = EMPTY_FORM, initialChecked = null }: { initial?: OpportunityForm; initialChecked?: Opportunity | null }) {
  const model = usePrivateModel();
  const [form, setForm] = useState<OpportunityForm>(initial);
  const [checked, setChecked] = useState<Opportunity | null>(initialChecked);
  if (!model) return null;
  const head = (
    <>
      <SampleMark model={model} />
      <h1 className="text-step-4 font-extrabold">{P.heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{P.lead}</p>
    </>
  );
  if (model.me === null || model.me.kind !== "business") {
    const who = model.me === null ? P.noName : P.notBusiness;
    return (
      <div>
        {head}
        <div className="mt-8 max-w-3xl">
          <EmptyState title={who.title} line={who.line} />
        </div>
      </div>
    );
  }
  return (
    <div>
      {head}
      <Banners model={model} />
      <div className="mt-8">
        {checked === null ? (
          <WordsForm
            initial={form}
            onChecked={(f, o) => {
              setForm(f);
              setChecked(o);
            }}
          />
        ) : (
          <CheckAndSend model={model} opportunity={checked} onEdit={() => setChecked(null)} />
        )}
      </div>
      <SentList model={model} />
      <Limits />
    </div>
  );
}

function Back() {
  return (
    <Link href={OPPORTUNITIES_PATHS.home} className="mb-6 inline-flex min-h-11 items-center gap-2 font-semibold text-primary hover:underline">
      <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} />
      {P.back}
    </Link>
  );
}

/** The frame of the page: the app's shell on the open account. Exported for the sample, which puts its own model above it. */
export function PrivateFrame({ children }: { children: ReactNode }) {
  return (
    <AppShell place="inside">
      <div className="page py-8 lg:py-12">
        <Back />
        {children}
      </div>
    </AppShell>
  );
}

// The route, on the open account. Nothing here imports the sample fixture (sample_private.ts): only
// a page added for screenshots does, never a route of the app.
export const PrivateOpportunityRoute = () => (
  <AppShell place="inside">
    <LivePrivate>
      <div className="page py-8 lg:py-12">
        <Back />
        <PrivateBody />
      </div>
    </LivePrivate>
  </AppShell>
);
