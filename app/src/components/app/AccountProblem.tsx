"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useShield } from "@kalux/wallet";
import { useState } from "react";
import { type LoginProblemScreen, type ProblemScreen, problemScreen } from "../../account/problem";
import type { SessionProblem } from "../../account/session_control";
import { Button } from "../ui/Button";
import { PLACE_PATHS } from "../../account/setup";
import { Banner } from "./Field";
import { ACCOUNT_PROBLEM } from "./problem_copy";
import { useAccount } from "./session";
import { StepHeading } from "./StepFrame";

// The screen for an account that opened but whose stored profile or setup cannot be used here
// (account/problem.ts): what happened, whether anything is lost, and the ways on. It takes the
// place of the setup steps, so it shows no progress list: the person is not on a step. The login
// page shows it too, for an account a newer version saved (LoginProblemScreen), with "Back to log
// in" in place of "Log out", since nothing is open there.

export function ProblemView({
  screen,
  busy,
  onReload,
  onLogOut,
  onBack,
}: {
  screen: ProblemScreen | LoginProblemScreen;
  busy: boolean;
  onReload: () => void;
  onLogOut?: () => void;
  onBack?: () => void;
}) {
  const words = "atLogin" in screen ? ACCOUNT_PROBLEM.atLogin[screen.problem] : ACCOUNT_PROBLEM[screen.problem];
  const id = "problem-title";
  return (
    <section aria-labelledby={id} className="page py-8 lg:py-12">
      <div className="max-w-2xl">
        <StepHeading id={id}>{words.heading}</StepHeading>
        <Banner kind={screen.problem === "newer_version" ? "warning" : "error"} className="mt-6">
          <p>{words.text}</p>
          {"safe" in words ? <p className="mt-2 font-semibold">{words.safe}</p> : null}
        </Banner>
        <p className="mt-6 max-w-text text-muted">{words.next}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          {screen.actions.map((action, i) =>
            action === "reload" ? (
              <Button key={action} variant={i === 0 ? "primary" : "secondary"} onClick={onReload} disabled={busy}>
                <RefreshCw aria-hidden="true" size={18} strokeWidth={1.75} />
                {ACCOUNT_PROBLEM.actions.reload}
              </Button>
            ) : action === "back" ? (
              <Button key={action} variant={i === 0 ? "primary" : "secondary"} onClick={onBack} disabled={busy}>
                {ACCOUNT_PROBLEM.actions.back}
              </Button>
            ) : (
              <Button key={action} variant={i === 0 ? "primary" : "secondary"} onClick={onLogOut} disabled={busy}>
                {busy ? ACCOUNT_PROBLEM.actions.loggingOut : ACCOUNT_PROBLEM.actions.log_out}
              </Button>
            ),
          )}
        </div>
      </div>
    </section>
  );
}

/** The problem screen for the open account, or null when it has none. */
export function AccountProblem({ problem }: { problem: SessionProblem | null }) {
  const account = useAccount();
  const shield = useShield();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const screen = problemScreen(problem);
  if (!screen) return null;

  async function logOut() {
    setBusy(true);
    try {
      if (shield.state.status === "connected" || shield.state.status === "wrong_network") await shield.disconnect();
      await account.logOut();
    } finally {
      setBusy(false);
      router.replace(PLACE_PATHS.login);
    }
  }

  return <ProblemView screen={screen} busy={busy} onReload={() => window.location.reload()} onLogOut={() => void logOut()} />;
}
