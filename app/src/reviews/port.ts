// The reviews program's writes and records, behind one small port so the logic runs against a
// fake program in the tests. In the app the port is the wallet package's one write path (useWrite:
// the pinned-edition check, then Shield; rule K-09) and its record reader (readRecords). Program
// and function come from chain's builders only (offerInputs, acceptInputs), never from here.
//
// The fee is always private. `offer` carries only private inputs and its on-chain code takes none,
// so a public fee would be the one thing in the transaction that names the business, and would
// count its offers. `accept` spends the customer's JobOffer record, and a public fee would name the
// customer beside it (programs/README.md, kalux_reviews_v1, "What is public"). The wallet refuses a
// public fee on any call that spends a record anyway. There is no public fallback anywhere in this
// folder: when Shield cannot pay privately, the write fails and the page says so (a test reads
// every source file here for a fee that is not private).

import { type ReviewsCall, isTransactionId } from "@kalux/chain";
import type { FeeChoice, WriteRequest, WriteResult } from "@kalux/wallet";
import { type RecordsRead, type SendOutcome as LetterOutcome, type SendStage, outcomeOf, stageOf } from "../messages/letters";

export type { RecordsRead, SendStage };
export { stageOf };

/** The only fee this folder ever asks for. */
export const OFFER_FEE: FeeChoice = "private";

/**
 * How a reviews call ended: messages' outcome, with the transaction id kept on a "maybe" when
 * Shield gave one, so a later Try again can ask the explorer how that try ended before anything is
 * signed again.
 */
export type SendOutcome = Exclude<LetterOutcome, { kind: "maybe" }> | { readonly kind: "maybe"; readonly detail: string; readonly transactionId: string | null };

export interface ReviewsPort {
  /** Sends one call with a private fee and follows it to an end. Never rejects. */
  send(call: ReviewsCall, onStage?: (stage: SendStage) => void): Promise<SendOutcome>;
  /** Every record of the reviews program the connected account holds, as the wallet lists them. Never rejects. */
  records(): Promise<RecordsRead>;
}

/** The request for the wallet's one write path: always with a private fee. */
export function reviewsRequest(call: ReviewsCall): WriteRequest {
  return { program: call.program, function: call.function, inputs: call.inputs, fee: OFFER_FEE, touches: [] } as WriteRequest;
}

/** The write path's result as an outcome: a "maybe" keeps the id of the transaction Shield sent, when it gave one. */
export function reviewsOutcomeOf(result: WriteResult): SendOutcome {
  const outcome = outcomeOf(result);
  if (outcome.kind !== "maybe") return outcome;
  const id = result.outcome === "unknown" && isTransactionId(result.transactionId) ? result.transactionId : null;
  return { ...outcome, transactionId: id };
}

/** What the port needs of the wallet: its write path, and its record reader for the reviews program. */
export type WalletIo = {
  readonly write: (request: WriteRequest) => Promise<WriteResult>;
  readonly records: () => Promise<{ readonly ok: true; readonly value: { readonly records: readonly unknown[] } } | { readonly ok: false; readonly reason: string }>;
};

/** The port over the wallet's write path and record reader. */
export function reviewsPort(io: WalletIo): ReviewsPort {
  return {
    async send(call, onStage) {
      try {
        onStage?.("checking");
      } catch {
        // a display callback cannot stop a send
      }
      try {
        return reviewsOutcomeOf(await io.write(reviewsRequest(call)));
      } catch {
        return { kind: "maybe", detail: "unexpected", transactionId: null };
      }
    },
    async records() {
      try {
        const r = await io.records();
        return r.ok ? { ok: true, records: r.value.records } : { ok: false, reason: r.reason };
      } catch {
        return { ok: false, reason: "unexpected" };
      }
    },
  };
}
