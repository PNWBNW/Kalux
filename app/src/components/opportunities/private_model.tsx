"use client";

// What "Send an opportunity privately" reads and does, as one value in React context. The live
// provider builds it from the open account's vault, chain's bindings and the wallet's one write path
// (the letters port, which asks for a private fee); the sample fixture (sample_private.ts, put on
// pages only by sample.tsx for screenshots, never by a route of the app) builds it from scripted
// data. The page never knows which.

import { type ChainContext, LETTERS_PROGRAM, LISTINGS_PROGRAM, programTable } from "@kalux/chain";
import type { Name, Opportunity } from "@kalux/core";
import { type UseWriteStage, useShield, useWrite } from "@kalux/wallet";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { holdLock } from "../../locks/hold";
import type { Me, Remembered } from "../../messages/incoming";
import { chainLookup } from "../../messages/names_lookup";
import type { Deps as MessagesDeps } from "../../messages/service";
import { lettersPort } from "../../messages/wallet_port";
import { type PrivateDeps, businessesToPick, forwardPrivate, giveUpPrivate, loadPrivate, privateLive, sendPrivately } from "../../opportunities/private";
import type { PrivateKept, PrivateState } from "../../opportunities/private_kept";
import { useAccount } from "../app/session";
import { walletFor } from "../messages/model";

export type PrivateResult = { readonly ok: true } | { readonly ok: false; readonly reason: string };
/** A send that kept the opportunity, with where each business's copy is now. */
export type SendResult = { readonly ok: true; readonly states: readonly PrivateState[] } | { readonly ok: false; readonly reason: string };
export type ForwardResult = { readonly ok: true; readonly sent: number; readonly read: boolean } | { readonly ok: false; readonly reason: string };
export type PickResult = { readonly ok: true; readonly names: readonly Name[]; readonly keptBack: number } | { readonly ok: false; readonly reason: string };

export type PrivateModel = {
  /** True only in the sample fixture: the page then carries the Sample label. */
  readonly sample: boolean;
  readonly me: Me | null;
  readonly kept: PrivateKept | null;
  readonly problem: string | null;
  /** The letters and names programs are in the table: a private opportunity can be sent. */
  readonly live: boolean;
  /** The listings program is in the table: businesses can be picked from the directory. */
  readonly directoryOpen: boolean;
  readonly connected: boolean;
  readonly otherWallet: boolean;
  readonly stage: UseWriteStage;
  /** `attempt` is the page's id for this attempt: sending again with it goes on with what was kept, and keeps nothing new. */
  send(o: Opportunity, names: readonly string[], attempt: string): Promise<SendResult>;
  /** Reads new letters, then moves every copy on. */
  forward(): Promise<ForwardResult>;
  giveUp(id: string, name: string): Promise<PrivateResult>;
  businessesFor(field: Opportunity["fieldOfWork"]): Promise<PickResult>;
};

const Context = createContext<PrivateModel | null>(null);

export const PrivateModelProvider = Context.Provider;

/** The model, or null where there is none (a page rendered on its own). */
export const usePrivateModel = (): PrivateModel | null => useContext(Context);

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/** Whether the listings program is in the table. */
export function directoryLive(chain: ChainContext): boolean {
  const table = chain.table ?? programTable(chain.explorer.network);
  return table[LISTINGS_PROGRAM].present;
}

/** The live model: the open account's vault, chain's bindings and the wallet's one write path. */
export function LivePrivate({ children }: { children: ReactNode }) {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const { session, state, chain } = account;
  const [kept, setKept] = useState<PrivateKept | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const refused = useRef(new Set<string>());
  const remembered = useRef<Remembered>(new Map());

  const live = privateLive(chain);
  const directoryOpen = directoryLive(chain);
  const wallet = walletFor(shield.state, state?.setup.wallet ?? null);
  const connected = wallet === "connected";

  const me: Me | null = useMemo(() => {
    const address = state?.setup.wallet ?? null;
    const name = state?.profile.name ?? null;
    return address && name && state ? { address, name, kind: state.profile.accountKind } : null;
  }, [state]);

  const { send: writeSend } = write;
  const { readRecords } = shield;
  const deps: PrivateDeps | null = useMemo(() => (session && me ? { session, me, chain, now: () => Date.now(), random: randomBytes } : null), [session, me, chain]);
  const messages: MessagesDeps | null = useMemo(() => {
    if (!session || !me) return null;
    return {
      session,
      me,
      letters: lettersPort({ write: (r) => writeSend(r), records: () => readRecords(LETTERS_PROGRAM) }),
      lookup: chainLookup(chain),
      now: () => Date.now(),
      random: randomBytes,
      refused: refused.current,
      remembered: remembered.current,
      lock: holdLock(session),
    };
  }, [session, me, chain, writeSend, readRecords]);

  const reload = useCallback(async () => {
    if (!session) return;
    try {
      const read = await loadPrivate(session);
      if (read.ok) {
        setKept(read.kept);
        setProblem(null);
      } else setProblem(read.reason);
    } catch {
      setProblem("unreadable");
    }
  }, [session]);

  // Read again whenever a send moves: the opportunity and each copy are kept from the first stage.
  useEffect(() => {
    void reload();
  }, [reload, write.stage]);

  const guarded = useCallback(
    async <T extends PrivateResult | SendResult | ForwardResult>(run: (d: PrivateDeps, m: MessagesDeps) => Promise<T>, sends = true): Promise<T | { ok: false; reason: string }> => {
      if (!deps || !messages) return { ok: false, reason: "not_ready" };
      // Nothing is kept or sent while a program is absent or Shield is not the linked account.
      if (sends && (!live || !connected)) return { ok: false, reason: "closed_page" };
      try {
        return await run(deps, messages);
      } catch {
        return { ok: false, reason: "unexpected" };
      } finally {
        await reload();
      }
    },
    [deps, messages, live, connected, reload],
  );

  const model: PrivateModel = {
    sample: false,
    me,
    kept,
    problem,
    live,
    directoryOpen,
    connected,
    otherWallet: wallet === "other",
    stage: write.stage,
    send: (o, names, attempt) =>
      guarded(async (d, m) => {
        const r = await sendPrivately(d, m, o, names, attempt);
        return r.ok ? { ok: true as const, states: r.sent.to.map((t) => t.state) } : r;
      }),
    forward: () => guarded((d, m) => forwardPrivate(d, m)),
    // Giving up only changes what this account keeps: it sends nothing.
    giveUp: (id, name) => guarded((d, m) => giveUpPrivate(d, m, id, name), false),
    async businessesFor(field) {
      if (!directoryOpen || !me) return { ok: false, reason: "not_live" };
      try {
        return await businessesToPick(chain, me, field);
      } catch {
        return { ok: false, reason: "unreadable" };
      }
    },
  };

  return <PrivateModelProvider value={model}>{children}</PrivateModelProvider>;
}
