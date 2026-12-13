import { describe, expect, it } from "vitest";
import { BUSINESS_IMPOSTOR_SUFFIXES, businessReservationOrder } from "./business_names";
import { isName } from "./names";
import { appReservationBatches, appReservationOrder, appReservedWords, checkReservationOrder, productImpostorForms } from "./reservation_order";
import { PRODUCT_SOUND_ALIKES, RESERVED_WORDS } from "./reserved";

// The app's own words, as the design lists them (deploy-once, section 3.4). Written out here so
// that a change to reserved.ts or the impostor endings shows up as a failing test, and the counts
// in docs/policy/RESERVED_NAMES.md are changed with it.
const APP_WORDS = [
  "kalux", "hewn", "admin", "administrator", "sysadmin", "support", "help", "helpdesk", "helpcenter",
  "info", "official", "security", "team", "staff", "moderator", "mod", "mods", "system", "root",
  "wallet", "shield", "aleo", "provable", "verified", "verify", "trust", "safety", "abuse", "noreply",
  "donotreply", "postmaster", "webmaster", "billing", "foundation",
  "calux", "kaluks", "kalucks", "qalux",
  "kalux-support", "kalux-help", "kalux-official", "kalux-jobs", "kalux-careers", "kalux-hr", "kalux-pay",
  "kaluxsupport", "kaluxhelp", "kaluxofficial", "kaluxjobs", "kaluxcareers", "kaluxhr", "kaluxpay",
];

describe("appReservedWords", () => {
  it("is the 52 words of the design, in order: reserved words, sound-alikes, impostor forms", () => {
    expect(appReservedWords()).toEqual(APP_WORDS);
    expect(APP_WORDS.length).toBe(52);
    expect(RESERVED_WORDS.length + PRODUCT_SOUND_ALIKES.length).toBe(38);
    expect(productImpostorForms().length).toBe(2 * BUSINESS_IMPOSTOR_SUFFIXES.length);
  });

  it("holds only valid names, each once", () => {
    for (const w of [...RESERVED_WORDS, ...PRODUCT_SOUND_ALIKES, ...productImpostorForms()]) expect(isName(w), w).toBe(true);
    expect(new Set(appReservedWords()).size).toBe(appReservedWords().length);
  });

  it("shares no name with the business list", () => {
    const business = new Set(businessReservationOrder());
    expect(appReservedWords().filter((w) => business.has(w))).toEqual([]);
  });
});

describe("appReservationOrder", () => {
  const order = appReservationOrder();

  it("puts the app's words first, then the business list in its own order", () => {
    expect(order.slice(0, 52)).toEqual(APP_WORDS);
    expect(order.slice(52)).toEqual(businessReservationOrder());
    expect(order[0]).toBe("kalux");
    for (const w of ["kalux", "admin", "support", "verified"]) expect(order.indexOf(w), w).toBeLessThan(52);
  });

  it("holds 13,678 names, each once, every one a valid name", () => {
    expect(businessReservationOrder().length).toBe(13_626);
    expect(order.length).toBe(13_678);
    expect(new Set(order).size).toBe(order.length);
    expect(order.every((n) => isName(n))).toBe(true);
  });

  it("holds every app word, every product impostor form and every business name", () => {
    const all = new Set(order);
    for (const w of [...RESERVED_WORDS, ...PRODUCT_SOUND_ALIKES, ...productImpostorForms(), ...businessReservationOrder()]) expect(all.has(w), w).toBe(true);
  });

  it("gives the same list on every call", () => {
    expect(appReservationOrder()).toEqual(order);
  });
});

describe("appReservationBatches", () => {
  it("cuts the order into 855 batches of at most 16, the app's words in the first four", () => {
    const batches = appReservationBatches();
    expect(batches.ok).toBe(true);
    if (!batches.ok) return;
    expect(batches.value.length).toBe(855);
    expect(batches.value.length).toBe(Math.ceil(13_678 / 16));
    expect(batches.value.every((b) => b.length >= 1 && b.length <= 16)).toBe(true);
    expect(batches.value.slice(0, -1).every((b) => b.length === 16)).toBe(true);
    expect(batches.value.at(-1)?.length).toBe(13_678 - 854 * 16);
    expect(batches.value.flat()).toEqual(appReservationOrder());
    expect(batches.value[0]).toContain("kalux");
    expect(batches.value.slice(0, 4).flat().slice(0, 52)).toEqual(APP_WORDS);
    const app = new Set(APP_WORDS);
    expect(batches.value.slice(4).flat().some((n) => app.has(n))).toBe(false);
  });

  it("refuses a batch size that is not a whole number above zero", () => {
    expect(appReservationBatches(0)).toEqual({ ok: false, reason: "bad_size" });
    expect(appReservationBatches(2.5)).toEqual({ ok: false, reason: "bad_size" });
  });
});

describe("the lists handed out cannot be changed", () => {
  it("refuses a push into the order or the app's words, and the next call is unchanged", () => {
    const before = appReservationOrder().length;
    expect(() => (appReservationOrder() as string[]).push("kalux-mutated")).toThrow(TypeError);
    expect(() => ((appReservationOrder() as string[])[0] = "kalux-mutated")).toThrow(TypeError);
    expect(() => (appReservedWords() as string[]).push("kalux-mutated")).toThrow(TypeError);
    expect(appReservationOrder().length).toBe(before);
    expect(appReservationOrder()[0]).toBe("kalux");
    expect(appReservedWords()).toEqual(APP_WORDS);
    const batches = appReservationBatches();
    expect(batches.ok && batches.value.flat().includes("kalux-mutated")).toBe(false);
    expect(checkReservationOrder([...appReservationOrder(), "kalux-mutated"]).ok).toBe(false);
  });
});

describe("checkReservationOrder", () => {
  const order = appReservationOrder();

  it("accepts the app's own order", () => {
    expect(checkReservationOrder(order).ok).toBe(true);
  });

  it("refuses a list with a duplicate", () => {
    expect(checkReservationOrder([...order, "admin"])).toEqual({ ok: false, reason: { problem: "duplicate", name: "admin" } });
  });

  it("refuses a list missing kalux", () => {
    expect(checkReservationOrder(order.filter((n) => n !== "kalux"))).toEqual({ ok: false, reason: { problem: "missing", name: "kalux" } });
  });

  it("refuses a list missing a business name", () => {
    const last = order.at(-1) ?? "";
    expect(checkReservationOrder(order.slice(0, -1))).toEqual({ ok: false, reason: { problem: "missing", name: last } });
  });

  it("refuses a name that is not on the list, and one that is not a valid name", () => {
    expect(checkReservationOrder([...order, "plain-bakery"])).toEqual({ ok: false, reason: { problem: "unexpected", name: "plain-bakery" } });
    expect(checkReservationOrder([...order, "ab"])).toEqual({ ok: false, reason: { problem: "invalid_name", name: "ab" } });
    expect(checkReservationOrder([...order, "Kalux"])).toEqual({ ok: false, reason: { problem: "invalid_name", name: "Kalux" } });
  });

  it("refuses an app word placed after a business name", () => {
    const moved = [...order.filter((n) => n !== "verified"), "verified"];
    expect(checkReservationOrder(moved)).toEqual({ ok: false, reason: { problem: "app_word_late", name: "verified" } });
  });

  it("refuses what is not a list, and a list holding something other than names, without throwing", () => {
    for (const bad of [null, undefined, {}, { names: [...order] }, "kalux", 42]) {
      expect(checkReservationOrder(bad)).toEqual({ ok: false, reason: { problem: "not_a_list" } });
    }
    expect(checkReservationOrder([...order, 7])).toEqual({ ok: false, reason: { problem: "invalid_name", name: "7" } });
    expect(checkReservationOrder([null, ...order])).toEqual({ ok: false, reason: { problem: "invalid_name", name: "null" } });
    expect(checkReservationOrder([Object.create(null), ...order])).toEqual({ ok: false, reason: { problem: "invalid_name", name: "object" } });
  });

  it("accepts the app's words in another order, as long as they all come first", () => {
    const shuffled = [...order.slice(0, 52)].reverse().concat(order.slice(52));
    expect(checkReservationOrder(shuffled).ok).toBe(true);
  });
});
