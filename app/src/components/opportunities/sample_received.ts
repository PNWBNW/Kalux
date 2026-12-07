// SAMPLE-FIXTURE-OPPORTUNITY-RESPONSES. Data for screenshots and page tests only: a business's
// responses received to two of its opportunities (one from a name held now, one marked as a second
// response, one from outside the opportunity's field, one sent under a name since given up) and
// what was set aside, with no vault, no explorer and no Shield behind them. Only sample.tsx and
// tests import this file (a test checks it), so the real build leaves it out; a screenshot run adds
// pages of its own that use sample.tsx, builds, and removes them. Every page it fills carries the
// Sample label, and its button reads and sends nothing.

import {
  EMPTY_OPPORTUNITIES,
  FIELDS_OF_WORK,
  type LocalId,
  type Message,
  type Name,
  type OpportunityId,
  localIdFrom,
  makeMessage,
  messageIdFrom,
  parseName,
  parsePostingId,
} from "@kalux/core";
import { EMPTY_BOOK, putConversation } from "../../messages/book";
import {
  type ReceivedData,
  type ReceivedEntry,
  type SetAsideEntry,
  type SetAsideReason,
  emptyReceiveReport,
  responseConversation,
} from "../../opportunities/received";
import type { CheckState, ReceivedModel } from "./received_model";

const T0 = Date.UTC(2026, 11, 1, 15, 0, 0);
const HOUR = 3_600_000;
const HEIGHT = 5_120_000;
/** This business: the same sample account the other opportunity fixtures use. */
const ME = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const PINE = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const ALDER = "aleo1qnr4dkkvkgfqph0vzc3y6z2eu975wnpz2925ntjccd5cfqxtyu8s7pyjh9";
const BIRCH = "aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6";
const ASPEN = "aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e";
const ROOFING = FIELDS_OF_WORK.codeOf("roofing");
const PLUMBING = FIELDS_OF_WORK.codeOf("plumbing");

function must<T>(r: { ok: true; value: T } | { ok: false; reason?: unknown; problems?: unknown }): T {
  if (!r.ok) throw new Error(`sample: ${JSON.stringify(r)}`);
  return r.value;
}
const nm = (s: string): Name => must(parseName(s));
const oid = (n: number): OpportunityId => must(parsePostingId(n.toString(16).padStart(62, "0")));
const bytes = (n: number, fill: number) => Uint8Array.from({ length: n }, (_, i) => (fill + i) % 251 || 1);
const lid = (fill: number): LocalId => must(localIdFrom(bytes(16, fill)));
const hex = (fill: number) => Array.from(bytes(32, fill), (b) => b.toString(16).padStart(2, "0")).join("");

/** The two opportunities this sample business posted. */
export const SAMPLE_RECEIVED = {
  reroof: oid(0xc01),
  gutters: oid(0xc02),
} as const;

const POSTED = [
  { opportunityId: SAMPLE_RECEIVED.reroof, title: "Sample: tear-off and reroof, 2,400 square feet", createdAt: T0 - 72 * HOUR },
  { opportunityId: SAMPLE_RECEIVED.gutters, title: "Sample: gutter supply for a row of six houses", createdAt: T0 - 48 * HOUR },
];

type One = {
  fill: number;
  from: string;
  name: string;
  to: OpportunityId;
  note: string;
  listing: string | null;
  standing: "held" | "given_up";
  checkedAt: number;
  field: number | null;
  opportunityField: number;
  repeatOf: number | null;
  hoursAgo: number;
  unread: number;
};

const RESPONSES: readonly One[] = [
  {
    fill: 71,
    from: PINE,
    name: "sample-pine-builders",
    to: SAMPLE_RECEIVED.reroof,
    note: "Sample note. A crew of four, our own tear-off trailer, and we can start the second week of January.",
    listing: "12",
    standing: "held",
    checkedAt: HEIGHT - 120,
    field: ROOFING,
    opportunityField: ROOFING,
    repeatOf: null,
    hoursAgo: 30,
    unread: 0,
  },
  {
    fill: 72,
    from: BIRCH,
    name: "sample-birch-plumbing",
    to: SAMPLE_RECEIVED.reroof,
    note: "Sample note. We do the flashing and vent boots on most roofs we plumb, and could take that part.",
    listing: null,
    standing: "held",
    checkedAt: HEIGHT - 80,
    field: PLUMBING,
    opportunityField: ROOFING,
    repeatOf: null,
    hoursAgo: 20,
    unread: 1,
  },
  {
    fill: 73,
    from: ASPEN,
    name: "sample-aspen-roof-co",
    to: SAMPLE_RECEIVED.reroof,
    note: "Sample note. Two crews in Bend, free in February.",
    listing: null,
    standing: "given_up",
    checkedAt: HEIGHT - 40,
    field: null,
    opportunityField: ROOFING,
    repeatOf: null,
    hoursAgo: 10,
    unread: 0,
  },
  {
    fill: 74,
    from: PINE,
    name: "sample-pine-builders",
    to: SAMPLE_RECEIVED.reroof,
    note: "Sample note. One more thing: we can bring the dumpster too.",
    listing: null,
    standing: "held",
    checkedAt: HEIGHT - 20,
    field: ROOFING,
    opportunityField: ROOFING,
    repeatOf: 71,
    hoursAgo: 4,
    unread: 2,
  },
  {
    fill: 75,
    from: ALDER,
    name: "sample-alder-electric",
    to: SAMPLE_RECEIVED.gutters,
    note: "",
    listing: null,
    standing: "held",
    checkedAt: HEIGHT - 10,
    field: 0,
    opportunityField: 0,
    repeatOf: null,
    hoursAgo: 2,
    unread: 1,
  },
];

const SET_ASIDE: readonly [SetAsideReason, number, OpportunityId | null][] = [
  ["forged", 2, SAMPLE_RECEIVED.reroof],
  ["person_name", 1, SAMPLE_RECEIVED.reroof],
  ["junk", 3, null],
  ["other_opportunity", 1, SAMPLE_RECEIVED.gutters],
  ["duplicate", 1, SAMPLE_RECEIVED.reroof],
  ["refused_name", 1, SAMPLE_RECEIVED.gutters],
];

function responseMessage(o: One): Message<"opportunity_response"> {
  return must(makeMessage(must(messageIdFrom(bytes(16, o.fill))), "opportunity_response", { poster: ME, opportunityId: o.to, name: nm(o.name), note: o.note, listing: o.listing }));
}

function data(empty: boolean): ReceivedData {
  if (empty) return { book: EMPTY_BOOK, opportunities: EMPTY_OPPORTUNITIES, received: { v: 1, entries: [], setAside: [] } };
  let book = EMPTY_BOOK;
  const entries: ReceivedEntry[] = [];
  for (const o of RESPONSES) {
    const at = T0 - o.hoursAgo * HOUR;
    const sender = { name: nm(o.name), address: o.from };
    const c = responseConversation({ id: lid(o.fill), them: sender, mySide: "low", message: responseMessage(o), mine: false, at });
    if (!c) throw new Error("sample: conversation");
    book = putConversation(book, c, o.unread, at);
    entries.push({
      conversationId: lid(o.fill),
      opportunityId: o.to,
      key: hex(o.fill),
      oneTime: "A".repeat(44),
      standing: o.standing,
      field: o.field,
      opportunityField: o.opportunityField,
      repeatOf: o.repeatOf === null ? null : lid(o.repeatOf),
      at,
    });
  }
  const setAside: SetAsideEntry[] = [];
  let fill = 100;
  for (const [reason, k, opportunityId] of SET_ASIDE) {
    for (let i = 0; i < k; i++) setAside.push({ key: hex(fill++), reason, opportunityId, at: T0 - 6 * HOUR });
  }
  return {
    book,
    opportunities: {
      ...EMPTY_OPPORTUNITIES,
      posted: POSTED,
      received: RESPONSES.map((o) => ({ conversationId: lid(o.fill), opportunityId: o.to, from: o.from, name: nm(o.name), checkedAt: o.checkedAt })),
    },
    received: { v: 1, entries, setAside },
  };
}

export type ReceivedSampleQuery = {
  readonly as: "business" | "worker";
  readonly absent: boolean;
  readonly connected?: boolean;
  readonly empty?: boolean;
  /** What the check line shows: nothing yet, checking, a report, or a failed read. */
  readonly check?: "none" | "busy" | "report" | "failed";
};

function checkOf(q: ReceivedSampleQuery): CheckState {
  if (q.check === "busy") return { busy: true, report: null, failed: false };
  if (q.check === "failed") return { busy: false, report: null, failed: true };
  if (q.check === "report") {
    const report = emptyReceiveReport();
    report.added = 2;
    report.setAside.forged = 1;
    report.setAside.junk = 1;
    report.deferred = 1;
    return { busy: false, report, failed: false };
  }
  return { busy: false, report: null, failed: false };
}

/** The sample model, as a page test or a screenshot page uses it. */
export function sampleReceivedModel(q: ReceivedSampleQuery): ReceivedModel {
  const live = !q.absent;
  return {
    sample: true,
    me: { address: ME, name: q.as === "business" ? nm("sample-cedar-roofing") : nm("sample-you"), kind: q.as === "business" ? "business" : "person" },
    data: data(q.empty === true),
    problem: null,
    live,
    connected: live && q.connected !== false,
    otherWallet: false,
    check: checkOf(q),
    checkNow: async () => {},
  };
}

/** The query a screenshot page reads its sample from. `one=1` shows the first opportunity's responses. */
export function receivedQueryOf(p: URLSearchParams): { q: ReceivedSampleQuery; id: OpportunityId | null } {
  const check = p.get("check");
  return {
    q: {
      as: p.get("as") === "worker" ? "worker" : "business",
      absent: p.get("programs") === "absent",
      connected: p.get("wallet") !== "none",
      empty: p.get("empty") === "1",
      check: check === "busy" || check === "report" || check === "failed" ? check : "none",
    },
    id: p.get("one") === "1" ? SAMPLE_RECEIVED.reroof : null,
  };
}
