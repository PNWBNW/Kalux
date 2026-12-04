"use client";

// The open account, for every page of the signed-in app. It lives in memory: a reload locks the
// account again, unless the person ticked "stay logged in", in which case the vault gives the
// session back for what is left of its 24 hours.
//
// The passphrase typed at setup or login is kept here, in memory only, for one use: making the
// recovery key on the next step without asking for it again. It is dropped as soon as that step
// is answered, and on log out. Nothing here is written anywhere but through the vault.

import type { ChainContext } from "@kalux/chain";
import { type Role, type VaultContext, type VaultSession, logOut as vaultLogOut, noteSeen, resumeSession } from "@kalux/vault";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { namesOpen } from "../../account/names";
import { type SetupFacts, setupStep, type SetupStep } from "../../account/setup";
import { type AccountState, readAccountState } from "../../account/store";

export type SessionStatus = "loading" | "out" | "in";

export type AccountContext = {
  readonly status: SessionStatus;
  readonly vault: VaultContext;
  readonly chain: ChainContext;
  readonly session: VaultSession | null;
  readonly state: AccountState | null;
  /** What could not be read: the account opened, but its profile or setup record did not. */
  readonly problem: "damaged" | "wrong_kind" | "storage" | null;
  /** When "stay logged in" ends, or null when it is off. */
  readonly rememberedUntil: number | null;
  /** The door picked before an account exists. */
  readonly door: Role | null;
  readonly secret: string | null;
  readonly namesOpen: boolean;
  readonly step: SetupStep;
  readonly facts: SetupFacts;
  pickDoor(door: Role | null): void;
  open(session: VaultSession, options?: { secret?: string; rememberedUntil?: number | null }): Promise<void>;
  reload(): Promise<void>;
  forgetSecret(): void;
  logOut(): Promise<void>;
};

const Context = createContext<AccountContext | null>(null);

/** The context itself, so a test can render a page with an account it made. The app uses SessionProvider. */
export const AccountContextProvider = Context.Provider;

export function useAccount(): AccountContext {
  const value = useContext(Context);
  if (!value) throw new Error("useAccount needs SessionProvider above it");
  return value;
}

export function SessionProvider({ vault, chain, children }: { vault: VaultContext; chain: ChainContext; children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [session, setSession] = useState<VaultSession | null>(null);
  const [state, setState] = useState<AccountState | null>(null);
  const [problem, setProblem] = useState<AccountContext["problem"]>(null);
  const [rememberedUntil, setRememberedUntil] = useState<number | null>(null);
  const [door, setDoor] = useState<Role | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  const load = useCallback(async (s: VaultSession) => {
    try {
      const read = await readAccountState(s);
      if (!live.current) return;
      setState(read.ok ? read.state : null);
      setProblem(read.ok ? null : read.reason);
    } catch {
      if (!live.current) return;
      setState(null);
      setProblem("damaged");
    }
  }, []);

  const open = useCallback(
    async (s: VaultSession, options: { secret?: string; rememberedUntil?: number | null } = {}) => {
      setSession(s);
      setDoor(s.role);
      setSecret(options.secret ?? null);
      setRememberedUntil(options.rememberedUntil ?? null);
      await load(s);
      if (live.current) setStatus("in");
    },
    [load],
  );

  useEffect(() => {
    let stopped = false;
    (async () => {
      try {
        const resumed = await resumeSession(vault);
        if (stopped) return;
        if (resumed) {
          await noteSeen(vault);
          await open(resumed.session, { rememberedUntil: resumed.expiresAt });
          return;
        }
        setStatus("out");
      } catch {
        if (stopped) return;
        setProblem("storage");
        setStatus("out");
      }
    })();
    return () => {
      stopped = true;
    };
  }, [vault, open]);

  const reload = useCallback(async () => {
    if (session) await load(session);
  }, [session, load]);

  const logOut = useCallback(async () => {
    const s = session;
    setSecret(null);
    if (s) {
      try {
        await vaultLogOut(vault, s);
      } finally {
        s.lock();
      }
    }
    setSession(null);
    setState(null);
    setProblem(null);
    setRememberedUntil(null);
    setDoor(null);
    setStatus("out");
  }, [session, vault]);

  const open_ = namesOpen(chain);
  const facts: SetupFacts = useMemo(
    () => ({
      door: session ? session.role : door,
      setup: state ? state.setup : null,
      profile: state ? { name: state.profile.name, fieldOfWork: state.profile.fieldOfWork } : null,
      namesOpen: open_,
    }),
    [session, door, state, open_],
  );

  const value = useMemo<AccountContext>(
    () => ({
      status,
      vault,
      chain,
      session,
      state,
      problem,
      rememberedUntil,
      door,
      secret,
      namesOpen: open_,
      step: setupStep(facts),
      facts,
      pickDoor: setDoor,
      open,
      reload,
      forgetSecret: () => setSecret(null),
      logOut,
    }),
    [status, vault, chain, session, state, problem, rememberedUntil, door, secret, open_, facts, open, reload, logOut],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
