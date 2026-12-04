"use client";

import { type ChangeEvent, type FormEvent, useEffect, useId, useRef, useState } from "react";
import { type CheckedDisclosure, type DisclosureRefusal, MAX_DISCLOSURE_CHARS, checkResumeDisclosure, parseRootText } from "@kalux/core";
import { AppShell } from "../app/AppShell";
import { FieldError, TextField } from "../app/Field";
import { Button } from "../ui/Button";
import { RESUME } from "./copy";
import { LiveResume, useResumeModel } from "./model";
import { ReaderView, ResumeTabs, SampleMark, TEXTAREA } from "./parts";

// "Check facts": the reader's page. Facts someone showed from their resume are pasted or opened
// from a file and checked here, in the browser, against the root they carry. Nothing is sent and
// nothing is kept: leaving the page forgets them.

type Result = { ok: true; value: CheckedDisclosure } | { ok: false; reason: DisclosureRefusal };

/** What one press of "Check" gives: the result, or a problem with the root typed in; and whether the facts carry that root. */
export type Checked = { result: Result | null; rootProblem: string | null; matched: boolean };

/**
 * The reader's check of `disclosure`, held to `rootInput` when the reader typed a root they were
 * given before. A root that is not a whole root is a problem of its own: the facts are not
 * checked, so a short prefix can never stand in for the root.
 */
export function checkGiven(disclosure: string, rootInput: string): Checked {
  if (rootInput.trim() === "") return { result: checkResumeDisclosure(disclosure.trim()), rootProblem: null, matched: false };
  const root = parseRootText(rootInput);
  if (!root) return { result: null, rootProblem: RESUME.check.rootBad, matched: false };
  const result = checkResumeDisclosure(disclosure.trim(), { root });
  return { result, rootProblem: null, matched: result.ok };
}

/** The reader's form and its result. `initial` (and `initialRoot`) fill the boxes and check them at once (the sample uses them). */
export function Checker({ initial, initialRoot = "" }: { initial?: string; initialRoot?: string }) {
  const id = useId();
  const [first] = useState(() => (initial ? checkGiven(initial, initialRoot) : null));
  const [text, setText] = useState(initial ?? "");
  const [result, setResult] = useState<Result | null>(first?.result ?? null);
  const [problem, setProblem] = useState<string | null>(null);
  const [rootInput, setRootInput] = useState(initialRoot);
  const [rootProblem, setRootProblem] = useState<string | null>(first?.rootProblem ?? null);
  const [matched, setMatched] = useState(first?.matched ?? false);
  const [focusResult, setFocusResult] = useState(false);

  useEffect(() => {
    if (!focusResult) return;
    document.getElementById(`${id}-result`)?.focus();
    setFocusResult(false);
  }, [focusResult, id]);

  function run(disclosure: string) {
    const out = checkGiven(disclosure, rootInput);
    setResult(out.result);
    setRootProblem(out.rootProblem);
    setMatched(out.matched);
    if (out.rootProblem) document.getElementById(`${id}-root`)?.focus();
    else setFocusResult(true);
  }

  function check(e?: FormEvent) {
    e?.preventDefault();
    if (text.trim() === "") {
      setResult(null);
      setProblem(RESUME.check.nothing);
      return;
    }
    setProblem(null);
    run(text);
  }

  async function open(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setResult(null);
    // UTF-8 takes up to four bytes a character; anything larger cannot be a disclosure.
    if (file.size > MAX_DISCLOSURE_CHARS * 4) {
      setProblem(RESUME.check.fileTooBig);
      return;
    }
    try {
      const read = await file.text();
      setText(read);
      setProblem(null);
      run(read);
    } catch {
      setProblem(RESUME.check.fileUnreadable);
    }
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
      <form onSubmit={check} noValidate className="min-w-0">
        <label htmlFor={`${id}-text`} className="block font-semibold text-text">
          {RESUME.check.pasteLabel}
        </label>
        <p id={`${id}-hint`} className="mt-1 max-w-text text-step--1 text-muted">
          {RESUME.check.pasteHint}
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
            {RESUME.check.file}
          </label>
          <input
            id={`${id}-file`}
            type="file"
            accept="application/json,.json,text/plain"
            onChange={(e) => void open(e)}
            className="mt-2 block min-h-11 w-full max-w-full text-step--1 text-text file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-md file:border file:border-line-strong file:bg-surface file:px-4 file:font-semibold file:text-text"
          />
        </div>
        <TextField
          id={`${id}-root`}
          className="mt-6"
          label={RESUME.check.rootLabel}
          hint={RESUME.check.rootHint}
          error={rootProblem ?? undefined}
          value={rootInput}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          onChange={(e) => {
            setRootInput(e.target.value);
            setRootProblem(null);
          }}
        />
        <div className="mt-5 flex flex-wrap gap-3">
          <Button type="submit">{RESUME.check.check}</Button>
          <Button
            variant="secondary"
            onClick={() => {
              setText("");
              setResult(null);
              setProblem(null);
              setRootInput("");
              setRootProblem(null);
              setMatched(false);
            }}
          >
            {RESUME.check.clear}
          </Button>
        </div>
      </form>
      <div className="min-w-0">
        {result ? <ReaderView result={result} headingId={`${id}-result`} matched={matched} /> : null}
      </div>
    </div>
  );
}

/** The page's body. Any account may check facts; the sample passes facts to check at once. */
export function CheckBody({ initial, initialRoot }: { initial?: string; initialRoot?: string }) {
  const model = useResumeModel();
  return (
    <div className="page py-8 lg:py-12">
      <SampleMark model={model} />
      <ResumeTabs worker={model?.role === "worker"} />
      <h1 className="text-step-4 font-extrabold">{RESUME.check.heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{RESUME.check.text}</p>
      <div className="mt-8">
        <Checker initial={initial} initialRoot={initialRoot} />
      </div>
    </div>
  );
}

export function CheckPage() {
  return (
    <AppShell place="inside">
      <LiveResume>
        <CheckBody />
      </LiveResume>
    </AppShell>
  );
}
