"use client";

// What the posting pages read and do, as one value in React context. The live provider builds it
// from the open account, chain's bindings and the wallet's one write path; the sample fixture
// (sample.tsx, imported only by pages added for screenshots, never by a route of the app) builds it
// from scripted data. The pages never know which.

import { type ChainContext, type ChainPosting, JOBS_PROGRAM, NAMES_PROGRAM, programTable, readPosting } from "@kalux/chain";
import type { JobPosting, PostingId } from "@kalux/core";
import { type UseWriteStage, useShield, useWrite } from "@kalux/wallet";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { holdLock } from "../../locks/hold";
import type { Me } from "../../messages/incoming";
import { chainLookup } from "../../messages/names_lookup";
import { jobsPort } from "../../post/jobs_port";
import { type Done, type PostDeps, type Standing, type Store, clearGivenUp, closeJob, deliver, discard, editJob, loadPostData, measureBody, postJob, readStanding, settle } from "../../post/service";
import { useAccount } from "../app/session";
import { walletFor } from "../messages/model";

/** How an action ended. `shown`: the outcome is already on the page, as the posting's own entry. */
export type PostResult = { readonly ok: true; readonly postingId: PostingId; readonly kept?: boolean } | { readonly ok: false; readonly reason: string; readonly shown?: boolean };

/** How clearing a given-up post ended: cleared, or it landed after all; or why not, with the height from which it can be cleared when it may still land. */
export type ClearResult = { readonly ok: true; readonly result: "cleared" | "landed" } | { readonly ok: false; readonly reason: string; readonly after?: number };

export type StandingState = { readonly phase: "idle" | "reading" | "ready" | "failed"; readonly standing: Standing | null; readonly reason: string | null };

/** One of this business's postings read for a change: the posting, or why it is not there. */
export type OwnRead = { readonly ok: true; readonly posting: ChainPosting | null } | { readonly ok: false; readonly reason: string };

export type PostModel = {
  /** True only in the sample fixture: every page then carries the Sample label. */
  readonly sample: boolean;
  /** This account: its linked address, registered name and kind. Null while it opens. */
  readonly me: Me | null;
  readonly data: Store | null;
  readonly problem: string | null;
  /** The jobs and names programs are in the table. */
  readonly jobsOpen: boolean;
  /** Shield is connected, to the account linked to this one. */
  readonly connected: boolean;
  /** Shield is connected to another account than the one linked to this one: nothing is sent. */
  readonly otherWallet: boolean;
  /** Where the send in progress is, from the wallet's write path. */
  readonly stage: UseWriteStage;
  readonly standing: StandingState;
  checkStanding(): Promise<void>;
  readOwn(postingId: PostingId): Promise<OwnRead>;
  measure(posting: JobPosting): Promise<{ ok: true; bytes: number } | { ok: false; reason: string }>;
  post(posting: JobPosting, days: number): Promise<PostResult>;
  edit(postingId: PostingId, posting: JobPosting, days: number): Promise<PostResult>;
  close(postingId: PostingId): Promise<PostResult>;
  retry(postingId: PostingId): Promise<PostResult>;
  discard(postingId: PostingId): Promise<PostResult>;
  /** Clears a given-up post once the chain shows it never landed. */
  clear(postingId: PostingId): Promise<ClearResult>;
};

const Context = createContext<PostModel | null>(null);

export const PostModelProvider = Context.Provider;

/** The model, or null where there is none (a page rendered on its own). */
export const usePostModel = (): PostModel | null => useContext(Context);

/** Whether the jobs program and the names program it checks are both in the table. */
export function jobsOpen(chain: ChainContext): boolean {
  const table = chain.table ?? programTable(chain.explorer.network);
  return table[JOBS_PROGRAM].present && table[NAMES_PROGRAM].present;
}

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/** A send's end as the pages take it: on chain, or why not (shown on the page as the entry when it was kept). */
export const fromDone = (d: Done): PostResult =>
  !d.ok ? d : d.outcome.kind === "on_chain" ? { ok: true, postingId: d.postingId } : { ok: false, reason: d.outcome.kind === "not_sent" ? d.outcome.problem : "uncertain", shown: true };

/** The live model: the open account's vault, chain's bindings and the wallet's one write path. */
export function LivePost({ children }: { children: ReactNode }) {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const { session, state, chain } = account;
  const [data, setData] = useState<Store | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [standing, setStanding] = useState<StandingState>({ phase: "idle", standing: null, reason: null });
  const settled = useRef(false);

  const open = jobsOpen(chain);
  const wallet = walletFor(shield.state, state?.setup.wallet ?? null);
  const connected = wallet === "connected";

  const me: Me | null = useMemo(() => {
    const address = state?.setup.wallet ?? null;
    const name = state?.profile.name ?? null;
    return address && name && state ? { address, name, kind: state.profile.accountKind } : null;
  }, [state]);

  const { send: writeSend } = write;
  const deps: PostDeps | null = useMemo(() => {
    if (!session || !me) return null;
    return { session, me, chain, jobs: jobsPort((r) => writeSend(r)), lookup: chainLookup(chain), now: () => Date.now(), random: randomBytes, lock: holdLock(session) };
  }, [session, me, chain, writeSend]);

  const reload = useCallback(async () => {
    if (!session) return;
    try {
      const read = await loadPostData(session);
      if (read.ok) {
        setData(read.store);
        setProblem(null);
      } else setProblem(read.reason);
    } catch {
      setProblem("unreadable");
    }
  }, [session]);

  // Read again whenever a send moves: the posting is kept from its first stage.
  useEffect(() => {
    void reload();
  }, [reload, write.stage]);

  const checkStanding = useCallback(async () => {
    if (!deps || !open || deps.me.kind !== "business") return;
    setStanding((s) => ({ ...s, phase: "reading" }));
    try {
      const r = await readStanding(deps);
      setStanding(r.ok ? { phase: "ready", standing: r.standing, reason: null } : { phase: "failed", standing: null, reason: r.reason });
    } catch {
      setStanding({ phase: "failed", standing: null, reason: "chain_unreadable" });
    }
  }, [deps, open]);

  // Once a page opens: finish any change that reached the chain while no page watched, then read the standing.
  useEffect(() => {
    if (settled.current || !deps || !open || deps.me.kind !== "business") return;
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
  }, [deps, open, reload, checkStanding]);

  const guarded = useCallback(
    async (run: (d: PostDeps) => Promise<PostResult>): Promise<PostResult> => {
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
    (run: (d: PostDeps) => Promise<Done>) =>
      guarded(async (d) => {
        // Nothing is made or kept while the program is absent or Shield is not the linked account.
        if (!open || !connected) return { ok: false, reason: "closed" };
        const r = fromDone(await run(d));
        void checkStanding();
        return r;
      }),
    [guarded, open, connected, checkStanding],
  );

  const model: PostModel = {
    sample: false,
    me,
    data,
    problem,
    jobsOpen: open,
    connected,
    otherWallet: wallet === "other",
    stage: write.stage,
    standing,
    checkStanding,
    readOwn: async (postingId) => {
      if (!me) return { ok: false, reason: "not_ready" };
      try {
        const r = await readPosting(chain, me.address, postingId);
        return r.ok ? { ok: true, posting: r.value } : { ok: false, reason: r.reason === "not_deployed" ? "not_live" : "chain_unreadable" };
      } catch {
        return { ok: false, reason: "chain_unreadable" };
      }
    },
    measure: (posting) => measureBody(posting),
    post: (posting, days) => sending((d) => postJob(d, posting, days)),
    edit: (id, posting, days) => sending((d) => editJob(d, id, posting, days)),
    close: (id) => sending((d) => closeJob(d, id)),
    retry: (id) => sending((d) => deliver(d, id)),
    discard: (id) =>
      guarded(async (d) => {
        const r = await discard(d, id);
        return r.ok ? { ok: true, postingId: id, kept: r.kept } : r;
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

  return <PostModelProvider value={model}>{children}</PostModelProvider>;
}
