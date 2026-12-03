// "Stay logged in": remember, resume, the 24-hour end, forget.
import { describe, expect, it } from "vitest";
import { unlockAccount } from "./accounts";
import type { VaultContext } from "./context";
import { CLOCK_SLACK_MS, REMEMBER_MS, forgetSession, logOut, noteSeen, rememberSession, resumeSession } from "./remember";
import type { VaultStore } from "./store";
import { MemoryStore } from "./store_memory";
import { ALICE, BOB, anotherTab, contextOn, makeClock, makeDevice, mustCreate, rawDelete, rawPut, rawStore } from "./test_support";

const HOUR = 60 * 60 * 1000;

type SessionRow = { slot: string; vaultId?: string; key?: CryptoKey; loginAt?: number; expiresAt?: number; seenAt?: number };
const sessionRows = async (factory: Parameters<typeof rawStore>[0]): Promise<SessionRow[]> => (await rawStore(factory, "session")).map((r) => r.value as SessionRow);

describe("the limit", () => {
  it("is 24 hours", () => {
    expect(REMEMBER_MS).toBe(24 * HOUR);
  });
});

describe.each([
  ["indexeddb", () => makeDevice().ctx],
  ["memory", () => contextOn(new MemoryStore(), makeClock())],
])("stay logged in (%s)", (_name, makeCtx) => {
  it("is off until asked for", async () => {
    const ctx = makeCtx();
    await mustCreate(ctx);
    expect(await resumeSession(ctx)).toBeNull();
    expect(await forgetSession(ctx)).toBe(true);
  });

  it("reopens the account without the passphrase, with its data, name and login time", async () => {
    const ctx = makeCtx();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    const remembered = await rememberSession(ctx, session);
    expect(remembered).toEqual({ ok: true, expiresAt: session.loginAt + REMEMBER_MS });
    session.lock();

    const resumed = await resumeSession(ctx);
    expect(resumed).not.toBeNull();
    expect(resumed!.expiresAt).toBe(session.loginAt + REMEMBER_MS);
    expect(resumed!.session).toMatchObject({ username: "alice", role: "worker", id: session.id, loginAt: session.loginAt, locked: false });
    expect(await resumed!.session.read("profile")).toEqual({ name: "Alice" });
    await resumed!.session.write("profile", { name: "Alice", city: "Leeds" });
    const opened = await unlockAccount(ctx, ALICE);
    expect(opened.ok && (await opened.session.read("profile"))).toEqual({ name: "Alice", city: "Leeds" });
  });

  it("forgets on Log out, and says so", async () => {
    const ctx = makeCtx();
    const session = await mustCreate(ctx);
    await rememberSession(ctx, session);
    expect(await logOut(ctx, session)).toBe(true);
    expect(session.locked).toBe(true);
    expect(await resumeSession(ctx)).toBeNull();
    expect(await ctx.store.loadRemembered()).toBeNull();
    // Logging out twice is still logged out.
    expect(await forgetSession(ctx)).toBe(true);
  });

  it("cannot remember a locked session", async () => {
    const ctx = makeCtx();
    const session = await mustCreate(ctx);
    session.lock();
    await expect(rememberSession(ctx, session)).rejects.toMatchObject({ code: "LOCKED" });
    expect(await ctx.store.loadRemembered()).toBeNull();
  });

  it("remembers one session per device: another replaces it", async () => {
    const ctx = makeCtx();
    const alice = await mustCreate(ctx, ALICE);
    const bob = await mustCreate(ctx, BOB);
    await rememberSession(ctx, alice);
    await rememberSession(ctx, bob);
    expect((await resumeSession(ctx))?.session.username).toBe("bob");
  });
});

describe("the end of a remembered session", () => {
  it("comes at 24 hours from login exactly: open one millisecond before, logged out at the hour", async () => {
    const { ctx, clock, factory } = makeDevice();
    const session = await mustCreate(ctx);
    const login = clock.now();
    await rememberSession(ctx, session);

    clock.set(login + REMEMBER_MS - 1);
    expect((await resumeSession(ctx))?.expiresAt).toBe(login + REMEMBER_MS);
    expect(await sessionRows(factory)).toHaveLength(2);

    clock.set(login + REMEMBER_MS);
    expect(await resumeSession(ctx)).toBeNull();
    // The ended entry is deleted, key and all, not left for later.
    expect(await sessionRows(factory)).toEqual([]);
    clock.set(login + 1000);
    expect(await resumeSession(ctx)).toBeNull();
  });

  it("is counted from the login, not from when the box was ticked", async () => {
    const { ctx, clock } = makeDevice();
    const session = await mustCreate(ctx);
    const login = clock.now();
    clock.advance(10 * HOUR);
    expect(await rememberSession(ctx, session)).toEqual({ ok: true, expiresAt: login + REMEMBER_MS });
    clock.set(login + REMEMBER_MS - 1);
    expect(await resumeSession(ctx)).not.toBeNull();
    clock.set(login + REMEMBER_MS);
    expect(await resumeSession(ctx)).toBeNull();
  });

  it("is never moved by use: resuming, working, noting use and ticking the box again all leave it where it was", async () => {
    const { ctx, clock, factory } = makeDevice();
    const session = await mustCreate(ctx);
    const login = clock.now();
    await rememberSession(ctx, session);
    const keyRow = (await sessionRows(factory)).find((r) => r.slot === "current")!;

    for (const hours of [1, 5, 12, 20, 23]) {
      clock.set(login + hours * HOUR);
      const resumed = await resumeSession(ctx);
      expect(resumed?.expiresAt).toBe(login + REMEMBER_MS);
      expect(resumed!.session.loginAt).toBe(login);
      await resumed!.session.write("visits", hours);
      await noteSeen(ctx);
      // Ticking "stay logged in" again on a resumed session writes the same end again.
      expect(await rememberSession(ctx, resumed!.session)).toEqual({ ok: true, expiresAt: login + REMEMBER_MS });
    }
    const now = (await sessionRows(factory)).find((r) => r.slot === "current")!;
    expect(now.expiresAt).toBe(keyRow.expiresAt);
    expect(now.loginAt).toBe(login);

    clock.set(login + REMEMBER_MS);
    expect(await resumeSession(ctx)).toBeNull();
    expect(await sessionRows(factory)).toEqual([]);
  });

  it("is not offered to a login that is already 24 hours old", async () => {
    const { ctx, clock, factory } = makeDevice();
    const session = await mustCreate(ctx);
    clock.advance(REMEMBER_MS);
    expect(await rememberSession(ctx, session)).toEqual({ ok: false, reason: "LOGIN_TOO_OLD" });
    expect(await sessionRows(factory)).toEqual([]);
  });

  it("a new login starts a new 24 hours", async () => {
    const { ctx, clock } = makeDevice();
    await rememberSession(ctx, await mustCreate(ctx));
    clock.advance(30 * HOUR);
    expect(await resumeSession(ctx)).toBeNull();
    const again = await unlockAccount(ctx, ALICE);
    if (!again.ok) throw new Error("unlock failed");
    expect(await rememberSession(ctx, again.session)).toEqual({ ok: true, expiresAt: clock.now() + REMEMBER_MS });
    clock.advance(23 * HOUR);
    expect(await resumeSession(ctx)).not.toBeNull();
  });
});

describe("the clock set back", () => {
  it("does not reopen a session used later than the clock now reads", async () => {
    const { ctx, clock, factory } = makeDevice();
    const session = await mustCreate(ctx);
    const login = clock.now();
    await rememberSession(ctx, session);
    clock.set(login + 20 * HOUR);
    await noteSeen(ctx);

    // A clock corrected by a few minutes is fine.
    clock.set(login + 20 * HOUR - CLOCK_SLACK_MS);
    expect(await resumeSession(ctx)).not.toBeNull();
    // That resume was a use too, and the last-used time only ever moves forward.
    expect((await sessionRows(factory)).find((r) => r.slot === "seen")!.seenAt).toBe(login + 20 * HOUR);

    // Set back by hours, to stretch the 24: refused and deleted.
    clock.set(login + 2 * HOUR);
    expect(await resumeSession(ctx)).toBeNull();
    expect(await sessionRows(factory)).toEqual([]);
  });

  it("does not reopen a session before its own login", async () => {
    const { ctx, clock } = makeDevice();
    const session = await mustCreate(ctx);
    const login = clock.now();
    await rememberSession(ctx, session);
    await rawDeleteSeenAndPut(ctx, login - HOUR);
    clock.set(login - CLOCK_SLACK_MS - 1);
    expect(await resumeSession(ctx)).toBeNull();
  });

  // Puts the last-used time at `seenAt` through the store, so only the login check is left to refuse.
  async function rawDeleteSeenAndPut(ctx: VaultContext, seenAt: number): Promise<void> {
    const kept = (await ctx.store.loadRemembered())!;
    await ctx.store.saveRemembered({ ...kept, seenAt });
  }
});

describe("what is kept", () => {
  it("is a key that cannot be exported, in a row of its own, and a time with no key beside it", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    await rememberSession(ctx, session);
    const rows = await sessionRows(factory);
    expect(rows.map((r) => r.slot).sort()).toEqual(["current", "seen"]);
    const current = rows.find((r) => r.slot === "current")!;
    const seen = rows.find((r) => r.slot === "seen")!;
    expect(Object.keys(seen).sort()).toEqual(["seenAt", "slot"]);
    expect(Object.keys(current).sort()).toEqual(["expiresAt", "key", "loginAt", "slot", "vaultId"]);

    const key = current.key!;
    expect(key).toBeInstanceOf(CryptoKey);
    expect(key.extractable).toBe(false);
    expect(key.type).toBe("secret");
    expect([...key.usages].sort()).toEqual(["decrypt", "encrypt"]);
    await expect(crypto.subtle.exportKey("raw", key)).rejects.toThrow();
    await expect(crypto.subtle.exportKey("jwk", key)).rejects.toThrow();
    // Nor can it be wrapped out under a key an attacker brings.
    const theirs = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["wrapKey"]);
    await expect(crypto.subtle.wrapKey("raw", key, theirs, { name: "AES-GCM", iv: new Uint8Array(12) })).rejects.toThrow();
  });

  it("writes the key once per login, however often the last-used time moves", async () => {
    const { ctx, clock, store } = makeDevice();
    let keyWrites = 0;
    const counting = new Proxy(store, {
      get(target, property) {
        const value = Reflect.get(target, property, target) as unknown;
        if (property === "saveRemembered") keyWrites++;
        return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
    }) as VaultStore;
    const counted = contextOn(counting, clock);
    await rememberSession(counted, await mustCreate(counted));
    for (let i = 0; i < 5; i++) {
      clock.advance(HOUR);
      await noteSeen(counted);
      expect(await resumeSession(counted)).not.toBeNull();
    }
    expect(keyWrites).toBe(1);
  });
});

describe("an inconsistent or broken entry", () => {
  async function remembered() {
    const device = makeDevice();
    const session = await mustCreate(device.ctx);
    await session.write("profile", { name: "Alice" });
    await rememberSession(device.ctx, session);
    const rows = await sessionRows(device.factory);
    return { ...device, session, current: rows.find((r) => r.slot === "current")!, seen: rows.find((r) => r.slot === "seen")! };
  }

  async function expectLoggedOut(device: Awaited<ReturnType<typeof remembered>>): Promise<void> {
    expect(await resumeSession(device.ctx)).toBeNull();
    expect(await sessionRows(device.factory)).toEqual([]);
    // The passphrase still opens the account: only the remembered session went.
    expect((await unlockAccount(device.ctx, ALICE)).ok).toBe(true);
  }

  it("with a later end is deleted", async () => {
    const d = await remembered();
    await rawPut(d.factory, "session", { ...d.current, expiresAt: d.current.expiresAt! + HOUR });
    await expectLoggedOut(d);
  });

  it("with a later login, to move the end with it, is deleted once the clock is behind it", async () => {
    const d = await remembered();
    // The end still equals login plus 24 hours, so only the clock can refuse it: the login is in the future.
    await rawPut(d.factory, "session", { ...d.current, loginAt: d.current.loginAt! + 10 * HOUR, expiresAt: d.current.expiresAt! + 10 * HOUR });
    await expectLoggedOut(d);
  });

  it("is NOT noticed when the login and the end are moved forward together: the stated limit", async () => {
    // Whoever can change this site's stored data can also use the key in it, so no check here could stop them.
    // The check that the end is the login plus 24 hours catches an entry where one of the two was changed.
    const d = await remembered();
    d.clock.advance(30 * HOUR); // six hours past the end
    await rawPut(d.factory, "session", { ...d.current, loginAt: d.clock.now(), expiresAt: d.clock.now() + REMEMBER_MS });
    const resumed = await resumeSession(d.ctx);
    expect(resumed).not.toBeNull();
    expect(await resumed!.session.read("profile")).toEqual({ name: "Alice" });

    // Done again before each new end, it holds the session open for a week.
    for (let day = 0; day < 7; day++) {
      d.clock.advance(23 * HOUR);
      const current = (await sessionRows(d.factory)).find((r) => r.slot === "current")!;
      await rawPut(d.factory, "session", { ...current, loginAt: d.clock.now(), expiresAt: d.clock.now() + REMEMBER_MS });
      expect(await resumeSession(d.ctx), `day ${day}`).not.toBeNull();
    }
    // Left alone, the entry still ends 24 hours after the last login it was given.
    d.clock.advance(24 * HOUR);
    await expectLoggedOut(d);
  });

  it("with times that are not numbers is deleted", async () => {
    for (const change of [{ expiresAt: "tomorrow" }, { loginAt: Number.NaN, expiresAt: Number.NaN }, { loginAt: undefined }, { expiresAt: Number.POSITIVE_INFINITY }]) {
      const d = await remembered();
      await rawPut(d.factory, "session", { ...d.current, ...change });
      await expectLoggedOut(d);
    }
  });

  it("with no last-used time, or one that is not a time, is deleted", async () => {
    const d = await remembered();
    await rawDelete(d.factory, "session", "seen");
    await expectLoggedOut(d);
    const e = await remembered();
    await rawPut(e.factory, "session", { slot: "seen", seenAt: "yesterday" });
    await expectLoggedOut(e);
  });

  it("with a key that can be exported is deleted", async () => {
    const d = await remembered();
    const extractable = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    await rawPut(d.factory, "session", { ...d.current, key: extractable });
    await expectLoggedOut(d);
  });

  it("with something that is not a data key is deleted", async () => {
    const hmac = await crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const short = await crypto.subtle.generateKey({ name: "AES-GCM", length: 128 }, false, ["encrypt", "decrypt"]);
    for (const key of [hmac, short, "a string", null, { extractable: false, type: "secret", algorithm: { name: "AES-GCM", length: 256 }, usages: ["encrypt", "decrypt"] }]) {
      const d = await remembered();
      await rawPut(d.factory, "session", { ...d.current, key });
      await expectLoggedOut(d);
    }
  });

  it("with another key, or pointing at another account, is deleted", async () => {
    const d = await remembered();
    const other = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    await rawPut(d.factory, "session", { ...d.current, key: other });
    await expectLoggedOut(d);

    // Alice's key filed under bob's account opens nothing of bob's.
    const e = await remembered();
    const bob = await mustCreate(e.ctx, BOB);
    await rawPut(e.factory, "session", { ...e.current, vaultId: bob.id });
    await expectLoggedOut(e);

    const f = await remembered();
    for (const vaultId of ["", "default", 7, `${f.session.id}/head`]) {
      await rememberSession(f.ctx, f.session);
      await rawPut(f.factory, "session", { ...f.current, vaultId });
      await expectLoggedOut(f);
    }
  });

  it("for an account that is gone or whose head no longer opens is deleted", async () => {
    const d = await remembered();
    const head = (await rawStore(d.factory, "blobs")).find((r) => r.value.row === "head")!;
    await rawDelete(d.factory, "blobs", head.key);
    expect(await resumeSession(d.ctx)).toBeNull();
    expect(await sessionRows(d.factory)).toEqual([]);

    const e = await remembered();
    await rawDelete(e.factory, "accounts", e.session.id);
    for (const row of await rawStore(e.factory, "blobs")) await rawDelete(e.factory, "blobs", row.key);
    expect(await resumeSession(e.ctx)).toBeNull();
    expect(await sessionRows(e.factory)).toEqual([]);
  });
});

describe("Log out against a resume", () => {
  it("a Log out in another tab that lands while this one is resuming stays a Log out", async () => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx);
    await rememberSession(device.ctx, session);
    const other = anotherTab(device);
    // This tab has read the session and opened it; the other tab logs out before this one notes the use.
    const racing = new Proxy(device.store, {
      get(target, property) {
        const value = Reflect.get(target, property, target) as unknown;
        if (property === "markRememberedSeen") {
          return async (seenAt: number) => {
            await forgetSession(other);
            return target.markRememberedSeen(seenAt);
          };
        }
        return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
    }) as VaultStore;
    expect(await resumeSession(contextOn(racing, device.clock))).toBeNull();
    expect(await sessionRows(device.factory)).toEqual([]);
    expect(await resumeSession(device.ctx)).toBeNull();
  });

  it("noting a use after Log out does not bring the session back", async () => {
    const { ctx, factory } = makeDevice();
    await rememberSession(ctx, await mustCreate(ctx));
    await forgetSession(ctx);
    await noteSeen(ctx);
    expect(await sessionRows(factory)).toEqual([]);
    expect(await resumeSession(ctx)).toBeNull();
  });

  it("says when the session could not be forgotten, after trying twice, and never throws", async () => {
    const { ctx, store, clock } = makeDevice();
    await rememberSession(ctx, await mustCreate(ctx));
    let clears = 0;
    const stuck = new Proxy(store, {
      get(target, property) {
        const value = Reflect.get(target, property, target) as unknown;
        if (property === "clearRemembered") {
          return async () => {
            clears++;
            throw new Error("storage refused");
          };
        }
        return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
    }) as VaultStore;
    expect(await forgetSession(contextOn(stuck, clock))).toBe(false);
    expect(clears).toBe(2);
    // A delete that reports success but leaves the row is caught too.
    const lying = new Proxy(store, {
      get(target, property) {
        const value = Reflect.get(target, property, target) as unknown;
        if (property === "clearRemembered") return async () => {};
        return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
    }) as VaultStore;
    expect(await forgetSession(contextOn(lying, clock))).toBe(false);
    expect(await forgetSession(ctx)).toBe(true);
  });
});
