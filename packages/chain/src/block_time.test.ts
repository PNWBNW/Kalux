import { describe, expect, it } from "vitest";
import { DEFAULT_BREAKER_THRESHOLD, DEFAULT_CACHE_MS, DEFAULT_MAX_BLOCK_CONCURRENT, DEFAULT_MAX_CONCURRENT, DEFAULT_TIMEOUT_MS, MAX_BLOCK_TIMESTAMP, MAX_BODY_BYTES, type ReadResult } from "./explorer";
import { MAX_HEIGHT } from "./explorer_paths";
import { NETWORKS } from "./networks";
import { BASE, type Reply, drive, json, status, testExplorer } from "./test_support";

// The block-time read: `block/<height>`, whose header carries the block's own timestamp.

const one = (reply: Reply | readonly Reply[]) => () => (Array.isArray(reply) ? reply : [reply as Reply]);
const value = <T>(r: ReadResult<T>): T => {
  if (!r.ok) throw new Error(`expected a value, got ${r.reason}`);
  return r.value;
};

// The live explorer's answer for testnet block 1,000,000 (read 2026-12-04), with every part of the
// block kept as it came except `authority`, whose 85 KB of batch certificates are cut to one entry,
// and the two block hashes, replaced by made-up ones (the real hash spells a name this
// repository's boundary test keeps out). The read uses neither hash.
const REAL_BLOCK = {
  block_hash: "ab1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
  previous_hash: "ab1pppppppppppppppppppppppppppppppppppppppppppppppppppppppppp",
  header: {
    previous_state_root: "sr1lac2lxpjgg69m7kfp5tlzay5dkruacc387v6vqh72jzamq52tygsjxdasq",
    transactions_root: "2347499756727239097527357730627929185508370696360031054030113664724940109165field",
    finalize_root: "7376391428299445179644229007447284125748585886412407429277970224426699255611field",
    ratifications_root: "3413219428873550433877975261727528313578773195263470473450440113516139091491field",
    solutions_root: "0field",
    subdag_root: "1671072074362682499082612355809373684529351769646629834234319779112571157469field",
    metadata: {
      network: 1,
      round: 2008352,
      height: 1000000,
      cumulative_weight: "105267960653456776",
      cumulative_proof_target: "0",
      coinbase_target: 536870911,
      proof_target: 134217728,
      last_coinbase_target: 536870911,
      last_coinbase_timestamp: 1725879409,
      timestamp: 1726043046,
    },
  },
  authority: { type: "quorum", subdag: { subdag: { "2008350": [{ batch_header: { round: 2008350, timestamp: 1726043045, transmission_ids: [] } }] } } },
  ratifications: [
    { type: "block_reward", amount: 23782343 },
    { type: "puzzle_reward", amount: 0 },
  ],
  solutions: { version: 1 },
  aborted_solution_ids: [],
  transactions: [],
  aborted_transaction_ids: [],
};
const HEIGHT = 1_000_000;
const URL = `${BASE}/block/${HEIGHT}`;

/** The real block with its metadata changed. */
const withMeta = (meta: Record<string, unknown>) => ({ ...REAL_BLOCK, header: { ...REAL_BLOCK.header, metadata: { ...REAL_BLOCK.header.metadata, ...meta } } });

describe("a block's time", () => {
  it("reads the timestamp from the block's header, asking for the block by height", async () => {
    const { explorer, vc, net } = testExplorer(one(json(REAL_BLOCK)));
    expect(value(await drive(explorer.blockTime(HEIGHT), vc))).toEqual({ present: true, height: HEIGHT, timestamp: 1726043046 });
    expect(net.calls.map((c) => c.url)).toEqual([URL]);
    expect(net.calls[0]!.init.method).toBe("GET");
    expect(net.calls[0]!.init.credentials).toBe("omit");
  });

  it("reads a block the size the live explorer sends (about 140 to 230 KB)", async () => {
    const big = { ...REAL_BLOCK, authority: { type: "quorum", subdag: { filler: "x".repeat(230_000) } } };
    const { explorer, vc } = testExplorer(one(json(big)));
    expect(value(await drive(explorer.blockTime(HEIGHT), vc))).toMatchObject({ present: true, timestamp: 1726043046 });
  });

  it("calls a block the network has not reached absent, never a time", async () => {
    // The explorer answers a height above the latest with 404 "Block not found".
    const { explorer, vc } = testExplorer(one({ status: 404, body: JSON.stringify({ statusCode: 404, message: "Block not found" }) }));
    expect(value(await drive(explorer.blockTime(99_999_999), vc))).toEqual({ present: false });
    const nulled = testExplorer(one(json(null)));
    expect(value(await drive(nulled.explorer.blockTime(HEIGHT), nulled.vc))).toEqual({ present: false });
  });

  it("takes a time from the network's first block on, and no earlier: each network has its own", async () => {
    // Testnet's block 0 has timestamp 1715776496 and mainnet's 1725462000 (read 2026-12-04).
    expect(NETWORKS.testnet.genesisTimestamp).toBe(1_715_776_496);
    expect(NETWORKS.mainnet.genesisTimestamp).toBe(1_725_462_000);
    const first = testExplorer(one(json(withMeta({ timestamp: NETWORKS.testnet.genesisTimestamp }))));
    expect(value(await drive(first.explorer.blockTime(HEIGHT), first.vc))).toMatchObject({ present: true, timestamp: 1_715_776_496 });
    // A time between the two networks' first blocks is a testnet time, never a mainnet one.
    const between = NETWORKS.mainnet.genesisTimestamp - 1;
    const test = testExplorer(one(json(withMeta({ timestamp: between }))));
    expect(value(await drive(test.explorer.blockTime(HEIGHT), test.vc))).toMatchObject({ present: true });
    const main = testExplorer(one(json(withMeta({ network: 0, timestamp: between }))), { network: NETWORKS.mainnet });
    expect(await drive(main.explorer.blockTime(HEIGHT), main.vc)).toMatchObject({ ok: false, reason: "bad_body" });
  });

  it("reads the network the client was made for, and refuses a block of the other one", async () => {
    const main = testExplorer(one(json(withMeta({ network: 0 }))), { network: NETWORKS.mainnet });
    expect(value(await drive(main.explorer.blockTime(HEIGHT), main.vc))).toMatchObject({ present: true });
    expect(main.net.calls[0]!.url).toBe(`${NETWORKS.mainnet.explorerBase}/block/${HEIGHT}`);
    const crossed = testExplorer(one(json(REAL_BLOCK)), { network: NETWORKS.mainnet });
    expect(await drive(crossed.explorer.blockTime(HEIGHT), crossed.vc)).toMatchObject({ ok: false, reason: "bad_body" });
  });
});

describe("refusing a block that is not what was asked for", () => {
  const malformed: [string, unknown][] = [
    ["a number", 1726043046],
    ["a string", "1726043046"],
    ["a list", [REAL_BLOCK]],
    ["no header", { ...REAL_BLOCK, header: undefined }],
    ["a header with no metadata", { ...REAL_BLOCK, header: { ...REAL_BLOCK.header, metadata: undefined } }],
    ["metadata that is a list", { ...REAL_BLOCK, header: { ...REAL_BLOCK.header, metadata: [1, 2] } }],
    ["another block's height", withMeta({ height: HEIGHT + 1 })],
    ["the height as text", withMeta({ height: String(HEIGHT) })],
    ["no timestamp", withMeta({ timestamp: undefined })],
    ["the timestamp as text", withMeta({ timestamp: "1726043046" })],
    ["a timestamp with a fraction", withMeta({ timestamp: 1726043046.5 })],
    ["a timestamp in milliseconds", withMeta({ timestamp: 1726043046000 })],
    ["a timestamp before 2020", withMeta({ timestamp: 1_000_000_000 })],
    ["a timestamp in 2020, before the network began", withMeta({ timestamp: 1_577_836_800 })],
    ["a timestamp one second before testnet's first block", withMeta({ timestamp: NETWORKS.testnet.genesisTimestamp - 1 })],
    ["a timestamp after 2100", withMeta({ timestamp: MAX_BLOCK_TIMESTAMP + 1 })],
    ["a negative timestamp", withMeta({ timestamp: -1 })],
    ["no network", withMeta({ network: undefined })],
  ];
  for (const [what, body] of malformed) {
    it(what, async () => {
      const { explorer, vc, net } = testExplorer(one(json(body)));
      expect(await drive(explorer.blockTime(HEIGHT), vc)).toEqual({ ok: false, reason: "bad_body", status: 200, attempts: 1 });
      // A body of the wrong shape is not tried again.
      expect(net.calls).toHaveLength(1);
    });
  }

  it("text that is not JSON, and a body over the limit", async () => {
    const text = testExplorer(one({ status: 200, body: "<html>block</html>" }));
    expect(await drive(text.explorer.blockTime(HEIGHT), text.vc)).toMatchObject({ ok: false, reason: "bad_body" });
    const huge = testExplorer(one({ status: 200, body: "x".repeat(MAX_BODY_BYTES + 1) }));
    expect(await drive(huge.explorer.blockTime(HEIGHT), huge.vc)).toMatchObject({ ok: false, reason: "bad_body" });
  });

  it("a 400 (the explorer's answer to a height it cannot read) is a failure, not absent", async () => {
    const { explorer, vc } = testExplorer(one(status(400)));
    expect(await drive(explorer.blockTime(HEIGHT), vc)).toMatchObject({ ok: false, reason: "http_error", status: 400, attempts: 1 });
  });

  for (const [what, height] of [
    ["a negative height", -1],
    ["a height with a fraction", 1.5],
    ["a height past a u32", MAX_HEIGHT + 1],
    ["not a number", Number.NaN],
    ["a height given as text", "12/../../x" as unknown as number],
  ] as const) {
    it(`${what} is refused before anything is sent`, async () => {
      const { explorer, vc, net } = testExplorer(one(json(REAL_BLOCK)));
      expect(await drive(explorer.blockTime(height), vc)).toEqual({ ok: false, reason: "bad_request", path: "bad_height", attempts: 0 });
      expect(net.calls).toHaveLength(0);
    });
  }
});

describe("a block's time is read once, and the explorer is not pressed", () => {
  it("is kept for an hour: asking again for the same height sends nothing", async () => {
    const { explorer, vc, net } = testExplorer(one(json(REAL_BLOCK)));
    await drive(explorer.blockTime(HEIGHT), vc);
    await vc.advance(DEFAULT_CACHE_MS.block - 1);
    expect(value(await drive(explorer.blockTime(HEIGHT), vc))).toMatchObject({ timestamp: 1726043046 });
    expect(net.calls).toHaveLength(1);
    expect(DEFAULT_CACHE_MS.block).toBe(60 * 60_000);
  });

  it("ten callers asking for one height make one request", async () => {
    const { explorer, vc, net } = testExplorer(one(json(REAL_BLOCK)));
    const all = await drive(Promise.all(Array.from({ length: 10 }, () => explorer.blockTime(HEIGHT))), vc);
    expect(all.every((r) => r.ok)).toBe(true);
    expect(net.calls).toHaveLength(1);
  });

  it("an absent block is not kept: the next read asks again", async () => {
    const { explorer, vc, net } = testExplorer(one([status(404), json(REAL_BLOCK)]));
    expect(value(await drive(explorer.blockTime(HEIGHT), vc))).toEqual({ present: false });
    expect(value(await drive(explorer.blockTime(HEIGHT), vc))).toMatchObject({ present: true });
    expect(net.calls).toHaveLength(2);
  });

  it("a failure is not kept either", async () => {
    const { explorer, vc, net } = testExplorer(one([json({ header: {} }), json(REAL_BLOCK)]));
    expect(await drive(explorer.blockTime(HEIGHT), vc)).toMatchObject({ ok: false, reason: "bad_body" });
    expect(value(await drive(explorer.blockTime(HEIGHT), vc))).toMatchObject({ present: true });
    expect(net.calls).toHaveLength(2);
  });

  it("a 503 is tried again after a growing wait, then answers", async () => {
    const { explorer, vc, net } = testExplorer(one([status(503), status(503), json(REAL_BLOCK)]));
    expect(value(await drive(explorer.blockTime(HEIGHT), vc))).toMatchObject({ present: true });
    const waits = net.calls.slice(1).map((c, i) => c.at - net.calls[i]!.at);
    expect(waits).toEqual([375, 750]);
  });

  it("a 429 with Retry-After holds back every read of the client, block or not", async () => {
    const { explorer, vc, net } = testExplorer((url) => (url.endsWith(`/block/${HEIGHT}`) ? [status(429, { "Retry-After": "5" }), json(REAL_BLOCK)] : [json(22213739)]));
    const block = explorer.blockTime(HEIGHT);
    await vc.advance(1);
    const height = explorer.latestHeight();
    await drive(Promise.all([block, height]), vc);
    const heightCall = net.calls.find((c) => c.url.endsWith("/block/height/latest"))!;
    expect(heightCall.at - net.calls[0]!.at).toBeGreaterThanOrEqual(5_000);
  });

  it("an outage ends as a failure the page can show, after the capped attempts", async () => {
    const { explorer, vc, net } = testExplorer(one(status(503)));
    expect(await drive(explorer.blockTime(HEIGHT), vc)).toMatchObject({ ok: false, reason: "server_error", status: 503, attempts: 4 });
    expect(net.calls).toHaveLength(4);
  });

  it("a request with no answer times out and is not tried again", async () => {
    const { explorer, vc, net } = testExplorer(one("hang"));
    expect(await drive(explorer.blockTime(HEIGHT), vc)).toMatchObject({ ok: false, reason: "timeout", attempts: 1 });
    expect(net.calls).toHaveLength(1);
  });
});

describe("block reads never hold up or pause the page's own reads", () => {
  const blocksHang = (url: string): readonly Reply[] => (/\/block\/\d+$/.test(url) ? ["hang"] : [json(22213739)]);

  it("block reads have places of their own: twelve that hang take two, and the height read is sent at once", async () => {
    expect(DEFAULT_MAX_BLOCK_CONCURRENT).toBe(2);
    const { explorer, vc, net } = testExplorer(blocksHang);
    const blocks = Array.from({ length: 12 }, (_, i) => explorer.blockTime(HEIGHT + i));
    await vc.advance(1);
    expect(net.calls).toHaveLength(DEFAULT_MAX_BLOCK_CONCURRENT);
    const sentAt = vc.now;
    expect(value(await drive(explorer.latestHeight(), vc))).toBe(22213739);
    const heightCall = net.calls.find((c) => c.url.endsWith("/block/height/latest"))!;
    expect(heightCall.at).toBe(sentAt);
    // Every block read still ends, as a timeout, two at a time.
    const all = await drive(Promise.all(blocks), vc);
    expect(all.map((r) => (r.ok ? "ok" : r.reason))).toEqual(Array(12).fill("timeout"));
    expect(net.maxOpen).toBeLessThanOrEqual(DEFAULT_MAX_BLOCK_CONCURRENT + 1);
  });

  it("twelve block reads that time out do not pause the client: a mapping read after them is still sent", async () => {
    expect(12).toBeGreaterThan(DEFAULT_BREAKER_THRESHOLD);
    const { explorer, vc, net } = testExplorer((url) => (/\/block\/\d+$/.test(url) ? ["hang"] : [json("1u8")]));
    const all = await drive(Promise.all(Array.from({ length: 12 }, (_, i) => explorer.blockTime(HEIGHT + i))), vc);
    expect(all.every((r) => !r.ok && r.reason === "timeout")).toBe(true);
    const before = net.calls.length;
    const r = await drive(explorer.mapping("credits.aleo", "account", "1u8"), vc);
    expect(r).toMatchObject({ ok: true });
    expect(net.calls.length).toBe(before + 1);
  });

  it("the page's own reads still pause the client, and a block read waits that pause out too", async () => {
    const { explorer, vc, net } = testExplorer((url) => (/\/block\/\d+$/.test(url) ? [json(REAL_BLOCK)] : ["network_error"]), { maxAttempts: 1 });
    for (let i = 0; i < DEFAULT_BREAKER_THRESHOLD; i++) await drive(explorer.mapping("credits.aleo", "account", `${i}u8`), vc);
    const sent = net.calls.length;
    expect(await drive(explorer.blockTime(HEIGHT), vc)).toMatchObject({ ok: false, reason: "unavailable", attempts: 0 });
    expect(net.calls.length).toBe(sent);
  });

  it("block reads leave the page's six places free", async () => {
    const { explorer, vc, net } = testExplorer((url) => (/\/block\/\d+$/.test(url) ? ["hang"] : ["hang"]));
    void Array.from({ length: 12 }, (_, i) => explorer.blockTime(HEIGHT + i));
    void Array.from({ length: DEFAULT_MAX_CONCURRENT }, (_, i) => explorer.mapping("credits.aleo", "account", `${i}u8`));
    await vc.advance(1);
    expect(net.calls.filter((c) => /\/block\/\d+$/.test(c.url))).toHaveLength(DEFAULT_MAX_BLOCK_CONCURRENT);
    expect(net.calls.filter((c) => c.url.includes("/mapping/"))).toHaveLength(DEFAULT_MAX_CONCURRENT);
    await vc.advance(DEFAULT_TIMEOUT_MS * 10);
  });

  it("a caller that gives up stops the block read: its place is freed for the next", async () => {
    const { explorer, vc, net } = testExplorer(blocksHang);
    const controller = new AbortController();
    const first = explorer.blockTime(HEIGHT, { signal: controller.signal });
    void explorer.blockTime(HEIGHT + 1);
    void explorer.blockTime(HEIGHT + 2);
    await vc.advance(1);
    expect(net.calls).toHaveLength(2);
    controller.abort();
    expect(await first).toMatchObject({ ok: false, reason: "aborted" });
    await vc.advance(1);
    expect(net.calls.map((c) => c.url)).toEqual([URL, `${BASE}/block/${HEIGHT + 1}`, `${BASE}/block/${HEIGHT + 2}`]);
    expect((net.calls[0]!.init.signal as AbortSignal).aborted).toBe(true);
    await vc.advance(DEFAULT_TIMEOUT_MS * 10);
  });
});
