"use client";

import Link from "next/link";
import { type ReactNode, useRef, useState } from "react";
import { MAX_RESUME_FACTS, factTextBytes, rootText } from "@kalux/core";
import { type Edit, rootOf } from "../../resume/service";
import { AppShell } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { Banner } from "../app/Field";
import { Button, buttonClass } from "../ui/Button";
import { VisibilityTag } from "../ui/Tag";
import { GROUP_HEADINGS, RESUME } from "./copy";
import { LiveResume, type ResumeModel, useResumeModel } from "./model";
import { FactForm, FactText, type FormOutcome, ResumeTabs, SampleMark, Status, byGroup, factLabel } from "./parts";
import { RESUME_PATHS } from "./paths";

// "Your resume": the worker adds, edits and removes facts, all kept in the vault, and sees the
// root their facts are shown under, with what that root means for who can match what.

export function NotWorker() {
  return (
    <Banner kind="info" title={RESUME.notWorker.title}>
      <p>{RESUME.notWorker.text}</p>
      <Link href={RESUME_PATHS.check} className="mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
        {RESUME.nav.check}
      </Link>
    </Banner>
  );
}

/** What every resume page shows before its own body: whether there is anything to work on. */
export function Gate({ model, children }: { model: ResumeModel; children: ReactNode }) {
  if (model.role !== null && model.role !== "worker") return <NotWorker />;
  if (model.problem) {
    return (
      <Banner kind="error">
        <p>{RESUME.damaged}</p>
      </Banner>
    );
  }
  if (!model.kept) return <p className="text-muted" role="status">{RESUME.loading}</p>;
  return <>{children}</>;
}

function Facts({ model }: { model: ResumeModel }) {
  const kept = model.kept;
  const [editing, setEditing] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [status, setStatus] = useState("");
  const [refused, setRefused] = useState<string | null>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  if (!kept) return null;
  const facts = kept.facts;
  const root = rootOf(kept);
  const full = facts.length >= MAX_RESUME_FACTS;

  const run = async (edit: Edit, done: string): Promise<FormOutcome> => {
    setStatus("");
    setRefused(null);
    const out = await model.edit(edit);
    if (out.ok) setStatus(done);
    else if (out.reason !== "invalid") setRefused(RESUME.refusal[out.reason]);
    return out;
  };

  return (
    <>
      <p className="mt-4 text-step--1 text-muted">
        {RESUME.mine.count(facts.length)} · {RESUME.mine.bytes(factTextBytes(facts))}
      </p>
      <div className="mt-2">
        <Status>{status}</Status>
      </div>
      {refused ? (
        <div className="mt-2">
          <Banner kind="warning">
            <p>{refused}</p>
          </Banner>
        </div>
      ) : null}

      <section aria-labelledby="facts-heading" className="mt-6">
        <h2 id="facts-heading" ref={listHeading} tabIndex={-1} className="sr-only outline-none">
          {RESUME.mine.heading}
        </h2>
        {facts.length === 0 ? (
          <EmptyState title={RESUME.mine.empty.title} line={RESUME.mine.empty.line} />
        ) : (
          <div className="grid gap-8">
            {byGroup(facts, (f) => f).map(({ group, items }) => (
              <section key={group} aria-labelledby={`group-${group}`}>
                <h3 id={`group-${group}`} className="text-step-2 font-bold">
                  {GROUP_HEADINGS[group]}
                </h3>
                <ul className="mt-3 grid gap-3">
                  {items.map(({ item: fact, index }) => (
                    <li key={`${index}-${factLabel(fact)}`}>
                      {editing === index ? (
                        <FactForm
                          heading={RESUME.form.editHeading}
                          kind={fact.kind}
                          initial={fact.fields}
                          submitLabel={RESUME.form.save}
                          submit={(f) => run({ kind: "replace", index, fact: f }, RESUME.mine.saved)}
                          onCancel={() => setEditing(null)}
                          onDone={(out) => {
                            if (out.ok) setEditing(null);
                          }}
                        />
                      ) : (
                        <div className="flex flex-col gap-3 rounded-md border border-line bg-surface px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                          <FactText fact={fact} />
                          {confirming === index ? (
                            <div className="flex shrink-0 flex-wrap items-center gap-2" role="group" aria-label={RESUME.mine.confirmRemove}>
                              <span className="font-semibold">{RESUME.mine.confirmRemove}</span>
                              <Button
                                variant="secondary"
                                autoFocus
                                onClick={async () => {
                                  setConfirming(null);
                                  const out = await run({ kind: "remove", index }, RESUME.mine.removed);
                                  if (out.ok) listHeading.current?.focus();
                                }}
                              >
                                {RESUME.mine.confirmYes}
                              </Button>
                              <Button variant="quiet" onClick={() => setConfirming(null)}>
                                {RESUME.mine.confirmNo}
                              </Button>
                            </div>
                          ) : (
                            <div className="flex shrink-0 gap-2">
                              <Button variant="secondary" aria-label={RESUME.mine.editLabel(factLabel(fact))} onClick={() => setEditing(index)} disabled={editing !== null}>
                                {RESUME.mine.edit}
                              </Button>
                              <Button variant="quiet" aria-label={RESUME.mine.removeLabel(factLabel(fact))} onClick={() => setConfirming(index)} disabled={editing !== null}>
                                {RESUME.mine.remove}
                              </Button>
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="add-heading" className="mt-10">
        <h2 id="add-heading" className="text-step-3 font-bold">
          {RESUME.form.addHeading}
        </h2>
        <div className="mt-4 max-w-2xl">
          {full ? (
            <Banner kind="info">
              <p>{RESUME.form.full}</p>
            </Banner>
          ) : (
            <FactForm heading={RESUME.form.addHeading} submitLabel={RESUME.form.add} submit={(f) => run({ kind: "add", fact: f }, RESUME.mine.added)} disabled={editing !== null} />
          )}
        </div>
      </section>

      <section aria-labelledby="root-heading" className="mt-10 max-w-2xl">
        <h2 id="root-heading" className="text-step-3 font-bold">
          {RESUME.root.heading}
        </h2>
        <p className="mt-3 max-w-text text-muted">{RESUME.root.text}</p>
        {root ? (
          <div className="mt-4 rounded-md border border-line bg-surface p-4">
            <p className="font-semibold">{RESUME.root.label}</p>
            <p className="mt-1 max-w-[20ch] font-mono break-words sm:max-w-[40ch]">{rootText(root)}</p>
          </div>
        ) : (
          <p className="mt-4 max-w-text">{RESUME.root.none}</p>
        )}
        <p className="mt-4 max-w-text text-muted">{RESUME.root.same}</p>
        <p className="mt-2 max-w-text text-muted">{RESUME.root.changes}</p>
        {root ? (
          <div className="mt-4">
            <p id="renew-hint" className="max-w-text text-step--1 text-muted">
              {RESUME.root.renewHint}
            </p>
            <Button variant="secondary" className="mt-3" aria-describedby="renew-hint" onClick={() => void run({ kind: "new_root" }, RESUME.root.renewed)} disabled={editing !== null}>
              {RESUME.root.renew}
            </Button>
          </div>
        ) : null}
      </section>

      {facts.length > 0 ? (
        <div className="mt-10">
          <Link href={RESUME_PATHS.show} className={buttonClass("primary")}>
            {RESUME.mine.show}
          </Link>
        </div>
      ) : null}
    </>
  );
}

/** The page's body over whichever model is above it (the live one, or the sample for screenshots). */
export function ResumeBody() {
  const model = useResumeModel();
  if (!model) return null;
  return (
    <div className="page py-8 lg:py-12">
      <SampleMark model={model} />
      <ResumeTabs worker={model.role === null || model.role === "worker"} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-step-4 font-extrabold">{RESUME.mine.heading}</h1>
        <VisibilityTag kind="private" label={RESUME.kept} />
      </div>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{RESUME.mine.text}</p>
      <div className="mt-6">
        <Gate model={model}>
          <Facts model={model} />
        </Gate>
      </div>
    </div>
  );
}

export function ResumePage() {
  return (
    <AppShell place="inside">
      <LiveResume>
        <ResumeBody />
      </LiveResume>
    </AppShell>
  );
}
