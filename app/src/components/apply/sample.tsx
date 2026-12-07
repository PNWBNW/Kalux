"use client";

// SAMPLE-FIXTURE-APPLY. A fixture for screenshots only: a person's applications and a business's
// received ones, in every state the pages show, on made-up postings, with no vault, no explorer
// and no Shield behind them. No route of the app imports this file (a test checks it), so the real
// build leaves it out; a screenshot run adds pages of its own that do, builds, and removes them.
// Every page it fills carries the Sample label, and none of its buttons sends anything.

import { type ChainPosting, nameKey } from "@kalux/chain";
import {
  type Conversation,
  type LocalId,
  type Message,
  type MessageId,
  type MyPosting,
  type Name,
  type ApplicantList,
  admitAndStart,
  emptyApplicantList,
  emptyKeys,
  isMessageId,
  makeMessage,
  parseLocalId,
  parseName,
  parsePostingId,
  type PostingFacts,
  type CredentialFacts,
  type CredentialChainView,
  type OpenedCredential,
  credentialOpening,
  holderLock,
  judgeCredential,
  parseCredentialOpening,
  prepareCredential,
  presentCredential,
  presentationText,
  validateCredentialFacts,
  recordApplicationSent,
  startApplication,
  validateResume,
} from "@kalux/core";
import { HYBRID_ALG, type JsonObject, concatBytes, fromHex, generateKeyPair, hybridOffer } from "@kalux/crypto";
import type { UseWriteStage } from "@kalux/wallet";
import { type ReactNode, useEffect, useState } from "react";
import { type Book, EMPTY_BOOK, putConversation } from "../../messages/book";
import { EMPTY_APPLYING, type Applying, type ApplyingEntry, withEntry, withTitle } from "../../apply/applying";
import type { PageData } from "../../apply/service";
import type { CredentialPick, KeptToAttach } from "../../apply/credentials";
import { receivedOn } from "../../apply/view";
import { type ReaderOutcome, checkPresentationText, readerWords } from "../../credentials/reader";
import { EMPTY_KEPT, type Kept, editKept, showKept } from "../../resume/service";
import { AppShell } from "../app/AppShell";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { PostingBody, PostingDetail } from "../jobs/PostingPage";
import { JobsPage } from "../jobs/parts";
import { ApplicationsBody } from "./ApplicationsPage";
import { SampleMark } from "./ApplyParts";
import { defaultPlaces } from "./AttachCredentials";
import { type ApplyModel, ApplyModelProvider, type Presented } from "./model";

const CEDAR = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const HARBOR = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const VALLEY = "aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6";
const CLINIC = "aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e";
const WORKER = "aleo1qnr4dkkvkgfqph0vzc3y6z2eu975wnpz2925ntjccd5cfqxtyu8s7pyjh9";
/** P-256's base point, compressed: a valid hiring key that opens nothing anyone holds. */
const HIRING_KEY = fromHex("036b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296") as Uint8Array;
/** The whole sample hiring key: the P-256 key above and the ML-KEM-768 key of a fixed sample seed. */
const HIRING_OFFER = hybridOffer(HIRING_KEY, new Uint8Array(64).fill(0x5a));
/**
 * A sample ML-KEM-1024 hiring key, as kalux_jobs_v1 takes it: alg 2, the P-256 key above and 1,568
 * filler bytes. This app reads such a posting and does not seal to it, so no real key is needed.
 */
const HIRING_OFFER_1024 = concatBytes(new Uint8Array([HYBRID_ALG.P256_ML_KEM_1024]), HIRING_KEY, new Uint8Array(1_568).fill(0x5a));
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
export const SAMPLE_PICK = { form: 1, interview: 2, sent: 3, failed: 4, unsure: 5, own: 1, ownNoKey: 6, closed: 7, mlKem1024: 8 } as const;

const hourly = (lo: number, hi: number) => ({ type: "hourly", currency: "usd", minCents: lo * 100, maxCents: hi * 100 }) as const;

const POSTINGS: Readonly<Record<number, readonly [business: string, poster: string, title: string, location: string, facts: PostingFacts, stored: "open" | "closed"]>> = {
  1: ["sample-cedar-roofing", CEDAR, "Carpenter for decks and stairs", "Bend, Oregon", { fieldOfWork: "carpentry", jobKind: "full-time", placeType: "on-site", pay: hourly(29, 37) }, "open"],
  2: ["sample-harbor-cafe", HARBOR, "Line cook, breakfast shift", "Astoria, Oregon", { fieldOfWork: "food-service", jobKind: "part-time", placeType: "on-site", pay: hourly(19, 22) }, "open"],
  3: ["sample-valley-farms", VALLEY, "Harvest crew, apples and pears", "Hood River, Oregon", { fieldOfWork: "farming", jobKind: "seasonal", placeType: "on-site", pay: hourly(18, 22) }, "open"],
  4: ["sample-north-clinic", CLINIC, "Childcare worker for staff families", "Tacoma, Washington", { fieldOfWork: "childcare", jobKind: "full-time", placeType: "on-site", pay: hourly(21, 25) }, "open"],
  5: ["sample-harbor-cafe", HARBOR, "Bakery assistant, early mornings", "Astoria, Oregon", { fieldOfWork: "catering", jobKind: "part-time", placeType: "on-site", pay: hourly(19, 21) }, "open"],
  6: ["sample-cedar-roofing", CEDAR, "Site cleanup crew", "Bend, Oregon", { fieldOfWork: "general-construction", jobKind: "temporary", placeType: "on-site", pay: hourly(20, 22) }, "open"],
  7: ["sample-valley-farms", VALLEY, "Tractor driver", "The Dalles, Oregon", { fieldOfWork: "farming", jobKind: "seasonal", placeType: "on-site", pay: hourly(21, 25) }, "closed"],
  8: ["sample-north-clinic", CLINIC, "Records clerk", "Tacoma, Washington", { fieldOfWork: "health-care", jobKind: "part-time", placeType: "hybrid", pay: hourly(22, 26) }, "open"],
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
    hiringOffer: n === SAMPLE_PICK.mlKem1024 ? HIRING_OFFER_1024 : HIRING_OFFER,
    hiringAlg: n === SAMPLE_PICK.mlKem1024 ? HYBRID_ALG.P256_ML_KEM_1024 : HYBRID_ALG.P256_ML_KEM_768,
    postedAt,
    updatedAt: postedAt,
    expiresAt: postedAt + 30 * DAY,
    stored,
    status: stored,
    height: HEIGHT,
    businessName: "held",
  };
}

const RESUME_FACTS: readonly unknown[] = [
  { kind: "headline", fields: { text: "Sample: carpenter with six years on decks, stairs and trim." } },
  { kind: "experience", fields: { role: "Carpenter", employer: "Sample Pine Builders", place: "Redmond, Oregon", from: "2020-04", summary: "Decks, stairs and finish trim on new homes." } },
  { kind: "experience", fields: { role: "Framing helper", employer: "Sample Ridge Homes", place: "Bend, Oregon", from: "2018-06", to: "2020-03" } },
  { kind: "education", fields: { course: "Carpentry, first year", school: "Sample Valley College", year: "2018" } },
  { kind: "licence", fields: { name: "Forklift operator", issuer: "Sample Safety Council", expires: "2027-05" } },
  { kind: "skill", fields: { name: "Finish carpentry" } },
  { kind: "language", fields: { name: "Spanish", level: "conversational" } },
  { kind: "availability", fields: { job_kind: "full-time", from: "2027-01" } },
];

/** Many long facts, more than one signed record holds: the "too long" case. */
const LONG_FACTS: readonly unknown[] = Array.from({ length: 24 }, (_, i) => ({
  kind: "experience",
  fields: { role: `Sample role ${i + 1}`, employer: `Sample Company ${i + 1}`, place: "Bend, Oregon", from: "2015-01", to: "2016-01", summary: "Sample: framing, decks and stairs on new homes, and repairs on older ones." },
}));

/** A sample resume under a made-up seed and places, so its root is the same on every run. */
function sampleKept(facts: readonly unknown[], seedByte: number): Kept {
  const r = validateResume({ facts });
  if (!r.ok) throw new Error("sample: resume");
  const seed = Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + seedByte) & 0xff);
  const places = Array.from({ length: r.value.facts.length }, (_, i) => (i * 23 + seedByte) % 64);
  return { facts: r.value.facts, commitment: { seed, places } };
}

/** The facts at `chosen` shown from `kept`, as an application carries them; `tamper` swaps one fact's words for another's. */
function sampleDisclosure(kept: Kept, chosen: readonly number[], tamper = false): Record<string, unknown> {
  const shown = showKept(kept, chosen);
  if (!shown.ok) throw new Error("sample: disclosure");
  const d = JSON.parse(shown.value.text) as { facts: { fact: string }[] };
  if (!tamper) return d;
  return { ...d, facts: d.facts.map((f, i) => (i === 1 ? { ...f, fact: (d.facts[0] as { fact: string }).fact } : f)) };
}

// ---- Credentials ------------------------------------------------------------------------------------

/** Another sample account, for a credential issued to someone else. */
const OTHER = "aleo1duqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqnpuhcg";
const bytes = (start: number) => Uint8Array.from({ length: 32 }, (_, i) => (start + i) & 0xff);

/** A credential made with core's own functions, as the issuing business's app and the worker's would. */
function credential(issuer: string, issuerName: string, raw: unknown, n: number, subject = WORKER): OpenedCredential {
  const facts = must(validateCredentialFacts(raw) as { ok: true; value: CredentialFacts } | { ok: false; reason: unknown });
  const secret = bytes(n);
  const lock = must(holderLock(secret));
  const made = must(prepareCredential({ issuer, issuerName, subject, lock, facts, seed: bytes(100 + n) }));
  return must(parseCredentialOpening(credentialOpening({ ...made, secret })));
}

const CRED = {
  harvest: credential(VALLEY, "sample-valley-farms", {
    kind: "employment",
    expires: "",
    fields: {
      role: "Sample: harvest crew lead",
      from: "2023-08",
      to: "2025-10",
      place: "Hood River, Oregon",
      hours: "seasonal",
      summary:
        "Sample: led a crew of six through two apple and pear harvests. Trained new pickers on ladders and bins, kept the crew's hours, and was on time every day. Careful with the fruit and with people. We would hire again.",
    },
  }, 1),
  deck: credential(HARBOR, "sample-harbor-cafe", { kind: "contract", expires: "", fields: { work: "Sample: rebuilt the back deck and its stairs", from: "2025-05", to: "2025-06", place: "Astoria, Oregon", summary: "" } }, 2),
  stairs: credential(CLINIC, "sample-north-clinic", { kind: "skill", expires: "2028-06", fields: { skill: "Sample: stair building", level: "proficient", summary: "" } }, 3),
  forklift: credential(VALLEY, "sample-valley-farms", { kind: "licence", expires: "2026-06", fields: { name: "Sample: forklift operator", number: "", issued: "2024-06", summary: "" } }, 4),
  trim: credential(HARBOR, "sample-harbor-cafe", { kind: "skill", expires: "", fields: { skill: "Sample: finish trim", level: "competent", summary: "" } }, 5),
  someoneElse: credential(CLINIC, "sample-north-clinic", { kind: "employment", expires: "", fields: { role: "Sample: night porter", from: "2022-01", to: "", place: "Tacoma, Washington", hours: "part-time", summary: "" } }, 6, OTHER),
} as const;

/** What the sample's chain says of each credential: its standing, by its id. */
const STANDING: ReadonlyMap<bigint, { status: number; issuedAt: number; changedAt: number }> = new Map([
  [CRED.harvest.id, { status: 1, issuedAt: HEIGHT - 40 * DAY, changedAt: HEIGHT - 40 * DAY }],
  [CRED.deck.id, { status: 1, issuedAt: HEIGHT - 20 * DAY, changedAt: HEIGHT - 20 * DAY }],
  [CRED.stairs.id, { status: 2, issuedAt: HEIGHT - 90 * DAY, changedAt: HEIGHT - 5 * DAY }],
  [CRED.forklift.id, { status: 1, issuedAt: HEIGHT - 120 * DAY, changedAt: HEIGHT - 120 * DAY }],
  [CRED.trim.id, { status: 1, issuedAt: HEIGHT - 10 * DAY, changedAt: HEIGHT - 10 * DAY }],
  [CRED.someoneElse.id, { status: 1, issuedAt: HEIGHT - 60 * DAY, changedAt: HEIGHT - 60 * DAY }],
]);

/** The credentials the sample worker keeps, newest first. */
const KEPT_CREDENTIALS: readonly OpenedCredential[] = [CRED.harvest, CRED.deck, CRED.stairs, CRED.forklift, CRED.trim];
const keptRef = (i: number) => lid(60 + i);
const sampleCredentials: KeptToAttach[] = KEPT_CREDENTIALS.map((o, i) => ({ ref: keptRef(i), kind: o.facts.kind, issuer: o.issuer, issuerName: o.issuerName, facts: o.facts, keptAt: T0 - i * 86_400_000 }));

/** A presentation as an application's body carries it. */
const shownAs = (o: OpenedCredential, chosen: readonly number[], bind = true): JsonObject => JSON.parse(presentationText(must(presentCredential(o, chosen, bind)))) as JsonObject;

/** The sample's picks made into presentations, from memory, as the vault's would be. */
async function samplePresent(picks: readonly CredentialPick[]): Promise<Presented> {
  const out: JsonObject[] = [];
  for (const p of picks) {
    const i = sampleCredentials.findIndex((k) => k.ref === p.ref);
    const o = KEPT_CREDENTIALS[i];
    if (!o) return { ok: false, reason: "credential_changed" };
    if (p.chosen.length === 0) return { ok: false, reason: "credential_empty" };
    out.push(shownAs(o, p.chosen));
  }
  return { ok: true, credentials: out };
}

/** The reader's check of each credential over the sample's chain: core's two steps, the words a reader sees. */
function sampleCheck(list: readonly JsonObject[], sender: string | null, absent: boolean): ReaderOutcome[] {
  return list.map((c) => {
    const first = checkPresentationText(JSON.stringify(c));
    if (!first.ok) return { state: "refused", reason: first.reason };
    if (absent) return { state: "unknown", reason: "not_live" };
    const key = nameKey(first.value.issuerName);
    if (!key.ok) return { state: "unknown", reason: "unreadable" };
    const owner = [VALLEY, HARBOR, CLINIC, CEDAR].find((a) => a === first.value.issuer) ?? null;
    const s = STANDING.get(first.value.id);
    const view: CredentialChainView = {
      entry: s ? { issuerKey: key.value, ...s } : null,
      issuerNameKey: key.value,
      nameOwner: owner,
      releasedBy: null,
      reserved: false,
      reservedFor: null,
      subjectIsBusiness: first.value.subject === null ? null : false,
      admin: "",
    };
    const judged = judgeCredential(first.value, view, { where: "application", sender, today: "2026-12", known: [] });
    return judged.ok ? { state: "checked", report: judged.value, words: readerWords(judged.value) } : { state: "refused", reason: judged.reason };
  });
}

/** Picks of the sample's kept credentials, by their place in the list, with the fields given (or every filled field but the summary). */
export function samplePicks(...at: readonly (number | readonly [number, readonly number[]])[]): CredentialPick[] {
  return at.map((a) => {
    const [i, chosen] = typeof a === "number" ? [a, null] : a;
    const k = sampleCredentials[i]!;
    return { ref: k.ref, chosen: [...(chosen ?? defaultPlaces(k))] };
  });
}

/** The form's preset for picks: the presentations and the business's check of them, as the page would make them. */
export async function samplePreset(picks: readonly CredentialPick[], absent = false): Promise<{ presented: Presented; outcomes: readonly ReaderOutcome[] | null }> {
  const presented = await samplePresent(picks);
  return { presented, outcomes: presented.ok ? sampleCheck(presented.credentials, WORKER, absent) : null };
}

const application = (n: number, postingId: ChainPosting["key"]["id"], name: string, note: string, disclosure: Record<string, unknown> | null, credentials: readonly JsonObject[] = []) =>
  must(makeMessage(mid(n), "application", { postingId, name: nm(name), note, disclosure, ...(credentials.length > 0 ? { credentials: [...credentials] } : {}) })) as Message<"application">;

function sent(n: number, p: ChainPosting, state: "sent" | "interview"): Conversation {
  let c = must(startApplication(lid(n), p.key.id, { name: nm(p.business), address: p.key.poster }));
  c = must(recordApplicationSent(c, application(n, p.key.id, "sample-ana", "", null), { mySide: "low", pairKeyRef: lid(n) }, T0 + n * 60_000));
  return c.application ? { ...c, application: { ...c.application, state } } : c;
}

function pending(n: number, p: ChainPosting, status: ApplyingEntry["status"], problem: ApplyingEntry["problem"]): ApplyingEntry {
  return {
    conversationId: lid(n),
    postingId: p.key.id,
    poster: p.key.poster,
    business: nm(p.business),
    message: application(n, p.key.id, "sample-ana", "Sample note.", null),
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
function workerData(byIndex: (i: number) => ChainPosting, resume: SampleQuery["resume"]): PageData {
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
  const kept = resume === "none" ? EMPTY_KEPT : resume === "long" ? sampleKept(LONG_FACTS, 5) : sampleKept(RESUME_FACTS, 11);
  return { book, applying, applications: { v: 1, entries, markers: [] }, postings: [], lists: {}, resume: kept, credentials: sampleCredentials };
}

/** The business's side: six applications on one posting (one a second under the same name, so two from one resume under one name; two from another resume under two names; one with facts changed; one with none), and a posting whose key is not in this account. */
async function businessData(byIndex: (i: number) => ChainPosting): Promise<PageData> {
  const own = byIndex(SAMPLE_PICK.own);
  const noKey = byIndex(SAMPLE_PICK.ownNoKey);
  let book: Book = { ...EMPTY_BOOK, keys: { ...emptyKeys(), hiring: { [own.key.id]: { publicKey: "AQ", scalar: "AQ" } } } };
  let list: ApplicantList = emptyApplicantList(own.key.id);
  const ana = sampleKept(RESUME_FACTS, 11);
  const jon = sampleKept([RESUME_FACTS[5], { kind: "skill", fields: { name: "Sample: stair building" } }], 29);
  // Credentials: two checked against the sender (one replaced by its issuer), one past its expiry,
  // one issued to another account and one not tied to any: those two are set apart.
  const people: readonly [string, string, Record<string, unknown> | null, readonly JsonObject[]][] = [
    ["sample-ana", "Sample: I can start next Monday and have my own tools.", sampleDisclosure(ana, [1, 2, 4, 5]), [shownAs(CRED.harvest, [1, 2, 3, 4, 5]), shownAs(CRED.stairs, [1, 2])]],
    ["sample-jon-b", "", sampleDisclosure(jon, [0, 1]), [shownAs(CRED.deck, [1, 2, 3], false)]],
    ["sample-lee-m", "Sample: weekends only until June, then full time.", sampleDisclosure(jon, [0, 1], true), [shownAs(CRED.someoneElse, [1, 2])]],
    ["sample-ana", "Sample: a second application under the same name.", sampleDisclosure(ana, [7]), []],
    ["sample-kim-r", "Sample: no resume attached.", null, []],
    ["sample-bo-t", "Sample: facts from a resume another name also sent.", sampleDisclosure(jon, [1]), [shownAs(CRED.forklift, [1, 3]), shownAs(CRED.trim, [1, 2])]],
  ];
  let n = 10;
  for (const [name, note, disclosure, credentials] of people) {
    const pair = await generateKeyPair("session");
    const admitted = must(
      admitAndStart(
        list,
        { application: application(n, own.key.id, name, note, disclosure, credentials), oneTimePublicKey: pair.publicKey },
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
  return { book, applying: EMPTY_APPLYING, applications: { v: 1, entries: [], markers: [] }, postings, lists: { [own.key.id]: list }, resume: EMPTY_KEPT, credentials: [] };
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

export type SampleQuery = { as: "worker" | "business"; absent: boolean; stage: UseWriteStage; posting: number; resume: "sample" | "long" | "none" };

function readQuery(): SampleQuery {
  const q = new URLSearchParams(window.location.search);
  const as = q.get("as") === "business" ? "business" : "worker";
  const posting = Number(q.get("posting") ?? (as === "business" ? SAMPLE_PICK.own : SAMPLE_PICK.form));
  const resume = q.get("resume") === "long" ? "long" : q.get("resume") === "none" ? "none" : "sample";
  return { as, absent: q.get("programs") === "absent", stage: STAGES.find((s) => s === q.get("stage")) ?? "idle", posting: Number.isSafeInteger(posting) ? posting : SAMPLE_PICK.form, resume };
}

/** The sample model and the posting it shows, for a query (also used by the pages' tests). */
export async function loadSample(query: SampleQuery): Promise<{ model: ApplyModel; posting: ChainPosting }> {
  const byIndex = samplePosting;
  let data = query.as === "business" ? await businessData(byIndex) : workerData(byIndex, query.resume);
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
    prepareResume: async () => ({ ok: false, reason: "unexpected" }),
    newRoot: async () => ({ ok: false, reason: "unexpected" }),
    present: samplePresent,
    checkCredentials: async (list, sender) => sampleCheck(list, sender, query.absent),
  };
  // The business's checks, made now, so a page rendered without a browser shows them at once.
  if (query.as === "business") {
    const checked: Record<string, readonly ReaderOutcome[]> = {};
    for (const list of Object.values(data.lists)) for (const r of receivedOn(data.book, list)) if (r.credentials.length > 0) checked[r.conversationId] = sampleCheck(r.credentials, r.sender, query.absent);
    return { model: { ...model, checked }, posting: byIndex(query.posting) };
  }
  return { model, posting: byIndex(query.posting) };
}

/** The sample's pages, as a screenshot run's own pages use them: one posting, or "Your applications". */
export function SampleApplyRoute({ view }: { view: "posting" | "applications" | "removed" }) {
  const [state, setState] = useState<{ query: SampleQuery; model: ApplyModel; posting: ChainPosting } | null>(null);
  useEffect(() => {
    const query = readQuery();
    void loadSample(query).then((r) => setState({ query, ...r }));
  }, []);
  const as = state?.query.as ?? "worker";
  // The sample's resume changes in memory, by the same edits the vault service makes; nothing is kept.
  const rootEdit = (kind: "prepare" | "new_root") => async () => {
    if (!state?.model.data) return { ok: false as const, reason: "unexpected" as const };
    const data = state.model.data;
    const out = editKept(data.resume, data.resume.facts, { kind }, (n) => crypto.getRandomValues(new Uint8Array(n)));
    if (out.ok) setState({ ...state, model: { ...state.model, data: { ...data, resume: out.kept } } });
    return out;
  };
  const live = state ? { ...state.model, prepareResume: rootEdit("prepare"), newRoot: rootEdit("new_root") } : null;
  let body: ReactNode = null;
  if (state && live) {
    body =
      view === "applications" ? (
        <ApplicationsBody />
      ) : view === "removed" ? (
        // The posting as it reads once the jobs program's administrator removed it.
        <JobsPage>
          <SampleMark model={live} />
          <PostingBody state={{ phase: "ready", posting: { ...state.posting, stored: "removed", status: "removed" } }} onRetry={() => {}} signedIn />
        </JobsPage>
      ) : (
        <JobsPage>
          <SampleMark model={live} />
          <PostingDetail posting={state.posting} signedIn applyOpen />
        </JobsPage>
      );
  }
  return (
    <AccountContextProvider value={sampleAccount(as)}>
      <AppShell place="inside">{live ? <ApplyModelProvider value={live}>{body}</ApplyModelProvider> : null}</AppShell>
    </AccountContextProvider>
  );
}
