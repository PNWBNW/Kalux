"use client";

import { AccountProblem } from "./AccountProblem";
import { AccountStep } from "./AccountStep";
import { AppShell } from "./AppShell";
import { ACCOUNT_ERRORS } from "./copy";
import { DoorStep } from "./DoorStep";
import { Banner } from "./Field";
import { NameStep } from "./NameStep";
import { RecoveryStep } from "./RecoveryStep";
import { useAccount } from "./session";
import { StepFrame } from "./StepFrame";
import { WalletStep } from "./WalletStep";

// Setup, one step at a time, in the order setup.ts gives. The shell sends a finished account on
// to its side and keeps an unfinished one here.

function Steps() {
  const account = useAccount();
  if (account.status !== "in") {
    const door = account.door;
    return (
      <StepFrame step={door ? "account" : "door"}>
        {account.problem === "storage" ? <Banner kind="error" className="mb-6">{ACCOUNT_ERRORS.unexpected}</Banner> : null}
        {door ? <AccountStep door={door} onChangeDoor={() => account.pickDoor(null)} /> : <DoorStep current={null} onPick={account.pickDoor} />}
      </StepFrame>
    );
  }
  // An account that opened but cannot be used here: say what happened and the way on, in place of
  // a step (AccountProblem.tsx). A newer version's account is left exactly as it is.
  if (account.problem && account.problem !== "still_remembered") return <AccountProblem problem={account.problem} />;
  const step = account.step;
  return (
    <StepFrame step={step}>
      {step === "recovery" ? <RecoveryStep key="recovery" /> : null}
      {step === "wallet" ? <WalletStep key="wallet" /> : null}
      {step === "name" ? <NameStep key="name" /> : null}
    </StepFrame>
  );
}

export function SetupFlow() {
  return (
    <AppShell place="setup">
      <Steps />
    </AppShell>
  );
}
