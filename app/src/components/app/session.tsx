"use client";

// The open account, for every page of the signed-in app. The account itself is held by
// account/session_control.ts (in memory only); this file gives it to the pages through React.
// A reload locks the account again, unless the person ticked "stay logged in", in which case the
// vault gives the session back for what is left of its 24 hours. Logging out in one tab logs the
// same account out in this site's other open tabs. Closing the signed-in pages locks the account.

import type { ChainContext } from "@kalux/chain";
import { PRODUCT_NAME } from "@kalux/core";
import type { Role, VaultContext, VaultSession } from "@kalux/vault";
import { type ReactNode, createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { namesOpen } from "../../account/names";
import { EMPTY, type OpenOptions, type SessionControl, type SessionProblem, type SessionStatus, channelName, createSessionControl } from "../../account/session_control";
import { type SetupFacts, setupStep, type SetupStep } from "../../account/setup";
import type { AccountState } from "../../account/store";

export type { SessionStatus };

export type AccountContext = {
  readonly status: SessionStatus;
  readonly vault: VaultContext;
  readonly chain: ChainContext;
  readonly session: VaultSession | null;
  readonly state: AccountState | null;
  readonly problem: SessionProblem | null;
  /** When "stay logged in" ends, or null when it is off. */
  readonly rememberedUntil: number | null;
  /** The door picked before an account exists. */
  readonly door: Role | null;
  /** The passphrase, only while the recovery step still needs it. */
  readonly secret: string | null;
  /** Whether the account already has a recovery key; null when that could not be read. */
  readonly hasRecoveryKey: boolean | null;
  readonly namesOpen: boolean;
  readonly step: SetupStep;
  readonly facts: SetupFacts;
  pickDoor(door: Role | null): void;
  open(session: VaultSession, options?: OpenOptions): Promise<void>;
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

/** The account context when there is one above, or null: for parts also drawn outside the app's pages. */
export function useAccountIfAny(): AccountContext | null {
  return useContext(Context);
}

function openChannel() {
  try {
    return typeof BroadcastChannel === "function" ? new BroadcastChannel(channelName(PRODUCT_NAME)) : null;
  } catch {
    return null;
  }
}

const nothing = () => () => {};
const empty = () => EMPTY;

export function SessionProvider({ vault, chain, children }: { vault: VaultContext; chain: ChainContext; children: ReactNode }) {
  const [control, setControl] = useState<SessionControl | null>(null);
  useEffect(() => {
    const made = createSessionControl(vault, { channel: openChannel() });
    setControl(made);
    void made.start();
    return () => made.dispose();
  }, [vault]);

  const snapshot = useSyncExternalStore(control ? control.subscribe : nothing, control ? control.get : empty, empty);
  const { status, session, state, problem, rememberedUntil, door, secret, hasRecoveryKey } = snapshot;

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

  const value = useMemo<AccountContext>(() => {
    const idle = async () => {};
    return {
      status,
      vault,
      chain,
      session,
      state,
      problem,
      rememberedUntil,
      door,
      secret,
      hasRecoveryKey,
      namesOpen: open_,
      step: setupStep(facts),
      facts,
      pickDoor: (d) => control?.pickDoor(d),
      open: control ? control.open : async (s) => s.lock(),
      reload: control ? control.reload : idle,
      forgetSecret: () => control?.forgetSecret(),
      logOut: control ? control.logOut : idle,
    };
  }, [control, status, vault, chain, session, state, problem, rememberedUntil, door, secret, hasRecoveryKey, open_, facts]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
