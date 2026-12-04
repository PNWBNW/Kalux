"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { checkResumeDisclosure } from "@kalux/core";
import { type EditRefusal, showKept } from "../../resume/service";
import { AppShell } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { Banner } from "../app/Field";
import { Button, buttonClass } from "../ui/Button";
import { StateTag, VisibilityTag } from "../ui/Tag";
import { GROUP_HEADINGS, RESUME } from "./copy";
import { LiveResume, type ResumeModel, useResumeModel } from "./model";
import { FactCheck, FactText, ReaderView, ResumeTabs, SampleMark, Status, TEXTAREA, byGroup } from "./parts";
import { RESUME_PATHS } from "./paths";
import { Gate } from "./ResumePage";

// "Show facts": the worker picks facts and sees exactly what a reader will see (the reader's own
// check, run on the very text they will be given) and what stays hidden. Then they copy the text
// or save it as a file. Nothing is sent from here.

/**
 * A resume with no root yet: its root being made, or why it could not be, with a way to ask
 * again. Never left on "Reading" after a refusal.
 */
export function Uncommitted({ preparing, refused, onRetry }: { preparing: boolean; refused: EditRefusal | "unexpected" | null; onRetry: () => void }) {
  if (refused && !preparing) {
    return (
      <Banner kind="warning" title={RESUME.show.prepareFailed}>
        <p>{RESUME.refusal[refused]}</p>
        <Button variant="secondary" className="mt-3" onClick={onRetry}>
          {RESUME.show.tryAgain}
        </Button>
      </Banner>
    );
  }
  return (
    <p role="status" className="text-muted">
      {preparing ? RESUME.show.preparing : RESUME.loading}
    </p>
  );
}

function Chooser({ model, initialChosen }: { model: ResumeModel; initialChosen?: readonly number[] }) {
  const id = useId();
  const kept = model.kept;
  const [chosen, setChosen] = useState<ReadonlySet<number>>(() => new Set(initialChosen ?? []));
  const [status, setStatus] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [prepareRefused, setPrepareRefused] = useState<EditRefusal | "unexpected" | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const asked = useRef(false);
  const facts = kept?.facts ?? [];
  const listKey = facts.map((f) => JSON.stringify(f)).join("\n");
  const lastList = useRef(listKey);

  // A choice is of places in one list: when the list changes, start again.
  useEffect(() => {
    if (lastList.current === listKey) return;
    lastList.current = listKey;
    setChosen(new Set());
  }, [listKey]);

  // A resume shown for the first time gets its commitment here, kept in the vault before anything is shown.
  // It is asked for once; a refusal is shown with a way to ask again, never left on "Reading".
  const prepare = useCallback(() => {
    asked.current = true;
    setPreparing(true);
    setPrepareRefused(null);
    model
      .edit({ kind: "prepare" })
      .then((out) => setPrepareRefused(out.ok ? null : out.reason))
      .catch(() => setPrepareRefused("unexpected"))
      .finally(() => setPreparing(false));
  }, [model]);

  useEffect(() => {
    if (!kept || kept.commitment || kept.facts.length === 0 || asked.current) return;
    prepare();
  }, [kept, prepare]);

  const shown = useMemo(() => (kept && kept.commitment && chosen.size > 0 ? showKept(kept, [...chosen]) : null), [kept, chosen]);
  const reader = useMemo(() => (shown?.ok ? checkResumeDisclosure(shown.value.text) : null), [shown]);

  if (!kept) return null;
  if (facts.length === 0) {
    return (
      <EmptyState title={RESUME.show.noFacts.title} line={RESUME.show.noFacts.line}>
        <Link href={RESUME_PATHS.mine} className={buttonClass("secondary", "medium", "mt-4")}>
          {RESUME.show.addFacts}
        </Link>
      </EmptyState>
    );
  }
  if (!kept.commitment) return <Uncommitted preparing={preparing} refused={prepareRefused} onRetry={prepare} />;

  const toggle = (i: number, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(i);
    else next.delete(i);
    setChosen(next);
    setStatus("");
  };
  const hidden = facts.flatMap((f, i) => (chosen.has(i) ? [] : [{ fact: f, index: i }]));
  const text = shown?.ok ? shown.value.text : "";

  async function copy() {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setStatus(RESUME.show.copied);
    } catch {
      setStatus(RESUME.show.copyFailed);
      textRef.current?.focus();
      textRef.current?.select();
    }
  }

  function save() {
    if (!text) return;
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = RESUME.show.fileName;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
      <div className="min-w-0">
        <fieldset>
          <legend className="text-step-3 font-bold">{RESUME.show.legend}</legend>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setChosen(new Set(facts.map((_, i) => i)))}>
              {RESUME.show.all}
            </Button>
            <Button variant="quiet" onClick={() => setChosen(new Set())}>
              {RESUME.show.none}
            </Button>
          </div>
          <div className="mt-5 grid gap-6">
            {byGroup(facts, (f) => f).map(({ group, items }) => (
              <div key={group}>
                <p className="text-step--2 font-semibold tracking-[0.12em] text-muted uppercase">{RESUME.show.group(GROUP_HEADINGS[group], items.length)}</p>
                <div className="mt-2 grid gap-3">
                  {items.map(({ item, index }) => (
                    <FactCheck key={index} id={`${id}-fact-${index}`} fact={item} checked={chosen.has(index)} onChange={(on) => toggle(index, on)} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </fieldset>

        <section aria-labelledby={`${id}-hidden`} className="mt-10">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id={`${id}-hidden`} className="text-step-3 font-bold">
              {RESUME.show.hiddenHeading}
            </h2>
            <VisibilityTag kind="private" label={RESUME.kept} />
          </div>
          <p className="mt-2 text-muted">{RESUME.show.hiddenMine(hidden.length)}</p>
          {hidden.length > 0 ? (
            <ul className="mt-3 grid gap-2">
              {hidden.map(({ fact, index }) => (
                <li key={index} className="rounded-md border border-dashed border-line-strong px-4 py-3">
                  <FactText fact={fact} />
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>

      <div className="min-w-0">
        <section aria-labelledby={`${id}-reader`}>
          <h2 id={`${id}-reader`} className="text-step-3 font-bold">
            {RESUME.show.readerHeading}
          </h2>
          <p role="status" className="mt-2 text-step--1 text-muted">
            {RESUME.show.readerCount(chosen.size)}
          </p>
          <div className="mt-4">
            {chosen.size === 0 ? (
              <Banner kind="info">
                <p>{RESUME.show.nothing}</p>
              </Banner>
            ) : shown && !shown.ok ? (
              <Banner kind="warning">
                <p>{shown.reason === "repeated_fact" ? RESUME.show.repeated : RESUME.refusal[shown.reason]}</p>
              </Banner>
            ) : reader ? (
              <ReaderView result={reader} headingLevel={3} />
            ) : null}
          </div>
          <h3 className="mt-8 text-step-1 font-bold">{RESUME.show.learns}</h3>
          <ul className="mt-2 grid max-w-text list-disc gap-1 pl-5 text-muted">
            {RESUME.show.learnsItems.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </section>

        <section aria-labelledby={`${id}-give`} className="mt-10">
          <h2 id={`${id}-give`} className="text-step-3 font-bold">
            {RESUME.show.giveHeading}
          </h2>
          <p className="mt-2 max-w-text text-muted">{RESUME.show.give}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button onClick={() => void copy()} disabled={!text}>
              {RESUME.show.copy}
            </Button>
            <Button variant="secondary" onClick={save} disabled={!text}>
              {RESUME.show.save}
            </Button>
          </div>
          <div className="mt-2">
            <Status>{status}</Status>
          </div>
          {text ? (
            <div className="mt-3">
              <label htmlFor={`${id}-text`} className="block font-semibold text-text">
                {RESUME.show.textLabel}
              </label>
              <p id={`${id}-size`} className="mt-1 text-step--1 text-muted">
                {RESUME.show.size(text.length)}
              </p>
              <textarea ref={textRef} id={`${id}-text`} readOnly rows={4} value={text} aria-describedby={`${id}-size`} className={`${TEXTAREA} font-mono text-step--1 break-all`} />
            </div>
          ) : null}
          <div className="mt-6 rounded-md border border-dashed border-line-strong bg-surface p-4">
            <StateTag label={RESUME.beingBuilt} />
            <p className="mt-2 max-w-text text-step--1 text-muted">{RESUME.show.applyNote}</p>
          </div>
        </section>
      </div>
    </div>
  );
}

/** The page's body over whichever model is above it (the live one, or the sample for screenshots). */
export function ShowBody({ initialChosen }: { initialChosen?: readonly number[] }) {
  const model = useResumeModel();
  if (!model) return null;
  return (
    <div className="page py-8 lg:py-12">
      <SampleMark model={model} />
      <ResumeTabs worker={model.role === null || model.role === "worker"} />
      <h1 className="text-step-4 font-extrabold">{RESUME.show.heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{RESUME.show.text}</p>
      <div className="mt-8">
        <Gate model={model}>
          <Chooser model={model} initialChosen={initialChosen} />
        </Gate>
      </div>
    </div>
  );
}

export function ShowPage() {
  return (
    <AppShell place="inside">
      <LiveResume>
        <ShowBody />
      </LiveResume>
    </AppShell>
  );
}
