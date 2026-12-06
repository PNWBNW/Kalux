import { describe, expect, it } from "vitest";
import { MAX_PAY_CENTS, payFromCodes, payProblems } from "./pay";
import { type JobPostingInput, POSTING_TEXT_LIMITS, parsePostingFacts, postingFactCodes, validateJobPosting } from "./posting";
import { type PostingState, postingStatus, takesApplications } from "./posting_status";
import type { ProblemCode } from "./result";
import { byteLength, cleanBlock, cleanLine, textProblems } from "./text";

const good: JobPostingInput = {
  title: "Apprentice electrician",
  location: "Spokane, WA",
  description: "Four days a week.\nTools provided.",
  fieldOfWork: "electrical",
  jobKind: "apprenticeship",
  placeType: "on-site",
  payType: "hourly",
  currency: "usd",
  payMin: 2_200,
  payMax: 2_800,
};

const problemsOf = (input: JobPostingInput): [string, ProblemCode][] => {
  const r = validateJobPosting(input);
  return r.ok ? [] : r.problems.map((p) => [p.field, p.code]);
};

describe("validateJobPosting", () => {
  it("answers anything that is not a form with problems, never by throwing", () => {
    for (const raw of [null, undefined, 5, "posting", []]) {
      const r = validateJobPosting(raw as never);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.problems.map((p) => p.field)).toContain("title");
    }
  });

  it("accepts a good posting and gives its kept form", () => {
    const r = validateJobPosting({ ...good, title: "  Apprentice electrician ", description: "Four days a week.\r\nTools provided.  " });
    expect(r).toEqual({
      ok: true,
      value: {
        title: "Apprentice electrician",
        location: "Spokane, WA",
        description: "Four days a week.\nTools provided.",
        fieldOfWork: "electrical",
        jobKind: "apprenticeship",
        placeType: "on-site",
        pay: { type: "hourly", currency: "usd", minCents: 2_200, maxCents: 2_800 },
      },
    });
  });

  it.each<[string, JobPostingInput, [string, ProblemCode][]]>([
    ["no title", { ...good, title: "" }, [["title", "required"]]],
    ["a blank title", { ...good, title: "   " }, [["title", "required"]]],
    ["a title that is not text", { ...good, title: 5 }, [["title", "required"]]],
    ["a title with a line break", { ...good, title: "One\nTwo" }, [["title", "one_line"]]],
    ["a title with a control character", { ...good, title: "One\u0007" }, [["title", "bad_characters"]]],
    ["a title with a direction override", { ...good, title: "abc‮def" }, [["title", "bad_characters"]]],
    ["a title with a broken surrogate", { ...good, title: "abc\uD800" }, [["title", "bad_characters"]]],
    ["a description with a tab", { ...good, description: "a\tb" }, [["description", "bad_characters"]]],
    ["no description", { ...good, description: "" }, [["description", "required"]]],
    ["no location, on site", { ...good, location: "" }, [["location", "required"]]],
    ["no location, hybrid", { ...good, location: undefined, placeType: "hybrid" }, [["location", "required"]]],
    ["no field", { ...good, fieldOfWork: undefined }, [["fieldOfWork", "not_in_list"]]],
    ["field none", { ...good, fieldOfWork: "none" }, [["fieldOfWork", "not_in_list"]]],
    ["an unknown field", { ...good, fieldOfWork: "fishing" }, [["fieldOfWork", "not_in_list"]]],
    ["a field given as a code", { ...good, fieldOfWork: 3 }, [["fieldOfWork", "not_in_list"]]],
    ["an unknown job kind", { ...good, jobKind: "gig" }, [["jobKind", "not_in_list"]]],
    ["an unknown place", { ...good, placeType: "moon" }, [["placeType", "not_in_list"]]],
    ["an unknown pay type", { ...good, payType: "salary" }, [["payType", "not_in_list"]]],
    ["a pay type given as a code", { ...good, payType: 1 }, [["payType", "not_in_list"]]],
    ["no lowest pay", { ...good, payMin: undefined }, [["payMin", "required"]]],
    ["a lowest pay below 0", { ...good, payMin: -1 }, [["payMin", "out_of_range"]]],
    ["a highest pay of 0", { ...good, payMin: 0, payMax: 0 }, [["payMax", "out_of_range"]]],
    ["a fraction of a cent", { ...good, payMin: 10.5 }, [["payMin", "out_of_range"]]],
    ["pay as text", { ...good, payMax: "2800" }, [["payMax", "out_of_range"]]],
    ["the lowest above the highest", { ...good, payMin: 3_000 }, [["payMax", "min_above_max"]]],
    ["an amount past the largest safe number", { ...good, payMax: MAX_PAY_CENTS + 1 }, [["payMax", "out_of_range"]]],
    ["amounts with pay not shown", { ...good, payType: "not-shown", currency: undefined }, [["payMin", "pay_mismatch"]]],
    ["a currency with pay not shown", { ...good, payType: "not-shown", payMin: undefined, payMax: undefined }, [["currency", "pay_mismatch"]]],
    ["no currency with pay shown", { ...good, currency: undefined }, [["currency", "required"]]],
    ["USDCx, held for now", { ...good, currency: "usdcx" }, [["currency", "not_in_list"]]],
    ["a currency given as a code", { ...good, currency: 1 }, [["currency", "not_in_list"]]],
    ["a currency the table does not have", { ...good, currency: "eur" }, [["currency", "not_in_list"]]],
  ])("refuses %s", (_, input, expected) => {
    expect(problemsOf(input)).toEqual(expected);
  });

  it("reports one problem per field, all at once", () => {
    expect(problemsOf({})).toEqual([
      ["title", "required"],
      ["description", "required"],
      ["fieldOfWork", "not_in_list"],
      ["jobKind", "not_in_list"],
      ["placeType", "not_in_list"],
      ["payType", "not_in_list"],
    ]);
  });

  it("needs no location for remote work, and no amounts when pay is not shown", () => {
    const r = validateJobPosting({ ...good, location: "", placeType: "remote", payType: "not-shown", currency: undefined, payMin: undefined, payMax: undefined });
    expect(r.ok && r.value.pay).toEqual({ type: "not-shown", currency: "none", minCents: 0, maxCents: 0 });
    const none = validateJobPosting({ ...good, payType: "not-shown", currency: "none", payMin: undefined, payMax: undefined });
    expect(none.ok && none.value.pay).toEqual({ type: "not-shown", currency: "none", minCents: 0, maxCents: 0 });
    expect(r.ok && r.value.location).toBe("");
  });

  it("gives a problem a sentence to show", () => {
    const r = validateJobPosting({ ...good, title: "" });
    expect(!r.ok && r.problems[0]?.message).toMatch(/title/i);
  });

  describe("text limits, at the boundary, in bytes", () => {
    for (const field of ["title", "location", "description"] as const) {
      const limit = POSTING_TEXT_LIMITS[field];
      it(`${field}: ${limit} bytes pass, ${limit + 1} do not`, () => {
        expect(problemsOf({ ...good, [field]: "a".repeat(limit) })).toEqual([]);
        expect(problemsOf({ ...good, [field]: "a".repeat(limit + 1) })).toEqual([[field, "too_long"]]);
      });
      it(`${field}: counts bytes, not characters`, () => {
        const euro = "€"; // three bytes of UTF-8
        const fits = euro.repeat(Math.floor(limit / 3));
        expect(byteLength(fits)).toBeLessThanOrEqual(limit);
        expect(problemsOf({ ...good, [field]: fits })).toEqual([]);
        expect(problemsOf({ ...good, [field]: fits + euro })).toEqual([[field, "too_long"]]);
      });
    }
    it("reports the limit in the problem", () => {
      const r = validateJobPosting({ ...good, title: "a".repeat(500) });
      expect(!r.ok && r.problems[0]?.limit).toBe(POSTING_TEXT_LIMITS.title);
    });
  });
});

describe("pay", () => {
  // The program's rule (kalux_jobs_v1, facts_ok): type 0 has no amounts; any other type needs
  // max >= min and max >= 1. Every type but 0 follows the same rule.
  it("follows the program's rule for every type", () => {
    for (const type of ["hourly", "daily", "weekly", "monthly", "yearly", "whole-job"] as const) {
      expect(payProblems(type, "usd", 0, 1)).toEqual([]);
      expect(payProblems(type, "usd", 5, 5)).toEqual([]);
      expect(payProblems(type, "usd", 1, MAX_PAY_CENTS)).toEqual([]);
      expect(payProblems(type, "usd", 0, 0)[0]).toMatchObject({ field: "payMax", code: "out_of_range" });
      expect(payProblems(type, "usd", 6, 5)[0]).toMatchObject({ field: "payMax", code: "min_above_max" });
      expect(payProblems(type, "usd", 1, MAX_PAY_CENTS + 1)[0]?.code).toBe("out_of_range");
    }
    expect(payProblems("not-shown", "none", 0, 0)).toEqual([]);
    expect(payProblems("not-shown", undefined, undefined, undefined)).toEqual([]);
    expect(payProblems("not-shown", "none", 0, 1)[0]?.code).toBe("pay_mismatch");
  });

  // The program's rule for the currency (facts_ok): pay not shown has currency 0, pay shown has 1.
  it("needs a currency with pay shown, and none with pay not shown", () => {
    expect(payProblems("hourly", undefined, 1, 2)).toEqual([expect.objectContaining({ field: "currency", code: "required" })]);
    expect(payProblems("hourly", "none", 1, 2)).toEqual([expect.objectContaining({ field: "currency", code: "required" })]);
    expect(payProblems("hourly", "usdcx", 1, 2)).toEqual([expect.objectContaining({ field: "currency", code: "not_in_list" })]);
    expect(payProblems("hourly", "eur", 1, 2)).toEqual([expect.objectContaining({ field: "currency", code: "not_in_list" })]);
    expect(payProblems("hourly", 1, 1, 2)).toEqual([expect.objectContaining({ field: "currency", code: "not_in_list" })]);
    expect(payProblems("not-shown", "usd", 0, 0)).toEqual([expect.objectContaining({ field: "currency", code: "pay_mismatch" })]);
    expect(payProblems("not-shown", "usdcx", undefined, undefined)).toEqual([expect.objectContaining({ field: "currency", code: "pay_mismatch" })]);
  });

  it("reads a range from codes, and refuses a bad one without throwing", () => {
    expect(payFromCodes(1, 1, 100, 200)).toEqual({ ok: true, value: { type: "hourly", currency: "usd", minCents: 100, maxCents: 200 } });
    expect(payFromCodes(0, 0, 0, 0)).toEqual({ ok: true, value: { type: "not-shown", currency: "none", minCents: 0, maxCents: 0 } });
    expect(payFromCodes(6, 1, 0, 50_000)).toEqual({ ok: true, value: { type: "whole-job", currency: "usd", minCents: 0, maxCents: 50_000 } });
    expect(payFromCodes(5, 1, 5_000_000, 6_000_000)).toEqual({ ok: true, value: { type: "yearly", currency: "usd", minCents: 5_000_000, maxCents: 6_000_000 } });
    for (const [t, c, lo, hi] of [
      [7, 1, 1, 2],
      [1, 1, 0, 0],
      [1, 1, 200, 100],
      [0, 0, 5, 5],
      [2, 1, 1, 1e18],
      [1, 1, -5, 5],
      ["1", 1, 1, 2],
      // The currency, as the program's facts_ok holds it.
      [0, 1, 0, 0],
      [1, 0, 1, 2],
      [1, 2, 1, 2],
      [1, 3, 1, 2],
      [1, 255, 1, 2],
      [1, "1", 1, 2],
      [1, undefined, 1, 2],
    ] as const)
      expect(payFromCodes(t, c, lo, hi).ok).toBe(false);
  });
});

describe("posting facts as codes", () => {
  it("round trip", () => {
    const r = validateJobPosting(good);
    if (!r.ok) throw new Error("expected a posting");
    const codes = postingFactCodes(r.value);
    expect(codes).toEqual({ fieldOfWork: 3, jobKind: 6, placeType: 1, payType: 1, currency: 1, payMinCents: 2_200, payMaxCents: 2_800 });
    expect(parsePostingFacts(codes)).toEqual({ ok: true, value: { fieldOfWork: "electrical", jobKind: "apprenticeship", placeType: "on-site", pay: r.value.pay } });
  });

  it("refuse each bad value with its own reason, never throwing", () => {
    const codes = { fieldOfWork: 3, jobKind: 6, placeType: 1, payType: 1, currency: 1, payMinCents: 2_200, payMaxCents: 2_800 };
    expect(parsePostingFacts({ ...codes, fieldOfWork: 0 })).toEqual({ ok: false, reason: "bad_field_of_work" });
    expect(parsePostingFacts({ ...codes, fieldOfWork: 200 })).toEqual({ ok: false, reason: "bad_field_of_work" });
    expect(parsePostingFacts({ ...codes, jobKind: 0 })).toEqual({ ok: false, reason: "bad_job_kind" });
    expect(parsePostingFacts({ ...codes, placeType: 9 })).toEqual({ ok: false, reason: "bad_place_type" });
    expect(parsePostingFacts({ ...codes, payMaxCents: 2 ** 53 })).toEqual({ ok: false, reason: "bad_pay" });
    expect(parsePostingFacts({ ...codes, payType: 7 })).toEqual({ ok: false, reason: "bad_pay" });
    expect(parsePostingFacts({ ...codes, payType: 1, payMinCents: 0, payMaxCents: 0 })).toEqual({ ok: false, reason: "bad_pay" });
    expect(parsePostingFacts({ ...codes, currency: 0 })).toEqual({ ok: false, reason: "bad_pay" });
    expect(parsePostingFacts({ ...codes, currency: 2 })).toEqual({ ok: false, reason: "bad_pay" });
    expect(parsePostingFacts({ ...codes, payType: 0, payMinCents: 0, payMaxCents: 0 })).toEqual({ ok: false, reason: "bad_pay" });
    for (const v of [null, undefined, 3, "x", [], new Date(0)]) expect(parsePostingFacts(v)).toEqual({ ok: false, reason: "malformed" });
  });

  it("let a board read good postings past a bad one", () => {
    const rows = [
      { fieldOfWork: 3, jobKind: 1, placeType: 1, payType: 0, currency: 0, payMinCents: 0, payMaxCents: 0 },
      { fieldOfWork: 3, jobKind: 1, placeType: 1, payType: 1, currency: 1, payMinCents: 10, payMaxCents: 5 },
      { fieldOfWork: 4, jobKind: 2, placeType: 2, payType: 2, currency: 1, payMinCents: 1, payMaxCents: 2 },
    ];
    expect(rows.map((r) => parsePostingFacts(r).ok)).toEqual([true, false, true]);
  });
});

describe("posting status", () => {
  const state = (over: Partial<PostingState>): PostingState => ({ open: true, endsAtHeight: 1_000, hidden: false, ...over });
  it.each<[string, Partial<PostingState>, number, string]>([
    ["open", {}, 999, "open"],
    ["expired at its end height", {}, 1_000, "expired"],
    ["expired past it", {}, 5_000, "expired"],
    ["open with no end", { endsAtHeight: null }, 1e9, "open"],
    ["closed", { open: false }, 10, "closed"],
    ["closed beats expired", { open: false }, 5_000, "closed"],
    ["removed beats closed", { open: false, hidden: true }, 10, "removed"],
    ["removed beats open", { hidden: true }, 10, "removed"],
    ["a damaged end height reads as expired", { endsAtHeight: -1 }, 10, "expired"],
    ["a damaged end height (fraction) reads as expired", { endsAtHeight: 10.5 }, 10, "expired"],
    ["a current height that is not one expires nothing", {}, Number.NaN, "open"],
  ])("%s", (_, over, height, expected) => {
    expect(postingStatus(state(over), height)).toBe(expected);
  });

  it("takes applications only while open", () => {
    expect(["open", "closed", "expired", "removed"].map((s) => takesApplications(s as never))).toEqual([true, false, false, false]);
  });
});

describe("text helpers", () => {
  it("clean a line and a block", () => {
    expect(cleanLine("  é ")).toBe("é");
    expect(cleanBlock("\r\n a\r\nb\rc \n")).toBe("a\nb\nc");
  });
  it("leave text that is not well-formed for the check to refuse", () => {
    expect(cleanLine(" \uDC00 ")).toBe(" \uDC00 ");
    expect(textProblems("f", "F", " \uDC00 ", { maxBytes: 10, required: true, multiline: false })[0]?.code).toBe("bad_characters");
  });
  // Every character refused for drawing nothing, by code point: the reviewer's list and the ranges it sits in.
  const INVISIBLE = [
    0x00ad, 0x034f, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x180b, 0x180c, 0x180d, 0x180e, 0x180f, 0x200b, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0x206a, 0x206f,
    0x3164, 0xffa0, 0xfff9, 0xfffa, 0xfffb, 0xe0000, 0xe0001, 0xe0020, 0xe0041, 0xe007f,
  ];
  const line = { maxBytes: 120, required: true, multiline: false };
  it.each(INVISIBLE.map((c) => [`U+${c.toString(16).toUpperCase().padStart(4, "0")}`, c]))("refuse %s in a title and in a block", (_, c) => {
    const ch = String.fromCodePoint(c as number);
    expect(textProblems("f", "F", `Kal${ch}ux Support`, line)[0]?.code).toBe("bad_characters");
    expect(textProblems("f", "F", `a${ch}b\nc`, { ...line, multiline: true })[0]?.code).toBe("bad_characters");
    expect(problemsOf({ ...good, title: `Kal${ch}ux Support` })).toEqual([["title", "bad_characters"]]);
  });
  it("refuse a zero-width joiner or non-joiner between two ASCII characters, and keep them where scripts and emoji need them", () => {
    expect(textProblems("f", "F", "Kal\u200dux", line)[0]?.code).toBe("bad_characters");
    expect(textProblems("f", "F", "Kal\u200cux", line)[0]?.code).toBe("bad_characters");
    // A family emoji, Persian with a non-joiner, Devanagari with a joiner.
    for (const ok of ["\u{1F468}\u200d\u{1F469}\u200d\u{1F467}", "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645", "\u0915\u094d\u200d\u0937"])
      expect(textProblems("f", "F", ok, line)).toEqual([]);
  });
  it("keep a flag written with tag characters, and refuse tags anywhere else", () => {
    const england = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}";
    expect(textProblems("f", "F", `Fish and chips ${england}`, line)).toEqual([]);
    expect(textProblems("f", "F", "\u{1F3F4}\u{E0067}\u{E0062}", line)[0]?.code).toBe("bad_characters");
    expect(textProblems("f", "F", "\u{1F3F4}\u{E007F}", line)[0]?.code).toBe("bad_characters");
    expect(textProblems("f", "F", "a\u{E0067}\u{E007F}", line)[0]?.code).toBe("bad_characters");
    // A plain black flag and the emoji variation selector stay allowed.
    expect(textProblems("f", "F", "\u{1F3F4} \u2764\ufe0f", line)).toEqual([]);
  });
  it("refuse the byte order mark and the line separators", () => {
    for (const c of ["﻿", " ", " ", "\u0085", "\u007F", "‎", "⁦"])
      expect(textProblems("f", "F", `a${c}b`, { maxBytes: 10, required: true, multiline: true })[0]?.code).toBe("bad_characters");
  });
});
