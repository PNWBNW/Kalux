import { pack } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import {
  ANY_FIELD_CODE,
  MAX_OPPORTUNITY_TEXT_BYTES,
  MAX_VALUE_UNITS,
  OPPORTUNITY_BODY_BYTES,
  OPPORTUNITY_DEFAULT_OPEN_CAP,
  OPPORTUNITY_DIRECTIONS,
  OPPORTUNITY_KINDS,
  OPPORTUNITY_MAX_DAYS,
  OPPORTUNITY_MIN_DAYS,
  OPPORTUNITY_PLACES,
  OPPORTUNITY_TEXT_ALWAYS_FITS_BYTES,
  OPPORTUNITY_TEXT_VERSION,
  type OpportunityInput,
  VALUE_TYPES,
  decodeOpportunityText,
  encodeOpportunityText,
  isOpportunityDays,
  isOpportunityId,
  opportunityFactCodes,
  opportunityFieldCode,
  opportunityIdBytes,
  opportunityIdFrom,
  packOpportunityBody,
  parseOpportunityFacts,
  parseOpportunityField,
  readOpportunityBody,
  validateOpportunity,
  valueProblems,
} from "./opportunity";

const codes = (list: { entries: readonly { key: string; code: number }[] }) => list.entries.map((e) => [e.key, e.code]);

const FORM: OpportunityInput = {
  title: "Framing crew wanted for two houses",
  area: "North county",
  description: "Two houses, framing only.\nStarting in March, about six weeks.",
  fieldOfWork: "carpentry",
  kind: "subcontracting",
  direction: "seeking",
  place: "on-site",
  valueType: "whole-job",
  currency: "usd",
  valueMin: 1_200_000,
  valueMax: 1_800_000,
};

const TEXT = { title: "Framing crew wanted", area: "", description: "Two houses." };

const ALNUM = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"];
/** Letters of two bytes in UTF-8 that NFC keeps as they are. */
const WIDE: string[] = [];
for (let c = 0x100; c < 0x800; c++) {
  const s = String.fromCodePoint(c);
  if (/^\p{L}$/u.test(s) && s.normalize("NFC") === s) WIDE.push(s);
}

/** Text of exactly `n` bytes that deflate barely shrinks: letters of one, two and three bytes, drawn from a fixed sequence. */
function noisy(n: number, seed: number): string {
  let x = seed;
  let s = "";
  let len = 0;
  while (len < n) {
    x = (x * 1103515245 + 12345) % 2 ** 31;
    const pick = (x >> 7) % 3;
    const r = x >> 9;
    if (pick === 2 && n - len >= 3) {
      s += String.fromCodePoint(0x4e00 + (r % 0x5000));
      len += 3;
    } else if (pick === 1 && n - len >= 2) {
      s += WIDE[r % WIDE.length];
      len += 2;
    } else {
      s += ALNUM[r % ALNUM.length];
      len += 1;
    }
  }
  return s;
}

describe("the closed lists, as the opportunities program's facts_ok checks them", () => {
  it("keeps every code where the program has it", () => {
    expect(codes(OPPORTUNITY_KINDS)).toEqual([
      ["subcontracting", 1],
      ["supply", 2],
      ["partnership", 3],
      ["referral", 4],
      ["other", 5],
    ]);
    expect(codes(OPPORTUNITY_DIRECTIONS)).toEqual([
      ["offering", 1],
      ["seeking", 2],
    ]);
    expect(codes(OPPORTUNITY_PLACES)).toEqual([
      ["on-site", 1],
      ["remote", 2],
      ["either", 3],
    ]);
    expect(codes(VALUE_TYPES)).toEqual([
      ["not-shown", 0],
      ["whole-job", 1],
      ["hourly", 2],
      ["monthly", 3],
      ["yearly", 4],
      ["per-unit", 5],
    ]);
  });

  it("keeps the program's numbers", () => {
    expect(OPPORTUNITY_BODY_BYTES).toBe(48 * 31);
    expect([OPPORTUNITY_MIN_DAYS, OPPORTUNITY_MAX_DAYS, OPPORTUNITY_DEFAULT_OPEN_CAP, ANY_FIELD_CODE]).toEqual([1, 30, 10, 0]);
    expect(MAX_OPPORTUNITY_TEXT_BYTES).toBe(1_747);
    expect(OPPORTUNITY_TEXT_ALWAYS_FITS_BYTES).toBe(1_487);
  });

  it("takes 1 to 30 days, whole", () => {
    expect([1, 7, 30].every(isOpportunityDays)).toBe(true);
    for (const bad of [0, 31, 1.5, -1, Number.NaN, "7", null]) expect(isOpportunityDays(bad)).toBe(false);
  });
});

describe("an opportunity's id", () => {
  it("is a posting id: 31 bytes, not all zero", () => {
    const made = opportunityIdFrom(new Uint8Array(31).fill(7));
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(isOpportunityId(made.value)).toBe(true);
    expect(opportunityIdBytes(made.value)).toEqual(new Uint8Array(31).fill(7));
    expect(opportunityIdFrom(new Uint8Array(31))).toEqual({ ok: false, reason: "bad_format" });
    expect(opportunityIdFrom(new Uint8Array(30).fill(1))).toEqual({ ok: false, reason: "bad_format" });
    expect(isOpportunityId("00".repeat(31))).toBe(false);
  });
});

describe("the body", () => {
  it("writes the text as the comment at the top of opportunity.ts lays it out", () => {
    const bytes = encodeOpportunityText({ title: "Ab", area: "", description: "Cde" });
    expect(bytes).toEqual({ ok: true, value: Uint8Array.from([OPPORTUNITY_TEXT_VERSION, 0, 2, 0x41, 0x62, 0, 0, 0, 3, 0x43, 0x64, 0x65]) });
  });

  it("packs and reads back", async () => {
    for (const text of [TEXT, { title: "T", area: "Area", description: "Line one\nLine two" }, { title: "é".repeat(60), area: "ü".repeat(60), description: "ß".repeat(750) }]) {
      const body = await packOpportunityBody(text);
      expect(body.ok).toBe(true);
      if (!body.ok) continue;
      expect(body.value.length).toBeLessThanOrEqual(OPPORTUNITY_BODY_BYTES);
      expect(await readOpportunityBody(body.value)).toEqual({ ok: true, value: text });
    }
  });

  it("fits the longest text when it deflates, and says too_long when it does not", async () => {
    const repeats = { title: "a".repeat(120), area: "b".repeat(120), description: "c".repeat(1_500) };
    const packed = await packOpportunityBody(repeats);
    expect(packed.ok).toBe(true);
    const random = { title: noisy(120, 1), area: noisy(120, 2), description: noisy(1_500, 3) };
    const randomText = encodeOpportunityText(random);
    expect(randomText.ok && randomText.value.length).toBe(MAX_OPPORTUNITY_TEXT_BYTES);
    expect(await packOpportunityBody(random)).toEqual({ ok: false, reason: "too_long" });
  });

  it("always fits text of up to 1,487 bytes", async () => {
    const text = { title: noisy(120, 4), area: noisy(120, 5), description: noisy(OPPORTUNITY_TEXT_ALWAYS_FITS_BYTES - 7 - 240, 6) };
    const body = await packOpportunityBody(text);
    expect(body.ok).toBe(true);
    if (body.ok) expect(body.value.length).toBeLessThanOrEqual(OPPORTUNITY_BODY_BYTES);
  });

  it.each([
    ["an empty title", { ...TEXT, title: "" }],
    ["a title of 121 bytes", { ...TEXT, title: "a".repeat(121) }],
    ["a title on two lines", { ...TEXT, title: "a\nb" }],
    ["an area on two lines", { ...TEXT, area: "a\nb" }],
    ["an empty description", { ...TEXT, description: "" }],
    ["a description of 1,501 bytes", { ...TEXT, description: "a".repeat(1_501) }],
    ["text not in its kept form", { ...TEXT, title: " padded " }],
    ["a title that is not text", { ...TEXT, title: 7 }],
  ])("refuses %s", async (_, text) => {
    expect(encodeOpportunityText(text as never)).toEqual({ ok: false, reason: "bad_text" });
    expect(await packOpportunityBody(text as never)).toEqual({ ok: false, reason: "bad_text" });
  });

  it("refuses bytes it would not write", () => {
    const good = encodeOpportunityText(TEXT);
    if (!good.ok) throw new Error("setup");
    const v = good.value;
    expect(decodeOpportunityText(v)).toEqual({ ok: true, value: TEXT });
    expect(decodeOpportunityText("text")).toEqual({ ok: false, reason: "malformed" });
    expect(decodeOpportunityText(v.subarray(0, 6))).toEqual({ ok: false, reason: "malformed" });
    expect(decodeOpportunityText(Uint8Array.from([2, ...v.subarray(1)]))).toEqual({ ok: false, reason: "unsupported_version" });
    expect(decodeOpportunityText(Uint8Array.from([...v, 0]))).toEqual({ ok: false, reason: "malformed" });
    expect(decodeOpportunityText(v.subarray(0, v.length - 1))).toEqual({ ok: false, reason: "malformed" });
    expect(decodeOpportunityText(new Uint8Array(MAX_OPPORTUNITY_TEXT_BYTES + 1))).toEqual({ ok: false, reason: "too_large" });
    // A title length past 120.
    expect(decodeOpportunityText(Uint8Array.from([1, 0, 121, ...new Uint8Array(121).fill(0x61), 0, 0, 0, 1, 0x61]))).toEqual({ ok: false, reason: "too_large" });
    // Bytes that are not UTF-8.
    expect(decodeOpportunityText(Uint8Array.from([1, 0, 1, 0xff, 0, 0, 0, 1, 0x61]))).toEqual({ ok: false, reason: "bad_text" });
    // An empty title.
    expect(decodeOpportunityText(Uint8Array.from([1, 0, 0, 0, 0, 0, 1, 0x61]))).toEqual({ ok: false, reason: "bad_text" });
  });

  it("reads junk off chain without throwing", async () => {
    expect(await readOpportunityBody(new Uint8Array(0))).toEqual({ ok: false, reason: "malformed" });
    expect(await readOpportunityBody(null)).toEqual({ ok: false, reason: "malformed" });
    expect(await readOpportunityBody(new Uint8Array(OPPORTUNITY_BODY_BYTES + 1))).toEqual({ ok: false, reason: "too_large" });
    expect(await readOpportunityBody(Uint8Array.from([9, 1, 2, 3]))).toEqual({ ok: false, reason: "bad_packing" });
    expect(await readOpportunityBody(Uint8Array.from([1, 0, 0, 0, 9, 0xff, 0xff]))).toMatchObject({ ok: false });
    // Packed correctly, but the text inside is not an opportunity's.
    expect(await readOpportunityBody(await pack(Uint8Array.from([1, 0, 0])))).toEqual({ ok: false, reason: "malformed" });
  });
});

describe("checking a form", () => {
  it("gives the opportunity in its kept form", () => {
    expect(validateOpportunity({ ...FORM, title: "  Framing crew  " })).toEqual({
      ok: true,
      value: {
        title: "Framing crew",
        area: "North county",
        description: FORM.description,
        fieldOfWork: "carpentry",
        kind: "subcontracting",
        direction: "seeking",
        place: "on-site",
        value: { type: "whole-job", currency: "usd", min: 1_200_000, max: 1_800_000 },
      },
    });
  });

  it("takes no value, any field and no area", () => {
    const r = validateOpportunity({ ...FORM, area: undefined, fieldOfWork: "none", valueType: "not-shown", currency: undefined, valueMin: undefined, valueMax: undefined });
    expect(r).toMatchObject({ ok: true, value: { area: "", fieldOfWork: "none", value: { type: "not-shown", currency: "none", min: 0, max: 0 } } });
  });

  it("names every field that has a problem", () => {
    const r = validateOpportunity({});
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.problems.map((p) => p.field).sort()).toEqual(["description", "direction", "fieldOfWork", "kind", "place", "title", "valueType"]);
    expect(validateOpportunity(null as never).ok).toBe(false);
  });

  it.each<[string, unknown[], string[]]>([
    ["not shown, with a currency", ["not-shown", "usd", 0, 0], ["currency:pay_mismatch"]],
    ["not shown, with amounts", ["not-shown", "none", 5, 0], ["valueMin:pay_mismatch"]],
    ["shown, no currency", ["hourly", "none", 1, 2], ["currency:required"]],
    ["shown in USDCx, held", ["hourly", "usdcx", 1, 2], ["currency:not_in_list"]],
    ["shown, no amounts", ["hourly", "usd", undefined, null], ["valueMin:required", "valueMax:required"]],
    ["a highest of 0", ["hourly", "usd", 0, 0], ["valueMax:out_of_range"]],
    ["a negative lowest", ["hourly", "usd", -1, 5], ["valueMin:out_of_range"]],
    ["a fraction", ["hourly", "usd", 1.5, 5], ["valueMin:out_of_range"]],
    ["past 2^53 - 1", ["hourly", "usd", 1, MAX_VALUE_UNITS + 1], ["valueMax:out_of_range"]],
    ["the highest below the lowest", ["hourly", "usd", 9, 8], ["valueMax:min_above_max"]],
    ["a type not in the list", ["weekly", "usd", 1, 2], ["valueType:not_in_list"]],
  ])("refuses a value %s", (_, args, expected) => {
    const [t, c, lo, hi] = args;
    expect(valueProblems(t, c, lo, hi).map((p) => `${p.field}:${p.code}`)).toEqual(expected);
  });

  it("takes a value from 0 to 1, and one amount for both", () => {
    expect(valueProblems("per-unit", "usd", 0, 1)).toEqual([]);
    expect(valueProblems("yearly", "usd", 5, 5)).toEqual([]);
    expect(valueProblems("monthly", "usd", MAX_VALUE_UNITS, MAX_VALUE_UNITS)).toEqual([]);
  });
});

describe("the facts on chain", () => {
  const checkedForm = validateOpportunity(FORM);
  if (!checkedForm.ok) throw new Error("setup");
  const opp = checkedForm.value;
  const CODES = { kind: 1, direction: 2, place: 1, valueType: 1, currency: 1, valueMin: 1_200_000, valueMax: 1_800_000 };

  it("gives the codes in the program's Facts order, and reads them back", () => {
    expect(opportunityFactCodes(opp)).toEqual(CODES);
    expect(Object.keys(opportunityFactCodes(opp))).toEqual(["kind", "direction", "place", "valueType", "currency", "valueMin", "valueMax"]);
    expect(parseOpportunityFacts(CODES)).toEqual({ ok: true, value: { kind: opp.kind, direction: opp.direction, place: opp.place, value: opp.value } });
    const none = { ...CODES, valueType: 0, currency: 0, valueMin: 0, valueMax: 0 };
    expect(parseOpportunityFacts(none)).toMatchObject({ ok: true, value: { value: { type: "not-shown", currency: "none", min: 0, max: 0 } } });
  });

  it("round-trips every kind, direction, place and value type", () => {
    for (const kind of OPPORTUNITY_KINDS.keys)
      for (const direction of OPPORTUNITY_DIRECTIONS.keys)
        for (const place of OPPORTUNITY_PLACES.keys)
          for (const type of VALUE_TYPES.keys) {
            const value = type === "not-shown" ? { type, currency: "none" as const, min: 0, max: 0 } : { type, currency: "usd" as const, min: 3, max: 4 };
            const facts = { kind, direction, place, value };
            expect(parseOpportunityFacts(opportunityFactCodes(facts))).toEqual({ ok: true, value: facts });
          }
  });

  it.each<[string, Record<string, unknown>, string]>([
    ["kind 0", { kind: 0 }, "bad_kind"],
    ["kind 6", { kind: 6 }, "bad_kind"],
    ["direction 0", { direction: 0 }, "bad_direction"],
    ["direction 3", { direction: 3 }, "bad_direction"],
    ["place 0", { place: 0 }, "bad_place"],
    ["place 4", { place: 4 }, "bad_place"],
    ["value type 6", { valueType: 6 }, "bad_value"],
    ["value type 0 with currency 1", { valueType: 0, currency: 1, valueMin: 0, valueMax: 0 }, "bad_value"],
    ["value type 0 with a lowest", { valueType: 0, currency: 0, valueMin: 1, valueMax: 0 }, "bad_value"],
    ["value type 0 with a highest", { valueType: 0, currency: 0, valueMin: 0, valueMax: 1 }, "bad_value"],
    ["value type 1 with currency 0", { currency: 0 }, "bad_value"],
    ["currency 2, held", { currency: 2 }, "bad_value"],
    ["currency 255", { currency: 255 }, "bad_value"],
    ["the highest below the lowest", { valueMin: 5, valueMax: 4 }, "bad_value"],
    ["a highest of 0 when shown", { valueMin: 0, valueMax: 0 }, "bad_value"],
    ["an amount past 2^53 - 1", { valueMax: MAX_VALUE_UNITS + 1 }, "bad_value"],
    ["an amount that is text", { valueMin: "5" }, "bad_value"],
  ])("refuses %s", (_, change, reason) => {
    expect(parseOpportunityFacts({ ...CODES, ...change })).toEqual({ ok: false, reason });
  });

  it("refuses what is not facts", () => {
    for (const bad of [null, 7, "facts", []]) expect(parseOpportunityFacts(bad)).toEqual({ ok: false, reason: "malformed" });
  });

  it("gives and reads the field of work, 0 for any field", () => {
    expect(opportunityFieldCode("none")).toBe(ANY_FIELD_CODE);
    expect(opportunityFieldCode("carpentry")).toBe(2);
    expect(parseOpportunityField(0)).toBe("none");
    expect(parseOpportunityField(2)).toBe("carpentry");
    for (const bad of [-1, 256, 1.5, "2", null]) expect(parseOpportunityField(bad)).toBeNull();
  });
});
