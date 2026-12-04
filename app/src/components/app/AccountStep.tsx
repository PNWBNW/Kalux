"use client";

import { type FormEvent, useState } from "react";
import { REMEMBER_MS, type Role, checkNewPassphrase, normalizeUsername, suggestPassphrase } from "@kalux/vault";
import { makeAccount } from "../../account/store";
import { Button } from "../ui/Button";
import { ACCOUNT_ERRORS, ACCOUNT_STEP, DOORS, STAY } from "./copy";
import { Banner, CheckField, TextField } from "./Field";
import { useAccount } from "./session";
import { StepHeading } from "./StepFrame";

// A username and a passphrase make the encrypted account on this device. The vault's own rules
// and words are shown beside each field; the vault checks them again when the account is made.

type Errors = { username?: string; passphrase?: string; repeat?: string; form?: string };

function conflictText(conflict: string): string {
  switch (conflict) {
    case "EXISTS":
      return ACCOUNT_ERRORS.exists;
    case "PERSON_USERNAME":
      return `${ACCOUNT_ERRORS.personUsername} ${ACCOUNT_ERRORS.deviceOnly}`;
    case "BUSINESS_USERNAME":
      return `${ACCOUNT_ERRORS.businessUsername} ${ACCOUNT_ERRORS.deviceOnly}`;
    default:
      return ACCOUNT_ERRORS.unreadable;
  }
}

export function PassphraseNote({ passphrase, username }: { passphrase: string; username: string }) {
  if (passphrase.length === 0) return null;
  const check = checkNewPassphrase(passphrase, username);
  return (
    <span>
      {ACCOUNT_STEP.strength(check.strength)}
      {check.problems[0] ? `. ${check.problems[0]}.` : "."}
    </span>
  );
}

export function AccountStep({ door, onChangeDoor }: { door: Role; onChangeDoor: () => void }) {
  const account = useAccount();
  const [username, setUsername] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [repeat, setRepeat] = useState("");
  const [show, setShow] = useState(false);
  const [stay, setStay] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const next: Errors = {};
    const name = normalizeUsername(username);
    if (username.trim() === "") next.username = ACCOUNT_ERRORS.usernameEmpty;
    else if (!name) next.username = ACCOUNT_ERRORS.username;
    const check = checkNewPassphrase(passphrase, name ?? "");
    if (passphrase === "") next.passphrase = ACCOUNT_ERRORS.passphraseEmpty;
    else if (!check.ok) next.passphrase = `${check.problems.join(". ")}.`;
    if (!next.passphrase && repeat !== passphrase) next.repeat = ACCOUNT_ERRORS.mismatch;
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    try {
      const made = await makeAccount(account.vault, { username, role: door, passphrase, stayLoggedIn: stay });
      if (made.ok) {
        await account.open(made.session, { secret: passphrase, rememberedUntil: stay ? made.session.loginAt + REMEMBER_MS : null });
        return;
      }
      if (made.reason === "BAD_USERNAME") setErrors({ username: ACCOUNT_ERRORS.username });
      else if (made.reason === "WEAK_PASSPHRASE") setErrors({ passphrase: `${made.problems.join(". ")}.` });
      else setErrors({ username: conflictText(made.conflict) });
    } catch {
      setErrors({ form: ACCOUNT_ERRORS.unexpected });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="account-title">
      <StepHeading id="account-title">{ACCOUNT_STEP.heading}</StepHeading>
      <p className="mt-4 max-w-lead text-step-1 text-muted">{ACCOUNT_STEP.text}</p>
      <div className="mt-6 flex flex-wrap items-center gap-3 rounded-md border border-primary bg-surface px-4 py-3">
        <span className="font-semibold">{ACCOUNT_STEP.as(DOORS[door].title)}</span>
        <Button variant="quiet" onClick={onChangeDoor} className="min-h-11 px-2">
          {ACCOUNT_STEP.change}
        </Button>
      </div>
      <form onSubmit={submit} noValidate className="mt-8 grid gap-6">
        <TextField
          id="username"
          label={ACCOUNT_STEP.username}
          hint={ACCOUNT_STEP.usernameHint}
          error={errors.username}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <TextField
          id="passphrase"
          label={ACCOUNT_STEP.passphrase}
          hint={ACCOUNT_STEP.passphraseHint}
          error={errors.passphrase}
          note={<PassphraseNote passphrase={passphrase} username={normalizeUsername(username) ?? ""} />}
          type={show ? "text" : "password"}
          autoComplete="new-password"
          spellCheck={false}
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          after={
            <Button
              variant="secondary"
              onClick={() => {
                const s = suggestPassphrase();
                setPassphrase(s);
                setRepeat("");
                setShow(true);
              }}
            >
              {ACCOUNT_STEP.suggest}
            </Button>
          }
        />
        <CheckField id="show-passphrase" label={ACCOUNT_STEP.show} checked={show} onChange={(e) => setShow(e.target.checked)} />
        <TextField
          id="repeat"
          label={ACCOUNT_STEP.repeat}
          error={errors.repeat}
          type={show ? "text" : "password"}
          autoComplete="new-password"
          spellCheck={false}
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
        />
        <CheckField id="stay" label={STAY.label} hint={STAY.hint} checked={stay} onChange={(e) => setStay(e.target.checked)} />
        {errors.form ? <Banner kind="error">{errors.form}</Banner> : null}
        {busy ? <Banner>{ACCOUNT_STEP.creating}</Banner> : null}
        <div>
          <Button type="submit" size="large" disabled={busy}>
            {ACCOUNT_STEP.create}
          </Button>
        </div>
      </form>
    </section>
  );
}
