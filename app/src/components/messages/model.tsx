"use client";

// What the messages pages read and do, as one value in React context. The live provider builds it
// from the open account, the explorer and Shield; the sample fixture (sample.tsx, only in a build
// made with the sample flag) builds it from scripted data. The pages never know which.

import { LETTERS_PROGRAM, NAMES_PROGRAM, type ChainContext, programTable } from "@kalux/chain";
import type { LocalId } from "@kalux/core";
import { type ShieldState, type UseWriteStage, useShield, useWrite } from "@kalux/wallet";
import { useRouter } from "next/navigation";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type InterviewInput, sendInterview } from "../../apply/interview";
import { holdLock } from "../../locks/hold";
import type { Book } from "../../messages/book";
import type { Me, Remembered, ScanReport } from "../../messages/incoming";
import { chainLookup } from "../../messages/names_lookup";
import { type Delivery, type Deps, type StartRefusal, deliver, giveUp, loadBook, markRead, moveHello, refresh, sayHello, sendText, startConversation } from "../../messages/service";
import { lettersPort } from "../../messages/wallet_port";
import { useAccount } from "../app/session";

export type CheckState = { readonly busy: boolean; readonly report: ScanReport | null; readonly failed: boolean };

/**
 * How an action ended. `shown` is true when the outcome is already on the page: a send that
 * reached the outbox and stopped there shows its own state and reason in the conversation.
 */
export type ActResult = { readonly ok: true } | { readonly ok: false; readonly reason: string; readonly shown?: boolean };

export type MessagesModel = {
  /** True only in the sample fixture: every page then carries the Sample label. */
  readonly sample: boolean;
  readonly book: Book | null;
  readonly problem: string | null;
  readonly lettersOpen: boolean;
  readonly namesOpen: boolean;
  /** Shield is connected, to the account linked to this one. */
  readonly connected: boolean;
  /** Shield is connected to another account than the one linked to this one: nothing is sent or read. */
  readonly otherWallet: boolean;
  /** Where the send in progress is, from the wallet's write path. */
  readonly stage: UseWriteStage;
  readonly check: CheckState;
  start(typed: string): Promise<{ ok: true; id: LocalId } | { ok: false; reason: StartRefusal | string }>;
  sayHello(id: LocalId, line: string): Promise<ActResult>;
  send(id: LocalId, text: string): Promise<ActResult>;
  /** The interview message (HANDOFF.md, part 6), in a conversation an application began: one approval for a short one. */
  interview(id: LocalId, input: InterviewInput): Promise<ActResult>;
  retry(entryId: string): Promise<ActResult>;
  giveUp(entryId: string): Promise<ActResult>;
  move(id: LocalId, event: "decline" | "block" | "unblock"): Promise<ActResult>;
  markRead(id: LocalId): Promise<void>;
  checkLetters(): Promise<void>;
  /** Moves to another page of the app. */
  go(href: string): void;
};

const Context = createContext<MessagesModel | null>(null);

export const MessagesModelProvider = Context.Provider;

export function useMessages(): MessagesModel {
  const value = useContext(Context);
  if (!value) throw new Error("useMessages needs a messages provider above it");
  return value;
}

/** Whether a program is in this network's table: until it is, nothing that needs it is offered. */
export function programOpen(chain: ChainContext, program: typeof LETTERS_PROGRAM | typeof NAMES_PROGRAM): boolean {
  const table = chain.table ?? programTable(chain.explorer.network);
  return table[program].present;
}

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

const fromDelivery = (d: Delivery): ActResult =>
  !d.ok ? d : d.outcome.kind === "on_chain" ? { ok: true } : { ok: false, reason: d.outcome.kind === "not_sent" ? d.outcome.problem : "uncertain", shown: true };

/**
 * Whether Shield can send and read for this account: connected, and to the account linked to it
 * (`linked`, from setup). Connected to another account, its writes would be signed and paid by
 * that account and its records read from it, so nothing is offered.
 */
export function walletFor(state: ShieldState, linked: string | null): "connected" | "other" | "none" {
  if (state.status !== "connected") return "none";
  return linked !== null && state.address === linked ? "connected" : "other";
}

/** The live model: the open account's vault, chain's bindings and the wallet's one write path. */
export function LiveMessages({ children }: { children: ReactNode }) {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const router = useRouter();
  const { session, state, chain } = account;
  const [book, setBook] = useState<Book | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [check, setCheck] = useState<CheckState>({ busy: false, report: null, failed: false });
  const refused = useRef(new Set<string>());
  const remembered = useRef<Remembered>(new Map());
  const checkedOnce = useRef(false);

  const lettersOpen = programOpen(chain, LETTERS_PROGRAM);
  const namesOpen = programOpen(chain, NAMES_PROGRAM);
  const wallet = walletFor(shield.state, state?.setup.wallet ?? null);
  const connected = wallet === "connected";

  const me: Me | null = useMemo(() => {
    const address = state?.setup.wallet ?? null;
    const name = state?.profile.name ?? null;
    return address && name && state ? { address, name, kind: state.profile.accountKind } : null;
  }, [state]);

  const { send: writeSend } = write;
  const { readRecords } = shield;
  const deps: Deps | null = useMemo(() => {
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
      const read = await loadBook(session);
      if (read.ok) {
        setBook(read.book);
        setProblem(null);
      } else setProblem(read.reason);
    } catch {
      setProblem("unreadable");
    }
  }, [session]);

  // Read again whenever a send moves: the entry it sends is in the outbox from its first stage.
  useEffect(() => {
    void reload();
  }, [reload, write.stage]);

  const checkLetters = useCallback(async () => {
    if (!deps || !lettersOpen || !connected) return;
    setCheck((c) => ({ ...c, busy: true, failed: false }));
    try {
      const done = await refresh(deps);
      setCheck({ busy: false, report: done.ok ? done.report : null, failed: !done.ok });
    } catch {
      setCheck({ busy: false, report: null, failed: true });
    }
    await reload();
  }, [deps, lettersOpen, connected, reload]);

  useEffect(() => {
    if (checkedOnce.current || !deps || !lettersOpen || !connected) return;
    checkedOnce.current = true;
    void checkLetters();
  }, [deps, lettersOpen, connected, checkLetters]);

  const guarded = useCallback(
    async (run: (d: Deps) => Promise<ActResult>): Promise<ActResult> => {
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
    (onStart: (d: Deps) => Promise<Delivery>) =>
      guarded(async (d) => {
        if (!lettersOpen || !connected) return { ok: false, reason: "closed" };
        return fromDelivery(await onStart(d));
      }),
    [guarded, lettersOpen, connected],
  );

  const model: MessagesModel = {
    sample: false,
    book,
    problem,
    lettersOpen,
    namesOpen,
    connected,
    otherWallet: wallet === "other",
    stage: write.stage,
    check,
    async start(typed) {
      if (!deps) return { ok: false, reason: "not_ready" };
      if (!namesOpen) return { ok: false, reason: "unreadable" };
      try {
        const r = await startConversation(deps, typed);
        await reload();
        return r;
      } catch {
        return { ok: false, reason: "unexpected" };
      }
    },
    sayHello: (id, line) => sending((d) => sayHello(d, id, line)),
    send: (id, text) => sending((d) => sendText(d, id, text)),
    interview: (id, input) => sending((d) => sendInterview(d, id, input)),
    retry: (entryId) => sending((d) => deliver(d, entryId)),
    giveUp: (entryId) => guarded((d) => giveUp(d, entryId)),
    move: (id, event) => guarded((d) => moveHello(d, id, event)),
    async markRead(id) {
      if (!deps) return;
      try {
        await markRead(deps, id);
        await reload();
      } catch {
        // the unread count stays; nothing else depends on it
      }
    },
    checkLetters,
    go: (href) => router.push(href),
  };

  return <MessagesModelProvider value={model}>{children}</MessagesModelProvider>;
}
