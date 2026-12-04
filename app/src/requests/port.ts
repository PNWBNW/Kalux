// The requests program's writes, behind one small port so the logic runs against a fake program in
// the tests. In the app the port is the wallet package's one write path (useWrite): the pinned-
// edition check, then Shield (rule K-09). Program and function come from chain's builders only.
//
// The fee is always private. `post` and `close` take the request's secret as a private input so
// nothing on chain names the customer; a public fee would name the account that paid it, beside
// the request (programs/README.md, kalux_requests_v1). `answer` is private-fee too: the answering
// account is public there anyway, but one rule for the whole program leaves nothing to get wrong.
// There is no public fallback anywhere in this folder: when Shield cannot pay privately, the write
// fails and the page says so (a test reads every source file here for the word "public" in a fee).

import type { RequestsCall } from "@kalux/chain";
import type { FeeChoice, WriteRequest, WriteResult } from "@kalux/wallet";
import { type SendOutcome, type SendStage, outcomeOf, stageOf } from "../messages/letters";

export type { SendOutcome, SendStage };

/** The only fee this folder ever asks for. */
export const REQUEST_FEE: FeeChoice = "private";

export interface RequestsPort {
  /** Sends one call with a private fee and follows it to an end. Never rejects. */
  send(call: RequestsCall, onStage?: (stage: SendStage) => void): Promise<SendOutcome>;
}

/** The request for the wallet's one write path: always with a private fee. */
export function requestFor(call: RequestsCall): WriteRequest {
  return { program: call.program, function: call.function, inputs: call.inputs, fee: REQUEST_FEE, touches: [] } as WriteRequest;
}

/** The port over the wallet's write path (useWrite's `send`, or sendWrite in the tests). */
export function requestsPort(write: (request: WriteRequest, onStage?: (stage: SendStage) => void) => Promise<WriteResult>): RequestsPort {
  return {
    async send(call, onStage) {
      try {
        onStage?.("checking");
        return outcomeOf(await write(requestFor(call), onStage));
      } catch {
        return { kind: "maybe", detail: "unexpected" };
      }
    },
  };
}

export { stageOf };
