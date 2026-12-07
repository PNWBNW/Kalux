"use client";

// SAMPLE-FIXTURE-OPPORTUNITIES. A fixture for screenshots and page tests only: a business with
// opportunities it posted, one change that failed and one post given up, with no vault, no explorer
// and no Shield behind them. No route of the app imports this file (a test checks it), so the real
// build leaves it out; a screenshot run adds pages of its own that do, builds, and removes them.
// Every page it fills carries the Sample label, and none of its buttons sends anything.

import type { ChainOpportunity, OpportunityStatus } from "@kalux/chain";
import {
  EMPTY_OPPORTUNITIES,
  type Name,
  type Opportunity,
  type OpportunityId,
  emptyKeys,
  parseName,
  parsePostingId,
  validateOpportunity,
} from "@kalux/core";
import type { Role } from "@kalux/vault";
import type { UseWriteStage } from "@kalux/wallet";
import { type ReactNode, Suspense, useEffect, useState } from "react";
import { type Store, chainId, measureBody } from "../../opportunities/service";
import { opportunityOut } from "../../opportunities/sending";
import type { SendEntry } from "../../opportunities/sending";
import type { AccountContext } from "../app/session";
import { AccountContextProvider } from "../app/session";
import {
  type OpportunitiesModel,
  OpportunitiesModelProvider,
  type Row,
  type YoursState,
} from "./model";
import {
  OpportunitiesFrame,
  OpportunitiesHome,
  OpportunityFromAddress,
  PostOpportunityBody,
  YoursBody,
} from "./OpportunitiesPages";
import { Board, BoardFrame, BoardSampleMark, type Opened, SentBody } from "./BoardPages";
import { RespondModelProvider } from "./respond_model";
import { type BoardSampleQuery, boardQueryOf, openedOf, sampleRespondModel } from "./sample_responses";
import { ReceivedBody, ReceivedFrame } from "./ReceivedPages";
import { ReceivedModelProvider } from "./received_model";
import { receivedQueryOf, sampleReceivedModel } from "./sample_received";
import { PrivateBody, PrivateFrame } from "./PrivatePages";
import { PrivateModelProvider } from "./private_model";
import { SAMPLE_PRIVATE_FORM, SAMPLE_PRIVATE_OPPORTUNITY, privateQueryOf, samplePrivateModel } from "./sample_private";

const T0 = Date.UTC(2026, 11, 1, 15, 0, 0);
const HEIGHT = 5_120_000;
const DAY = 28_800;
const POSTER =
  "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const B64 = (n: number) => "A".repeat(Math.ceil((n * 4) / 3));

function must<T>(
  r:
    | { ok: true; value: T }
    | { ok: false; reason?: unknown; problems?: unknown },
): T {
  if (!r.ok) throw new Error(`sample: ${JSON.stringify(r)}`);
  return r.value;
}
const nm = (s: string): Name => must(parseName(s));
const oid = (n: number): OpportunityId =>
  must(parsePostingId(n.toString(16).padStart(62, "0")));
const BUSINESS = nm("sample-cedar-roofing");

function opp(over: Record<string, unknown>): Opportunity {
  return must(
    validateOpportunity({
      title: "Sample: tear-offs to subcontract",
      area: "Bend, Oregon",
      description:
        "Sample opportunity. Three cedar shake tear-offs this spring. A crew of two or more with its own truck.",
      fieldOfWork: "roofing",
      kind: "subcontracting",
      direction: "offering",
      place: "on-site",
      valueType: "whole-job",
      currency: "usd",
      valueMin: 400000,
      valueMax: 650000,
      ...over,
    }),
  );
}

const ONE = oid(0x5a1);
const TWO = oid(0x5a2);
const THREE = oid(0x5a3);
const FOUR = oid(0x5a4);
const FIVE = oid(0x5a5);

const OPPS: readonly {
  id: OpportunityId;
  o: Opportunity;
  status: OpportunityStatus;
  posted: number;
  days: number;
  field: number;
}[] = [
  {
    id: ONE,
    o: opp({}),
    status: "open",
    posted: HEIGHT - 2 * DAY,
    days: 30,
    field: 0,
  },
  {
    id: TWO,
    o: opp({
      title: "Sample: cedar shakes wanted, forty squares",
      kind: "supply",
      direction: "seeking",
      place: "either",
      fieldOfWork: "none",
      valueType: "not-shown",
      currency: undefined,
      valueMin: undefined,
      valueMax: undefined,
      description:
        "Sample opportunity. Looking for a supplier of number one grade cedar shakes, delivered to Bend.",
    }),
    status: "open",
    posted: HEIGHT - 9 * DAY,
    days: 20,
    field: 0,
  },
  {
    id: THREE,
    o: opp({
      title: "Sample: referrals for gutter work",
      kind: "referral",
      place: "remote",
      valueType: "per-unit",
      valueMin: 0,
      valueMax: 5000,
      description: "Sample opportunity. We pass on gutter jobs we do not take.",
    }),
    status: "closed",
    posted: HEIGHT - 40 * DAY,
    days: 30,
    field: 0,
  },
];

function chainOf(e: (typeof OPPS)[number]): ChainOpportunity {
  const stored =
    e.status === "open" || e.status === "expired"
      ? "open"
      : e.status === "closed"
        ? "closed"
        : "removed";
  return {
    business: BUSINESS,
    businessKey: 1n,
    poster: POSTER,
    facts: {
      kind: 1,
      direction: 1,
      place: 1,
      valueType: 0,
      currency: 0,
      valueMin: 0,
      valueMax: 0,
    },
    fieldOfWork: e.field,
    responseKey: new Uint8Array(33),
    postedAt: e.posted,
    updatedAt: e.posted,
    expiresAt: e.posted + e.days * DAY,
    stored,
    key: { poster: POSTER, id: chainId(e.id) },
    body: new Uint8Array(0),
    responseOffer: new Uint8Array(0),
    responseAlg: 1,
    status: e.status,
    height: HEIGHT,
    businessName: "held",
  };
}

const ROWS: readonly Row[] = OPPS.map((e) => ({
  chain: chainOf(e),
  read: e.o,
}));

function entry(id: OpportunityId, over: Partial<SendEntry>): SendEntry {
  return {
    opportunityId: id,
    action: "post",
    business: BUSINESS,
    opportunity: null,
    days: 30,
    keyIndex: 0,
    status: "failed",
    problem: "declined",
    detail: null,
    mayHaveLanded: false,
    lastTry: null,
    baseUpdatedAt: null,
    landBy: null,
    txIds: [],
    at: T0,
    ...over,
  };
}

const FAILED_POST = opp({
  title: "Sample: partner for a metal roof job",
  kind: "partnership",
  description:
    "Sample opportunity. A large metal roof in Redmond, looking for a partner crew.",
});
const GIVEN_UP = opp({
  title: "Sample: spare scaffolding for sale",
  kind: "supply",
  direction: "offering",
  place: "on-site",
  valueType: "not-shown",
  currency: undefined,
  valueMin: undefined,
  valueMax: undefined,
  description: "Sample opportunity.",
});

const SENDS: readonly SendEntry[] = [
  entry(FOUR, { opportunity: opportunityOut(FAILED_POST) }),
  entry(FIVE, {
    opportunity: opportunityOut(GIVEN_UP),
    status: "given_up",
    problem: "uncertain",
    mayHaveLanded: true,
    landBy: HEIGHT + 1_000,
  }),
];

const keyList = (n: number) =>
  Array.from({ length: n }, () => ({ publicKey: B64(33), scalar: B64(32) }));
const seedList = (n: number) => Array.from({ length: n }, () => B64(64));

function store(empty: boolean): Store {
  if (empty)
    return {
      keys: emptyKeys(),
      opportunities: EMPTY_OPPORTUNITIES,
      sends: { v: 1, entries: [] },
    };
  const counts: [OpportunityId, number][] = [
    [ONE, 2],
    [TWO, 1],
    [THREE, 1],
    [FOUR, 1],
    [FIVE, 1],
  ];
  return {
    keys: {
      ...emptyKeys(),
      opportunity: Object.fromEntries(
        counts.map(([id, k]) => [id, keyList(k)]),
      ),
      kemOpportunity: Object.fromEntries(
        counts.map(([id, k]) => [id, seedList(k)]),
      ),
    },
    opportunities: {
      ...EMPTY_OPPORTUNITIES,
      posted: [
        ...OPPS.map((e) => ({
          opportunityId: e.id,
          title: e.o.title,
          createdAt: T0,
        })),
        { opportunityId: FOUR, title: FAILED_POST.title, createdAt: T0 },
        { opportunityId: FIVE, title: GIVEN_UP.title, createdAt: T0 },
      ],
    },
    sends: { v: 1, entries: SENDS },
  };
}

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

export type SampleQuery = {
  readonly as: "business" | "worker";
  readonly absent: boolean;
  readonly stage: UseWriteStage;
  readonly empty?: boolean;
};

const STAGES: readonly UseWriteStage[] = [
  "idle",
  "checking",
  "asking_wallet",
  "following",
  "wallet_still_open",
];

/** The sample model, as a page test or a screenshot page uses it. */
export function sampleModel(q: SampleQuery): OpportunitiesModel {
  const no = async () => ({ ok: false as const, reason: "sample" });
  const empty = q.empty === true;
  const yours: YoursState = q.absent
    ? { phase: "idle", total: 0, entries: [], next: null }
    : empty
      ? { phase: "ready", total: 0, entries: [], next: null }
      : {
          phase: "ready",
          total: 4,
          entries: [
            ...ROWS.map((row) => ({ kind: "item" as const, row })),
            { kind: "gap" as const, index: 0 },
          ],
          next: null,
        };
  return {
    sample: true,
    me: {
      address: POSTER,
      name: q.as === "business" ? BUSINESS : nm("sample-you"),
      kind: q.as === "business" ? "business" : "person",
    },
    data: store(empty),
    problem: null,
    live: !q.absent,
    connected: !q.absent,
    otherWallet: false,
    stage: q.stage,
    standing: q.absent
      ? { phase: "idle", standing: null, reason: null }
      : {
          phase: "ready",
          standing: {
            openCap: 10,
            openOnChain: empty ? 0 : 2,
            onTheirWay: empty ? 0 : 2,
            opportunityFee: 0n,
            name: "held",
          },
          reason: null,
        },
    yours,
    checkStanding: async () => {},
    readYours: async () => {},
    async readOwn(id) {
      const row = ROWS.find((r) => r.chain.key.id === chainId(id)) ?? null;
      return { ok: true, row };
    },
    // Measuring is the real measure: it sends nothing and keeps nothing.
    measure: (o) => measureBody(o),
    post: no,
    edit: no,
    close: no,
    retry: no,
    discard: no,
    clear: no,
  };
}

/** The ids the sample's edit and close pages are opened at. */
export const SAMPLE_IDS = { open: ONE, closed: THREE } as const;

function useQuery(): SampleQuery {
  const [q, setQ] = useState<SampleQuery>({
    as: "business",
    absent: false,
    stage: "idle",
  });
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setQ({
      as: p.get("as") === "worker" ? "worker" : "business",
      absent: p.get("programs") === "absent",
      stage: STAGES.find((s) => s === p.get("stage")) ?? "idle",
      empty: p.get("empty") === "1",
    });
  }, []);
  return q;
}

export function SampleOpportunities({ children }: { children: ReactNode }) {
  const q = useQuery();
  return (
    <AccountContextProvider
      value={sampleAccount(q.as === "business" ? "business" : "worker")}
    >
      <OpportunitiesModelProvider value={sampleModel(q)}>
        {children}
      </OpportunitiesModelProvider>
    </AccountContextProvider>
  );
}

/** The five pages on the sample, as a screenshot run's own pages use them. */
export function SampleRoute({
  view,
}: {
  view: "home" | "new" | "edit" | "close" | "yours";
}) {
  return (
    <SampleOpportunities>
      <OpportunitiesFrame
        back={view === "new" || view === "edit" || view === "close"}
      >
        {view === "home" ? (
          <OpportunitiesHome />
        ) : view === "new" ? (
          <PostOpportunityBody height={HEIGHT} />
        ) : view === "yours" ? (
          <YoursBody />
        ) : (
          <Suspense fallback={null}>
            <OpportunityFromAddress page={view} />
          </Suspense>
        )}
      </OpportunitiesFrame>
    </SampleOpportunities>
  );
}

// The board, an opened opportunity and "Your responses" on the sample (sample_responses.ts), for a
// screenshot run's own pages. The query adds `letters=absent`, `wallet=none` and, on the
// opportunity view, `open=open|onItsWay|responded|closed`.

function useBoardQuery(): { q: BoardSampleQuery; open: Opened | null; read: boolean } {
  const [state, setState] = useState<{ q: BoardSampleQuery; open: Opened | null; read: boolean }>({
    q: { as: "business", absent: false, stage: "idle" },
    open: null,
    read: false,
  });
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setState({ q: boardQueryOf(p), open: openedOf(p), read: true });
  }, []);
  return state;
}

/** The sample respond model above its children, read from the screenshot page's query. */
export function SampleResponding({ children }: { children: ReactNode }) {
  const { q } = useBoardQuery();
  return (
    <RespondModelProvider value={sampleRespondModel(q)}>
      {children}
    </RespondModelProvider>
  );
}

/** The home with its board, one opportunity opened on it, and "Your responses", on the sample. */
export function SampleBoardRoute({
  view,
}: {
  view: "home" | "opportunity" | "sent";
}) {
  const { q, open, read } = useBoardQuery();
  const model = sampleRespondModel(q);
  return (
    <SampleOpportunities>
      <RespondModelProvider value={model}>
        {view === "home" ? (
          <OpportunitiesFrame>
            <OpportunitiesHome />
          </OpportunitiesFrame>
        ) : view === "sent" ? (
          <BoardFrame back>
            <SentBody />
          </BoardFrame>
        ) : read ? (
          <OpportunitiesFrame>
            <BoardSampleMark model={model} />
            <Board initialOpen={open} />
          </OpportunitiesFrame>
        ) : null}
      </RespondModelProvider>
    </SampleOpportunities>
  );
}

// "Responses received" on the sample (sample_received.ts), for a screenshot run's own pages. The
// query takes `programs=absent`, `wallet=none`, `empty=1`, `as=worker`, `one=1` (the first
// opportunity's responses) and `check=busy|report|failed`.

/** "Responses received", all of them or one opportunity's, on the sample. */
export function SampleReceivedRoute() {
  const [state, setState] = useState<ReturnType<typeof receivedQueryOf> | null>(null);
  useEffect(() => {
    setState(receivedQueryOf(new URLSearchParams(window.location.search)));
  }, []);
  return (
    <SampleOpportunities>
      <ReceivedFrame>
        {state ? (
          <ReceivedModelProvider value={sampleReceivedModel(state.q)}>
            <ReceivedBody initial={state.id} />
          </ReceivedModelProvider>
        ) : null}
      </ReceivedFrame>
    </SampleOpportunities>
  );
}

// "Send an opportunity privately" on the sample (sample_private.ts), for a screenshot run's own
// pages. The query takes `programs=absent`, `wallet=none`, `empty=1`, `as=worker` and `step=check`
// (the step that shows what will be sent, with the sample's words filled in).

/** "Send an opportunity privately", with its private opportunities, on the sample. */
export function SamplePrivateRoute() {
  const [state, setState] = useState<ReturnType<typeof privateQueryOf> | null>(null);
  useEffect(() => {
    setState(privateQueryOf(new URLSearchParams(window.location.search)));
  }, []);
  return (
    <SampleOpportunities>
      <PrivateFrame>
        {state ? (
          <PrivateModelProvider value={samplePrivateModel(state.q)}>
            <PrivateBody initial={SAMPLE_PRIVATE_FORM} initialChecked={state.check ? SAMPLE_PRIVATE_OPPORTUNITY : null} />
          </PrivateModelProvider>
        ) : null}
      </PrivateFrame>
    </SampleOpportunities>
  );
}
