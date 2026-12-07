// SAMPLE-FIXTURE-OPPORTUNITY-BOARD. Data for screenshots and page tests only: a board of other
// businesses' opportunities (one hidden for its name, one closed, one that could not be read), and a
// business's responses (one declined in Shield, one given up, one on chain), with no vault, no
// explorer and no Shield behind them. Only sample.tsx and tests import this file (a test checks
// it), so the real build leaves it out; a screenshot run adds pages of its own that use sample.tsx,
// builds, and removes them. Every page it fills carries the Sample label, and none of its buttons
// sends anything.

import type { ChainOpportunity, OpportunityStatus } from "@kalux/chain";
import {
  EMPTY_OPPORTUNITIES,
  type LocalId,
  type Message,
  type Name,
  type Opportunity,
  type OpportunityId,
  emptyKeys,
  localIdFrom,
  makeMessage,
  messageIdFrom,
  parseName,
  parsePostingId,
  validateOpportunity,
} from "@kalux/core";
import type { UseWriteStage } from "@kalux/wallet";
import type { BoardEntry, BoardList } from "../../opportunities/board";
import type { RespondingData } from "../../opportunities/respond";
import type { LandedResponse, RespondingEntry } from "../../opportunities/responding";
import { chainId } from "../../opportunities/service";
import type { Opened } from "./BoardPages";
import type { Row } from "./model";
import type { RespondModel } from "./respond_model";

const T0 = Date.UTC(2026, 11, 1, 15, 0, 0);
const HEIGHT = 5_120_000;
const DAY = 28_800;
/** This business: the same sample account the posting fixture uses. */
const ME = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const PINE = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const ALDER = "aleo1qnr4dkkvkgfqph0vzc3y6z2eu975wnpz2925ntjccd5cfqxtyu8s7pyjh9";
const BIRCH = "aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6";
const ASPEN = "aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e";

function must<T>(r: { ok: true; value: T } | { ok: false; reason?: unknown; problems?: unknown }): T {
  if (!r.ok) throw new Error(`sample: ${JSON.stringify(r)}`);
  return r.value;
}
const nm = (s: string): Name => must(parseName(s));
const oid = (n: number): OpportunityId => must(parsePostingId(n.toString(16).padStart(62, "0")));
const bytes = (n: number, fill: number) => Uint8Array.from({ length: n }, (_, i) => (fill + i) % 251 || 1);
const lid = (fill: number): LocalId => must(localIdFrom(bytes(16, fill)));
const B64 = (n: number) => "A".repeat(Math.ceil((n * 4) / 3));

function opp(over: Record<string, unknown>): Opportunity {
  return must(
    validateOpportunity({
      title: "Sample: framing crew for two houses",
      area: "Salem, Oregon",
      description: "Sample opportunity. Two houses in March. A crew of three or more with its own nailers.",
      fieldOfWork: "carpentry",
      kind: "subcontracting",
      direction: "seeking",
      place: "on-site",
      valueType: "whole-job",
      currency: "usd",
      valueMin: 900000,
      valueMax: 1400000,
      ...over,
    }),
  );
}

type Sample = { id: OpportunityId; poster: string; named: string; o: Opportunity; status: OpportunityStatus; posted: number; field: number; name?: "held" | "not_held" };

const OPPS: readonly Sample[] = [
  { id: oid(0xb01), poster: PINE, named: "sample-pine-builders", o: opp({}), status: "open", posted: HEIGHT - DAY / 2, field: 2 },
  {
    id: oid(0xb02),
    poster: ALDER,
    named: "sample-alder-electric",
    o: opp({
      title: "Sample: referrals for panel upgrades",
      fieldOfWork: "none",
      kind: "referral",
      direction: "offering",
      place: "either",
      valueType: "not-shown",
      currency: undefined,
      valueMin: undefined,
      valueMax: undefined,
      area: "",
      description: "Sample opportunity. We pass on panel upgrades we cannot take this season.",
    }),
    status: "open",
    posted: HEIGHT - 2 * DAY,
    field: 0,
  },
  {
    id: oid(0xb03),
    poster: BIRCH,
    named: "sample-birch-supply",
    o: opp({
      title: "Sample: cedar shakes, forty squares in stock",
      fieldOfWork: "roofing",
      kind: "supply",
      direction: "offering",
      valueType: "per-unit",
      valueMin: 0,
      valueMax: 32000,
      area: "Bend, Oregon",
      description: "Sample opportunity. Number one grade, delivered within fifty miles.",
    }),
    status: "open",
    posted: HEIGHT - 4 * DAY,
    field: 6,
  },
  {
    id: oid(0xb04),
    poster: ASPEN,
    named: "sample-aspen-roofing",
    o: opp({ title: "Sample: partner wanted for a school roof", fieldOfWork: "roofing", kind: "partnership", description: "Sample opportunity." }),
    status: "open",
    posted: HEIGHT - 5 * DAY,
    field: 6,
    name: "not_held",
  },
  {
    id: oid(0xb05),
    poster: PINE,
    named: "sample-pine-builders",
    o: opp({ title: "Sample: scaffolding to lend", kind: "supply", description: "Sample opportunity." }),
    status: "closed",
    posted: HEIGHT - 12 * DAY,
    field: 2,
  },
];

function chainOf(e: Sample): ChainOpportunity {
  return {
    business: e.named,
    businessKey: 1n,
    poster: e.poster,
    facts: { kind: 1, direction: 1, place: 1, valueType: 0, currency: 0, valueMin: 0, valueMax: 0 },
    fieldOfWork: e.field,
    responseKey: new Uint8Array(33),
    postedAt: e.posted,
    updatedAt: e.posted,
    expiresAt: e.posted + 21 * DAY,
    stored: e.status === "closed" ? "closed" : "open",
    key: { poster: e.poster, id: chainId(e.id) },
    body: new Uint8Array(0),
    responseOffer: new Uint8Array(0),
    responseAlg: 1,
    status: e.status,
    height: HEIGHT,
    businessName: e.name ?? "held",
  };
}

const ROWS: readonly Row[] = OPPS.map((e) => ({ chain: chainOf(e), read: e.o }));

const ENTRIES: readonly BoardEntry[] = [
  ...OPPS.slice(0, 3).map((e, i) => ({ kind: "item" as const, key: `all:${10 - i}`, opportunity: ROWS[i]!.chain, read: e.o })),
  { kind: "gap", key: "all:7", reason: "unreadable" },
  ...OPPS.slice(3).map((e, i) => ({ kind: "item" as const, key: `all:${6 - i}`, opportunity: ROWS[i + 3]!.chain, read: e.o })),
];

const LIST: BoardList = { which: { kind: "all" }, total: 11, entries: ENTRIES, next: 5, height: HEIGHT };

function message(poster: string, id: OpportunityId, note: string, fill: number): Message<"opportunity_response"> {
  return must(makeMessage(must(messageIdFrom(bytes(16, fill))), "opportunity_response", { poster, opportunityId: id, name: nm("sample-cedar-roofing"), note, listing: null }));
}

function waiting(o: Sample, fill: number, over: Partial<RespondingEntry>): RespondingEntry {
  return {
    conversationId: lid(fill),
    poster: o.poster,
    opportunityId: o.id,
    business: nm(o.named),
    title: o.o.title,
    message: message(o.poster, o.id, "Sample note.", fill),
    lookupId: B64(32),
    sealed: B64(1300),
    mySide: "low",
    status: "failed",
    problem: "declined",
    detail: null,
    mayHaveLanded: false,
    at: T0,
    ...over,
  };
}

const PENDING: readonly RespondingEntry[] = [
  waiting(OPPS[1]!, 21, {}),
  waiting(OPPS[2]!, 41, { status: "given_up", problem: "uncertain", mayHaveLanded: true }),
];

const LANDED: readonly LandedResponse[] = [
  {
    conversationId: lid(61),
    poster: ASPEN,
    opportunityId: OPPS[3]!.id,
    business: nm(OPPS[3]!.named),
    title: OPPS[3]!.o.title,
    message: message(ASPEN, OPPS[3]!.id, "Sample note. We run two crews in Bend and can start the week of the 9th.", 61),
    mySide: "high",
    at: T0 - 86_400_000,
  },
];

function data(empty: boolean): RespondingData {
  return {
    keys: emptyKeys(),
    opportunities: empty ? EMPTY_OPPORTUNITIES : { ...EMPTY_OPPORTUNITIES, responded: LANDED.map((l) => ({ poster: l.poster, opportunityId: l.opportunityId, conversationId: l.conversationId, sentAt: l.at })) },
    responding: empty ? { v: 1, entries: [], landed: [] } : { v: 1, entries: PENDING, landed: LANDED },
  };
}

export type BoardSampleQuery = {
  readonly as: "business" | "worker";
  readonly absent: boolean;
  /** The opportunities program present, the letters program absent: the board reads, Respond sends nothing. */
  readonly lettersAbsent?: boolean;
  readonly connected?: boolean;
  readonly stage: UseWriteStage;
  readonly empty?: boolean;
};

const STAGES: readonly UseWriteStage[] = ["idle", "checking", "asking_wallet", "following", "wallet_still_open"];

/** The sample model, as a page test or a screenshot page uses it. */
export function sampleRespondModel(q: BoardSampleQuery): RespondModel {
  const no = async () => ({ ok: false as const, reason: "sample" });
  const live = !q.absent;
  return {
    sample: true,
    me: { address: ME, name: q.as === "business" ? nm("sample-cedar-roofing") : nm("sample-you"), kind: q.as === "business" ? "business" : "person" },
    data: data(q.empty === true),
    problem: null,
    live,
    canRespond: live && q.lettersAbsent !== true,
    connected: live && q.connected !== false,
    otherWallet: false,
    stage: q.stage,
    board: live ? { phase: "ready", which: { kind: "all" }, list: q.empty ? { ...LIST, total: 0, entries: [], next: null } : LIST } : { phase: "not_live", which: { kind: "all" }, list: null },
    readBoard: async () => {},
    respond: no,
    retry: no,
    giveUp: no,
  };
}

/** The sample's opportunities as the board opens them: one open, one with a response on its way, one this business responded to, one closed. */
const opened = (n: number): Opened => ({ key: ENTRIES.find((e) => e.kind === "item" && e.opportunity === ROWS[n]!.chain)!.key, row: ROWS[n]!, id: OPPS[n]!.id });

export const SAMPLE_BOARD = {
  open: opened(0),
  onItsWay: opened(1),
  responded: opened(3),
  closed: opened(4),
  mine: ME,
} as const;

/** The query a screenshot page reads its sample from, and the parts of it this fixture takes. */
export function boardQueryOf(p: URLSearchParams): BoardSampleQuery {
  return {
    as: p.get("as") === "worker" ? "worker" : "business",
    absent: p.get("programs") === "absent",
    lettersAbsent: p.get("letters") === "absent",
    connected: p.get("wallet") !== "none",
    stage: STAGES.find((s) => s === p.get("stage")) ?? "idle",
    empty: p.get("empty") === "1",
  };
}

/** Which sample opportunity a screenshot page opens, by the query's `open`. */
export const openedOf = (p: URLSearchParams): Opened | null => {
  const k = p.get("open");
  return k === "open" || k === "onItsWay" || k === "responded" || k === "closed" ? SAMPLE_BOARD[k] : null;
};
