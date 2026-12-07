"use client";

// What the board, an opened opportunity with Respond, and "Your responses" read and do, as one
// value in React context. The live provider builds it from the open account, chain's readers and
// the wallet's one write path (the letters port, which asks for a private fee); the sample fixture
// (sample_responses.ts, put on pages only by sample.tsx for screenshots, never by a route of the
// app) builds it from scripted data. The pages never know which.

import { LETTERS_PROGRAM } from "@kalux/chain";
import type { LocalId } from "@kalux/core";
import { type UseWriteStage, useShield, useWrite } from "@kalux/wallet";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { holdLock } from "../../locks/hold";
import type { Me } from "../../messages/incoming";
import { lettersPort } from "../../messages/wallet_port";
import { ALL, type BoardList, type BoardWhich, boardLive, readBoard } from "../../opportunities/board";
import { HIDE_LIST } from "../../opportunities/hide_list";
import { startSentConversations } from "../../opportunities/received";
import {
  type Delivery,
  type OpportunityToRespond,
  type RespondDeps,
  type RespondingData,
  type ResponseInput,
  deliverResponse,
  giveUpResponse,
  loadResponding,
  respond,
  respondLive,
} from "../../opportunities/respond";
import { useAccount } from "../app/session";
import { walletFor } from "../messages/model";

export type BoardPhase = "idle" | "reading" | "ready" | "failed" | "not_live";

export type BoardState = { readonly phase: BoardPhase; readonly which: BoardWhich; readonly list: BoardList | null };

export const EMPTY_BOARD: BoardState = { phase: "idle", which: ALL, list: null };

/** How a response ended. `shown`: the outcome is on the page already, as the response's own entry. */
export type RespondResult = { readonly ok: true; readonly kept?: boolean } | { readonly ok: false; readonly reason: string; readonly shown?: boolean };

export type RespondModel = {
  /** True only in the sample fixture: every page then carries the Sample label. */
  readonly sample: boolean;
  readonly me: Me | null;
  readonly data: RespondingData | null;
  readonly problem: string | null;
  /** The opportunities and names programs are in the table: the board can be read. */
  readonly live: boolean;
  /** The letters program is in the table too: a response can be sent. */
  readonly canRespond: boolean;
  readonly connected: boolean;
  readonly otherWallet: boolean;
  readonly stage: UseWriteStage;
  readonly board: BoardState;
  /** Reads the board from its newest (a new `which`), or the next older page of the one shown. */
  readBoard(which: BoardWhich, more?: boolean): Promise<void>;
  respond(o: OpportunityToRespond, input: ResponseInput): Promise<RespondResult>;
  retry(conversationId: LocalId): Promise<RespondResult>;
  giveUp(conversationId: LocalId): Promise<RespondResult>;
};

const Context = createContext<RespondModel | null>(null);

export const RespondModelProvider = Context.Provider;

/** The model, or null where there is none (a page rendered on its own). */
export const useRespondModel = (): RespondModel | null => useContext(Context);

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/** A response's end as the pages take it: on chain, or why not (shown as the response's entry when it was kept). */
export const fromDelivery = (d: Delivery): RespondResult =>
  !d.ok ? { ok: false, reason: d.reason } : d.outcome.kind === "on_chain" ? { ok: true } : { ok: false, reason: d.outcome.kind === "not_sent" ? d.outcome.problem : "uncertain", shown: true };

/** The live model: the open account's vault, chain's readers and the wallet's one write path. */
export function LiveResponding({ children }: { children: ReactNode }) {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const { session, state, chain } = account;
  const [data, setData] = useState<RespondingData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [board, setBoard] = useState<BoardState>(EMPTY_BOARD);
  const reading = useRef<AbortController | null>(null);

  const live = boardLive(chain);
  const canRespond = respondLive(chain);
  const wallet = walletFor(shield.state, state?.setup.wallet ?? null);
  const connected = wallet === "connected";

  const me: Me | null = useMemo(() => {
    const address = state?.setup.wallet ?? null;
    const name = state?.profile.name ?? null;
    return address && name && state ? { address, name, kind: state.profile.accountKind } : null;
  }, [state]);

  const { send: writeSend } = write;
  const { readRecords } = shield;
  const deps: RespondDeps | null = useMemo(() => {
    if (!session || !me) return null;
    return {
      session,
      me,
      chain,
      letters: lettersPort({ write: (r) => writeSend(r), records: () => readRecords(LETTERS_PROGRAM) }),
      now: () => Date.now(),
      random: randomBytes,
      // This app cannot see the wallet's private records before Shield is asked: Shield refuses when there is none.
      privateFee: async () => "unknown" as const,
      lock: holdLock(session),
    };
  }, [session, me, chain, writeSend, readRecords]);

  const reload = useCallback(async () => {
    if (!session) return;
    try {
      // A response that landed becomes this side's conversation in Messages; nothing is sent.
      await startSentConversations({ session });
    } catch {
      // Tried again on the next read; the response itself is kept either way.
    }
    try {
      const read = await loadResponding(session);
      if (read.ok) {
        setData(read.store);
        setProblem(null);
      } else setProblem(read.reason);
    } catch {
      setProblem("unreadable");
    }
  }, [session]);

  // Read again whenever a send moves: the response is kept from its first stage.
  useEffect(() => {
    void reload();
  }, [reload, write.stage]);

  useEffect(() => () => reading.current?.abort(), []);

  const readBoardPage = useCallback(
    async (which: BoardWhich, more = false) => {
      if (!live) {
        setBoard({ phase: "not_live", which, list: null });
        return;
      }
      const from = more && board.which === which ? board.list : null;
      if (more && from === null) return;
      reading.current?.abort();
      const ctl = new AbortController();
      reading.current = ctl;
      setBoard((b) => ({ phase: "reading", which, list: more ? b.list : null }));
      try {
        const r = await readBoard(chain, which, from, { signal: ctl.signal, hide: HIDE_LIST });
        if (ctl.signal.aborted || r.kind === "aborted") return;
        if (r.kind === "ok") setBoard({ phase: "ready", which, list: r.value });
        else if (r.kind === "not_live") setBoard({ phase: "not_live", which, list: null });
        else setBoard((b) => ({ phase: "failed", which, list: more ? b.list : null }));
      } catch {
        if (!ctl.signal.aborted) setBoard((b) => ({ phase: "failed", which, list: more ? b.list : null }));
      }
    },
    [live, chain, board.which, board.list],
  );

  const guarded = useCallback(
    async (run: (d: RespondDeps) => Promise<RespondResult>): Promise<RespondResult> => {
      if (!deps) return { ok: false, reason: "not_ready" };
      try {
        return await run(deps);
      } catch {
        return { ok: false, reason: "unexpected" };
      } finally {
        await reload();
      }
    },
    [deps, reload],
  );

  const sending = useCallback(
    (run: (d: RespondDeps) => Promise<Delivery>) =>
      guarded(async (d) => {
        // Nothing is sealed or kept while a program is absent or Shield is not the linked account.
        if (!canRespond || !connected) return { ok: false, reason: "closed_page" };
        return fromDelivery(await run(d));
      }),
    [guarded, canRespond, connected],
  );

  const model: RespondModel = {
    sample: false,
    me,
    data,
    problem,
    live,
    canRespond,
    connected,
    otherWallet: wallet === "other",
    stage: write.stage,
    board,
    readBoard: readBoardPage,
    respond: (o, input) => sending((d) => respond(d, o, input)),
    retry: (id) => sending((d) => deliverResponse(d, id)),
    giveUp: (id) =>
      guarded(async (d) => {
        const r = await giveUpResponse(d, id);
        return r.ok ? { ok: true, kept: r.kept } : r;
      }),
  };

  return <RespondModelProvider value={model}>{children}</RespondModelProvider>;
}
