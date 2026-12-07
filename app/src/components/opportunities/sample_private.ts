// SAMPLE-FIXTURE-OPPORTUNITY-PRIVATE. Data for screenshots and page tests only: a business's
// private opportunities, one sent to four businesses (one copy sent, one waiting for an answer to
// the hello, one that failed in Shield, one refused as a person's account) and one given up, plus
// businesses to pick from the directory, with no vault, no explorer and no Shield behind them. Only
// sample.tsx and tests import this file (a test checks it), so the real build leaves it out; a
// screenshot run adds pages of its own that use sample.tsx, builds, and removes them. Every page it
// fills carries the Sample label, and none of its buttons sends anything.

import { type LocalId, type Name, type Opportunity, localIdFrom, parseName, validateOpportunity } from "@kalux/core";
import type { UseWriteStage } from "@kalux/wallet";
import { EMPTY_FORM, type OpportunityForm } from "../../opportunities/form";
import type { PrivateKept, PrivateOpportunity } from "../../opportunities/private_kept";
import type { PrivateModel } from "./private_model";

const T0 = Date.UTC(2026, 11, 2, 16, 0, 0);
const DAY = 86_400_000;
/** This business: the same sample account the other opportunity fixtures use. */
const ME = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";

function must<T>(r: { ok: true; value: T } | { ok: false; reason?: unknown; problems?: unknown }): T {
  if (!r.ok) throw new Error(`sample: ${JSON.stringify(r)}`);
  return r.value;
}
const nm = (s: string): Name => must(parseName(s));
const lid = (fill: number): LocalId => must(localIdFrom(Uint8Array.from({ length: 16 }, (_, i) => (fill + i) % 251 || 1)));

/** The form as the sample business filled it in, for the step that checks what will be sent. */
export const SAMPLE_PRIVATE_FORM: OpportunityForm = {
  ...EMPTY_FORM,
  title: "Sample: cedar shake tear-offs to subcontract",
  area: "Sample Town",
  description: "Sample: three houses this spring, crews of four. Sample words only.",
  fieldOfWork: "roofing",
  kind: "subcontracting",
  direction: "offering",
  place: "on-site",
  valueType: "whole-job",
  currency: "usd",
  valueMin: "4000",
  valueMax: "6500",
};

export const SAMPLE_PRIVATE_OPPORTUNITY: Opportunity = must(
  validateOpportunity({
    title: SAMPLE_PRIVATE_FORM.title,
    area: SAMPLE_PRIVATE_FORM.area,
    description: SAMPLE_PRIVATE_FORM.description,
    fieldOfWork: "roofing",
    kind: "subcontracting",
    direction: "offering",
    place: "on-site",
    valueType: "whole-job",
    currency: "usd",
    valueMin: 400000,
    valueMax: 650000,
  }),
);

const SUPPLY: Opportunity = must(
  validateOpportunity({
    title: "Sample: spare scaffolding to lend",
    area: "",
    description: "Sample: forty frames, free to collect. Sample words only.",
    fieldOfWork: "none",
    kind: "supply",
    direction: "offering",
    place: "either",
    valueType: "not-shown",
  }),
);

const SENT: readonly PrivateOpportunity[] = [
  {
    id: "c2FtcGxlLXByaXZhdGUtMQ",
    opportunity: SUPPLY,
    to: [{ name: nm("sample-alder-framing"), conversationId: lid(31), state: "given_up", words: null, problem: null }],
    at: T0 - 3 * DAY,
  },
  {
    id: "c2FtcGxlLXByaXZhdGUtMg",
    opportunity: SAMPLE_PRIVATE_OPPORTUNITY,
    to: [
      { name: nm("sample-pine-builders"), conversationId: lid(41), state: "sent", words: lid(42), problem: null },
      { name: nm("sample-birch-roofs"), conversationId: lid(43), state: "hello", words: null, problem: null },
      { name: nm("sample-aspen-roof-co"), conversationId: lid(44), state: "failed", words: null, problem: "declined" },
      { name: nm("sample-ana-k"), conversationId: null, state: "refused", words: null, problem: "not_a_business" },
    ],
    at: T0,
  },
];

export const SAMPLE_PRIVATE_KEPT: PrivateKept = { v: 1, sent: SENT };

/** Businesses the sample directory offers to pick from. */
const LISTED: readonly Name[] = [nm("sample-pine-builders"), nm("sample-birch-roofs"), nm("sample-hazel-gutters")];

export type PrivateSampleQuery = {
  readonly as: "business" | "worker";
  readonly absent: boolean;
  readonly connected: boolean;
  readonly empty: boolean;
  readonly stage: UseWriteStage;
};

/** The sample model, as a page test or a screenshot page uses it. */
export function samplePrivateModel(q: PrivateSampleQuery): PrivateModel {
  const no = async () => ({ ok: false as const, reason: "closed_page" });
  return {
    sample: true,
    me: { address: ME, name: q.as === "business" ? nm("sample-cedar-roofing") : nm("sample-you"), kind: q.as === "business" ? "business" : "person" },
    kept: q.empty ? { v: 1, sent: [] } : SAMPLE_PRIVATE_KEPT,
    problem: null,
    live: !q.absent,
    directoryOpen: !q.absent,
    connected: !q.absent && q.connected,
    otherWallet: false,
    stage: q.stage,
    send: no,
    forward: no,
    giveUp: no,
    businessesFor: async () => ({ ok: true, names: LISTED, keptBack: 1 }),
  };
}

/** The query a screenshot page reads: `programs=absent`, `wallet=none`, `empty=1`, `as=worker`, `step=check`. */
export function privateQueryOf(p: URLSearchParams): { q: PrivateSampleQuery; check: boolean } {
  return {
    q: {
      as: p.get("as") === "worker" ? "worker" : "business",
      absent: p.get("programs") === "absent",
      connected: p.get("wallet") !== "none",
      empty: p.get("empty") === "1",
      stage: "idle",
    },
    check: p.get("step") === "check",
  };
}
