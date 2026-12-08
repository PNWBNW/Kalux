import { BLOCKS_PER_DAY, JOBS_PROGRAM } from "@kalux/chain";
import { describe, expect, it } from "vitest";
import {
  NO_FILTERS,
  PAGE_SIZE,
  type PostingList,
  ago,
  boardView,
  endsIn,
  firstNewRow,
  formatCents,
  jobsLive,
  nextPage,
  noneOpen,
  ownView,
  parsePostingQuery,
  payText,
  readOne,
  readSoFar,
  roughly,
} from "./board";
import { KEEP_FOR_MS, dropList, keepList, keepScroll, keptList, takeScroll } from "./list_cache";
import { postingHref } from "./paths";
import {
  SAMPLE_ACCOUNTS,
  SAMPLE_BUSINESS,
  SAMPLE_HEIGHT,
  SAMPLE_OWNERS,
  SAMPLE_POSTINGS,
  SAMPLE_TABLE,
  type SamplePosting,
  sampleAnswers,
  sampleChain,
  sampleId,
  scriptedChain,
} from "./sample_board";

// The board's logic against chain's own readers, over a scripted explorer: the order, the page
// boundaries, every case one posting can be in, the filters and the posting page's address.

const [ANA, BEN] = SAMPLE_ACCOUNTS;
const HEIGHT = 1_000_000;
const FACTS = { fieldOfWork: "plumbing", jobKind: "full-time", placeType: "on-site", pay: { type: "hourly", currency: "usd", minCents: 2500, maxCents: 3500 } } as const;

function posting(n: number, over: Partial<SamplePosting> = {}): SamplePosting {
  return {
    poster: ANA,
    business: "sample-pipes",
    id: sampleId(n),
    title: `Sample: job ${n}`,
    location: "Portland",
    description: "A sample.",
    facts: FACTS,
    postedBlocksAgo: 100 + n,
    days: 30,
    ...over,
  };
}

async function chainOf(postings: readonly SamplePosting[], options: { owners?: Record<string, string>; statuses?: Record<string, number>; asked?: string[]; drop?: string[] } = {}) {
  const answers = await sampleAnswers(postings, HEIGHT, options.owners ? { owners: options.owners } : {});
  for (const path of options.drop ?? []) answers.delete(path);
  return scriptedChain(answers, { ...(options.statuses ? { statuses: options.statuses } : {}), ...(options.asked ? { asked: options.asked } : {}) });
}

async function whole(context: Awaited<ReturnType<typeof chainOf>>, which: Parameters<typeof nextPage>[1] = { kind: "board" }): Promise<PostingList> {
  let list: PostingList | null = null;
  for (let i = 0; i < 20; i++) {
    const r: Awaited<ReturnType<typeof nextPage>> = await nextPage(context, which, list);
    if (r.kind !== "ok") throw new Error(r.kind);
    list = r.value;
    if (list.next === null) return list;
  }
  throw new Error("never ended");
}

const titles = (list: PostingList) => list.entries.map((e) => (e.kind === "posting" ? e.posting.posting.title : `gap:${e.reason}`));
const jobsId = (() => {
  const e = SAMPLE_TABLE[JOBS_PROGRAM];
  return e.present ? e.id : "";
})();

describe("reading the board", () => {
  it("lists newest first, a page at a time, and says how far it has read", async () => {
    const context = await chainOf(Array.from({ length: 30 }, (_, i) => posting(i + 1)));
    const first = await nextPage(context, { kind: "board" }, null);
    if (first.kind !== "ok") throw new Error(first.kind);
    expect(first.value.total).toBe(30);
    expect(first.value.entries).toHaveLength(PAGE_SIZE);
    expect(first.value.entries.map((e) => e.index)).toEqual(Array.from({ length: PAGE_SIZE }, (_, i) => 29 - i));
    expect(titles(first.value)[0]).toBe("Sample: job 30");
    expect(first.value.next).toBe(30 - PAGE_SIZE);
    expect(readSoFar(first.value)).toBe(PAGE_SIZE);
    const second = await nextPage(context, { kind: "board" }, first.value);
    if (second.kind !== "ok") throw new Error(second.kind);
    expect(second.value.entries).toHaveLength(2 * PAGE_SIZE);
    expect(second.value.entries[PAGE_SIZE]?.index).toBe(29 - PAGE_SIZE);
    const third = await nextPage(context, { kind: "board" }, second.value);
    if (third.kind !== "ok") throw new Error(third.kind);
    expect(third.value.entries).toHaveLength(30);
    expect(third.value.next).toBeNull();
    expect(readSoFar(third.value)).toBe(30);
    expect(titles(third.value).at(-1)).toBe("Sample: job 1");
    // Past the end, nothing more is read.
    expect(await nextPage(context, { kind: "board" }, third.value)).toEqual({ kind: "ok", value: third.value });
  });

  it("ends exactly at a page boundary", async () => {
    const context = await chainOf(Array.from({ length: PAGE_SIZE }, (_, i) => posting(i + 1)));
    const first = await nextPage(context, { kind: "board" }, null);
    expect(first.kind === "ok" && [first.value.entries.length, first.value.next]).toEqual([PAGE_SIZE, null]);
  });

  it("reads the chain's height once and works every page out at it", async () => {
    const asked: string[] = [];
    const context = await chainOf(Array.from({ length: 20 }, (_, i) => posting(i + 1)), { asked });
    const list = await whole(context);
    expect(asked.filter((p) => p === "block/height/latest")).toHaveLength(1);
    expect(new Set(list.entries.map((e) => (e.kind === "posting" ? e.posting.height : 0)))).toEqual(new Set([HEIGHT]));
  });

  it("an empty board is an empty list, not a failure", async () => {
    const context = await chainOf([]);
    const r = await nextPage(context, { kind: "board" }, null);
    expect(r).toEqual({ kind: "ok", value: { total: 0, entries: [], next: null, height: HEIGHT } });
    if (r.kind === "ok") expect(boardView(r.value, NO_FILTERS, false)).toMatchObject({ rows: [], shown: 0, gaps: 0 });
  });

  it("keeps a posting that cannot be read as a gap at its place, and the rest of the page", async () => {
    const postings = [posting(1), posting(2, { brokenBody: true }), posting(3), posting(4)];
    const context = await chainOf(postings, { drop: [`${`program/${jobsId}/mapping/`}board_at/3u32`] });
    const list = await whole(context);
    expect(titles(list)).toEqual(["gap:missing_id", "Sample: job 3", "gap:bad_item", "Sample: job 1"]);
    const view = boardView(list, NO_FILTERS, false);
    expect(view.gaps).toBe(2);
    expect(view.shown).toBe(2);
    expect(view.rows.map((r) => r.kind)).toEqual(["gap", "posting", "gap", "posting"]);
  });

  it("a read that fails for one posting is a gap that says why; the board still shows", async () => {
    const postings = [posting(1), posting(2)];
    const answers = await sampleAnswers(postings, HEIGHT);
    const failing = [...answers.keys()].find((k) => k.includes("/postings/") && k.includes(sampleIdField(2)));
    if (!failing) throw new Error("no path");
    const context = scriptedChain(answers, { statuses: { [failing]: 503 } });
    const list = await whole(context);
    expect(list.entries.map((e) => (e.kind === "gap" ? [e.reason, e.failure] : "posting"))).toEqual([["read_failed", "server_error"], "posting"]);
  });

  it("the whole board fails only when its count cannot be read, with the chain's reason", async () => {
    const context = await chainOf([posting(1)], { statuses: { [`program/${jobsId}/mapping/board_count/0u8`]: 503 } });
    expect(await nextPage(context, { kind: "board" }, null)).toEqual({ kind: "failed", failure: { reason: "server_error", status: 503 } });
    const height = await chainOf([posting(1)], { statuses: { "block/height/latest": 429 } });
    expect(await nextPage(height, { kind: "board" }, null)).toMatchObject({ kind: "failed", failure: { reason: "rate_limited", status: 429 } });
  });

  it("reads nothing while the jobs program is not in the table", async () => {
    const asked: string[] = [];
    const answers = await sampleAnswers([posting(1)], HEIGHT);
    const real = scriptedChain(answers, { asked });
    const context = { explorer: real.explorer };
    expect(jobsLive(context)).toBe(false);
    expect(jobsLive(real)).toBe(true);
    expect(await nextPage(context, { kind: "board" }, null)).toEqual({ kind: "not_live" });
    expect(await readOne(context, ANA, sampleId(1))).toEqual({ kind: "not_live" });
    expect(asked).toEqual([]);
  });

  it("stops when the person moves on, and loses nothing already read", async () => {
    const answers = await sampleAnswers(Array.from({ length: 20 }, (_, i) => posting(i + 1)), HEIGHT);
    const slow = scriptedChain(answers, { delayMs: 20 });
    const first = await nextPage(slow, { kind: "board" }, null);
    if (first.kind !== "ok") throw new Error(first.kind);
    const stop = new AbortController();
    const pending = nextPage(slow, { kind: "board" }, first.value, stop.signal);
    setTimeout(() => stop.abort(), 5);
    expect(await pending).toEqual({ kind: "aborted" });
    expect(first.value.entries).toHaveLength(PAGE_SIZE);
    const stopped = new AbortController();
    stopped.abort();
    expect(await nextPage(slow, { kind: "board" }, null, stopped.signal)).toEqual({ kind: "aborted" });
    expect(await readOne(slow, ANA, sampleId(1), stopped.signal)).toEqual({ kind: "aborted" });
  });
});

function sampleIdField(n: number): string {
  // The id's field, as it appears in a posting's key.
  const hex = sampleId(n);
  let v = 0n;
  for (let i = hex.length - 2; i >= 0; i -= 2) v = v * 256n + BigInt(Number.parseInt(hex.slice(i, i + 2), 16));
  return `${v}field`;
}

describe("what the board shows", () => {
  it("hides a posting whose name its poster no longer holds, counts it, and marks it when shown", async () => {
    const context = await chainOf([posting(1), posting(2, { poster: BEN, business: "sample-gone" })], { owners: { "sample-gone": ANA } });
    const list = await whole(context);
    const hidden = boardView(list, NO_FILTERS, false);
    expect(hidden.rows.map((r) => (r.kind === "posting" ? r.posting.posting.title : r.kind))).toEqual(["Sample: job 1"]);
    expect(hidden.hiddenByName).toBe(1);
    const shown = boardView(list, NO_FILTERS, true);
    expect(shown.rows.map((r) => (r.kind === "posting" ? [r.posting.posting.title, r.name] : r.kind))).toEqual([
      ["Sample: job 2", "not_held"],
      ["Sample: job 1", "held"],
    ]);
    expect([shown.hiddenByName, shown.shownByName]).toEqual([0, 1]);
  });

  it("a name that could not be checked is hidden the same way, never shown as held", async () => {
    const answers = await sampleAnswers([posting(1)], HEIGHT);
    const ownerPath = [...answers.keys()].find((k) => k.includes("/owner_of/"))!;
    const list = await whole(scriptedChain(answers, { statuses: { [ownerPath]: 500 } }));
    expect(list.entries[0]?.kind === "posting" && list.entries[0].posting.businessName).toBe("unchecked");
    expect(boardView(list, NO_FILTERS, false).hiddenByName).toBe(1);
  });

  it("never shows a removed posting, and leaves closed and expired ones out with a count", async () => {
    const postings = [
      posting(1, { status: 3 }),
      posting(2, { status: 2 }),
      // Posted 30 days before the board's height for 30 days: it ends exactly at that height, expired.
      posting(3, { postedBlocksAgo: 30 * BLOCKS_PER_DAY }),
      // One block later: still open.
      posting(4, { postedBlocksAgo: 30 * BLOCKS_PER_DAY - 1 }),
    ];
    const list = await whole(await chainOf(postings));
    const statuses = list.entries.map((e) => (e.kind === "posting" ? e.posting.status : e.reason));
    expect(statuses).toEqual(["open", "expired", "closed", "removed"]);
    const view = boardView(list, NO_FILTERS, true);
    expect(view.rows.map((r) => (r.kind === "posting" ? r.posting.posting.title : r.kind))).toEqual(["Sample: job 4"]);
    expect(view.ended).toBe(2);
    // A business sees all of its own, removed included, each with its status.
    expect(ownView(list).map((r) => (r.kind === "posting" ? r.posting.status : r.kind))).toEqual(["open", "expired", "closed", "removed"]);
  });

  it("filters the postings read so far by kind of work, place, field and pay shown", async () => {
    const postings = [
      posting(1),
      posting(2, { facts: { ...FACTS, jobKind: "seasonal" } }),
      posting(3, { facts: { ...FACTS, placeType: "remote" }, location: "" }),
      posting(4, { facts: { ...FACTS, fieldOfWork: "roofing" } }),
      posting(5, { facts: { ...FACTS, pay: { type: "not-shown", currency: "none", minCents: 0, maxCents: 0 } } }),
    ];
    const list = await whole(await chainOf(postings));
    const only = (f: Partial<typeof NO_FILTERS>) => boardView(list, { ...NO_FILTERS, ...f }, false).rows.map((r) => (r.kind === "posting" ? r.posting.posting.title.slice(-1) : r.kind));
    expect(only({})).toEqual(["5", "4", "3", "2", "1"]);
    expect(only({ jobKind: "seasonal" })).toEqual(["2"]);
    expect(only({ placeType: "remote" })).toEqual(["3"]);
    expect(only({ fieldOfWork: "roofing" })).toEqual(["4"]);
    expect(only({ payShown: true })).toEqual(["4", "3", "2", "1"]);
    expect(only({ jobKind: "full-time", placeType: "on-site", fieldOfWork: "plumbing", payShown: true })).toEqual(["1"]);
    expect(boardView(list, { ...NO_FILTERS, jobKind: "seasonal" }, false).filteredOut).toBe(4);
  });

  it("a business's own postings come through its own index", async () => {
    const context = await chainOf([posting(1), posting(2, { poster: BEN, business: "sample-other" }), posting(3)]);
    const list = await whole(context, { kind: "business", account: ANA });
    expect(titles(list)).toEqual(["Sample: job 3", "Sample: job 1"]);
    const none = await whole(context, { kind: "business", account: SAMPLE_ACCOUNTS[2] });
    expect(none).toEqual({ total: 0, entries: [], next: null, height: HEIGHT });
  });
});

describe("one posting", () => {
  it("reads one posting by its address, and null when there is none", async () => {
    const context = await chainOf([posting(1)]);
    const r = await readOne(context, ANA, sampleId(1));
    expect(r.kind === "ok" && r.value?.posting.title).toBe("Sample: job 1");
    expect(await readOne(context, ANA, sampleId(9))).toEqual({ kind: "ok", value: null });
    const broken = await chainOf([posting(1, { brokenBody: true })]);
    expect(await readOne(broken, ANA, sampleId(1))).toMatchObject({ kind: "failed", failure: { reason: "bad_value" } });
  });

  it("takes its address from the fragment only when both parts are valid", () => {
    const q = (s: string) => parsePostingQuery(new URLSearchParams(s));
    const id = sampleId(1);
    expect(q(`poster=${ANA}&id=${id}`)).toEqual({ ok: true, poster: ANA, id });
    expect(parsePostingQuery(new URLSearchParams(postingHref({ poster: ANA, id }).split("#")[1]))).toEqual({ ok: true, poster: ANA, id });
    expect(q("")).toEqual({ ok: false, problem: "missing" });
    expect(q(`poster=${ANA}`)).toEqual({ ok: false, problem: "missing" });
    expect(q(`poster=${ANA}&id=`)).toEqual({ ok: false, problem: "missing" });
    expect(q(`poster=aleo1xyz&id=${id}`)).toEqual({ ok: false, problem: "bad_poster" });
    expect(q(`poster=${ANA.toUpperCase()}&id=${id}`)).toEqual({ ok: false, problem: "bad_poster" });
    expect(q(`poster=${ANA}&id=${id.toUpperCase()}`)).toEqual({ ok: false, problem: "bad_id" });
    expect(q(`poster=${ANA}&id=${"0".repeat(62)}`)).toEqual({ ok: false, problem: "bad_id" });
    expect(q(`poster=${ANA}&id=${id}00`)).toEqual({ ok: false, problem: "bad_id" });
    expect(q(`poster=${ANA}&id=../../x`)).toEqual({ ok: false, problem: "bad_id" });
    expect(parsePostingQuery(null)).toEqual({ ok: false, problem: "missing" });
  });
});

describe("words for pay and time", () => {
  it("writes pay with core's labels, in dollars from cents", () => {
    expect(formatCents(2500)).toBe("$25");
    expect(formatCents(2550)).toBe("$25.50");
    expect(formatCents(5)).toBe("$0.05");
    expect(formatCents(4_200_000)).toBe("$42,000");
    expect(payText({ type: "hourly", currency: "usd", minCents: 2500, maxCents: 3500 })).toBe("$25 to $35 an hour, in US dollars");
    expect(payText({ type: "hourly", currency: "usd", minCents: 0, maxCents: 2400 })).toBe("Up to $24 an hour, in US dollars");
    expect(payText({ type: "whole-job", currency: "usd", minCents: 90_000, maxCents: 90_000 })).toBe("$900 for the whole job, in US dollars");
    expect(payText({ type: "yearly", currency: "usd", minCents: 4_200_000, maxCents: 4_800_000 })).toBe("$42,000 to $48,000 a year, in US dollars");
    expect(payText({ type: "daily", currency: "usd", minCents: 100, maxCents: 200 })).toBe("$1 to $2 a day, in US dollars");
    expect(payText({ type: "weekly", currency: "usd", minCents: 100, maxCents: 200 })).toBe("$1 to $2 a week, in US dollars");
    expect(payText({ type: "monthly", currency: "usd", minCents: 100, maxCents: 200 })).toBe("$1 to $2 a month, in US dollars");
    expect(payText({ type: "not-shown", currency: "none", minCents: 0, maxCents: 0 })).toBeNull();
    // The currency read from chain is named: today only US dollars can be shown.
    expect(payText({ type: "hourly", currency: "none", minCents: 1, maxCents: 2 })).toBeNull();
  });

  it("turns heights into rough times at 28,800 blocks a day", () => {
    const day = BLOCKS_PER_DAY;
    expect(roughly(0)).toBe("less than an hour");
    expect(roughly(1199)).toBe("less than an hour");
    expect(roughly(1200)).toBe("about an hour");
    expect(roughly(6 * 1200)).toBe("about 6 hours");
    expect(roughly(day)).toBe("about a day");
    expect(roughly(3 * day + 100)).toBe("about 3 days");
    expect(ago(HEIGHT - 2 * day, HEIGHT)).toBe("about 2 days ago");
    expect(ago(HEIGHT, HEIGHT)).toBe("just now");
    // When it closes comes from the chain's measured pace; 28,800 blocks are never taken for 24 hours.
    expect(endsIn(HEIGHT + 5 * day, HEIGHT, 2.18)).toBe("in about 4 days");
    expect(endsIn(HEIGHT + 5 * day, HEIGHT, 3)).toBe("in about 5 days");
    // Without a pace it counts days of 28,800 blocks, and gives the pace measured on testnet.
    expect(endsIn(HEIGHT + 5 * day, HEIGHT, null)).toBe("in about 5 days of 28,800 blocks. On testnet a block came about every 2.18 seconds on December 8, 2026, so that is likely less time.");
    expect(endsIn(HEIGHT, HEIGHT, 2.18)).toBe("ended");
    expect(endsIn(HEIGHT, HEIGHT, null)).toBe("ended");
  });
});

describe("the sample board", () => {
  it("has about thirty postings, every one marked Sample, and one of each case", async () => {
    expect(SAMPLE_POSTINGS.length).toBeGreaterThanOrEqual(28);
    for (const p of SAMPLE_POSTINGS) {
      expect(p.title.startsWith("Sample")).toBe(true);
      expect(p.business.startsWith("sample-")).toBe(true);
    }
    const list = await whole((await sampleChain()) as Awaited<ReturnType<typeof chainOf>>);
    expect(list.height).toBe(SAMPLE_HEIGHT);
    const view = boardView(list, NO_FILTERS, false);
    expect([view.gaps, view.hiddenByName, view.ended]).toEqual([1, 1, 2]);
    expect(view.shown).toBe(SAMPLE_POSTINGS.length - 5);
    expect(Object.keys(SAMPLE_OWNERS)).toEqual(["sample-old-mill"]);
    const own = await whole((await sampleChain()) as Awaited<ReturnType<typeof chainOf>>, { kind: "business", account: SAMPLE_BUSINESS });
    expect(own.entries.length).toBeGreaterThan(5);
  });

});

describe("after a page, and coming back", () => {
  it("finds the first posting a page added, for focus to move to; none when the filters hide them all", async () => {
    const context = await chainOf(Array.from({ length: 30 }, (_, i) => posting(i + 1, i < 6 ? { facts: { ...FACTS, jobKind: "temporary" } } : {})));
    const first = await nextPage(context, { kind: "board" }, null);
    if (first.kind !== "ok") throw new Error(first.kind);
    const before = first.value.next;
    if (before === null) throw new Error("one page");
    const second = await nextPage(context, { kind: "board" }, first.value);
    if (second.kind !== "ok") throw new Error(second.kind);
    const rows = boardView(second.value, NO_FILTERS, false).rows;
    const row = firstNewRow(rows, before);
    expect(row?.index).toBe(before - 1);
    expect(rows.indexOf(row!)).toBe(PAGE_SIZE);
    // The second page holds postings 7 to 18: none of them is temporary work.
    expect(firstNewRow(boardView(second.value, { ...NO_FILTERS, jobKind: "temporary" }, false).rows, before)).toBeNull();
  });

  it("says nothing is open only when nothing shows and no filter is set", async () => {
    const context = await chainOf([posting(1, { postedBlocksAgo: 31 * BLOCKS_PER_DAY })]);
    const list = await whole(context);
    expect(noneOpen(list, boardView(list, NO_FILTERS, false), NO_FILTERS)).toBe(true);
    const filters = { ...NO_FILTERS, payShown: true };
    expect(noneOpen(list, boardView(list, filters, false), filters)).toBe(false);
    const open = await whole(await chainOf([posting(1)]));
    expect(noneOpen(open, boardView(open, NO_FILTERS, false), NO_FILTERS)).toBe(false);
    // An open posting hidden because its poster no longer holds the name is not "none open".
    const moved = await whole(await chainOf([posting(1, { poster: BEN, business: "sample-gone" })], { owners: { "sample-gone": ANA } }));
    const hidden = boardView(moved, NO_FILTERS, false);
    expect([hidden.rows.length, hidden.hiddenByName]).toEqual([0, 1]);
    expect(noneOpen(moved, hidden, NO_FILTERS)).toBe(false);
    // Nor is one left out for a name the app keeps back.
    const keptBack = await whole(await chainOf([posting(1, { business: "support" })]));
    const left = boardView(keptBack, NO_FILTERS, false);
    expect([left.rows.length, left.keptBack]).toEqual([0, 1]);
    expect(noneOpen(keptBack, left, NO_FILTERS)).toBe(false);
  });

  it("keeps the pages read in memory for half an hour, and the scroll place once", async () => {
    const context = await chainOf(Array.from({ length: 30 }, (_, i) => posting(i + 1)));
    const first = await nextPage(context, { kind: "board" }, null);
    if (first.kind !== "ok") throw new Error(first.kind);
    const second = await nextPage(context, { kind: "board" }, first.value);
    if (second.kind !== "ok") throw new Error(second.kind);
    expect(keptList(context, "board")).toBeNull();
    keepList(context, "board", first.value, 1_000);
    keepScroll(context, "board", 640);
    // Reading on from the kept list keeps its first time and the place.
    keepList(context, "board", second.value, 2_000);
    expect(keptList(context, "board", 1_000 + KEEP_FOR_MS - 1)).toBe(second.value);
    expect(keptList(context, "other", 1_000)).toBeNull();
    expect(keptList(await chainOf([]), "board", 1_000)).toBeNull();
    expect(takeScroll(context, "board")).toBe(640);
    expect(takeScroll(context, "board")).toBeNull();
    // Too old: dropped, and read again.
    expect(keptList(context, "board", 1_000 + KEEP_FOR_MS)).toBeNull();
    expect(keptList(context, "board", 1_000)).toBeNull();
    // A list started again gets a new time and no place.
    keepList(context, "board", second.value, 5_000);
    keepScroll(context, "board", 10);
    keepList(context, "board", { ...first.value, height: first.value.height + 1 }, 6_000);
    expect(keptList(context, "board", 5_000 + KEEP_FOR_MS)).not.toBeNull();
    expect(takeScroll(context, "board")).toBeNull();
    dropList(context, "board");
    expect(keptList(context, "board", 6_000)).toBeNull();
  });
});
