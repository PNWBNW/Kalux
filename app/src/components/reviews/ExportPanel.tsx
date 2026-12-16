"use client";

// "Export for the partner app" (docs/architecture/HANDOFF.md, part 7, slice H9): on a side that
// holds a hand-off record for an accepted job, the terms sealed in a small file, with the code
// that opens it. The code is shown once: it and the file live only in this panel's state, are
// never written anywhere, and are gone when the panel closes or the page is left. When the
// account holds two JobAccepted records for one offer, the panel says the offer was accepted twice
// before anything is sealed, and asks which hand-off to export. The partner app is named in words
// only, never linked (K-10); taking a hand-off to it is being built (K-04).

import { Copy, Download, FileLock2, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { NO_PARTNER, partnerApp } from "@kalux/core";
import { showHandoffCode } from "@kalux/crypto";
import type { ExportTarget } from "../../reviews/export";
import { Banner } from "../app/Field";
import { Button } from "../ui/Button";
import { OFFERS } from "./copy";
import type { ExportShown, OffersModel } from "./model";

const E = OFFERS.export;

const TEXTAREA =
  "mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 font-mono text-step--1 text-text break-all";

/** The partner app's name from core's table, or words for one this version does not know. */
function appName(partner: number | null): string {
  const app = partner === null || partner === NO_PARTNER ? undefined : partnerApp(partner);
  return app ? app.name : E.unknownApp;
}

export type ExportViewProps = {
  /** The partner id the kept job names; null when it was kept from its ticket alone. */
  readonly partner: number | null;
  /** The account the offer was made to, on the business's side: its hand-off is "the account you made the offer to". */
  readonly customer: string | null;
  readonly shown: ExportShown | null;
  readonly busy: boolean;
  readonly disabled: boolean;
  onExport(chosen?: string): void;
  onClose(): void;
};

/** What the panel draws for each state; no state of its own but the copy line. */
export function ExportView({ partner, customer, shown, busy, disabled, onExport, onClose }: ExportViewProps) {
  const id = useId();
  const [copied, setCopied] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const name = appName(shown?.ok ? shown.partner : partner);

  if (shown?.ok) {
    const made = shown;
    async function copy() {
      try {
        await navigator.clipboard.writeText(made.text);
        setCopied(E.copied);
      } catch {
        setCopied(E.copyFailed);
        textRef.current?.focus();
        textRef.current?.select();
      }
    }
    function save() {
      // The file goes to the person's own disk, from memory; nothing of it is kept here.
      const url = URL.createObjectURL(new Blob([made.file.slice()], { type: "application/octet-stream" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = E.fileName;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1_000);
    }
    return (
      <section aria-labelledby={`${id}-code`} className="mt-3 rounded-md border border-line-strong p-4">
        {made.twice ? (
          <Banner kind="warning" className="mb-3">
            {E.twice}
          </Banner>
        ) : null}
        <h4 id={`${id}-code`} className="font-semibold">
          {E.codeTitle}
        </h4>
        <p className="mt-1 font-mono text-step-2 font-semibold tracking-wide break-all text-text">{showHandoffCode(made.code)}</p>
        <p className="mt-2 max-w-text text-step--1">{E.codeOnce}</p>
        <h4 className="mt-4 font-semibold">{E.fileTitle}</h4>
        <div className="mt-2 flex flex-wrap gap-3">
          <Button variant="secondary" onClick={save}>
            <Download aria-hidden="true" size={18} strokeWidth={1.75} />
            {E.save}
          </Button>
          <Button variant="secondary" onClick={copy}>
            <Copy aria-hidden="true" size={18} strokeWidth={1.75} />
            {E.copy}
          </Button>
        </div>
        {copied ? (
          <p role="status" className="mt-2 text-step--1 font-medium">
            {copied}
          </p>
        ) : null}
        <label htmlFor={`${id}-text`} className="mt-4 block text-step--1 font-semibold">
          {E.textLabel}
        </label>
        <textarea ref={textRef} id={`${id}-text`} readOnly rows={3} value={made.text} className={TEXTAREA} />
        <p className="mt-3 max-w-text text-step--1">{E.keepApart}</p>
        <p className="mt-1 max-w-text text-step--1 text-muted">{E.beingBuilt(name)}</p>
        <p className="mt-1 max-w-text text-step--1 text-muted">{E.lost}</p>
        <div className="mt-3">
          <Button variant="quiet" onClick={onClose}>
            <X aria-hidden="true" size={18} strokeWidth={1.75} />
            {E.close}
          </Button>
        </div>
      </section>
    );
  }

  if (shown && !shown.ok && shown.choices) {
    return (
      <section aria-labelledby={`${id}-twice`} className="mt-3">
        <Banner kind="warning">
          <span id={`${id}-twice`}>{E.twice}</span>
        </Banner>
        <p className="mt-3 max-w-text text-step--1">{E.choose}</p>
        <ul className="mt-2 grid gap-2">
          {shown.choices.map((c, i) => (
            <li key={c.handoff} className="flex flex-wrap items-center gap-3 rounded-md border border-line p-3">
              <span className="min-w-0 flex-1 text-step--1 [overflow-wrap:anywhere]">{c.onward === null || c.onward === customer ? E.choiceMine(i + 1) : E.choiceOther(i + 1, c.onward)}</span>
              <Button variant="secondary" disabled={busy || disabled} onClick={() => onExport(c.handoff)}>
                {E.exportThis}
              </Button>
            </li>
          ))}
        </ul>
        {busy ? (
          <p role="status" className="mt-2 text-step--1 text-muted">
            {E.making}
          </p>
        ) : null}
        <div className="mt-2">
          <Button variant="quiet" onClick={onClose}>
            {E.closeChoice}
          </Button>
        </div>
      </section>
    );
  }

  return (
    <div className="mt-3">
      <p className="max-w-text text-step--1">{E.lead(name)}</p>
      <p className="mt-1 max-w-text text-step--1 text-muted">{E.beingBuilt(name)}</p>
      <div className="mt-2">
        <Button variant="secondary" disabled={busy || disabled} onClick={() => onExport()}>
          <FileLock2 aria-hidden="true" size={18} strokeWidth={1.75} />
          {E.button}
        </Button>
      </div>
      {busy ? (
        <p role="status" className="mt-2 text-step--1 text-muted">
          {E.making}
        </p>
      ) : null}
      {shown && !shown.ok && shown.line ? (
        <p role="alert" className="mt-2 max-w-text text-step--1 font-medium text-danger">
          {shown.line}
        </p>
      ) : null}
    </div>
  );
}

/** The panel: one export at a time, kept in this component's state alone and dropped on close. */
export function ExportPanel({ target, partner, customer, model }: { target: ExportTarget; partner: number | null; customer: string | null; model: OffersModel }) {
  const [shown, setShown] = useState<ExportShown | null>(null);
  const [busy, setBusy] = useState(false);
  async function run(chosen?: string) {
    setBusy(true);
    try {
      setShown(await model.exportHandoff(target, chosen));
    } finally {
      setBusy(false);
    }
  }
  return (
    <ExportView
      partner={partner}
      customer={customer}
      shown={shown}
      busy={busy}
      disabled={model.stage !== "idle"}
      onExport={(chosen) => void run(chosen)}
      onClose={() => setShown(null)}
    />
  );
}

/** Why a side shows no export, in words. */
export function noExportLine(reason: "no_partner" | "other_onward"): string {
  return reason === "no_partner" ? E.noPartner : E.otherOnward;
}
