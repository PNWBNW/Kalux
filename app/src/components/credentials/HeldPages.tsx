"use client";

// The worker's credentials pages (slice C5): "Your credentials" (what is kept, asked for and
// arrived, each kept one with its status read from the network), "Show a credential" (chosen
// fields, the account named or not, and the reader's own check run on the very text a reader
// will be given) and "Check a credential" (the reader's page: paste or open a file). Nothing here
// writes, signs or sends.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ChangeEvent, type FormEvent, type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { CREDENTIAL_FIELDS, MAX_PRESENTATION_CHARS, type CredentialKind } from "@kalux/core";
import type { Held, HeldRow, Shown } from "../../credentials/held";
import type { ReaderOutcome } from "../../credentials/reader";
import { EmptyState } from "../app/EmptyState";
import { Banner, CheckField, FieldError } from "../app/Field";
import { threadHref } from "../messages/copy";
import type { ShownName } from "../../account/chain_names";
import { ChainName, NameText, RefusedLine } from "../names/ChainName";
import { TEXTAREA } from "../resume/parts";
import { Button, buttonClass } from "../ui/Button";
import { SampleTag, StateTag, StatusTag, VisibilityTag } from "../ui/Tag";
import { FactsList, valueText } from "./CredentialsPages";
import { CHAIN_NAME } from "../names/copy";
import { CREDENTIALS, CREDENTIALS_PATHS, kindLabel } from "./copy";
import { HELD, HELD_PATHS, dayOf, showHref } from "./held_copy";
import type { HeldModel } from "./held_model";

const H = HELD;

export function HeldMark({ model }: { model: Pick<HeldModel, "sample"> }) {
  return model.sample ? (
    <div className="mb-6 flex flex-wrap items-start gap-3 rounded-md border border-dashed border-line-strong bg-surface p-4">
      <SampleTag label={H.sample} />
      <p className="min-w-0 flex-1 text-step--1 text-muted">{H.sampleNote}</p>
    </div>
  ) : null;
}

/** The credentials pages as tabs: a person's list and the check; a business's list and the check. */
export function CredentialTabs({ vouches }: { vouches: boolean }) {
  const pathname = usePathname() ?? "";
  const here = pathname.endsWith("/") ? pathname : `${pathname}/`;
  const tabs = [vouches ? { href: CREDENTIALS_PATHS.vouched, label: H.tabs.vouched } : { href: HELD_PATHS.mine, label: H.tabs.mine }, { href: HELD_PATHS.check, label: H.tabs.check }];
  return (
    <nav aria-label={H.tabs.label} className="mb-6 border-b border-line">
      <ul className="flex flex-wrap gap-1">
        {tabs.map((t) => (
          <li key={t.href}>
            <Link
              href={t.href}
              aria-current={here.endsWith(t.href) ? "page" : undefined}
              className="inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-step--1 font-semibold text-muted hover:text-primary aria-[current=page]:border-primary aria-[current=page]:text-text"
            >
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Frame({ model, heading, lead, children }: { model: HeldModel; heading: string; lead: string; children: ReactNode }) {
  return (
    <div className="page py-8 lg:py-12">
      <HeldMark model={model} />
      <CredentialTabs vouches={model.kind === "business"} />
      <h1 className="text-step-4 font-extrabold">{heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{lead}</p>
      <div className="mt-8">{children}</div>
    </div>
  );
}

// ---- The reader's report ---------------------------------------------------------------------------

/** What a reader sees of a credential: why it was refused, why nothing can be said, or the report in core's words. */
export function ReaderReport({ outcome, headingLevel = 2, headingId }: { outcome: ReaderOutcome; headingLevel?: 2 | 3 | 4; headingId?: string }) {
  const Hd = `h${headingLevel}` as "h2";
  if (outcome.state === "refused") {
    return (
      <div tabIndex={-1} id={headingId} className="outline-none">
        <Banner kind="error" title={H.check.refusedTitle}>
          <p>{H.check.refused[outcome.reason]}</p>
          <p className="mt-1">{H.check.refusedAll}</p>
        </Banner>
      </div>
    );
  }
  if (outcome.state === "unknown") {
    return (
      <div tabIndex={-1} id={headingId} className="outline-none">
        <Banner kind={outcome.reason === "not_live" ? "info" : "warning"} title={H.check.unknownTitle[outcome.reason]}>
          <p>{H.check.unknown[outcome.reason]}</p>
        </Banner>
      </div>
    );
  }
  const w = outcome.words;
  // A name this app keeps back is never the heading: the issuing account stands in its place (chain_names.ts).
  const kept: ShownName = { kind: "account", account: w.issuer, refusal: { reason: "app", word: "", exact: false } };
  return (
    <div className="grid gap-6">
      <div tabIndex={-1} id={headingId} className="outline-none">
        {w.setApart ? (
          <Banner kind="warning" title={H.check.setApartTitle}>
            <p>{H.check.setApartText}</p>
          </Banner>
        ) : w.standing !== "active" ? (
          <Banner kind="warning" title={H.check.revokedTitle[w.standing]}>
            <p>{H.check.revokedText[w.standing]}</p>
          </Banner>
        ) : w.expired ? (
          <Banner kind="warning" title={H.check.expiredTitle}>
            <p>{H.check.expiredText}</p>
          </Banner>
        ) : (
          <Banner kind="success" title={H.check.okTitle}>
            <p>{H.check.okText}</p>
          </Banner>
        )}
      </div>
      {w.warnings.length > 0 ? (
        <Banner kind="warning" title={H.check.warningsHeading}>
          <ul className="grid list-disc gap-1 pl-5 [overflow-wrap:anywhere]">
            {w.warnings.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </Banner>
      ) : null}
      <section className="rounded-md border border-line bg-surface p-4 sm:p-5">
        {w.named === "name" ? (
          <Hd className="text-step-2 font-bold [overflow-wrap:anywhere]">{w.heading}</Hd>
        ) : (
          <>
            <Hd className="text-step-2 font-bold [overflow-wrap:anywhere]">
              <NameText shown={kept} /> {H.check.says}
            </Hd>
            <RefusedLine shown={kept} />
          </>
        )}
        <dl className="mt-3 grid gap-2">
          {w.facts.map((f) => (
            <div key={`${f.label}:${f.value}`} className="grid gap-x-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
              <dt className="text-step--1 font-semibold text-muted">{f.label}</dt>
              <dd className="min-w-0 whitespace-pre-line text-text [overflow-wrap:anywhere]">{f.value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section>
        <Hd className="text-step-1 font-bold">{H.check.notesHeading}</Hd>
        <ul className="mt-2 grid max-w-text list-disc gap-1 pl-5 text-muted [overflow-wrap:anywhere]">
          {w.notes.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </section>
      <section>
        <Hd className="text-step-1 font-bold">{H.check.limitsHeading}</Hd>
        <ul className="mt-2 grid max-w-text list-disc gap-1 pl-5 text-muted">
          {H.check.limits.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

// ---- Your credentials ------------------------------------------------------------------------------

function HeldItem({ row }: { row: HeldRow }) {
  const s = row.status;
  return (
    <li className="rounded-md border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-step-1 font-bold">{kindLabel(row.kind)}</p>
        {s.state === "active" ? <StatusTag label={H.mine.status.active} /> : s.state === "not_live" ? <StateTag label={H.mine.status.not_live} /> : <VisibilityTag kind="shown" label={H.mine.status[s.state]} />}
      </div>
      <p className="mt-1 text-step--1 text-muted">
        {H.mine.from} <ChainName name={row.issuerName} account={row.issuer} />
      </p>
      <p className="mt-1 text-step--1 text-muted">{H.mine.keptAt(dayOf(row.keptAt))}</p>
      <div className="mt-3">
        <FactsList facts={row.facts} />
      </div>
      <p className="mt-3 max-w-text text-step--1 text-muted">{H.mine.statusLine(s)}</p>
      {s.state === "active" || s.state === "replaced" || s.state === "withdrawn" ? <p className="mt-1 max-w-text text-step--1 text-muted">{H.mine.nameNow[s.name]}</p> : null}
      <Link href={showHref(row.ref)} className={buttonClass("secondary", "medium", "mt-4")}>
        {H.mine.show}
      </Link>
    </li>
  );
}

/** "Your credentials", from what was read: the kept ones, the asks waiting and what arrived. */
export function MineView({ model, held, failure }: { model: HeldModel; held: Held | null; failure: string | null }) {
  if (model.kind === "business") {
    return (
      <EmptyState title={H.mine.business.title} line={H.mine.business.text}>
        <Link href={CREDENTIALS_PATHS.vouched} className={buttonClass("secondary", "medium", "mt-4")}>
          {H.tabs.vouched}
        </Link>
      </EmptyState>
    );
  }
  return (
    <div className="grid gap-10">
      {!model.open ? (
        <Banner kind="info" title={H.notLive.title}>
          <p>{H.notLive.text}</p>
        </Banner>
      ) : null}
      {failure ? <Banner kind="error" title={H.damaged} /> : null}
      {held === null && !failure ? (
        <p role="status" className="text-muted">
          {H.reading}
        </p>
      ) : null}
      {held ? (
        <>
          <section aria-labelledby="held-kept">
            <div className="flex flex-wrap items-center gap-3">
              <h2 id="held-kept" className="text-step-3 font-bold">
                {H.mine.keptHeading(held.kept.length)}
              </h2>
              <VisibilityTag kind="private" label={H.tabs.mine} />
            </div>
            {held.kept.length === 0 ? (
              <div className="mt-4">
                <EmptyState title={H.mine.empty} line={H.mine.emptyLine} tag={model.open ? undefined : H.beingBuilt} />
              </div>
            ) : (
              <ul className="mt-4 grid gap-4">
                {held.kept.map((row) => (
                  <HeldItem key={row.ref} row={row} />
                ))}
              </ul>
            )}
          </section>

          {held.arrived.length > 0 ? (
            <section aria-labelledby="held-arrived">
              <h2 id="held-arrived" className="text-step-3 font-bold">
                {H.mine.arrivedHeading}
              </h2>
              <p className="mt-2 max-w-text text-muted">{H.mine.arrivedLine}</p>
              <ul className="mt-4 grid gap-3">
                {held.arrived.map((a) => (
                  <li key={a.messageId} className="rounded-md border border-dashed border-line-strong p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">{a.facts ? kindLabel(a.facts.kind) : H.mine.setAside}</p>
                      <VisibilityTag kind="shown" label={H.mine.arrivedState[a.state] ?? H.mine.setAside} />
                    </div>
                    {(a.state === "ready" || a.state === "waiting") && a.issuerName ? (
                      <p className="mt-1 text-step--1 text-muted">
                        {H.mine.from} <ChainName name={a.issuerName} account={a.them} />
                      </p>
                    ) : (
                      <>
                        <p className="mt-1 text-step--1 text-muted [overflow-wrap:anywhere]">
                          {H.mine.fromAccount} <span className="font-mono">{a.them ?? CHAIN_NAME.noAccount}</span>
                        </p>
                        <p className="mt-1 max-w-text text-step--1 text-muted">{CREDENTIALS.panel.person.states[a.state]}</p>
                      </>
                    )}
                    <Link href={threadHref(a.conversationId)} className="mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
                      {H.mine.openConversation}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {held.asks.length > 0 ? (
            <section aria-labelledby="held-asks">
              <h2 id="held-asks" className="text-step-3 font-bold">
                {H.mine.asksHeading(held.asks.length)}
              </h2>
              <p className="mt-2 max-w-text text-muted">{H.mine.asksLine}</p>
              <ul className="mt-4 grid gap-3">
                {held.asks.map((a) => (
                  <li key={a.ref} className="rounded-md border border-line p-4">
                    <p className="font-semibold">{kindLabel(a.kind)}</p>
                    <p className="mt-1 text-step--1 text-muted">{H.mine.askedAt(dayOf(a.askedAt))}</p>
                    <Link href={threadHref(a.conversationId)} className="mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
                      {H.mine.openConversation}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}

      <section aria-labelledby="held-privacy">
        <h2 id="held-privacy" className="text-step-2 font-bold">
          {H.mine.privacyHeading}
        </h2>
        <ul className="mt-2 grid max-w-text list-disc gap-1 pl-5 text-muted">
          {H.mine.privacy.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <Link href={HELD_PATHS.check} className="mt-4 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
          {H.mine.checkLink}
        </Link>
      </section>
    </div>
  );
}

export function MinePage({ model, preset = null }: { model: HeldModel; preset?: Held | null }) {
  const [held, setHeld] = useState<Held | null>(preset);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    if (model.kind === "business") return;
    let stop = false;
    void model.read().then((r) => {
      if (stop) return;
      if (r.ok) setHeld(r);
      else setFailure(r.reason);
    });
    return () => {
      stop = true;
    };
  }, [model]);
  return (
    <Frame model={model} heading={H.mine.heading} lead={H.mine.lead}>
      <MineView model={model} held={held} failure={failure} />
    </Frame>
  );
}

// ---- Show ------------------------------------------------------------------------------------------

/** The places of a kind's fields a worker can choose: 1 to its last. */
const placesOf = (kind: CredentialKind) => CREDENTIAL_FIELDS[kind].map((f, i) => ({ place: i + 1, field: f }));

/** What the Show page starts from before its own reads: for a page rendered without a browser (the tests). */
export type ShowPreset = { readonly row: Omit<HeldRow, "status"> | "none"; readonly shown: Shown | null; readonly outcome: ReaderOutcome | null };

/** The Show page for one kept credential, from its vault reference. `initial` chooses fields at once (the sample). */
export function ShowView({
  model,
  credentialRef,
  initial,
  initialBind = false,
  preset,
}: {
  model: HeldModel;
  credentialRef: string | null;
  initial?: readonly number[];
  initialBind?: boolean;
  preset?: ShowPreset;
}) {
  const id = useId();
  const [row, setRow] = useState<Omit<HeldRow, "status"> | null | "none">(preset?.row ?? null);
  const [chosen, setChosen] = useState<ReadonlySet<number>>(() => new Set(initial ?? []));
  const [bind, setBind] = useState(initialBind);
  const [shown, setShown] = useState<Shown | null>(preset?.shown ?? null);
  const [outcome, setOutcome] = useState<ReaderOutcome | null>(preset?.outcome ?? null);
  const [status, setStatus] = useState("");
  const textRef = useRef<HTMLTextAreaElement>(null);
  const asked = useRef(0);

  useEffect(() => {
    if (credentialRef === null) {
      setRow("none");
      return;
    }
    let stop = false;
    void model.credential(credentialRef).then((r) => {
      if (!stop) setRow(r.ok ? r.row : "none");
    });
    return () => {
      stop = true;
    };
  }, [model, credentialRef]);

  const choice = useMemo(() => [...chosen].sort((a, b) => a - b), [chosen]);
  const run = useCallback(async () => {
    if (credentialRef === null || choice.length === 0) {
      setShown(null);
      setOutcome(null);
      return;
    }
    const mine = ++asked.current;
    const s = await model.show(credentialRef, choice, bind);
    if (mine !== asked.current) return;
    setShown(s);
    setOutcome(null);
    if (!s.ok) return;
    const o = await model.check(s.text);
    if (mine === asked.current) setOutcome(o);
  }, [model, credentialRef, choice, bind]);

  useEffect(() => {
    if (row === null || row === "none") return;
    void run();
  }, [row, run]);

  if (row === null)
    return (
      <p role="status" className="text-muted">
        {H.reading}
      </p>
    );
  if (row === "none")
    return (
      <EmptyState title={H.show.none.title} line={H.show.none.line}>
        <Link href={HELD_PATHS.mine} className={buttonClass("secondary", "medium", "mt-4")}>
          {H.show.back}
        </Link>
      </EmptyState>
    );

  const text = shown?.ok ? shown.text : "";
  const places = placesOf(row.kind);

  async function copy() {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setStatus(H.show.copied);
    } catch {
      setStatus(H.show.copyFailed);
      textRef.current?.focus();
      textRef.current?.select();
    }
  }

  function save() {
    if (!text) return;
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = H.show.fileName;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  const toggle = (place: number, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(place);
    else next.delete(place);
    setChosen(next);
    setStatus("");
  };

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
      <div className="min-w-0">
        <p className="text-step-1 font-bold">{kindLabel(row.kind)}</p>
        <p className="mt-1 text-step--1 text-muted">
          {H.mine.from} <ChainName name={row.issuerName} account={row.issuer} />
        </p>
        <fieldset className="mt-6" aria-describedby={`${id}-hint`}>
          <legend className="text-step-3 font-bold">{H.show.legend}</legend>
          <p id={`${id}-hint`} className="mt-1 max-w-text text-step--1 text-muted">
            {H.show.hint}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setChosen(new Set(places.map((p) => p.place)))}>
              {H.show.all}
            </Button>
            <Button variant="quiet" onClick={() => setChosen(new Set())}>
              {H.show.noneChosen}
            </Button>
          </div>
          <div className="mt-4 rounded-md border border-dashed border-line-strong p-4">
            <p className="text-step--2 font-semibold tracking-[0.12em] text-muted uppercase">{H.show.alwaysHeading}</p>
            <p className="mt-1 text-text">{H.show.always(kindLabel(row.kind), row.facts.expires === "" ? H.show.noExpiry : H.show.expires(row.facts.expires))}</p>
          </div>
          <div className="mt-4 grid gap-3">
            {places.map(({ place, field }) => {
              const value = row.facts.fields[field.name] ?? "";
              return (
                <CheckField
                  key={place}
                  id={`${id}-place-${place}`}
                  label={field.label}
                  hint={valueText(field, value)}
                  checked={chosen.has(place)}
                  onChange={(e) => toggle(place, e.target.checked)}
                />
              );
            })}
          </div>
        </fieldset>
        <div className="mt-6">
          <CheckField id={`${id}-bind`} label={H.show.bind} hint={H.show.bindHint} checked={bind} onChange={(e) => setBind(e.target.checked)} />
        </div>
      </div>

      <div className="min-w-0">
        <section aria-labelledby={`${id}-reader`}>
          <h2 id={`${id}-reader`} className="text-step-3 font-bold">
            {H.show.readerHeading}
          </h2>
          <p role="status" className="mt-2 text-step--1 text-muted">
            {H.show.readerCount(chosen.size)}
          </p>
          <div className="mt-4">
            {chosen.size === 0 ? (
              <Banner kind="info">
                <p>{H.show.nothing}</p>
              </Banner>
            ) : shown && !shown.ok ? (
              <Banner kind="warning">
                <p>{H.show.refusals[shown.reason]}</p>
              </Banner>
            ) : outcome ? (
              <ReaderReport outcome={outcome} headingLevel={3} />
            ) : (
              <p role="status" className="text-muted">
                {H.show.checking}
              </p>
            )}
          </div>
          <h3 className="mt-8 text-step-1 font-bold">{H.show.learnsHeading}</h3>
          <ul className="mt-2 grid max-w-text list-disc gap-1 pl-5 text-muted">
            {H.show.learns.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>

        <section aria-labelledby={`${id}-give`} className="mt-10">
          <h2 id={`${id}-give`} className="text-step-3 font-bold">
            {H.show.giveHeading}
          </h2>
          <p className="mt-2 max-w-text text-muted">{H.show.give}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button onClick={() => void copy()} disabled={!text}>
              {H.show.copy}
            </Button>
            <Button variant="secondary" onClick={save} disabled={!text}>
              {H.show.save}
            </Button>
          </div>
          <p role="status" aria-live="polite" className="mt-2 min-h-6 text-step--1 font-medium text-success">
            {status}
          </p>
          {text ? (
            <div className="mt-3">
              <label htmlFor={`${id}-text`} className="block font-semibold text-text">
                {H.show.textLabel}
              </label>
              <p id={`${id}-size`} className="mt-1 text-step--1 text-muted">
                {H.show.size(text.length)}
              </p>
              <textarea ref={textRef} id={`${id}-text`} readOnly rows={4} value={text} aria-describedby={`${id}-size`} className={`${TEXTAREA} font-mono text-step--1 break-all`} />
            </div>
          ) : null}
          <p className="mt-6 max-w-text text-step--1 text-muted">{H.show.applyNote}</p>
          <div className="mt-4 rounded-md border border-dashed border-line-strong bg-surface p-4">
            <StateTag label={H.show.sendTag} />
            <p className="mt-2 max-w-text text-step--1 text-muted">{H.show.sendNote}</p>
          </div>
        </section>
      </div>
    </div>
  );
}

export function ShowPageView({
  model,
  credentialRef,
  initial,
  initialBind,
  preset,
}: {
  model: HeldModel;
  credentialRef: string | null;
  initial?: readonly number[];
  initialBind?: boolean;
  preset?: ShowPreset;
}) {
  return (
    <Frame model={model} heading={H.show.heading} lead={H.show.lead}>
      <Link href={HELD_PATHS.mine} className="mb-6 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
        {H.show.back}
      </Link>
      <ShowView model={model} credentialRef={credentialRef} initial={initial} initialBind={initialBind} preset={preset} />
    </Frame>
  );
}

// ---- Check -----------------------------------------------------------------------------------------

/** The reader's form and its result. `initial` fills the box and checks it at once (the sample uses it). */
export function Checker({ model, initial, preset = null }: { model: HeldModel; initial?: string; preset?: ReaderOutcome | null }) {
  const id = useId();
  const [text, setText] = useState(initial ?? "");
  const [outcome, setOutcome] = useState<ReaderOutcome | null>(preset);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const asked = useRef(0);

  const run = useCallback(
    async (given: string, focus: boolean) => {
      const mine = ++asked.current;
      setBusy(true);
      setOutcome(null);
      const o = await model.check(given);
      if (mine !== asked.current) return;
      setOutcome(o);
      setBusy(false);
      if (focus) requestAnimationFrame(() => document.getElementById(`${id}-result`)?.focus());
    },
    [model, id],
  );

  useEffect(() => {
    if (initial) void run(initial, false);
  }, [initial, run]);

  function check(e?: FormEvent) {
    e?.preventDefault();
    if (text.trim() === "") {
      setOutcome(null);
      setProblem(H.check.nothing);
      return;
    }
    setProblem(null);
    void run(text, true);
  }

  async function open(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setOutcome(null);
    // UTF-8 takes up to four bytes a character; anything larger cannot be a credential.
    if (file.size > MAX_PRESENTATION_CHARS * 4) {
      setProblem(H.check.fileTooBig);
      return;
    }
    try {
      const read = await file.text();
      setText(read);
      setProblem(null);
      void run(read, true);
    } catch {
      setProblem(H.check.fileUnreadable);
    }
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
      <form onSubmit={check} noValidate className="min-w-0">
        <label htmlFor={`${id}-text`} className="block font-semibold text-text">
          {H.check.pasteLabel}
        </label>
        <p id={`${id}-hint`} className="mt-1 max-w-text text-step--1 text-muted">
          {H.check.pasteHint}
        </p>
        <textarea
          id={`${id}-text`}
          rows={8}
          value={text}
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value);
            setProblem(null);
          }}
          aria-invalid={problem ? true : undefined}
          aria-describedby={[`${id}-hint`, problem ? `${id}-error` : ""].filter(Boolean).join(" ")}
          className={`${TEXTAREA} font-mono text-step--1 break-all`}
        />
        {problem ? <FieldError id={`${id}-error`}>{problem}</FieldError> : null}
        <div className="mt-4">
          <label htmlFor={`${id}-file`} className="block font-semibold text-text">
            {H.check.file}
          </label>
          <input
            id={`${id}-file`}
            type="file"
            accept="application/json,.json,text/plain"
            onChange={(e) => void open(e)}
            className="mt-2 block min-h-11 w-full max-w-full text-step--1 text-text file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-md file:border file:border-line-strong file:bg-surface file:px-4 file:font-semibold file:text-text"
          />
        </div>
        <div className="mt-5 flex flex-wrap gap-3">
          <Button type="submit" disabled={busy}>
            {busy ? H.check.checking : H.check.check}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              asked.current++;
              setText("");
              setOutcome(null);
              setProblem(null);
              setBusy(false);
            }}
          >
            {H.check.clear}
          </Button>
        </div>
      </form>
      <div className="min-w-0" aria-live="polite">
        {outcome ? <ReaderReport outcome={outcome} headingId={`${id}-result`} /> : null}
      </div>
    </div>
  );
}

export function CheckPageView({ model, initial, preset }: { model: HeldModel; initial?: string; preset?: ReaderOutcome | null }) {
  return (
    <Frame model={model} heading={H.check.heading} lead={H.check.lead}>
      <Checker model={model} initial={initial} preset={preset} />
    </Frame>
  );
}
