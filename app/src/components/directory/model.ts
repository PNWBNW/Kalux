"use client";

// What the directory's own pages hold to write: the chain to read by, the wallet's one write path,
// the account Shield is connected to, and this account's name and linked Shield account. In the
// sample build the account's own pages fall back to the made-up business, and every write still
// goes through the wallet's real path, which stops at chain's table: nothing is ever sent.

import { useShield, useWrite } from "@kalux/wallet";
import { useMemo } from "react";
import type { WriteDeps } from "../../directory/writes";
import { useAccount } from "../app/session";
import { walletFor } from "../messages/model";
import { type DirectorySource, useDirectorySource } from "./source";

export type DirectoryModel = {
  readonly source: DirectorySource;
  readonly deps: WriteDeps | null;
  readonly wallet: "connected" | "other" | "none";
  /** The Shield account linked to this account, or the sample business in the sample build. */
  readonly linked: string | null;
  /** This account's registered name, or the sample business's in the sample build. */
  readonly name: string | null;
  /** Whether `linked` and `name` are the made-up sample's. */
  readonly sample: boolean;
  /** The open account's role; in the sample build with no account, the made-up business's. */
  readonly role: "business" | "worker" | "customer" | null;
};

export function useDirectoryModel(): DirectoryModel {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const source = useDirectorySource();
  const own = account.state?.setup.wallet ?? null;
  const ownName = account.state?.profile.name ?? null;
  const sample = own === null && source.sampleBusiness !== null;
  const linked = own ?? source.sampleBusiness;
  const name = own !== null ? ownName : (source.sampleName ?? ownName);
  const wallet = walletFor(shield.state, own);
  const signer = shield.state.status === "connected" ? shield.state.address : null;
  const { send } = write;
  const deps = useMemo<WriteDeps | null>(() => (source.chain ? { chain: source.chain, send: (r) => send(r), signer } : null), [source.chain, send, signer]);
  return { source, deps, wallet, linked, name, sample, role: account.session?.role ?? (sample ? "business" : null) };
}
