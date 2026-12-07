"use client";

// What the requests pages read and do, as one value in React context. The live provider builds it
// from the open account, the explorer and Shield; the sample fixture (sample.tsx, imported only by
// pages added for screenshots, never by a route of the app) builds it from fixed data. The pages
// never know which.

import { LETTERS_PROGRAM, LISTINGS_PROGRAM, NAMES_PROGRAM, type ChainContext, type ProgramName, programTable } from "@kalux/chain";
import type { RequestInput } from "@kalux/core";
import type { Role } from "@kalux/vault";
import { type UseWriteStage, useShield, useWrite } from "@kalux/wallet";
import { useRouter } from "next/navigation";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { holdLock } from "../../locks/hold";
import type { Me, Remembered } from "../../messages/incoming";
import { chainLookup } from "../../messages/names_lookup";
import { type Deps as MessagesDeps, startConversation } from "../../messages/service";
import { lettersPort } from "../../messages/wallet_port";
import type { Kept } from "../../requests/kept";
import { requestsPort } from "../../requests/port";
import { businessesInField, forwardPrivate, sendPrivately } from "../../requests/private";
import {
  type BoardRow,
  type DraftResult,
  type MineRow,
  type MyField,
  type ReadAnswer,
  type RequestsDeps,
  type RequestsMe,
  type Sent,
  answerRequest,
  closeRequest,
  draftRequest,
  giveUpAnswer,
  giveUpPost,
  loadKept,
  myField,
  postRequest,
  readFieldPage,
  readMine,
  readOlderAnswers,
  readOneRequest,
  requestsOpen,
  retryAnswer,
  retryPost,
} from "../../requests/service";
import { useAccount } from "../app/session";
import { walletFor } from "../messages/model";
import { threadHref } from "../messages/copy";

/** How an action ended. `shown`: the outcome is already on the page, as the request's own state. */
export type ActResult = { readonly ok: true; readonly id?: string } | { readonly ok: false; readonly reason: string; readonly shown?: boolean };

export type BoardState = {
  readonly busy: boolean;
  readonly rows: readonly BoardRow[];
  readonly hidden: number;
  readonly next: number | null;
  readonly height: number | null;
  readonly failure: string | null;
};

export type MineState = { readonly busy: boolean; readonly rows: readonly MineRow[] | null; readonly failure: string | null };

export type OneRead = Awaited<ReturnType<typeof readOneRequest>>;

export type RequestsModel = {
  /** True only in the sample fixture: every page then carries the Sample label. */
  readonly sample: boolean;
  readonly role: Role | null;
  readonly me: RequestsMe | null;
  /** The requests program is in this network's table. */
  readonly live: boolean;
  readonly lettersOpen: boolean;
  readonly listingsOpen: boolean;
  /** Shield is connected, to the account linked to this one. */
  readonly connected: boolean;
  readonly otherWallet: boolean;
  readonly stage: UseWriteStage;
  readonly problem: string | null;
  readonly kept: Kept | null;
  readonly mine: MineState;
  readonly field: MyField | null;
  readonly board: BoardState;
  loadMore(): Promise<void>;
  refresh(): Promise<void>;
  readOne(id: string): Promise<OneRead>;
  draft(input: RequestInput, days: number): Promise<DraftResult>;
  post(input: RequestInput, days: number): Promise<ActResult>;
  retryPost(id: string): Promise<ActResult>;
  giveUpPost(id: string): Promise<ActResult>;
  /** Older answers of one of this account's requests, from a row's `answersNext`. */
  olderAnswers(id: string, before: number): Promise<{ ok: true; answers: readonly ReadAnswer[]; next: number | null } | { ok: false; reason: string }>;
  close(id: string): Promise<ActResult>;
  answer(id: string, text: string): Promise<ActResult>;
  retryAnswer(id: string): Promise<ActResult>;
  giveUpAnswer(id: string): Promise<ActResult>;
  sendPrivately(input: RequestInput, names: readonly string[]): Promise<ActResult>;
  forward(): Promise<{ ok: true; sent: number } | { ok: false; reason: string }>;
  /** `keptBack`: listed businesses left out because their name is one this app keeps back. */
  businessesIn(fieldCode: number): Promise<{ ok: true; names: readonly string[]; keptBack?: number } | { ok: false; reason: string }>;
  /** Starts (or opens) a conversation with a business and goes to it. */
  continueWith(name: string): Promise<ActResult>;
  go(href: string): void;
};

const Context = createContext<RequestsModel | null>(null);

export const RequestsModelProvider = Context.Provider;

export function useRequests(): RequestsModel {
  const value = useContext(Context);
  if (!value) throw new Error("useRequests needs a requests provider above it");
  return value;
}

export const EMPTY_BOARD: BoardState = { busy: false, rows: [], hidden: 0, next: null, height: null, failure: null };

/** Whether a program is in this network's table. */
export function programIn(chain: ChainContext, program: ProgramName): boolean {
  const table = chain.table ?? programTable(chain.explorer.network);
  return table[program].present;
}

/** A send's end, as the pages show it. */
export const fromSent = (s: Sent): ActResult =>
  !s.ok ? s : s.outcome.kind === "on_chain" ? { ok: true, id: s.id } : { ok: false, reason: s.outcome.kind === "not_sent" ? s.outcome.problem : "uncertain", shown: true };

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/** The live model: the open account's vault, chain's bindings and the wallet's one write path. */
export function LiveRequests({ children }: { children: ReactNode }) {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const router = useRouter();
  const { session, state, chain } = account;
  const [kept, setKept] = useState<Kept | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [mine, setMine] = useState<MineState>({ busy: false, rows: null, failure: null });
  const [field, setField] = useState<MyField | null>(null);
  const [board, setBoard] = useState<BoardState>(EMPTY_BOARD);
  const refused = useRef(new Set<string>());
  const remembered = useRef<Remembered>(new Map());

  const live = requestsOpen(chain);
  const lettersOpen = programIn(chain, LETTERS_PROGRAM) && programIn(chain, NAMES_PROGRAM);
  const listingsOpen = programIn(chain, LISTINGS_PROGRAM);
  const wallet = walletFor(shield.state, state?.setup.wallet ?? null);
  const connected = wallet === "connected";
  const role = session?.role ?? null;

  const me: RequestsMe | null = useMemo(() => {
    const address = state?.setup.wallet ?? null;
    return address && state ? { address, name: state.profile.name ?? null, kind: state.profile.accountKind } : null;
  }, [state]);

  const { send: writeSend } = write;
  const { readRecords } = shield;
  const deps: RequestsDeps | null = useMemo(() => {
    if (!session || !me) return null;
    return {
      session,
      chain,
      me,
      port: requestsPort((r) => writeSend(r)),
      now: () => Date.now(),
      random: randomBytes,
      // Shield does not tell an app whether it holds a private credits record: the wallet is asked,
      // and a refusal there is shown as one. Never a public fee.
      privateFee: async () => "unknown" as const,
      lock: holdLock(session),
    };
  }, [session, me, chain, writeSend]);

  const messages: MessagesDeps | null = useMemo(() => {
    if (!session || !me || me.name === null) return null;
    const m: Me = { address: me.address, name: me.name, kind: me.kind };
    return {
      session,
      me: m,
      letters: lettersPort({ write: (r) => writeSend(r), records: () => readRecords(LETTERS_PROGRAM) }),
      lookup: chainLookup(chain),
      now: () => Date.now(),
      random: randomBytes,
      refused: refused.current,
      remembered: remembered.current,
      lock: holdLock(session),
    };
  }, [session, me, chain, writeSend, readRecords]);

  const reloadKept = useCallback(async () => {
    if (!session) return;
    try {
      const read = await loadKept(session);
      if (read.ok) {
        setKept(read.kept);
        setProblem(null);
      } else setProblem(read.reason);
    } catch {
      setProblem("unreadable");
    }
  }, [session]);

  const readMineNow = useCallback(async () => {
    if (!deps || role !== "customer") return;
    setMine((m) => ({ ...m, busy: true, failure: null }));
    try {
      const r = await readMine(deps);
      setMine({ busy: false, rows: r.ok ? r.rows : null, failure: r.ok ? null : r.reason });
    } catch {
      setMine({ busy: false, rows: null, failure: "unreadable" });
    }
  }, [deps, role]);

  const readBoard = useCallback(
    async (more: boolean) => {
      if (!deps || role !== "business" || !live) return;
      setBoard((b) => ({ ...b, busy: true, failure: null }));
      try {
        let f = field;
        if (!f || !f.ok) {
          f = await myField(deps);
          setField(f);
        }
        if (!f.ok) {
          setBoard((b) => ({ ...b, busy: false }));
          return;
        }
        const code = f.code;
        const page = await readFieldPage(deps, code, more ? (board.next ?? undefined) : undefined);
        if (!page.ok) {
          setBoard((b) => ({ ...b, busy: false, failure: page.reason }));
          return;
        }
        setBoard((b) => ({
          busy: false,
          rows: more ? [...b.rows, ...page.page.rows] : page.page.rows,
          hidden: (more ? b.hidden : 0) + page.page.hidden,
          next: page.page.next,
          height: page.page.height,
          failure: null,
        }));
      } catch {
        setBoard((b) => ({ ...b, busy: false, failure: "unreadable" }));
      }
    },
    [deps, role, live, field, board.next],
  );

  const refresh = useCallback(async () => {
    await reloadKept();
    if (role === "customer") await readMineNow();
    if (role === "business") await readBoard(false);
  }, [reloadKept, readMineNow, readBoard, role]);

  const firstRead = useRef(false);
  useEffect(() => {
    if (firstRead.current || !deps) return;
    firstRead.current = true;
    void refresh();
  }, [deps, refresh]);

  // Read the kept requests again whenever a send moves: each is kept from its first stage.
  useEffect(() => {
    void reloadKept();
  }, [reloadKept, write.stage]);

  const guarded = useCallback(
    async (run: (d: RequestsDeps) => Promise<ActResult>, needsSend: boolean): Promise<ActResult> => {
      if (!deps) return { ok: false, reason: "not_ready" };
      // Nothing is made or kept while the program is absent or Shield is not the linked account.
      if (needsSend && (!live || !connected)) return { ok: false, reason: "closed_programs" };
      try {
        return await run(deps);
      } catch {
        return { ok: false, reason: "unexpected" };
      } finally {
        await refresh();
      }
    },
    [deps, live, connected, refresh],
  );

  const model: RequestsModel = {
    sample: false,
    role,
    me,
    live,
    lettersOpen,
    listingsOpen,
    connected,
    otherWallet: wallet === "other",
    stage: write.stage,
    problem,
    kept,
    mine,
    field,
    board,
    loadMore: () => readBoard(true),
    refresh,
    async readOne(id) {
      if (!live) return { ok: false, reason: "not_live" };
      try {
        return await readOneRequest({ chain }, id);
      } catch {
        return { ok: false, reason: "unreadable" };
      }
    },
    draft: (input, days) => draftRequest(input, days),
    post: (input, days) => guarded(async (d) => fromSent(await postRequest(d, input, days)), true),
    retryPost: (id) => guarded(async (d) => fromSent(await retryPost(d, id)), true),
    giveUpPost: (id) => guarded((d) => giveUpPost(d, id), false),
    async olderAnswers(id, before) {
      if (!deps || !live) return { ok: false, reason: "not_live" };
      try {
        return await readOlderAnswers(deps, id, before);
      } catch {
        return { ok: false, reason: "unreadable" };
      }
    },
    close: (id) => guarded(async (d) => fromSent(await closeRequest(d, id)), true),
    answer: (id, text) => guarded(async (d) => fromSent(await answerRequest(d, id, text)), true),
    retryAnswer: (id) => guarded(async (d) => fromSent(await retryAnswer(d, id)), true),
    giveUpAnswer: (id) => guarded((d) => giveUpAnswer(d, id), false),
    sendPrivately: (input, names) =>
      guarded(async (d) => {
        if (!messages || !lettersOpen || !connected) return { ok: false, reason: "closed_programs" };
        const r = await sendPrivately(d, messages, input, names);
        return r.ok ? { ok: true, id: r.request.id } : r;
      }, false),
    async forward() {
      if (!deps || !messages || !lettersOpen || !connected) return { ok: false, reason: "closed_programs" };
      try {
        return await forwardPrivate(deps, messages);
      } catch {
        return { ok: false, reason: "unexpected" };
      } finally {
        await reloadKept();
      }
    },
    async businessesIn(fieldCode) {
      if (!listingsOpen) return { ok: false, reason: "not_live" };
      try {
        return await businessesInField(chain, fieldCode);
      } catch {
        return { ok: false, reason: "unreadable" };
      }
    },
    async continueWith(name) {
      if (!messages || !lettersOpen) return { ok: false, reason: "closed_programs" };
      try {
        const started = await startConversation(messages, name);
        if (!started.ok) return started;
        router.push(threadHref(started.id));
        return { ok: true };
      } catch {
        return { ok: false, reason: "unexpected" };
      }
    },
    go: (href) => router.push(href),
  };

  return <RequestsModelProvider value={model}>{children}</RequestsModelProvider>;
}
