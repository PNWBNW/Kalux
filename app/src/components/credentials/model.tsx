"use client";

// What the credentials pages read and do, as one value in React context. The live provider builds
// it from the open account, the explorer and Shield; the sample fixture (sample.tsx, imported only
// by pages added for screenshots, never by a route of the app) builds it from fixed data. The pages
// never know which.
//
// Every write goes through the wallet's one write path (useWrite's `send`: the pinned-edition
// check, then Shield; rule K-09): the credentials calls through ../../credentials/port.ts, the
// messages that carry a request, the words and "kept" through the letters port.

import { LETTERS_PROGRAM, type RevokeReason } from "@kalux/chain";
import type { AccountKind, CredentialKind, LocalId } from "@kalux/core";
import { type UseWriteStage, useShield, useWrite } from "@kalux/wallet";
import { useRouter } from "next/navigation";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { credentialsPort } from "../../credentials/port";
import {
  type Arrival,
  type AskRefusal,
  type Asked,
  type CredentialsDeps,
  type Delivered,
  type IssueOutcome,
  type Kept,
  type RevokeOutcome,
  type Room,
  type Told,
  type Store,
  type Vouch,
  type VouchedRow,
  arrivals,
  askForCredential,
  askRoom,
  clearEntry,
  credentialsOpen,
  deliverCredential,
  forgetAsk,
  giveUp,
  keepCredential,
  loadStore,
  readVouched,
  revokeCredential,
  sendIssue,
  settle,
  tellKept,
  vouch,
  vouchRoom,
} from "../../credentials/service";
import { holdLock } from "../../locks/hold";
import type { Me, Remembered } from "../../messages/incoming";
import { chainLookup } from "../../messages/names_lookup";
import type { Deps as MessagesDeps } from "../../messages/service";
import { lettersPort } from "../../messages/wallet_port";
import { useAccount } from "../app/session";
import { walletFor } from "../messages/model";

export type Done = { readonly ok: true } | { readonly ok: false; readonly reason: string };

export type CredentialsModel = {
  /** True only in the sample fixture: every page then carries the Sample label. */
  readonly sample: boolean;
  /** The credentials, names and letters programs are all in this network's table. */
  readonly open: boolean;
  /** Shield is connected, to the account linked to this one. */
  readonly connected: boolean;
  /** Shield is connected to another account than the one linked to this one: nothing is sent. */
  readonly otherWallet: boolean;
  readonly kind: AccountKind | null;
  /** Where the send in progress is, from the wallet's write path. */
  readonly stage: UseWriteStage;
  /** What this account keeps for credentials, read last; null before the first read or when it did not read. */
  readonly store: Store | null;
  readonly problem: string | null;
  reload(): Promise<void>;
  // The worker's.
  askRoom(id: LocalId): Promise<AskRefusal | null>;
  ask(id: LocalId, kind: CredentialKind, note: string): Promise<Asked>;
  forgetAsk(ref: LocalId): Promise<Done>;
  arrivals(id: LocalId): Promise<{ ok: true; arrivals: Arrival[] } | { ok: false; reason: string }>;
  keep(id: LocalId, messageId: string): Promise<Kept>;
  /** Sends `credential_kept` again for a kept one whose first was given up. */
  tellKept(id: LocalId, messageId: string): Promise<Told>;
  // The business's.
  settle(): Promise<void>;
  room(id: LocalId, request: string, replaces: LocalId | null): Promise<Room>;
  vouch(id: LocalId, request: string, raw: unknown, replaces: LocalId | null): Promise<Vouch>;
  rows(): Promise<{ ok: true; rows: VouchedRow[] } | { ok: false; reason: string }>;
  sendIssue(ref: LocalId): Promise<IssueOutcome>;
  giveUp(ref: LocalId): Promise<{ ok: true; kept: boolean } | { ok: false; reason: string }>;
  deliver(ref: LocalId): Promise<Delivered>;
  revoke(ref: LocalId, why: RevokeReason): Promise<RevokeOutcome>;
  clear(ref: LocalId): Promise<Done>;
  /** Moves to another page of the app. */
  go(href: string): void;
};

const Context = createContext<CredentialsModel | null>(null);

export const CredentialsModelProvider = Context.Provider;

export function useCredentials(): CredentialsModel {
  const value = useContext(Context);
  if (!value) throw new Error("useCredentials needs a credentials provider above it");
  return value;
}

/** The credentials model when a provider is above, else null (the messages pages render without one). */
export function useCredentialsIfAny(): CredentialsModel | null {
  return useContext(Context);
}

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/** Why a write is not offered from this page now, before anything reaches the service. */
const walletReason = (open: boolean, wallet: "connected" | "other" | "none"): string | null =>
  !open ? "not_live" : wallet === "other" ? "other_wallet" : wallet === "none" ? "no_wallet" : null;

/**
 * The credentials service's deps for the open account: its vault, chain's bindings, and the
 * wallet's one write path for the credentials and letters ports. Null before the account is open.
 */
export function useCredentialsDeps(): { deps: CredentialsDeps | null; write: ReturnType<typeof useWrite>; shield: ReturnType<typeof useShield> } {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const { session, state, chain } = account;
  const refused = useRef(new Set<string>());
  const remembered = useRef<Remembered>(new Map());

  const me: Me | null = useMemo(() => {
    const address = state?.setup.wallet ?? null;
    const name = state?.profile.name ?? null;
    return address && name && state ? { address, name, kind: state.profile.accountKind } : null;
  }, [state]);

  const { send: writeSend } = write;
  const { readRecords } = shield;
  const deps: CredentialsDeps | null = useMemo(() => {
    if (!session || !me) return null;
    const messages: MessagesDeps = {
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
    return { session, chain, port: credentialsPort((r) => writeSend(r)), messages, now: () => Date.now(), random: randomBytes, lock: holdLock(session) };
  }, [session, me, chain, writeSend, readRecords]);
  return { deps, write, shield };
}

/** The live model: the open account's vault, chain's bindings and the wallet's one write path. */
export function LiveCredentials({ children }: { children: ReactNode }) {
  const account = useAccount();
  const router = useRouter();
  const { session, state, chain } = account;
  const { deps, write, shield } = useCredentialsDeps();
  const [store, setStore] = useState<Store | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const open = credentialsOpen(chain);
  const wallet = walletFor(shield.state, state?.setup.wallet ?? null);

  const reload = useCallback(async () => {
    if (!session) return;
    try {
      const read = await loadStore({ session });
      setStore(read);
      setProblem(read === null ? "damaged" : null);
    } catch {
      setProblem("damaged");
    }
  }, [session]);

  useEffect(() => {
    void reload();
  }, [reload, write.stage]);

  /** Runs a read or a write with the deps, reading the store again after. */
  const run = useCallback(
    async <T,>(fn: (d: CredentialsDeps) => Promise<T>, none: T): Promise<T> => {
      if (!deps) return none;
      try {
        return await fn(deps);
      } catch {
        return none;
      } finally {
        await reload();
      }
    },
    [deps, reload],
  );

  const blocked = walletReason(open, wallet);
  const not = (reason: string) => ({ ok: false as const, reason });

  const model: CredentialsModel = {
    sample: false,
    open,
    connected: wallet === "connected",
    otherWallet: wallet === "other",
    kind: state?.profile.accountKind ?? null,
    stage: write.stage,
    store,
    problem,
    reload,
    askRoom: (id) => run((d) => askRoom(d, id), "damaged"),
    ask: (id, kind, note) => (blocked && blocked !== "not_live" ? Promise.resolve(not(blocked)) : run((d) => askForCredential(d, id, kind, note), not("unexpected"))),
    forgetAsk: (ref) => run((d) => forgetAsk(d, ref), not("unexpected")),
    arrivals: (id) => run((d) => arrivals(d, id), not("unexpected")),
    keep: (id, messageId) => (blocked && blocked !== "not_live" ? Promise.resolve(not(blocked)) : run((d) => keepCredential(d, id, messageId), not("unexpected"))),
    tellKept: (id, messageId) => (blocked && blocked !== "not_live" ? Promise.resolve(not(blocked)) : run((d) => tellKept(d, id, messageId), not("unexpected"))),
    settle: async () => {
      await run((d) => settle(d), null);
    },
    room: (id, request, replaces) => run((d) => vouchRoom(d, id, request, replaces), { ok: false, reason: "damaged" } as Room),
    vouch: (id, request, raw, replaces) =>
      blocked && blocked !== "not_live" ? Promise.resolve(not(blocked)) : run((d) => vouch(d, id, request, raw, replaces), not("unexpected")),
    rows: () => run((d) => readVouched(d), not("unexpected")),
    sendIssue: (ref) =>
      blocked && blocked !== "not_live" ? Promise.resolve({ kind: "refused", reason: blocked } as unknown as IssueOutcome) : run((d) => sendIssue(d, ref), { kind: "refused", reason: "damaged" }),
    giveUp: (ref) => run((d) => giveUp(d, ref), not("unexpected")),
    deliver: (ref) => (blocked && blocked !== "not_live" ? Promise.resolve(not(blocked)) : run((d) => deliverCredential(d, ref), not("unexpected"))),
    revoke: (ref, why) =>
      blocked && blocked !== "not_live"
        ? Promise.resolve({ kind: "refused", reason: blocked } as unknown as RevokeOutcome)
        : run((d) => revokeCredential(d, ref, why), { kind: "refused", reason: "damaged" }),
    clear: (ref) => run((d) => clearEntry(d, ref), not("unexpected")),
    go: (href) => router.push(href),
  };

  return <CredentialsModelProvider value={model}>{children}</CredentialsModelProvider>;
}
