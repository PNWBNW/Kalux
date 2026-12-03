import { describe, expect, it } from "vitest";
import { randomBytes } from "./bytes";
import { toHex } from "./encoding";
import { CryptoError } from "./errors";
import { type Slot, lookupId, otherSide } from "./lookup";

const key = Uint8Array.from({ length: 32 }, (_, i) => i);
const id = (pairKey: Uint8Array, slot: Slot) => toHex(lookupId(pairKey, slot));

describe("lookupId", () => {
  it("is 32 bytes and the same each time for the same key, side and counter", () => {
    expect(lookupId(key, { writer: "low", counter: 0 }).length).toBe(32);
    expect(id(key, { writer: "high", counter: 9 })).toBe(id(key, { writer: "high", counter: 9 }));
  });

  it("differs by direction: the two sides never share an id", () => {
    for (let counter = 0; counter < 50; counter++) {
      expect(id(key, { writer: "low", counter })).not.toBe(id(key, { writer: "high", counter }));
    }
  });

  it("differs by counter", () => {
    expect(id(key, { writer: "low", counter: 0 })).not.toBe(id(key, { writer: "low", counter: 1 }));
    expect(id(key, { writer: "low", counter: 1 })).not.toBe(id(key, { writer: "low", counter: 256 }));
    expect(id(key, { writer: "low", counter: 0 })).not.toBe(id(key, { writer: "low", counter: 0xffffffff }));
  });

  it("gives 4000 different ids for 2000 counters on each side", () => {
    const seen = new Set<string>();
    for (let counter = 0; counter < 2000; counter++) {
      seen.add(id(key, { writer: "low", counter }));
      seen.add(id(key, { writer: "high", counter }));
    }
    expect(seen.size).toBe(4000);
  });

  it("differs by pair key, down to one bit", () => {
    const other = new Uint8Array(key);
    other[31] = (other[31] ?? 0) ^ 1;
    expect(id(key, { writer: "low", counter: 0 })).not.toBe(id(other, { writer: "low", counter: 0 }));
    expect(id(key, { writer: "low", counter: 0 })).not.toBe(id(randomBytes(32), { writer: "low", counter: 0 }));
  });

  it("refuses a key that isn't 32 bytes, a side that isn't one, and a counter out of range", () => {
    const slot: Slot = { writer: "low", counter: 0 };
    for (const bad of [new Uint8Array(31), new Uint8Array(33), new Uint8Array(0), "00".repeat(32), null]) {
      expect(() => lookupId(bad as never, slot)).toThrow(CryptoError);
    }
    for (const writer of ["LOW", "a", "", undefined, 1]) expect(() => lookupId(key, { writer: writer as never, counter: 0 })).toThrow(CryptoError);
    for (const counter of [-1, 1.5, 0x1_0000_0000, Number.NaN, "0", undefined]) {
      expect(() => lookupId(key, { writer: "low", counter: counter as never })).toThrow(CryptoError);
    }
    expect(() => lookupId(key, null as never)).toThrow(CryptoError);
  });

  it("names the other side", () => {
    expect(otherSide("low")).toBe("high");
    expect(otherSide("high")).toBe("low");
  });
});
