import { afterEach, describe, expect, it, vi } from "vitest";
import { derivePairKey } from "./agreement";
import { fromHex, toHex } from "./encoding";
import { CryptoError } from "./errors";
import { exportKeyPair, generateKeyPair, importKeyPair } from "./keys";
import { isPublicKey } from "./point";

const hex = (s: string) => fromHex(s) as Uint8Array<ArrayBuffer>;
const code = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (e) {
    return e instanceof CryptoError ? e.code : `not a CryptoError: ${String(e)}`;
  }
  return "no error";
};
// The order of the curve's group: the first scalar that is out of range.
const ORDER = "ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551";

describe("generateKeyPair", () => {
  it("makes a 33-byte public key that is a point on the curve", async () => {
    const pair = await generateKeyPair("session");
    expect(pair.publicKey.length).toBe(33);
    expect(isPublicKey(pair.publicKey)).toBe(true);
  });

  it("makes a different key every time", async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) seen.add(toHex((await generateKeyPair("session")).publicKey));
    expect(seen.size).toBe(20);
  });

  it("makes a session key that can't be read out, by this package or by WebCrypto", async () => {
    const pair = await generateKeyPair("session");
    expect(pair.privateKey.extractable).toBe(false);
    expect(await code(() => exportKeyPair(pair))).toBe("bad_key");
    await expect(crypto.subtle.exportKey("jwk", pair.privateKey)).rejects.toThrow();
    await expect(crypto.subtle.exportKey("pkcs8", pair.privateKey)).rejects.toThrow();
  });

  it("makes a private key that can only be used for key agreement", async () => {
    for (const kind of ["session", "storable"] as const) {
      const pair = await generateKeyPair(kind);
      expect(pair.privateKey.type).toBe("private");
      expect([...pair.privateKey.usages]).toEqual(["deriveBits"]);
    }
  });

  it("refuses a kind it doesn't know", async () => {
    expect(await code(() => generateKeyPair("exportable" as never))).toBe("bad_key");
    expect(await code(() => generateKeyPair(undefined as never))).toBe("bad_key");
  });
});

describe("exportKeyPair and importKeyPair", () => {
  it("round trip a storable pair: the loaded key agrees the same pair key", async () => {
    const mine = await generateKeyPair("storable");
    const theirs = await generateKeyPair("session");
    const saved = await exportKeyPair(mine);
    expect(saved.scalar.length).toBe(32);
    expect(toHex(saved.publicKey)).toBe(toHex(mine.publicKey));
    const loaded = await importKeyPair(saved);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    const before = await derivePairKey(mine, theirs.publicKey, "conversation");
    const after = await derivePairKey(loaded.value, theirs.publicKey, "conversation");
    expect(before.ok && after.ok && toHex(before.value)).toBe(after.ok ? toHex(after.value) : "");
  });

  it("load a saved key as a session key unless asked otherwise", async () => {
    const saved = await exportKeyPair(await generateKeyPair("storable"));
    const loaded = await importKeyPair(saved);
    expect(loaded.ok && loaded.value.privateKey.extractable).toBe(false);
    if (loaded.ok) expect(await code(() => exportKeyPair(loaded.value))).toBe("bad_key");
    const again = await importKeyPair(saved, "storable");
    expect(again.ok && again.value.privateKey.extractable).toBe(true);
    if (again.ok) expect(toHex((await exportKeyPair(again.value)).scalar)).toBe(toHex(saved.scalar));
  });

  it("refuse a scalar that belongs to another public key", async () => {
    const a = await exportKeyPair(await generateKeyPair("storable"));
    const b = await exportKeyPair(await generateKeyPair("storable"));
    expect(await importKeyPair({ publicKey: a.publicKey, scalar: b.scalar })).toEqual({ ok: false, reason: "bad_key_pair" });
  });

  it("refuse a scalar of zero, of the group order, and of the wrong length", async () => {
    const saved = await exportKeyPair(await generateKeyPair("storable"));
    for (const scalar of [new Uint8Array(32), hex(ORDER), hex("ff".repeat(32)), saved.scalar.subarray(0, 31), new Uint8Array(33), "scalar"]) {
      expect(await importKeyPair({ publicKey: saved.publicKey, scalar: scalar as never })).toEqual({ ok: false, reason: "bad_key_pair" });
    }
  });

  it("refuse a pair saved with the wrong first byte: the right x, the other y", async () => {
    const saved = await exportKeyPair(await generateKeyPair("storable"));
    const mirror = new Uint8Array(saved.publicKey);
    mirror[0] = mirror[0] === 0x02 ? 0x03 : 0x02;
    expect(await importKeyPair({ publicKey: mirror, scalar: saved.scalar })).toEqual({ ok: false, reason: "bad_key_pair" });
  });

  it("refuse a public key that isn't one, and anything that isn't a saved pair", async () => {
    const saved = await exportKeyPair(await generateKeyPair("storable"));
    expect(await importKeyPair({ publicKey: new Uint8Array(33), scalar: saved.scalar })).toEqual({ ok: false, reason: "bad_key_pair" });
    expect(await importKeyPair({ publicKey: hex(`02${"00".repeat(31)}01`), scalar: saved.scalar })).toEqual({ ok: false, reason: "bad_key_pair" });
    for (const junk of [null, undefined, "pair", {}]) expect(await importKeyPair(junk as never)).toEqual({ ok: false, reason: "bad_key_pair" });
  });

  it("refuse to export what isn't a key pair of this package", async () => {
    const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
    const pair = await generateKeyPair("storable");
    expect(await code(() => exportKeyPair({ publicKey: pair.publicKey, privateKey: aes }))).toBe("bad_key");
    expect(await code(() => exportKeyPair({ publicKey: new Uint8Array(65), privateKey: pair.privateKey }))).toBe("bad_key");
    expect(await code(() => exportKeyPair(null as never))).toBe("bad_key");
  });
});

// Node checks a saved pair when it imports it, so the tests above pass on the
// platform's check alone. These run on a platform made not to check: its JWK
// import takes any scalar with any point, as a browser's might.
describe("importKeyPair, when the platform does not check the pair itself", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Makes the JWK import of a private key ignore the public point it is given, and use the scalar's own. */
  async function withLenientImport(own: CryptoKey): Promise<{ privateImports: () => number }> {
    const real = crypto.subtle.importKey.bind(crypto.subtle) as (...args: unknown[]) => Promise<CryptoKey>;
    const { x, y } = await crypto.subtle.exportKey("jwk", own);
    let count = 0;
    vi.spyOn(crypto.subtle, "importKey").mockImplementation(((format: string, data: JsonWebKey, ...rest: unknown[]) => {
      if (format !== "jwk" || data.d === undefined) return real(format, data, ...rest);
      count++;
      return real(format, { ...data, x, y }, ...rest);
    }) as never);
    return { privateImports: () => count };
  }

  it("still refuses a scalar that belongs to another public key", async () => {
    const mine = await generateKeyPair("storable");
    const other = await generateKeyPair("storable");
    const saved = await exportKeyPair(mine);
    const lenient = await withLenientImport(mine.privateKey);
    // The platform lets it through...
    const jwk = { kty: "EC", crv: "P-256", x: "AA", y: "AA", d: (await crypto.subtle.exportKey("jwk", mine.privateKey)).d };
    await expect(crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"])).resolves.toBeDefined();
    // ...and the package does not.
    expect(await importKeyPair({ publicKey: other.publicKey, scalar: saved.scalar })).toEqual({ ok: false, reason: "bad_key_pair" });
    expect(lenient.privateImports()).toBe(2);
  });

  it("still loads a pair whose halves belong together", async () => {
    const mine = await generateKeyPair("storable");
    const saved = await exportKeyPair(mine);
    await withLenientImport(mine.privateKey);
    const loaded = await importKeyPair(saved);
    expect(loaded.ok && toHex(loaded.value.publicKey)).toBe(toHex(mine.publicKey));
  });

  it("refuses a scalar of zero, of the group order or above it before the platform sees it", async () => {
    const mine = await generateKeyPair("storable");
    const saved = await exportKeyPair(mine);
    const lenient = await withLenientImport(mine.privateKey);
    const orderPlusOne = hex(`${ORDER.slice(0, -1)}2`);
    for (const scalar of [new Uint8Array(32), hex(ORDER), orderPlusOne, hex("ff".repeat(32))]) {
      expect(await importKeyPair({ publicKey: saved.publicKey, scalar })).toEqual({ ok: false, reason: "bad_key_pair" });
    }
    expect(lenient.privateImports()).toBe(0);
    // One below the order is in range: it reaches the platform, and fails only because it isn't this key.
    const orderLessOne = hex(`${ORDER.slice(0, -1)}0`);
    expect(await importKeyPair({ publicKey: saved.publicKey, scalar: orderLessOne })).toEqual({ ok: false, reason: "bad_key_pair" });
    expect(lenient.privateImports()).toBe(1);
  });
});
