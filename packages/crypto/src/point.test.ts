import { describe, expect, it } from "vitest";
import { concatBytes } from "./bytes";
import { fromHex, toHex } from "./encoding";
import { compressPoint, decompressPoint, isPublicKey, parsePublicKey } from "./point";

const hex = (s: string) => fromHex(s) as Uint8Array<ArrayBuffer>;
const ECDH = { name: "ECDH", namedCurve: "P-256" } as const;

// The curve's base point G (FIPS 186-4, D.1.2.3). Its y is odd.
const GX = "6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296";
const GY = "4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5";
// The field prime p.
const P = "ffffffff00000001000000000000000000000000ffffffffffffffffffffffff";
const x32 = (n: number) => n.toString(16).padStart(64, "0");

describe("a valid public key", () => {
  it("is accepted: the base point, compressed", () => {
    const g = hex(`03${GX}`);
    expect(parsePublicKey(g)).toEqual({ ok: true, value: g });
    expect(isPublicKey(g)).toBe(true);
  });

  it("is accepted with either sign of y: both are points on the curve", () => {
    expect(isPublicKey(hex(`02${GX}`))).toBe(true);
    expect(isPublicKey(hex(`03${GX}`))).toBe(true);
  });

  it("decompresses to the y the standard gives", () => {
    const full = decompressPoint(hex(`03${GX}`));
    expect(full.ok && toHex(full.value)).toBe(`04${GX}${GY}`);
  });

  it("is accepted at x = 0, which is on this curve", () => {
    expect(isPublicKey(hex(`02${x32(0)}`))).toBe(true);
    expect(isPublicKey(hex(`03${x32(0)}`))).toBe(true);
  });

  it("returns a copy, so the caller's later changes don't reach it", () => {
    const given = hex(`03${GX}`);
    const parsed = parsePublicKey(given);
    given[1] = 0;
    expect(parsed.ok && toHex(parsed.value)).toBe(`03${GX}`);
  });

  it("matches what WebCrypto exports, for 20 fresh keys, both ways", async () => {
    for (let i = 0; i < 20; i++) {
      const pair = await crypto.subtle.generateKey(ECDH, true, ["deriveBits"]);
      const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
      const compressed = compressPoint(raw);
      expect(compressed.ok).toBe(true);
      if (!compressed.ok) return;
      expect(compressed.value.length).toBe(33);
      const back = decompressPoint(compressed.value);
      expect(back.ok && toHex(back.value)).toBe(toHex(raw));
      // And WebCrypto takes the decompressed form back.
      if (back.ok) await crypto.subtle.importKey("raw", back.value, ECDH, true, []);
    }
  });
});

describe("an invalid public key is refused", () => {
  it("wrong length: empty, 32 bytes, 34 bytes", () => {
    expect(parsePublicKey(new Uint8Array(0))).toEqual({ ok: false, reason: "bad_length" });
    expect(parsePublicKey(hex(GX))).toEqual({ ok: false, reason: "bad_length" });
    expect(parsePublicKey(hex(`03${GX}00`))).toEqual({ ok: false, reason: "bad_length" });
  });

  it("the identity: SEC 1 writes it as the single byte 00", () => {
    expect(parsePublicKey(hex("00"))).toEqual({ ok: false, reason: "bad_length" });
  });

  it("33 zero bytes", () => {
    expect(parsePublicKey(new Uint8Array(33))).toEqual({ ok: false, reason: "bad_prefix" });
  });

  it("the uncompressed form (65 bytes), even of a real point: one point has one spelling", () => {
    expect(parsePublicKey(hex(`04${GX}${GY}`))).toEqual({ ok: false, reason: "bad_length" });
  });

  it("a first byte other than 02 or 03", () => {
    for (const prefix of ["00", "01", "04", "05", "06", "07", "ff"]) {
      expect(parsePublicKey(hex(`${prefix}${GX}`)), prefix).toEqual({ ok: false, reason: "bad_prefix" });
    }
  });

  it("an x with no point on the curve: x = 1, 2, 3, 4, 7, 10 and 11", () => {
    for (const x of [1, 2, 3, 4, 7, 10, 11]) {
      expect(parsePublicKey(hex(`02${x32(x)}`)), `x = ${x}`).toEqual({ ok: false, reason: "not_on_curve" });
      expect(parsePublicKey(hex(`03${x32(x)}`)), `x = ${x}`).toEqual({ ok: false, reason: "not_on_curve" });
    }
  });

  it("x = p, which is 0 once reduced and would then be on the curve: not reduced, refused", () => {
    expect(parsePublicKey(hex(`02${P}`))).toEqual({ ok: false, reason: "not_on_curve" });
    expect(parsePublicKey(hex(`03${P}`))).toEqual({ ok: false, reason: "not_on_curve" });
  });

  it("x = p + 5, which is 5 once reduced and would then be on the curve", () => {
    expect(isPublicKey(hex(`02${x32(5)}`))).toBe(true);
    const pPlus5 = (BigInt(`0x${P}`) + 5n).toString(16);
    expect(pPlus5.length).toBe(64);
    expect(parsePublicKey(hex(`02${pPlus5}`))).toEqual({ ok: false, reason: "not_on_curve" });
  });

  it("x = 2^256 - 1", () => {
    expect(parsePublicKey(hex(`02${"ff".repeat(32)}`))).toEqual({ ok: false, reason: "not_on_curve" });
  });

  it("anything that isn't bytes", () => {
    for (const junk of [`03${GX}`, null, undefined, 33, [3, 1, 2], {}]) {
      expect(parsePublicKey(junk)).toEqual({ ok: false, reason: "bad_length" });
      expect(isPublicKey(junk)).toBe(false);
    }
  });

  it("the same things when decompressing", () => {
    expect(decompressPoint(hex(`02${x32(1)}`))).toEqual({ ok: false, reason: "not_on_curve" });
    expect(decompressPoint(hex(`04${GX}`))).toEqual({ ok: false, reason: "bad_prefix" });
    expect(decompressPoint(hex("00"))).toEqual({ ok: false, reason: "bad_length" });
  });
});

describe("compressPoint", () => {
  it("refuses an uncompressed point whose y isn't the curve's y for that x", () => {
    const wrongY = hex(`04${GX}${GY}`);
    wrongY[64] = (wrongY[64] ?? 0) ^ 2; // same parity, different value
    expect(compressPoint(wrongY)).toEqual({ ok: false, reason: "not_on_curve" });
  });

  it("refuses the wrong length or first byte", () => {
    expect(compressPoint(hex(`03${GX}`))).toEqual({ ok: false, reason: "bad_length" });
    expect(compressPoint(hex(`05${GX}${GY}`))).toEqual({ ok: false, reason: "bad_prefix" });
    expect(compressPoint(concatBytes(new Uint8Array([4]), new Uint8Array(64)))).toEqual({ ok: false, reason: "not_on_curve" });
  });

  it("agrees with WebCrypto about a point off the curve", async () => {
    const off = hex(`04${x32(1)}${x32(1)}`);
    expect(compressPoint(off).ok).toBe(false);
    await expect(crypto.subtle.importKey("raw", off, ECDH, true, [])).rejects.toThrow();
  });
});
