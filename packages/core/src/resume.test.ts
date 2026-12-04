import { commitFacts, decodeRecord, discloseFacts, encodeRecord, newFactSeed, verifyDisclosure } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import {
  MAX_RESUME_FACTS,
  MAX_RESUME_TEXT_BYTES,
  RESUME_FACT_KINDS,
  RESUME_FACT_KIND_NAMES,
  RESUME_GROUPS,
  type Resume,
  factIndexesFor,
  factsIn,
  groupOf,
  parseResumeFact,
  resumeFactRecords,
  validateResume,
} from "./resume";

const resume = {
  facts: [
    { kind: "headline", fields: { text: "Framing carpenter, ten years." } },
    { kind: "experience", fields: { role: "Lead framer", employer: "Ridge Homes", from: "2019-04", to: "", place: "Boise", summary: "" } },
    { kind: "education", fields: { course: "Carpentry", school: "Valley College", year: "2015" } },
    { kind: "licence", fields: { name: "OSHA 30", issuer: "", expires: "2027-01" } },
    { kind: "skill", fields: { name: "Blueprint reading" } },
    { kind: "language", fields: { name: "Spanish", level: "fluent" } },
    { kind: "availability", fields: { job_kind: "full-time", from: "" } },
    { kind: "contact", fields: { method: "email", value: "sam@example.com" } },
  ],
};

const valid = (): Resume => {
  const r = validateResume(resume);
  if (!r.ok) throw new Error(JSON.stringify(r.problems));
  return r.value;
};

describe("validateResume", () => {
  it("accepts a resume and fills missing optional fields with empty text", () => {
    const r = validateResume({ facts: [{ kind: "experience", fields: { role: " Framer ", employer: "Ridge", from: "2020-01" } }] });
    expect(r).toEqual({ ok: true, value: { facts: [{ kind: "experience", fields: { role: "Framer", employer: "Ridge", place: "", from: "2020-01", to: "", summary: "" } }] } });
    expect(valid().facts).toHaveLength(8);
  });

  it.each<[string, unknown, string, string]>([
    ["not a resume", "text", "facts", "required"],
    ["an unknown kind", { facts: [{ kind: "salary", fields: {} }] }, "facts.0", "not_in_list"],
    ["an unknown field", { facts: [{ kind: "skill", fields: { name: "x", secret: "y" } }] }, "facts.0.secret", "not_in_list"],
    ["a missing required field", { facts: [{ kind: "skill", fields: {} }] }, "facts.0.name", "required"],
    ["a bad month", { facts: [{ kind: "experience", fields: { role: "a", employer: "b", from: "2020-13" } }] }, "facts.0.from", "bad_format"],
    ["a bad year", { facts: [{ kind: "education", fields: { course: "a", school: "b", year: "15" } }] }, "facts.0.year", "bad_format"],
    ["a choice not in its list", { facts: [{ kind: "language", fields: { name: "a", level: "expert" } }] }, "facts.0.level", "not_in_list"],
    ["a value that is not text", { facts: [{ kind: "skill", fields: { name: 5 } }] }, "facts.0.name", "bad_format"],
    ["a skill too long", { facts: [{ kind: "skill", fields: { name: "x".repeat(81) } }] }, "facts.0.name", "too_long"],
    ["the year 0000", { facts: [{ kind: "experience", fields: { role: "a", employer: "b", from: "0000-01" } }] }, "facts.0.from", "out_of_range"],
    ["a year far ahead", { facts: [{ kind: "experience", fields: { role: "a", employer: "b", from: "9999-12" } }] }, "facts.0.from", "out_of_range"],
    ["an education year before 1900", { facts: [{ kind: "education", fields: { course: "a", school: "b", year: "1899" } }] }, "facts.0.year", "out_of_range"],
    ["a job that ends before it starts", { facts: [{ kind: "experience", fields: { role: "a", employer: "b", from: "2020-05", to: "2019-01" } }] }, "facts.0.to", "out_of_range"],
  ])("refuses %s", (_, raw, field, code) => {
    const r = validateResume(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems[0]).toMatchObject({ field, code });
  });

  it("holds the fact count and the total size at the boundary", () => {
    const skills = (n: number, name = "x") => ({ facts: Array.from({ length: n }, () => ({ kind: "skill", fields: { name } })) });
    expect(validateResume(skills(MAX_RESUME_FACTS)).ok).toBe(true);
    const tooMany = validateResume(skills(MAX_RESUME_FACTS + 1));
    expect(!tooMany.ok && tooMany.problems[0]?.code).toBe("too_many");
    // 60 summaries of 200 bytes is exactly the total limit; one byte more is over.
    const blocks = (n: number, extra: number) => ({
      facts: Array.from({ length: n }, (_, i) => ({ kind: "headline", fields: { text: "y".repeat(200 + (i === 0 ? extra : 0)) } })),
    });
    expect(60 * 200).toBe(MAX_RESUME_TEXT_BYTES);
    expect(validateResume(blocks(60, 0)).ok).toBe(true);
    const over = validateResume(blocks(60, 1));
    expect(!over.ok && over.problems[0]?.code).toBe("too_long");
  });
});

describe("dates", () => {
  it("take years 1900 to 2100, and a job may end in the month it starts", () => {
    const job = (from: string, to: string) => validateResume({ facts: [{ kind: "experience", fields: { role: "a", employer: "b", from, to } }] }).ok;
    expect(job("1900-01", "2100-12")).toBe(true);
    expect(job("2020-05", "2020-05")).toBe(true);
    expect(job("2020-05", "")).toBe(true);
    expect(job("1899-12", "")).toBe(false);
    expect(job("2101-01", "")).toBe(false);
  });
  it("from someone else, the order of a job's dates is not checked, but the years are", () => {
    const fact = (from: string, to: string) => parseResumeFact({ kind: "experience", fields: { role: "a", employer: "b", place: "", from, to, summary: "" } }).ok;
    expect(fact("2020-05", "2019-01")).toBe(true);
    expect(fact("0000-01", "")).toBe(false);
  });
});

describe("parseResumeFact", () => {
  it("accepts a fact exactly as validateResume keeps it", () => {
    for (const fact of valid().facts) expect(parseResumeFact(fact)).toEqual({ ok: true, value: fact });
  });
  it.each([
    ["a missing field", { kind: "skill", fields: {} }],
    ["an extra field", { kind: "skill", fields: { name: "a", more: "b" } }],
    ["text not in its kept form", { kind: "skill", fields: { name: " a" } }],
    ["a bad choice", { kind: "language", fields: { name: "a", level: "pro" } }],
    ["a prototype key", JSON.parse('{"kind":"skill","fields":{"name":"a","__proto__":"x"}}')],
    ["not an object", null],
    ["a kind on the prototype", { kind: "toString", fields: {} }],
  ])("refuses %s", (_, raw) => {
    expect(parseResumeFact(raw)).toEqual({ ok: false, reason: "malformed" });
  });
});

describe("groups", () => {
  it("every kind sits in one of the groups, and every group has a kind", () => {
    const used = new Set(RESUME_FACT_KIND_NAMES.map((k) => RESUME_FACT_KINDS[k].group));
    expect([...used].sort()).toEqual([...RESUME_GROUPS].sort());
  });

  it("pick the facts to show and keep the rest", () => {
    const r = valid();
    expect(factIndexesFor(r, ["work", "skills"])).toEqual([1, 4, 5]);
    expect(factIndexesFor(r, [])).toEqual([]);
    expect(factsIn(r, ["contact"]).map((f) => f.kind)).toEqual(["contact"]);
    expect(r.facts.map(groupOf)).toEqual(["summary", "work", "education", "credentials", "skills", "skills", "availability", "contact"]);
  });
});

describe("with the crypto package's selective disclosure", () => {
  it("every fact encodes as a canonical record and back", () => {
    for (const record of resumeFactRecords(valid())) expect(decodeRecord(encodeRecord(record))).toEqual(record);
  });

  it("a person shows two groups; a verifier sees exactly those facts and nothing else", () => {
    const r = valid();
    const records = resumeFactRecords(r);
    const seed = newFactSeed();
    const { root, count } = commitFacts(records, seed);
    expect(count).toBe(8);
    const shown = factIndexesFor(r, ["work", "credentials"]);
    const disclosure = discloseFacts(records, seed, shown);
    const verified = verifyDisclosure(root, disclosure);
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.value.map((f) => f.index)).toEqual(shown);
      expect(verified.value.map((f) => f.record.kind)).toEqual(["experience", "licence"]);
      expect(JSON.stringify(verified.value.map((f) => f.record))).not.toContain("sam@example.com");
    }
  });
});
