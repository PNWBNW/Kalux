"use client";

import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { FIELDS_OF_WORK, PRODUCT_NAME } from "@kalux/core";
import { ACCOUNT_FILE_EXTENSION, addRecoveryKey, describeKeySlots, exportAccount } from "@kalux/vault";
import { shortAddress } from "../../account/wallet_view";
import { Button } from "../ui/Button";
import { VisibilityTag } from "../ui/Tag";
import { AppShell } from "./AppShell";
import { DOORS, PROFILE } from "./copy";
import { Banner, CheckField, TextField } from "./Field";
import { RecoveryCode } from "./RecoveryStep";
import { useAccount } from "./session";
import { StepHeading } from "./StepFrame";

// The account page: what the account holds, where it is kept, a saved-account file, the recovery
// key and whether this device keeps the account open. Everything shown here is read from the
// vault on this device.

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-line py-3 sm:grid-cols-[12rem_1fr] sm:gap-4">
      <dt className="text-muted">{term}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

/**
 * The saved-account file's name: the product and the date, never the username or the kind of
 * account, so a Downloads folder, a backup or an attachment does not say whose account it holds.
 */
export function savedFileName(now: number): string {
  return `${PRODUCT_NAME.toLowerCase()}-account-${new Date(now).toISOString().slice(0, 10)}${ACCOUNT_FILE_EXTENSION}`;
}

function SaveCopy() {
  const account = useAccount();
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const session = account.session;
  if (!session) return null;

  async function save() {
    if (!session) return;
    setState("saving");
    try {
      const text = await exportAccount(account.vault, session);
      const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = savedFileName(Date.now());
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setState("saved");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="grid gap-3">
      <div>
        <Button variant="secondary" disabled={state === "saving"} onClick={save}>
          {state === "saving" ? PROFILE.stored.saving : PROFILE.stored.save}
        </Button>
      </div>
      <p className="max-w-text text-step--1 text-muted">{PROFILE.stored.saveHint}</p>
      <div>
        {state === "saved" ? <Banner kind="success">{PROFILE.stored.saved}</Banner> : null}
        {state === "failed" ? <Banner kind="error">{PROFILE.stored.failed}</Banner> : null}
      </div>
    </div>
  );
}

function RecoveryPart() {
  const account = useAccount();
  const session = account.session;
  const [has, setHas] = useState<boolean | null>(null);
  const [making, setMaking] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!session) return;
    let live = true;
    describeKeySlots(account.vault, session)
      .then((slots) => live && setHas(slots.recovery !== null))
      .catch(() => live && setHas(null));
    return () => {
      live = false;
    };
  }, [account.vault, session]);

  if (!session) return null;

  async function make(event: FormEvent) {
    event.preventDefault();
    if (!session) return;
    if (passphrase === "") return setError(PROFILE.recovery.noMatch);
    setBusy(true);
    try {
      const made = await addRecoveryKey(account.vault, { username: session.username, role: session.role, passphrase });
      if (made.ok) {
        setCode(made.code);
        setHas(true);
        setError(null);
        setPassphrase("");
      } else setError(PROFILE.recovery.noMatch);
    } finally {
      setBusy(false);
    }
  }

  if (code) {
    return (
      <div className="grid gap-3">
        <Banner kind="warning">{PROFILE.recovery.made}</Banner>
        <RecoveryCode code={code} />
        <CheckField id="recovery-saved" label={PROFILE.recovery.done} checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        <div>
          <Button
            disabled={!saved}
            onClick={() => {
              setCode(null);
              setSaved(false);
              setMaking(false);
            }}
          >
            {PROFILE.recovery.done}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {has === null ? null : <p>{has ? PROFILE.recovery.has : PROFILE.recovery.none}</p>}
      {making ? (
        <form onSubmit={make} noValidate className="grid max-w-md gap-4">
          <TextField
            id="recovery-passphrase"
            type="password"
            autoComplete="current-password"
            label={PROFILE.recovery.passphrase}
            hint={PROFILE.recovery.passphraseHint}
            error={error}
            value={passphrase}
            onChange={(e) => {
              setPassphrase(e.target.value);
              setError(null);
            }}
          />
          {has ? <p className="text-step--1 text-muted">{PROFILE.recovery.replaceNote}</p> : null}
          <div>
            <Button type="submit" disabled={busy}>
              {busy ? PROFILE.recovery.making : PROFILE.recovery.make}
            </Button>
          </div>
        </form>
      ) : (
        <div>
          <Button variant="secondary" onClick={() => setMaking(true)}>
            {PROFILE.recovery.make}
          </Button>
        </div>
      )}
    </div>
  );
}

function Part({ id, heading, children }: { id: string; heading: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-10">
      <h2 id={id} className="text-step-2 font-bold">
        {heading}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Account() {
  const account = useAccount();
  const { session, state } = account;
  if (!session || !state) return null;
  const field = FIELDS_OF_WORK.byKey(state.profile.fieldOfWork);
  const until = account.rememberedUntil;

  return (
    <div className="page max-w-3xl py-8 lg:py-12">
      <StepHeading id="account-title">{PROFILE.heading}</StepHeading>
      <dl className="mt-6">
        <Row term={PROFILE.rows.username}>
          <span className="inline-flex flex-wrap items-center gap-2">
            {session.username} <VisibilityTag kind="private" label={PROFILE.private} />
          </span>
        </Row>
        <Row term={PROFILE.rows.door}>{DOORS[session.role].title}</Row>
        <Row term={PROFILE.rows.name}>{state.profile.name ?? PROFILE.noName}</Row>
        <Row term={PROFILE.rows.wallet}>{state.setup.wallet ? <span className="font-mono">{shortAddress(state.setup.wallet)}</span> : PROFILE.noWallet}</Row>
        {session.role === "business" ? <Row term={PROFILE.rows.field}>{field && state.profile.fieldOfWork !== "none" ? field.label : PROFILE.noField}</Row> : null}
      </dl>

      <Part id="stored-title" heading={PROFILE.stored.heading}>
        <p className="max-w-lead">{account.namesOpen ? PROFILE.stored.textOpen : PROFILE.stored.text}</p>
        <div className="mt-4">
          <SaveCopy />
        </div>
      </Part>

      <Part id="recovery-title" heading={PROFILE.recovery.heading}>
        <RecoveryPart />
      </Part>

      <Part id="stay-title" heading={PROFILE.stay.heading}>
        <p>{until ? PROFILE.stay.on(new Date(until).toLocaleString()) : PROFILE.stay.off}</p>
      </Part>
    </div>
  );
}

export function AccountPage() {
  return (
    <AppShell place="inside">
      <Account />
    </AppShell>
  );
}
