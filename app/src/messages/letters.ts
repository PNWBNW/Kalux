// The two things messages need from the chain, behind one small port so the logic can be run
// against a fake chain in the tests: sending one letters call, and reading this account's letter
// records. In the app the port is the wallet package's one write path (useWrite) and its record
// reader (readRecords); nothing here calls Shield or the explorer itself.
//
// Every message goes with a private fee. A public fee names the account that paid it beside the
// time it was sent (programs/README.md, "What is public"), which on a private message would say
// who wrote. Shield may still pay a fee itself; what it shows then is Shield's.

import { LETTERS_PROGRAM, type LettersCall } from "@kalux/chain";
import type { WriteRequest, WriteResult, WriteStage } from "@kalux/wallet";

/** Where a send is, for the page to show: being checked, Shield asking the person, sent and followed on chain. */
export type SendStage = "checking" | "asking" | "sent";

/** How a send ended. "on_chain": in a block and accepted. "not_sent": nothing landed. "maybe": it cannot be told. */
export type SendOutcome =
  | { readonly kind: "on_chain" }
  | { readonly kind: "not_sent"; readonly problem: "declined" | "not_allowed" | "refused" | "rejected" | "wallet_failed"; readonly detail: string }
  | { readonly kind: "maybe"; readonly detail: string };

export type RecordsRead = { readonly ok: true; readonly records: readonly unknown[] } | { readonly ok: false; readonly reason: string };

export interface LettersPort {
  /** Sends one call and follows it to an end. Never rejects. */
  send(call: LettersCall, onStage?: (stage: SendStage) => void): Promise<SendOutcome>;
  /** Every letter record the account holds, as the wallet hands them over. Never rejects. */
  records(): Promise<RecordsRead>;
}

/** The request for the wallet's one write path. Program and function come from chain's builder, never from here. */
export function requestOf(call: LettersCall): WriteRequest {
  return { program: call.program, function: call.function, inputs: call.inputs, fee: "private", touches: [] } as WriteRequest;
}

export function stageOf(stage: WriteStage): SendStage {
  return stage === "checking" ? "checking" : stage === "asking_wallet" ? "asking" : "sent";
}

/** What a result of the write path means for a letter. */
export function outcomeOf(result: WriteResult): SendOutcome {
  switch (result.outcome) {
    case "accepted":
      return { kind: "on_chain" };
    case "refused":
      return { kind: "not_sent", problem: "refused", detail: result.reason };
    case "not_sent":
      return { kind: "not_sent", problem: result.reason === "declined" ? "declined" : "not_allowed", detail: result.reason };
    case "rejected":
      return { kind: "not_sent", problem: "rejected", detail: "rejected" };
    case "failed":
      return { kind: "not_sent", problem: "wallet_failed", detail: result.walletStatus };
    case "wallet_error":
      return { kind: "maybe", detail: "wallet_error" };
    case "unknown":
      return { kind: "maybe", detail: result.why };
  }
}

/** The program the port reads records of: chain's name for it, never written out here. */
export const LETTERS = LETTERS_PROGRAM;
