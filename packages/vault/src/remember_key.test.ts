// "Stay logged in" checks the key itself before it keeps one. No session can hold a key that
// can be read out (session_key.test.ts), so to reach the check this file stands in for the one
// function that hands a session's key to this package's own modules.
import { describe, expect, it, vi } from "vitest";

const handed = vi.hoisted(() => ({ key: null as CryptoKey | null }));

vi.mock("./session", async (original) => {
  const real = await original<typeof import("./session")>();
  return { ...real, sessionKey: (session: import("./session").VaultSession) => handed.key ?? real.sessionKey(session) };
});

import { rememberSession, resumeSession } from "./remember";
import { makeDevice, mustCreate, rawStore } from "./test_support";

describe("the key kept for stay logged in", () => {
  it("is refused when it could be read out, or is not a data key, and nothing is kept", async () => {
    const { ctx, factory } = makeDevice();
    const session = await mustCreate(ctx);
    const extractable = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    const wrapOnly = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
    const short = await crypto.subtle.generateKey({ name: "AES-GCM", length: 128 }, false, ["encrypt", "decrypt"]);
    for (const key of [extractable, wrapOnly, short]) {
      handed.key = key;
      await expect(rememberSession(ctx, session)).rejects.toMatchObject({ name: "VaultError", code: "BAD_VALUE" });
    }
    handed.key = null;
    expect(await rawStore(factory, "session")).toEqual([]);
    expect(await resumeSession(ctx)).toBeNull();

    // The session's own key is kept.
    expect((await rememberSession(ctx, session)).ok).toBe(true);
    expect((await rawStore(factory, "session")).map((r) => r.key).sort()).toEqual(["current", "seen"]);
  });
});
