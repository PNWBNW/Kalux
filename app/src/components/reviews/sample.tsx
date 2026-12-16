"use client";

// SAMPLE-FIXTURE-OFFERS. A fixture for screenshots only: sample job offers on the messages sample's
// conversations, every state the pages draw, kept in memory. Imported by no route of the app (a
// test checks it); a screenshot run adds its own page that uses SampleOffersRoute, then removes it.
//
//   ?side=business   the business's side (offers sent); otherwise a customer's (offers received)
//   ?programs=absent the programs as they are on the real build today
//   ?them=business   the offer form for a business's account (business to business); otherwise a person's

import type { AccountKind, Jobs, LocalId, OfferedJob, ReceivedJob, WrittenReview } from "@kalux/core";
import { PARTNER_APPS, type Terms, acceptByFor, decodeTerms, encodeTerms } from "@kalux/core";
import { fromBase64Url, handoffExportText, sealHandoffExport, toBase64Url } from "@kalux/crypto";
import { type ReactNode, Suspense, useEffect, useState } from "react";
import type { OfferSend, Sends } from "../../reviews/kept";
import type { ReviewsPageRead, ShownReview } from "../../reviews/profile";
import type { AuthorSend, ReplySend } from "../../reviews/review_sends";
import type { FoundOffer } from "../../reviews/service";
import type { ReviewStore } from "../../reviews/writing";
import { AppShell } from "../app/AppShell";
import { DIRECTORY } from "../directory/copy";
import { ThreadView } from "../messages/MessagesPages";
import { SampleMessages, buildBook } from "../messages/sample";
import { OFFERS } from "./copy";
import { EMPTY_FORM_STATE, type ExportShown, type OfferFormState, type OffersModel, OffersModelProvider, type Party } from "./model";
import { OffersPage } from "./OfferPanel";
import { ProfileReviewsView } from "./ProfileReviews";
import { type ReviewsModel, ReviewsModelProvider } from "./review_model";
import { ReviewsPage } from "./ReviewsPage";

const HEIGHT = 2_000_000;
const ACCEPT_BY = acceptByFor(HEIGHT - 2 * 28_800, 14) ?? 28_800 * 70;
const PASSED = acceptByFor(HEIGHT - 20 * 28_800, 7) ?? 28_800 * 69;
const B64 = (n: number, fill: number) => btoa(String.fromCharCode(...new Array(n).fill(fill))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const lid = (n: number) => n.toString(16).padStart(32, "0") as LocalId;
const ADDRESS = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
/** This sample account's own address. */
const ME = "aleo1qnr4dkkvkgfqph0vzc3y6z2eu975wnpz2925ntjccd5cfqxtyu8s7pyjh9";

/** Sample terms of a job, as core writes them, for the offers kept. */
function sampleTerms(fill: number): string {
  const salt = new Uint8Array(32).fill(fill);
  const bytes = encodeTerms({ kind: 1, salt, title: "Sample job", employmentType: 1, payType: 1, currency: 1, rate: 3000, payFrequency: 2, startDate: { year: 2027, month: 1, day: 4 }, minutesAWeek: 0, weekStart: 1, workDays: 0, letter: "" });
  if (!bytes.ok) throw new Error("the sample terms do not write");
  return toBase64Url(bytes.value);
}

/** Sample terms as a received offer draws them, read back through core's strict reader. */
function readTerms(t: Terms): Terms {
  const bytes = encodeTerms(t);
  if (!bytes.ok) throw new Error("the sample terms do not write");
  const read = decodeTerms(bytes.value);
  if (!read.ok) throw new Error("the sample terms do not read");
  return read.value;
}

const salt = (n: number) => new Uint8Array(32).fill(n);
const JOB_TERMS: Terms = readTerms({
  kind: 1,
  salt: salt(41),
  title: "Sample: weekend kitchen help",
  employmentType: 2,
  payType: 1,
  currency: 1,
  rate: 2_250,
  payFrequency: 2,
  startDate: { year: 2027, month: 3, day: 1 },
  minutesAWeek: 16 * 60,
  weekStart: 1,
  workDays: 0b1100000,
  letter: "Sample letter. Saturdays and Sundays, eight hours each. We would be glad to have you.",
});
const CUSTOMER_TERMS: Terms = readTerms({
  kind: 2,
  salt: salt(43),
  title: "Sample: paint the back fence",
  scope: "Sample scope. Two coats on forty feet of fence, paint included.",
  priceType: 1,
  currency: 1,
  amount: 60_000,
  startDate: null,
  endDate: null,
  closes: 1,
  warrantyDays: 0,
  letter: "",
});
const BUSINESS_TERMS: Terms = readTerms({
  kind: 3,
  salt: salt(42),
  title: "Sample: roof repair subcontract",
  relationship: 1,
  provider: 2,
  scope: "Sample scope. Replace damaged shingles on two roofs, haul the old ones away.",
  priceType: 1,
  currency: 1,
  amount: 480_000,
  startDate: { year: 2027, month: 4, day: 12 },
  endDate: null,
  netDays: 30,
  letter: "",
});

function parties(): Party[] {
  const book = buildBook();
  return [...book.conversations.values()].map((c) => ({ name: c.them.name, account: c.them.address, id: c.id }));
}

/** The connected conversation of the messages sample with a business: the one the offers sit in. */
function firstConnected(): LocalId {
  const book = buildBook();
  const c = [...book.conversations.values()].find((x) => x.hello.status === "connected");
  return c ? c.id : lid(1);
}

function store(conversationId: LocalId): { jobs: Jobs; sends: Sends } {
  const offered = (ref: number, days: 7 | 14 | 30, extra: Partial<OfferedJob> = {}): OfferedJob => ({
    ref: lid(900 + ref),
    conversationId,
    customer: ADDRESS,
    nonce: B64(31, ref),
    about: B64(32, ref),
    kind: 1,
    partner: 0,
    terms: sampleTerms(ref),
    days,
    acceptBy: ACCEPT_BY,
    earlier: [],
    offerId: null,
    job: null,
    accepted: false,
    onward: null,
    handoff: null,
    at: 1_800_000_000_000,
    ...extra,
  });
  const failed: OfferSend = { ref: lid(902), stage: "offer", message: null, status: "failed", problem: "declined", mayHaveLanded: false, lastTry: null, txIds: [] };
  const unsure: OfferSend = { ref: lid(903), stage: "offer", message: null, status: "failed", problem: "uncertain", mayHaveLanded: true, lastTry: { at: 1_800_000_000_000, transactionId: null }, txIds: [] };
  const received: ReceivedJob = { job: "1234567890123456789", conversationId, business: ADDRESS, about: B64(32, 7), acceptBy: PASSED, stage: "accepted", kind: 1, partner: 1, terms: sampleTerms(7), slip: null, onward: null, handoff: "97", at: 1_800_000_000_000 };
  const OTHER = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
  return {
    jobs: {
      v: 2,
      offered: [
        offered(1, 14, { job: "987654321", accepted: true, offerId: "41", onward: OTHER, handoff: "77", partner: 1 }),
        offered(6, 14, { job: "987654326", accepted: true, offerId: "46", onward: ADDRESS, handoff: "86", partner: 1 }),
        offered(2, 7),
        offered(3, 30),
        offered(4, 14, { offerId: "44" }),
        offered(5, 30, { offerId: "45" }),
      ],
      received: [received],
    },
    sends: { v: 1, offers: [failed, unsure], accepts: [], extends: [{ ref: lid(905), acceptBy: ACCEPT_BY + 28_800 * 10, status: "failed", problem: "declined", mayHaveLanded: false, lastTry: null, txIds: [] }] },
  };
}

function found(conversationId: LocalId, other: LocalId, kind: AccountKind): FoundOffer[] {
  const f = (n: number, state: FoundOffer["state"], acceptBy: number, at = conversationId, extra: Partial<FoundOffer> = {}): FoundOffer => ({
    offerId: String(5000 + n),
    conversationId: at,
    account: ADDRESS,
    acceptBy,
    about: B64(32, n),
    state,
    kind: 1,
    partner: 0,
    terms: null,
    termsBytes: null,
    extended: false,
    copies: 1,
    record: null,
    slip: null,
    ...extra,
  });
  const open =
    kind === "business"
      ? f(1, "open", ACCEPT_BY, conversationId, { kind: 3, partner: 1, terms: BUSINESS_TERMS, extended: true })
      : f(1, "open", ACCEPT_BY, conversationId, { kind: 1, partner: 1, terms: JOB_TERMS });
  return [
    open,
    f(6, "open", ACCEPT_BY, conversationId, { kind: kind === "business" ? 3 : 2, partner: 0, terms: kind === "business" ? BUSINESS_TERMS : CUSTOMER_TERMS }),
    f(7, "second_copy", ACCEPT_BY),
    f(8, "partner_gone", ACCEPT_BY, other),
    f(9, "no_terms", ACCEPT_BY, other),
    f(2, "past_accept_by", PASSED, other),
    f(3, "not_this_business", ACCEPT_BY, other),
  ];
}

/** The sample's offer accepted twice: two hand-off records with one offer id (HANDOFF.md, part 7). */
const TWICE_REF = lid(906);

/**
 * A sample export: the sample terms sealed for a sample hand-off value, with a code drawn now, as
 * the real export makes one. The offer accepted twice first lists its two hand-offs. Kept nowhere.
 */
async function sampleExport(ref: LocalId | null, chosen: string | undefined): Promise<ExportShown> {
  if (ref === TWICE_REF && chosen === undefined) {
    return { ok: false, choices: [{ handoff: "86", onward: ADDRESS }, { handoff: "88", onward: "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px" }], line: null };
  }
  const words = fromBase64Url(sampleTerms(7));
  if (!words) return { ok: false, choices: null, line: "Sample: nothing was made." };
  const { file, code } = await sealHandoffExport(BigInt(chosen ?? "97"), words);
  return { ok: true, file, text: handoffExportText(file), code, partner: 1, twice: ref === TWICE_REF };
}

/** The offers model on fixed data. Every action answers that this is a sample, and nothing is sent. */
export function SampleOffers({ children }: { children: ReactNode }) {
  const [kind, setKind] = useState<AccountKind>("person");
  const [absent, setAbsent] = useState(false);
  const [them, setThem] = useState<AccountKind>("person");
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get("side") === "business") setKind("business");
    setAbsent(query.get("programs") === "absent");
    if (query.get("them") === "business") setThem("business");
  }, []);
  const id = firstConnected();
  const all = parties();
  const other = all.find((p) => p.id !== id)?.id ?? id;
  const no = async () => ({ ok: false, line: "Sample: nothing was sent." });
  const [form, setForm] = useState<OfferFormState>(EMPTY_FORM_STATE);
  // The partner list as a read on chain would give it: every partner of core's table active. With the programs absent the
  // list is not read, as on the real build today.
  const prepare = async () =>
    setForm(
      absent
        ? { reading: false, partners: null, theirKind: null, line: OFFERS.form.partnersNotLive }
        : { reading: false, partners: PARTNER_APPS.map((a) => ({ ...a, status: "active" as const })), theirKind: them, line: null },
    );
  const model: OffersModel = {
    sample: true,
    live: !absent,
    kind,
    address: ME,
    connected: !absent,
    otherWallet: false,
    stage: "idle",
    store: store(id),
    problem: null,
    height: HEIGHT,
    found: { busy: false, offers: found(id, other, kind), ignored: 1, line: null, words: [{ conversationId: other, messageId: "sample-words" }] },
    checking: false,
    twice: [lid(904)],
    parties: all,
    retry: no,
    giveUp: no,
    checkSent: no,
    find: async () => {},
    accept: no,
    giveUpAccept: no,
    extend: no,
    retryExtend: no,
    giveUpExtend: no,
    exportHandoff: (target, chosen) => sampleExport(target.side === "business" ? target.ref : null, chosen),
    form,
    prepare,
    send: no,
  };
  return <OffersModelProvider value={model}>{children}</OffersModelProvider>;
}

/** The two views on the sample, as a screenshot run's own pages use them. */
export function SampleOffersRoute({ view }: { view: "page" | "thread" }) {
  return (
    <SampleMessages>
      <SampleOffers>
        <AppShell place="inside">
          {view === "page" ? (
            <OffersPage />
          ) : (
            <Suspense fallback={null}>
              <ThreadView id={firstConnected()} />
            </Suspense>
          )}
        </AppShell>
      </SampleOffers>
    </SampleMessages>
  );
}

// ---- SAMPLE-FIXTURE-REVIEWS -----------------------------------------------------------------------
// Sample reviews for screenshots only, on the same terms as the offers above: every state the
// "Reviews" page and a profile's reviews draw, kept in memory. A screenshot run adds its own pages
// that use SampleReviewsRoute, then removes them.
//
//   ?side=business   the business's side (reviews of it, replies); otherwise a customer's
//   ?programs=absent the programs as they are on the real build today
//   ?moved=1         (the profile) the name was held by another account before

const R_HEIGHT = 12_000_000;
const R_OPEN = acceptByFor(R_HEIGHT - 40 * 28_800, 14) ?? 28_800 * 400;
const R_CLOSED = acceptByFor(R_HEIGHT - 380 * 28_800, 7) ?? 28_800 * 30;
const RB64 = (n: number) => btoa(String.fromCharCode(...new Array(32).fill(n))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const R_ACCOUNT = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const R_AT = 1_800_000_000_000;
const R_NO = "Sample: nothing was sent.";

function reviewParties(): Party[] {
  const book = buildBook();
  return [...book.conversations.values()].map((c) => ({ name: c.them.name, account: c.them.address, id: c.id }));
}

function customerStore(ids: readonly LocalId[]): ReviewStore {
  const at = (i: number) => ids[i % ids.length] as LocalId;
  const job = (n: number, conversation: number, acceptBy = R_OPEN): ReceivedJob => {
    return { job: String(70_000 + n), conversationId: at(conversation), business: R_ACCOUNT, about: RB64(n), acceptBy, stage: "accepted", kind: null, partner: null, terms: null, slip: null, onward: null, handoff: null, at: R_AT };
  };
  const written = (n: number, extra: Partial<WrittenReview>): WrittenReview => {
    return { job: String(70_000 + n), business: R_ACCOUNT, acceptBy: R_OPEN, stars: 5, tags: 0b110001, words: "", revision: 0, withdrawn: false, onChain: true, at: R_AT, ...extra };
  };
  const posted = written(2, { stars: 5, tags: 0b110001, words: "They came the day they said, fixed the leak over the porch, and showed me what had failed." });
  const before = written(3, { stars: 2, tags: 0b100, words: "Slow to start." });
  const revising = written(3, { stars: 4, tags: 0b1100, words: "Slow to start, but the second visit sorted it out and the price was what they quoted.", revision: 1, onChain: false });
  const withdrawn = written(4, { stars: 0, tags: 0, words: "", withdrawn: true });
  const unsure: AuthorSend = { job: String(70_003), change: "revise", status: "failed", problem: "uncertain", mayHaveLanded: true, lastTry: { at: R_AT, transactionId: null }, landBy: null, txIds: [], prior: before };
  return {
    jobs: { v: 2, offered: [], received: [job(1, 0), job(2, 0), job(3, 1), job(4, 1), job(5, 0, R_CLOSED)] },
    reviews: { v: 1, written: [posted, revising, withdrawn], replies: [] },
    sends: { v: 1, authored: [unsure], replies: [] },
  };
}

const shown = (n: number, extra: Partial<ShownReview>): ShownReview => ({
  job: String(80_000 + n),
  stars: 5,
  tags: [],
  words: "",
  reviewedAt: R_HEIGHT - n * 9_000,
  updatedAt: R_HEIGHT - n * 9_000,
  revised: false,
  revision: 0,
  reply: null,
  replyUnread: false,
  ...extra,
});

/** One page of reviews of a business: shown ones, a gap, two left out. */
export function samplePage(moved: boolean, next: number | null = null): ReviewsPageRead {
  return {
    account: R_ACCOUNT,
    moved,
    total: 7,
    leftOut: 2,
    next,
    entries: [
      { kind: "review", index: 6, review: shown(1, { stars: 5, tags: ["on-time", "good-work", "would-hire-again"], words: "Clear quote, on time, and they left the yard tidier than they found it." }) },
      {
        kind: "review",
        index: 5,
        review: shown(2, {
          stars: 4,
          tags: ["fair-price"],
          words: "Good work on the gutters. It took two visits.",
          reply: { words: "Thank you. The second visit was for a part we had to order; we should have said so sooner.", repliedAt: R_HEIGHT - 12_000, revision: 0 },
        }),
      },
      { kind: "gap", index: 4 },
      { kind: "review", index: 3, review: shown(4, { stars: 3, tags: ["clear-communication"], words: "", revised: true, revision: 1, updatedAt: R_HEIGHT - 30_000 }) },
      { kind: "review", index: 2, review: shown(5, { stars: 4, words: "Did what was asked.", replyUnread: true }) },
    ],
  };
}

function businessStore(): ReviewStore {
  const reply: ReplySend = { job: String(80_004), revision: 1, status: "failed", problem: "declined", mayHaveLanded: false, lastTry: null, txIds: [] };
  return {
    jobs: { v: 2, offered: [], received: [] },
    reviews: { v: 1, written: [], replies: [{ job: String(80_004), revision: 1, words: "Thanks for coming back to us.", onChain: false, at: R_AT }] },
    sends: { v: 1, authored: [], replies: [reply] },
  };
}

function useReviewQuery(): { forFirm: boolean; absent: boolean; moved: boolean } {
  const [q, setQ] = useState({ forFirm: false, absent: false, moved: false });
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    setQ({ forFirm: query.get("side") === "business", absent: query.get("programs") === "absent", moved: query.get("moved") === "1" });
  }, []);
  return q;
}

/** The reviews model on fixed data. Every action answers that this is a sample, and nothing is sent. */
export function SampleReviews({ children }: { children: ReactNode }) {
  const q = useReviewQuery();
  const all = reviewParties();
  const kind: AccountKind = q.forFirm ? "business" : "person";
  const no = async () => ({ ok: false, line: R_NO });
  const model: ReviewsModel = {
    sample: true,
    live: !q.absent,
    kind,
    connected: !q.absent,
    otherWallet: false,
    stage: "idle",
    store: q.forFirm ? businessStore() : customerStore(all.map((p) => p.id)),
    problem: null,
    height: R_HEIGHT,
    parties: all,
    own: q.absent ? { phase: "not_live", pages: [] } : { phase: "read", pages: [samplePage(false, 1)] },
    moreOwn: async () => {},
    write: no,
    revise: no,
    withdraw: no,
    retry: no,
    giveUp: no,
    reply: no,
    retryReply: no,
    giveUpReply: no,
    check: no,
  };
  return <ReviewsModelProvider value={model}>{children}</ReviewsModelProvider>;
}

function SampleProfile() {
  const q = useReviewQuery();
  return (
    <div className="page py-8 lg:py-12">
      <h1 className="text-step-4 font-extrabold">{DIRECTORY.profile.heading("cedar-roofing")}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{DIRECTORY.profile.lead}</p>
      <ProfileReviewsView sample phase={q.absent ? "not_live" : "read"} pages={q.absent ? [] : [samplePage(q.moved, 1)]} height={R_HEIGHT} busy={false} onMore={() => {}} onRetry={() => {}} />
    </div>
  );
}

/** The two views on the sample, as a screenshot run's own pages use them. */
export function SampleReviewsRoute({ view }: { view: "page" | "profile" }) {
  return (
    <SampleMessages>
      <SampleReviews>
        <AppShell place="inside">{view === "page" ? <ReviewsPage /> : <SampleProfile />}</AppShell>
      </SampleReviews>
    </SampleMessages>
  );
}
