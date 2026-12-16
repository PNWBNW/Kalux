import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BLOCKS_PER_DAY, type ChainContext, type FetchLike, NETWORKS, createExplorer } from "@kalux/chain";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { EM_DASH, FISHING, strings } from "../copy_rules";
import { endsIn } from "../jobs/board";
import { JOBS } from "../jobs/copy";
import { ASK } from "../marks/ask_copy";
import { MARKER } from "../marks/marker_copy";
import { OPPORTUNITIES } from "../opportunities/copy";
import { NAME_STEP } from "../app/copy";
import { POST } from "../post/copy";
import { REQUESTS } from "../requests/copy";
import { OFFERS } from "../reviews/copy";
import { REVIEWS } from "../reviews/review_copy";
import { PACE_SPAN, RETRY_MS, blockTimesFor, createBlockTimes } from "./block_times";
import { ahead, dayHours, untilWords, usablePace } from "./days";
import { DAY_WORDS, MEASURED_PACE, blocksTime, realDays, withPace } from "./days_copy";
import { BlockTimesProvider, useUntil } from "./When";
import type { Conversation } from "@kalux/core";
import { readable } from "../copy_rules";
import { buildBook } from "../messages/sample";
import { PostingCard } from "../jobs/PostingCard";
import { PostingDetail } from "../jobs/PostingPage";
import { readOne } from "../jobs/board";
import { SAMPLE_POSTINGS, sampleChain as sampleBoard } from "../jobs/sample_board";
import { OpportunityCard, viewOf } from "../opportunities/OpportunityCard";
import { SAMPLE_IDS, sampleModel as sampleOpportunities } from "../opportunities/sample";
import { JobOfferPanel } from "../reviews/OfferPanel";
import { EMPTY_FORM_STATE, EMPTY_FOUND, type OffersModel, OffersModelProvider } from "../reviews/model";
import type { FoundOffer } from "../../reviews/service";

// A program "day" is 28,800 blocks: 24 hours only at one block every 3 seconds. Testnet made one
// about every 2.18 seconds over the day before 2026-12-08, so every countdown that divided by
// 28,800 and said "days" read about 38% too long (finding C5).

const DAY = BLOCKS_PER_DAY;
const NOW_S = 1_796_697_718; // block 22,340,348's own time, 2026-12-08
const NOW_MS = NOW_S * 1000;
const TIP = 22_340_348;
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

/** An explorer whose latest height is `tip` and whose blocks are `seconds` apart, ending at NOW_S, or as overridden. */
function paceExplorer(seconds: number, over: Record<number, number | "fail"> = {}, asked: string[] = [], tip = TIP) {
  const base = `${NETWORKS.testnet.explorerBase}/`;
  const fetch: FetchLike = async (url) => {
    const path = url.slice(base.length);
    asked.push(path);
    if (path === "block/height/latest") return new Response(String(tip), { status: 200 });
    const h = Number(/^block\/(\d+)$/.exec(path)?.[1]);
    const o = over[h];
    if (o === "fail") return new Response("{}", { status: 400 });
    const timestamp = o ?? Math.round(NOW_S - (tip - h) * seconds);
    return new Response(JSON.stringify({ header: { metadata: { network: 1, height: h, timestamp } }, transactions: [] }), { status: 200 });
  };
  return createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, maxAttempts: 1, cacheMs: { height: 0 } });
}

describe("a countdown at the measured pace", () => {
  it("never takes 28,800 blocks for 24 hours", () => {
    // A job offer's 7 days to accept, at testnet's 2.18 s a block: about 5 days, not 7.
    expect(untilWords(7 * DAY, 2.18)).toEqual({ measured: true, words: "about 5 days" });
    // The review window, 365 days of blocks: about 265 days.
    expect(untilWords(365 * DAY, 2.18)).toEqual({ measured: true, words: "about 265 days" });
    // A mark's 400 days: about 291 days (the 290 docs/architecture/ARCHITECTURE.md gives).
    expect(untilWords(400 * DAY, 2.18).words).toBe("about 291 days");
    // One program day is about 17 hours.
    expect(untilWords(DAY, 2.18).words).toBe("about 17 hours");
    expect(untilWords(7 * DAY, 3)).toEqual({ measured: true, words: "about 7 days" });
  });

  it("says short lengths in hours, and less than an hour plainly", () => {
    expect(ahead(0)).toBe("less than an hour");
    expect(ahead(3_599)).toBe("less than an hour");
    expect(ahead(3_600)).toBe("about an hour");
    expect(ahead(5 * 3_600)).toBe("about 5 hours");
    expect(ahead(23.6 * 3_600)).toBe("about a day");
    expect(ahead(86_400)).toBe("about a day");
    expect(ahead(400 * 86_400)).toBe("about 400 days");
    expect(untilWords(-5, 2.18).words).toBe("less than an hour");
  });

  it("without a pace, counts days of 28,800 blocks and says so", () => {
    expect(untilWords(7 * DAY, null)).toEqual({ measured: false, words: "about 7 days of 28,800 blocks" });
    expect(untilWords(DAY, null).words).toBe("about 1 day of 28,800 blocks");
    expect(untilWords(DAY - 1, null).words).toBe("less than a day of 28,800 blocks");
    expect(untilWords(1_199, null).words).toBe("less than an hour");
    // A pace nobody can believe is no pace.
    for (const p of [0, 0.1, 31, Number.NaN, Number.POSITIVE_INFINITY]) expect(untilWords(7 * DAY, p).measured, String(p)).toBe(false);
    expect(usablePace(2.18)).toBe(true);
  });

  it("every countdown sentence gives the pace measured on testnet when its own pace was not read", () => {
    const measured = untilWords(7 * DAY, 2.18);
    const blockDays = untilWords(7 * DAY, null);
    expect(OFFERS.sent.deadline(measured)).toBe("About 5 days left to accept");
    expect(OFFERS.accept.deadline(blockDays)).toBe("About 7 days of 28,800 blocks left to accept. On testnet a block came about every 2.18 seconds on December 8, 2026, so that is likely less time.");
    expect(REVIEWS.window.left(untilWords(365 * DAY, 2.18))).toBe("About 265 days left to review this job");
    expect(REVIEWS.window.left(untilWords(365 * DAY, null))).toContain("365 days of 28,800 blocks left to review this job. On testnet a block came about every 2.18 seconds");
    expect(JOBS.card.closes(endsIn(1_000 + 30 * DAY, 1_000, 2.18))).toBe("Closes in about 22 days");
    expect(endsIn(1_000 + 30 * DAY, 1_000, null)).toContain("of 28,800 blocks. On testnet a block came about every 2.18 seconds");
    expect(MARKER.plan.endsAt(9, 365, untilWords(365 * DAY, 2.18))).toBe("At block 9, 365 days of 28,800 blocks from now: about 265 days at today's pace");
    expect(MARKER.plan.endsAt(9, 1, untilWords(DAY, null))).toBe("At block 9, 1 day of 28,800 blocks from now. On testnet a block came about every 2.18 seconds on December 8, 2026, so that is likely less time.");
    expect(withPace(measured, "x")).toBe("x");
  });
});

describe("a length offered in days", () => {
  it("says once that a day here is 28,800 blocks, about 17 hours at today's pace", () => {
    expect(dayHours(MEASURED_PACE.seconds)).toBe(17);
    expect(DAY_WORDS.dayHere).toBe("A day here is 28,800 blocks, about 17 hours at today's pace (a block about every 2.18 seconds on testnet, December 8, 2026), not 24 hours.");
    for (const hint of [OFFERS.form.daysHint, OPPORTUNITIES.form.daysHint, POST.form.daysHint, REQUESTS.write.daysHint, MARKER.form.daysHint(400), JOBS.timeNote]) expect(hint).toContain(DAY_WORDS.dayHere);
    expect(realDays(365)).toBe(265);
    expect(realDays(400)).toBe(291);
    expect(OFFERS.send.warning).not.toMatch(/a year/);
    expect(OFFERS.send.warning).toContain("365 days of 28,800 blocks");
    expect(ASK.mine.lead("this app")).toContain("400 days of 28,800 blocks, about 291 days at today's pace");
    // A mark's record is kept 365 days of blocks after it ends (EVIDENCE_KEEP_BLOCKS), never "a year".
    const kept = [MARKER.kept.lead, MARKER.kept.state.replaced(9), MARKER.kept.notRemovedKept, MARKER.kept.keepFor];
    for (const line of kept) expect(line).not.toMatch(/a year/);
    for (const line of kept) expect(line).toContain("365 days of 28,800 blocks");
    expect(MARKER.kept.lead).toContain("about 265 days at today's pace");
    // A released name is held 365 days of 28,800 blocks (RELEASE_HOLD_BLOCKS), never "a year".
    expect(NAME_STEP.available.held("acme")).toBe("acme was given up less than 365 days of 28,800 blocks ago, about 265 days at today's pace, and only the account that gave it up may take it back until then.");
    expect(NAME_STEP.available.held("acme")).not.toMatch(/a year/);
  });

  it("says the last stretch before a deadline from the measured pace, never \"about an hour\" for 1,200 blocks", () => {
    // 1,200 blocks at 2.18 seconds is 43.6 minutes, said as about 45 (rounded to 5 minutes).
    expect(blocksTime(1_200)).toBe("about 45 minutes (1,200 blocks)");
    expect(blocksTime(1)).toBe("less than 5 minutes (1 block)");
    expect(blocksTime(1_651)).toBe("about an hour (1,651 blocks)");
    expect(blocksTime(DAY)).toBe("about 17 hours (28,800 blocks)");
    for (const line of [OFFERS.form.daysHint, OFFERS.sent.closing, ...OFFERS.accept.what, REVIEWS.window.closing, ...REVIEWS.form.what]) expect(line).not.toMatch(/about an hour/);
    expect(OFFERS.form.daysHint).toContain(blocksTime(1_200));
    expect(REVIEWS.window.closing).toContain(blocksTime(1_200));
  });

  it("without a pace, say what was measured and when, never that blocks come faster today", () => {
    // Shown exactly when the page could not read or believe the pace (a stalled chain, an explorer down).
    expect(DAY_WORDS.faster).toBe("On testnet a block came about every 2.18 seconds on December 8, 2026, so that is likely less time.");
    expect(DAY_WORDS.faster).toContain(String(MEASURED_PACE.seconds));
    expect(DAY_WORDS.faster).toContain(MEASURED_PACE.on);
    expect(DAY_WORDS.faster).not.toMatch(/today/);
    // The day sentence gives the measured pace as it is, so its hours (17) follow from it (28,800 x 2.18 s is 17.4 hours).
    expect(DAY_WORDS.dayHere).toContain(`${MEASURED_PACE.seconds} seconds`);
    expect(Math.round((DAY * MEASURED_PACE.seconds) / 3_600)).toBe(17);
  });

  it("follow the voice rules: no em dash, nothing from fishing", () => {
    const all = [...strings(DAY_WORDS), DAY_WORDS.blockDays(1), DAY_WORDS.blockDays(400), OPPORTUNITIES.refusal.bad_days].join("\n");
    expect(all.includes(EM_DASH)).toBe(false);
    for (const word of FISHING) expect(word.test(all.toLowerCase()), String(word)).toBe(false);
  });
});

describe("the pace a page reads", () => {
  it("is measured over the last 28,800 blocks, from the two blocks' own times", async () => {
    const asked: string[] = [];
    const times = createBlockTimes(paceExplorer(2.18, {}, asked), { now: () => NOW_MS });
    let told = 0;
    times.subscribe(() => told++);
    expect(times.pace()).toBeNull();
    times.wantPace();
    times.wantPace();
    await settle();
    expect(times.pace()).toBeCloseTo(2.18, 2);
    expect(told).toBe(1);
    expect(asked.filter((p) => p.startsWith("block/"))).toEqual(["block/height/latest", `block/${TIP}`, `block/${TIP - PACE_SPAN}`]);
    times.wantPace();
    await settle();
    expect(asked).toHaveLength(3);
  });

  it("leaves it unknown when a block fails, is in the future, runs backwards or gives a pace nobody can believe", async () => {
    const cases: Record<string, ReturnType<typeof paceExplorer>> = {
      failed: paceExplorer(2.18, { [TIP - PACE_SPAN]: "fail" }),
      future: paceExplorer(2.18, { [TIP]: NOW_S + 3_600 }),
      backwards: paceExplorer(2.18, { [TIP - PACE_SPAN]: NOW_S + 10 }),
      tooFast: paceExplorer(0.1),
      tooSlow: paceExplorer(60),
      young: paceExplorer(2.18, {}, [], 500),
    };
    for (const [name, explorer] of Object.entries(cases)) {
      const times = createBlockTimes(explorer, { now: () => NOW_MS });
      times.wantPace();
      await settle();
      expect(times.pace(), name).toBeNull();
    }
  });

  it("a failed measure is tried again only after a wait", async () => {
    let now = NOW_MS;
    const asked: string[] = [];
    const times = createBlockTimes(paceExplorer(2.18, { [TIP]: "fail" }, asked), { now: () => now });
    times.wantPace();
    await settle();
    const first = asked.length;
    times.wantPace();
    await settle();
    expect(asked).toHaveLength(first);
    now += RETRY_MS;
    times.wantPace();
    await settle();
    expect(asked.length).toBeGreaterThan(first);
  });

  it("a countdown on a page uses it once read, and counts days of 28,800 blocks until then", async () => {
    function Left({ blocks }: { blocks: number }) {
      return <p>{OFFERS.sent.deadline(useUntil(blocks))}</p>;
    }
    const explorer = paceExplorer(2.18);
    const chain = { explorer } as unknown as ChainContext;
    const page = () => renderToStaticMarkup(<BlockTimesProvider chain={chain}><Left blocks={7 * DAY} /></BlockTimesProvider>);
    expect(page()).toContain("About 7 days of 28,800 blocks left to accept. On testnet a block came about every 2.18 seconds");
    blockTimesFor(explorer).wantPace();
    await settle();
    expect(page()).toContain("About 5 days left to accept");
    // With no chain at all (a test, a sample without one): days of 28,800 blocks, saying so.
    expect(renderToStaticMarkup(<Left blocks={7 * DAY} />)).toContain("of 28,800 blocks");
  });

  it("without a provider it reads through the open account's chain, and an account with none still draws", async () => {
    function Left() {
      return <p>{REVIEWS.window.left(useUntil(365 * DAY))}</p>;
    }
    const explorer = paceExplorer(2.18);
    blockTimesFor(explorer).wantPace();
    await settle();
    const withChain = { chain: { explorer } } as unknown as AccountContext;
    expect(renderToStaticMarkup(<AccountContextProvider value={withChain}><Left /></AccountContextProvider>)).toContain("About 265 days left to review this job");
    // The sample pages give an account with no chain: the countdown counts days of 28,800 blocks.
    const noChain = {} as unknown as AccountContext;
    expect(renderToStaticMarkup(<AccountContextProvider value={noChain}><Left /></AccountContextProvider>)).toContain("365 days of 28,800 blocks left to review this job. On testnet a block came about every 2.18 seconds");
  });
});

describe("the pages that show a countdown use the measured pace", () => {
  // If a page went back to dividing by 28,800 (or to a fixed 3 s a block), it would say "About 7
  // days left to accept" and "Closes in about 30 days" here. At 2.18 s a block they are 5 and 22.
  const HEIGHT = 2_000_000;
  async function paced(seconds = 2.18) {
    const explorer = paceExplorer(seconds);
    blockTimesFor(explorer).wantPace();
    await settle();
    expect(blockTimesFor(explorer).pace()).toBeCloseTo(seconds, 2);
    return { explorer } as unknown as ChainContext;
  }
  const book = buildBook();
  const conversation = [...book.conversations.values()].find((c) => c.hello.status === "connected") as Conversation;
  const OTHER = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
  const nope = async () => ({ ok: false, line: "x" });
  const offers = (over: Partial<OffersModel>): OffersModel => ({
    sample: false,
    live: true,
    kind: "person",
    address: null,
    connected: true,
    otherWallet: false,
    stage: "idle",
    store: { jobs: { v: 2, offered: [], received: [] }, sends: { v: 1, offers: [], accepts: [], extends: [] } },
    problem: null,
    height: HEIGHT,
    found: EMPTY_FOUND,
    checking: false,
    twice: [],
    parties: [{ name: conversation.them.name, account: conversation.them.address, id: conversation.id }],
    retry: nope,
    giveUp: nope,
    checkSent: nope,
    find: async () => {},
    accept: nope,
    giveUpAccept: nope,
    extend: nope,
    retryExtend: nope,
    giveUpExtend: nope,
    exportHandoff: async () => ({ ok: false, choices: null, line: "x" }),
    form: EMPTY_FORM_STATE,
    prepare: async () => {},
    send: nope,
    ...over,
  });
  const panel = (chain: ChainContext | null, m: OffersModel) =>
    readable(
      renderToStaticMarkup(
        <BlockTimesProvider chain={chain}>
          <OffersModelProvider value={m}>
            <JobOfferPanel conversation={conversation} />
          </OffersModelProvider>
        </BlockTimesProvider>,
      ),
    );

  it("an offer a business sent: about 5 days left to accept, not 7", async () => {
    const offered = [{ conversationId: conversation.id, customer: OTHER, nonce: "AQ", about: "AQ", days: 7, acceptBy: HEIGHT + 7 * DAY, job: null, accepted: false, at: 1, ref: "0".repeat(31) + "1" }] as never[];
    const m = offers({ kind: "business", store: { jobs: { v: 2, offered, received: [] }, sends: { v: 1, offers: [], accepts: [], extends: [] } } });
    const t = panel(await paced(), m);
    expect(t).toContain("About 5 days left to accept");
    expect(t).not.toContain("About 7 days left to accept");
    expect(t).not.toContain("of 28,800 blocks left to accept");
    // The same row without a pace counts days of 28,800 blocks, and says so.
    expect(panel(null, m)).toContain(`About 7 days of 28,800 blocks left to accept. ${DAY_WORDS.faster}`);
  });

  it("an offer a customer found: about 5 days left to accept, not 7", async () => {
    const found: FoundOffer = { offerId: "71", conversationId: conversation.id, account: OTHER, acceptBy: HEIGHT + 7 * DAY, about: "AA", state: "open", kind: 1, partner: 0, terms: null, termsBytes: null, extended: false, copies: 1, record: null, slip: null };
    const t = panel(await paced(), offers({ found: { ...EMPTY_FOUND, offers: [found] } }));
    expect(t).toContain("About 5 days left to accept");
    expect(t).not.toContain("About 7 days left to accept");
  });

  it("a posting's card and its page: closes in about 22 days, not 30", async () => {
    const board = await sampleBoard();
    const one = await readOne(board, SAMPLE_POSTINGS[0]!.poster, SAMPLE_POSTINGS[0]!.id);
    if (one.kind !== "ok" || one.value === null) throw new Error("no posting");
    const posting = { ...one.value, status: "open" as const, height: HEIGHT, expiresAt: HEIGHT + 30 * DAY };
    const chain = await paced();
    for (const node of [<PostingCard key="card" posting={posting} name="held" />, <PostingDetail key="page" posting={posting} signedIn={false} />]) {
      const t = readable(renderToStaticMarkup(<BlockTimesProvider chain={chain}>{node}</BlockTimesProvider>));
      expect(t).toMatch(/about 22 days/);
      expect(t).not.toMatch(/about 30 days/);
    }
    const card = readable(renderToStaticMarkup(<BlockTimesProvider chain={chain}><PostingCard posting={posting} name="held" /></BlockTimesProvider>));
    expect(card).toContain(JOBS.card.closes("in about 22 days"));
  });

  it("an opportunity's card: closes in about 22 days, not 30", async () => {
    const own = await sampleOpportunities({ as: "business", absent: false, stage: "idle" }).readOwn(SAMPLE_IDS.open);
    const view = own.ok && own.row ? viewOf(own.row) : null;
    if (!view) throw new Error("no opportunity");
    const card = { ...view, status: "open" as const, height: HEIGHT, expiresAt: HEIGHT + 30 * DAY };
    const t = readable(renderToStaticMarkup(<BlockTimesProvider chain={await paced()}><OpportunityCard view={card} /></BlockTimesProvider>));
    expect(t).toContain(OPPORTUNITIES.card.closes("in about 22 days"));
    expect(t).not.toMatch(/about 30 days/);
  });
});
