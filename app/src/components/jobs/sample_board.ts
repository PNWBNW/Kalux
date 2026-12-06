// A made-up board for the tests and for the sample build, never for the real one.
//
// It answers the explorer's requests from a table of sample postings, written in exactly the form
// the jobs and names programs store, so every page reads them through @kalux/chain's own readers.
// Every title starts with "Sample", every business name with "sample-".
//
// The real build never holds this file: only sample_source.ts imports it, and that file is used
// only in the browser tests' throwaway copy of the app, never in the app itself
// (jobs.test.tsx holds that).

import {
  BLOCKS_PER_DAY,
  type ChainContext,
  type Explorer,
  type FetchLike,
  JOBS_PROGRAM,
  NAMES_PROGRAM,
  NETWORKS,
  type ProgramTable,
  buildProgramTable,
  businessSlotText,
  createExplorer,
  nameInput,
  nameMappingKey,
  packBytes,
  postingIdToField,
  postingKeyText,
  preparePostingBody,
  publicKeyToFields,
} from "@kalux/chain";
import { type PostingFacts, type PostingId, encodePostingBody, parsePostingId, postingFactCodes } from "@kalux/core";
import { fromHex, hybridOffer } from "@kalux/crypto";
import { sampleBlockAnswer } from "../when/sample_blocks";

/** A table in which the names and jobs programs are present. The editions and hashes are made up: nothing here is ever signed. */
export const SAMPLE_TABLE: ProgramTable = buildProgramTable("testnet", {
  [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [JOBS_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
});

const idOf = (table: ProgramTable, program: typeof NAMES_PROGRAM | typeof JOBS_PROGRAM): string => {
  const entry = table[program];
  return entry.present ? entry.id : "";
};

/** Five valid Aleo addresses that belong to nobody this app knows. */
export const SAMPLE_ACCOUNTS = [
  "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px",
  "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg",
  "aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6",
  "aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e",
  "aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc",
] as const;

/** P-256's base point, compressed: a valid hiring key that opens nothing anyone holds. */
const SAMPLE_KEY = fromHex("036b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296") as Uint8Array;
/** The ML-KEM-768 half of the sample hiring key, from a seed written here: a sample, never a key anyone uses. */
const SAMPLE_EK = hybridOffer(SAMPLE_KEY, new Uint8Array(64).fill(0x5a)).subarray(34);

export type SamplePosting = {
  readonly poster: string;
  readonly business: string;
  readonly id: PostingId;
  readonly title: string;
  readonly location: string;
  readonly description: string;
  readonly facts: PostingFacts;
  /** Posted this many blocks before the board's height. */
  readonly postedBlocksAgo: number;
  /** How many days it was posted for. */
  readonly days: number;
  /** As stored: 1 open, 2 closed, 3 removed. */
  readonly status?: 1 | 2 | 3;
  /** Store a body no reader can decode. */
  readonly brokenBody?: boolean;
};

/** A posting id from a small number, so samples are easy to tell apart. */
export function sampleId(n: number): PostingId {
  const id = parsePostingId(`${(n % 256).toString(16).padStart(2, "0")}${"5a".repeat(30)}`);
  if (!id.ok) throw new Error("not an id");
  return id.value;
}

const fieldsText = (fields: readonly bigint[], indent: string) => `[\n${fields.map((f) => `${indent}  ${f}field`).join(",\n")}\n${indent}]`;
const struct = (members: Record<string, string>) => `{\n${Object.entries(members).map(([n, v]) => `  ${n}: ${v}`).join(",\n")}\n}`;

/** The explorer's answers for a set of postings: a map from the path after the network's base to its JSON value. */
export async function sampleAnswers(postings: readonly SamplePosting[], height: number, options: { table?: ProgramTable; owners?: Readonly<Record<string, string>> } = {}): Promise<Map<string, unknown>> {
  const table = options.table ?? SAMPLE_TABLE;
  const jobs = `program/${idOf(table, JOBS_PROGRAM)}/mapping/`;
  const names = `program/${idOf(table, NAMES_PROGRAM)}/mapping/`;
  const out = new Map<string, unknown>();
  out.set("block/height/latest", height);
  const key = publicKeyToFields(SAMPLE_KEY);
  if (!key.ok) throw new Error("bad key");
  const ek = packBytes(SAMPLE_EK, 51);
  if (!ek.ok) throw new Error("bad ML-KEM key");
  const perPoster = new Map<string, number>();
  for (const [index, p] of postings.entries()) {
    const keyText = postingKeyText(p.poster, postingIdToField(p.id));
    const business = nameInput(p.business);
    const owner = nameMappingKey(p.business);
    if (keyText === null || !business.ok || !owner.ok) throw new Error(`bad sample: ${p.title}`);
    const bytes = encodePostingBody({ hiringKey: SAMPLE_KEY, title: p.title, location: p.location, description: p.description });
    if (!bytes.ok) throw new Error(`bad sample body: ${p.title}`);
    const body = await preparePostingBody(bytes.value);
    if (!body.ok) throw new Error(`sample body does not fit: ${p.title}`);
    const postedAt = height - p.postedBlocksAgo;
    const expiresAt = postedAt + p.days * BLOCKS_PER_DAY;
    const codes = postingFactCodes(p.facts);
    out.set(
      `${jobs}postings/${keyText}`,
      struct({
        business: business.value,
        business_key: owner.value,
        poster: p.poster,
        work_kind: `${codes.jobKind}u8`,
        place: `${codes.placeType}u8`,
        pay_type: `${codes.payType}u8`,
        currency: `${codes.currency}u8`,
        pay_min: `${codes.payMinCents}u64`,
        pay_max: `${codes.payMaxCents}u64`,
        field_of_work: `${codes.fieldOfWork}u8`,
        hiring_key: fieldsText(key.value, "  "),
        posted_at: `${postedAt}u32`,
        updated_at: `${postedAt}u32`,
        expires_at: `${expiresAt}u32`,
        status: `${p.status ?? 1}u8`,
      }),
    );
    out.set(
      `${jobs}bodies/${keyText}`,
      p.brokenBody ? struct({ length: "5u16", words: fieldsText(Array.from({ length: 48 }, (_, i) => (i === 0 ? 0x0504030201n : 0n)), "  ") }) : struct({ length: `${body.value.length}u16`, words: fieldsText(body.value.fields, "  ") }),
    );
    out.set(`${jobs}hiring_kems/${keyText}`, struct({ alg: "1u8", length: `${ek.value.length}u16`, words: fieldsText(ek.value.fields, "  ") }));
    out.set(`${jobs}board_at/${index}u32`, struct({ poster: p.poster, id: `${postingIdToField(p.id)}field` }));
    const slot = perPoster.get(p.poster) ?? 0;
    perPoster.set(p.poster, slot + 1);
    const slotKey = businessSlotText(p.poster, slot);
    if (slotKey === null) throw new Error("bad slot");
    out.set(`${jobs}business_at/${slotKey}`, `${postingIdToField(p.id)}field`);
    out.set(`${names}owner_of/${owner.value}`, options.owners?.[p.business] ?? p.poster);
  }
  for (const [poster, count] of perPoster) out.set(`${jobs}business_count/${poster}`, `${count}u32`);
  if (postings.length > 0) out.set(`${jobs}board_count/0u8`, `${postings.length}u32`);
  return out;
}

export type ScriptOptions = {
  /** Milliseconds before each answer, so a loading state can be seen. */
  readonly delayMs?: number;
  /** Paths to answer with this HTTP status in place of their value. */
  readonly statuses?: Readonly<Record<string, number>>;
  /** Every path asked, in order. */
  readonly asked?: string[];
  /** The moment the sample's latest block was made, in seconds (now when left out). */
  readonly nowSeconds?: number;
  readonly table?: ProgramTable;
};

/** An explorer that answers from `answers` (unknown paths answer `200 null`, as the real one does), and the context to read it by. */
export function scriptedChain(answers: ReadonlyMap<string, unknown>, options: ScriptOptions = {}): ChainContext & { explorer: Explorer } {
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
    const status = options.statuses?.[path];
    if (status !== undefined) return new Response(JSON.stringify({ message: "scripted" }), { status, headers: { "content-type": "application/json" } });
    const block = sampleBlockAnswer(path, Number(answers.get("block/height/latest") ?? 0), options.nowSeconds ?? Math.floor(Date.now() / 1000));
    const body = block !== undefined ? block : answers.has(path) ? answers.get(path) : null;
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  const explorer = createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, maxAttempts: 1, cacheMs: { mapping: 0, height: 0 } });
  return { explorer, table: options.table ?? SAMPLE_TABLE };
}

// The sample board: about thirty postings from five businesses, with one of each case the board
// must handle (a body that cannot be read, a name no longer held, a removed, a closed and an
// expired posting).

/** The board's height in the sample. */
export const SAMPLE_HEIGHT = 4_200_000;
const HOUR = BLOCKS_PER_DAY / 24;
const DAY = BLOCKS_PER_DAY;

const [CEDAR, HARBOR, VALLEY, CLINIC, MILL] = SAMPLE_ACCOUNTS;

type Line = [business: string, poster: string, title: string, location: string, facts: PostingFacts, ago: number, extra?: Partial<SamplePosting>];

const hourly = (lo: number, hi: number) => ({ type: "hourly", currency: "usd", minCents: lo * 100, maxCents: hi * 100 }) as const;
const none = { type: "not-shown", currency: "none", minCents: 0, maxCents: 0 } as const;

const LINES: readonly Line[] = [
  ["sample-cedar-roofing", CEDAR, "Painter, exterior trim", "Sisters, Oregon", { fieldOfWork: "painting", jobKind: "seasonal", placeType: "on-site", pay: hourly(24, 30) }, 30 * DAY],
  ["sample-cedar-roofing", CEDAR, "Roofer, cedar shake and metal", "Bend, Oregon", { fieldOfWork: "roofing", jobKind: "full-time", placeType: "on-site", pay: hourly(28, 36) }, 30 * DAY - 2 * HOUR],
  ["sample-harbor-cafe", HARBOR, "Line cook, breakfast shift", "Astoria, Oregon", { fieldOfWork: "food-service", jobKind: "part-time", placeType: "on-site", pay: hourly(19, 22) }, 27 * DAY],
  ["sample-valley-farms", VALLEY, "Harvest crew, apples and pears", "Hood River, Oregon", { fieldOfWork: "farming", jobKind: "seasonal", placeType: "on-site", pay: { type: "daily", currency: "usd", minCents: 18_000, maxCents: 22_000 } }, 25 * DAY],
  ["sample-north-clinic", CLINIC, "Medical receptionist", "Tacoma, Washington", { fieldOfWork: "health-care", jobKind: "full-time", placeType: "on-site", pay: { type: "yearly", currency: "usd", minCents: 4_200_000, maxCents: 4_800_000 } }, 24 * DAY],
  ["sample-cedar-roofing", CEDAR, "Gutter installer", "Redmond, Oregon", { fieldOfWork: "roofing", jobKind: "contract", placeType: "on-site", pay: { type: "whole-job", currency: "usd", minCents: 90_000, maxCents: 90_000 } }, 22 * DAY],
  ["sample-harbor-cafe", HARBOR, "Barista", "Astoria, Oregon", { fieldOfWork: "food-service", jobKind: "part-time", placeType: "on-site", pay: none }, 21 * DAY],
  ["sample-valley-farms", VALLEY, "Tractor driver", "The Dalles, Oregon", { fieldOfWork: "farming", jobKind: "seasonal", placeType: "on-site", pay: hourly(21, 25) }, 20 * DAY, { status: 2 }],
  ["sample-north-clinic", CLINIC, "Billing and coding assistant", "", { fieldOfWork: "bookkeeping", jobKind: "part-time", placeType: "remote", pay: hourly(24, 30) }, 19 * DAY],
  ["sample-old-mill", MILL, "Sawmill helper", "Coos Bay, Oregon", { fieldOfWork: "welding", jobKind: "full-time", placeType: "on-site", pay: hourly(20, 24) }, 18 * DAY],
  ["sample-cedar-roofing", CEDAR, "Office coordinator", "Bend, Oregon", { fieldOfWork: "roofing", jobKind: "full-time", placeType: "hybrid", pay: { type: "monthly", currency: "usd", minCents: 380_000, maxCents: 420_000 } }, 17 * DAY],
  ["sample-harbor-cafe", HARBOR, "Catering assistant for summer events", "Seaside, Oregon", { fieldOfWork: "catering", jobKind: "temporary", placeType: "on-site", pay: hourly(20, 20) }, 16 * DAY],
  ["sample-valley-farms", VALLEY, "Orchard pruner", "Hood River, Oregon", { fieldOfWork: "tree-care", jobKind: "seasonal", placeType: "on-site", pay: hourly(19, 23) }, 15 * DAY, { brokenBody: true }],
  ["sample-north-clinic", CLINIC, "Home care aide", "Olympia, Washington", { fieldOfWork: "home-care", jobKind: "part-time", placeType: "on-site", pay: hourly(22, 26) }, 14 * DAY],
  ["sample-cedar-roofing", CEDAR, "Roofing apprentice", "Bend, Oregon", { fieldOfWork: "roofing", jobKind: "apprenticeship", placeType: "on-site", pay: { type: "weekly", currency: "usd", minCents: 72_000, maxCents: 88_000 } }, 13 * DAY],
  ["sample-harbor-cafe", HARBOR, "Dishwasher, evenings", "Astoria, Oregon", { fieldOfWork: "food-service", jobKind: "part-time", placeType: "on-site", pay: hourly(18, 18) }, 12 * DAY, { status: 3 }],
  ["sample-valley-farms", VALLEY, "Farm bookkeeper", "", { fieldOfWork: "bookkeeping", jobKind: "contract", placeType: "remote", pay: none }, 11 * DAY],
  ["sample-north-clinic", CLINIC, "Night cleaner", "Tacoma, Washington", { fieldOfWork: "cleaning", jobKind: "part-time", placeType: "on-site", pay: hourly(20, 23) }, 10 * DAY],
  ["sample-cedar-roofing", CEDAR, "Welder for roof brackets", "Prineville, Oregon", { fieldOfWork: "welding", jobKind: "temporary", placeType: "on-site", pay: hourly(30, 38) }, 9 * DAY],
  ["sample-harbor-cafe", HARBOR, "Delivery driver", "Warrenton, Oregon", { fieldOfWork: "trucking", jobKind: "part-time", placeType: "on-site", pay: { type: "hourly", currency: "usd", minCents: 0, maxCents: 2_400 } }, 8 * DAY],
  ["sample-valley-farms", VALLEY, "Packing house sorter", "Hood River, Oregon", { fieldOfWork: "warehousing", jobKind: "seasonal", placeType: "on-site", pay: hourly(18, 21) }, 7 * DAY],
  ["sample-north-clinic", CLINIC, "Childcare worker for staff families", "Tacoma, Washington", { fieldOfWork: "childcare", jobKind: "full-time", placeType: "on-site", pay: hourly(21, 25) }, 6 * DAY],
  ["sample-harbor-cafe", HARBOR, "Bakery assistant, early mornings", "Astoria, Oregon", { fieldOfWork: "catering", jobKind: "part-time", placeType: "on-site", pay: hourly(19, 21) }, 4 * DAY],
  ["sample-valley-farms", VALLEY, "Irrigation tech", "Mosier, Oregon", { fieldOfWork: "landscaping", jobKind: "full-time", placeType: "on-site", pay: hourly(25, 31) }, 3 * DAY],
  ["sample-north-clinic", CLINIC, "IT help for a small clinic", "Tacoma, Washington", { fieldOfWork: "bookkeeping", jobKind: "contract", placeType: "hybrid", pay: { type: "whole-job", currency: "usd", minCents: 150_000, maxCents: 250_000 } }, 2 * DAY],
  ["sample-cedar-roofing", CEDAR, "Carpenter for decks and stairs", "Bend, Oregon", { fieldOfWork: "carpentry", jobKind: "full-time", placeType: "on-site", pay: hourly(29, 37) }, DAY + 3 * HOUR],
  ["sample-harbor-cafe", HARBOR, "Weekend host", "Astoria, Oregon", { fieldOfWork: "food-service", jobKind: "part-time", placeType: "on-site", pay: hourly(18, 20) }, 20 * HOUR],
  ["sample-valley-farms", VALLEY, "Mechanic for farm equipment", "The Dalles, Oregon", { fieldOfWork: "auto-repair", jobKind: "full-time", placeType: "on-site", pay: hourly(30, 40) }, 6 * HOUR],
  ["sample-north-clinic", CLINIC, "Electrician for a clinic remodel", "Tacoma, Washington", { fieldOfWork: "electrical", jobKind: "contract", placeType: "on-site", pay: { type: "whole-job", currency: "usd", minCents: 480_000, maxCents: 480_000 } }, 2 * HOUR],
  ["sample-cedar-roofing", CEDAR, "Site cleanup crew", "Bend, Oregon", { fieldOfWork: "general-construction", jobKind: "temporary", placeType: "on-site", pay: hourly(20, 22) }, 20],
];

const DESCRIPTION = (title: string, business: string) =>
  `This is a sample posting, made up to show how the board reads. ${title} for ${business}.\n\nNothing here is on the network, and nobody is hiring through it.`;

/** The sample board's postings, oldest first (index 0 is the oldest). */
export const SAMPLE_POSTINGS: readonly SamplePosting[] = LINES.map(([business, poster, title, location, facts, ago, extra], i) => ({
  poster,
  business,
  id: sampleId(i + 1),
  title: `Sample: ${title}`,
  location,
  description: DESCRIPTION(title.toLowerCase(), business),
  facts,
  postedBlocksAgo: ago,
  days: 30,
  ...extra,
}));

/** Who holds each name now: the old mill's name passed to another account after its poster released it. */
export const SAMPLE_OWNERS: Readonly<Record<string, string>> = { "sample-old-mill": CEDAR };

/** The account whose own postings the sample shows on "Your postings" when the account has no linked Shield account. */
export const SAMPLE_BUSINESS = CEDAR;

/** The sample board, ready to read. */
export async function sampleChain(options: ScriptOptions = {}): Promise<ChainContext> {
  const answers = await sampleAnswers(SAMPLE_POSTINGS, SAMPLE_HEIGHT, { owners: SAMPLE_OWNERS });
  return scriptedChain(answers, options);
}
