// Following a transaction: each outcome, the time limit, cancel, and a wallet handle that is not
// yet a chain id.
import { describe, expect, it } from "vitest";
import { type FakeScript, createFakeShield } from "./fake_wallet";
import { DEFAULT_TIME_LIMIT_MS, followTransaction } from "./send_follow";
import { type Reply, drive, json, status, testExplorer, transactionId } from "./test_support";

const ID = transactionId(7);
const LOCAL = "shield-local-1";

function explorerWith(replies: readonly Reply[]) {
  return testExplorer((url) => (url.endsWith(`/transaction/confirmed/${ID}`) ? replies : [status(404)]));
}

async function connectedFake(statuses: FakeScript["statuses"] = {}) {
  const fake = createFakeShield({ statuses });
  await fake.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, []);
  return fake;
}

describe("followTransaction", () => {
  it("ends accepted once the explorer finds it accepted", async () => {
    const { explorer, vc, net } = explorerWith([status(404), status(404), json({ status: "accepted", type: "execute" })]);
    expect(await drive(followTransaction({ explorer, clock: vc.clock }, ID), vc)).toEqual({ outcome: "accepted", handle: ID, transactionId: ID });
    expect(net.calls.length).toBeGreaterThanOrEqual(3);
  });

  it("ends rejected when the block rejected it", async () => {
    const { explorer, vc } = explorerWith([json({ status: "rejected", type: "fee" })]);
    expect(await drive(followTransaction({ explorer, clock: vc.clock }, ID), vc)).toEqual({ outcome: "rejected", handle: ID, transactionId: ID });
  });

  it("learns the chain id from the wallet when the handle is Shield's own", async () => {
    const fake = await connectedFake({ [LOCAL]: [{ value: { status: "Pending" } }, { value: { status: "Accepted", transactionId: ID } }] });
    const { explorer, vc } = explorerWith([json({ status: "accepted", type: "execute" })]);
    expect(await drive(followTransaction({ explorer, port: fake, clock: vc.clock }, LOCAL), vc)).toEqual({ outcome: "accepted", handle: LOCAL, transactionId: ID });
    expect(fake.calls.status.length).toBe(2);
  });

  it("ends failed when the wallet says it failed before reaching the chain", async () => {
    const fake = await connectedFake({ [LOCAL]: [{ value: { status: "Failed", error: "proof" } }] });
    const { explorer, vc, net } = explorerWith([status(404)]);
    expect(await drive(followTransaction({ explorer, port: fake, clock: vc.clock }, LOCAL), vc)).toEqual({ outcome: "failed", handle: LOCAL, transactionId: null, walletStatus: "failed" });
    expect(net.calls).toEqual([]);
  });

  it("ends rejected when the wallet says rejected and no id is known", async () => {
    const fake = await connectedFake({ [LOCAL]: [{ value: { status: "Rejected" } }] });
    const { explorer, vc } = explorerWith([status(404)]);
    expect(await drive(followTransaction({ explorer, port: fake, clock: vc.clock }, LOCAL), vc)).toEqual({ outcome: "rejected", handle: LOCAL, transactionId: null });
  });

  it("goes on with the explorer when the wallet cannot answer or hangs", async () => {
    const fake = await connectedFake({ [ID]: ["hang"] });
    const { explorer, vc } = explorerWith([status(404), json({ status: "accepted", type: "execute" })]);
    expect(await drive(followTransaction({ explorer, port: fake, clock: vc.clock, }, ID, { walletTimeoutMs: 100 }), vc)).toMatchObject({ outcome: "accepted" });
    const f2 = await connectedFake({});
    const e2 = explorerWith([json({ status: "accepted", type: "execute" })]);
    expect(await drive(followTransaction({ explorer: e2.explorer, port: f2, clock: e2.vc.clock }, ID), e2.vc)).toMatchObject({ outcome: "accepted" });
  });

  it("stops at the time limit with unknown, and the waits grow to their cap", async () => {
    const { explorer, vc, net } = explorerWith([status(404)]);
    const start = vc.now;
    const r = await drive(followTransaction({ explorer, clock: vc.clock }, ID, { timeLimitMs: 60_000, firstDelayMs: 1_000, maxDelayMs: 4_000 }), vc);
    expect(r).toEqual({ outcome: "unknown", handle: ID, transactionId: ID, why: "time_limit" });
    expect(vc.now - start).toBeGreaterThanOrEqual(60_000);
    // 1s, 1.5s, 2.25s, 3.38s, then 4s rounds: about 17 rounds in a minute, bounded, never one a tick.
    const rounds = net.calls.filter((u) => u.includes("/transaction/")).length;
    expect(rounds).toBeGreaterThan(10);
    expect(rounds).toBeLessThan(25);
  });

  it("has a five-minute limit by default", async () => {
    expect(DEFAULT_TIME_LIMIT_MS).toBe(300_000);
    const { explorer, vc } = explorerWith([status(404)]);
    const start = vc.now;
    expect(await drive(followTransaction({ explorer, clock: vc.clock }, ID), vc)).toMatchObject({ why: "time_limit" });
    expect(vc.now - start).toBe(300_000);
  });

  it("stops at once with unknown when cancelled, before or during", async () => {
    const c = new AbortController();
    c.abort();
    const a = explorerWith([status(404)]);
    expect(await drive(followTransaction({ explorer: a.explorer, clock: a.vc.clock }, ID, { signal: c.signal }), a.vc)).toEqual({ outcome: "unknown", handle: ID, transactionId: ID, why: "cancelled" });
    expect(a.net.calls).toEqual([]);

    const d = new AbortController();
    const b = explorerWith([status(404)]);
    let rounds = 0;
    const p = followTransaction({ explorer: b.explorer, clock: b.vc.clock }, ID, { signal: d.signal });
    const orig = b.vc.fireNext;
    const r = await drive(p, { ...b.vc, fireNext: () => (++rounds === 3 ? (d.abort(), true) : orig()) } as typeof b.vc);
    expect(r).toMatchObject({ outcome: "unknown", why: "cancelled" });
  });

  it("keeps following through explorer errors", async () => {
    const { explorer, vc } = explorerWith([status(500), "network_error", status(503), json({ status: "accepted", type: "execute" })]);
    expect(await drive(followTransaction({ explorer, clock: vc.clock }, ID), vc)).toMatchObject({ outcome: "accepted" });
  });

  it("never rejects, even when the explorer throws", async () => {
    const { vc } = explorerWith([]);
    const explorer = { network: undefined, transactionStatus: () => { throw new Error("boom"); } } as never;
    expect(await drive(followTransaction({ explorer, clock: vc.clock }, ID), vc)).toEqual({ outcome: "unknown", handle: ID, transactionId: ID, why: "unexpected" });
  });

  it("takes the wallet's rejected as final when the explorer still has no answer two rounds later", async () => {
    const fake = await connectedFake({ [LOCAL]: [{ value: { status: "Rejected", transactionId: ID } }] });
    const { explorer, vc, net } = explorerWith([status(404)]);
    const start = vc.now;
    expect(await drive(followTransaction({ explorer, port: fake, clock: vc.clock }, LOCAL), vc)).toEqual({ outcome: "rejected", handle: LOCAL, transactionId: ID });
    expect(vc.now - start).toBeLessThan(10_000);
    expect(net.calls.filter((u) => u.includes("/transaction/")).length).toBeGreaterThanOrEqual(3);
  });

  it("still takes the explorer's answer when it has one after the wallet said rejected", async () => {
    const fake = await connectedFake({ [ID]: [{ value: { status: "Rejected", transactionId: ID } }] });
    const { explorer, vc } = explorerWith([status(404), json({ status: "accepted", type: "execute" })]);
    expect(await drive(followTransaction({ explorer, port: fake, clock: vc.clock }, ID), vc)).toMatchObject({ outcome: "accepted" });
  });

  it("ends at once with wallet_gone when the handle is Shield's own and Shield is not there to turn it into an id", async () => {
    const { explorer, vc, net } = explorerWith([status(404)]);
    const start = vc.now;
    expect(await drive(followTransaction({ explorer, clock: vc.clock }, LOCAL), vc)).toEqual({ outcome: "unknown", handle: LOCAL, transactionId: null, why: "wallet_gone" });
    expect(vc.now).toBe(start);
    expect(net.calls).toEqual([]);
  });

  it("ends with wallet_gone soon after Shield disconnects, not at the time limit", async () => {
    const fake = await connectedFake({ [LOCAL]: [{ value: { status: "Pending" } }] });
    const port = new Proxy(fake, {
      get: (t, p) =>
        p === "transactionStatus"
          ? async (h: string) => {
              const a = await t.transactionStatus(h);
              t.dropConnection();
              return a;
            }
          : Reflect.get(t, p, t),
    });
    const { explorer, vc, net } = explorerWith([status(404)]);
    const start = vc.now;
    expect(await drive(followTransaction({ explorer, port, clock: vc.clock }, LOCAL), vc)).toMatchObject({ outcome: "unknown", why: "wallet_gone" });
    expect(vc.now - start).toBeLessThan(10_000);
    expect(net.calls).toEqual([]);
  });

  it("ends at the time limit even when the wallet and the explorer are slow to answer", async () => {
    const fake = await connectedFake({ [ID]: ["hang"] });
    const { vc } = explorerWith([]);
    const reads: AbortSignal[] = [];
    const explorer = {
      network: undefined,
      transactionStatus: (_id: string, o: { signal?: AbortSignal } = {}) =>
        new Promise((resolve) => {
          reads.push(o.signal!);
          o.signal?.addEventListener("abort", () => resolve({ ok: false, reason: "cancelled", attempts: 1 }), { once: true });
        }),
    } as never;
    const start = vc.now;
    const r = await drive(followTransaction({ explorer, port: fake, clock: vc.clock }, ID, { timeLimitMs: 15_000, walletTimeoutMs: 10_000 }), vc);
    expect(r).toEqual({ outcome: "unknown", handle: ID, transactionId: ID, why: "time_limit" });
    expect(vc.now - start).toBe(15_000);
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every((s) => s.aborted)).toBe(true);
    expect(vc.timers).toBe(0);
  });
});
