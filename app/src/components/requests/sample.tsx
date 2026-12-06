"use client";

// SAMPLE-FIXTURE-REQUESTS. A fixture for screenshots and page tests only: a customer's requests
// with answers, a private request, and a business's board, with no vault, no explorer and no Shield
// behind them. No route of the app imports this file (a test checks it), so the real build leaves
// it out; a screenshot run adds pages of its own that do, builds, and removes them. Every page it
// fills carries the Sample label, and none of its buttons sends anything.

import { FIELDS_OF_WORK, type FieldOfWork, type LocalId, type Name, parseLocalId, parseName } from "@kalux/core";
import type { Role } from "@kalux/vault";
import type { UseWriteStage } from "@kalux/wallet";
import { type ReactNode, Suspense, useEffect, useState } from "react";
import type { Kept, MyRequest, PrivateRequest } from "../../requests/kept";
import { type BoardRow, type MineRow, draftRequest } from "../../requests/service";
import { AppShell } from "../app/AppShell";
import type { AccountContext } from "../app/session";
import { AccountContextProvider } from "../app/session";
import { OneRequestFromAddress } from "./RequestsRoute";
import { RequestsHome, WriteRequest } from "./RequestsPages";
import { EMPTY_BOARD, type RequestsModel, RequestsModelProvider } from "./model";

const T0 = Date.UTC(2026, 11, 1, 15, 0, 0);
const HEIGHT = 5_120_000;
const B64 = (n: number) => "A".repeat(Math.ceil((n * 4) / 3));

function must<T>(r: { ok: true; value: T } | { ok: false; reason: unknown }): T {
  if (!r.ok) throw new Error(`sample: ${String(r.reason)}`);
  return r.value;
}
const nm = (s: string): Name => must(parseName(s));
const lid = (n: number): LocalId => must(parseLocalId(n.toString(16).padStart(32, "0")));

const request = (id: string, over: Partial<MyRequest>): MyRequest => ({
  id,
  secret: B64(31),
  keyPublic: B64(33),
  keyScalar: B64(32),
  kemSeed: B64(64),
  answerKey: B64(1218),
  body: B64(200),
  fieldOfWork: "roofing" as Exclude<FieldOfWork, "none">,
  title: "Sample: a leak over the back porch",
  area: "Capitol Hill, Seattle",
  description: "Sample request. Water comes in at the porch roof after heavy rain. Looking for someone to look at it this month and say what it needs.",
  days: 14,
  post: "on_chain",
  postProblem: null,
  mayHaveLanded: true,
  close: null,
  closeProblem: null,
  at: T0,
  ...over,
});

const MINE: readonly MyRequest[] = [
  request("1001", {}),
  request("1002", { title: "Sample: gutters on a two-storey house", area: "Walla Walla", description: "Sample request. Gutters need clearing and one downpipe is loose.", close: "on_chain", at: T0 - 86_400_000 * 9 }),
  request("1003", { title: "Sample: skylight seal", area: "Tacoma", description: "Sample request. A skylight drips at one corner.", post: "failed", postProblem: "declined", mayHaveLanded: false, at: T0 + 3_600_000 }),
];

const ROWS: readonly MineRow[] = [
  {
    kept: MINE[0] as MyRequest,
    onChain: { status: "open", expiresAt: HEIGHT + 300_000 },
    answersTotal: 23,
    answersNext: 20,
    answers: [
      {
        kind: "opened",
        business: "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg",
        answeredAt: HEIGHT - 4_000,
        answer: { from: nm("sample-cedar-roofing"), text: "Sample answer. We can look at it on Thursday morning. Say hello in messages and we will set a time." },
      },
      { kind: "unopened", business: "aleo1qnr4dkkvkgfqph0vzc3y6z2eu975wnpz2925ntjccd5cfqxtyu8sta57j8", answeredAt: HEIGHT - 2_000, reason: "does_not_open" },
      { kind: "gap", index: 20, business: null },
    ],
  },
  { kept: MINE[1] as MyRequest, onChain: { status: "closed", expiresAt: HEIGHT - 10_000 }, answersTotal: 0, answersNext: null, answers: [] },
  { kept: MINE[2] as MyRequest, onChain: null, answersTotal: 0, answersNext: null, answers: [] },
];

const PRIVATE: readonly PrivateRequest[] = [
  {
    id: B64(16),
    fieldOfWork: "plumbing" as Exclude<FieldOfWork, "none">,
    title: "Sample: a quiet repair at home",
    area: "Spokane",
    description: "Sample private request.",
    to: [
      { name: nm("sample-dune-plumbing"), conversationId: lid(1), state: "sent", problem: null },
      { name: nm("sample-eve-pipes"), conversationId: lid(2), state: "hello", problem: null },
      { name: nm("sample-not-here"), conversationId: null, state: "refused", problem: "not_found" },
    ],
    at: T0 - 3_600_000,
  },
];

const BOARD: readonly BoardRow[] = [
  {
    kind: "request",
    id: "2001",
    text: { title: "Sample: new roof on a small shed", area: "Bellingham", description: "Sample request. A garden shed, about three by four metres, needs a new roof before winter." },
    fieldOfWork: "roofing",
    postedAt: HEIGHT - 9_000,
    expiresAt: HEIGHT + 250_000,
    answered: null,
  },
  { kind: "gap", index: 1, reason: "bad_item" },
  {
    kind: "request",
    id: "2003",
    text: { title: "Sample: moss on the north side", area: "Olympia", description: "Sample request. Moss is lifting the shingles on one side of the roof." },
    fieldOfWork: "roofing",
    postedAt: HEIGHT - 40_000,
    expiresAt: HEIGHT + 120_000,
    answered: { request: "2003", title: "Sample: moss on the north side", state: "on_chain", problem: null, sealed: null, mayHaveLanded: true, at: T0 },
  },
];

const ANSWERED: Kept["answered"] = BOARD.flatMap((r) => (r.kind === "request" && r.answered ? [r.answered] : []));
const KEPT: Kept = { v: 1, mine: MINE, answered: ANSWERED, private: PRIVATE };

function sampleAccount(role: Role): AccountContext {
  const nothing = async () => {};
  return {
    status: "in",
    step: "done",
    facts: { door: role, setup: null, profile: null, namesOpen: true },
    session: null,
    state: null,
    problem: null,
    rememberedUntil: null,
    door: role,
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

export type SampleQuery = { readonly as: Role; readonly absent: boolean; readonly stage: UseWriteStage; readonly empty?: boolean };

const STAGES: readonly UseWriteStage[] = ["idle", "checking", "asking_wallet", "following", "wallet_still_open"];

/** The sample model, as a page test or a screenshot page uses it. */
export function sampleModel(q: SampleQuery): RequestsModel {
  const no = async () => ({ ok: false as const, reason: "sample" });
  const roofing = FIELDS_OF_WORK.codeOf("roofing");
  const empty = q.empty === true;
  return {
    sample: true,
    role: q.as,
    me: { address: "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px", name: nm(q.as === "business" ? "sample-cedar-roofing" : "sample-you"), kind: q.as === "business" ? "business" : "person" },
    live: !q.absent,
    lettersOpen: !q.absent,
    listingsOpen: !q.absent,
    connected: !q.absent,
    otherWallet: false,
    stage: q.stage,
    problem: null,
    kept: empty ? { v: 1, mine: [], answered: [], private: [] } : KEPT,
    mine: { busy: false, rows: q.absent || empty ? null : ROWS, failure: null },
    field: q.absent ? null : { ok: true, code: roofing, field: "roofing" },
    board: q.absent ? EMPTY_BOARD : empty ? { ...EMPTY_BOARD, height: HEIGHT } : { busy: false, rows: BOARD, hidden: 2, next: 4, height: HEIGHT, failure: null },
    loadMore: async () => {},
    refresh: async () => {},
    async readOne(id) {
      const row = BOARD.find((r) => r.kind === "request" && r.id === id) ?? BOARD[0];
      if (!row || row.kind !== "request") return { ok: false, reason: "no_request" };
      return {
        ok: true,
        request: { id: BigInt(row.id), fieldOfWork: roofing, postedAt: row.postedAt, updatedAt: row.postedAt, expiresAt: row.expiresAt, stored: "open", body: new Uint8Array(), answerKey: new Uint8Array() },
        text: row.text,
        height: HEIGHT,
      };
    },
    // Checking a request is the real check: it sends nothing and keeps nothing.
    draft: (input, days) => draftRequest(input, days),
    post: no,
    retryPost: no,
    giveUpPost: no,
    olderAnswers: no,
    close: no,
    answer: no,
    retryAnswer: no,
    giveUpAnswer: no,
    sendPrivately: no,
    forward: no,
    businessesIn: async () => ({ ok: true, names: [nm("sample-cedar-roofing"), nm("sample-alder-roofs")] }),
    continueWith: no,
    go: () => {},
  };
}

function useQuery(): SampleQuery {
  const [q, setQ] = useState<SampleQuery>({ as: "customer", absent: false, stage: "idle" });
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const as = p.get("as") === "business" ? "business" : p.get("as") === "worker" ? "worker" : "customer";
    setQ({ as, absent: p.get("programs") === "absent", stage: STAGES.find((s) => s === p.get("stage")) ?? "idle", empty: p.get("empty") === "1" });
  }, []);
  return q;
}

export function SampleRequests({ children }: { children: ReactNode }) {
  const q = useQuery();
  return (
    <AccountContextProvider value={sampleAccount(q.as)}>
      <RequestsModelProvider value={sampleModel(q)}>{children}</RequestsModelProvider>
    </AccountContextProvider>
  );
}

/** The three pages on the sample, as a screenshot run's own pages use them. */
export function SampleRoute({ view }: { view: "home" | "new" | "one" }) {
  return (
    <SampleRequests>
      <AppShell place="inside">
        {view === "home" ? (
          <RequestsHome />
        ) : view === "new" ? (
          <WriteRequest />
        ) : (
          <Suspense fallback={null}>
            <OneRequestFromAddress />
          </Suspense>
        )}
      </AppShell>
    </SampleRequests>
  );
}
