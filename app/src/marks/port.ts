// The marks program's writes, behind one small port so the logic runs against a fake program in
// the tests. In the app the port is the wallet package's one write path (useWrite's `send`): the
// pinned-edition check, then Shield (rule K-09). Program, function and inputs come from chain's
// builders only (`acceptMarkInputs`).
//
// `accept_mark` goes with a public fee. Its inputs are public, and the program reads the signer's
// own name to find the mark, so the holder's account is public in the transaction by design
// (business-mark.md, section 4, "What is public"): a public fee names nobody the call does not
// already name.

import type { MarksCall } from "@kalux/chain";
import type { FeeChoice, WriteRequest, WriteResult } from "@kalux/wallet";
import { type SendOutcome, type SendStage, outcomeOf } from "../messages/letters";

export type { SendOutcome, SendStage };

/** The fee every marks call from this app is sent with. */
export const MARK_FEE: FeeChoice = "public";

export interface MarksPort {
  /** Sends one call and follows it to an end. Never rejects. */
  send(call: MarksCall, onStage?: (stage: SendStage) => void): Promise<SendOutcome>;
}

/** The request for the wallet's one write path. */
export function marksRequest(call: MarksCall): WriteRequest {
  return { program: call.program, function: call.function, inputs: call.inputs, fee: MARK_FEE, touches: [] } as WriteRequest;
}

/** The port over the wallet's write path (useWrite's `send`, or sendWrite in the tests). */
export function marksPort(write: (request: WriteRequest) => Promise<WriteResult>): MarksPort {
  return {
    async send(call, onStage) {
      try {
        onStage?.("checking");
      } catch {
        // a display callback cannot stop a send
      }
      try {
        return outcomeOf(await write(marksRequest(call)));
      } catch {
        return { kind: "maybe", detail: "unexpected" };
      }
    },
  };
}
