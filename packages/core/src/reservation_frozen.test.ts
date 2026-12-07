import { describe, expect, it } from "vitest";
import { businessForms, businessNameCounts, businessReservationOrder, droppedBusinessForms, reservedBusinessNames } from "./business_names";
import { appReservationOrder } from "./reservation_order";

// Each of these hands every caller the same cached list. A caller that changes what it was given
// (through a type assertion, or from plain JavaScript) must not change what the next caller gets.
const lists: [string, () => readonly unknown[]][] = [
  ["businessReservationOrder", businessReservationOrder],
  ["reservedBusinessNames", reservedBusinessNames],
  ["droppedBusinessForms", droppedBusinessForms],
  ["businessNameCounts", businessNameCounts],
  ["businessForms", businessForms],
  ["appReservationOrder", appReservationOrder],
];

describe("the cached reservation lists", () => {
  it.each(lists)("%s cannot be changed by one caller for the next", (_, read) => {
    const first = read() as unknown[];
    const before = JSON.stringify(first);
    expect(first.length).toBeGreaterThan(0);
    expect(() => first.push(first[0])).toThrow(TypeError);
    expect(() => first.pop()).toThrow(TypeError);
    expect(() => first.sort().reverse()).toThrow(TypeError);
    expect(() => {
      first[0] = "kalux-free";
    }).toThrow(TypeError);
    expect(JSON.stringify(read())).toBe(before);
  });

  it("nor can an entry of the counts or the forms", () => {
    const count = businessNameCounts()[0] as { forms: number };
    expect(() => {
      count.forms = 0;
    }).toThrow(TypeError);
    const form = businessForms()[0] as { form: string };
    const was = form.form;
    expect(() => {
      form.form = "kalux-free";
    }).toThrow(TypeError);
    expect(businessForms()[0]?.form).toBe(was);
  });
});
