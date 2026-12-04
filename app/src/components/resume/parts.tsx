"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import {
  type CheckedDisclosure,
  type DisclosureRefusal,
  type Problem,
  RESUME_FACT_KINDS,
  RESUME_FACT_KIND_NAMES,
  RESUME_GROUPS,
  type ResumeFact,
  type ResumeFactKind,
  type ResumeGroup,
  JOB_KINDS,
  groupOf,
  rootText,
} from "@kalux/core";
import type { EditOutcome } from "../../resume/service";
import { Banner, CheckField, FieldError, SelectField, TextField } from "../app/Field";
import { Button } from "../ui/Button";
import { SampleTag } from "../ui/Tag";
import { CHOICE_LABELS, FACT_WORDS, FIELD_HINTS, FIELD_LABELS, GROUP_HEADINGS, KIND_LABELS, MONTHS, READER_FIELD_LABELS, RESUME } from "./copy";
import type { ResumeModel } from "./model";
import { RESUME_PATHS } from "./paths";

// The parts the three resume pages share: the tabs between them, one fact in words, the form a
// fact is added or edited with, and the reader's view of a disclosure (the same view the worker
// previews on Show facts, so what they see is what the reader will see).

export const TEXTAREA =
  "mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger disabled:opacity-45";

/** "2019-04" as "April 2019". */
export function monthWords(value: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(value);
  const name = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && name ? `${name} ${m[1]}` : value;
}

const choiceWords = (value: string): string => CHOICE_LABELS[value] ?? JOB_KINDS.byKey(value as never)?.label ?? value;

/** One fact in words: a main line and, for some kinds, a second. */
export function factWords(fact: ResumeFact): { main: string; detail: string | null } {
  const f = fact.fields as Record<string, string>;
  const join = (...parts: (string | null | undefined | false)[]) => parts.filter((p): p is string => typeof p === "string" && p !== "").join(", ");
  switch (fact.kind) {
    case "headline":
      return { main: f.text ?? "", detail: null };
    case "experience":
      return {
        main: join(FACT_WORDS.at(f.role ?? "", f.employer ?? ""), f.place),
        detail: join(FACT_WORDS.span(monthWords(f.from ?? ""), f.to ? monthWords(f.to) : null), f.summary) || null,
      };
    case "education":
      return { main: join(f.course, f.school, f.year ? FACT_WORDS.finished(f.year) : null), detail: null };
    case "licence":
      return { main: join(f.name, f.issuer ? FACT_WORDS.issuedBy(f.issuer) : null, f.expires ? FACT_WORDS.expires(monthWords(f.expires)) : null), detail: null };
    case "skill":
      return { main: f.name ?? "", detail: null };
    case "language":
      return { main: join(f.name, choiceWords(f.level ?? "")), detail: null };
    case "availability":
      return { main: join(choiceWords(f.job_kind ?? ""), f.from ? FACT_WORDS.from(monthWords(f.from)) : null), detail: null };
    case "contact":
      return { main: `${choiceWords(f.method ?? "")}: ${f.value ?? ""}`, detail: null };
  }
}

/** A fact as one short line, for labels. */
export const factLabel = (fact: ResumeFact): string => factWords(fact).main;

export function FactText({ fact }: { fact: ResumeFact }) {
  const { main, detail } = factWords(fact);
  return (
    <span className="block min-w-0 [overflow-wrap:anywhere]">
      <span dir="auto" className="block font-medium whitespace-pre-line text-text">
        {main}
      </span>
      {detail ? (
        <span dir="auto" className="mt-0.5 block text-step--1 whitespace-pre-line text-muted">
          {detail}
        </span>
      ) : null}
    </span>
  );
}

/**
 * One fact as the reader sees it: every filled field under its own label, in the order the kind
 * lists them. A reader cannot tell which words came from which field on one line ("Electrician,
 * issued by State Board" can be one field or two), so the reader's view never joins them.
 */
export function factFields(fact: ResumeFact): { label: string; value: string }[] {
  const f = fact.fields as Record<string, string>;
  return specsOf(fact.kind).flatMap(([name, spec]) => {
    const raw = f[name] ?? "";
    if (raw === "") return [];
    const key = `${fact.kind}.${name}`;
    const value = spec.type === "month" ? monthWords(raw) : spec.type === "choice" ? choiceWords(raw) : raw;
    return [{ label: READER_FIELD_LABELS[key] ?? FIELD_LABELS[key] ?? name, value }];
  });
}

/** A fact for the reader: a list of labelled fields, each value isolated from the text around it. */
export function FactFields({ fact }: { fact: ResumeFact }) {
  return (
    <dl className="grid min-w-0 gap-x-4 gap-y-1 [overflow-wrap:anywhere] sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
      {factFields(fact).map(({ label, value }) => (
        <div key={label} className="contents">
          <dt className="text-step--1 font-semibold text-muted">{label}</dt>
          <dd className="mb-1 whitespace-pre-line text-text sm:mb-0">
            <bdi>{value}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Facts by group, in the resume's group order, each keeping its place in the list. */
export function byGroup<T>(items: readonly T[], factOf: (item: T) => ResumeFact): { group: ResumeGroup; items: { item: T; index: number }[] }[] {
  return RESUME_GROUPS.map((group) => ({ group, items: items.flatMap((item, index) => (groupOf(factOf(item)) === group ? [{ item, index }] : [])) })).filter((g) => g.items.length > 0);
}

/** The Sample label, when the model is the sample fixture. */
export function SampleMark({ model }: { model: ResumeModel | null }) {
  return model?.sample ? (
    <div className="mb-6 flex flex-wrap items-start gap-3 rounded-md border border-dashed border-line-strong bg-surface p-4">
      <SampleTag label={RESUME.sample} />
      <p className="min-w-0 flex-1 text-step--1 text-muted">{RESUME.sampleNote}</p>
    </div>
  ) : null;
}

/** The three pages, as tabs. A business or a customer keeps no resume, so sees only Check facts. */
export function ResumeTabs({ worker }: { worker: boolean }) {
  const pathname = usePathname() ?? "";
  const here = pathname.endsWith("/") ? pathname : `${pathname}/`;
  const tabs = [
    ...(worker
      ? [
          { href: RESUME_PATHS.mine, label: RESUME.nav.mine },
          { href: RESUME_PATHS.show, label: RESUME.nav.show },
        ]
      : []),
    { href: RESUME_PATHS.check, label: RESUME.nav.check },
  ];
  return (
    <nav aria-label={RESUME.nav.label} className="mb-6 border-b border-line">
      <ul className="flex flex-wrap gap-1">
        {tabs.map((t) => {
          const current = here.endsWith(t.href);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={current ? "page" : undefined}
                className="inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-step--1 font-semibold text-muted hover:text-primary aria-[current=page]:border-primary aria-[current=page]:text-text"
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

type Spec = { readonly type: "line" | "block" | "month" | "year" | "choice"; readonly required: boolean; readonly choices?: readonly string[] };

const specsOf = (kind: ResumeFactKind): [string, Spec][] => Object.entries(RESUME_FACT_KINDS[kind].fields as Record<string, Spec>);

const emptyFields = (kind: ResumeFactKind): Record<string, string> => Object.fromEntries(specsOf(kind).map(([name]) => [name, ""]));

export type FormOutcome = EditOutcome | { ok: false; reason: "unexpected" };

/**
 * The form one fact is added or edited with. `kind` fixes the kind (editing); without it the
 * person picks one. `submit` keeps the fact; problems come back by field name and show under
 * the field that caused them.
 */
export function FactForm({
  heading,
  kind: fixedKind,
  initial,
  submitLabel,
  submit,
  onCancel,
  onDone,
  disabled,
}: {
  heading: string;
  kind?: ResumeFactKind;
  initial?: Readonly<Record<string, string>>;
  submitLabel: string;
  submit: (fact: { kind: ResumeFactKind; fields: Record<string, string> }) => Promise<FormOutcome>;
  onCancel?: () => void;
  onDone?: (outcome: FormOutcome) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [kind, setKind] = useState<ResumeFactKind>(fixedKind ?? "experience");
  const [values, setValues] = useState<Record<string, string>>(() => ({ ...emptyFields(fixedKind ?? "experience"), ...initial }));
  const [problems, setProblems] = useState<readonly Problem[]>([]);
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const editing = fixedKind !== undefined;

  useEffect(() => {
    if (editing) headingRef.current?.focus();
  }, [editing]);

  const problemOf = (field: string) => problems.find((p) => p.field === field)?.message;
  const whole = problems.filter((p) => p.field === "facts" || p.field === "kind");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || disabled) return;
    setBusy(true);
    setRefused(null);
    try {
      const out = await submit({ kind, fields: values });
      if (out.ok) {
        setProblems([]);
        if (!editing) setValues(emptyFields(kind));
      } else {
        setProblems(out.ok === false && "problems" in out && out.problems ? out.problems : []);
        setRefused(out.reason === "invalid" ? RESUME.refusal.invalid : RESUME.refusal[out.reason]);
      }
      onDone?.(out);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-labelledby={`${id}-heading`} className="rounded-md border border-line bg-surface p-4 sm:p-5">
      <h3 ref={headingRef} id={`${id}-heading`} tabIndex={-1} className="text-step-1 font-bold outline-none">
        {heading}
      </h3>
      {!editing ? (
        <SelectField
          id={`${id}-kind`}
          label={RESUME.form.kind}
          hint={RESUME.form.kindHint}
          className="mt-4"
          value={kind}
          disabled={disabled}
          onChange={(e) => {
            const next = e.target.value as ResumeFactKind;
            setKind(next);
            setValues(emptyFields(next));
            setProblems([]);
            setRefused(null);
          }}
        >
          {RESUME_FACT_KIND_NAMES.map((k) => (
            <option key={k} value={k}>
              {KIND_LABELS[k]}
            </option>
          ))}
        </SelectField>
      ) : null}
      <div className="mt-4 grid gap-4">
        {specsOf(kind).map(([name, spec]) => {
          const key = `${kind}.${name}`;
          const fid = `${id}-${name}`;
          const label = FIELD_LABELS[key] ?? name;
          const hintText = [FIELD_HINTS[key], spec.type === "month" ? RESUME.form.month : spec.type === "year" ? RESUME.form.year : null].filter(Boolean).join(" ");
          const hint = spec.required ? hintText || undefined : [RESUME.form.optional, hintText].filter(Boolean).join(". ");
          const error = problemOf(name);
          const set = (v: string) => setValues((old) => ({ ...old, [name]: v }));
          if (spec.type === "choice") {
            return (
              <SelectField key={key} id={fid} label={label} hint={hint} error={error} value={values[name] ?? ""} disabled={disabled} onChange={(e) => set(e.target.value)}>
                <option value="">{RESUME.form.choose}</option>
                {(spec.choices ?? []).map((c) => (
                  <option key={c} value={c}>
                    {choiceWords(c)}
                  </option>
                ))}
              </SelectField>
            );
          }
          if (spec.type === "block") {
            return (
              <div key={key}>
                <label htmlFor={fid} className="block font-semibold text-text">
                  {label}
                </label>
                {hint ? (
                  <p id={`${fid}-hint`} className="mt-1 max-w-text text-step--1 text-muted">
                    {hint}
                  </p>
                ) : null}
                <textarea
                  id={fid}
                  rows={3}
                  value={values[name] ?? ""}
                  disabled={disabled}
                  onChange={(e) => set(e.target.value)}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={[hint ? `${fid}-hint` : "", error ? `${fid}-error` : ""].filter(Boolean).join(" ") || undefined}
                  className={TEXTAREA}
                />
                {error ? <FieldError id={`${fid}-error`}>{error}</FieldError> : null}
              </div>
            );
          }
          return (
            <TextField
              key={key}
              id={fid}
              label={label}
              hint={hint}
              error={error}
              value={values[name] ?? ""}
              disabled={disabled}
              inputMode={spec.type === "month" || spec.type === "year" ? "numeric" : undefined}
              autoComplete="off"
              onChange={(e) => set(e.target.value)}
            />
          );
        })}
      </div>
      {refused || whole.length > 0 ? (
        <div className="mt-4">
          <Banner kind="warning">
            <p>{refused}</p>
            {whole.map((p) => (
              <p key={p.field + p.code}>{p.message}</p>
            ))}
          </Banner>
        </div>
      ) : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="submit" disabled={busy || disabled}>
          {submitLabel}
        </Button>
        {onCancel ? (
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            {RESUME.form.cancel}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** A checkbox for one fact, labelled with its words; `extra` is a line more under them (apply's "no room"). */
export function FactCheck({ id, fact, checked, onChange, extra }: { id: string; fact: ResumeFact; checked: boolean; onChange: (checked: boolean) => void; extra?: string | null }) {
  const { main, detail } = factWords(fact);
  const hint = [detail, extra].filter((t): t is string => typeof t === "string" && t !== "").join(". ");
  return <CheckField id={id} label={main} hint={hint || undefined} checked={checked} onChange={(e) => onChange(e.target.checked)} />;
}

/**
 * The facts to show, picked one by one, by group, with All and None: Show facts and Apply use the
 * same picker. `chosen` holds places in `facts`. `legend` heads the fieldset; `extra` adds a line
 * under one fact's words.
 */
export function FactPicker({
  id,
  facts,
  chosen,
  onChange,
  legend,
  legendClass = "text-step-3 font-bold",
  hint,
  extra,
}: {
  id: string;
  facts: readonly ResumeFact[];
  chosen: ReadonlySet<number>;
  onChange: (next: ReadonlySet<number>) => void;
  legend: string;
  legendClass?: string;
  hint?: string;
  extra?: (index: number) => string | null;
}) {
  const toggle = (i: number, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(i);
    else next.delete(i);
    onChange(next);
  };
  return (
    <fieldset aria-describedby={hint ? `${id}-picker-hint` : undefined}>
      <legend className={legendClass}>{legend}</legend>
      {hint ? (
        <p id={`${id}-picker-hint`} className="mt-1 max-w-text text-step--1 text-muted">
          {hint}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => onChange(new Set(facts.map((_, i) => i)))}>
          {RESUME.show.all}
        </Button>
        <Button variant="quiet" onClick={() => onChange(new Set())}>
          {RESUME.show.none}
        </Button>
      </div>
      <div className="mt-5 grid gap-6">
        {byGroup(facts, (f) => f).map(({ group, items }) => (
          <div key={group}>
            <p className="text-step--2 font-semibold tracking-[0.12em] text-muted uppercase">{RESUME.show.group(GROUP_HEADINGS[group], items.length)}</p>
            <div className="mt-2 grid gap-3">
              {items.map(({ item, index }) => (
                <FactCheck key={index} id={`${id}-fact-${index}`} fact={item} checked={chosen.has(index)} onChange={(on) => toggle(index, on)} extra={extra?.(index) ?? null} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

type ReaderResult = { ok: true; value: CheckedDisclosure } | { ok: false; reason: DisclosureRefusal };

/** What a reader sees of a disclosure: the facts it proves belong to one root, and what it does not prove. Or why it was refused. */
export function ReaderView({
  result,
  headingLevel = 2,
  headingId,
  matched = false,
  limits = true,
  rootExtra,
}: {
  result: ReaderResult;
  headingLevel?: 2 | 3 | 4;
  headingId?: string;
  matched?: boolean;
  /** Whether to list what a disclosure does not prove here; a list of many keeps one list for all. */
  limits?: boolean;
  /** A line more under the root (an application's "same root as"). */
  rootExtra?: ReactNode;
}) {
  const H = `h${headingLevel}` as "h2";
  const Sub = `h${headingLevel + 1}` as "h3";
  if (!result.ok) {
    return (
      <div tabIndex={-1} id={headingId} className="outline-none">
        <Banner kind="error" title={RESUME.reader.refusedTitle}>
          <p>{RESUME.reader.refused[result.reason]}</p>
          <p className="mt-1">{RESUME.reader.refusedAll}</p>
        </Banner>
      </div>
    );
  }
  const { root, shown, placesNotShown } = result.value;
  return (
    <div className="grid gap-6">
      <div tabIndex={-1} id={headingId} className="outline-none">
        <Banner kind="success" title={RESUME.reader.okTitle}>
          <p>{RESUME.reader.okText}</p>
        </Banner>
      </div>
      <div>
        <p className="font-semibold text-text">{RESUME.reader.root}</p>
        <p className="mt-1 max-w-[20ch] font-mono text-step-0 break-words text-text sm:max-w-[40ch]">{rootText(root)}</p>
        {matched ? <p className="mt-1 max-w-text text-step--1 font-medium text-success">{RESUME.reader.matched}</p> : null}
        {rootExtra}
        <p className="mt-1 max-w-text text-step--1 text-muted">{RESUME.reader.rootHint}</p>
      </div>
      <section>
        <H className="text-step-2 font-bold">{RESUME.reader.shownHeading(shown.length)}</H>
        <div className="mt-3 grid gap-4">
          {byGroup(shown, (s) => s.fact).map(({ group, items }) => (
            <div key={group}>
              <Sub className="text-step--2 font-semibold tracking-[0.12em] text-muted uppercase">{GROUP_HEADINGS[group]}</Sub>
              <ul className="mt-2 grid gap-2">
                {items.map(({ item }) => (
                  <li key={item.place} className="rounded-md border border-line bg-surface px-4 py-3">
                    <FactFields fact={item.fact} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
      <section>
        <H className="text-step-2 font-bold">{RESUME.reader.hiddenHeading}</H>
        <p className="mt-2 max-w-text text-muted">{RESUME.reader.hidden}</p>
        <p className="mt-1 text-step--1 text-muted">{RESUME.reader.placesNotShown(placesNotShown)}</p>
      </section>
      {limits ? (
        <section>
          <H className="text-step-2 font-bold">{RESUME.reader.limitsHeading}</H>
          <ul className="mt-2 grid max-w-text list-disc gap-1 pl-5 text-muted">
            {RESUME.reader.limits.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** A polite announcement region; its text changes say what just happened. */
export function Status({ children }: { children: ReactNode }) {
  return (
    <p role="status" aria-live="polite" className="min-h-6 text-step--1 font-medium text-success">
      {children}
    </p>
  );
}
