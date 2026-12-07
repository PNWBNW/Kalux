// What posting an opportunity needs from the chain's write side, behind one small port so the logic
// can be run against a fake chain in the tests: sending one opportunities call and following it to
// an end. In the app the port is the wallet package's one write path (useWrite): the pinned-edition
// check, then Shield (K-09). Nothing here calls Shield or the explorer itself, and the program and
// function come from chain's builders (postOpportunityInputs, updateOpportunityInputs,
// closeOpportunityInputs), never from here.
//
// Every opportunities call goes with a public fee. An opportunity already names the account that
// posted it, in its `poster` member and as the caller of the call, so a public fee says nothing more
// about who posted. Responses (the next slice) are another matter: they go through the letters port
// with a private fee only, since a public fee would name the responder.

import type { OpportunitiesCall } from "@kalux/chain";
import type { WriteRequest, WriteResult } from "@kalux/wallet";
import { type SendOutcome, type SendStage, jobsOutcomeOf } from "../post/jobs_port";

export type { SendOutcome, SendStage };

export interface OpportunitiesPort {
  /** Sends one call and follows it to an end. Never rejects. */
  send(call: OpportunitiesCall, onStage?: (stage: SendStage) => void): Promise<SendOutcome>;
}

/** The request for the wallet's one write path. Program and function come from chain's builder. */
export function opportunitiesRequest(call: OpportunitiesCall): WriteRequest {
  return { program: call.program, function: call.function, inputs: call.inputs, fee: "public", touches: [] } as WriteRequest;
}

/** The port over the wallet's write path. */
export function opportunitiesPort(write: (request: WriteRequest) => Promise<WriteResult>): OpportunitiesPort {
  return {
    async send(call, onStage) {
      try {
        onStage?.("checking");
      } catch {
        // a display callback cannot stop a send
      }
      try {
        return jobsOutcomeOf(await write(opportunitiesRequest(call)));
      } catch {
        return { kind: "maybe", detail: "unexpected", transactionId: null };
      }
    },
  };
}
