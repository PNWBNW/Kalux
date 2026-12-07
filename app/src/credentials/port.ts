// The credentials program's writes, behind one small port so the logic runs against a fake
// program in the tests. In the app the port is the wallet package's one write path (useWrite's
// `send`): the pinned-edition check, then Shield (rule K-09). Program, function and inputs come
// from chain's builders only (`issueCredentialInputs`, `revokeCredentialInputs`).
//
// Both calls go with a public fee. `issue` and `revoke` store the calling account in public as the
// issuer, by design (work-history.md, 4.3): a public fee names nobody the call does not already
// name. The worker is never an input.

import type { CredentialsCall } from "@kalux/chain";
import type { FeeChoice, WriteRequest, WriteResult } from "@kalux/wallet";
import { type SendOutcome, type SendStage, outcomeOf } from "../messages/letters";

export type { SendOutcome, SendStage };

/** The fee every credentials call is sent with. */
export const CREDENTIAL_FEE: FeeChoice = "public";

export interface CredentialsPort {
  /** Sends one call and follows it to an end. Never rejects. */
  send(call: CredentialsCall, onStage?: (stage: SendStage) => void): Promise<SendOutcome>;
}

/** The request for the wallet's one write path. */
export function credentialsRequest(call: CredentialsCall): WriteRequest {
  return { program: call.program, function: call.function, inputs: call.inputs, fee: CREDENTIAL_FEE, touches: [] } as WriteRequest;
}

/** The port over the wallet's write path (useWrite's `send`, or sendWrite in the tests). */
export function credentialsPort(write: (request: WriteRequest) => Promise<WriteResult>): CredentialsPort {
  return {
    async send(call, onStage) {
      try {
        onStage?.("checking");
      } catch {
        // a display callback cannot stop a send
      }
      try {
        return outcomeOf(await write(credentialsRequest(call)));
      } catch {
        return { kind: "maybe", detail: "unexpected" };
      }
    },
  };
}
