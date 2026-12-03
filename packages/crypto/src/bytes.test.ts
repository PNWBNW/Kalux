import { describe, expect, it } from "vitest";
import { compareBytes, concatBytes, copyBytes, equalBytes, randomBytes, readU32be, u32be, utf8, utf8ToText } from "./bytes";
import { CryptoError } from "./errors";

const bytes = (...b: number[]) => new Uint8Array(b);

describe("equalBytes", () => {
  it("is true only for the same bytes", () => {
    expect(equalBytes(bytes(), bytes())).toBe(true);
    expect(equalBytes(bytes(1, 2, 3), bytes(1, 2, 3))).toBe(true);
    expect(equalBytes(bytes(1, 2, 3), bytes(1, 2, 4))).toBe(false);
    expect(equalBytes(bytes(0, 2, 3), bytes(1, 2, 3))).toBe(false);
  });

  it("is false for different lengths, even when one is the start of the other or the rest is zero", () => {
    expect(equalBytes(bytes(1, 2), bytes(1, 2, 3))).toBe(false);
    expect(equalBytes(bytes(1, 2, 0), bytes(1, 2))).toBe(false);
    expect(equalBytes(bytes(), bytes(0))).toBe(false);
  });

  it("is false, not an error, for things that aren't bytes", () => {
    expect(equalBytes("ab" as never, "ab" as never)).toBe(false);
    expect(equalBytes(null as never, bytes())).toBe(false);
    expect(equalBytes([1, 2] as never, bytes(1, 2))).toBe(false);
  });

  it("finds a difference in any single bit of 64 bytes", () => {
    const a = randomBytes(64);
    for (let i = 0; i < a.length * 8; i++) {
      const b = copyBytes(a);
      b[i >> 3] = (b[i >> 3] ?? 0) ^ (1 << (i & 7));
      expect(equalBytes(a, b)).toBe(false);
    }
  });
});

describe("byte helpers", () => {
  it("joins parts in order and copies them", () => {
    const a = bytes(1, 2);
    const joined = concatBytes(a, bytes(), bytes(3));
    expect([...joined]).toEqual([1, 2, 3]);
    a[0] = 9;
    expect(joined[0]).toBe(1);
    expect(concatBytes().length).toBe(0);
  });

  it("writes and reads a 32-bit number, big end first", () => {
    expect([...u32be(0)]).toEqual([0, 0, 0, 0]);
    expect([...u32be(1)]).toEqual([0, 0, 0, 1]);
    expect([...u32be(0x01020304)]).toEqual([1, 2, 3, 4]);
    expect([...u32be(0xffffffff)]).toEqual([255, 255, 255, 255]);
    expect(readU32be(bytes(9, 1, 2, 3, 4), 1)).toBe(0x01020304);
    expect(readU32be(u32be(0xffffffff), 0)).toBe(0xffffffff);
  });

  it("refuses a number that isn't a whole 32-bit one", () => {
    for (const n of [-1, 0x1_0000_0000, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => u32be(n)).toThrow(CryptoError);
  });

  it("orders bytes as unsigned, shorter first on a tie", () => {
    expect(compareBytes(bytes(1), bytes(2))).toBeLessThan(0);
    expect(compareBytes(bytes(200), bytes(100))).toBeGreaterThan(0);
    expect(compareBytes(bytes(1, 2), bytes(1, 2))).toBe(0);
    expect(compareBytes(bytes(1), bytes(1, 0))).toBeLessThan(0);
  });
});

describe("utf8", () => {
  it("round trips text, including text outside the basic plane", () => {
    for (const text of ["", "plain", "café", "名前", "😀 ok", "\u0000 nul"]) expect(utf8ToText(utf8(text))).toBe(text);
  });

  it("refuses half of a surrogate pair instead of writing a replacement character", () => {
    expect(() => utf8("\ud83d")).toThrow(CryptoError);
    expect(() => utf8("a\udc00b")).toThrow(CryptoError);
  });

  it("returns null for bytes that aren't UTF-8", () => {
    expect(utf8ToText(bytes(0xff))).toBeNull();
    expect(utf8ToText(bytes(0xc3))).toBeNull();
    expect(utf8ToText(bytes(0xed, 0xa0, 0x80))).toBeNull();
    expect(utf8ToText(bytes(0xc0, 0x80))).toBeNull();
  });

  it("keeps a byte order mark, so decoding and encoding again gives the same bytes", () => {
    const withMark = bytes(0xef, 0xbb, 0xbf, 0x61);
    expect([...utf8(utf8ToText(withMark) ?? "")]).toEqual([...withMark]);
  });
});

describe("randomBytes", () => {
  it("gives the length asked for, including more than one platform call's worth", () => {
    expect(randomBytes(0).length).toBe(0);
    expect(randomBytes(12).length).toBe(12);
    const big = randomBytes(70000);
    expect(big.length).toBe(70000);
    // The part past the first 65536 bytes was filled too.
    expect(big.subarray(65536).some((b) => b !== 0)).toBe(true);
  });

  it("doesn't repeat", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(randomBytes(16).join(","));
    expect(seen.size).toBe(200);
  });

  it("refuses a length that isn't a whole number in range", () => {
    for (const n of [-1, 1.5, Number.NaN, 1024 * 1024 + 1]) expect(() => randomBytes(n)).toThrow(CryptoError);
  });
});
