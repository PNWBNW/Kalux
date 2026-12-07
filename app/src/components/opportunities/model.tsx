"use client";

// What the opportunity pages read and do, as one value in React context. The live provider builds
// it from the open account, chain's bindings and the wallet's one write path; the sample fixture
// (sample.tsx, imported only by pages added for screenshots, never by a route of the app) builds it
// from scripted data. The pages never know which.

import { type ChainOpportunity, readBusinessOpportunities, readOpportunity } from "@kalux/chain";
import type { Opportunity, OpportunityId } from "@kalux/core";
import { type UseWriteStage, useShield, useWrite } from "@kalux/wallet";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { holdLock } from "../../locks/hold";
import type { Me } from "../../messages/incoming";
import { chainLookup } from "../../messages/names_lookup";
import { opportunitiesPort } from "../../opportunities/port";
import {
  type Done,
  type OpportunityDeps,
  type Standing,
  type Store,
  chainId,
  clearGivenUp,
  closeOpportunity,
  deliver,
  discard,
  editOpportunity,
  loadOpportunityData,
  measureBody,
  opportunityOf,
  postOpportunity,
  programsLive,
  readStanding,
  settle,
} from "../../opportunities/service";
import { useAccount } from "../app/session";
import { walletFor } from "../messages/model";

/** How an action ended. `shown`: the outcome is already on the page, as the opportunity's own entry. */
export type ActResult =
  | { readonly ok: true; readonly opportunityId: OpportunityId; readonly kept?: boolean }
  | { readonly ok: false; readonly reason: string; readonly shown?: boolean; readonly after?: number };

export type ClearResult = { readonly ok: true; readonly result: "cleared" | "landed" } | { readonly ok: false; readonly reason: string; readonly after?: number };

export type StandingState = { readonly phase: "idle" | "reading" | "ready" | "failed"; readonly standing: Standing | null; readonly reason: string | null };

/** One opportunity read from the chain, with its words and facts read back (null when they do not read). */
export type Row = { readonly chain: ChainOpportunity; readonly read: Opportunity | null };

/** One of this business's opportunities read for a change: the opportunity, or why it is not there. */
export type OwnRead = { readonly ok: true; readonly row: Row | null } | { readonly ok: false; readonly reason: string };

/** An entry of "Your opportunities": an opportunity, or a place where one could not be read. */
export type YoursEntry = { readonly kind: "item"; readonly row: Row } | { readonly kind: "gap"; readonly index: number };

export type YoursState = {
  readonly phase: "idle" | "reading" | "ready" | "failed";
  readonly total: number;
  readonly entries: readonly YoursEntry[];
  /** Where the next, older page starts, or null when the list is read to its start. */
  readonly next: number | null;
};

export const EMPTY_YOURS: YoursState = { phase: "idle", total: 0, entries: [], next: null };

export type OpportunitiesModel = {
  /** True only in the sample fixture: every page then carries the Sample label. */
  readonly sample: boolean;
  /** This account: its linked address, registered name and kind. Null while it opens. */
  readonly me: Me | null;
  readonly data: Store | null;
  readonly problem: string | null;
  /** The opportunities and names programs are in the table. */
  readonly live: boolean;
  /** Shield is connected, to the account linked to this one. */
  readonly connected: boolean;
  /** Shield is connected to another account than the one linked to this one: nothing is sent. */
  readonly otherWallet: boolean;
  /** Where the send in progress is, from the wallet's write path. */
  readonly stage: UseWriteStage;
  readonly standing: StandingState;
  readonly yours: YoursState;
  checkStanding(): Promise<void>;
  /** Reads "Your opportunities" from its newest, or the next older page. */
  readYours(more?: boolean): Promise<void>;
  readOwn(id: OpportunityId): Promise<OwnRead>;
  measure(o: Opportunity): Promise<{ ok: true; bytes: number } | { ok: false; reason: string }>;
  post(o: Opportunity, days: number): Promise<ActResult>;
  edit(id: OpportunityId, o: Opportunity, days: number, newKey: boolean): Promise<ActResult>;
  close(id: OpportunityId): Promise<ActResult>;
  retry(id: OpportunityId): Promise<ActResult>;
  discard(id: OpportunityId): Promise<ActResult>;
  /** Clears a given-up post once the chain shows it never landed. */
  clear(id: OpportunityId): Promise<ClearResult>;
};

const Context = createContext<OpportunitiesModel | null>(null);

export const OpportunitiesModelProvider = Context.Provider;

/** The model, or null where there is none (a page rendered on its own). */
export const useOpportunitiesModel = (): OpportunitiesModel | null => useContext(Context);

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/** A send's end as the pages take it: on chain, or why not (shown on the page as the entry when it was kept). */
export const fromDone = (d: Done): ActResult =>
  !d.ok ? d : d.outcome.kind === "on_chain" ? { ok: true, opportunityId: d.opportunityId } : { ok: false, reason: d.outcome.kind === "not_sent" ? d.outcome.problem : "uncertain", shown: true };

/** An opportunity read from the chain, with its words read back. */
export const rowOf = async (o: ChainOpportunity): Promise<Row> => ({ chain: o, read: await opportunityOf(o).catch(() => null) });

const PAGE = 20;

/** The live model: the open account's vault, chain's bindings and the wallet's one write path. */
export function LiveOpportunities({ children }: { children: ReactNode }) {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const { session, state, chain } = account;
  const [data, setData] = useState<Store | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [standing, setStanding] = useState<StandingState>({ phase: "idle", standing: null, reason: null });
  const [yours, setYours] = useState<YoursState>(EMPTY_YOURS);
  const settled = useRef(false);

  const live = programsLive(chain);
  const wallet = walletFor(shield.state, state?.setup.wallet ?? null);
  const connected = wallet === "connected";

  const me: Me | null = useMemo(() => {
    const address = state?.setup.wallet ?? null;
    const name = state?.profile.name ?? null;
    return address && name && state ? { address, name, kind: state.profile.accountKind } : null;
  }, [state]);

  const { send: writeSend } = write;
  const deps: OpportunityDeps | null = useMemo(() => {
    if (!session || !me) return null;
    return { session, me, chain, port: opportunitiesPort((r) => writeSend(r)), lookup: chainLookup(chain), now: () => Date.now(), random: randomBytes, lock: holdLock(session) };
  }, [session, me, chain, writeSend]);

  const reload = useCallback(async () => {
    if (!session) return;
    try {
      const read = await loadOpportunityData(session);
      if (read.ok) {
        setData(read.store);
        setProblem(null);
      } else setProblem(read.reason);
    } catch {
      setProblem("unreadable");
    }
  }, [session]);

  // Read again whenever a send moves: the opportunity is kept from its first stage.
  useEffect(() => {
    void reload();
  }, [reload, write.stage]);

  const checkStanding = useCallback(async () => {
    if (!deps || !live || deps.me.kind !== "business") return;
    setStanding((s) => ({ ...s, phase: "reading" }));
    try {
      const r = await readStanding(deps);
      setStanding(r.ok ? { phase: "ready", standing: r.standing, reason: null } : { phase: "failed", standing: null, reason: r.reason });
    } catch {
      setStanding({ phase: "failed", standing: null, reason: "chain_unreadable" });
    }
  }, [deps, live]);

  const readYours = useCallback(
    async (more = false) => {
      if (!me || !live || me.kind !== "business") return;
      const before = more ? yours.next : null;
      if (more && before === null) return;
      setYours((y) => ({ ...y, phase: "reading" }));
      try {
        const page = await readBusinessOpportunities(chain, me.address, { size: PAGE, ...(before !== null ? { before } : {}) });
        if (!page.ok) {
          setYours((y) => ({ ...y, phase: "failed" }));
          return;
        }
        const entries: YoursEntry[] = [];
        for (const e of page.value.entries) entries.push(e.kind === "item" ? { kind: "item", row: await rowOf(e.item) } : { kind: "gap", index: e.index });
        setYours((y) => ({ phase: "ready", total: page.value.total, entries: more ? [...y.entries, ...entries] : entries, next: page.value.next }));
      } catch {
        setYours((y) => ({ ...y, phase: "failed" }));
      }
    },
    [me, live, chain, yours.next],
  );

  // Once a page opens: finish any change that reached the chain while no page watched, then read the standing.
  useEffect(() => {
    if (settled.current || !deps || !live || deps.me.kind !== "business") return;
    settled.current = true;
    void (async () => {
      try {
        await settle(deps);
      } catch {
        // settling only reads; a failure leaves the entries as they were
      }
      await reload();
      await checkStanding();
    })();
  }, [deps, live, reload, checkStanding]);

  const guarded = useCallback(
    async (run: (d: OpportunityDeps) => Promise<ActResult>): Promise<ActResult> => {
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
    (run: (d: OpportunityDeps) => Promise<Done>) =>
      guarded(async (d) => {
        // Nothing is made or kept while the program is absent or Shield is not the linked account.
        if (!live || !connected) return { ok: false, reason: "closed" };
        const r = fromDone(await run(d));
        void checkStanding();
        return r;
      }),
    [guarded, live, connected, checkStanding],
  );

  const model: OpportunitiesModel = {
    sample: false,
    me,
    data,
    problem,
    live,
    connected,
    otherWallet: wallet === "other",
    stage: write.stage,
    standing,
    yours,
    checkStanding,
    readYours,
    readOwn: async (id) => {
      if (!me) return { ok: false, reason: "not_ready" };
      try {
        const r = await readOpportunity(chain, me.address, chainId(id));
        if (!r.ok) return { ok: false, reason: r.reason === "not_deployed" ? "not_live" : "chain_unreadable" };
        return { ok: true, row: r.value === null ? null : await rowOf(r.value) };
      } catch {
        return { ok: false, reason: "chain_unreadable" };
      }
    },
    measure: (o) => measureBody(o),
    post: (o, days) => sending((d) => postOpportunity(d, o, days)),
    edit: (id, o, days, newKey) => sending((d) => editOpportunity(d, id, o, days, { newKey })),
    close: (id) => sending((d) => closeOpportunity(d, id)),
    retry: (id) => sending((d) => deliver(d, id)),
    discard: (id) =>
      guarded(async (d) => {
        const r = await discard(d, id);
        return r.ok ? { ok: true, opportunityId: id, kept: r.kept } : r;
      }),
    clear: async (id) => {
      if (!deps) return { ok: false, reason: "not_ready" };
      try {
        return await clearGivenUp(deps, id);
      } catch {
        return { ok: false, reason: "unexpected" };
      } finally {
        await reload();
        void checkStanding();
      }
    },
  };

  return <OpportunitiesModelProvider value={model}>{children}</OpportunitiesModelProvider>;
}
