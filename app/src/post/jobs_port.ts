// What posting needs from the chain's write side, behind one small port so the logic can be run
// against a fake chain in the tests: sending one jobs call and following it to an end. In the app
// the port is the wallet package's one write path (useWrite): the pinned-edition check, then
// Shield (K-09). Nothing here calls Shield or the explorer itself, and the program and function
// come from chain's builders (postInputs, updateInputs, closeInputs), never from here.
//
// Every jobs call goes with a public fee. A posting already names the account that posted it, in
// its `poster` member and as the caller of the call, so a public fee says nothing more about who
// posted; a private fee would need a private credits record in Shield, and Shield's private fee has
// failed on some phones (packages/wallet/README.md, Limits). Shield may still pay a fee itself.

import { type JobsCall, isTransactionId } from "@kalux/chain";
import type { WriteRequest, WriteResult } from "@kalux/wallet";
import { type SendOutcome as LetterOutcome, type SendStage, outcomeOf } from "../messages/letters";

export type { SendStage };

/**
 * How a jobs call ended: messages' outcome, with the transaction id kept on a "maybe" when Shield
 * gave one, so a later Try again can look that transaction up before anything is signed again.
 */
export type SendOutcome = Exclude<LetterOutcome, { kind: "maybe" }> | { readonly kind: "maybe"; readonly detail: string; readonly transactionId?: string | null };

/** The write path's result as a jobs outcome: a "maybe" keeps the id of the transaction Shield sent, when it gave one. */
export function jobsOutcomeOf(result: WriteResult): SendOutcome {
  const outcome = outcomeOf(result);
  if (outcome.kind !== "maybe") return outcome;
  const id = result.outcome === "unknown" && isTransactionId(result.transactionId) ? result.transactionId : null;
  return { ...outcome, transactionId: id };
}

export interface JobsPort {
  /** Sends one call and follows it to an end. Never rejects. */
  send(call: JobsCall, onStage?: (stage: SendStage) => void): Promise<SendOutcome>;
}

/** The request for the wallet's one write path. Program and function come from chain's builder. */
export function jobsRequest(call: JobsCall): WriteRequest {
  return { program: call.program, function: call.function, inputs: call.inputs, fee: "public", touches: [] } as WriteRequest;
}

/** The port over the wallet's write path. */
export function jobsPort(write: (request: WriteRequest) => Promise<WriteResult>): JobsPort {
  return {
    async send(call, onStage) {
      try {
        onStage?.("checking");
      } catch {
        // a display callback cannot stop a send
      }
      try {
        return jobsOutcomeOf(await write(jobsRequest(call)));
      } catch {
        return { kind: "maybe", detail: "unexpected", transactionId: null };
      }
    },
  };
}
