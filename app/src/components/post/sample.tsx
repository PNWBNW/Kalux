"use client";

// SAMPLE-FIXTURE-POST. A fixture for screenshots only: a sample business with sample postings from
// the jobs pages' sample board, changes on their way in each state the pages show, and no vault,
// no Shield behind it. No route of the app imports this file (a test checks it), so the real build
// leaves it out; a screenshot run adds pages of its own that do, builds, and removes them. Every
// page it fills carries the Sample label, and none of its buttons sends anything.

import { type ChainContext, type ChainPosting, readPosting } from "@kalux/chain";
import { type MyPosting, type Name, type PostingId, emptyKeys, parseLocalId, parseName, validateJobPosting } from "@kalux/core";
import type { UseWriteStage } from "@kalux/wallet";
import { type ReactNode, useEffect, useState } from "react";
import { measureBody, type Standing, type Store } from "../../post/service";
import type { SendEntry } from "../../post/sending";
import { AppShell } from "../app/AppShell";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { JobsPage, JobsTabs } from "../jobs/parts";
import { SAMPLE_ACCOUNTS, SAMPLE_HEIGHT, SAMPLE_POSTINGS, sampleChain, sampleId } from "../jobs/sample_board";
import { JOBS } from "../jobs/copy";
import { OwnList } from "../jobs/YourPostingsPage";
import { usePostingList } from "../jobs/reads";
import { CloseBody, EditBody, PostJobBody } from "./PostPages";
import { CardActions, PostButton, PostTools, SampleMark } from "./PostParts";
import { POST } from "./copy";
import { type PostModel, PostModelProvider } from "./model";

const CEDAR = SAMPLE_ACCOUNTS[0];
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

/** The sample business's own postings on the sample board, newest first. */
const OWN = SAMPLE_POSTINGS.filter((p) => p.poster === CEDAR).reverse();

/** Which sample posting each page opens: an open one to edit and close, an expired one to close. */
export const SAMPLE_POST_PICK = { open: OWN[0]!.id, other: OWN[1]!.id, expired: OWN[OWN.length - 1]!.id } as const;

const FAILED_ID = sampleId(200);
const ASKING_ID = OWN[2]!.id;

function samplePosting(title: string) {
  const checked = validateJobPosting({
    title,
    location: "Bend, Oregon",
    description: "This is a sample posting, made up to show how these pages read. Nothing here was sent.",
    fieldOfWork: "roofing",
    jobKind: "full-time",
    placeType: "on-site",
    payType: "hourly",
    payMin: 3000,
    payMax: 4000,
  });
  if (!checked.ok) throw new Error("sample posting");
  return checked.value;
}

/** What the sample account keeps: a key for each of its postings, a post that failed, and a change being sent. */
function sampleStore(stage: UseWriteStage): Store {
  const keys = emptyKeys();
  const hiring: Record<string, { publicKey: string; scalar: string }> = {};
  const kemHiring: Record<string, string> = {};
  for (const p of [...OWN.map((o) => o.id), FAILED_ID]) {
    hiring[p] = { publicKey: "AQ", scalar: "AQ" };
    kemHiring[p] = "AQ";
  }
  const lines: MyPosting[] = [...OWN.map((o, i) => ({ ref: lid(i + 1), postingId: o.id, title: o.title, createdAt: T0 })), { ref: lid(90), postingId: FAILED_ID, title: "Sample: Roofing estimator", createdAt: T0 }];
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
export function postSample(query: PostSampleQuery, chain: ChainContext): PostModel {
  const data = sampleStore(query.stage);
  const store = query.pending ? data : { ...data, sends: { v: 1 as const, entries: [] } };
  const open = OWN.length;
  const standing: Standing = { openCap: query.standing === "full" ? open : 25, openOnChain: open, onTheirWay: query.pending ? 1 : 0, postingFee: 0n, name: "held" };
  const no = async () => ({ ok: false as const, reason: "sample" });
  return {
    sample: true,
    me: { address: CEDAR, name: nm("sample-cedar-roofing"), kind: "business" },
    data: store,
    problem: null,
    jobsOpen: !query.absent,
    connected: !query.absent && query.connected,
    otherWallet: false,
    stage: query.stage,
    standing: query.standing === "failed" ? { phase: "failed", standing: null, reason: "chain_unreadable" } : { phase: "ready", standing, reason: null },
    checkStanding: async () => {},
    readOwn: async (id: PostingId) => {
      const r = await readPosting(chain, CEDAR, id);
      return r.ok ? { ok: true, posting: r.value } : { ok: false, reason: "chain_unreadable" };
    },
    measure: (posting) => measureBody(posting),
    post: no,
    edit: no,
    close: no,
    retry: no,
    discard: no,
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
function SampleYours({ chain }: { chain: ChainContext }) {
  const { state, more, retry, refresh } = usePostingList(chain, { kind: "business", account: CEDAR });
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
export function SamplePostRoute({ view }: { view: "new" | "edit" | "close" | "close-expired" | "yours" }) {
  const [state, setState] = useState<{ model: PostModel; chain: ChainContext } | null>(null);
  useEffect(() => {
    const query = readQuery();
    void sampleChain().then((chain) => setState({ model: postSample(query, chain), chain }));
  }, []);
  let body: ReactNode = null;
  if (state) {
    const inner =
      view === "new" ? (
        <PostJobBody height={SAMPLE_HEIGHT} />
      ) : view === "edit" ? (
        <EditBody id={SAMPLE_POST_PICK.open} />
      ) : view === "close" ? (
        <CloseBody id={SAMPLE_POST_PICK.open} />
      ) : view === "close-expired" ? (
        <CloseBody id={SAMPLE_POST_PICK.expired} />
      ) : (
        <>
          <SampleMark model={state.model} />
          <SampleYours chain={state.chain} />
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
