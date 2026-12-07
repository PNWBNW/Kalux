import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BLOCKS_PER_DAY, type ChainContext, type FetchLike, NETWORKS, createExplorer } from "@kalux/chain";
import { EM_DASH, FISHING, readable, strings } from "../copy_rules";
import { CardFaceView, ListingCard } from "../directory/parts";
import { PostingCard } from "../jobs/PostingCard";
import { SAMPLE_HEIGHT as BOARD_HEIGHT, SAMPLE_POSTINGS, sampleChain as sampleBoard } from "../jobs/sample_board";
import { readOne } from "../jobs/board";
import { sampleDirectory, sampleListingId, SAMPLE_ACCOUNTS } from "../directory/sample_directory";
import { readOne as readListing } from "../../directory/directory";
import { AHEAD_S, blockTimesFor, createBlockTimes, RETRY_MS } from "./block_times";
import { WHEN } from "./copy";
import { SAMPLE_BLOCK_MARKER, sampleBlockAnswer } from "./sample_blocks";
import { Ago, BlockTimesProvider } from "./When";
import { ESTIMATE, agoWords, dateWords, elapsed, sinceWords } from "./when";

const DAY_S = 86_400;
const NOW_S = 1_796_418_820; // 2026-12-04, about 21:13 UTC
const NOW_MS = NOW_S * 1000;
const read = (timestamp: number) => ({ kind: "read", timestamp }) as const;

/** Waits until every answer in flight has landed. */
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

/** An explorer whose block answers come from `blocks` (height to timestamp), or the given status. */
function blockExplorer(blocks: Record<number, number | "fail" | "absent">, asked: string[] = []) {
  const base = `${NETWORKS.testnet.explorerBase}/`;
  const fetch: FetchLike = async (url) => {
    const path = url.slice(base.length);
    asked.push(path);
    if (path === "block/height/latest") return new Response("22213739", { status: 200 });
    const h = Number(/^block\/(\d+)$/.exec(path)?.[1]);
    const b = blocks[h];
    if (b === undefined || b === "absent") return new Response(JSON.stringify({ message: "Block not found" }), { status: 404 });
    if (b === "fail") return new Response("{}", { status: 400 });
    return new Response(JSON.stringify({ header: { metadata: { network: 1, height: h, timestamp: b } }, transactions: [] }), { status: 200 });
  };
  return { explorer: createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, maxAttempts: 1, cacheMs: { height: 0 } }), asked };
}

describe("how long ago, from a block's own time", () => {
  it("says whole hours and days, rounded down, never more than it was", () => {
    expect(elapsed(0)).toBe("less than an hour");
    expect(elapsed(3_599)).toBe("less than an hour");
    expect(elapsed(3_600)).toBe("1 hour");
    expect(elapsed(DAY_S - 1)).toBe("23 hours");
    expect(elapsed(DAY_S)).toBe("1 day");
    expect(elapsed(3 * DAY_S + DAY_S - 1)).toBe("3 days");
    expect(elapsed(400 * DAY_S)).toBe("400 days");
  });

  it("from a read time it ignores the heights, and never says about", () => {
    // 28,800 blocks back counts as one day at the fixed pace; the block's own time says 0.81 days.
    const words = agoWords(1000, 1000 + BLOCKS_PER_DAY, read(NOW_S - Math.round(0.81 * DAY_S)), NOW_MS);
    expect(words).toBe("19 hours ago");
    expect(agoWords(1000, 1000 + 3 * BLOCKS_PER_DAY, read(NOW_S - 2 * DAY_S - 600), NOW_MS)).toBe("2 days ago");
    expect(agoWords(1, 2, read(NOW_S - 10), NOW_MS)).toBe("less than an hour ago");
    expect(agoWords(1, 2, read(NOW_S - 3 * DAY_S), NOW_MS)).not.toMatch(/about/);
  });

  it("a block time a little after the device's clock is less than an hour ago, not a negative time", () => {
    expect(agoWords(1, 2, read(NOW_S + 90), NOW_MS)).toBe("less than an hour ago");
  });

  it("falls back to today's estimate from heights, which says about", () => {
    expect(agoWords(1000, 1000 + 2 * BLOCKS_PER_DAY, ESTIMATE, NOW_MS)).toBe("about 2 days ago");
    expect(agoWords(1000, 1000 + 5 * (BLOCKS_PER_DAY / 24), ESTIMATE, NOW_MS)).toBe("about 5 hours ago");
    expect(agoWords(1000, 1000, ESTIMATE, NOW_MS)).toBe("just now");
  });
});

describe("a card's since", () => {
  it("is the date its block records, once read, in the time zone asked", () => {
    expect(sinceWords(5, 10, read(NOW_S), "UTC")).toBe("December 4, 2026");
    expect(dateWords(1726043046, "UTC")).toBe("September 11, 2024");
    // The same moment is another day further east.
    expect(dateWords(Date.UTC(2026, 11, 4, 23, 30) / 1000, "Asia/Tokyo")).toBe("December 5, 2026");
  });

  it("until read, an estimate of how long ago, never a date", () => {
    const words = sinceWords(1000, 1000 + 40 * BLOCKS_PER_DAY, ESTIMATE, "UTC");
    expect(words).toBe("about 40 days ago");
    expect(words).not.toMatch(/January|February|March|April|May|June|July|August|September|October|November|December|20\d\d/);
  });

  it("with no time and no chain height, nothing at all", () => {
    expect(sinceWords(1000, null, ESTIMATE, "UTC")).toBeNull();
  });
});

describe("the block times a page reads", () => {
  it("reads each height once, keeps it, and tells the page", async () => {
    const { explorer, asked } = blockExplorer({ 100: NOW_S - DAY_S });
    const times = createBlockTimes(explorer, { now: () => NOW_MS });
    let told = 0;
    times.subscribe(() => told++);
    expect(times.timeOf(100)).toEqual(ESTIMATE);
    times.want(100);
    times.want(100);
    await settle();
    expect(times.timeOf(100)).toEqual(read(NOW_S - DAY_S));
    times.want(100);
    await settle();
    expect(asked.filter((p) => p === "block/100")).toHaveLength(1);
    expect(told).toBe(1);
    expect(times.version()).toBe(1);
  });

  it("a failed read leaves the estimate, and is asked again only after a wait", async () => {
    let now = NOW_MS;
    const { explorer, asked } = blockExplorer({ 100: "fail", 200: "absent" });
    const times = createBlockTimes(explorer, { now: () => now });
    times.want(100);
    times.want(200);
    await settle();
    expect(times.timeOf(100)).toEqual(ESTIMATE);
    expect(times.timeOf(200)).toEqual(ESTIMATE);
    times.want(100);
    await settle();
    expect(asked.filter((p) => p === "block/100")).toHaveLength(1);
    now += RETRY_MS;
    times.want(100);
    await settle();
    expect(asked.filter((p) => p === "block/100")).toHaveLength(2);
  });

  it("one failed block leaves the others read", async () => {
    const { explorer } = blockExplorer({ 1: NOW_S - 3 * DAY_S, 2: "fail", 3: NOW_S - DAY_S });
    const times = createBlockTimes(explorer, { now: () => NOW_MS });
    for (const h of [1, 2, 3]) times.want(h);
    await settle();
    expect(times.timeOf(1).kind).toBe("read");
    expect(times.timeOf(2).kind).toBe("estimate");
    expect(times.timeOf(3).kind).toBe("read");
  });

  it("refuses a height that is not one, without asking", async () => {
    const { explorer, asked } = blockExplorer({});
    const times = createBlockTimes(explorer);
    times.want(-1);
    times.want(1.5);
    await settle();
    expect(asked).toEqual([]);
  });

  it("reads the latest height once a minute at most", async () => {
    let now = NOW_MS;
    const { explorer, asked } = blockExplorer({});
    const times = createBlockTimes(explorer, { now: () => now });
    times.wantLatest();
    times.wantLatest();
    await settle();
    expect(times.latestHeight()).toBe(22213739);
    times.wantLatest();
    now += 60_000;
    times.wantLatest();
    await settle();
    expect(asked.filter((p) => p === "block/height/latest")).toHaveLength(2);
  });

  it("keeps no time that is in the future: a block from 2099 stays on the estimate", async () => {
    const IN_2099 = 4_102_000_000;
    const { explorer } = blockExplorer({ 100: IN_2099, 200: NOW_S + AHEAD_S, 300: NOW_S + AHEAD_S + 1 });
    const times = createBlockTimes(explorer, { now: () => NOW_MS });
    for (const h of [100, 200, 300]) times.want(h);
    await settle();
    expect(times.timeOf(100)).toEqual(ESTIMATE);
    // A device clock up to ten minutes behind the block's is taken as a clock a little behind.
    expect(times.timeOf(200)).toEqual(read(NOW_S + AHEAD_S));
    expect(times.timeOf(300)).toEqual(ESTIMATE);
  });

  it("a read no one wants any more is stopped, and the height may be asked again", async () => {
    const signals: AbortSignal[] = [];
    const fetch: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        signals.push(init.signal as AbortSignal);
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      });
    const explorer = createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, maxAttempts: 1 });
    const times = createBlockTimes(explorer, { now: () => NOW_MS });
    let told = 0;
    times.subscribe(() => told++);
    // Two on the page want block 100: one leaving keeps the read going.
    const first = times.want(100);
    const second = times.want(100);
    await settle();
    expect(signals).toHaveLength(1);
    first();
    first();
    await settle();
    expect(signals[0]!.aborted).toBe(false);
    // The last one leaving stops it; nothing is marked failed, so nothing waits RETRY_MS.
    second();
    await settle();
    expect(signals[0]!.aborted).toBe(true);
    expect(times.timeOf(100)).toEqual(ESTIMATE);
    expect(told).toBe(0);
    const again = times.want(100);
    await settle();
    expect(signals).toHaveLength(2);
    again();
  });

  it("one store per explorer client", () => {
    const { explorer } = blockExplorer({});
    expect(blockTimesFor(explorer)).toBe(blockTimesFor(explorer));
    expect(blockTimesFor(blockExplorer({}).explorer)).not.toBe(blockTimesFor(explorer));
  });
});

describe("the pages, from real block times and from the fallback", () => {
  // The pages measure "ago" from the clock, and the sample blocks are timed from NOW_S, so the
  // clock is held at NOW_S: otherwise a listing crosses a day boundary as real time passes.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW_S * 1000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const html = (node: React.ReactNode) => readable(renderToStaticMarkup(node));

  it("a posting on the board: from its block's time, and the estimate while unread", async () => {
    const chain = await sampleBoard({ nowSeconds: NOW_S });
    const posting = SAMPLE_POSTINGS.find((p) => p.postedBlocksAgo === 3 * BLOCKS_PER_DAY)!;
    const one = await readOne(chain, posting.poster, posting.id);
    if (one.kind !== "ok" || one.value === null) throw new Error("no posting");
    const card = <PostingCard posting={one.value} name="held" />;
    // No provider: the estimate.
    expect(html(card)).toContain("Posted about 3 days ago");
    // Read: 3 x 28,800 blocks at the sample's 2.45 s is 2.45 days.
    const times = blockTimesFor(chain.explorer);
    times.want(one.value.postedAt);
    await new Promise((r) => setTimeout(r, 50));
    const out = renderToStaticMarkup(<BlockTimesProvider chain={chain}>{card}</BlockTimesProvider>);
    expect(readable(out)).toContain("Posted 2 days ago");
    expect(readable(out)).not.toContain("Posted about");
    expect(out).toMatch(/<time dateTime="2026-12-0\dT[0-9:.]+Z" data-when="read">/);
    expect(BOARD_HEIGHT).toBe(one.value.height);
  });

  it("a listing in the directory: Listed N days ago from its block, about N days while unread", async () => {
    const dir = await sampleDirectory({ nowSeconds: NOW_S });
    const chain = dir.context();
    const key = { poster: SAMPLE_ACCOUNTS[1], id: sampleListingId(2) };
    const got = await readListing(chain, key);
    if (got.kind !== "ok" || got.value.item === null || typeof got.value.item === "string") throw new Error("no listing");
    const item = got.value.item;
    const blocksAgo = got.value.height - item.listing.listedAt;
    const card = <ListingCard item={item} name="held" height={got.value.height} />;
    expect(html(card)).toMatch(/Listed about \d+ (days|hours) ago|Listed less than an hour ago/);
    blockTimesFor(chain.explorer).want(item.listing.listedAt);
    await new Promise((r) => setTimeout(r, 50));
    const days = Math.floor((blocksAgo * 2.45) / DAY_S);
    expect(html(<BlockTimesProvider chain={chain}>{card}</BlockTimesProvider>)).toContain(`Listed ${days === 1 ? "1 day" : `${days} days`} ago`);
  });

  it("a card: the date its block records once read; the block and an estimate, or the block alone, until then", async () => {
    const { explorer } = blockExplorer({ 22_000_000: NOW_S - 30 * DAY_S });
    const chain: ChainContext = { explorer };
    const face = { name: "sample-harbor-cafe", account: "aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc", kind: "business" as const, issuedAt: 22_000_000 };
    // Nothing read: the block, and no since row.
    const none = html(<CardFaceView face={face} />);
    expect(none).toContain("Block 22,000,000");
    expect(none).not.toContain(WHEN.card.since);
    expect(none).toContain(WHEN.card.blockOnlyNote);
    // The latest height read, the block's time not: an estimate, never a date.
    const times = blockTimesFor(explorer);
    times.wantLatest();
    await settle();
    const estimate = html(<BlockTimesProvider chain={chain}>{<CardFaceView face={face} />}</BlockTimesProvider>);
    expect(estimate).toMatch(/Card issued about \d+ days ago/);
    expect(estimate).toContain(WHEN.card.estimateNote);
    expect(estimate).not.toMatch(/November|December|2026/);
    // The block's time read: the date.
    times.want(22_000_000);
    await settle();
    const dated = html(<BlockTimesProvider chain={chain}>{<CardFaceView face={face} />}</BlockTimesProvider>);
    expect(dated).toMatch(/Card issued (November 3|November 4), 2026/);
    expect(dated).toContain("Block 22,000,000");
    expect(dated).toContain(WHEN.card.readNote);
  });

  it("a card whose explorer answers a time in 2099 stays on the estimate, with no date and no <time>", async () => {
    const { explorer } = blockExplorer({ 22_000_000: 4_102_000_000 });
    const chain: ChainContext = { explorer };
    const face = { name: "sample-harbor-cafe", account: "aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc", kind: "business" as const, issuedAt: 22_000_000 };
    const times = blockTimesFor(explorer);
    times.wantLatest();
    times.want(22_000_000);
    await settle();
    const out = renderToStaticMarkup(<BlockTimesProvider chain={chain}>{<CardFaceView face={face} />}</BlockTimesProvider>);
    expect(readable(out)).toMatch(/Card issued about \d+ days ago/);
    expect(readable(out)).toContain(WHEN.card.estimateNote);
    expect(out).not.toContain("<time");
    expect(out).not.toMatch(/2099|December 26/);
    const ago = renderToStaticMarkup(
      <BlockTimesProvider chain={chain}>
        <Ago at={22_000_000} height={22_000_000 + BLOCKS_PER_DAY} withDate />
      </BlockTimesProvider>,
    );
    expect(readable(ago)).toContain("about a day ago");
    expect(ago).not.toContain("<time");
  });

  it("a page whose block time is read shows the day too, on a posting's or listing's own page", async () => {
    const { explorer } = blockExplorer({ 50: NOW_S - 2 * DAY_S });
    blockTimesFor(explorer).want(50);
    await settle();
    const out = html(
      <BlockTimesProvider chain={{ explorer }}>
        <Ago at={50} height={50 + 2 * BLOCKS_PER_DAY} withDate />
      </BlockTimesProvider>,
    );
    expect(out).toMatch(/^ ?2 days ago, on December [12], 2026 ?$/);
  });
});

describe("the sample blocks", () => {
  it("answer only a block's path, shaped as the explorer's, counting back from the tip", () => {
    expect(sampleBlockAnswer("block/height/latest", 100, NOW_S)).toBeUndefined();
    expect(sampleBlockAnswer("transaction/confirmed/at1x", 100, NOW_S)).toBeUndefined();
    expect(sampleBlockAnswer("block/101", 100, NOW_S)).toBeNull();
    expect(sampleBlockAnswer("block/90", 100, NOW_S, new Set([90]))).toBeNull();
    expect(sampleBlockAnswer("block/100", 100, NOW_S)).toMatchObject({ header: { metadata: { network: 1, height: 100, timestamp: NOW_S } } });
    expect(sampleBlockAnswer("block/0", 100, NOW_S)).toMatchObject({ header: { metadata: { timestamp: NOW_S - 245 } } });
  });
});

describe("the words", () => {
  it("say how times are worked out, with no em dash and no word from fishing", () => {
    const all = strings(WHEN).join("\n");
    expect(all.includes(EM_DASH)).toBe(false);
    for (const word of FISHING) expect(word.test(all.toLowerCase()), String(word)).toBe(false);
    expect(WHEN.note).toContain("block's own time");
    expect(WHEN.note).toContain("estimate");
  });
});

describe("the sample never ships", () => {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const appRoot = fileURLToPath(new URL("../../..", import.meta.url));
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
    });
  }
  const code = (p: string) =>
    readFileSync(p, "utf8")
      .split("\n")
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .join("\n");

  it("only the two sample chains import the sample blocks", () => {
    const importers = files(root)
      .filter((p) => !/\.test\.tsx?$/.test(p))
      .filter((p) => /from ["'][^"']*sample_blocks["']/.test(code(p)))
      .map((p) => p.slice(root.length));
    expect(importers.sort()).toEqual(["components/directory/sample_directory.ts", "components/jobs/sample_board.ts"]);
  });

  it("the exported site, when built, holds no sample block", () => {
    const out = join(appRoot, "out");
    if (!existsSync(out)) return;
    const exported = readdirSync(out, { recursive: true }).map(String).filter((n) => /\.(html|js|txt|css)$/.test(n)).map((n) => join(out, n));
    expect(exported.length).toBeGreaterThan(10);
    for (const path of exported) {
      const text = readFileSync(path, "utf8");
      expect(text.includes(SAMPLE_BLOCK_MARKER), path).toBe(false);
      expect(text.includes("SAMPLE_SECONDS_PER_BLOCK"), path).toBe(false);
    }
  });
});
