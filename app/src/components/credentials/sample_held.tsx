"use client";

// SAMPLE-FIXTURE-HELD. A fixture for screenshots only: a worker's "Your credentials" (three kept,
// one replaced, one withdrawn; one ask waiting; one arrived to keep), "Show a credential" with
// fields chosen, and "Check a credential" with a credential pasted, with no vault, no explorer
// and no Shield behind them. The credentials are made with core's own functions from made-up
// facts and a made-up seed, and the check runs core's two steps over a fixed chain view, so the
// words are the ones a reader would see. No route of the app imports this file (a test checks
// it), so the real build leaves it out; a screenshot run adds pages of its own that do, builds,
// and removes them. Every page it fills carries the Sample label.

import type { ReactNode } from "react";
import {
  type CredentialChainView,
  type CredentialFacts,
  type LocalId,
  type MessageId,
  type OpenedCredential,
  credentialOpening,
  holderLock,
  judgeCredential,
  parseCredentialOpening,
  parseLocalId,
  prepareCredential,
  presentCredential,
  presentationText,
  validateCredentialFacts,
} from "@kalux/core";
import { nameKey } from "@kalux/chain";
import type { Held, HeldRow } from "../../credentials/held";
import { checkPresentationText, readerWords } from "../../credentials/reader";
import { AppShell } from "../app/AppShell";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { CheckPageView, MinePage, ShowPageView } from "./HeldPages";
import type { HeldModel } from "./held_model";

/** Two public sample accounts: the business that vouched and the worker. */
const BUSINESS = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const WORKER = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const ISSUER_NAME = "cedar-roofing";
const T0 = Date.UTC(2026, 10, 3, 15, 0, 0);
const HEIGHT = 6_412_880;

const bytes = (start: number) => Uint8Array.from({ length: 32 }, (_, i) => (start + i) & 0xff);

function must<T>(r: { ok: true; value: T } | { ok: false; reason: unknown }): T {
  if (!r.ok) throw new Error(`sample: ${String(r.reason)}`);
  return r.value;
}

const lid = (n: number): LocalId => must(parseLocalId(n.toString(16).padStart(32, "0")));

const ROOFER = {
  kind: "employment",
  expires: "",
  fields: { role: "Crew lead, roofing", from: "2023-04", to: "", place: "Walla Walla", hours: "full-time", summary: "Led a crew of four on tear-offs and new roofs. Careful on ladders, and on time every day." },
};
const SLATE = { kind: "skill", expires: "2028-06", fields: { skill: "Slate roofing", level: "proficient", summary: "" } };
const GUTTERS = { kind: "contract", expires: "", fields: { work: "Gutter replacement on a warehouse", from: "2025-06", to: "2025-07", place: "Kennewick", summary: "" } };

/** A credential made with core's own functions, as the business's app and the worker's would. */
function opened(raw: unknown, n: number): OpenedCredential {
  const facts = must(validateCredentialFacts(raw) as { ok: true; value: CredentialFacts } | { ok: false; reason: unknown });
  const secret = bytes(n);
  const lock = must(holderLock(secret));
  const made = must(prepareCredential({ issuer: BUSINESS, issuerName: ISSUER_NAME, subject: WORKER, lock, facts, seed: bytes(100 + n) }));
  return must(parseCredentialOpening(credentialOpening({ ...made, secret })));
}

const KEPT = [
  { o: opened(ROOFER, 1), status: { state: "active", issuedAt: HEIGHT, changedAt: HEIGHT, name: "held" }, keptAt: T0 + 86_400_000 * 3 },
  { o: opened(SLATE, 2), status: { state: "replaced", issuedAt: HEIGHT - 9_000, changedAt: HEIGHT - 400, name: "held" }, keptAt: T0 },
  { o: opened(GUTTERS, 3), status: { state: "withdrawn", issuedAt: HEIGHT - 20_000, changedAt: HEIGHT - 2_000, name: "held" }, keptAt: T0 - 86_400_000 * 20 },
] as const;

const rows: HeldRow[] = KEPT.map((k, i) => ({
  ref: lid(10 + i),
  conversationId: lid(1),
  id: k.o.id.toString(10),
  kind: k.o.facts.kind,
  issuer: k.o.issuer,
  issuerName: k.o.issuerName,
  facts: k.o.facts,
  keptAt: k.keptAt,
  status: k.status as HeldRow["status"],
}));

const HELD_SAMPLE: Held = {
  ok: true,
  kept: rows,
  asks: [{ ref: lid(20), conversationId: lid(2), kind: "licence", askedAt: T0 + 86_400_000 * 4 }],
  arrived: [
    {
      messageId: "0".repeat(31).concat("9") as MessageId,
      request: "0".repeat(31).concat("8") as MessageId,
      state: "ready",
      issuerName: ISSUER_NAME,
      facts: must(validateCredentialFacts({ kind: "skill", expires: "", fields: { skill: "Flashing and valleys", level: "competent", summary: "" } }) as { ok: true; value: CredentialFacts } | { ok: false; reason: unknown }),
      id: 1n,
      told: false,
      conversationId: lid(1),
      them: BUSINESS,
    },
  ],
};

/** What the sample's chain says of each credential: its entry under the business's name, and the name still held. */
function chainView(text: string): CredentialChainView | null {
  const key = nameKey(ISSUER_NAME);
  if (!key.ok) return null;
  const c = checkPresentationText(text);
  if (!c.ok) return null;
  const k = KEPT.find((x) => x.o.id === c.value.id);
  if (!k) return { entry: null, issuerNameKey: key.value, nameOwner: BUSINESS, releasedBy: null, reserved: false, reservedFor: null, subjectIsBusiness: false, admin: "" };
  const status = k.status.state === "active" ? 1 : k.status.state === "replaced" ? 2 : 3;
  return {
    entry: { issuerKey: key.value, status, issuedAt: k.status.issuedAt, changedAt: k.status.changedAt },
    issuerNameKey: key.value,
    nameOwner: BUSINESS,
    releasedBy: null,
    reserved: false,
    reservedFor: null,
    subjectIsBusiness: false,
    admin: "",
  };
}

/** The sample's text to paste on the Check page: the roofing credential, four fields shown, the account named. */
export const SAMPLE_PRESENTATION = presentationText(must(presentCredential(KEPT[0].o, [1, 2, 3, 4], true)));

export function sampleHeldModel(kind: "person" | "business" = "person", absent = false): HeldModel {
  return {
    sample: true,
    open: !absent,
    kind,
    read: async () => HELD_SAMPLE,
    credential: async (ref) => {
      const row = rows.find((r) => r.ref === ref);
      if (!row) return { ok: false, reason: "no_credential" };
      const { status: _status, ...rest } = row;
      return { ok: true, row: rest };
    },
    show: async (ref, chosen, bind) => {
      const k = KEPT[rows.findIndex((r) => r.ref === ref)];
      if (!k) return { ok: false, reason: "no_credential" };
      const p = presentCredential(k.o, chosen, bind);
      return p.ok ? { ok: true, presentation: p.value, text: presentationText(p.value) } : p;
    },
    check: async (text) => {
      const first = checkPresentationText(text);
      if (!first.ok) return { state: "refused", reason: first.reason };
      if (absent) return { state: "unknown", reason: "not_live" };
      const view = chainView(text);
      if (!view) return { state: "unknown", reason: "unreadable" };
      const judged = judgeCredential(first.value, view, { where: "pasted", sender: null, today: "2026-12", known: [] });
      return judged.ok ? { state: "checked", report: judged.value, words: readerWords(judged.value) } : { state: "refused", reason: judged.reason };
    },
  };
}

export const SAMPLE_SHOW_REF = rows[0]!.ref;

function sampleAccount(door: "worker" | "business"): AccountContext {
  const nothing = async () => {};
  return {
    status: "in",
    step: "done",
    facts: { door, setup: null, profile: null, namesOpen: true },
    session: null,
    state: null,
    problem: null,
    rememberedUntil: null,
    door,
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

export type SampleHeldView = "mine" | "show" | "check";

/** One of the worker's credentials pages on the sample, as a screenshot run's own pages use them: as a person or a business, with the programs present or absent. */
export function SampleHeldRoute({ view, as = "person", absent = false }: { view: SampleHeldView; as?: "person" | "business"; absent?: boolean }) {
  const model = sampleHeldModel(as, absent);
  let page: ReactNode;
  if (view === "mine") page = <MinePage model={model} />;
  else if (view === "show") page = <ShowPageView model={model} credentialRef={SAMPLE_SHOW_REF} initial={[1, 2, 3, 4]} />;
  else page = <CheckPageView model={model} initial={SAMPLE_PRESENTATION} />;
  return (
    <AccountContextProvider value={sampleAccount(as === "business" ? "business" : "worker")}>
      <AppShell place="inside">{page}</AppShell>
    </AccountContextProvider>
  );
}
