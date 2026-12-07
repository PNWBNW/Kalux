// SAMPLE-FIXTURE-MARKS. Made-up marks for the mark label's tests and screenshots, never for the
// real build: a chain in which the names and marks programs are present, with one mark of each
// case a page meets, under the names the other samples show (the sample board and directory, the
// sample conversation). Only tests and sample_source.ts import this file, and nothing imports
// sample_source.ts: the screenshot run copies it over source.ts in a throwaway copy of the app
// (marks.test.tsx holds that, and that the exported site holds none of it). Every domain starts
// with "sample-".
//
//   sample-cedar-roofing  a mark that shows: the website check (sample-cedar-roofing.com)
//   sample-valley-farms   a mark that shows: the DNS check and the judged domain, with an end by a
//                         marker the admin retired before it, which does not count
//   cedar-roofing         a mark that shows, on the sample conversation (held by its other side)
//   sample-harbor-cafe    the mark's read fails: "could not check"
//   sample-north-clinic   no mark; the admin kept the name for the account that holds it (D14)
//   sample-old-mill       a mark for an account that held the name before: shows nowhere (rule 3)

import {
  type ChainContext,
  type ChainMark,
  type FetchLike,
  MARKER_TRUSTED,
  MARKS_PROGRAM,
  NAMES_PROGRAM,
  NETWORKS,
  type ProgramTable,
  ZERO_ADDRESS,
  buildProgramTable,
  createExplorer,
  nameMappingKey,
  packMarkDomain,
} from "@kalux/chain";

/** A table in which the names and marks programs are present. Editions and hashes are made up: nothing here is ever signed. */
export const MARKS_SAMPLE_TABLE: ProgramTable = buildProgramTable("testnet", {
  [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [MARKS_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
});

export const SAMPLE_MARK_HEIGHT = 16_000_000;
const DAY = 28_800;
const H = SAMPLE_MARK_HEIGHT;

/** The sample businesses' accounts, the same as the sample board's and directory's. */
export const SAMPLE_MARK_ACCOUNTS = {
  cedar: "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px",
  harbor: "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg",
  valley: "aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6",
  clinic: "aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e",
} as const;

/** An account that held the old mill's name before it moved (a valid address nobody holds). */
export const SAMPLE_EARLIER_HOLDER = "aleo10qqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqvgf4ec";

/** Two made-up marker accounts: one trusted, one the admin retired. Valid addresses nobody holds. */
export const SAMPLE_MARKER = "aleo1dcqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq48vpzh";
export const SAMPLE_RETIRED_MARKER = "aleo1duqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqnpuhcg";
export const SAMPLE_RETIRED_FROM = H - 10 * DAY;


type SampleMark = { name: string; holder: string; owner: string; checks: number; domain: string | null; endedBy?: string; endedAt?: number };

export const SAMPLE_MARKS: readonly SampleMark[] = [
  { name: "sample-cedar-roofing", holder: SAMPLE_MARK_ACCOUNTS.cedar, owner: SAMPLE_MARK_ACCOUNTS.cedar, checks: 1, domain: "sample-cedar-roofing.com" },
  { name: "sample-valley-farms", holder: SAMPLE_MARK_ACCOUNTS.valley, owner: SAMPLE_MARK_ACCOUNTS.valley, checks: 2 | 4, domain: "sample-valley-farms.com", endedBy: SAMPLE_RETIRED_MARKER, endedAt: H - 5 * DAY },
  { name: "cedar-roofing", holder: SAMPLE_MARK_ACCOUNTS.harbor, owner: SAMPLE_MARK_ACCOUNTS.harbor, checks: 1 | 2, domain: "sample-cedar-roofing.org" },
  { name: "sample-old-mill", holder: SAMPLE_EARLIER_HOLDER, owner: SAMPLE_MARK_ACCOUNTS.cedar, checks: 1, domain: "sample-old-mill.com" },
];

/** The names whose mark read fails in the sample. */
export const SAMPLE_FAILING = ["sample-harbor-cafe"] as const;
/** Kept by the admin for the account that holds it, with no mark. */
export const SAMPLE_KEPT = { name: "sample-north-clinic", account: SAMPLE_MARK_ACCOUNTS.clinic } as const;

const must = <T>(r: { ok: true; value: T } | { ok: false; reason: string }): T => {
  if (!r.ok) throw new Error(`sample marks: ${r.reason}`);
  return r.value;
};

const idOf = (program: typeof NAMES_PROGRAM | typeof MARKS_PROGRAM): string => {
  const e = MARKS_SAMPLE_TABLE[program];
  if (!e.present) throw new Error("sample marks: table");
  return e.id;
};

/** A Mark as the explorer returns one. */
export function markValueText(m: ChainMark): string {
  return `{\n  holder: ${m.holder},\n  by: ${m.by},\n  checks: ${m.checks}u8,\n  domain_len: ${m.domainLength}u16,\n  domain: [\n    ${m.domainFields.map((f) => `${f}field`).join(",\n    ")}\n  ],\n  evidence: ${m.evidence}field,\n  marked_at: ${m.markedAt}u32,\n  expires_at: ${m.expiresAt}u32,\n  accepted_at: ${m.acceptedAt}u32,\n  ended_at: ${m.endedAt}u32,\n  ended_by: ${m.endedBy ?? ZERO_ADDRESS}\n}`;
}

const markerText = (voidFrom: number) => `{\n  added_at: ${H - 400 * DAY}u32,\n  void_from: ${voidFrom}u32\n}`;
const infoText = `{\n  kind: 1u8,\n  field_of_work: 4u8,\n  registered_at: ${H - 300 * DAY}u32\n}`;

/** The explorer paths of one name's mark, owner, info and reservation. */
export function samplePaths(name: string): { mark: string; owner: string; info: string; reservedFor: string } {
  const key = must(nameMappingKey(name));
  const names = `program/${idOf(NAMES_PROGRAM)}/mapping/`;
  return { mark: `program/${idOf(MARKS_PROGRAM)}/mapping/marks/${key}`, owner: `${names}owner_of/${key}`, info: `${names}info/${key}`, reservedFor: `${names}reserved_for/${key}` };
}

/** The explorer path of one marker's entry. */
export const markerPath = (account: string): string => `program/${idOf(MARKS_PROGRAM)}/mapping/markers/${account}`;

/** Every answer of the sample, by explorer path (without the network's base). */
export function sampleMarkAnswers(): Map<string, string | number> {
  const out = new Map<string, string | number>();
  out.set("block/height/latest", H);
  out.set(markerPath(SAMPLE_MARKER), markerText(MARKER_TRUSTED));
  out.set(markerPath(SAMPLE_RETIRED_MARKER), markerText(SAMPLE_RETIRED_FROM));
  SAMPLE_MARKS.forEach((s, i) => {
    const d = must(packMarkDomain(s.domain));
    const marked = H - (30 + i) * DAY;
    const mark: ChainMark = {
      holder: s.holder,
      by: SAMPLE_MARKER,
      checks: s.checks,
      domainLength: d.length,
      domainFields: d.fields,
      evidence: 1_000_003n + BigInt(i),
      markedAt: marked,
      expiresAt: marked + 365 * DAY,
      acceptedAt: marked + DAY,
      endedAt: s.endedAt ?? 0,
      endedBy: s.endedBy ?? null,
    };
    const p = samplePaths(s.name);
    out.set(p.mark, markValueText(mark));
    out.set(p.owner, s.owner);
    out.set(p.info, infoText);
  });
  const kept = samplePaths(SAMPLE_KEPT.name);
  out.set(kept.owner, SAMPLE_KEPT.account);
  out.set(kept.info, infoText);
  out.set(kept.reservedFor, SAMPLE_KEPT.account);
  return out;
}

/**
 * Adds to `answers` a mark for `name` made by the trusted sample marker and accepted, with the name
 * held by `holder` as a business, and `reserved_for` naming `keptFor` when given (tests).
 */
export function addSampleMark(answers: Map<string, string | number>, name: string, m: { holder: string; checks: number; domain: string | null; keptFor?: string }): Map<string, string | number> {
  const d = must(packMarkDomain(m.domain));
  const marked = H - 20 * DAY;
  const p = samplePaths(name);
  answers.set(
    p.mark,
    markValueText({ holder: m.holder, by: SAMPLE_MARKER, checks: m.checks, domainLength: d.length, domainFields: d.fields, evidence: 2_000_003n, markedAt: marked, expiresAt: marked + 365 * DAY, acceptedAt: marked + DAY, endedAt: 0, endedBy: null }),
  );
  answers.set(p.owner, m.holder);
  answers.set(p.info, infoText);
  if (m.keptFor !== undefined) answers.set(p.reservedFor, m.keptFor);
  return answers;
}

export type SampleMarksOptions = {
  readonly delayMs?: number;
  /** Paths to answer with this status in place of their value (the failing names' mark reads are added). */
  readonly statuses?: Readonly<Record<string, number>>;
  /** Every path asked, in order. */
  readonly asked?: string[];
  readonly answers?: ReadonlyMap<string, string | number>;
  readonly table?: ProgramTable;
};

/** The sample chain: an explorer that answers from the sample (unknown paths answer `200 null`, as the real one does). */
export function sampleMarksChain(options: SampleMarksOptions = {}): ChainContext {
  const answers = options.answers ?? sampleMarkAnswers();
  const statuses: Record<string, number> = { ...options.statuses };
  for (const name of SAMPLE_FAILING) statuses[samplePaths(name).mark] ??= 503;
  const base = `${NETWORKS.testnet.explorerBase}/`;
  const fetch: FetchLike = async (url, init) => {
    const path = decodeURIComponent(url.startsWith(base) ? url.slice(base.length) : url);
    options.asked?.push(path);
    if (options.delayMs) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, options.delayMs);
        init.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    }
    const status = statuses[path];
    if (status !== undefined) return new Response(JSON.stringify({ message: "sample" }), { status, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify(answers.has(path) ? answers.get(path) : null), { status: 200, headers: { "content-type": "application/json" } });
  };
  const explorer = createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, maxAttempts: 1, cacheMs: { mapping: 0, height: 0 } });
  return { explorer, table: options.table ?? MARKS_SAMPLE_TABLE };
}
