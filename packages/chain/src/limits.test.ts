import { describe, expect, it } from "vitest";
import { backoffDelay, parseRetryAfter } from "./backoff";
import { createLimiter } from "./limiter";
import { createReadCache } from "./read_cache";

describe("backoff", () => {
  const settings = { baseDelayMs: 500, maxDelayMs: 8_000 };

  it("doubles, with half the wait fixed and half random", () => {
    expect([0, 1, 2, 3, 4].map((n) => backoffDelay(n, settings, 0))).toEqual([250, 500, 1000, 2000, 4000]);
    expect([0, 1, 2, 3, 4].map((n) => backoffDelay(n, settings, 0.999999))).toEqual([500, 1000, 2000, 4000, 8000]);
  });

  it("never passes the ceiling and is never zero", () => {
    for (let n = 0; n < 40; n++) {
      const d = backoffDelay(n, settings, 0.7);
      expect(d).toBeGreaterThan(0);
      expect(d).toBeLessThanOrEqual(8_000);
    }
    expect(backoffDelay(3, settings, Number.NaN)).toBe(2000);
    expect(backoffDelay(3, settings, 5)).toBe(4000);
  });
});

describe("Retry-After", () => {
  const now = Date.UTC(2026, 11, 3, 12, 0, 0);

  it("reads seconds and HTTP dates", () => {
    expect(parseRetryAfter("0", now)).toBe(0);
    expect(parseRetryAfter("30", now)).toBe(30_000);
    expect(parseRetryAfter(" 5 ", now)).toBe(5_000);
    expect(parseRetryAfter(new Date(now + 9_000).toUTCString(), now)).toBe(9_000);
    expect(parseRetryAfter(new Date(now - 9_000).toUTCString(), now)).toBe(0);
  });

  it("ignores what it cannot read", () => {
    for (const h of [null, "", "soon", "-5", "1.5", "1e3", "Tuesday", "99999999999"]) expect(parseRetryAfter(h, now), String(h)).toBeNull();
  });
});

describe("the limiter", () => {
  it("lets `max` in, queues the rest in order, and releases once per holder", async () => {
    const limiter = createLimiter(2);
    const a = await limiter.acquire();
    const b = await limiter.acquire();
    const order: string[] = [];
    const c = limiter.acquire().then((r) => (order.push("c"), r));
    const d = limiter.acquire().then((r) => (order.push("d"), r));
    expect([limiter.active, limiter.waiting]).toEqual([2, 2]);
    a!();
    a!(); // a second release of the same place does nothing
    await Promise.resolve();
    expect(limiter.waiting).toBe(1);
    b!();
    (await c)!();
    (await d)!();
    expect(order).toEqual(["c", "d"]);
    expect([limiter.active, limiter.waiting]).toEqual([0, 0]);
  });

  it("drops a waiter whose signal aborts", async () => {
    const limiter = createLimiter(1);
    const held = await limiter.acquire();
    const controller = new AbortController();
    const waiting = limiter.acquire(controller.signal);
    controller.abort();
    expect(await waiting).toBeNull();
    expect(limiter.waiting).toBe(0);
    held!();
    expect(limiter.active).toBe(0);
  });
});

describe("the read cache", () => {
  it("expires entries at their time and drops the oldest when full", () => {
    const cache = createReadCache<number>(2);
    cache.set("a", 1, 100);
    expect(cache.get("a", 99)).toBe(1);
    expect(cache.get("a", 100)).toBeUndefined();
    cache.set("a", 1, 1000);
    cache.set("b", 2, 1000);
    cache.set("c", 3, 1000);
    expect(cache.get("a", 0)).toBeUndefined();
    expect(cache.get("c", 0)).toBe(3);
    expect(cache.size).toBe(2);
  });
});
