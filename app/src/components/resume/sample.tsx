"use client";

// SAMPLE-FIXTURE-RESUME. A fixture for screenshots only: a made-up resume kept in memory, with a
// made-up commitment, and facts shown from it for the reader's page. No vault, no network. No
// route of the app imports this file (a test checks it), so the real build leaves it out; a
// screenshot run adds pages of its own that do, builds, and removes them. Every page it fills
// carries the Sample label, and nothing it does is kept.

import type { Role } from "@kalux/vault";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { type Edit, type Kept, editKept, showKept } from "../../resume/service";
import { validateResume } from "@kalux/core";
import { AppShell } from "../app/AppShell";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { CheckBody } from "./CheckPage";
import { ResumeBody } from "./ResumePage";
import { ShowBody } from "./ShowPage";
import { type ResumeModel, ResumeModelProvider } from "./model";

const FACTS = [
  { kind: "headline", fields: { text: "Sample: carpenter with six years on decks, stairs and trim." } },
  { kind: "experience", fields: { role: "Carpenter", employer: "Sample Pine Builders", place: "Redmond, Oregon", from: "2020-04", summary: "Decks, stairs and finish trim on new homes." } },
  { kind: "experience", fields: { role: "Framing helper", employer: "Sample Ridge Homes", place: "Bend, Oregon", from: "2018-06", to: "2020-03" } },
  { kind: "education", fields: { course: "Carpentry, first year", school: "Sample Valley College", year: "2018" } },
  { kind: "licence", fields: { name: "Forklift operator", issuer: "Sample Safety Council", expires: "2027-05" } },
  { kind: "skill", fields: { name: "Finish carpentry" } },
  { kind: "skill", fields: { name: "Reading plans" } },
  { kind: "language", fields: { name: "Spanish", level: "conversational" } },
  { kind: "availability", fields: { job_kind: "full-time", from: "2027-01" } },
  { kind: "contact", fields: { method: "email", value: "sample-ana@example.com" } },
];

/** Made-up seed and places: the sample's root is the same on every run. */
const SEED = Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + 11) & 0xff);
const PLACES = [41, 7, 58, 23, 2, 36, 50, 14, 29, 63];

function sampleKept(empty: boolean): Kept {
  if (empty) return { facts: [], commitment: null };
  const r = validateResume({ facts: FACTS });
  if (!r.ok) throw new Error("sample resume");
  return { facts: r.value.facts, commitment: { seed: SEED, places: PLACES } };
}

/** What the sample's reader page is given: facts shown from the sample resume, as they are, or changed. */
export function sampleDisclosure(kind: "good" | "tampered" | "empty"): string {
  const shown = showKept(sampleKept(false), [1, 2, 4, 5]);
  if (!shown.ok) throw new Error("sample disclosure");
  const d = JSON.parse(shown.value.text) as { facts: { fact: string }[] };
  if (kind === "empty") return JSON.stringify({ ...d, facts: [] });
  if (kind === "tampered") {
    // The second fact swapped for the first one's words: its salt and path no longer lead to the root.
    const first = d.facts[0] as { fact: string };
    return JSON.stringify({ ...d, facts: d.facts.map((f, i) => (i === 1 ? { ...f, fact: first.fact } : f)) });
  }
  return shown.value.text;
}

function sampleAccount(role: Role): AccountContext {
  const nothing = async () => {};
  return {
    status: "in",
    step: "done",
    facts: { door: role, setup: null, profile: null, namesOpen: true },
    session: { role },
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

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** The sample model: the sample resume in memory, changed by the same edits the vault service makes. */
export function useSampleModel(role: Role, empty: boolean, damaged = false): ResumeModel {
  const [kept, setKept] = useState<Kept>(() => sampleKept(empty));
  const edit = useCallback(
    async (change: Edit) => {
      const out = editKept(kept, kept.facts, change, random);
      if (out.ok) setKept(out.kept);
      return out;
    },
    [kept],
  );
  return { sample: true, role, kept: damaged ? null : kept, problem: damaged ? "damaged" : null, edit };
}

/** A sample model for a test, with no React state: edits are refused. */
export function sampleModel(role: Role, empty = false): ResumeModel {
  return { sample: true, role, kept: sampleKept(empty), problem: null, edit: async () => ({ ok: false, reason: "unexpected" }) };
}

type Query = { role: Role; empty: boolean; damaged: boolean; pick: number[]; check: "good" | "tampered" | "empty" | null };

function readQuery(): Query {
  const q = new URLSearchParams(window.location.search);
  const as = q.get("as");
  const role: Role = as === "business" || as === "customer" ? as : "worker";
  const pick = (q.get("pick") ?? "")
    .split(",")
    .filter((s) => /^\d+$/.test(s))
    .map(Number);
  const c = q.get("case");
  return { role, empty: q.get("empty") === "1", damaged: q.get("damaged") === "1", pick, check: c === "good" || c === "tampered" || c === "empty" ? c : null };
}

function Body({ view, query }: { view: "mine" | "show" | "check"; query: Query }) {
  const model = useSampleModel(query.role, query.empty, query.damaged);
  let body: ReactNode;
  if (view === "mine") body = <ResumeBody />;
  else if (view === "show") body = <ShowBody initialChosen={query.pick} />;
  else body = <CheckBody initial={query.check ? sampleDisclosure(query.check) : undefined} />;
  return <ResumeModelProvider value={model}>{body}</ResumeModelProvider>;
}

/** The sample's pages, as a screenshot run's own pages use them. */
export function SampleResumeRoute({ view }: { view: "mine" | "show" | "check" }) {
  const [query, setQuery] = useState<Query | null>(null);
  useEffect(() => setQuery(readQuery()), []);
  return (
    <AccountContextProvider value={sampleAccount(query?.role ?? "worker")}>
      <AppShell place="inside">{query ? <Body view={view} query={query} /> : null}</AppShell>
    </AccountContextProvider>
  );
}
