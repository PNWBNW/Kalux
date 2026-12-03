import { describe, expect, it } from "vitest";
import { randomBytes } from "./bytes";
import { fromBase64Url, fromHex, toBase64Url, toHex } from "./encoding";
import { CryptoError } from "./errors";

const ascii = (s: string) => new TextEncoder().encode(s);

describe("hex", () => {
  it("encodes lower-case, two characters a byte", () => {
    expect(toHex(new Uint8Array([]))).toBe("");
    expect(toHex(new Uint8Array([0, 1, 15, 16, 171, 255]))).toBe("00010f10abff");
  });

  it("round trips every length from 0 to 64", () => {
    for (let n = 0; n <= 64; n++) {
      const b = randomBytes(n);
      expect([...(fromHex(toHex(b)) ?? [])]).toEqual([...b]);
    }
  });

  it("refuses every other spelling", () => {
    for (const bad of ["0", "abc", "AB", "aB", "0x00", " 00", "00 ", "0g", "zz", "00\n", "é0", "０0"]) {
      expect(fromHex(bad), JSON.stringify(bad)).toBeNull();
    }
    for (const bad of [null, undefined, 12, ["00"], new Uint8Array([0])]) expect(fromHex(bad)).toBeNull();
  });

  it("refuses to encode what isn't bytes", () => {
    expect(() => toHex("00" as never)).toThrow(CryptoError);
    expect(() => toBase64Url([0] as never)).toThrow(CryptoError);
  });
});

describe("base64url", () => {
  it("matches the RFC 4648 test vectors, without padding", () => {
    const vectors: [string, string][] = [
      ["", ""],
      ["f", "Zg"],
      ["fo", "Zm8"],
      ["foo", "Zm9v"],
      ["foob", "Zm9vYg"],
      ["fooba", "Zm9vYmE"],
      ["foobar", "Zm9vYmFy"],
    ];
    for (const [plain, encoded] of vectors) {
      expect(toBase64Url(ascii(plain))).toBe(encoded);
      expect([...(fromBase64Url(encoded) ?? [])]).toEqual([...ascii(plain)]);
    }
  });

  it("uses the URL-safe alphabet", () => {
    expect(toBase64Url(new Uint8Array([0xfb, 0xff]))).toBe("-_8");
    expect([...(fromBase64Url("-_8") ?? [])]).toEqual([0xfb, 0xff]);
  });

  it("agrees with the platform's encoder for every length from 0 to 64", () => {
    for (let n = 0; n <= 64; n++) {
      const b = randomBytes(n);
      const text = toBase64Url(b);
      expect(text).toBe(Buffer.from(b).toString("base64url"));
      expect([...(fromBase64Url(text) ?? [])]).toEqual([...b]);
    }
  });

  it("refuses padding, the other alphabet, spaces and a length no byte string has", () => {
    for (const bad of ["Zg==", "Zm8=", "+/8", "Zm 9v", "Zm9v\n", " Zm9v", "Z", "Zm9vY", "Zg.", "Zm9v=", "é"]) {
      expect(fromBase64Url(bad), JSON.stringify(bad)).toBeNull();
    }
    for (const bad of [null, undefined, 12, ["Zg"], new Uint8Array([0])]) expect(fromBase64Url(bad)).toBeNull();
  });

  it("refuses a second spelling of the same bytes (unused bits that aren't zero)", () => {
    // "Zg" is the one spelling of "f"; "Zh" to "Zv" would decode to the same byte if the spare bits were ignored.
    expect(fromBase64Url("Zg")).not.toBeNull();
    for (const bad of ["Zh", "Zi", "Zv", "Zm9", "Zm-"]) expect(fromBase64Url(bad), bad).toBeNull();
    expect(fromBase64Url("Zm8")).not.toBeNull();
  });

  it("gives back the same string for anything it accepts", () => {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    for (let i = 0; i < 2000; i++) {
      const length = Math.floor(Math.random() * 12);
      let text = "";
      for (let j = 0; j < length; j++) text += alphabet.charAt(Math.floor(Math.random() * 64));
      const decoded = fromBase64Url(text);
      if (decoded !== null) expect(toBase64Url(decoded)).toBe(text);
    }
  });
});
