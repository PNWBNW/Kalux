"use client";

// SAMPLE-FIXTURE-MARK-ASKS. A fixture for screenshots only: the "Your mark" and "Ask for your
// name" pages over made-up data, kept in memory. Imported by no route of the app (ask_pages.test.tsx
// checks it); a screenshot run adds its own page that uses SampleMarkAsksRoute, then removes it.
// The waiting mark is read by the app's own reader (readOwnMark) from a made-up explorer below. Building a token runs the app's own rule (planAsk) and keeps it in memory;
// nothing is signed or sent.
//
//   ?state=waiting    a mark waiting to be accepted (the default)
//   ?state=wouldnot   a waiting mark no page would show (made by a retired marker)
//   ?state=none       no mark on the name
//   ?state=noname     the account holds no name yet
//   ?programs=absent  the programs as they are on the real build today
//   ?role=worker      a person's account
//   ?wallet=off       Shield not connected

import { type ChainMark, type FetchLike, KIND_BUSINESS, MARKER_TRUSTED, MARKS_PROGRAM, NAMES_PROGRAM, NETWORKS, ZERO_ADDRESS, buildProgramTable, createExplorer, nameMappingKey, packMarkDomain } from "@kalux/chain";
import type { Name } from "@kalux/core";
import type { Role } from "@kalux/vault";
import { type ReactNode, Suspense, useEffect, useState } from "react";
import { type OwnMark, readOwnMark } from "../../marks/accept";
import { type Asks, type MarkAsk, planAsk } from "../../marks/ask";
import { AppShell } from "../app/AppShell";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { ASK } from "./ask_copy";
import { type MarkAsksModel, MarkAsksProvider } from "./ask_model";
import { AskNameFromAddress } from "./AskRoute";
import { YourMarkPage } from "./AskPages";

const DAY = 28_800;
const HEIGHT = 16_000_000;
const NAME = "sample-pine-bakery" as Name;
const DOMAIN = "sample-pine-bakery.com";
/** Made-up accounts: valid addresses nobody holds. */
const ME = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const MARKER = "aleo1dcqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq48vpzh";
const RETIRED = "aleo1duqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqnpuhcg";
const AT = Date.UTC(2026, 11, 1, 15, 0);

const SAMPLE_ASKS: readonly MarkAsk[] = [
  { kind: "mark", name: NAME, domain: DOMAIN, account: ME, network: "testnet", official: false, at: AT },
  { kind: "name", name: "sample-pine" as Name, domain: "sample-pine.com", account: ME, network: "testnet", official: true, at: AT - 3 * 86_400_000 },
];

/** A table with the names and marks programs present. Made-up pins: nothing here is ever signed. */
const TABLE = buildProgramTable("testnet", {
  [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [MARKS_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
});

const idOf = (program: typeof NAMES_PROGRAM | typeof MARKS_PROGRAM): string => {
  const e = TABLE[program];
  if (!e.present) throw new Error("sample");
  return e.id;
};

const markText = (m: ChainMark) =>
  `{\n  holder: ${m.holder},\n  by: ${m.by},\n  checks: ${m.checks}u8,\n  domain_len: ${m.domainLength}u16,\n  domain: [\n    ${m.domainFields.map((f) => `${f}field`).join(",\n    ")}\n  ],\n  evidence: ${m.evidence}field,\n  marked_at: ${m.markedAt}u32,\n  expires_at: ${m.expiresAt}u32,\n  accepted_at: ${m.acceptedAt}u32,\n  ended_at: ${m.endedAt}u32,\n  ended_by: ${m.endedBy ?? ZERO_ADDRESS}\n}`;

/** The sample chain: a waiting mark on the sample name (made by a retired marker for "wouldnot"), or none. */
function chainFor(state: string) {
  const key = nameMappingKey(NAME);
  const d = packMarkDomain(DOMAIN);
  if (!key.ok || !d.ok) throw new Error("sample");
  const marks = `program/${idOf(MARKS_PROGRAM)}/mapping/`;
  const names = `program/${idOf(NAMES_PROGRAM)}/mapping/`;
  const marked = HEIGHT - 2 * DAY;
  const answers = new Map<string, unknown>([
    ["block/height/latest", HEIGHT],
    [`${marks}markers/${MARKER}`, `{\n  added_at: ${HEIGHT - 400 * DAY}u32,\n  void_from: ${MARKER_TRUSTED}u32\n}`],
    [`${marks}markers/${RETIRED}`, `{\n  added_at: ${HEIGHT - 400 * DAY}u32,\n  void_from: ${HEIGHT - 10 * DAY}u32\n}`],
    [`${names}owner_of/${key.value}`, ME],
    [`${names}info/${key.value}`, `{\n  kind: ${KIND_BUSINESS}u8,\n  field_of_work: 4u8,\n  registered_at: ${HEIGHT - 300 * DAY}u32\n}`],
  ]);
  if (state === "waiting" || state === "wouldnot")
    answers.set(
      `${marks}marks/${key.value}`,
      markText({
        holder: ME,
        by: state === "wouldnot" ? RETIRED : MARKER,
        checks: 1 | 2,
        domainLength: d.value.length,
        domainFields: d.value.fields,
        evidence: 3_000_003n,
        markedAt: marked,
        expiresAt: marked + 365 * DAY,
        acceptedAt: 0,
        endedAt: 0,
        endedBy: null,
      }),
    );
  const base = `${NETWORKS.testnet.explorerBase}/`;
  const fetch: FetchLike = async (url) => {
    const path = decodeURIComponent(url.startsWith(base) ? url.slice(base.length) : url).replace(/^testnet\//, "");
    return new Response(JSON.stringify(answers.get(path) ?? null), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { explorer: createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, maxAttempts: 1, cacheMs: { mapping: 0, height: 0 } }), table: TABLE };
}

export function SampleMarkAsks({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState<URLSearchParams | null>(null);
  const [asks, setAsks] = useState<Asks>({ v: 1, asks: SAMPLE_ASKS });
  const [own, setOwn] = useState<OwnMark | undefined>(undefined);
  useEffect(() => setQuery(new URLSearchParams(window.location.search)), []);
  const state = query?.get("state") ?? "waiting";
  const absent = query?.get("programs") === "absent";
  const role: Role = query?.get("role") === "worker" ? "worker" : "business";
  const name = state === "noname" ? null : NAME;
  useEffect(() => {
    if (query === null) return;
    if (absent) return setOwn({ kind: "not_live" });
    if (name === null) return setOwn({ kind: "no_name" });
    void readOwnMark(chainFor(state), name, ME).then(setOwn);
  }, [query, absent, name, state]);
  const model: MarkAsksModel = {
    sample: true,
    role,
    name,
    wallet: ME,
    network: "testnet",
    marksLive: !absent,
    connected: query?.get("wallet") !== "off",
    busy: false,
    asks: query === null ? undefined : { v: 1, asks: name === null ? asks.asks.filter((a) => a.kind === "name") : asks.asks },
    own,
    pending: { kind: "none" },
    keep: async (input) => {
      const planned = planAsk(input, { role, name, wallet: ME }, "testnet", AT + 86_400_000);
      if (!planned.ok) return planned;
      setAsks((a) => ({ v: 1, asks: [planned.ask, ...a.asks.filter((x) => !(x.kind === planned.ask.kind && x.name === planned.ask.name && x.domain === planned.ask.domain))] }));
      return planned;
    },
    remove: async (ask) => {
      setAsks((a) => ({ v: 1, asks: a.asks.filter((x) => x !== ask) }));
      return { ok: true, line: ASK.request.removed };
    },
    accept: async () => ({ ok: false, line: "Sample: nothing was signed or sent." }),
    refresh: async () => undefined,
  };
  return (
    <AccountContextProvider value={sampleAccount(role)}>
      <MarkAsksProvider value={model}>{children}</MarkAsksProvider>
    </AccountContextProvider>
  );
}

/** An open account for the shell, with nothing in it: the pages read only the model above. */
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

export function SampleMarkAsksRoute({ view }: { view: "mine" | "name" }) {
  return (
    <SampleMarkAsks>
      <AppShell place="inside">
        {view === "mine" ? (
          <YourMarkPage />
        ) : (
          <Suspense fallback={null}>
            <AskNameFromAddress />
          </Suspense>
        )}
      </AppShell>
    </SampleMarkAsks>
  );
}
