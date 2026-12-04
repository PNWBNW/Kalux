// What every write of the directory and the card shares: the dependencies, the checks of the
// signing account, and what the wallet's answer means for the page.
//
// Every write goes through the wallet package's one write path (useWrite().send in a page,
// sendWrite in a test), which checks the call against chain's function table and the pinned
// editions before Shield is asked (rule K-09). The calls come from chain's builders; no program
// or function name is written here.

import type { ChainContext } from "@kalux/chain";
import type { WriteRequest, WriteResult } from "@kalux/wallet";

export type WriteDeps = {
  readonly chain: ChainContext;
  /** The wallet's one write path. */
  readonly send: (request: WriteRequest) => Promise<WriteResult>;
  /** The account Shield is connected to now, or null when it is not connected. */
  readonly signer: string | null;
};

/** How a write ended, for the page: nothing was asked, the wallet said no, it is on the chain, or it cannot be told. */
export type WriteOutcome<R extends string> =
  /** Refused before Shield was asked: nothing was signed or sent. */
  | { readonly state: "refused"; readonly reason: R | Before }
  /** The program is not live on this network: nothing was read or sent. */
  | { readonly state: "not_live" }
  /** Shield was asked and said no, or was not allowed the program. Nothing was sent. */
  | { readonly state: "declined"; readonly detail: string }
  /** The write path refused it, or the chain rejected it, or Shield failed. */
  | { readonly state: "failed"; readonly detail: string }
  /** Sent, and no final answer yet: it may still land. Shown as not done. */
  | { readonly state: "unknown"; readonly detail: string }
  /** In a block and accepted. */
  | { readonly state: "done" };

/** Refusals every write shares: Shield not connected, connected to another account, the chain not readable. */
export type Before = "no_wallet" | "other_wallet" | "unreadable";

/** Whether Shield is connected to the account linked to this one. Writes go only from that account. */
export function signerCheck(deps: Pick<WriteDeps, "signer">, linked: string | null): Before | null {
  if (deps.signer === null || linked === null) return "no_wallet";
  return deps.signer === linked ? null : "other_wallet";
}

/** What the wallet's one write path answered, for the page. */
export function outcomeOf<R extends string>(result: WriteResult): WriteOutcome<R> {
  switch (result.outcome) {
    case "refused":
      if (result.reason === "not_in_table") return { state: "not_live" };
      if (result.reason === "not_connected" || result.reason === "account_changed") return { state: "refused", reason: "no_wallet" };
      return { state: "failed", detail: result.reason };
    case "not_sent":
      return { state: "declined", detail: result.reason };
    case "wallet_error":
      return { state: "unknown", detail: "wallet_error" };
    case "rejected":
      return { state: "failed", detail: "rejected" };
    case "failed":
      return { state: "failed", detail: result.walletStatus };
    case "unknown":
      return { state: "unknown", detail: result.why };
    case "accepted":
      return { state: "done" };
  }
}

/** Sends one request, never rejecting. */
export async function sendOne<R extends string>(deps: Pick<WriteDeps, "send">, request: WriteRequest): Promise<WriteOutcome<R>> {
  try {
    return outcomeOf<R>(await deps.send(request));
  } catch {
    return { state: "unknown", detail: "unexpected" };
  }
}
