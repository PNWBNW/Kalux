"use client";

// SAMPLE-FIXTURE-POST. A fixture for screenshots only: a sample business with sample postings from
// the jobs pages' sample board, changes on their way in each state the pages show, and no vault,
// no Shield behind it. No route of the app imports this file (a test checks it), so the real build
// leaves it out; a screenshot run adds pages of its own that do, builds, and removes them. Every
// page it fills carries the Sample label, and none of its buttons sends anything. The sample board
// is handed in by whoever uses the fixture (a test, or a screenshot run's page): no file the app
// ships imports the board (jobs.test.tsx holds that).

import { type ChainContext, type ChainPosting, readPosting } from "@kalux/chain";
import { type MyPosting, type Name, type PostingId, emptyKeys, parseLocalId, parseName, validateJobPosting } from "@kalux/core";
import type { UseWriteStage } from "@kalux/wallet";
import { type ReactNode, useEffect, useState } from "react";
import { measureBody, type Standing, type Store } from "../../post/service";
import type { SendEntry } from "../../post/sending";
import { AppShell } from "../app/AppShell";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { JobsPage, JobsTabs } from "../jobs/parts";
import { JOBS } from "../jobs/copy";
import { OwnList } from "../jobs/YourPostingsPage";
import { usePostingList } from "../jobs/reads";
import { CloseBody, EditBody, PostJobBody } from "./PostPages";
import { CardActions, PostButton, PostTools, SampleMark } from "./PostParts";
import { POST } from "./copy";
import { type PostModel, PostModelProvider } from "./model";

/** What the fixture needs of the jobs pages' sample board, passed in by whoever uses it. */
export type SampleBoard = {
  /** The sample accounts; the first is the sample business. */
  readonly accounts: readonly string[];
  /** The board's postings, oldest first. */
  readonly postings: readonly { readonly id: PostingId; readonly poster: string; readonly title: string }[];
  /** The board's block height. */
  readonly height: number;
  /** A posting id from a small number. */
  readonly id: (n: number) => PostingId;
  /** The board's chain. */
  readonly chain: () => Promise<ChainContext>;
};

const T0 = Date.UTC(2026, 11, 1, 15, 0, 0);

function nm(n: string): Name {
  const p = parseName(n);
  if (!p.ok) throw new Error(n);
  return p.value;
}

const lid = (n: number) => {
  const id = parseLocalId(n.toString(16).padStart(32, "0"));
  if (!id.ok) throw new Error("id");
  return id.value;
};

const businessOf = (board: SampleBoard): string => board.accounts[0]!;

/** The sample business's own postings on the sample board, newest first. */
const ownOf = (board: SampleBoard) => board.postings.filter((p) => p.poster === businessOf(board)).reverse();

/** Which sample posting each page opens: an open one to edit and close, an expired one to close. */
export function samplePick(board: SampleBoard): { readonly open: PostingId; readonly other: PostingId; readonly expired: PostingId } {
  const own = ownOf(board);
  return { open: own[0]!.id, other: own[1]!.id, expired: own[own.length - 1]!.id };
}

function samplePosting(title: string) {
  const checked = validateJobPosting({
    title,
    location: "Bend, Oregon",
    description: "This is a sample posting, made up to show how these pages read. Nothing here was sent.",
    fieldOfWork: "roofing",
    jobKind: "full-time",
    placeType: "on-site",
    payType: "hourly",
    currency: "usd",
    payMin: 3000,
    payMax: 4000,
  });
  if (!checked.ok) throw new Error("sample posting");
  return checked.value;
}

/** What the sample account keeps: a key for each of its postings, a post that failed, a change being sent, and a post given up that may still land. */
function sampleStore(board: SampleBoard, stage: UseWriteStage): Store {
  const OWN = ownOf(board);
  const FAILED_ID = board.id(200);
  const ASKING_ID = OWN[2]!.id;
  const GIVEN_UP_ID = board.id(201);
  const keys = emptyKeys();
  const hiring: Record<string, { publicKey: string; scalar: string }> = {};
  const kemHiring: Record<string, string> = {};
  for (const p of [...OWN.map((o) => o.id), FAILED_ID, GIVEN_UP_ID]) {
    hiring[p] = { publicKey: "AQ", scalar: "AQ" };
    kemHiring[p] = "AQ";
  }
  const lines: MyPosting[] = [...OWN.map((o, i) => ({ ref: lid(i + 1), postingId: o.id, title: o.title, createdAt: T0 })), { ref: lid(90), postingId: FAILED_ID, title: "Sample: Roofing estimator", createdAt: T0 }, { ref: lid(91), postingId: GIVEN_UP_ID, title: "Sample: Gutter installer", createdAt: T0 }];
  const entries: SendEntry[] = [
    {
      postingId: FAILED_ID,
      action: "post",
      business: nm("sample-cedar-roofing"),
      posting: samplePosting("Sample: Roofing estimator"),
      days: 30,
      status: "failed",
      problem: "declined",
      detail: null,
      mayHaveLanded: false,
      lastTry: { at: T0, transactionId: null },
      baseUpdatedAt: null,
      landBy: board.height - 400,
      txIds: [],
      at: T0,
    },
    {
      postingId: ASKING_ID,
      action: "update",
      business: nm("sample-cedar-roofing"),
      posting: samplePosting(`${OWN[2]!.title}, weekends`),
      days: 14,
      status: stage === "idle" ? "failed" : "asking",
      problem: stage === "idle" ? "uncertain" : null,
      detail: null,
      mayHaveLanded: stage === "idle",
      lastTry: { at: T0, transactionId: null },
      baseUpdatedAt: 0,
      landBy: null,
      txIds: [],
      at: T0,
    },
    {
      postingId: GIVEN_UP_ID,
      action: "post",
      business: nm("sample-cedar-roofing"),
      posting: samplePosting("Sample: Gutter installer"),
      days: 21,
      status: "given_up",
      problem: "uncertain",
      detail: null,
      mayHaveLanded: true,
      lastTry: { at: T0, transactionId: null },
      baseUpdatedAt: null,
      landBy: board.height + 900,
      txIds: [],
      at: T0,
    },
  ];
  return { keys: { ...keys, hiring, kemHiring } as Store["keys"], postings: { v: 1, entries: lines }, sends: { v: 1, entries } };
}

const STAGES: readonly UseWriteStage[] = ["idle", "checking", "asking_wallet", "following", "wallet_still_open"];

export type PostSampleQuery = { absent: boolean; connected: boolean; stage: UseWriteStage; standing: "ready" | "failed" | "full"; pending: boolean };

export const DEFAULT_QUERY: PostSampleQuery = { absent: false, connected: true, stage: "idle", standing: "ready", pending: true };

function readQuery(): PostSampleQuery {
  const q = new URLSearchParams(window.location.search);
  const standing = q.get("standing");
  return {
    absent: q.get("programs") === "absent",
    connected: q.get("wallet") !== "none",
    stage: STAGES.find((s) => s === q.get("stage")) ?? "idle",
    standing: standing === "failed" || standing === "full" ? standing : "ready",
    pending: q.get("pending") !== "none",
  };
}

/** The sample model, for a query (also used by the pages' tests). */
export function postSample(board: SampleBoard, query: PostSampleQuery, chain: ChainContext): PostModel {
  const data = sampleStore(board, query.stage);
  const store = query.pending ? data : { ...data, sends: { v: 1 as const, entries: [] } };
  const open = ownOf(board).length;
  const standing: Standing = { openCap: query.standing === "full" ? open : 25, openOnChain: open, onTheirWay: query.pending ? 2 : 0, postingFee: 0n, name: "held" };
  const no = async () => ({ ok: false as const, reason: "sample" });
  return {
    sample: true,
    me: { address: businessOf(board), name: nm("sample-cedar-roofing"), kind: "business" },
    data: store,
    problem: null,
    jobsOpen: !query.absent,
    connected: !query.absent && query.connected,
    otherWallet: false,
    stage: query.stage,
    standing: query.standing === "failed" ? { phase: "failed", standing: null, reason: "chain_unreadable" } : { phase: "ready", standing, reason: null },
    checkStanding: async () => {},
    readOwn: async (id: PostingId) => {
      const r = await readPosting(chain, businessOf(board), id);
      return r.ok ? { ok: true, posting: r.value } : { ok: false, reason: "chain_unreadable" };
    },
    measure: (posting) => measureBody(posting),
    post: no,
    edit: no,
    close: no,
    retry: no,
    discard: no,
    clear: no,
  };
}

function sampleAccount(): AccountContext {
  const nothing = async () => {};
  return {
    status: "in",
    step: "done",
    facts: { door: "business", setup: null, profile: null, namesOpen: true },
    session: { role: "business" },
    state: null,
    problem: null,
    rememberedUntil: null,
    door: "business",
    secret: null,
    hasRecoveryKey: true,
    namesOpen: true,
    pickDoor: () => {},
    open: nothing,
    reload: nothing,
    forgetSecret: () => {},
    logOut: nothing,
  } as unknown as AccountContext;
}

/** "Your postings" for the sample business, read from the sample board through chain's readers. */
function SampleYours({ chain, business }: { chain: ChainContext; business: string }) {
  const { state, more, retry, refresh } = usePostingList(chain, { kind: "business", account: business });
  return (
    <>
      <h1 className="text-step-4 font-extrabold">{JOBS.yours.heading}</h1>
      <div className="mt-6">
        <PostTools />
      </div>
      <div className="mt-8">
        <OwnList state={state} onMore={more} onRetry={retry} onRefresh={refresh} actions={(p: ChainPosting) => <CardActions posting={p} />} empty={<PostButton />} />
      </div>
    </>
  );
}

/** The sample's pages, as a screenshot run's own pages use them. */
export function SamplePostRoute({ view, board }: { view: "new" | "edit" | "close" | "close-expired" | "yours"; board: SampleBoard }) {
  const [state, setState] = useState<{ model: PostModel; chain: ChainContext } | null>(null);
  useEffect(() => {
    const query = readQuery();
    void board.chain().then((chain) => setState({ model: postSample(board, query, chain), chain }));
  }, [board]);
  let body: ReactNode = null;
  if (state) {
    const pick = samplePick(board);
    const inner =
      view === "new" ? (
        <PostJobBody height={board.height} />
      ) : view === "edit" ? (
        <EditBody id={pick.open} />
      ) : view === "close" ? (
        <CloseBody id={pick.open} />
      ) : view === "close-expired" ? (
        <CloseBody id={pick.expired} />
      ) : (
        <>
          <SampleMark model={state.model} />
          <SampleYours chain={state.chain} business={businessOf(board)} />
        </>
      );
    body = (
      <PostModelProvider value={state.model}>
        <JobsPage>
          <JobsTabs />
          {inner}
        </JobsPage>
      </PostModelProvider>
    );
  }
  return (
    <AccountContextProvider value={sampleAccount()}>
      <AppShell place="inside">{body}</AppShell>
    </AccountContextProvider>
  );
}
