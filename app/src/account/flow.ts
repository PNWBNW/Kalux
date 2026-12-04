// The setup steps that reach outside the vault: linking a Shield account and registering a name.
// The pages call these; the tests call them with the fake wallet and a scripted explorer.

import type { ChainContext } from "@kalux/chain";
import type { FieldOfWork, Name } from "@kalux/core";
import type { Role, VaultSession } from "@kalux/vault";
import type { WriteRequest, WriteResult } from "@kalux/wallet";
import { availability, confirmRegistered, namesOpen, registerRequest } from "./names";
import { linkWallet } from "./setup";
import { saveFieldOfWork, saveMove, saveName } from "./store";
import { type WalletKindCheck, checkWalletKind, mayLink } from "./wallet_kind";

export type LinkResult = { readonly ok: true; readonly check: WalletKindCheck } | { readonly ok: false; readonly check: WalletKindCheck };

/** Links the connected Shield account to the open account, once the names program says its kind fits the door (or cannot say yet). */
export async function linkShield(chain: ChainContext, session: VaultSession, address: string): Promise<LinkResult> {
  const check = await checkWalletKind(chain, address, session.role);
  if (!mayLink(check)) return { ok: false, check };
  const move = await saveMove(session, (setup) => linkWallet(setup, address));
  return move.ok ? { ok: true, check } : { ok: false, check: { state: "unreadable", why: move.reason } };
}

export type RegisterOutcome =
  /** The names program is not live: nothing was asked of the wallet. */
  | { readonly state: "not_open" }
  | { readonly state: "unavailable"; readonly why: "taken" | "reserved" | "held" | "kind" }
  | { readonly state: "unreadable" }
  | { readonly state: "wallet"; readonly why: "not_connected" | "wrong_network" | "account_changed" | "busy" }
  | { readonly state: "declined" }
  | { readonly state: "failed"; readonly detail: string }
  /** Sent, and no final answer yet: it may still land. The name is not shown as registered. */
  | { readonly state: "unknown" }
  /** Accepted, but the chain does not show the name as this account's. Not shown as registered. */
  | { readonly state: "unconfirmed" }
  | { readonly state: "registered"; readonly name: Name };

export type RegisterDeps = {
  readonly chain: ChainContext;
  /** The wallet's one write path (useWrite().send in a page, sendWrite in a test). */
  readonly send: (request: WriteRequest) => Promise<WriteResult>;
};

/**
 * Registers `name` for the open account through the wallet's one write path. The name is kept in
 * the profile only when the write was accepted and the chain then shows the account as its owner.
 */
export async function registerName(deps: RegisterDeps, session: VaultSession, request: { name: Name; fieldOfWork: FieldOfWork; address: string }): Promise<RegisterOutcome> {
  const role: Role = session.role;
  if (role === "business") await saveFieldOfWork(session, request.fieldOfWork);
  if (!namesOpen(deps.chain)) return { state: "not_open" };

  const kind = await checkWalletKind(deps.chain, request.address, role);
  if (kind.state === "other_kind") return { state: "unavailable", why: "kind" };
  const free = await availability(deps.chain, request.name, request.address);
  if (free.state === "not_open") return { state: "not_open" };
  if (free.state === "unreadable") return { state: "unreadable" };
  if (free.state === "taken" || free.state === "reserved" || free.state === "held") return { state: "unavailable", why: free.state };
  if (free.state === "yours") {
    await saveName(session, request.name);
    return { state: "registered", name: request.name };
  }

  const built = registerRequest(request.name, role, request.fieldOfWork);
  if (!built.ok) return { state: "failed", detail: built.reason };
  const sent = await deps.send(built.request);
  switch (sent.outcome) {
    case "refused":
      if (sent.reason === "not_in_table") return { state: "not_open" };
      if (sent.reason === "not_connected" || sent.reason === "wrong_network" || sent.reason === "account_changed" || sent.reason === "busy") return { state: "wallet", why: sent.reason };
      return { state: "failed", detail: sent.reason };
    case "not_sent":
      return sent.reason === "declined" ? { state: "declined" } : { state: "failed", detail: sent.reason };
    case "wallet_error":
      return { state: "failed", detail: "wallet_error" };
    case "rejected":
    case "failed":
      return { state: "failed", detail: sent.outcome };
    case "unknown":
      return { state: "unknown" };
    case "accepted": {
      if (!(await confirmRegistered(deps.chain, request.name, request.address))) return { state: "unconfirmed" };
      await saveName(session, request.name);
      return { state: "registered", name: request.name };
    }
  }
}
