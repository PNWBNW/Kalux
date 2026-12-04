"use client";

// SAMPLE-FIXTURE-APPLY. A fixture for screenshots only: a person's applications and a business's
// received ones, in every state the pages show, on made-up postings, with no vault, no explorer
// and no Shield behind them. No route of the app imports this file (a test checks it), so the real
// build leaves it out; a screenshot run adds pages of its own that do, builds, and removes them.
// Every page it fills carries the Sample label, and none of its buttons sends anything.

import type { ChainPosting } from "@kalux/chain";
import {
  type Conversation,
  type LocalId,
  type Message,
  type MessageId,
  type MyPosting,
  type Name,
  type ApplicantList,
  type ResumeFact,
  admitAndStart,
  emptyApplicantList,
  emptyKeys,
  isMessageId,
  makeMessage,
  parseLocalId,
  parseName,
  parsePostingId,
  type PostingFacts,
  recordApplicationSent,
  startApplication,
} from "@kalux/core";
import { fromHex, generateKeyPair, hybridOffer } from "@kalux/crypto";
import type { UseWriteStage } from "@kalux/wallet";
import { type ReactNode, useEffect, useState } from "react";
import { type Book, EMPTY_BOOK, putConversation } from "../../messages/book";
import { EMPTY_APPLYING, type Applying, type ApplyingEntry, withEntry, withTitle } from "../../apply/applying";
import type { PageData } from "../../apply/service";
import { AppShell } from "../app/AppShell";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { PostingDetail } from "../jobs/PostingPage";
import { JobsPage } from "../jobs/parts";
import { ApplicationsBody } from "./ApplicationsPage";
import { SampleMark } from "./ApplyParts";
import { type ApplyModel, ApplyModelProvider } from "./model";

const CEDAR = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const HARBOR = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const VALLEY = "aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6";
const CLINIC = "aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e";
const WORKER = "aleo1qnr4dkkvkgfqph0vzc3y6z2eu975wnpz2925ntjccd5cfqxtyu8s7pyjh9";
/** P-256's base point, compressed: a valid hiring key that opens nothing anyone holds. */
const HIRING_KEY = fromHex("036b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296") as Uint8Array;
/** The whole sample hiring key: the P-256 key above and the ML-KEM-768 key of a fixed sample seed. */
const HIRING_OFFER = hybridOffer(HIRING_KEY, new Uint8Array(64).fill(0x5a));
const HEIGHT = 4_200_000;
const DAY = 28_800;
const T0 = Date.UTC(2026, 11, 1, 15, 0, 0);

function must<T>(r: { ok: true; value: T } | { ok: false; reason: unknown }): T {
  if (!r.ok) throw new Error(`sample: ${JSON.stringify(r.reason)}`);
  return r.value;
}
const hex = (n: number, width = 32) => n.toString(16).padStart(width, "0");
const lid = (n: number): LocalId => must(parseLocalId(hex(0x500 + n)));
const mid = (n: number): MessageId => {
  const v = hex(0x5000 + n);
  if (!isMessageId(v)) throw new Error("sample: id");
  return v;
};
const nm = (s: string): Name => must(parseName(s));

/** The sample's postings, by number. */
export const SAMPLE_PICK = { form: 1, interview: 2, sent: 3, failed: 4, unsure: 5, own: 1, ownNoKey: 6, closed: 7 } as const;

const hourly = (lo: number, hi: number) => ({ type: "hourly", minCents: lo * 100, maxCents: hi * 100 }) as const;

const POSTINGS: Readonly<Record<number, readonly [business: string, poster: string, title: string, location: string, facts: PostingFacts, stored: "open" | "closed"]>> = {
  1: ["sample-cedar-roofing", CEDAR, "Carpenter for decks and stairs", "Bend, Oregon", { fieldOfWork: "carpentry", jobKind: "full-time", placeType: "on-site", pay: hourly(29, 37) }, "open"],
  2: ["sample-harbor-cafe", HARBOR, "Line cook, breakfast shift", "Astoria, Oregon", { fieldOfWork: "food-service", jobKind: "part-time", placeType: "on-site", pay: hourly(19, 22) }, "open"],
  3: ["sample-valley-farms", VALLEY, "Harvest crew, apples and pears", "Hood River, Oregon", { fieldOfWork: "farming", jobKind: "seasonal", placeType: "on-site", pay: hourly(18, 22) }, "open"],
  4: ["sample-north-clinic", CLINIC, "Childcare worker for staff families", "Tacoma, Washington", { fieldOfWork: "childcare", jobKind: "full-time", placeType: "on-site", pay: hourly(21, 25) }, "open"],
  5: ["sample-harbor-cafe", HARBOR, "Bakery assistant, early mornings", "Astoria, Oregon", { fieldOfWork: "catering", jobKind: "part-time", placeType: "on-site", pay: hourly(19, 21) }, "open"],
  6: ["sample-cedar-roofing", CEDAR, "Site cleanup crew", "Bend, Oregon", { fieldOfWork: "general-construction", jobKind: "temporary", placeType: "on-site", pay: hourly(20, 22) }, "open"],
  7: ["sample-valley-farms", VALLEY, "Tractor driver", "The Dalles, Oregon", { fieldOfWork: "farming", jobKind: "seasonal", placeType: "on-site", pay: hourly(21, 25) }, "closed"],
};

/** One sample posting as chain's reader would give it. */
export function samplePosting(n: number): ChainPosting {
  const line = POSTINGS[n] ?? POSTINGS[1]!;
  const [business, poster, title, location, facts, stored] = line;
  const postedAt = HEIGHT - (n + 1) * DAY;
  return {
    key: { poster, id: must(parsePostingId("5b" + hex(n, 60))) },
    business,
    posting: { title: `Sample: ${title}`, location, description: `This is a sample posting, made up to show how applying reads. ${title} for ${business}.\n\nNothing here is on the network, and nobody is hiring through it.`, hiringKey: HIRING_KEY, ...facts },
    hiringOffer: HIRING_OFFER,
    postedAt,
    updatedAt: postedAt,
    expiresAt: postedAt + 30 * DAY,
    stored,
    status: stored,
    height: HEIGHT,
    businessName: "held",
  };
}

const RESUME: readonly ResumeFact[] = [
  { kind: "headline", fields: { text: "Sample: carpenter with six years on decks, stairs and trim." } },
  { kind: "experience", fields: { role: "Carpenter", employer: "Sample Pine Builders", place: "Redmond, Oregon", from: "2020-04", to: "", summary: "" } },
  { kind: "experience", fields: { role: "Framing helper", employer: "Sample Ridge Homes", place: "Bend, Oregon", from: "2018-06", to: "2020-03", summary: "" } },
  { kind: "skill", fields: { name: "Finish carpentry" } },
  { kind: "skill", fields: { name: "Spanish" } },
];

const application = (n: number, postingId: ChainPosting["key"]["id"], name: string, note: string, facts: readonly ResumeFact[]) =>
  must(makeMessage(mid(n), "application", { postingId, name: nm(name), note, facts: [...facts] })) as Message<"application">;

function sent(n: number, p: ChainPosting, state: "sent" | "interview"): Conversation {
  let c = must(startApplication(lid(n), p.key.id, { name: nm(p.business), address: p.key.poster }));
  c = must(recordApplicationSent(c, application(n, p.key.id, "sample-ana", "", []), { mySide: "low", pairKeyRef: lid(n) }, T0 + n * 60_000));
  return c.application ? { ...c, application: { ...c.application, state } } : c;
}

function pending(n: number, p: ChainPosting, status: ApplyingEntry["status"], problem: ApplyingEntry["problem"]): ApplyingEntry {
  return {
    conversationId: lid(n),
    postingId: p.key.id,
    poster: p.key.poster,
    business: nm(p.business),
    message: application(n, p.key.id, "sample-ana", "Sample note.", []),
    lookupId: "A".repeat(43),
    sealed: "AQ",
    mySide: "low",
    done: 0,
    status,
    problem,
    mayHaveLanded: problem === "uncertain",
    at: T0 + n * 60_000,
  };
}

/** The worker's side: two applications on chain, one declined in Shield, one Shield gave no answer for. */
function workerData(byIndex: (i: number) => ChainPosting): PageData {
  let book: Book = EMPTY_BOOK;
  let applying: Applying = EMPTY_APPLYING;
  const entries = [];
  for (const [n, i, state] of [
    [1, SAMPLE_PICK.interview, "interview"],
    [2, SAMPLE_PICK.sent, "sent"],
  ] as const) {
    const p = byIndex(i);
    const c = sent(n, p, state);
    book = putConversation(book, c, n === 1 ? 1 : 0, T0);
    applying = withTitle(applying, p.key.id, p.posting.title);
    entries.push({ postingId: p.key.id, conversationId: c.id, appliedAt: T0 + n * 60_000 });
  }
  for (const [n, i, status, problem] of [
    [3, SAMPLE_PICK.failed, "failed", "declined"],
    [4, SAMPLE_PICK.unsure, "failed", "uncertain"],
  ] as const) {
    const p = byIndex(i);
    applying = withTitle(withEntry(applying, pending(n, p, status, problem)), p.key.id, p.posting.title);
  }
  return { book, applying, applications: { v: 1, entries, markers: [] }, postings: [], lists: {}, resume: RESUME };
}

/** The business's side: four applications on one posting (one a second under the same name), and a posting whose key is not in this account. */
async function businessData(byIndex: (i: number) => ChainPosting): Promise<PageData> {
  const own = byIndex(SAMPLE_PICK.own);
  const noKey = byIndex(SAMPLE_PICK.ownNoKey);
  let book: Book = { ...EMPTY_BOOK, keys: { ...emptyKeys(), hiring: { [own.key.id]: { publicKey: "AQ", scalar: "AQ" } } } };
  let list: ApplicantList = emptyApplicantList(own.key.id);
  const people: readonly [string, string, readonly ResumeFact[]][] = [
    ["sample-ana", "Sample: I can start next Monday and have my own tools.", RESUME.slice(0, 4)],
    ["sample-jon-b", "", RESUME.slice(3, 5)],
    ["sample-lee-m", "Sample: weekends only until June, then full time.", []],
    ["sample-ana", "Sample: a second application under the same name.", []],
  ];
  let n = 10;
  for (const [name, note, facts] of people) {
    const pair = await generateKeyPair("session");
    const admitted = must(
      admitAndStart(
        list,
        { application: application(n, own.key.id, name, note, facts), oneTimePublicKey: pair.publicKey },
        { id: lid(n), openedFor: own.key.id, keys: { mySide: "high", pairKeyRef: lid(n) }, them: { name: nm(name), address: WORKER }, at: T0 + n * 600_000 },
      ),
    );
    list = admitted.list;
    let c = admitted.conversation;
    if (name === "sample-jon-b" && c.application) c = { ...c, application: { ...c.application, state: "interview" } };
    book = putConversation(book, c, name === "sample-lee-m" ? 1 : 0, T0 + n * 600_000);
    n++;
  }
  const postings: MyPosting[] = [own, noKey].map((p, i) => ({ ref: lid(40 + i), postingId: p.key.id, title: p.posting.title, createdAt: T0 }));
  return { book, applying: EMPTY_APPLYING, applications: { v: 1, entries: [], markers: [] }, postings, lists: { [own.key.id]: list }, resume: [] };
}

function sampleAccount(kind: "worker" | "business"): AccountContext {
  const nothing = async () => {};
  return {
    status: "in",
    step: "done",
    facts: { door: kind, setup: null, profile: null, namesOpen: true },
    session: { role: kind },
    state: null,
    problem: null,
    rememberedUntil: null,
    door: kind,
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

const STAGES: readonly UseWriteStage[] = ["idle", "checking", "asking_wallet", "following", "wallet_still_open"];

export type SampleQuery = { as: "worker" | "business"; absent: boolean; stage: UseWriteStage; posting: number };

function readQuery(): SampleQuery {
  const q = new URLSearchParams(window.location.search);
  const as = q.get("as") === "business" ? "business" : "worker";
  const posting = Number(q.get("posting") ?? (as === "business" ? SAMPLE_PICK.own : SAMPLE_PICK.form));
  return { as, absent: q.get("programs") === "absent", stage: STAGES.find((s) => s === q.get("stage")) ?? "idle", posting: Number.isSafeInteger(posting) ? posting : SAMPLE_PICK.form };
}

/** The sample model and the posting it shows, for a query (also used by the pages' tests). */
export async function loadSample(query: SampleQuery): Promise<{ model: ApplyModel; posting: ChainPosting }> {
  const byIndex = samplePosting;
  let data = query.as === "business" ? await businessData(byIndex) : workerData(byIndex);
  // "?stage=…": a send in progress, so the applications on their way show that stage.
  if (query.stage !== "idle") data = { ...data, applying: { ...data.applying, entries: data.applying.entries.map((e) => ({ ...e, status: "asking" as const, problem: null })) } };
  const no = async () => ({ ok: false as const, reason: "sample" });
  const model: ApplyModel = {
    sample: true,
    me: query.as === "business" ? { address: CEDAR, name: nm("sample-cedar-roofing"), kind: "business" } : { address: WORKER, name: nm("sample-ana"), kind: "person" },
    data,
    problem: null,
    lettersOpen: !query.absent,
    connected: !query.absent,
    otherWallet: false,
    stage: query.stage,
    received: { busy: false, report: query.as === "business" ? { added: 2, duplicates: 1, repeats: 1, ignored: 1, refusedNames: 0, forged: 0, deferred: 0, noKey: 0 } : null, failed: false },
    apply: no,
    retry: no,
    giveUp: no,
    checkApplications: async () => {},
  };
  return { model, posting: byIndex(query.posting) };
}

/** The sample's pages, as a screenshot run's own pages use them: one posting, or "Your applications". */
export function SampleApplyRoute({ view }: { view: "posting" | "applications" }) {
  const [state, setState] = useState<{ query: SampleQuery; model: ApplyModel; posting: ChainPosting } | null>(null);
  useEffect(() => {
    const query = readQuery();
    void loadSample(query).then((r) => setState({ query, ...r }));
  }, []);
  const as = state?.query.as ?? "worker";
  let body: ReactNode = null;
  if (state) {
    body =
      view === "applications" ? (
        <ApplicationsBody />
      ) : (
        <JobsPage>
          <SampleMark model={state.model} />
          <PostingDetail posting={state.posting} signedIn applyOpen />
        </JobsPage>
      );
  }
  return (
    <AccountContextProvider value={sampleAccount(as)}>
      <AppShell place="inside">{state ? <ApplyModelProvider value={state.model}>{body}</ApplyModelProvider> : null}</AppShell>
    </AccountContextProvider>
  );
}
