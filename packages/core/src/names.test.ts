import { describe, expect, it } from "vitest";
import { MAX_NAME_LENGTH, MIN_NAME_LENGTH, NAME_PROBLEM_TEXT, type NameProblem, isName, normalizeName, parseName } from "./names";
import { intBelow, seeded } from "./test_support";

const problem = (v: unknown): NameProblem | "ok" => {
  const r = parseName(v);
  return r.ok ? "ok" : r.reason;
};

describe("parseName", () => {
  it.each([
    ["abc", "ok"],
    ["a1b", "ok"],
    ["123", "ok"],
    ["joe-s-plumbing", "ok"],
    ["a".repeat(MAX_NAME_LENGTH), "ok"],
    ["a-b", "ok"],
    ["", "empty"],
    ["ab", "too_short"],
    ["a".repeat(MAX_NAME_LENGTH + 1), "too_long"],
    ["Abc", "bad_character"],
    ["a_b", "bad_character"],
    ["a.b", "bad_character"],
    ["a b", "bad_character"],
    [" abc", "bad_character"],
    ["-abc", "edge_hyphen"],
    ["abc-", "edge_hyphen"],
    ["-", "too_short"],
    ["a--b", "double_hyphen"],
    ["café", "not_ascii"],
    ["ｋａｌｕｘ", "not_ascii"],
    ["Kalux", "not_ascii"],
  ] as const)("%j is %s", (value, expected) => {
    expect(problem(value)).toBe(expected);
  });

  it("refuses what is not a string", () => {
    for (const v of [undefined, null, 3, {}, ["abc"]]) expect(problem(v)).toBe("empty");
  });

  it("has text for every problem", () => {
    for (const p of ["empty", "not_ascii", "too_short", "too_long", "bad_character", "edge_hyphen", "double_hyphen"] as const)
      expect(NAME_PROBLEM_TEXT[p].length).toBeGreaterThan(10);
  });

  it("agrees with the rule written as one pattern, on random strings", () => {
    const rule = new RegExp(`^(?=.{${MIN_NAME_LENGTH},${MAX_NAME_LENGTH}}$)[a-z0-9](?:[a-z0-9]|-(?!-))*[a-z0-9]$`);
    const alphabet = "abcxyz0189-_A .";
    const rand = seeded(7);
    for (let i = 0; i < 5000; i++) {
      let s = "";
      const len = intBelow(rand, 36);
      for (let j = 0; j < len; j++) s += alphabet[intBelow(rand, alphabet.length)];
      expect(isName(s), s).toBe(rule.test(s));
    }
  });
});

describe("normalizeName", () => {
  it("trims and lower-cases", () => {
    expect(normalizeName("  Joes-Plumbing \t")).toEqual({ ok: true, value: "joes-plumbing" });
    expect(normalizeName("KALUX")).toEqual({ ok: true, value: "kalux" });
  });

  it("refuses anything outside ASCII instead of folding it", () => {
    expect(normalizeName("ｋａｌｕｘ")).toEqual({ ok: false, reason: "not_ascii" });
    // The Kelvin sign lower-cases to a plain k; it must be refused before that happens.
    expect("K".toLowerCase()).toBe("k");
    expect(normalizeName("Kalux")).toEqual({ ok: false, reason: "not_ascii" });
    // A capital I with a dot lower-cases to two characters.
    expect(normalizeName("İris")).toEqual({ ok: false, reason: "not_ascii" });
    expect(normalizeName("ka​lux")).toEqual({ ok: false, reason: "not_ascii" });
    // Spaces outside ASCII are refused, not trimmed.
    for (const space of ["\u00a0", "\ufeff", "\u3000", "\u2003"]) {
      expect(normalizeName(`${space}bob`)).toEqual({ ok: false, reason: "not_ascii" });
      expect(normalizeName(`bob${space}`)).toEqual({ ok: false, reason: "not_ascii" });
    }
  });

  it("refuses empty and blank input and non-strings", () => {
    expect(normalizeName("")).toEqual({ ok: false, reason: "empty" });
    expect(normalizeName("   ")).toEqual({ ok: false, reason: "empty" });
    expect(normalizeName("\r\n bob \t")).toEqual({ ok: true, value: "bob" });
    expect(normalizeName(42)).toEqual({ ok: false, reason: "empty" });
  });

  it("then applies the same rule", () => {
    expect(normalizeName("A--B")).toEqual({ ok: false, reason: "double_hyphen" });
    expect(normalizeName(" -ab ")).toEqual({ ok: false, reason: "edge_hyphen" });
    expect(normalizeName("ab")).toEqual({ ok: false, reason: "too_short" });
  });

  it("gives only names that parseName accepts", () => {
    const rand = seeded(11);
    const alphabet = "aBzZ09- ";
    for (let i = 0; i < 2000; i++) {
      let s = "";
      for (let j = intBelow(rand, 34); j > 0; j--) s += alphabet[intBelow(rand, alphabet.length)];
      const r = normalizeName(s);
      if (r.ok) expect(parseName(r.value).ok).toBe(true);
    }
  });
});
