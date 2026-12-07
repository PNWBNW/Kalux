"use client";

import { type FormEvent, useEffect, useState } from "react";
import { FIELDS_OF_WORK, type FieldOfWork } from "@kalux/core";
import { useShield, useWrite } from "@kalux/wallet";
import { type RegisterOutcome, registerName } from "../../account/flow";
import { type Availability, type KeptForYou, type TypedName, availability, checkTypedName, readKeptForYou } from "../../account/names";
import { AskForNameLine } from "../marks/AskForNameLine";
import { ASK } from "../marks/ask_copy";
import { putOffName } from "../../account/setup";
import { saveFieldOfWork, saveMove } from "../../account/store";
import { Button } from "../ui/Button";
import { StateTag, VisibilityTag } from "../ui/Tag";
import { NAME_STEP } from "./copy";
import { Banner, type BannerKind, SelectField, TextField } from "./Field";
import { useAccount } from "./session";
import { StepHeading } from "./StepFrame";

// The name: the rule as the person types, the reserved list and the look-alike warning, whether
// it is free (read from the chain), and the register write through the wallet's one path. While
// the names program is not live the page says so, nothing is sent, and the person may finish for
// now with the account marked unfinished (no name is asked for until then). A business also
// picks its field of work here; it is public once a name is registered.

export function typedNameNote(check: TypedName): { kind: "error" | "warning" | "ok"; text: string } | null {
  switch (check.state) {
    case "empty":
      return null;
    case "bad":
      return { kind: "error", text: check.message };
    case "reserved":
      if (check.kept === "business") return { kind: "error", text: check.exact ? NAME_STEP.business(check.name) : NAME_STEP.businessClose(check.name, check.word) };
      return { kind: "error", text: check.exact ? NAME_STEP.reserved(check.name) : NAME_STEP.tooClose(check.name, check.word) };
    case "look_alike":
      return { kind: "warning", text: NAME_STEP.lookAlike(check.like) };
    case "kept":
      return { kind: "ok", text: ASK.nameStep.kept(check.name) };
    case "ok":
      return { kind: "ok", text: NAME_STEP.fits(check.name) };
  }
}

function availabilityNote(a: Availability, name: string): { kind: BannerKind; text: string } {
  switch (a.state) {
    case "not_open":
      return { kind: "info", text: NAME_STEP.closed };
    case "free":
      return { kind: "success", text: NAME_STEP.available.free(name) };
    case "yours":
      return { kind: "success", text: NAME_STEP.available.yours(name) };
    case "taken":
      return { kind: "error", text: NAME_STEP.available.taken(name) };
    case "reserved":
      return { kind: "error", text: NAME_STEP.available.reserved(name) };
    case "held":
      return { kind: "error", text: NAME_STEP.available.held(name) };
    case "unreadable":
      return { kind: "error", text: NAME_STEP.available.unreadable };
  }
}

function outcomeNote(o: RegisterOutcome): { kind: BannerKind; text: string } {
  switch (o.state) {
    case "not_open":
      return { kind: "info", text: NAME_STEP.outcome.notOpen };
    case "unavailable":
      return o.why === "kind" ? { kind: "error", text: NAME_STEP.outcome.kind } : { kind: "error", text: NAME_STEP.outcome.failed };
    case "unreadable":
      return { kind: "error", text: NAME_STEP.available.unreadable };
    case "wallet":
      return { kind: "warning", text: NAME_STEP.outcome.wallet };
    case "declined":
      return { kind: "warning", text: NAME_STEP.outcome.declined };
    case "failed":
      return { kind: "error", text: NAME_STEP.outcome.failed };
    case "unknown":
      return { kind: "warning", text: NAME_STEP.outcome.unknown };
    case "unconfirmed":
      return { kind: "warning", text: NAME_STEP.outcome.unconfirmed };
    case "registered":
      return { kind: "success", text: NAME_STEP.outcome.registered(o.name) };
  }
}

const FIELDS = FIELDS_OF_WORK.entries.filter((f) => f.key !== "none");

export function NameStep() {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const session = account.session;
  const isBusiness = session?.role === "business";
  const stored = account.state?.profile.fieldOfWork ?? "none";
  const [field, setField] = useState<FieldOfWork | "">(stored === "none" ? "" : stored);
  const [typed, setTyped] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [free, setFree] = useState<{ name: string; result: Availability } | null>(null);
  const [outcome, setOutcome] = useState<RegisterOutcome | null>(null);
  const [busy, setBusy] = useState<"check" | "registering" | "later" | null>(null);
  const wallet = account.state?.setup.wallet ?? null;
  // A name on the business list passes only when the chain says the admin kept it for this account.
  const [keptFor, setKeptFor] = useState<{ name: string; wallet: string | null; result: KeptForYou } | null>(null);
  const first = checkTypedName(typed);
  const askable = first.state === "reserved" && first.kept === "business" && first.exact ? first.name : null;
  useEffect(() => {
    if (askable === null || !isBusiness || !account.namesOpen || session === null) return;
    const stop = new AbortController();
    void readKeptForYou(account.chain, askable, wallet, session.role, { signal: stop.signal }).then((result) => {
      if (!stop.signal.aborted) setKeptFor({ name: askable, wallet, result });
    });
    return () => stop.abort();
  }, [askable, isBusiness, account.namesOpen, account.chain, wallet, session]);
  const kept = keptFor !== null && keptFor.name === askable && keptFor.wallet === wallet && keptFor.result === "kept" ? [keptFor.name] : [];
  const check = checkTypedName(typed, [], kept);
  const note = typedNameNote(check);

  function fieldOk(): boolean {
    if (!isBusiness) return true;
    if (field === "") {
      setFieldError(NAME_STEP.fieldError);
      return false;
    }
    setFieldError(null);
    return true;
  }

  async function finishLater() {
    if (!session || !fieldOk()) return;
    setBusy("later");
    try {
      if (isBusiness && field !== "") await saveFieldOfWork(session, field);
      await saveMove(session, (s) => putOffName(s, account.namesOpen));
      await account.reload();
    } finally {
      setBusy(null);
    }
  }

  async function checkFree() {
    if (check.state !== "ok" && check.state !== "look_alike" && check.state !== "kept") return setNameError(note?.text ?? NAME_STEP.nameHint);
    setBusy("check");
    try {
      setFree({ name: check.name, result: await availability(account.chain, check.name, wallet) });
    } finally {
      setBusy(null);
    }
  }

  async function register(event: FormEvent) {
    event.preventDefault();
    if (!account.namesOpen) return finishLater();
    if (!session || !fieldOk()) return;
    if (check.state !== "ok" && check.state !== "look_alike" && check.state !== "kept") return setNameError(note?.text ?? NAME_STEP.nameHint);
    setNameError(null);
    if (!wallet || shield.state.status !== "connected" || shield.state.address !== wallet) return setOutcome({ state: "wallet", why: "not_connected" });
    setBusy("registering");
    try {
      const done = await registerName({ chain: account.chain, send: (r) => write.send(r) }, session, { name: check.name, fieldOfWork: isBusiness && field !== "" ? field : "none", address: wallet });
      setOutcome(done);
      await account.reload();
    } finally {
      setBusy(null);
    }
  }

  const open = account.namesOpen;
  const result = outcome ? outcomeNote(outcome) : null;
  const freeNote = free && check.state !== "empty" && "name" in check && free.name === check.name ? availabilityNote(free.result, free.name) : null;

  return (
    <section aria-labelledby="name-title">
      <StepHeading id="name-title">{NAME_STEP.heading}</StepHeading>
      <p className="mt-4 max-w-lead text-step-1 text-muted">{NAME_STEP.text}</p>
      <div className="mt-4 flex flex-wrap items-start gap-3">
        <VisibilityTag kind="public" label={NAME_STEP.public} />
        <p className="max-w-text text-step--1 text-muted">{NAME_STEP.publicText}</p>
      </div>

      {!open ? (
        <div className="mt-6 grid gap-3">
          <StateTag label={NAME_STEP.closedTag} className="w-fit" />
          <Banner kind="info">{NAME_STEP.closed}</Banner>
        </div>
      ) : null}

      <form onSubmit={register} noValidate className="mt-8 grid gap-6">
        {isBusiness ? (
          <SelectField
            id="field-of-work"
            label={NAME_STEP.field}
            hint={
              <span className="inline-flex flex-wrap items-center gap-2">
                <VisibilityTag kind="public" label={NAME_STEP.public} />
                <span>{NAME_STEP.fieldHint}</span>
              </span>
            }
            error={fieldError}
            value={field}
            onChange={(e) => {
              setField(e.target.value as FieldOfWork | "");
              setFieldError(null);
            }}
          >
            <option value="">{NAME_STEP.fieldPick}</option>
            {FIELDS.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </SelectField>
        ) : null}

        {open ? (
        <TextField
          id="name"
          label={NAME_STEP.name}
          hint={NAME_STEP.nameHint}
          error={nameError ?? (note && note.kind === "error" && typed.length > 0 ? note.text : null)}
          note={note && note.kind !== "error" ? note.text : null}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setNameError(null);
            setOutcome(null);
          }}
        />
        ) : null}
        {open && isBusiness && check.state === "reserved" && check.kept === "business" && check.exact ? <AskForNameLine name={check.name} /> : null}

        {open ? (
          <>
            <p className="max-w-text text-step--1 text-muted">{NAME_STEP.explorerNote}</p>
            {!wallet ? <Banner kind="warning">{NAME_STEP.needWallet}</Banner> : null}
            {freeNote ? <Banner kind={freeNote.kind}>{freeNote.text}</Banner> : null}
            {result ? <Banner kind={result.kind}>{result.text}</Banner> : null}
            {busy === "registering" ? <Banner>{NAME_STEP.registering}</Banner> : null}
            <div className="flex flex-wrap gap-3">
              <Button variant="secondary" disabled={busy !== null} onClick={checkFree}>
                {busy === "check" ? NAME_STEP.checking : NAME_STEP.check}
              </Button>
              <Button type="submit" size="large" disabled={busy !== null || !wallet}>
                {NAME_STEP.register(check.state === "ok" || check.state === "look_alike" || check.state === "kept" ? check.name : NAME_STEP.name.toLowerCase())}
              </Button>
            </div>
          </>
        ) : (
          <div>
            <Button size="large" disabled={busy !== null} onClick={finishLater}>
              {NAME_STEP.finishLater}
            </Button>
          </div>
        )}
      </form>
    </section>
  );
}
