import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { describe, expect, it } from "vitest";
import { MAX_CONTEXT_BYTES, derivePairKey, sharedSecret, sideOf } from "./agreement";
import { compareBytes, concatBytes, u32be, utf8 } from "./bytes";
import { fromHex, toHex } from "./encoding";
import { CryptoError } from "./errors";
import { generateKeyPair } from "./keys";
import { TAGS } from "./tags";

const hex = (s: string) => fromHex(s) as Uint8Array<ArrayBuffer>;
const code = async (run: () => unknown) => {
  try {
    await run();
  } catch (e) {
    return e instanceof CryptoError ? e.code : `not a CryptoError: ${String(e)}`;
  }
  return "no error";
};
const keyOf = async (...args: Parameters<typeof derivePairKey>) => {
  const result = await derivePairKey(...args);
  if (!result.ok) throw new Error(result.reason);
  return toHex(result.value);
};

describe("derivePairKey", () => {
  it("is symmetric: each party gets the same 32 bytes from its own private key and the other's public key", async () => {
    for (let i = 0; i < 10; i++) {
      const a = await generateKeyPair("session");
      const b = await generateKeyPair("storable");
      const fromA = await derivePairKey(a, b.publicKey, "conversation");
      const fromB = await derivePairKey(b, a.publicKey, "conversation");
      expect(fromA.ok && fromB.ok).toBe(true);
      if (!fromA.ok || !fromB.ok) return;
      expect(fromA.value.length).toBe(32);
      expect(toHex(fromA.value)).toBe(toHex(fromB.value));
    }
  });

  it("is HKDF-SHA256 over the ECDH secret, salted with the purpose tag, with both public keys and the context as info", async () => {
    const a = await generateKeyPair("session");
    const b = await generateKeyPair("session");
    const shared = await sharedSecret(a, b.publicKey);
    expect(shared.ok).toBe(true);
    if (!shared.ok) return;
    const [low, high] = compareBytes(a.publicKey, b.publicKey) < 0 ? [a.publicKey, b.publicKey] : [b.publicKey, a.publicKey];
    const context = utf8("posting 12");
    // A second HKDF implementation, fed by hand.
    const plain = hkdf(sha256, shared.value, utf8(TAGS.CONVERSATION_PAIR), concatBytes(low, high, u32be(0)), 32);
    const withContext = hkdf(sha256, shared.value, utf8(TAGS.CONVERSATION_PAIR), concatBytes(low, high, u32be(context.length), context), 32);
    expect(await keyOf(a, b.publicKey, "conversation")).toBe(toHex(plain));
    expect(await keyOf(b, a.publicKey, "conversation", context)).toBe(toHex(withContext));
  });

  it("gives a third party a different key with either of the two", async () => {
    const a = await generateKeyPair("session");
    const b = await generateKeyPair("session");
    const c = await generateKeyPair("session");
    const ab = await keyOf(a, b.publicKey, "conversation");
    expect(await keyOf(c, a.publicKey, "conversation")).not.toBe(ab);
    expect(await keyOf(c, b.publicKey, "conversation")).not.toBe(ab);
  });

  it("is bound to the context: the same pair gets a different key for each, the same from both sides", async () => {
    const a = await generateKeyPair("session");
    const b = await generateKeyPair("session");
    const none = await keyOf(a, b.publicKey, "conversation");
    const one = await keyOf(a, b.publicKey, "conversation", utf8("posting 1"));
    const two = await keyOf(a, b.publicKey, "conversation", utf8("posting 2"));
    expect(new Set([none, one, two]).size).toBe(3);
    expect(await keyOf(b, a.publicKey, "conversation", utf8("posting 1"))).toBe(one);
    expect(await keyOf(a, b.publicKey, "conversation", new Uint8Array(0))).toBe(none);
  });

  it("is not the bare ECDH secret", async () => {
    const a = await generateKeyPair("session");
    const b = await generateKeyPair("session");
    const shared = await sharedSecret(a, b.publicKey);
    expect(shared.ok && toHex(shared.value)).not.toBe(await keyOf(a, b.publicKey, "conversation"));
  });

  it("fails, without throwing, for a public key from outside that isn't one", async () => {
    const mine = await generateKeyPair("session");
    const x1 = hex(`02${"00".repeat(31)}01`);
    expect(await derivePairKey(mine, x1, "conversation")).toEqual({ ok: false, reason: "not_on_curve" });
    expect(await derivePairKey(mine, new Uint8Array(33), "conversation")).toEqual({ ok: false, reason: "bad_prefix" });
    expect(await derivePairKey(mine, new Uint8Array(65), "conversation")).toEqual({ ok: false, reason: "bad_length" });
    expect(await derivePairKey(mine, "02abcd", "conversation")).toEqual({ ok: false, reason: "bad_length" });
    expect(await derivePairKey(mine, null, "conversation")).toEqual({ ok: false, reason: "bad_length" });
  });

  it("fails for my own public key", async () => {
    const mine = await generateKeyPair("session");
    expect(await derivePairKey(mine, mine.publicKey, "conversation")).toEqual({ ok: false, reason: "own_key" });
  });

  it("throws for what the caller got wrong: a purpose it doesn't know, a context too long, not a key pair", async () => {
    const mine = await generateKeyPair("session");
    const theirs = (await generateKeyPair("session")).publicKey;
    expect(await code(() => derivePairKey(mine, theirs, "application" as never))).toBe("bad_key");
    expect(await code(() => derivePairKey(mine, theirs, "toString" as never))).toBe("bad_key");
    expect(await code(() => derivePairKey(mine, theirs, "conversation", new Uint8Array(MAX_CONTEXT_BYTES + 1)))).toBe("bad_key");
    expect(await code(() => derivePairKey(mine, theirs, "conversation", "posting" as never))).toBe("bad_key");
    expect(await code(() => derivePairKey({ publicKey: theirs, privateKey: {} as CryptoKey }, theirs, "conversation"))).toBe("bad_key");
    expect((await derivePairKey(mine, theirs, "conversation", new Uint8Array(MAX_CONTEXT_BYTES))).ok).toBe(true);
  });
});

describe("sideOf", () => {
  it("gives the two parties opposite sides", async () => {
    for (let i = 0; i < 20; i++) {
      const a = (await generateKeyPair("session")).publicKey;
      const b = (await generateKeyPair("session")).publicKey;
      const mine = sideOf(a, b);
      expect(sideOf(b, a)).toBe(mine === "low" ? "high" : "low");
      expect(mine).toBe(compareBytes(a, b) < 0 ? "low" : "high");
    }
  });

  it("refuses the same key twice, and anything that isn't a public key", async () => {
    const a = (await generateKeyPair("session")).publicKey;
    expect(await code(() => sideOf(a, a))).toBe("bad_key");
    expect(await code(() => sideOf(a, new Uint8Array(33)))).toBe("bad_key");
    expect(await code(() => sideOf("a" as never, a))).toBe("bad_key");
  });
});
