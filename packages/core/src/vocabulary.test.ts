import { describe, expect, it } from "vitest";
import { MAX_CODE, closedList } from "./codes";
import { ACCOUNT_KINDS, FIELDS_OF_WORK, JOB_KINDS, PAY_TYPES, PLACE_TYPES } from "./vocabulary";

const LISTS = { ACCOUNT_KINDS, FIELDS_OF_WORK, JOB_KINDS, PLACE_TYPES, PAY_TYPES } as const;

describe("every closed list", () => {
  for (const [name, list] of Object.entries(LISTS)) {
    it(`${name}: codes and keys are unique, codes fit a u8, labels are set`, () => {
      const codes = list.entries.map((e) => e.code);
      expect(new Set(codes).size).toBe(codes.length);
      expect(new Set(list.keys).size).toBe(list.keys.length);
      for (const e of list.entries) {
        expect(Number.isInteger(e.code) && e.code >= 0 && e.code <= MAX_CODE).toBe(true);
        expect(e.label.trim()).toBe(e.label);
        expect(e.label.length).toBeGreaterThan(2);
        expect(e.key).toMatch(/^[a-z][a-z-]*[a-z]$/);
      }
    });

    it(`${name}: a code and a key round trip`, () => {
      for (const e of list.entries) {
        expect(list.byCode(e.code)?.key).toBe(e.key);
        expect(list.byKey(e.key)?.code).toBe(e.code);
        expect((list.codeOf as (k: string) => number)(e.key)).toBe(e.code);
        expect(list.isKey(e.key)).toBe(true);
      }
    });

    it(`${name}: anything else is not in the list`, () => {
      for (const v of [-1, 256, 1.5, Number.NaN, "1", null, undefined, {}]) expect(list.byCode(v)).toBeUndefined();
      for (const v of ["", "nope", "FULL-TIME", 1, null, "__proto__", "constructor"]) {
        expect(list.byKey(v)).toBeUndefined();
        expect(list.isKey(v)).toBe(false);
      }
    });

    it(`${name}: is frozen`, () => {
      expect(Object.isFrozen(list)).toBe(true);
      expect(Object.isFrozen(list.entries)).toBe(true);
      expect(Object.isFrozen(list.entries[0])).toBe(true);
    });
  }

  it("refuses a list that gives a code twice, or one out of range", () => {
    expect(() => closedList([{ key: "a", code: 1, label: "A" }, { key: "b", code: 1, label: "B" }])).toThrow();
    expect(() => closedList([{ key: "a", code: 1, label: "A" }, { key: "a", code: 2, label: "B" }])).toThrow();
    expect(() => closedList([{ key: "a", code: 256, label: "A" }])).toThrow();
  });
});

describe("the codes are stable", () => {
  // These are the codes the programs store. A change here breaks every value already on chain:
  // add new entries with new codes instead.
  const table = (list: { entries: readonly { key: string; code: number }[] }) => Object.fromEntries(list.entries.map((e) => [e.key, e.code]));

  it("account kinds", () => {
    expect(table(ACCOUNT_KINDS)).toEqual({ business: 1, person: 2 });
  });

  it("job kinds", () => {
    expect(table(JOB_KINDS)).toEqual({ "full-time": 1, "part-time": 2, seasonal: 3, contract: 4, temporary: 5, apprenticeship: 6 });
  });

  it("place types", () => {
    expect(table(PLACE_TYPES)).toEqual({ "on-site": 1, remote: 2, hybrid: 3 });
  });

  // Changed on purpose before anything was deployed: the seven codes kalux_jobs_v1 checks.
  it("pay types", () => {
    expect(table(PAY_TYPES)).toEqual({ "not-shown": 0, hourly: 1, daily: 2, weekly: 3, monthly: 4, yearly: 5, "whole-job": 6 });
    expect(PAY_TYPES.entries.map((e) => e.label)).toEqual(["Not shown", "An hour", "A day", "A week", "A month", "A year", "For the whole job"]);
  });

  it("fields of work", () => {
    expect(table(FIELDS_OF_WORK)).toEqual({
      none: 0,
      "general-construction": 1,
      carpentry: 2,
      electrical: 3,
      plumbing: 4,
      "heating-cooling": 5,
      roofing: 6,
      painting: 7,
      masonry: 8,
      flooring: 9,
      landscaping: 10,
      cleaning: 11,
      "pest-control": 12,
      "home-repair": 13,
      moving: 14,
      "auto-repair": 15,
      trucking: 16,
      warehousing: 17,
      manufacturing: 18,
      welding: 19,
      farming: 20,
      "tree-care": 21,
      "food-service": 22,
      catering: 23,
      lodging: 24,
      retail: 25,
      "health-care": 26,
      "home-care": 27,
      childcare: 28,
      teaching: 29,
      beauty: 30,
      fitness: 31,
      "pet-care": 32,
      office: 33,
      bookkeeping: 34,
      legal: 35,
      computers: 36,
      design: 37,
      marketing: 38,
      photography: 39,
      events: 40,
      "security-services": 41,
      tailoring: 42,
    });
  });

  it("fields of work run from 0 with no gap", () => {
    expect(FIELDS_OF_WORK.entries.map((e) => e.code)).toEqual(FIELDS_OF_WORK.entries.map((_, i) => i));
  });
});
