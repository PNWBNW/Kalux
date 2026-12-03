import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { blake3 } from "@noble/hashes/blake3.js";
import { describe, expect, it } from "vitest";
import { concatBytes, u32be, utf8 } from "./bytes";
import { toHex } from "./encoding";
import { CryptoError } from "./errors";
import { TAGS, TAG_SHAPE, type Tag, taggedHash } from "./tags";

const here = fileURLToPath(new URL(".", import.meta.url));
const names = Object.keys(TAGS) as (keyof typeof TAGS)[];
const values = Object.values(TAGS) as string[];

describe("the tag table", () => {
  it("has no two tags alike", () => {
    expect(new Set(values).size).toBe(values.length);
    expect(new Set(values.map((v) => v.toLowerCase())).size).toBe(values.length);
  });

  it("gives every tag the shape KALUX::<PURPOSE>::v1, with its own name as the purpose", () => {
    expect(values.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(TAGS[name]).toBe(`KALUX::${name}::v1`);
      expect(TAGS[name]).toMatch(TAG_SHAPE);
      expect(TAGS[name].startsWith("KALUX::")).toBe(true);
    }
  });

  it("has no tag that is the start of another, and none with a zero byte", () => {
    for (const a of values) {
      expect(a.includes("\u0000")).toBe(false);
      for (const b of values) if (a !== b) expect(b.startsWith(a)).toBe(false);
    }
  });

  it("is the only place a tag is written out", () => {
    const literal = /KALUX::[A-Za-z0-9_]+::v[0-9]/;
    const files = readdirSync(here).filter((f) => f.endsWith(".ts") && f !== "tags.ts");
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const text = readFileSync(join(here, file), "utf8");
      expect(literal.test(text), `${file} writes out a tag`).toBe(false);
      // A source file other than tags.ts doesn't even hold the prefix.
      if (!file.includes(".test.")) expect(text.includes("KALUX::"), `${file} holds the tag prefix`).toBe(false);
    }
    expect(literal.test(readFileSync(join(here, "..", "README.md"), "utf8")), "README.md writes out a tag").toBe(false);
  });
});

describe("taggedHash", () => {
  it("is BLAKE3 over the tag, a zero byte, and each field behind its length", () => {
    const a = new Uint8Array([1, 2, 3]);
    const b = new Uint8Array(40).fill(7);
    const byHand = blake3(concatBytes(utf8(TAGS.LOOKUP), new Uint8Array([0]), u32be(3), a, u32be(40), b));
    expect(toHex(taggedHash(TAGS.LOOKUP, a, b))).toBe(toHex(byHand));
    expect(toHex(taggedHash(TAGS.LOOKUP))).toBe(toHex(blake3(concatBytes(utf8(TAGS.LOOKUP), new Uint8Array([0])))));
  });

  it("stands on a BLAKE3 that matches the published vector for empty input", () => {
    expect(toHex(blake3(new Uint8Array(0)))).toBe("af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262");
  });

  it("gives 32 bytes, the same each time", () => {
    const one = taggedHash(TAGS.FACT_LEAF, utf8("x"));
    expect(one.length).toBe(32);
    expect(toHex(taggedHash(TAGS.FACT_LEAF, utf8("x")))).toBe(toHex(one));
  });

  it("gives a different hash under every tag", () => {
    const field = utf8("the same input");
    const hashes = new Set(values.map((tag) => toHex(taggedHash(tag as Tag, field))));
    expect(hashes.size).toBe(values.length);
  });

  it("keeps field boundaries: moving a byte from one field to the next changes the hash", () => {
    const h = (...fields: string[]) => toHex(taggedHash(TAGS.MERKLE_NODE, ...fields.map(utf8)));
    expect(h("ab", "c")).not.toBe(h("a", "bc"));
    expect(h("abc")).not.toBe(h("ab", "c"));
    expect(h("abc")).not.toBe(h("abc", ""));
    expect(h()).not.toBe(h(""));
    expect(h("", "a")).not.toBe(h("a", ""));
  });

  it("refuses a tag that isn't in the table", () => {
    const foreign = [TAGS.LOOKUP.replace("LOOKUP", "NOT_A_TAG"), TAGS.LOOKUP.replace("v1", "v2"), TAGS.LOOKUP.toLowerCase(), `${TAGS.LOOKUP} `, "", "LOOKUP"];
    for (const tag of foreign) {
      expect(() => taggedHash(tag as Tag), tag).toThrow(CryptoError);
    }
    expect(() => taggedHash(undefined as never)).toThrow(CryptoError);
  });

  it("refuses a field that isn't bytes", () => {
    expect(() => taggedHash(TAGS.LOOKUP, "text" as never)).toThrow(CryptoError);
  });

  it("leaves the caller's fields as they were", () => {
    const field = new Uint8Array([5, 6, 7]);
    taggedHash(TAGS.LOOKUP, field);
    expect([...field]).toEqual([5, 6, 7]);
  });
});
