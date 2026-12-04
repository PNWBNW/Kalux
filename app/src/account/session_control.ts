// The open account, held in memory for the signed-in pages, and everything that changes it:
// resuming a remembered session, opening one, reading it again, and logging out. Plain code with
// no React in it, so the tests drive it directly; components/app/session.tsx wraps it.
//
// What it keeps, and for how long:
//
//   session   the vault session, whose data key cannot be read out. Locked on log out, when
//             another tab logs the same account out, and when the signed-in pages close.
//   secret    the passphrase typed at setup or login, kept for one use only: making the recovery
//             key on the recovery step without asking for it again. It is kept only while that
//             step is still to be answered, and dropped as soon as it is, on log out, and when
//             the account read back shows the step already answered.
//
// Logging out in one tab tells the others through a BroadcastChannel (a message between this
// site's open tabs, which stores nothing). A tab holding the same account locks it and shows
// the login page.

import type { VaultContext, VaultSession, Role } from "@kalux/vault";
import { describeKeySlots, logOut as vaultLogOut, noteSeen, resumeSession } from "@kalux/vault";
import { type AccountState, readAccountState } from "./store";

export type SessionStatus = "loading" | "out" | "in";

/**
 * What went wrong, if anything.
 *   damaged           the account opened, but its profile or setup record did not read
 *   newer_version     its profile or setup record was written by a newer version of this app
 *   wrong_kind        its profile is of the other kind of account
 *   storage           the browser's storage refused
 *   still_remembered  logged out, but the kept session could not be confirmed gone
 */
export type SessionProblem = "damaged" | "newer_version" | "wrong_kind" | "storage" | "still_remembered";

export type SessionSnapshot = {
  readonly status: SessionStatus;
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
};

/** The part of a BroadcastChannel this file uses, so a test can pass its own. */
export type ChannelLike = {
  postMessage(message: unknown): void;
  close(): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
};

export type OpenOptions = { readonly secret?: string; readonly rememberedUntil?: number | null };

export type SessionControl = {
  get(): SessionSnapshot;
  subscribe(listener: () => void): () => void;
  /** Gives back a remembered session, if the vault still keeps one. */
  start(): Promise<void>;
  open(session: VaultSession, options?: OpenOptions): Promise<void>;
  reload(): Promise<void>;
  pickDoor(door: Role | null): void;
  forgetSecret(): void;
  logOut(): Promise<void>;
  /** Locks the open session (a remembered one stays remembered) and stops listening to other tabs. */
  dispose(): void;
};

const LOGGED_OUT = "logged_out";

export const EMPTY: SessionSnapshot = Object.freeze({
  status: "loading",
  session: null,
  state: null,
  problem: null,
  rememberedUntil: null,
  door: null,
  secret: null,
  hasRecoveryKey: null,
});

/** The channel's name: the product's own, so no other app's tabs share it. */
export const channelName = (product: string): string => `${product.toLowerCase()}:session`;

/** Whether a passphrase is still needed: only while the recovery step is unanswered. */
export const keepsSecret = (state: AccountState | null): boolean => state !== null && state.setup.recovery === null;

function isLoggedOutMessage(data: unknown): data is { type: typeof LOGGED_OUT; id: string } {
  if (typeof data !== "object" || data === null) return false;
  const d = data as Record<string, unknown>;
  return d.type === LOGGED_OUT && typeof d.id === "string";
}

export function createSessionControl(vault: VaultContext, options: { channel?: ChannelLike | null } = {}): SessionControl {
  let snapshot: SessionSnapshot = EMPTY;
  let disposed = false;
  const listeners = new Set<() => void>();
  const channel = options.channel ?? null;

  function set(change: Partial<SessionSnapshot>) {
    snapshot = Object.freeze({ ...snapshot, ...change });
    for (const listener of listeners) listener();
  }

  /** Back to logged out, with nothing of the account kept. Locks the session if one is open. */
  function clear(problem: SessionProblem | null) {
    snapshot.session?.lock();
    set({ status: "out", session: null, state: null, problem, rememberedUntil: null, door: null, secret: null, hasRecoveryKey: null });
  }

  async function hasRecovery(s: VaultSession): Promise<boolean | null> {
    try {
      return (await describeKeySlots(vault, s)).recovery !== null;
    } catch {
      return null;
    }
  }

  /** Reads the account's state for `s`, and keeps the secret only while the recovery step needs it. */
  async function load(s: VaultSession, secret: string | null) {
    let state: AccountState | null = null;
    let problem: SessionProblem | null = null;
    try {
      const read = await readAccountState(s);
      if (read.ok) state = read.state;
      else problem = read.reason;
    } catch {
      problem = "damaged";
    }
    const recovery = await hasRecovery(s);
    if (disposed || snapshot.session !== s) return;
    set({ state, problem, secret: keepsSecret(state) ? secret : null, hasRecoveryKey: recovery });
  }

  async function open(session: VaultSession, opts: OpenOptions = {}): Promise<void> {
    if (disposed) {
      session.lock();
      return;
    }
    const before = snapshot.session;
    if (before && before !== session) before.lock();
    set({ session, door: session.role, secret: null, rememberedUntil: opts.rememberedUntil ?? null, problem: null, state: null, hasRecoveryKey: null });
    await load(session, opts.secret ?? null);
    if (!disposed && snapshot.session === session) set({ status: "in" });
  }

  const heard = (event: MessageEvent) => {
    if (!isLoggedOutMessage(event.data)) return;
    if (snapshot.session && snapshot.session.id === event.data.id) clear(null);
  };
  channel?.addEventListener("message", heard);

  return {
    get: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async start() {
      try {
        const resumed = await resumeSession(vault);
        if (disposed) {
          resumed?.session.lock();
          return;
        }
        if (resumed) {
          await noteSeen(vault);
          await open(resumed.session, { rememberedUntil: resumed.expiresAt });
          return;
        }
        if (snapshot.status === "loading") set({ status: "out" });
      } catch {
        if (!disposed && snapshot.status === "loading") set({ status: "out", problem: "storage" });
      }
    },

    open,

    async reload() {
      const s = snapshot.session;
      if (s) await load(s, snapshot.secret);
    },

    pickDoor(door) {
      set({ door });
    },

    forgetSecret() {
      if (snapshot.secret !== null) set({ secret: null });
    },

    async logOut() {
      const s = snapshot.session;
      set({ secret: null });
      let gone = true;
      if (s) {
        try {
          gone = await vaultLogOut(vault, s);
        } catch {
          gone = false;
        } finally {
          s.lock();
        }
        try {
          channel?.postMessage({ type: LOGGED_OUT, id: s.id });
        } catch {
          // another tab keeps its copy open until it reloads; this tab is logged out either way
        }
      }
      clear(gone ? null : "still_remembered");
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      snapshot.session?.lock();
      if (channel) {
        channel.removeEventListener("message", heard);
        channel.close();
      }
      listeners.clear();
    },
  };
}
