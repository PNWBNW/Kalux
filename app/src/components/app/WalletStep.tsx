"use client";

import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { useShield } from "@kalux/wallet";
import { linkShield } from "../../account/flow";
import { putOffWallet } from "../../account/setup";
import { saveMove } from "../../account/store";
import { walletView } from "../../account/wallet_view";
import type { WalletKindCheck } from "../../account/wallet_kind";
import { Button, ButtonLink } from "../ui/Button";
import { WALLET_STEP } from "./copy";
import { Banner } from "./Field";
import { useAccount } from "./session";
import { StepHeading } from "./StepFrame";

// Linking Shield: each of the wallet's states with a plain next step, the one-kind-per-wallet
// check through the names program, and, while the programs are not live, the choice to link later.

function kindMessage(check: WalletKindCheck): { kind: "info" | "error"; text: string } | null {
  switch (check.state) {
    case "other_kind":
      return { kind: "error", text: WALLET_STEP.kind.other(check.kind === "business" ? "business" : "person") };
    case "not_open":
      return { kind: "info", text: WALLET_STEP.kind.notOpen };
    case "unreadable":
      return { kind: "error", text: WALLET_STEP.kind.unreadable };
    default:
      return null;
  }
}

export function WalletStep() {
  const account = useAccount();
  const shield = useShield();
  const [check, setCheck] = useState<WalletKindCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const session = account.session;
  const view = walletView(shield.state, WALLET_STEP.states);

  async function link() {
    if (!session || shield.state.status !== "connected") return;
    setBusy(true);
    try {
      const linked = await linkShield(account.chain, session, shield.state.address);
      setCheck(linked.check);
      if (linked.ok) await account.reload();
    } finally {
      setBusy(false);
    }
  }

  async function later() {
    if (!session) return;
    setBusy(true);
    try {
      await saveMove(session, (s) => putOffWallet(s, account.namesOpen));
      await account.reload();
    } finally {
      setBusy(false);
    }
  }

  const note = check ? kindMessage(check) : null;
  return (
    <section aria-labelledby="wallet-title">
      <StepHeading id="wallet-title">{WALLET_STEP.heading}</StepHeading>
      <p className="mt-4 max-w-lead text-step-1 text-muted">{WALLET_STEP.text}</p>
      <p className="mt-4 max-w-lead text-muted">{WALLET_STEP.oneKind}</p>

      <div className="mt-8 grid gap-4" aria-live="polite">
        <Banner kind={view.tone}>{view.message}</Banner>
        {note ? <Banner kind={note.kind}>{note.text}</Banner> : null}
        <div className="flex flex-wrap gap-3">
          {view.action === "connect" ? (
            <Button size="large" onClick={() => void shield.connect()}>
              {shield.state.status === "connect_failed" ? WALLET_STEP.states.tryAgain : WALLET_STEP.states.connect}
            </Button>
          ) : null}
          {view.action === "get_shield" && view.href ? (
            <ButtonLink size="large" variant="secondary" href={view.href} rel="noopener" target="_blank">
              {WALLET_STEP.states.getShield}
              <ArrowUpRight aria-hidden="true" size={18} strokeWidth={1.75} />
            </ButtonLink>
          ) : null}
          {view.action === "link" ? (
            <Button size="large" disabled={busy} onClick={link}>
              {busy ? WALLET_STEP.linking : WALLET_STEP.link}
            </Button>
          ) : null}
        </div>
      </div>

      {!account.namesOpen ? (
        <div className="mt-10 border-t border-line pt-6">
          <p className="max-w-lead text-muted">{WALLET_STEP.later}</p>
          <Button variant="secondary" className="mt-4" disabled={busy} onClick={later}>
            {WALLET_STEP.laterDo}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
