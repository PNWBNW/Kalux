// The lock each send holds: over the browser's Web Locks (a stand-in manager here), and as a lease
// in the vault where the browser has none, with two sessions on one vault as two tabs.

import { describe, expect, it } from "vitest";
import { createAccount, createSerialiser, unlockAccount, vaultContext } from "@kalux/vault";
import { PASSPHRASE, memoryVault } from "../account/test_support";
import { LEASES_COLLECTION, LEASE_MS, type LockManagerLike, RENEW_MS, holdLock, lockKind, vaultLease, webLocks } from "./hold";

/** A lock manager like the browser's: one holder per name; `ifAvailable` answers null when it is held. */
function fakeLocks(): LockManagerLike & { held: Set<string> } {
  const held = new Set<string>();
  return {
    held,
    async request(name, _options, callback) {
      if (held.has(name)) return callback(null);
      held.add(name);
      try {
        return await callback({ name });
      } finally {
        held.delete(name);
      }
    },
  };
}

const gate = () => {
  let open!: () => void;
  const p = new Promise<void>((r) => (open = r));
  return { p, open };
};

async function twoTabs() {
  let t = 1_700_000_000_000;
  const clock = { now: () => t, set: (v: number) => (t = v), get: () => t };
  const ctx = memoryVault(clock.now);
  const made = await createAccount(ctx, { username: "cedar-roofing", role: "business", passphrase: PASSPHRASE });
  if (!made.ok) throw new Error(made.reason);
  const other = vaultContext({ store: ctx.store, now: clock.now, serialise: createSerialiser(undefined) });
  const opened = await unlockAccount(other, { username: "cedar-roofing", role: "business", passphrase: PASSPHRASE });
  if (!opened.ok) throw new Error(opened.reason);
  return { clock, a: made.session, b: opened.session };
}

describe("over Web Locks", () => {
  it("runs while held, and answers held: false at once to a second taker of the same name", async () => {
    const locks = fakeLocks();
    const lock = webLocks(locks);
    const g = gate();
    const first = lock("kalux-post-abc", async () => {
      await g.p;
      return 1;
    });
    expect(await lock("kalux-post-abc", async () => 2)).toEqual({ held: false });
    expect(await lock("kalux-post-other", async () => 3)).toEqual({ held: true, value: 3 });
    g.open();
    expect(await first).toEqual({ held: true, value: 1 });
    expect(await lock("kalux-post-abc", async () => 4)).toEqual({ held: true, value: 4 });
  });

  it("is what holdLock gives when the browser has Web Locks, and the lease when it does not", async () => {
    const { a } = await twoTabs();
    const locks = fakeLocks();
    expect(await holdLock(a, locks)("kalux-post-x", async () => "ok")).toEqual({ held: true, value: "ok" });
    // No navigator.locks under the test runner: the lease, kept in the vault.
    expect(lockKind()).toBe("vault_lease");
    expect(await holdLock(a)("kalux-post-x", async () => "lease")).toEqual({ held: true, value: "lease" });
  });
});

describe("as a lease in the vault", () => {
  it("one of two tabs taking the same lease at once wins; the other is answered held: false and runs nothing", async () => {
    const { a, b } = await twoTabs();
    const never = () => () => {};
    const g = gate();
    let ran = 0;
    const run = async () => {
      ran++;
      await g.p;
      return "sent";
    };
    const tabA = vaultLease(a, { every: never })("kalux-post-abc", run);
    await new Promise((r) => setTimeout(r, 50));
    expect(await vaultLease(b, { every: never })("kalux-post-abc", run)).toEqual({ held: false });
    g.open();
    expect(await tabA).toEqual({ held: true, value: "sent" });
    expect(ran).toBe(1);
    // Let go when the run ends: the other tab can take it now.
    expect(await vaultLease(b, { every: never })("kalux-post-abc", async () => "again")).toEqual({ held: true, value: "again" });
  });

  it("taken at the same moment by both, only one runs", async () => {
    const { a, b } = await twoTabs();
    const never = () => () => {};
    let running = 0;
    let most = 0;
    const run = async () => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 30));
      running--;
      return true;
    };
    const results = await Promise.all([vaultLease(a, { every: never })("kalux-letter-1", run), vaultLease(b, { every: never })("kalux-letter-1", run)]);
    expect(results.filter((r) => r.held)).toHaveLength(1);
    expect(most).toBe(1);
  });

  it("a lease left by a tab that closed runs out after LEASE_MS, and not before", async () => {
    const { clock, a, b } = await twoTabs();
    const start = clock.get();
    // A tab that closed while holding it: the lease is written and never let go.
    await a.transaction(async (tx) => {
      tx.write(LEASES_COLLECTION, { v: 1, leases: { "kalux-post-abc": { holder: "ab".repeat(16), until: start + LEASE_MS } } });
    });
    const never = () => () => {};
    clock.set(start + LEASE_MS - 1);
    expect(await vaultLease(b, { every: never, now: clock.now })("kalux-post-abc", async () => 1)).toEqual({ held: false });
    clock.set(start + LEASE_MS);
    expect(await vaultLease(b, { every: never, now: clock.now })("kalux-post-abc", async () => 2)).toEqual({ held: true, value: 2 });
  });

  it("is renewed while its run lasts, so a long send keeps it past LEASE_MS", async () => {
    const { clock, a, b } = await twoTabs();
    const start = clock.get();
    let tick: () => void = () => {};
    const every = (ms: number, fn: () => void) => {
      expect(ms).toBe(RENEW_MS);
      tick = fn;
      return () => {
        tick = () => {};
      };
    };
    const g = gate();
    const tabA = vaultLease(a, { every, now: clock.now })("kalux-post-abc", () => g.p);
    await new Promise((r) => setTimeout(r, 50));
    for (let i = 1; i <= 10; i++) {
      clock.set(start + i * RENEW_MS);
      tick();
      await new Promise((r) => setTimeout(r, 30));
    }
    // Long past one LEASE_MS from the start, still held by tab A.
    expect(clock.get() - start).toBeGreaterThan(LEASE_MS);
    expect(await vaultLease(b, { every: () => () => {}, now: clock.now })("kalux-post-abc", async () => 1)).toEqual({ held: false });
    g.open();
    expect(await tabA).toEqual({ held: true, value: undefined });
  });

  it("refuses a lock name outside the pattern, and answers held: false when the vault cannot be written", async () => {
    const { a } = await twoTabs();
    await expect(vaultLease(a)("not a name", async () => 1)).rejects.toThrow("bad lock name");
    a.lock();
    expect(await vaultLease(a)("kalux-post-abc", async () => 1)).toEqual({ held: false });
  });
});
