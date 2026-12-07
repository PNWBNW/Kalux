"use client";

// SAMPLE-FIXTURE-MARKER. A fixture for screenshots only: "Check a business" over made-up data, kept
// in memory. Imported by no route of the app (marker_pages.test.tsx checks it); a screenshot run
// adds its own pages that use SampleMarkerRoute, one per state, then removes them. The role, the
// plan and the records' states are read by the app's own logic from a made-up explorer below;
// nothing is kept in a vault, signed or sent. The state comes from the page's props, never from
// the address:
//
//   as="marker"    a marker (the default)
//   as="admin"     the admin, not a marker
//   as="both"      the admin, and a marker as well
//   as="not"       an account the admin never named
//   as="retired"   a retired marker
//   absent         the programs as they are on the real build today
//   walletOff      Shield not connected

import { type ChainMark, type FetchLike, KIND_BUSINESS, MARKER_TRUSTED, MARKS_PROGRAM, NAMES_PROGRAM, NETWORKS, ZERO_ADDRESS, buildProgramTable, createExplorer, nameMappingKey, packMarkDomain } from "@kalux/chain";
import { type MarkEvidence, type Name, markToken } from "@kalux/core";
import type { Role } from "@kalux/vault";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { type KeptEvidence, newEvidence } from "../../marks/evidence";
import { type KeptView, planMarkerMark, planUnmark, readKept } from "../../marks/marker";
import { planAddMarker, planKeepName, planRetireMarker } from "../../marks/marker_admin";
import { ADMIN_ACCOUNT, type MarkerRole, readMarkerRole } from "../../marks/marker_role";
import { AppShell } from "../app/AppShell";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { MarkerPage } from "./MarkerPage";
import { type ActResult, type MarkerModel, MarkerProvider } from "./marker_model";

const DAY = 28_800;
const HEIGHT = 16_000_000;
/** Made-up accounts: valid addresses nobody holds. */
const MARKER = "aleo1dcqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq48vpzh";
const RETIRED = "aleo1duqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqnpuhcg";
const NOBODY = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const BUSINESS = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const AT = Date.UTC(2026, 11, 1, 15, 0);
const NOT_SENT = "Sample: nothing was signed or sent.";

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

/** A record as a marker would have kept it, with a fixed salt so its commitment is fixed too. */
function sampleRecord(name: string, domain: string, fill: number, at: number): KeptEvidence {
  const token = markToken("testnet", name, BUSINESS);
  if (!token.ok) throw new Error("sample");
  const record: MarkEvidence = {
    v: 1,
    network: "testnet",
    name: name as Name,
    account: BUSINESS,
    marker: MARKER,
    checks: 1,
    domain: domain as MarkEvidence["domain"],
    height: HEIGHT - 3 * DAY,
    file: { url: `https://${domain}/.well-known/kalux.txt`, status: 200, redirect: null, redirectStatus: null, text: `${token.value}\n` },
    dns: null,
    register: "",
    contact: "Sample: the owner wrote in Messages.",
    notes: "",
  };
  const kept = newEvidence(record, 365, at, (n) => new Uint8Array(n).fill(fill));
  if (!kept) throw new Error("sample");
  return kept;
}

const KEPT: readonly KeptEvidence[] = [
  sampleRecord("sample-birch-tiles", "sample-birch-tiles.com", 3, AT),
  sampleRecord("sample-alder-signs", "sample-alder-signs.com", 5, AT - 9 * 86_400_000),
];

function chainFor(as: string) {
  const marks = `program/${idOf(MARKS_PROGRAM)}/mapping/`;
  const names = `program/${idOf(NAMES_PROGRAM)}/mapping/`;
  const key = (n: string) => {
    const k = nameMappingKey(n);
    if (!k.ok) throw new Error("sample");
    return k.value;
  };
  const answers = new Map<string, unknown>([
    ["block/height/latest", HEIGHT],
    [`${marks}markers/${MARKER}`, `{\n  added_at: ${HEIGHT - 400 * DAY}u32,\n  void_from: ${MARKER_TRUSTED}u32\n}`],
    [`${marks}markers/${RETIRED}`, `{\n  added_at: ${HEIGHT - 400 * DAY}u32,\n  void_from: ${HEIGHT - 10 * DAY}u32\n}`],
    [`${names}account_kind/${BUSINESS}`, `${KIND_BUSINESS}u8`],
  ]);
  if (as === "both") answers.set(`${marks}markers/${ADMIN_ACCOUNT}`, `{\n  added_at: ${HEIGHT - 400 * DAY}u32,\n  void_from: ${MARKER_TRUSTED}u32\n}`);
  for (const [i, e] of KEPT.entries()) {
    const k = key(e.record.name);
    const d = packMarkDomain(e.record.domain);
    if (!d.ok) throw new Error("sample");
    answers.set(`${names}owner_of/${k}`, BUSINESS);
    answers.set(`${names}info/${k}`, `{\n  kind: ${KIND_BUSINESS}u8,\n  field_of_work: 4u8,\n  registered_at: ${HEIGHT - 300 * DAY}u32\n}`);
    const marked = HEIGHT - 3 * DAY;
    answers.set(
      `${marks}marks/${k}`,
      markText({
        holder: BUSINESS,
        by: MARKER,
        checks: 1,
        domainLength: d.value.length,
        domainFields: d.value.fields,
        evidence: e.commitment,
        markedAt: marked,
        expiresAt: marked + 365 * DAY,
        acceptedAt: i === 1 ? marked + DAY : 0,
        endedAt: 0,
        endedBy: null,
      }),
    );
  }
  const k = key("sample-cedar-roofing");
  answers.set(`${names}owner_of/${k}`, BUSINESS);
  answers.set(`${names}info/${k}`, `{\n  kind: ${KIND_BUSINESS}u8,\n  field_of_work: 4u8,\n  registered_at: ${HEIGHT - 300 * DAY}u32\n}`);
  const base = `${NETWORKS.testnet.explorerBase}/`;
  const fetch: FetchLike = async (url) => {
    const path = decodeURIComponent(url.startsWith(base) ? url.slice(base.length) : url).replace(/^testnet\//, "");
    return new Response(JSON.stringify(answers.get(path) ?? null), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { explorer: createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, maxAttempts: 1, cacheMs: { mapping: 0, height: 0 } }), table: TABLE };
}

const walletOf = (as: string) => (as === "admin" || as === "both" ? ADMIN_ACCOUNT : as === "not" ? NOBODY : as === "retired" ? RETIRED : MARKER);

export type SampleMarkerState = { readonly as?: "marker" | "admin" | "both" | "not" | "retired"; readonly absent?: boolean; readonly walletOff?: boolean };

export function SampleMarker({ children, as = "marker", absent = false, walletOff = false }: SampleMarkerState & { children: ReactNode }) {
  const [role, setRole] = useState<MarkerRole | undefined>(undefined);
  const [kept, setKept] = useState<readonly KeptView[] | undefined>(undefined);
  const chain = useMemo(() => (absent ? null : chainFor(as)), [absent, as]);
  const wallet = walletOf(as);
  useEffect(() => {
    void readMarkerRole(chain, wallet).then(setRole);
    void readKept(chain, KEPT, wallet, { trusted: as !== "retired" && as !== "not" && as !== "admin" }).then(setKept);
  }, [chain, wallet]);
  const me = role?.kind === "read" ? role.account : null;
  const sent = async (): Promise<ActResult> => ({ ok: false, line: NOT_SENT });
  const model: MarkerModel = {
    sample: true,
    network: "testnet",
    marksLive: !absent,
    wallet,
    connected: !walletOff,
    busy: false,
    role,
    kept,
    planMark: (form) => planMarkerMark(chain, form, me),
    makeMark: sent,
    keepRecord: sent,
    makeKept: sent,
    planEnd: (name) => planUnmark(chain, name, me),
    end: sent,
    remove: sent,
    planAdd: (typed) => planAddMarker(chain, me, typed),
    add: sent,
    planRetire: (typed, from) => planRetireMarker(chain, me, typed, from),
    retire: sent,
    planKeep: (token) => planKeepName(chain, me, token),
    keep: sent,
    refresh: async () => undefined,
  };
  return (
    <AccountContextProvider value={sampleAccount("business")}>
      <MarkerProvider value={model}>{children}</MarkerProvider>
    </AccountContextProvider>
  );
}

/** An open account for the shell, with nothing in it: the page reads only the model above. */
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

export function SampleMarkerRoute(state: SampleMarkerState) {
  return (
    <SampleMarker {...state}>
      <AppShell place="inside">
        <MarkerPage />
      </AppShell>
    </SampleMarker>
  );
}

/** The business's token in the sample, for a screenshot run to paste. */
export const SAMPLE_MARKER_TOKEN = (() => {
  const t = markToken("testnet", "sample-cedar-roofing", BUSINESS);
  return t.ok ? t.value : "";
})();
