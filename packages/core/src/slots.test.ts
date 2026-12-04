import { MAX_COUNTER } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import { EMPTY_INCOMING, type Incoming, MAX_GAPS, READ_WINDOW, classify, countersToRead, isIncoming, markRead } from "./slots";
import { intBelow, seeded } from "./test_support";

const readAll = (counters: number[]): Incoming => counters.reduce((s, c) => markRead(s, c), EMPTY_INCOMING);

describe("reading the other side's counters", () => {
  it("in order", () => {
    const s = readAll([0, 1, 2]);
    expect(s).toEqual({ nextIn: 3, gaps: [] });
    expect(countersToRead(s)).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("classifies each counter", () => {
    const s = readAll([0, 1, 3]);
    expect(s).toEqual({ nextIn: 4, gaps: [2] });
    expect(classify(s, 0)).toBe("seen");
    expect(classify(s, 2)).toBe("gap");
    expect(classify(s, 4)).toBe("new");
    expect(classify(s, 4 + READ_WINDOW - 1)).toBe("new");
    expect(classify(s, 4 + READ_WINDOW)).toBe("beyond");
    for (const bad of [-1, 1.5, Number.NaN, MAX_COUNTER + 1, "3", null]) expect(classify(s, bad)).toBe("bad");
  });

  it("a gap inside the window waits, and is filled when it comes", () => {
    let s = readAll([0, 2]);
    expect(s.gaps).toEqual([1]);
    expect(countersToRead(s).slice(0, 2)).toEqual([1, 3]);
    s = markRead(s, 1);
    expect(s).toEqual({ nextIn: 3, gaps: [] });
  });

  it("one lost message does not stall: later ones keep arriving", () => {
    let s = readAll([0]);
    for (let c = 2; c < 50; c++) {
      expect(classify(s, c)).toBe("new");
      s = markRead(s, c);
    }
    expect(s.gaps).toEqual([1]);
    expect(s.nextIn).toBe(50);
  });

  it("a gap as wide as the window stalls until something inside it arrives", () => {
    const s = readAll([0]);
    expect(classify(s, 1 + READ_WINDOW)).toBe("beyond");
    expect(classify(s, READ_WINDOW)).toBe("new");
  });

  it("keeps at most MAX_GAPS gaps, giving up the oldest", () => {
    // Reading 1, 3, 5, ... leaves 0, 2, 4, ... as gaps.
    let s = EMPTY_INCOMING;
    for (let c = 1; c < 2 * (MAX_GAPS + 10); c += 2) s = markRead(s, c);
    expect(s.gaps).toHaveLength(MAX_GAPS);
    expect(s.gaps[0]).toBe(20);
    expect(classify(s, 0)).toBe("seen");
    expect(classify(s, 18)).toBe("seen");
    expect(classify(s, 20)).toBe("gap");
  });

  it("near the last counter, looks no further than it", () => {
    const s: Incoming = { nextIn: MAX_COUNTER - 2, gaps: [] };
    expect(countersToRead(s)).toEqual([MAX_COUNTER - 2, MAX_COUNTER - 1, MAX_COUNTER]);
  });

  it("random arrivals: every counter is taken once, never twice, and the state stays valid (seeded)", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rand = seeded(seed);
      let s = EMPTY_INCOMING;
      const taken = new Set<number>();
      for (let i = 0; i < 400; i++) {
        const c = Math.max(0, s.nextIn + intBelow(rand, READ_WINDOW + 4) - 3);
        const k = classify(s, c);
        if (k === "new" || k === "gap") {
          expect(taken.has(c)).toBe(false);
          taken.add(c);
          s = markRead(s, c);
        }
        expect(isIncoming(s)).toBe(true);
        expect(s.gaps.length).toBeLessThanOrEqual(MAX_GAPS);
      }
    }
  });
});

describe("isIncoming", () => {
  it("refuses states this module could not have made", () => {
    for (const v of [
      null,
      { nextIn: -1, gaps: [] },
      { nextIn: 3, gaps: [3] },
      { nextIn: 5, gaps: [2, 1] },
      { nextIn: 5, gaps: [1, 1] },
      { nextIn: 5, gaps: "x" },
      { nextIn: 1.5, gaps: [] },
      { nextIn: 200, gaps: Array.from({ length: MAX_GAPS + 1 }, (_, i) => i) },
    ])
      expect(isIncoming(v)).toBe(false);
    expect(isIncoming({ nextIn: 5, gaps: [1, 3] })).toBe(true);
  });
});
