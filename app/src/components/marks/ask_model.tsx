"use client";

// What the "Your mark" and "Ask for your name" pages read and do, as one value in React context.
// The live provider builds it from the open account (its vault, its chain and the wallet's one
// write path); the sample fixture (sample.tsx, imported only by a page added for screenshots, never
// by a route of the app) builds it from fixed data. The pages never know which.

import type { MarkNetwork, Name } from "@kalux/core";
import type { Role } from "@kalux/vault";
import { useShield, useWrite } from "@kalux/wallet";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { type AcceptDone, type OwnMark, acceptMark, readOwnMark } from "../../marks/accept";
import { type AskInput, type AskRefusal, type Asks, type MarkAsk, checkHeld, keepAsk, loadAsks, planAsk, removeAsk } from "../../marks/ask";
import { marksLive } from "../../marks/live";
import { type PendingStanding, settlePending } from "../../marks/pending";
import { marksPort } from "../../marks/port";
import { useAccount } from "../app/session";
import { walletFor } from "../messages/model";
import { ASK } from "./ask_copy";

/** How an action ended, with the words the page shows for it. */
export type ActResult = { readonly ok: boolean; readonly line: string };

export type KeepResult = { readonly ok: true; readonly ask: MarkAsk } | { readonly ok: false; readonly refusal: AskRefusal };

export type MarkAsksModel = {
  /** True only in the sample fixture: every part then carries the Sample label. */
  readonly sample: boolean;
  readonly role: Role | null;
  /** The business name this account holds, as its vault keeps it. */
  readonly name: Name | null;
  /** The Shield account linked to this one: the token names it. */
  readonly wallet: string | null;
  readonly network: MarkNetwork;
  /** The marks and names programs are in this network's table. */
  readonly marksLive: boolean;
  /** Shield is connected, to the account linked to this one. */
  readonly connected: boolean;
  readonly busy: boolean;
  /** The kept requests; null when they could not be read; undefined before the first read. */
  readonly asks: Asks | null | undefined;
  /** The mark on this account's name; undefined before the first read. */
  readonly own: OwnMark | undefined;
  /** Whether an accept of the waiting mark may still land (pending.ts); undefined before the first read. */
  readonly pending: PendingStanding | undefined;
  keep(input: AskInput): Promise<KeepResult>;
  remove(ask: MarkAsk): Promise<ActResult>;
  accept(): Promise<ActResult>;
  refresh(): Promise<void>;
};

const Context = createContext<MarkAsksModel | null>(null);

export const MarkAsksProvider = Context.Provider;

export function useMarkAsks(): MarkAsksModel {
  const value = useContext(Context);
  if (!value) throw new Error("useMarkAsks needs a provider above it");
  return value;
}

/** The words for how an accept ended. */
export function acceptLine(done: AcceptDone): ActResult {
  const O = ASK.outcome;
  if (!done.ok) return { ok: false, line: O.refusal[done.reason] };
  const o = done.outcome;
  switch (o.kind) {
    case "accepted":
      return { ok: true, line: O.accepted };
    case "accepted_other":
      return { ok: false, line: O.acceptedOther };
    case "accepted_hidden":
      return { ok: false, line: O.acceptedHidden };
    case "unconfirmed":
      return { ok: false, line: O.unconfirmed };
    case "maybe":
      return { ok: false, line: O.maybe };
    case "not_sent":
      if (o.problem === "declined") return { ok: false, line: O.declined };
      if (o.problem === "rejected") return { ok: false, line: O.rejected };
      if (o.problem === "refused" && ["not_connected", "wrong_network", "account_changed", "busy"].includes(o.detail)) return { ok: false, line: O.wallet };
      return { ok: false, line: O.notSent };
  }
}

/** The live model: the open account's vault, chain's bindings and the wallet's one write path. */
export function LiveMarkAsks({ children }: { children: ReactNode }) {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const { session, state, chain } = account;
  const role = session?.role ?? null;
  const name = state?.profile.name ?? null;
  const wallet = state?.setup.wallet ?? null;
  const connected = walletFor(shield.state, wallet) === "connected";
  const live = marksLive(chain);
  const [asks, setAsks] = useState<Asks | null | undefined>(undefined);
  const [own, setOwn] = useState<OwnMark | undefined>(undefined);
  const [pending, setPending] = useState<PendingStanding | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!session) return;
    try {
      setAsks(await loadAsks(session));
    } catch {
      setAsks(null);
    }
    if (role !== "business") return setOwn(undefined);
    let read: OwnMark;
    try {
      read = await readOwnMark(chain, name, wallet);
    } catch {
      read = { kind: "failed" };
    }
    // An accept handed to Shield earlier, on this device or another tab, may still land.
    let held: PendingStanding;
    try {
      held = await settlePending(session, name, read, Date.now());
    } catch {
      held = { kind: "damaged" };
    }
    setOwn(read);
    setPending(held);
  }, [session, role, chain, name, wallet]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const keep = useCallback(
    async (input: AskInput): Promise<KeepResult> => {
      if (!session || role === null) return { ok: false, refusal: { reason: "damaged" } };
      const planned = planAsk(input, { role, name, wallet }, chain.explorer.network.name, Date.now());
      if (!planned.ok) return planned;
      setBusy(true);
      try {
        const held = await checkHeld(chain, planned.ask);
        if (held !== null) return { ok: false, refusal: held };
        const kept = await keepAsk(session, planned.ask);
        return kept.ok ? { ok: true, ask: planned.ask } : kept;
      } catch {
        return { ok: false, refusal: { reason: "damaged" } };
      } finally {
        setBusy(false);
        await refresh();
      }
    },
    [session, role, name, wallet, chain, refresh],
  );

  const remove = useCallback(
    async (ask: MarkAsk): Promise<ActResult> => {
      if (!session) return { ok: false, line: ASK.refusal.damaged };
      try {
        return (await removeAsk(session, ask)) ? { ok: true, line: ASK.request.removed } : { ok: false, line: ASK.refusal.damaged };
      } catch {
        return { ok: false, line: ASK.refusal.damaged };
      } finally {
        await refresh();
      }
    },
    [session, refresh],
  );

  const { send } = write;
  const port = useMemo(() => marksPort((r) => send(r)), [send]);
  const accept = useCallback(async (): Promise<ActResult> => {
    // Nothing is read again or built while the programs are absent.
    if (!live) return { ok: false, line: ASK.outcome.refusal.not_live };
    if (own?.kind !== "waiting" || name === null || wallet === null) return { ok: false, line: ASK.outcome.refusal.not_waiting };
    if (!session) return { ok: false, line: ASK.outcome.notSent };
    if (pending?.kind === "holding") return { ok: false, line: ASK.outcome.refusal.pending };
    if (!connected) return { ok: false, line: ASK.outcome.wallet };
    setBusy(true);
    try {
      return acceptLine(await acceptMark({ chain, port, session }, name, wallet, own.mark));
    } catch {
      return { ok: false, line: ASK.outcome.notSent };
    } finally {
      setBusy(false);
      await refresh();
    }
  }, [live, own, pending, session, name, wallet, connected, chain, port, refresh]);

  const value: MarkAsksModel = {
    sample: false,
    role,
    name,
    wallet,
    network: chain.explorer.network.name,
    marksLive: live,
    connected,
    busy: busy || (write.stage !== "idle" && write.stage !== "wallet_still_open"),
    asks,
    own,
    pending,
    keep,
    remove,
    accept,
    refresh,
  };
  return <MarkAsksProvider value={value}>{children}</MarkAsksProvider>;
}
