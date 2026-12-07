// The marker's and the admin's writes (business-mark.md, slice M6), behind one small port so the
// logic runs against a fake program in the tests. In the app the port is the wallet package's one
// write path (useWrite's `send`): the pinned-edition check, then Shield (rule K-09). Program,
// function and inputs come from chain's builders only (`markInputs`, `unmarkInputs`,
// `addMarkerInputs`, `retireMarkerInputs`, `reserveForInputs`).
//
// Every call here goes with a public fee. `mark` and `unmark` are checked on chain to be signed by
// the marker itself, and the admin's three functions to be called by the admin directly, so the
// signing account is public in each call by design (business-mark.md, section 4, "What is
// public"): a public fee names nobody the call does not already name.
//
// The admin's functions (`add_marker`, `retire_marker`, `reserve_for`) are marked admin-only in
// chain's function table, and the write path refuses them unless the caller says the connected
// account is the admin. Only the admin's part of the page says so, and only for the account the
// programs' admin annotation names (marker_role.ts); the program still decides on chain.

import type { MarksCall, NamesCall } from "@kalux/chain";
import type { FeeChoice, WriteOptions, WriteRequest, WriteResult } from "@kalux/wallet";
import { type SendOutcome, type SendStage, outcomeOf } from "../messages/letters";

export type { SendOutcome, SendStage };

/** A call this page sends: one of the marks program's, or the names program's `reserve_for`. */
export type MarkerCall = MarksCall | NamesCall;

/** The fee every call from this page is sent with. */
export const MARKER_FEE: FeeChoice = "public";

export type MarkerSendOptions = {
  /** True for the admin's own functions: the write path refuses them otherwise. */
  readonly admin: boolean;
  /** The account the call was planned for, and must be signed by: nothing is sent when Shield holds another. */
  readonly as: string;
  readonly onStage?: (stage: SendStage) => void;
};

export interface MarkerPort {
  /** Sends one call and follows it to an end. Never rejects. */
  send(call: MarkerCall, options: MarkerSendOptions): Promise<SendOutcome>;
}

/** The request for the wallet's one write path. */
export function markerRequest(call: MarkerCall): WriteRequest {
  return { program: call.program, function: call.function, inputs: call.inputs, fee: MARKER_FEE, touches: [] } as WriteRequest;
}

/**
 * The port over the wallet's write path (useWrite's `send`, or sendWrite in the tests). `connected`
 * says which account Shield holds right now: every call is planned for one account (`as`), whose
 * rights the program checks, so when Shield holds another one nothing is sent (`account_changed`),
 * before its fee could be paid for a call the program refuses. The write path itself then checks
 * that the account does not change while it runs.
 */
export function markerPort(
  write: (request: WriteRequest, options: Pick<WriteOptions, "allowAdmin">) => Promise<WriteResult>,
  connected: () => string | null,
): MarkerPort {
  return {
    async send(call, options) {
      try {
        options.onStage?.("checking");
      } catch {
        // a display callback cannot stop a send
      }
      let holds: string | null;
      try {
        holds = connected();
      } catch {
        holds = null;
      }
      if (holds === null || holds !== options.as) return outcomeOf({ outcome: "refused", reason: holds === null ? "not_connected" : "account_changed" });
      try {
        return outcomeOf(await write(markerRequest(call), options.admin ? { allowAdmin: true } : {}));
      } catch {
        return { kind: "maybe", detail: "unexpected" };
      }
    },
  };
}
