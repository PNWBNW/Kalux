"use client";

import { type FormEvent, useState } from "react";
import { addRecoveryKey } from "@kalux/vault";
import { chooseRecovery } from "../../account/setup";
import { saveMove } from "../../account/store";
import { Button } from "../ui/Button";
import { RECOVERY_STEP } from "./copy";
import { Banner, CheckField, TextField } from "./Field";
import { useAccount } from "./session";
import { StepHeading } from "./StepFrame";

// The recovery key, offered and explained. The person either saves the key and says so, or skips
// it after reading what that costs and ticking that they understand. The key is shown once; the
// vault keeps only a copy of the account key wrapped under it. An account that already has a key
// (made here before a reload, say) is told so, since a new key stops the old one working, and may
// keep the one it has.

export function RecoveryCode({ code }: { code: string }) {
  return (
    <p className="mt-3 select-all break-words rounded-md border border-line-strong bg-sunk px-4 py-3 font-mono text-step-1 tracking-wider" aria-label={RECOVERY_STEP.codeLabel}>
      {code}
    </p>
  );
}

export function RecoveryStep() {
  const account = useAccount();
  const session = account.session;
  const [code, setCode] = useState<string | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [saved, setSaved] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [error, setError] = useState<{ passphrase?: string; saved?: string; understood?: string }>({});
  const [busy, setBusy] = useState(false);
  if (!session) return null;

  async function make(event: FormEvent) {
    event.preventDefault();
    if (!session) return;
    const secret = account.secret ?? passphrase;
    setBusy(true);
    try {
      const made = await addRecoveryKey(account.vault, { username: session.username, role: session.role, passphrase: secret });
      if (made.ok) {
        setCode(made.code);
        setError({});
        account.forgetSecret();
      } else setError({ passphrase: RECOVERY_STEP.wrongPassphrase });
    } finally {
      setBusy(false);
    }
  }

  async function finish(choice: "made" | "skipped" | "kept") {
    if (!session) return;
    if (choice === "made" && !saved) return setError({ saved: RECOVERY_STEP.savedError });
    if (choice === "skipped" && !understood) return setError({ understood: RECOVERY_STEP.skipConfirmError });
    setBusy(true);
    try {
      await saveMove(session, (s) => chooseRecovery(s, choice === "skipped" ? "skipped" : "made"));
      account.forgetSecret();
      await account.reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="recovery-title">
      <StepHeading id="recovery-title">{RECOVERY_STEP.heading}</StepHeading>
      <p className="mt-4 max-w-lead text-step-1 text-muted">{RECOVERY_STEP.text}</p>

      {code ? (
        <div className="mt-8 grid gap-6">
          <div>
            <h2 className="text-step-2 font-bold">{RECOVERY_STEP.codeLabel}</h2>
            <RecoveryCode code={code} />
            <p className="mt-3 max-w-text text-step--1 text-muted">{RECOVERY_STEP.codeText}</p>
          </div>
          <CheckField id="saved" label={RECOVERY_STEP.saved} error={error.saved} checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          <div>
            <Button size="large" disabled={busy} onClick={() => finish("made")}>
              {RECOVERY_STEP.continue}
            </Button>
          </div>
        </div>
      ) : skipping ? (
        <div className="mt-8 grid gap-6">
          <Banner kind="warning">{RECOVERY_STEP.skipWarning}</Banner>
          <CheckField id="understood" label={RECOVERY_STEP.skipConfirm} error={error.understood} checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" disabled={busy} onClick={() => finish("skipped")}>
              {RECOVERY_STEP.skipDo}
            </Button>
            <Button variant="quiet" onClick={() => setSkipping(false)}>
              {RECOVERY_STEP.back}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={make} noValidate className="mt-8 grid gap-6">
          {account.hasRecoveryKey ? <Banner kind="warning">{RECOVERY_STEP.existing}</Banner> : null}
          {account.secret === null ? (
            <TextField
              id="recovery-passphrase"
              label={RECOVERY_STEP.passphrase}
              hint={RECOVERY_STEP.passphraseHint}
              error={error.passphrase}
              type="password"
              autoComplete="current-password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
            />
          ) : error.passphrase ? (
            <Banner kind="error">{error.passphrase}</Banner>
          ) : null}
          {busy ? <Banner>{RECOVERY_STEP.making}</Banner> : null}
          <div className="flex flex-wrap gap-3">
            {account.hasRecoveryKey ? (
              <Button size="large" disabled={busy} onClick={() => finish("kept")}>
                {RECOVERY_STEP.keep}
              </Button>
            ) : null}
            <Button type="submit" size="large" variant={account.hasRecoveryKey ? "secondary" : "primary"} disabled={busy}>
              {RECOVERY_STEP.make}
            </Button>
            <Button variant="quiet" size="large" onClick={() => setSkipping(true)}>
              {RECOVERY_STEP.skip}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
