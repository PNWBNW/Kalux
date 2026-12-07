"use client";

// What "Check a business" reads and does, as one value in React context. The live provider builds
// it from the open account (its vault, its chain and the wallet's one write path); the sample
// fixture (marker_sample.tsx, imported only by a page added for screenshots, never by a route of
// the app) builds it from a made-up chain. The page never knows which.

import { randomBytes } from "@kalux/crypto";
import type { MarkNetwork } from "@kalux/core";
import { useShield, useWrite } from "@kalux/wallet";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { type KeptEvidence, loadEvidence, removeEvidence } from "../../marks/evidence";
import { marksLive } from "../../marks/live";
import {
  type KeptView,
  type MarkDone,
  type MarkForm,
  type MarkerDeps,
  type MarkerRefusal,
  type PlannedMark,
  type PlannedUnmark,
  type UnmarkDone,
  type UnmarkRefusal,
  endMark,
  makeMark,
  planMarkerMark,
  planUnmark,
  readKept,
} from "../../marks/marker";
import {
  type AdminDone,
  type AdminRefusal,
  type PlannedAdd,
  type PlannedKeep,
  type PlannedRetire,
  addMarker,
  keepName,
  planAddMarker,
  planKeepName,
  planRetireMarker,
  retireMarker,
} from "../../marks/marker_admin";
import { markerPort } from "../../marks/marker_port";
import { type MarkerRole, readMarkerRole } from "../../marks/marker_role";
import { useAccount } from "../app/session";
import { walletFor } from "../messages/model";
import { MARKER, type MarkerAction, adminRefusalLine, markerRefusalLine, outcomeLine, unmarkRefusalLine } from "./marker_copy";

/** How an action ended, with the words the page shows for it. */
export type ActResult = { readonly ok: boolean; readonly line: string; readonly lines?: readonly string[] };

export type Planned<P, R> = { readonly ok: true; readonly plan: P } | { readonly ok: false; readonly refusal: R };

export type MarkerModel = {
  /** True only in the sample fixture: every part then carries the Sample label. */
  readonly sample: boolean;
  readonly network: MarkNetwork;
  /** The marks and names programs are in this network's table. */
  readonly marksLive: boolean;
  /** The Shield account linked to this one. */
  readonly wallet: string | null;
  /** Shield is connected, to the account linked to this one. */
  readonly connected: boolean;
  readonly busy: boolean;
  /** What the marks program says of the linked account; undefined before the first read. */
  readonly role: MarkerRole | undefined;
  /** The records kept on this device with their marks now; null when they could not be read; undefined before the first read. */
  readonly kept: readonly KeptView[] | null | undefined;
  planMark(form: MarkForm): Promise<Planned<PlannedMark, MarkerRefusal>>;
  makeMark(form: MarkForm): Promise<ActResult>;
  planEnd(name: string): Promise<Planned<PlannedUnmark, UnmarkRefusal>>;
  end(name: string): Promise<ActResult>;
  remove(entry: KeptEvidence): Promise<ActResult>;
  planAdd(typed: string): Promise<Planned<PlannedAdd, AdminRefusal>>;
  add(typed: string): Promise<ActResult>;
  planRetire(typed: string, from: string): Promise<Planned<PlannedRetire, AdminRefusal>>;
  retire(typed: string, from: string): Promise<ActResult>;
  planKeep(token: string): Promise<Planned<PlannedKeep, AdminRefusal>>;
  keep(token: string): Promise<ActResult>;
  refresh(): Promise<void>;
};

const Context = createContext<MarkerModel | null>(null);

export const MarkerProvider = Context.Provider;

export function useMarker(): MarkerModel {
  const value = useContext(Context);
  if (!value) throw new Error("useMarker needs a provider above it");
  return value;
}

/** The words for how making a mark ended, with what happened to its record. */
export function markLine(done: MarkDone): ActResult {
  if (!done.ok) {
    const r = markerRefusalLine(done.refusal);
    return { ok: false, line: r.title, lines: r.lines };
  }
  const said = outcomeLine("mark", done.outcome);
  const o = done.outcome;
  if (o.kind === "not_sent") return { ...said, lines: [MARKER.outcome.recordGone] };
  if (o.kind === "maybe") return { ...said, lines: [MARKER.outcome.recordKept] };
  return said;
}

export function endLine(done: UnmarkDone): ActResult {
  return done.ok ? outcomeLine("end", done.outcome) : { ok: false, line: unmarkRefusalLine(done.refusal) };
}

export function adminLine(action: Exclude<MarkerAction, "mark" | "end">, done: AdminDone): ActResult {
  return done.ok ? outcomeLine(action, done.outcome) : { ok: false, line: adminRefusalLine(done.refusal) };
}

const failedRead = { ok: false, line: MARKER.refusal.unreadable } as const;

/** The live model: the open account's vault, chain's bindings and the wallet's one write path. */
export function LiveMarker({ children }: { children: ReactNode }) {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const { session, state, chain } = account;
  const wallet = state?.setup.wallet ?? null;
  const connected = walletFor(shield.state, wallet) === "connected";
  const live = marksLive(chain);
  const [role, setRole] = useState<MarkerRole | undefined>(undefined);
  const [kept, setKept] = useState<readonly KeptView[] | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const me = role?.kind === "read" ? role.account : null;

  const refresh = useCallback(async () => {
    let read: MarkerRole;
    try {
      read = await readMarkerRole(chain, wallet);
    } catch {
      read = { kind: "failed" };
    }
    setRole(read);
    if (!session || read.kind !== "read") return setKept(undefined);
    try {
      const entries = await loadEvidence(session);
      setKept(entries === null ? null : await readKept(chain, entries, read.account));
    } catch {
      setKept(null);
    }
  }, [chain, wallet, session]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const { send } = write;
  const port = useMemo(() => markerPort((r, o) => send(r, o)), [send]);
  const deps = useMemo<MarkerDeps | null>(() => (session ? { chain, port, session, now: Date.now, random: randomBytes } : null), [chain, port, session]);

  /** Runs one action with the page marked busy, then reads everything again. */
  const act = useCallback(
    async (work: () => Promise<ActResult>): Promise<ActResult> => {
      setBusy(true);
      try {
        return await work();
      } catch {
        return { ok: false, line: MARKER.outcome.notSent };
      } finally {
        setBusy(false);
        await refresh();
      }
    },
    [refresh],
  );
  const safely = useCallback(async <P, R>(work: () => Promise<Planned<P, R>>, failed: R): Promise<Planned<P, R>> => {
    try {
      return await work();
    } catch {
      return { ok: false, refusal: failed };
    }
  }, []);

  const value: MarkerModel = {
    sample: false,
    network: chain.explorer.network.name,
    marksLive: live,
    wallet,
    connected,
    busy: busy || (write.stage !== "idle" && write.stage !== "wallet_still_open"),
    role,
    kept,
    planMark: (form) => safely(() => planMarkerMark(chain, form, me), { reason: "unreadable" } as MarkerRefusal),
    makeMark: (form) => act(async () => (deps ? markLine(await makeMark(deps, form, me)) : { ok: false, line: MARKER.refusal.damaged })),
    planEnd: (name) => safely(() => planUnmark(chain, name, me), { reason: "unreadable" } as UnmarkRefusal),
    end: (name) => act(async () => endLine(await endMark({ chain, port }, name, me))),
    remove: (entry) =>
      act(async () => {
        if (!session) return failedRead;
        return (await removeEvidence(session, entry.commitment)) ? { ok: true, line: MARKER.kept.removed } : { ok: false, line: MARKER.kept.notRemoved };
      }),
    planAdd: (typed) => safely(() => planAddMarker(chain, me, typed), { reason: "unreadable" } as AdminRefusal),
    add: (typed) => act(async () => adminLine("add", await addMarker({ chain, port }, me, typed))),
    planRetire: (typed, from) => safely(() => planRetireMarker(chain, me, typed, from), { reason: "unreadable" } as AdminRefusal),
    retire: (typed, from) => act(async () => adminLine("retire", await retireMarker({ chain, port }, me, typed, from))),
    planKeep: (token) => safely(() => planKeepName(chain, me, token), { reason: "unreadable" } as AdminRefusal),
    keep: (token) => act(async () => adminLine("keep", await keepName({ chain, port }, me, token))),
    refresh,
  };
  return <MarkerProvider value={value}>{children}</MarkerProvider>;
}
