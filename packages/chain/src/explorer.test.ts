import { describe, expect, it } from "vitest";
import { bech32mEncode } from "./bech32m";
import { createExplorer, DEFAULT_BREAKER_THRESHOLD, DEFAULT_CACHE_MS, DEFAULT_MAX_CONCURRENT, DEFAULT_TIMEOUT_MS, MAX_BODY_BYTES, type ReadResult } from "./explorer";
import { NETWORKS } from "./networks";
import { mappingListSource, readPage } from "./paged_list";
import { ChainError } from "./result";
import { BASE, type Reply, drive, flush, json, status, testExplorer, virtualClock, scriptedFetch } from "./test_support";

const PROGRAM = "sample_list_v1.aleo";
const COUNT_URL = `${BASE}/program/${PROGRAM}/mapping/item_count/0u8`;
const one = (reply: Reply | readonly Reply[]) => () => (Array.isArray(reply) ? reply : [reply as Reply]);
const value = <T>(r: ReadResult<T>): T => {
  if (!r.ok) throw new Error(`expected a value, got ${r.reason}`);
  return r.value;
};
const TX = bech32mEncode("at", new Uint8Array(32).fill(7));

describe("a mapping read", () => {
  it("returns the parsed value and asks with a plain GET", async () => {
    const { explorer, vc, net } = testExplorer(one(json("12u32")));
    const r = await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc);
    expect(value(r)).toEqual({ present: true, text: "12u32", value: { kind: "literal", literal: { type: "u32", value: 12n } } });
    expect(net.calls).toHaveLength(1);
    const call = net.calls[0]!;
    expect(call.url).toBe(COUNT_URL);
    expect(call.init.method).toBe("GET");
    expect(call.init.body).toBeUndefined();
    expect(call.init.credentials).toBe("omit");
    expect(call.init.referrerPolicy).toBe("no-referrer");
  });

  it("reads a struct the way the explorer writes it, with line breaks", async () => {
    const text = "{\n  owner_name: 6513249field,\n  posted_height: 20614010u32,\n  open: true\n}";
    const { explorer, vc } = testExplorer(one(json(text)));
    const r = value(await drive(explorer.mapping(PROGRAM, "items", "5field"), vc));
    expect(r.present && r.value.kind).toBe("struct");
  });

  it("calls an unset key absent when the explorer says null", async () => {
    const { explorer, vc } = testExplorer(one(json(null)));
    expect(value(await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc))).toEqual({ present: false });
  });

  it("never calls a 404 absent: the explorer answers an unset key with null, so a 404 is some other trouble", async () => {
    for (const reply of [status(404), { status: 404, body: "<html>Not Found</html>" }]) {
      const { explorer, vc, net } = testExplorer(one(reply));
      expect(await drive(explorer.mapping(PROGRAM, "names", "6513249field"), vc)).toEqual({ ok: false, reason: "http_error", status: 404, attempts: 1 });
      expect(net.calls).toHaveLength(1);
    }
  });
});

describe("the other reads", () => {
  it("program text, edition, height and a transaction's status", async () => {
    const { explorer, vc } = testExplorer((url) => {
      if (url.endsWith("/latest_edition")) return [json(3)];
      if (url.endsWith(`/program/${PROGRAM}`)) return [json("program sample_list_v1.aleo;\n")];
      if (url.endsWith("/block/height/latest")) return [json(22182454)];
      if (url.includes("/transaction/confirmed/")) return [json({ type: "execute", index: 0, status: "accepted", finalize: [], transaction: {} })];
      return [status(500)];
    });
    expect(value(await drive(explorer.programText(PROGRAM), vc))).toEqual({ present: true, text: "program sample_list_v1.aleo;\n" });
    expect(value(await drive(explorer.programEdition(PROGRAM), vc))).toEqual({ present: true, edition: 3 });
    expect(value(await drive(explorer.latestHeight(), vc))).toBe(22182454);
    expect(value(await drive(explorer.transactionStatus(TX), vc))).toEqual({ present: true, status: "accepted", type: "execute" });
  });

  it("a rejected transaction, and one not in a block yet", async () => {
    const rejected = testExplorer(one(json({ type: "execute", status: "rejected" })));
    expect(value(await drive(rejected.explorer.transactionStatus(TX), rejected.vc))).toEqual({ present: true, status: "rejected", type: "execute" });
    const pending = testExplorer(one(status(404)));
    expect(value(await drive(pending.explorer.transactionStatus(TX), pending.vc))).toEqual({ present: false });
  });

  it("a program that is not deployed is absent", async () => {
    const { explorer, vc } = testExplorer(one(status(404)));
    expect(value(await drive(explorer.programText(PROGRAM), vc))).toEqual({ present: false });
    expect(value(await drive(explorer.programEdition(PROGRAM), vc))).toEqual({ present: false });
  });

  it("the block height always exists, so a 404 there is a failure", async () => {
    const { explorer, vc } = testExplorer(one(status(404)));
    expect(await drive(explorer.latestHeight(), vc)).toMatchObject({ ok: false, reason: "http_error", status: 404, attempts: 1 });
  });
});

describe("retries", () => {
  it("a network error is tried again, after a wait, and then succeeds", async () => {
    const { explorer, vc, net } = testExplorer(one(["network_error", json("1u32")]));
    expect(value(await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc)).present).toBe(true);
    expect(net.calls).toHaveLength(2);
    // jitter fixed at one half: half of 500 plus a quarter of 500
    expect(net.calls[1]!.at - net.calls[0]!.at).toBe(375);
  });

  it("network errors stop at the cap, with waits that double", async () => {
    const { explorer, vc, net } = testExplorer(one("network_error"));
    const r = await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc);
    expect(r).toMatchObject({ ok: false, reason: "network", attempts: 4 });
    expect(net.calls).toHaveLength(4);
    const waits = net.calls.slice(1).map((c, i) => c.at - net.calls[i]!.at);
    expect(waits).toEqual([375, 750, 1500]);
  });

  it("the wait never passes the ceiling", async () => {
    const { explorer, vc, net } = testExplorer(one("network_error"), { maxAttempts: 8, random: () => 0.999999 });
    await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc);
    const waits = net.calls.slice(1).map((c, i) => c.at - net.calls[i]!.at);
    expect(Math.max(...waits)).toBeLessThanOrEqual(8_000);
    expect(waits.at(-1)).toBe(8_000);
  });

  it("429 is tried again up to the cap", async () => {
    const { explorer, vc, net } = testExplorer(one(status(429)));
    expect(await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc)).toMatchObject({ ok: false, reason: "rate_limited", status: 429, attempts: 4 });
    expect(net.calls).toHaveLength(4);
  });

  it("each 5xx is tried again, and a later success is returned", async () => {
    for (const code of [500, 502, 503, 504]) {
      const { explorer, vc, net } = testExplorer(one([status(code), status(code), json("2u32")]));
      expect(value(await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc)).present).toBe(true);
      expect(net.calls).toHaveLength(3);
    }
  });

  it("5xx stops at the cap", async () => {
    const { explorer, vc } = testExplorer(one(status(503)), { maxAttempts: 2 });
    expect(await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc)).toMatchObject({ ok: false, reason: "server_error", status: 503, attempts: 2 });
  });

  it("honours Retry-After in seconds when it is longer than the backoff", async () => {
    const { explorer, vc, net } = testExplorer(one([status(429, { "Retry-After": "7" }), json("3u32")]));
    expect(value(await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc)).present).toBe(true);
    expect(net.calls[1]!.at - net.calls[0]!.at).toBe(7_000);
  });

  it("honours Retry-After as a date", async () => {
    const vcStart = virtualClock().now;
    const date = new Date(vcStart + 12_000).toUTCString();
    const { explorer, vc, net } = testExplorer(one([status(503, { "Retry-After": date }), json("3u32")]));
    expect(value(await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc)).present).toBe(true);
    expect(net.calls[1]!.at - net.calls[0]!.at).toBe(12_000);
  });

  it("keeps the backoff when Retry-After is shorter", async () => {
    const { explorer, vc, net } = testExplorer(one([status(429, { "Retry-After": "0" }), json("3u32")]));
    await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc);
    expect(net.calls[1]!.at - net.calls[0]!.at).toBe(375);
  });

  it("gives up at once when Retry-After asks for more than the cap, and says how long", async () => {
    const { explorer, vc, net } = testExplorer(one(status(429, { "Retry-After": "120" })));
    expect(await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc)).toMatchObject({ ok: false, reason: "rate_limited", retryAfterMs: 120_000, attempts: 1 });
    expect(net.calls).toHaveLength(1);
  });

  it("does not try 400, 401, 403, 404 or 410 again", async () => {
    for (const code of [400, 401, 403, 404, 410]) {
      const { explorer, vc, net } = testExplorer(one(status(code)));
      expect(await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc)).toMatchObject({ ok: false, reason: "http_error", status: code, attempts: 1 });
      expect(net.calls).toHaveLength(1);
    }
    const { explorer, vc, net } = testExplorer(one(status(404)));
    expect(value(await drive(explorer.programText(PROGRAM), vc))).toEqual({ present: false });
    expect(net.calls).toHaveLength(1);
  });

  it("a 5xx whose Retry-After is beyond the cap also ends at once as rate_limited, keeping its status", async () => {
    const { explorer, vc, net } = testExplorer(one(status(503, { "Retry-After": "120" })));
    expect(await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc)).toEqual({ ok: false, reason: "rate_limited", status: 503, retryAfterMs: 120_000, attempts: 1 });
    expect(net.calls).toHaveLength(1);
  });
});

describe("holding back as a whole client", () => {
  const A = `${BASE}/program/${PROGRAM}/mapping/m/1u8`;

  it("a 429 with Retry-After: 5 on one key delays a read of another key", async () => {
    const { explorer, vc, net } = testExplorer((url) => (url === A ? [status(429, { "Retry-After": "5" }), json("1u32")] : [json("2u32")]));
    const start = vc.now;
    const first = explorer.mapping(PROGRAM, "m", "1u8");
    await flush();
    expect(net.calls).toHaveLength(1);
    const second = explorer.mapping(PROGRAM, "m", "2u8");
    await flush();
    expect(net.calls).toHaveLength(1); // the other key waits too
    const results = await drive(Promise.all([first, second]), vc);
    expect(results.every((r) => r.ok)).toBe(true);
    const other = net.calls.find((c) => c.url.endsWith("/2u8"))!;
    expect(other.at - start).toBe(5_000);
  });

  it("a 429 with no Retry-After holds the client back for the backoff", async () => {
    const { explorer, vc, net } = testExplorer((url) => (url === A ? [status(429), json("1u32")] : [json("2u32")]));
    const first = explorer.mapping(PROGRAM, "m", "1u8");
    await flush();
    const second = explorer.mapping(PROGRAM, "m", "2u8");
    await drive(Promise.all([first, second]), vc);
    expect(net.calls.find((c) => c.url.endsWith("/2u8"))!.at - net.calls[0]!.at).toBe(375);
  });

  it("a wait beyond the cap asked on one read ends the others at once, saying how long is left", async () => {
    const { explorer, vc, net } = testExplorer((url) => (url === A ? [status(429, { "Retry-After": "120" })] : [json("2u32")]));
    await drive(explorer.mapping(PROGRAM, "m", "1u8"), vc);
    await vc.advance(20_000);
    expect(await drive(explorer.mapping(PROGRAM, "m", "2u8"), vc)).toEqual({ ok: false, reason: "rate_limited", retryAfterMs: 100_000, attempts: 0 });
    expect(net.calls).toHaveLength(1);
    await vc.advance(100_000);
    expect(value(await drive(explorer.mapping(PROGRAM, "m", "2u8"), vc)).present).toBe(true);
  });

  it("an outage costs a few requests, not every retry of every entry on a page", async () => {
    const { explorer, vc, net } = testExplorer((url) => (url.includes("/item_count/") ? [json("1000u32")] : [status(503)]));
    const source = mappingListSource(explorer, {
      programId: PROGRAM,
      countMapping: "item_count",
      countKey: "0u8",
      countType: "u32",
      indexMapping: "item_at",
      indexType: "u32",
      itemMapping: "items",
      parseId: () => "1field",
      parseItem: () => 1,
    });
    const start = vc.now;
    const page = await drive(readPage(source, { size: 100, concurrency: 16 }), vc);
    expect(page.ok).toBe(true);
    // the count, then at most a threshold's worth of failures plus what was already in flight
    expect(net.calls.length).toBeLessThanOrEqual(1 + DEFAULT_BREAKER_THRESHOLD + DEFAULT_MAX_CONCURRENT);
    expect(vc.now - start).toBeLessThan(2_000);
    const entries = page.ok ? page.value.entries : [];
    expect(entries).toHaveLength(100);
    expect(entries.filter((e) => e.kind === "gap" && e.failure?.reason === "unavailable").length).toBeGreaterThan(80);
  });

  it("pauses after failures in a row, says how long, and sends again once the pause is over", async () => {
    const { explorer, vc, net } = testExplorer((url) => (url === A ? ["network_error"] : [json("2u32")]), { breakerThreshold: 3, breakerCooldownMs: 10_000, maxAttempts: 3 });
    expect(await drive(explorer.mapping(PROGRAM, "m", "1u8"), vc)).toMatchObject({ ok: false, reason: "network", attempts: 3 });
    const r = await drive(explorer.mapping(PROGRAM, "m", "2u8"), vc);
    expect(r).toEqual({ ok: false, reason: "unavailable", retryAfterMs: 10_000, attempts: 0 });
    expect(net.calls).toHaveLength(3);
    await vc.advance(10_000);
    expect(value(await drive(explorer.mapping(PROGRAM, "m", "2u8"), vc)).present).toBe(true);
    expect(net.calls).toHaveLength(4);
  });

  it("after a pause one more failure pauses again, and one answer ends the run", async () => {
    const { explorer, vc } = testExplorer((url) => (url === A ? ["network_error"] : [json("2u32")]), { breakerThreshold: 3, breakerCooldownMs: 10_000, maxAttempts: 1 });
    for (let i = 0; i < 3; i++) await drive(explorer.mapping(PROGRAM, "m", "1u8"), vc);
    await vc.advance(10_000);
    await drive(explorer.mapping(PROGRAM, "m", "1u8"), vc); // one failure after the pause
    expect(await drive(explorer.mapping(PROGRAM, "m", "2u8"), vc)).toMatchObject({ ok: false, reason: "unavailable" });
    await vc.advance(10_000);
    expect((await drive(explorer.mapping(PROGRAM, "m", "2u8"), vc)).ok).toBe(true); // an answer resets the run
    await drive(explorer.mapping(PROGRAM, "m", "1u8"), vc);
    expect((await drive(explorer.mapping(PROGRAM, "m", "3u8"), vc)).ok).toBe(true);
  });

  it("a 4xx or an absent answer is not a failure in a row", async () => {
    const { explorer, vc } = testExplorer((url) => (url === A ? ["network_error"] : [status(400)]), { breakerThreshold: 2, maxAttempts: 1 });
    await drive(explorer.mapping(PROGRAM, "m", "1u8"), vc);
    await drive(explorer.mapping(PROGRAM, "m", "2u8"), vc); // answered: the run starts over
    await drive(explorer.mapping(PROGRAM, "m", "1u8"), vc);
    expect(await drive(explorer.mapping(PROGRAM, "m", "2u8"), vc)).toMatchObject({ ok: false, reason: "http_error" });
  });
});

describe("timeout and abort", () => {
  it("a request with no answer times out, and is not tried again", async () => {
    const { explorer, vc, net } = testExplorer(one("hang"));
    const start = vc.now;
    const r = await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc);
    expect(r).toMatchObject({ ok: false, reason: "timeout", attempts: 1 });
    expect(vc.now - start).toBe(DEFAULT_TIMEOUT_MS);
    expect(net.calls).toHaveLength(1);
    expect(net.calls[0]!.init.signal?.aborted).toBe(true);
  });

  it("the timeout is a setting", async () => {
    const { explorer, vc } = testExplorer(one("hang"), { timeoutMs: 2_500 });
    const start = vc.now;
    await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc);
    expect(vc.now - start).toBe(2_500);
  });

  it("an abort during the request stops it", async () => {
    const { explorer, vc, net } = testExplorer(one("hang"));
    const controller = new AbortController();
    const p = explorer.mapping(PROGRAM, "item_count", "0u8", { signal: controller.signal });
    await flush();
    controller.abort();
    expect(await drive(p, vc)).toMatchObject({ ok: false, reason: "aborted" });
    expect(net.calls[0]!.init.signal?.aborted).toBe(true);
  });

  it("an abort during the wait between attempts stops it, with no further request", async () => {
    const { explorer, vc, net } = testExplorer(one("network_error"));
    const controller = new AbortController();
    const p = explorer.mapping(PROGRAM, "item_count", "0u8", { signal: controller.signal });
    await flush();
    expect(net.calls).toHaveLength(1);
    controller.abort();
    expect(await drive(p, vc)).toMatchObject({ ok: false, reason: "aborted" });
    await vc.advance(60_000);
    expect(net.calls).toHaveLength(1);
  });

  it("an already aborted signal sends nothing", async () => {
    const { explorer, vc, net } = testExplorer(one(json("1u32")));
    const controller = new AbortController();
    controller.abort();
    expect(await drive(explorer.mapping(PROGRAM, "item_count", "0u8", { signal: controller.signal }), vc)).toMatchObject({ ok: false, reason: "aborted", attempts: 0 });
    expect(net.calls).toHaveLength(0);
  });
});

describe("sharing and caching", () => {
  it("ten callers asking for one value make one request", async () => {
    const { explorer, vc, net } = testExplorer(one(json("5u32")));
    const all = Promise.all(Array.from({ length: 10 }, () => explorer.mapping(PROGRAM, "item_count", "0u8")));
    const results = await drive(all, vc);
    expect(net.calls).toHaveLength(1);
    for (const r of results) expect(value(r)).toEqual(value(results[0]!));
  });

  it("one caller giving up does not stop the request for the others", async () => {
    const { explorer, vc, net } = testExplorer(one([json("5u32")]));
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => (release = r));
    const slow = (url: string, init: RequestInit) => gate.then(() => net.fetch(url, init));
    const explorer2 = createExplorer({ network: NETWORKS.testnet, fetch: slow, clock: vc.clock, random: () => 0.5 });
    const a = new AbortController();
    const first = explorer2.mapping(PROGRAM, "item_count", "0u8", { signal: a.signal });
    const second = explorer2.mapping(PROGRAM, "item_count", "0u8");
    await flush();
    a.abort();
    release!();
    expect(await drive(first, vc)).toMatchObject({ ok: false, reason: "aborted" });
    expect(value(await drive(second, vc)).present).toBe(true);
    expect(net.calls).toHaveLength(1);
    void explorer;
  });

  it("when every caller gives up, the request is stopped", async () => {
    const { explorer, vc, net } = testExplorer(one("hang"));
    const a = new AbortController();
    const b = new AbortController();
    const pa = explorer.mapping(PROGRAM, "item_count", "0u8", { signal: a.signal });
    const pb = explorer.mapping(PROGRAM, "item_count", "0u8", { signal: b.signal });
    await flush();
    a.abort();
    await flush();
    expect(net.calls[0]!.init.signal?.aborted).toBe(false);
    b.abort();
    await drive(Promise.all([pa, pb]), vc);
    expect(net.calls[0]!.init.signal?.aborted).toBe(true);
  });

  it("keeps each kind of answer for its own lifetime", async () => {
    const cases: [string, (e: ReturnType<typeof testExplorer>["explorer"]) => Promise<unknown>, Reply, number][] = [
      ["mapping", (e) => e.mapping(PROGRAM, "item_count", "0u8"), json("1u32"), DEFAULT_CACHE_MS.mapping],
      ["program", (e) => e.programText(PROGRAM), json("program sample_list_v1.aleo;"), DEFAULT_CACHE_MS.program],
      ["edition", (e) => e.programEdition(PROGRAM), json(0), DEFAULT_CACHE_MS.edition],
      ["height", (e) => e.latestHeight(), json(100), DEFAULT_CACHE_MS.height],
      ["transaction", (e) => e.transactionStatus(TX), json({ type: "fee", status: "accepted" }), DEFAULT_CACHE_MS.transaction],
    ];
    for (const [kind, read, reply, lifetime] of cases) {
      const { explorer, vc, net } = testExplorer(one(reply));
      await drive(read(explorer), vc);
      await vc.advance(lifetime - 1);
      await drive(read(explorer), vc);
      expect(net.calls, `${kind} within its lifetime`).toHaveLength(1);
      await vc.advance(1);
      await drive(read(explorer), vc);
      expect(net.calls, `${kind} after its lifetime`).toHaveLength(2);
    }
    expect(DEFAULT_CACHE_MS.height).toBeLessThan(DEFAULT_CACHE_MS.mapping);
    expect(DEFAULT_CACHE_MS.mapping).toBeLessThan(DEFAULT_CACHE_MS.program);
  });

  it("an absent answer is kept too, but a failure is not", async () => {
    const absent = testExplorer(one(json(null)));
    await drive(absent.explorer.mapping(PROGRAM, "item_count", "0u8"), absent.vc);
    await drive(absent.explorer.mapping(PROGRAM, "item_count", "0u8"), absent.vc);
    expect(absent.net.calls).toHaveLength(1);
    const failing = testExplorer(one(status(400)));
    await drive(failing.explorer.mapping(PROGRAM, "item_count", "0u8"), failing.vc);
    await drive(failing.explorer.mapping(PROGRAM, "item_count", "0u8"), failing.vc);
    expect(failing.net.calls).toHaveLength(2);
  });

  it("an older answer that lands after a fresh one does not replace it in the cache", async () => {
    const vc = virtualClock();
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => (release = r));
    let n = 0;
    const fetchFn = async () => {
      n++;
      if (n === 1) {
        await gate;
        return new Response(JSON.stringify("1u32"));
      }
      return new Response(JSON.stringify("2u32"));
    };
    const explorer = createExplorer({ network: NETWORKS.testnet, fetch: fetchFn, clock: vc.clock, random: () => 0.5 });
    const old = explorer.mapping(PROGRAM, "item_count", "0u8");
    await flush();
    const fresh = value(await drive(explorer.mapping(PROGRAM, "item_count", "0u8", { fresh: true }), vc));
    expect(fresh.present && fresh.text).toBe("2u32");
    release!();
    const late = value(await drive(old, vc));
    expect(late.present && late.text).toBe("1u32");
    const cached = value(await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc));
    expect(cached.present && cached.text).toBe("2u32");
    expect(n).toBe(2);
  });

  it("a fresh read skips the cache and refreshes it", async () => {
    const { explorer, vc, net } = testExplorer(one([json("1u32"), json("2u32")]));
    await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc);
    const fresh = value(await drive(explorer.mapping(PROGRAM, "item_count", "0u8", { fresh: true }), vc));
    expect(fresh.present && fresh.text).toBe("2u32");
    const cached = value(await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc));
    expect(cached.present && cached.text).toBe("2u32");
    expect(net.calls).toHaveLength(2);
  });

  it("clearCache forgets every answer", async () => {
    const { explorer, vc, net } = testExplorer(one(json("1u32")));
    await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc);
    explorer.clearCache();
    await drive(explorer.mapping(PROGRAM, "item_count", "0u8"), vc);
    expect(net.calls).toHaveLength(2);
  });

  it("a lifetime of 0 turns the cache off for that kind", async () => {
    const { explorer, vc, net } = testExplorer(one(json(5)), { cacheMs: { height: 0 } });
    await drive(explorer.latestHeight(), vc);
    await drive(explorer.latestHeight(), vc);
    expect(net.calls).toHaveLength(2);
  });

  it("the cache keeps at most its number of entries", async () => {
    const { explorer, vc, net } = testExplorer(() => [json("1u32")], { maxCacheEntries: 2 });
    for (const k of ["1u8", "2u8", "3u8"]) await drive(explorer.mapping(PROGRAM, "m", k), vc);
    await drive(explorer.mapping(PROGRAM, "m", "1u8"), vc); // pushed out by the third
    await drive(explorer.mapping(PROGRAM, "m", "3u8"), vc); // still there
    expect(net.calls.map((c) => c.url.split("/").at(-1))).toEqual(["1u8", "2u8", "3u8", "1u8"]);
  });
});

describe("the concurrency limit", () => {
  it("holds requests in flight to the limit, and starts the rest as places free", async () => {
    const vc = virtualClock();
    const pending: (() => void)[] = [];
    const net = scriptedFetch(vc, () => [json("1u32")]);
    let open = 0;
    let maxOpen = 0;
    const gated = (url: string, init: RequestInit) => {
      open++;
      maxOpen = Math.max(maxOpen, open);
      return new Promise<void>((r) => pending.push(r)).then(() => {
        open--;
        return net.fetch(url, init);
      });
    };
    const explorer = createExplorer({ network: NETWORKS.testnet, fetch: gated, clock: vc.clock, random: () => 0.5, maxConcurrent: 2 });
    const reads = ["1u8", "2u8", "3u8", "4u8", "5u8"].map((k) => explorer.mapping(PROGRAM, "m", k));
    await flush();
    expect(open).toBe(2);
    while (pending.length > 0) {
      pending.shift()!();
      await flush();
      expect(open).toBeLessThanOrEqual(2);
    }
    const results = await drive(Promise.all(reads), vc);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(maxOpen).toBe(2);
    expect(net.calls).toHaveLength(5);
  });

  it("a read that gives up while waiting for a place never sends", async () => {
    const { explorer, vc, net } = testExplorer(one("hang"), { maxConcurrent: 1 });
    const first = explorer.mapping(PROGRAM, "m", "1u8");
    const c = new AbortController();
    const second = explorer.mapping(PROGRAM, "m", "2u8", { signal: c.signal });
    await flush();
    c.abort();
    expect(await drive(second, vc)).toMatchObject({ ok: false, reason: "aborted", attempts: 0 });
    await drive(first, vc);
    expect(net.calls.map((x) => x.url.split("/").at(-1))).toEqual(["1u8"]);
  });
});

describe("a body that is not what was expected", () => {
  const cases: [string, (e: ReturnType<typeof testExplorer>["explorer"]) => Promise<ReadResult<unknown>>, Reply][] = [
    ["a mapping value that is a number", (e) => e.mapping(PROGRAM, "m", "1u8"), json(12)],
    ["a mapping value that is an object", (e) => e.mapping(PROGRAM, "m", "1u8"), json({ a: 1 })],
    ["a mapping value that is not a literal", (e) => e.mapping(PROGRAM, "m", "1u8"), json("12u33")],
    ["a mapping value out of range", (e) => e.mapping(PROGRAM, "m", "1u8"), json("256u8")],
    ["text that is not JSON", (e) => e.mapping(PROGRAM, "m", "1u8"), { status: 200, body: "<html>" }],
    ["an empty body", (e) => e.mapping(PROGRAM, "m", "1u8"), { status: 200, body: "" }],
    ["an edition as text", (e) => e.programEdition(PROGRAM), json("1")],
    ["a negative edition", (e) => e.programEdition(PROGRAM), json(-1)],
    ["a fractional height", (e) => e.latestHeight(), json(1.5)],
    ["a height as text", (e) => e.latestHeight(), json("100")],
    ["program text that is not a program", (e) => e.programText(PROGRAM), json("hello")],
    ["a transaction with no status", (e) => e.transactionStatus(TX), json({ type: "execute" })],
    ["a transaction with an unknown status", (e) => e.transactionStatus(TX), json({ type: "execute", status: "aborted" })],
    ["a transaction as a list", (e) => e.transactionStatus(TX), json([])],
  ];
  for (const [what, read, reply] of cases) {
    it(what, async () => {
      const { explorer, vc, net } = testExplorer(one(reply));
      expect(await drive(read(explorer), vc)).toMatchObject({ ok: false, reason: "bad_body", attempts: 1 });
      expect(net.calls).toHaveLength(1);
    });
  }

  it("a body over the limit", async () => {
    const { explorer, vc } = testExplorer(one({ status: 200, body: JSON.stringify("x".repeat(4 * 1024 * 1024 + 1)) }));
    expect(await drive(explorer.programText(PROGRAM), vc)).toMatchObject({ ok: false, reason: "bad_body" });
  });

  /** A body that never ends, counting what was read from it. */
  const endless = () => {
    const seen = { pulls: 0, cancelled: false };
    const chunk = new Uint8Array(1024 * 1024).fill(0x20);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        seen.pulls++;
        controller.enqueue(chunk);
      },
      cancel() {
        seen.cancelled = true;
      },
    });
    return { stream, seen };
  };

  it("a declared length over the limit is refused before the body is read", async () => {
    const vc = virtualClock();
    const { stream, seen } = endless();
    const explorer = createExplorer({ network: NETWORKS.testnet, fetch: async () => new Response(stream, { headers: { "content-length": String(MAX_BODY_BYTES + 1) } }), clock: vc.clock });
    expect(await drive(explorer.programText(PROGRAM), vc)).toMatchObject({ ok: false, reason: "bad_body", attempts: 1 });
    expect(seen.pulls).toBeLessThanOrEqual(1); // a stream may fill its queue once on its own
    expect(seen.cancelled).toBe(true);
  });

  it("a body with no length stops being read once it passes the limit", async () => {
    const vc = virtualClock();
    const { stream, seen } = endless();
    const explorer = createExplorer({ network: NETWORKS.testnet, fetch: async () => new Response(stream), clock: vc.clock });
    expect(await drive(explorer.programText(PROGRAM), vc)).toMatchObject({ ok: false, reason: "bad_body", attempts: 1 });
    expect(seen.pulls).toBeLessThanOrEqual(MAX_BODY_BYTES / (1024 * 1024) + 2);
    expect(seen.cancelled).toBe(true);
  });

  it("a body that is not UTF-8", async () => {
    const vc = virtualClock();
    const explorer = createExplorer({ network: NETWORKS.testnet, fetch: async () => new Response(new Uint8Array([0x22, 0xff, 0x22])), clock: vc.clock });
    expect(await drive(explorer.mapping(PROGRAM, "m", "1u8"), vc)).toMatchObject({ ok: false, reason: "bad_body" });
  });
});

describe("refusing to build an address", () => {
  const refused: [string, (e: ReturnType<typeof testExplorer>["explorer"]) => Promise<ReadResult<unknown>>, string][] = [
    ["a program id with a slash", (e) => e.mapping("a/b.aleo", "m", "1u8"), "bad_program_id"],
    ["a program id climbing out", (e) => e.programText("../x.aleo"), "bad_program_id"],
    ["a program id without .aleo", (e) => e.programEdition("sample"), "bad_program_id"],
    ["a program id in capitals", (e) => e.programText("Sample.aleo"), "bad_program_id"],
    ["a program id too long", (e) => e.programText(`${"a".repeat(32)}.aleo`), "bad_program_id"],
    ["a mapping name with a slash", (e) => e.mapping(PROGRAM, "m/../x", "1u8"), "bad_identifier"],
    ["a mapping name with a query", (e) => e.mapping(PROGRAM, "m?x=1", "1u8"), "bad_identifier"],
    ["a mapping name starting with a digit", (e) => e.mapping(PROGRAM, "1m", "1u8"), "bad_identifier"],
    ["a key with a path in it", (e) => e.mapping(PROGRAM, "m", "1u8/../../x"), "bad_key"],
    ["a key that is plain text", (e) => e.mapping(PROGRAM, "m", "alice"), "bad_key"],
    ["a key with a percent sign", (e) => e.mapping(PROGRAM, "m", "1u8%2F"), "bad_key"],
    ["a key that is empty", (e) => e.mapping(PROGRAM, "m", ""), "bad_key"],
    ["a key with a space", (e) => e.mapping(PROGRAM, "m", " 1u8"), "bad_key"],
    ["a transaction id with a bad checksum", (e) => e.transactionStatus(TX.slice(0, -1) + (TX.endsWith("q") ? "p" : "q")), "bad_transaction_id"],
    ["a transaction id that is a path", (e) => e.transactionStatus("../block/1"), "bad_transaction_id"],
  ];
  for (const [what, read, why] of refused) {
    it(what, async () => {
      const { explorer, vc, net } = testExplorer(one(json("1u32")));
      expect(await drive(read(explorer), vc)).toEqual({ ok: false, reason: "bad_request", path: why, attempts: 0 });
      expect(net.calls).toHaveLength(0);
    });
  }
});

describe("never a thrown error", () => {
  it("a fetch that throws at once is a network failure", async () => {
    const vc = virtualClock();
    const explorer = createExplorer({
      network: NETWORKS.testnet,
      fetch: () => {
        throw new Error("boom");
      },
      clock: vc.clock,
      random: () => 0.5,
    });
    expect(await drive(explorer.latestHeight(), vc)).toMatchObject({ ok: false, reason: "network", attempts: 4 });
  });

  it("a body that fails to read is a network failure, tried again", async () => {
    const vc = virtualClock();
    let n = 0;
    const explorer = createExplorer({
      network: NETWORKS.testnet,
      fetch: async () => {
        n++;
        return { status: 200, headers: new Headers(), body: null, text: () => Promise.reject(new Error("cut")) } as unknown as Response;
      },
      clock: vc.clock,
      random: () => 0.5,
      maxAttempts: 2,
    });
    expect(await drive(explorer.latestHeight(), vc)).toMatchObject({ ok: false, reason: "network", attempts: 2 });
    expect(n).toBe(2);
  });

  it("settings that make no sense are refused when the client is made", () => {
    const f = () => Promise.reject(new Error());
    expect(() => createExplorer({ network: NETWORKS.testnet, fetch: undefined as never })).toThrow(ChainError);
    for (const bad of [
      { timeoutMs: 0 },
      { maxConcurrent: -1 },
      { maxConcurrent: 0.5 },
      { maxConcurrent: 2.5 },
      { maxAttempts: 0.5 },
      { maxAttempts: 0 },
      { maxCacheEntries: 0.5 },
      { maxCacheEntries: Number.NaN },
      { breakerThreshold: 0 },
      { breakerThreshold: 1.5 },
      { breakerCooldownMs: 0 },
    ]) {
      expect(() => createExplorer({ network: NETWORKS.testnet, fetch: f, ...bad }), JSON.stringify(bad)).toThrow(ChainError);
    }
  });

  it("refuses a network that is not one of NETWORKS, so the pins and the reads cannot disagree", () => {
    const f = () => Promise.reject(new Error());
    expect(() => createExplorer({ network: { ...NETWORKS.testnet, name: "mainnet" }, fetch: f })).toThrow(ChainError);
    expect(() => createExplorer({ network: { ...NETWORKS.testnet }, fetch: f })).toThrow(ChainError);
    expect(() => createExplorer({ network: { ...NETWORKS.mainnet, explorerBase: "https://example.invalid/v2/mainnet" }, fetch: f })).toThrow(ChainError);
    expect(() => createExplorer({ network: undefined as never, fetch: f })).toThrow(ChainError);
    expect(() => createExplorer({ network: { name: "toString" } as never, fetch: f })).toThrow(ChainError);
    expect(createExplorer({ network: NETWORKS.mainnet, fetch: f }).network).toBe(NETWORKS.mainnet);
  });

  it("reads the network it was made for", async () => {
    const vc = virtualClock();
    const net = scriptedFetch(vc, () => [json(1)]);
    const explorer = createExplorer({ network: NETWORKS.mainnet, fetch: net.fetch, clock: vc.clock });
    await drive(explorer.latestHeight(), vc);
    expect(net.calls[0]!.url).toBe("https://api.explorer.provable.com/v2/mainnet/block/height/latest");
  });
});
