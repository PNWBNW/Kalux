"use client";

import Link from "next/link";
import { type FormEvent, type KeyboardEvent, useState } from "react";
import {
  type Role,
  type VaultSession,
  checkNewPassphrase,
  importAccount,
  looksLikeRecoveryCode,
  normalizeUsername,
  resetWithRecoveryKey,
  unlockAll,
} from "@kalux/vault";
import { DOOR_ORDER } from "../../account/doors";
import { loginOutcome } from "../../account/login";
import { type LoginProblem, loginProblemScreen } from "../../account/problem";
import { keepLoggedIn } from "../../account/store";
import { ProblemView } from "./AccountProblem";
import { Button } from "../ui/Button";
import { AppShell } from "./AppShell";
import { PassphraseNote } from "./AccountStep";
import { ACCOUNT_ERRORS, DOORS, LOGIN, STAY } from "./copy";
import { ACCOUNT_PROBLEM } from "./problem_copy";
import { Banner, CheckField, FieldError, RadioGroup, TextField } from "./Field";
import { useAccount } from "./session";
import { StepHeading } from "./StepFrame";

// Logging in, three ways: the username and passphrase; the recovery key, with a new passphrase;
// or a saved-account file. Each opens the account on this device and nowhere else.
//
// An account a newer version of this app saved gets the newer-version screen in place of the
// forms, once the passphrase has opened its key slot (account/login.ts). Nothing here offers to
// remove or replace it.

type Tab = "passphrase" | "recovery" | "file";
const TABS: readonly Tab[] = ["passphrase", "recovery", "file"];

const doorOptions = DOOR_ORDER.map((role) => ({ value: role, label: DOORS[role].title }));

function useFinish() {
  const account = useAccount();
  return async (session: VaultSession, stay: boolean, secret?: string) => {
    const until = stay ? await keepLoggedIn(account.vault, session) : null;
    // The session keeps the passphrase only if the account's recovery step is still unanswered.
    await account.open(session, { ...(secret ? { secret } : {}), rememberedUntil: until });
  };
}

/** The kinds of account, as words: "customer", "worker and customer". */
const kindsOf = (roles: readonly Role[]): string => roles.map((role) => DOORS[role].short).join(" and ");

function PassphraseForm({ onProblem }: { onProblem: (problem: LoginProblem) => void }) {
  const account = useAccount();
  const finish = useFinish();
  const [username, setUsername] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [stay, setStay] = useState(false);
  const [error, setError] = useState<{ username?: string; passphrase?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<readonly VaultSession[] | null>(null);
  const [newer, setNewer] = useState<readonly Role[]>([]);
  const [pick, setPick] = useState<Role | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (choices) {
      const chosen = choices.find((s) => s.role === pick);
      if (!chosen) return setError({ form: LOGIN.which });
      for (const s of choices) if (s !== chosen) s.lock();
      return finish(chosen, stay, passphrase);
    }
    const e: typeof error = {};
    if (username.trim() === "") e.username = ACCOUNT_ERRORS.usernameEmpty;
    if (passphrase === "") e.passphrase = ACCOUNT_ERRORS.passphraseEmpty;
    setError(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const outcome = loginOutcome(await unlockAll(account.vault, { username, passphrase }));
      if (outcome.kind === "open") return await finish(outcome.session, stay, passphrase);
      if (outcome.kind === "newer_version") return onProblem("newer_version");
      if (outcome.kind === "error") return setError({ form: LOGIN[outcome.error] });
      setChoices(outcome.sessions);
      setNewer(outcome.newer);
      if (outcome.sessions.length === 1) setPick(outcome.sessions[0]?.role ?? null);
    } catch {
      setError({ form: LOGIN.unexpected });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-6">
      <TextField id="login-username" label={LOGIN.username} error={error.username} autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} disabled={choices !== null} />
      <TextField id="login-passphrase" label={LOGIN.passphrase} error={error.passphrase} type="password" autoComplete="current-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} disabled={choices !== null} />
      {newer.length > 0 ? <Banner kind="warning">{ACCOUNT_PROBLEM.newerBeside(kindsOf(newer))}</Banner> : null}
      {choices ? (
        <RadioGroup
          name="login-which"
          legend={LOGIN.which}
          options={doorOptions.filter((o) => choices.some((s) => s.role === o.value))}
          value={pick}
          onChange={setPick}
        />
      ) : null}
      <CheckField id="login-stay" label={STAY.label} hint={STAY.hint} checked={stay} onChange={(e) => setStay(e.target.checked)} />
      {error.form ? <Banner kind="error">{error.form}</Banner> : null}
      {busy ? <Banner>{LOGIN.opening}</Banner> : null}
      <div>
        <Button type="submit" size="large" disabled={busy}>
          {LOGIN.logIn}
        </Button>
      </div>
    </form>
  );
}

function RecoveryForm() {
  const account = useAccount();
  const finish = useFinish();
  const [username, setUsername] = useState("");
  const [door, setDoor] = useState<Role | null>(null);
  const [code, setCode] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [repeat, setRepeat] = useState("");
  const [stay, setStay] = useState(false);
  const [error, setError] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const e: Record<string, string> = {};
    const name = normalizeUsername(username);
    if (!name) e.username = username.trim() === "" ? ACCOUNT_ERRORS.usernameEmpty : ACCOUNT_ERRORS.username;
    if (!door) e.door = LOGIN.which;
    if (!looksLikeRecoveryCode(code)) e.code = LOGIN.recovery.codeShape;
    const check = checkNewPassphrase(passphrase, name ?? "");
    if (!check.ok) e.passphrase = `${check.problems.join(". ")}.`;
    else if (repeat !== passphrase) e.repeat = ACCOUNT_ERRORS.mismatch;
    setError(e);
    if (Object.keys(e).length || !door) return;
    setBusy(true);
    try {
      const reset = await resetWithRecoveryKey(account.vault, { username, role: door, code, newPassphrase: passphrase });
      if (reset.ok) return await finish(reset.session, stay, passphrase);
      if (reset.reason === "WEAK_PASSPHRASE") setError({ passphrase: `${reset.problems.join(". ")}.` });
      else setError({ form: reset.reason === "DAMAGED" ? LOGIN.recovery.damaged : LOGIN.recovery.noMatch });
    } catch {
      setError({ form: LOGIN.unexpected });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-6">
      <p className="max-w-lead text-muted">{LOGIN.recovery.text}</p>
      <TextField id="rec-username" label={LOGIN.username} error={error.username} autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} />
      <RadioGroup name="rec-door" legend={LOGIN.door} options={doorOptions} value={door} onChange={setDoor} error={error.door} />
      <TextField id="rec-code" label={LOGIN.recovery.code} hint={LOGIN.recovery.codeHint} error={error.code} autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} />
      <TextField
        id="rec-passphrase"
        label={LOGIN.recovery.newPassphrase}
        error={error.passphrase}
        note={<PassphraseNote passphrase={passphrase} username={normalizeUsername(username) ?? ""} />}
        type="password"
        autoComplete="new-password"
        value={passphrase}
        onChange={(e) => setPassphrase(e.target.value)}
      />
      <TextField id="rec-repeat" label={LOGIN.recovery.repeat} error={error.repeat} type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
      <CheckField id="rec-stay" label={STAY.label} hint={STAY.hint} checked={stay} onChange={(e) => setStay(e.target.checked)} />
      {error.form ? <Banner kind="error">{error.form}</Banner> : null}
      {busy ? <Banner>{LOGIN.opening}</Banner> : null}
      <div>
        <Button type="submit" size="large" disabled={busy}>
          {LOGIN.recovery.submit}
        </Button>
      </div>
    </form>
  );
}

function FileForm() {
  const account = useAccount();
  const finish = useFinish();
  const [file, setFile] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [door, setDoor] = useState<Role | null>(null);
  const [using, setUsing] = useState<"passphrase" | "code">("passphrase");
  const [secret, setSecret] = useState("");
  const [stay, setStay] = useState(false);
  const [ask, setAsk] = useState<"replace" | "older" | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function readFile(input: HTMLInputElement) {
    const chosen = input.files?.[0];
    setAsk(null);
    if (!chosen) return setFile(null);
    try {
      setFile(await chosen.text());
      setError({});
    } catch {
      setFile(null);
      setError({ file: LOGIN.file.unreadableFile });
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const e: Record<string, string> = {};
    if (file === null) e.file = LOGIN.file.fileMissing;
    if (!normalizeUsername(username)) e.username = username.trim() === "" ? ACCOUNT_ERRORS.usernameEmpty : ACCOUNT_ERRORS.username;
    if (!door) e.door = LOGIN.which;
    if (secret === "") e.secret = using === "passphrase" ? ACCOUNT_ERRORS.passphraseEmpty : LOGIN.recovery.codeShape;
    else if (using === "code" && !looksLikeRecoveryCode(secret)) e.secret = LOGIN.recovery.codeShape;
    if (ask && !confirm) e.confirm = ask === "replace" ? LOGIN.file.replace : LOGIN.file.older;
    setError(e);
    if (Object.keys(e).length || file === null || !door) return;
    setBusy(true);
    try {
      const request = using === "passphrase" ? { file, username, role: door, passphrase: secret } : { file, username, role: door, recoveryCode: secret };
      const options = { replace: ask !== null && confirm, acceptOlder: ask === "older" && confirm };
      const opened = await importAccount(account.vault, request, options);
      if (opened.ok) return await finish(opened.session, stay, using === "passphrase" ? secret : undefined);
      if (opened.reason === "EXISTS") {
        setAsk("replace");
        setConfirm(false);
        return;
      }
      if (opened.reason === "OLDER_THAN_DEVICE") {
        setAsk("older");
        setConfirm(false);
        return;
      }
      if (opened.reason === "NEWER_ON_DEVICE") return setError({ form: ACCOUNT_PROBLEM.newerOnDevice });
      setError({ form: opened.reason === "NEWER_VERSION" ? ACCOUNT_PROBLEM.fileNewer : LOGIN.file.errors[opened.reason] });
    } catch {
      setError({ form: LOGIN.unexpected });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-6">
      <p className="max-w-lead text-muted">{LOGIN.file.text}</p>
      <div>
        <label htmlFor="file-input" className="block font-semibold">
          {LOGIN.file.file}
        </label>
        <p id="file-input-hint" className="mt-1 text-step--1 text-muted">
          {LOGIN.file.fileHint}
        </p>
        <input
          id="file-input"
          type="file"
          accept=".kalux,application/json"
          aria-describedby={error.file ? "file-input-hint file-input-error" : "file-input-hint"}
          aria-invalid={error.file ? true : undefined}
          onChange={(e) => void readFile(e.currentTarget)}
          className="mt-2 block min-h-11 w-full cursor-pointer rounded-md border border-line-strong bg-surface p-2 text-step--1 file:mr-3 file:min-h-9 file:cursor-pointer file:rounded-sm file:border-0 file:bg-sunk file:px-3 file:font-semibold file:text-text"
        />
        {error.file ? <FieldError id="file-input-error">{error.file}</FieldError> : null}
      </div>
      <TextField id="file-username" label={LOGIN.username} error={error.username} autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} />
      <RadioGroup name="file-door" legend={LOGIN.door} options={doorOptions} value={door} onChange={setDoor} error={error.door} />
      <RadioGroup
        name="file-secret-kind"
        legend={LOGIN.file.secret}
        options={[
          { value: "passphrase", label: LOGIN.file.withPassphrase },
          { value: "code", label: LOGIN.file.withCode },
        ]}
        value={using}
        onChange={(v) => {
          setUsing(v);
          setSecret("");
        }}
      />
      <TextField
        id="file-secret"
        label={using === "passphrase" ? LOGIN.passphrase : LOGIN.recovery.code}
        error={error.secret}
        type={using === "passphrase" ? "password" : "text"}
        autoComplete={using === "passphrase" ? "current-password" : "off"}
        spellCheck={false}
        value={secret}
        onChange={(e) => setSecret(e.target.value)}
      />
      {ask ? (
        <>
          <Banner kind="warning">{ask === "replace" ? LOGIN.file.replace : LOGIN.file.older}</Banner>
          <CheckField id="file-confirm" label={ask === "replace" ? LOGIN.file.replaceConfirm : LOGIN.file.olderConfirm} error={error.confirm} checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
        </>
      ) : null}
      <CheckField id="file-stay" label={STAY.label} hint={STAY.hint} checked={stay} onChange={(e) => setStay(e.target.checked)} />
      {error.form ? <Banner kind="error">{error.form}</Banner> : null}
      {busy ? <Banner>{LOGIN.opening}</Banner> : null}
      <div>
        <Button type="submit" size="large" disabled={busy}>
          {LOGIN.file.submit}
        </Button>
      </div>
    </form>
  );
}

/** `problem` starts the page on a problem screen, for the tests and the screenshots. */
export function LoginForms({ initial = "passphrase", problem: initialProblem = null }: { initial?: Tab; problem?: LoginProblem | null }) {
  const [tab, setTab] = useState<Tab>(initial);
  const [problem, setProblem] = useState<LoginProblem | null>(initialProblem);
  const stillRemembered = useAccount().problem === "still_remembered";
  function onKey(e: KeyboardEvent<HTMLButtonElement>) {
    const at = TABS.indexOf(tab);
    let next: Tab | null = null;
    if (e.key === "ArrowRight") next = TABS[(at + 1) % TABS.length] ?? null;
    if (e.key === "ArrowLeft") next = TABS[(at + TABS.length - 1) % TABS.length] ?? null;
    if (e.key === "Home") next = TABS[0] ?? null;
    if (e.key === "End") next = TABS[TABS.length - 1] ?? null;
    if (next) {
      e.preventDefault();
      setTab(next);
      document.getElementById(`login-tab-${next}`)?.focus();
    }
  }
  if (problem) {
    return <ProblemView screen={loginProblemScreen(problem)} busy={false} onReload={() => window.location.reload()} onBack={() => setProblem(null)} />;
  }
  return (
    <div className="page py-8 lg:py-12">
      <div className="max-w-2xl">
        <StepHeading id="login-title">{LOGIN.heading}</StepHeading>
        <p className="mt-4 max-w-lead text-step-1 text-muted">{LOGIN.text}</p>
        {stillRemembered ? (
          <Banner kind="warning" className="mt-6">
            {LOGIN.stillRemembered}
          </Banner>
        ) : null}
        <div role="tablist" aria-label={LOGIN.tabsLabel} className="mt-8 flex flex-wrap gap-1 border-b border-line">
          {TABS.map((t) => (
            <button
              key={t}
              id={`login-tab-${t}`}
              type="button"
              role="tab"
              aria-selected={tab === t}
              aria-controls={tab === t ? `login-panel-${t}` : undefined}
              tabIndex={tab === t ? 0 : -1}
              onClick={() => setTab(t)}
              onKeyDown={onKey}
              className="-mb-px inline-flex min-h-11 cursor-pointer items-center border-b-2 border-transparent px-3 font-semibold text-muted hover:text-primary aria-selected:border-primary aria-selected:text-text"
            >
              {LOGIN.tabs[t]}
            </button>
          ))}
        </div>
        <div id={`login-panel-${tab}`} role="tabpanel" aria-labelledby={`login-tab-${tab}`} className="pt-6">
          {tab === "passphrase" ? <PassphraseForm onProblem={setProblem} /> : tab === "recovery" ? <RecoveryForm /> : <FileForm />}
        </div>
        <p className="mt-10 text-muted">
          {LOGIN.newHere}{" "}
          <Link href="/start/" className="font-semibold text-primary underline underline-offset-4">
            {LOGIN.create}
          </Link>
        </p>
      </div>
    </div>
  );
}

export function LoginPage() {
  return (
    <AppShell place="out">
      <LoginForms />
    </AppShell>
  );
}
