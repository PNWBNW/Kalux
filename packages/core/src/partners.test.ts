import { describe, expect, it } from "vitest";
import { MAX_PARTNER_ID, NO_PARTNER, PARTNER_APPS, isPartnerField, partnerApp, partnerIdsToRead } from "./partners";

describe("the partner table", () => {
  it("is part 9's: id 1 first, with its name and one line", () => {
    expect(PARTNER_APPS).toEqual([{ id: 1, name: "Hewn", line: "Bookkeeping and payroll" }]);
    expect(partnerApp(1)).toEqual({ id: 1, name: "Hewn", line: "Bookkeeping and payroll" });
  });

  it("never holds 0, which means no partner app, and knows no id it does not list", () => {
    expect(NO_PARTNER).toBe(0);
    expect(PARTNER_APPS.some((p) => p.id === NO_PARTNER)).toBe(false);
    for (const id of [NO_PARTNER, 2, MAX_PARTNER_ID, -1, 1.5, "1", null]) expect(partnerApp(id), String(id)).toBeUndefined();
  });

  it("gives each id once, each a u16 above 0, each with a name and a line", () => {
    const ids = PARTNER_APPS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of PARTNER_APPS) {
      expect(Number.isInteger(p.id) && p.id > 0 && p.id <= 0xffff).toBe(true);
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.line.length).toBeGreaterThan(0);
      // Words only: no link, no address.
      expect(`${p.name} ${p.line}`).not.toMatch(/https?:|www\.|\.com|@/i);
    }
  });

  it("is read on chain for every id in it, in its order, whatever an offer names", () => {
    expect(partnerIdsToRead()).toEqual(PARTNER_APPS.map((p) => p.id));
    expect(partnerIdsToRead()).toEqual([1]);
  });

  it("cannot be changed at run time", () => {
    expect(Object.isFrozen(PARTNER_APPS)).toBe(true);
    for (const p of PARTNER_APPS) expect(Object.isFrozen(p)).toBe(true);
  });

  it("an offer's partner field is a u16: 0 and 65,535 pass, -1, 65,536 and a fraction do not", () => {
    for (const v of [0, 1, 2, MAX_PARTNER_ID]) expect(isPartnerField(v), String(v)).toBe(true);
    for (const v of [-1, MAX_PARTNER_ID + 1, 1.5, "1", null]) expect(isPartnerField(v), String(v)).toBe(false);
  });
});
