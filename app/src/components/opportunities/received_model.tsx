"use client";

// What "Responses received" reads and does, as one value in React context. The live provider builds
// it from the open account's vault, chain's readers and Shield's record reader (through the letters
// port, whose write is never used here: reading responses sends nothing); the sample fixture
// (sample_received.ts, put on pages only by sample.tsx for screenshots, never by a route of the app)
// builds it from scripted data. The page never knows which.

import { LETTERS_PROGRAM } from "@kalux/chain";
import { useShield } from "@kalux/wallet";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Me } from "../../messages/incoming";
import { lettersPort } from "../../messages/wallet_port";
import { type ReceiveDeps, type ReceiveReport, type ReceivedData, loadReceived, newKnown, receiveLive, receiveResponses } from "../../opportunities/received";
import { useAccount } from "../app/session";
import { walletFor } from "../messages/model";

export type CheckState = { readonly busy: boolean; readonly report: ReceiveReport | null; readonly failed: boolean };

export const IDLE_CHECK: CheckState = { busy: false, report: null, failed: false };

export type ReceivedModel = {
  /** True only in the sample fixture: the page then carries the Sample label. */
  readonly sample: boolean;
  readonly me: Me | null;
  /** What the vault keeps: the posted opportunities, the responses, their verdicts and conversations. */
  readonly data: ReceivedData | null;
  readonly problem: string | null;
  /** The letters, names and opportunities programs are in chain's table: responses can be read. */
  readonly live: boolean;
  readonly connected: boolean;
  readonly otherWallet: boolean;
  readonly check: CheckState;
  /** Reads the records, opens and checks what is new, keeps the verdicts. Sends nothing. */
  checkNow(): Promise<void>;
};

const Context = createContext<ReceivedModel | null>(null);

export const ReceivedModelProvider = Context.Provider;

/** The model, or null where there is none (a page rendered on its own). */
export const useReceivedModel = (): ReceivedModel | null => useContext(Context);

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/** The live model: the open account's vault, chain's readers and Shield's records. */
export function LiveReceived({ children }: { children: ReactNode }) {
  const account = useAccount();
  const shield = useShield();
  const { session, state, chain } = account;
  const [data, setData] = useState<ReceivedData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [check, setCheck] = useState<CheckState>(IDLE_CHECK);
  const checkedOnce = useRef(false);
  // The parcels this page has read already, so a second check in the same visit skips them early.
  const known = useRef(newKnown());

  const live = receiveLive(chain);
  const wallet = walletFor(shield.state, state?.setup.wallet ?? null);
  const connected = wallet === "connected";

  const me: Me | null = useMemo(() => {
    const address = state?.setup.wallet ?? null;
    const name = state?.profile.name ?? null;
    return address && name && state ? { address, name, kind: state.profile.accountKind } : null;
  }, [state]);

  const { readRecords } = shield;
  const deps: ReceiveDeps | null = useMemo(() => {
    if (!session || !me) return null;
    return {
      session,
      me,
      chain,
      // Only the record reader is taken: this page writes nothing to the chain.
      letters: { records: lettersPort({ write: () => Promise.reject(new Error("reading responses sends nothing")), records: () => readRecords(LETTERS_PROGRAM) }).records },
      now: () => Date.now(),
      random: randomBytes,
    };
  }, [session, me, chain, readRecords]);

  const reload = useCallback(async () => {
    if (!session) return;
    try {
      const read = await loadReceived(session);
      if (read.ok) {
        setData(read.store);
        setProblem(null);
      } else setProblem(read.reason);
    } catch {
      setProblem("unreadable");
    }
  }, [session]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const checkNow = useCallback(async () => {
    if (!deps || !live || !connected) return;
    setCheck((c) => ({ ...c, busy: true, failed: false }));
    try {
      const done = await receiveResponses(deps, known.current);
      setCheck({ busy: false, report: done.ok ? done.report : null, failed: !done.ok });
    } catch {
      setCheck({ busy: false, report: null, failed: true });
    }
    await reload();
  }, [deps, live, connected, reload]);

  // Check once when the page opens with everything in place; after that, on the button.
  useEffect(() => {
    if (checkedOnce.current || !deps || !live || !connected || deps.me.kind !== "business") return;
    checkedOnce.current = true;
    void checkNow();
  }, [deps, live, connected, checkNow]);

  const model: ReceivedModel = {
    sample: false,
    me,
    data,
    problem,
    live,
    connected,
    otherWallet: wallet === "other",
    check,
    checkNow,
  };

  return <ReceivedModelProvider value={model}>{children}</ReceivedModelProvider>;
}
