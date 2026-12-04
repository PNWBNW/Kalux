// One send at a time per thing being sent, across this browser's tabs and windows.
//
// Posting, answering a request, applying and sending a message each hand a kept entry to Shield.
// Two tabs pressing Try again on the same entry at the same moment would ask Shield twice and pay
// twice. Each service takes a `HoldLock` and runs its send, and its giving up, while holding a lock
// named for the entry; a second tab is answered `held: false` at once and signs nothing.
//
// Two ways to hold it:
//
//   - The browser's Web Locks (`navigator.locks`, `ifAvailable`): held across tabs and windows of
//     this site, and let go by the browser when the tab that holds one closes or crashes.
//   - Where the browser has no Web Locks: a lease kept in the account's vault (`send_leases`). The
//     vault's own transactions are one at a time across tabs even without Web Locks (it compares
//     the head it read before it stores anything, packages/vault README, "Writing"), so of two tabs
//     taking the same lease, one wins. A lease lasts LEASE_MS and the tab holding it renews it every
//     RENEW_MS while it runs. Its limits, said where it is used: a tab that crashes holds the lease
//     until it runs out (at most LEASE_MS), and a tab that cannot write to the vault while it holds
//     one (the account was locked by Log out) stops renewing it, so after LEASE_MS another tab may
//     take it while the first is still waiting on Shield.
//
// Neither is the only guard: each service also checks, in the vault transaction that marks an entry
// "asking", that the entry is still as it read it. That stops a second tab that read the entry
// before the first marked it. It does not stop one that reads it after it was marked "asking" (a
// lease that lapsed while the first tab still waits on Shield): the entry then reads as left behind
// by a page that went away. Posts still refuse that case for RESEND_WAIT_MS (`still_pending`);
// applications, messages and requests send it again, so a lapsed lease can ask Shield twice for one
// of them.

import type { VaultSession } from "@kalux/vault";

/**
 * Runs `run` while holding the named lock across this browser's tabs and windows, or answers
 * `held: false` at once when another tab holds it.
 */
export type HoldLock = <T>(name: string, run: () => Promise<T>) => Promise<{ readonly held: true; readonly value: T } | { readonly held: false }>;

/** The part of the browser's lock manager this needs. */
export type LockManagerLike = {
  request(name: string, options: { ifAvailable: true }, callback: (lock: unknown) => Promise<void>): Promise<unknown>;
};

/** The vault collection that holds the leases, when the browser has no Web Locks. */
export const LEASES_COLLECTION = "send_leases";
/** How long a lease lasts unless the tab holding it renews it. */
export const LEASE_MS = 90_000;
/** How often the tab holding a lease renews it. */
export const RENEW_MS = 20_000;
/** The most leases kept at once; ended ones are dropped first. */
export const MAX_LEASES = 200;

const NAME = /^kalux-[a-z]+-[A-Za-z0-9_-]{1,100}$/;

/** A lock over the browser's Web Locks. */
export function webLocks(locks: LockManagerLike): HoldLock {
  return async <T>(name: string, run: () => Promise<T>) => {
    let out: { held: true; value: T } | { held: false } = { held: false };
    await locks.request(name, { ifAvailable: true }, async (lock) => {
      if (lock !== null) out = { held: true, value: await run() };
    });
    return out;
  };
}

type Lease = { readonly holder: string; readonly until: number };
type Leases = { readonly v: 1; readonly leases: Readonly<Record<string, Lease>> };

const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The leases read back; anything that does not read is treated as no lease (a lease only ever delays). */
function parseLeases(raw: unknown): Leases {
  const out: Record<string, Lease> = {};
  if (!isRecordOf(raw) || raw.v !== 1 || !isRecordOf(raw.leases)) return { v: 1, leases: out };
  for (const [name, l] of Object.entries(raw.leases)) {
    if (!NAME.test(name) || !isRecordOf(l) || typeof l.holder !== "string" || !/^[0-9a-f]{32}$/.test(l.holder) || typeof l.until !== "number" || !Number.isSafeInteger(l.until)) continue;
    out[name] = { holder: l.holder, until: l.until };
  }
  return { v: 1, leases: out };
}

/** The leases still running at `now`, the newest kept when there are too many. */
function running(leases: Leases, now: number): Record<string, Lease> {
  const live = Object.entries(leases.leases).filter(([, l]) => l.until > now);
  live.sort((a, b) => b[1].until - a[1].until);
  return Object.fromEntries(live.slice(0, MAX_LEASES - 1));
}

export type LeaseOptions = {
  readonly now?: () => number;
  /** Random bytes from the platform's cryptographic source. */
  readonly random?: (length: number) => Uint8Array;
  /** Runs `fn` every `ms` until the returned function is called. */
  readonly every?: (ms: number, fn: () => void) => () => void;
};

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/**
 * A lock kept as a lease in the vault, for a browser without Web Locks. Taking it, renewing it and
 * letting it go are each one vault transaction.
 */
export function vaultLease(session: Pick<VaultSession, "transaction">, options: LeaseOptions = {}): HoldLock {
  const now = options.now ?? (() => Date.now());
  const random = options.random ?? ((n: number) => crypto.getRandomValues(new Uint8Array(n)));
  const every =
    options.every ??
    ((ms: number, fn: () => void) => {
      const t = setInterval(fn, ms);
      return () => clearInterval(t);
    });

  /** Takes or renews the lease for `holder`; false when another holder's lease is still running. */
  const take = (name: string, holder: string, renew: boolean) =>
    session.transaction(async (tx) => {
      const at = now();
      const leases = running(parseLeases(await tx.read(LEASES_COLLECTION)), at);
      const held = leases[name];
      if (held && held.holder !== holder) return false;
      // A renewal of a lease that ran out and was not taken by anyone else stops: the run it covered may overlap another now.
      if (renew && !held) return false;
      tx.write(LEASES_COLLECTION, { v: 1, leases: { ...leases, [name]: { holder, until: at + LEASE_MS } } });
      return true;
    });

  const letGo = (name: string, holder: string) =>
    session.transaction(async (tx) => {
      const at = now();
      const leases = running(parseLeases(await tx.read(LEASES_COLLECTION)), at);
      if (leases[name]?.holder !== holder) return;
      const rest = { ...leases };
      delete rest[name];
      tx.write(LEASES_COLLECTION, { v: 1, leases: rest });
    });

  return async <T>(name: string, run: () => Promise<T>) => {
    if (!NAME.test(name)) throw new Error("bad lock name");
    const holder = hex(random(16));
    let got: boolean;
    try {
      got = await take(name, holder, false);
    } catch {
      // The vault could not be written (locked, busy): nothing is held, so nothing runs.
      return { held: false } as const;
    }
    if (!got) return { held: false } as const;
    let stopped = false;
    const stop = every(RENEW_MS, () => {
      if (stopped) return;
      take(name, holder, true).then(
        (still) => {
          if (!still) stopped = true;
        },
        () => {
          // A renewal that fails leaves the lease to run out; the run goes on.
        },
      );
    });
    try {
      return { held: true, value: await run() } as const;
    } finally {
      stopped = true;
      stop();
      try {
        await letGo(name, holder);
      } catch {
        // Not let go: it runs out after LEASE_MS.
      }
    }
  };
}

const browserLocks = (): LockManagerLike | undefined => {
  const nav = (globalThis as { navigator?: { locks?: LockManagerLike } }).navigator;
  return nav?.locks && typeof nav.locks.request === "function" ? nav.locks : undefined;
};

/** Which way a lock is held, for the pages that say so. */
export const lockKind = (): "web_locks" | "vault_lease" => (browserLocks() ? "web_locks" : "vault_lease");

/** The lock the app's services use: the browser's Web Locks where it has them, the vault lease where it does not. */
export function holdLock(session: Pick<VaultSession, "transaction">, locks: LockManagerLike | undefined = browserLocks()): HoldLock {
  return locks ? webLocks(locks) : vaultLease(session);
}
