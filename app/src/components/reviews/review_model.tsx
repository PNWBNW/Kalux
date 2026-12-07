"use client";

// What the "Reviews" page reads and does, as one value in React context. The live provider builds
// it from the open account, the explorer and Shield; the sample fixture (sample.tsx,
// imported only by pages added for screenshots, never by a route of the app) builds it from fixed
// data. The page never knows which.

import { REVIEWS_PROGRAM } from "@kalux/chain";
import type { AccountKind, Problem, ReviewField, ReviewTag } from "@kalux/core";
import { type UseWriteStage, useShield, useWrite } from "@kalux/wallet";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { holdLock } from "../../locks/hold";
import { loadBook } from "../../messages/service";
import { reviewsPort } from "../../reviews/port";
import { type ReviewsPageRead, readAccountReviews } from "../../reviews/profile";
import { type OffersMe, offersOpen } from "../../reviews/service";
import {
  type ReviewDone,
  type ReviewGiveUp,
  type ReviewStore,
  type ReviewsDeps,
  checkReviews,
  giveUpReply,
  giveUpReview,
  loadReviewStore,
  replyToReview,
  retryReply,
  retryReview,
  reviseReview,
  withdrawReview,
  writeReview,
} from "../../reviews/writing";
import { useAccount } from "../app/session";
import { walletFor } from "../messages/model";
import type { Party } from "./model";
import { REVIEWS } from "./review_copy";

/** How an action ended, with the words the page shows, and the form's problems when core refused it. */
export type ReviewAct = { readonly ok: boolean; readonly line: string; readonly problems?: readonly Problem<ReviewField>[] };

/** What the review form holds. Stars are null until picked. */
export type ReviewForm = { readonly stars: number | null; readonly tags: readonly ReviewTag[]; readonly words: string };

/** The reviews of this account, as read from the chain for the business's side. */
export type OwnReviews = {
  readonly phase: "idle" | "loading" | "not_live" | "failed" | "read";
  readonly pages: readonly ReviewsPageRead[];
};

export type ReviewsModel = {
  /** True only in the sample fixture: every part then carries the Sample label. */
  readonly sample: boolean;
  /** The reviews and names programs are in this network's table. */
  readonly live: boolean;
  readonly kind: AccountKind | null;
  readonly connected: boolean;
  readonly otherWallet: boolean;
  readonly stage: UseWriteStage;
  readonly store: ReviewStore | null;
  readonly problem: string | null;
  /** The height last read, for the window left; null before it is read. */
  readonly height: number | null;
  readonly parties: readonly Party[];
  readonly own: OwnReviews;
  moreOwn(): Promise<void>;
  write(job: string, form: ReviewForm): Promise<ReviewAct>;
  revise(job: string, form: ReviewForm): Promise<ReviewAct>;
  withdraw(job: string): Promise<ReviewAct>;
  retry(job: string): Promise<ReviewAct>;
  giveUp(job: string): Promise<ReviewAct>;
  reply(job: string, words: string): Promise<ReviewAct>;
  retryReply(job: string, revision: 0 | 1): Promise<ReviewAct>;
  giveUpReply(job: string, revision: 0 | 1): Promise<ReviewAct>;
  check(): Promise<ReviewAct>;
};

const Context = createContext<ReviewsModel | null>(null);

export const ReviewsModelProvider = Context.Provider;

export function useReviews(): ReviewsModel {
  const value = useContext(Context);
  if (!value) throw new Error("useReviews needs a reviews provider above it");
  return value;
}

/** The words for how a review, revision, withdrawal or reply ended. */
export function reviewLine(done: ReviewDone, landed: keyof typeof REVIEWS.outcome): ReviewAct {
  if (!done.ok) return { ok: false, line: REVIEWS.refusal[done.reason], ...(done.problems ? { problems: done.problems } : {}) };
  const o = done.outcome;
  if (o.kind === "on_chain") return { ok: true, line: REVIEWS.outcome[landed] };
  return { ok: false, line: o.kind === "not_sent" ? REVIEWS.outcome[o.problem] : REVIEWS.outcome.uncertain };
}

/** The words for how giving up ended. */
export function giveUpLine(r: ReviewGiveUp, landed: keyof typeof REVIEWS.outcome): ReviewAct {
  if (!r.ok) return { ok: false, line: REVIEWS.refusal[r.reason] };
  return { ok: true, line: r.result === "landed" ? REVIEWS.outcome[landed] : r.result === "removed" ? REVIEWS.outcome.forgotten : REVIEWS.outcome.givenUp };
}

/** The form as core's review rules take it: words left empty are a rating alone. */
export const reviewInput = (form: ReviewForm) => ({ stars: form.stars ?? undefined, tags: [...form.tags], words: form.words });

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/** The live model: the open account's vault, chain's bindings and the wallet's one write path. */
export function LiveReviews({ children }: { children: ReactNode }) {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const { session, state, chain } = account;
  const [store, setStore] = useState<ReviewStore | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [parties, setParties] = useState<readonly Party[]>([]);
  const [own, setOwn] = useState<OwnReviews>({ phase: "idle", pages: [] });

  const live = offersOpen(chain);
  const wallet = walletFor(shield.state, state?.setup.wallet ?? null);
  const connected = wallet === "connected";

  const me: OffersMe | null = useMemo(() => {
    const address = state?.setup.wallet ?? null;
    return address && state ? { address, name: state.profile.name ?? null, kind: state.profile.accountKind } : null;
  }, [state]);

  const { send: writeSend } = write;
  const { readRecords } = shield;
  const deps: ReviewsDeps | null = useMemo(() => {
    if (!session || !me) return null;
    return {
      session,
      chain,
      me,
      port: reviewsPort({ write: (r) => writeSend(r), records: () => readRecords(REVIEWS_PROGRAM) }),
      now: () => Date.now(),
      random: randomBytes,
      lock: holdLock(session),
    };
  }, [session, me, chain, writeSend, readRecords]);

  const reload = useCallback(async () => {
    if (!session) return;
    try {
      const s = await loadReviewStore(session);
      setStore(s);
      setProblem(s ? null : "damaged");
      const b = await loadBook(session);
      if (b.ok) setParties([...b.book.conversations.values()].map((c) => ({ name: c.them.name, account: c.them.address, id: c.id })));
    } catch {
      setProblem("damaged");
    }
  }, [session]);

  const readHeight = useCallback(async () => {
    if (!live) return;
    try {
      const h = await chain.explorer.latestHeight();
      if (h.ok) setHeight(h.value);
    } catch {
      // the window left is left out
    }
  }, [chain, live]);

  // The reviews of this account: read only for a business, from the chain, a page at a time.
  const readOwn = useCallback(
    async (before?: number) => {
      if (!me || me.kind !== "business") return;
      if (!live) {
        setOwn({ phase: "not_live", pages: [] });
        return;
      }
      setOwn((o) => ({ ...o, phase: before === undefined ? "loading" : o.phase }));
      try {
        const r = await readAccountReviews(chain, me.address, false, before);
        if (r.state === "read") setOwn((o) => ({ phase: "read", pages: before === undefined ? [r.page] : [...o.pages, r.page] }));
        else setOwn((o) => ({ phase: r.state === "not_live" ? "not_live" : "failed", pages: before === undefined ? [] : o.pages }));
      } catch {
        setOwn((o) => ({ phase: "failed", pages: o.pages }));
      }
    },
    [me, live, chain],
  );

  const first = useRef(false);
  useEffect(() => {
    if (first.current || !session) return;
    first.current = true;
    void reload();
    void readHeight();
    void readOwn();
  }, [session, reload, readHeight, readOwn]);

  useEffect(() => {
    void reload();
  }, [reload, write.stage]);

  const guarded = useCallback(
    async (run: (d: ReviewsDeps) => Promise<ReviewAct>): Promise<ReviewAct> => {
      if (!deps) return { ok: false, line: REVIEWS.refusal.damaged };
      // Nothing is made or kept while the programs are absent or Shield is not the linked account.
      if (!live) return { ok: false, line: REVIEWS.notLiveSend };
      if (!connected) return { ok: false, line: REVIEWS.wallet.none };
      try {
        return await run(deps);
      } catch {
        return { ok: false, line: REVIEWS.refusal.bad_input };
      } finally {
        await reload();
        void readHeight();
      }
    },
    [deps, live, connected, reload, readHeight],
  );

  const afterReply = async (r: ReviewAct) => {
    await readOwn();
    return r;
  };

  const lastPage = own.pages[own.pages.length - 1];
  // The line for a change of the author's that reached the chain: its kind is kept with its entry.
  const landedFor = (job: string): "posted" | "revised" | "withdrawn" => {
    const change = store?.sends.authored.find((a) => a.job === job)?.change ?? "write";
    return change === "write" ? "posted" : change === "revise" ? "revised" : "withdrawn";
  };
  const model: ReviewsModel = {
    sample: false,
    live,
    kind: me?.kind ?? null,
    connected,
    otherWallet: wallet === "other",
    stage: write.stage,
    store,
    problem,
    height,
    parties,
    own,
    moreOwn: async () => {
      if (lastPage && lastPage.next !== null) await readOwn(lastPage.next);
    },
    write: (job, form) => guarded(async (d) => reviewLine(await writeReview(d, job, reviewInput(form)), "posted")),
    revise: (job, form) => guarded(async (d) => reviewLine(await reviseReview(d, job, reviewInput(form)), "revised")),
    withdraw: (job) => guarded(async (d) => reviewLine(await withdrawReview(d, job), "withdrawn")),
    retry: (job) => guarded(async (d) => reviewLine(await retryReview(d, job), landedFor(job))),
    giveUp: (job) => guarded(async (d) => giveUpLine(await giveUpReview(d, job), landedFor(job))),
    reply: (job, words) => guarded(async (d) => afterReply(reviewLine(await replyToReview(d, job, words), "replied"))),
    retryReply: (job, revision) => guarded(async (d) => afterReply(reviewLine(await retryReply(d, job, revision), "replied"))),
    giveUpReply: (job, revision) => guarded(async (d) => afterReply(giveUpLine(await giveUpReply(d, job, revision), "replied"))),
    check: () =>
      guarded(async (d) => {
        const r = await checkReviews(d);
        if (r.ok) void readOwn();
        return r.ok ? { ok: true, line: REVIEWS.page.checked(r.landed, r.cleared) } : { ok: false, line: REVIEWS.refusal[r.reason] };
      }),
  };
  return <ReviewsModelProvider value={model}>{children}</ReviewsModelProvider>;
}
