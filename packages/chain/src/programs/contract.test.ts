// The bindings against the programs themselves: every function's inputs, every mapping's types,
// every struct's members and the constants are read from each program's Leo source and compared
// with the tables here, so a change on either side fails this file.
import { describe, expect, it } from "vitest";
import { leoFunctions, leoMappings, leoSource, leoStructs } from "../test_support";
import type { FunctionSpec } from "./binding";
import { FIELDS_OF_WORK, JOB_KINDS, PAY_TYPES, PLACE_TYPES } from "@kalux/core";
import {
  BODY_STRUCT,
  BUSINESS_SLOT_STRUCT,
  DEFAULT_OPEN_CAP,
  FACTS_STRUCT,
  JOBS_FUNCTIONS,
  JOBS_MAPPINGS,
  MAX_DAYS,
  MAX_OPEN_CAP,
  PAY_CODES,
  POSTING_KEY_STRUCT,
  POSTING_STRUCT,
  SETTING_OPEN_CAP,
  SETTING_POSTING_FEE,
  STATUS_CLOSED,
  STATUS_OPEN,
  STATUS_REMOVED,
} from "./jobs";
import { LETTERS_FUNCTIONS, LETTER_BYTES, LETTER_FIELDS, LETTER_RECORD, MAX_PAGES, PAGE_BYTES, PAGE_FIELDS, PAGE_RECORD, ZERO_ADDRESS } from "./letters";
import { BLOCKS_PER_DAY, KIND_BUSINESS, KIND_PERSON, NAME_INFO_STRUCT, NAMES_FUNCTIONS, NAMES_MAPPINGS, RELEASE_HOLD_BLOCKS, RELEASE_STRUCT } from "./names";
import { BODY_BYTES } from "./posting_body";
import { JOBS_PROGRAM, LETTERS_PROGRAM, NAMES_PROGRAM } from "../program_names";

const constant = (text: string, name: string) => new RegExp(`const ${name}: \\w+ = ([^;]+);`).exec(text)?.[1]?.trim();

const SOURCES = { names: leoSource(NAMES_PROGRAM), letters: leoSource(LETTERS_PROGRAM), jobs: leoSource(JOBS_PROGRAM) };

/** A struct table as the [name, type] pairs `leoStructs` reads from the source. */
const pairs = (struct: object) => Object.entries(struct);

/** The codes a member's comment in a struct of the source lists: `// 1 full-time, 2 part-time, ...` as [[1, "full-time"], ...]. */
function commentCodes(text: string, struct: string, member: string): [number, string][] {
  const body = new RegExp(`struct ${struct} \\{([^}]*)\\}`).exec(text)?.[1] ?? "";
  const comment = new RegExp(`^\\s*${member}: \\w+,\\s*// (.+)$`, "m").exec(body)?.[1] ?? "";
  return comment.split(",").map((part) => {
    const m = /^\s*(\d+) (.+?)\s*$/.exec(part);
    return m ? [Number(m[1]), m[2]!] : [Number.NaN, part];
  });
}

describe("the tables match the programs' source", () => {
  it("names: every function and its inputs, every mapping", () => {
    expect(leoFunctions(SOURCES.names)).toEqual(Object.fromEntries(Object.entries(NAMES_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, v.inputs])));
    expect(leoMappings(SOURCES.names)).toEqual(NAMES_MAPPINGS);
    expect(leoStructs(SOURCES.names)).toEqual({ NameInfo: pairs(NAME_INFO_STRUCT), Release: pairs(RELEASE_STRUCT) });
  });

  it("letters: every function and its inputs, the two records", () => {
    expect(leoFunctions(SOURCES.letters)).toEqual(Object.fromEntries(Object.entries(LETTERS_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, v.inputs])));
    expect(leoMappings(SOURCES.letters)).toEqual({});
    const s = leoStructs(SOURCES.letters);
    expect(s.Letter).toEqual(pairs(LETTER_RECORD));
    expect(s.Page).toEqual(pairs(PAGE_RECORD));
    expect(pairs(LETTER_RECORD).at(-1)).toEqual(["body", "[field; 32]"]);
    expect(pairs(PAGE_RECORD).at(-1)).toEqual(["body", "[field; 256]"]);
  });

  it("jobs: every function and its inputs, every mapping, every struct's members and their types in order", () => {
    expect(leoFunctions(SOURCES.jobs)).toEqual(Object.fromEntries(Object.entries(JOBS_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, v.inputs])));
    expect(leoMappings(SOURCES.jobs)).toEqual(JOBS_MAPPINGS);
    expect(leoStructs(SOURCES.jobs)).toEqual({
      Facts: pairs(FACTS_STRUCT),
      Posting: pairs(POSTING_STRUCT),
      Body: pairs(BODY_STRUCT),
      PostingKey: pairs(POSTING_KEY_STRUCT),
      BusinessSlot: pairs(BUSINESS_SLOT_STRUCT),
    });
    expect(pairs(BODY_STRUCT)).toEqual([["length", "u16"], ["words", "[field; 48]"]]);
  });

  it("jobs: the codes in Facts mean what core's lists mean", () => {
    const jobs = SOURCES.jobs;
    // Kinds and places: the same codes, and the program's words are core's labels.
    expect(commentCodes(jobs, "Facts", "work_kind")).toEqual(JOB_KINDS.entries.map((e) => [e.code, e.label.toLowerCase()]));
    expect(commentCodes(jobs, "Facts", "place")).toEqual(PLACE_TYPES.entries.map((e) => [e.code, e.label.toLowerCase()]));
    // Pay: the program numbers seven types and core has three; PAY_CODES says which is which.
    expect(commentCodes(jobs, "Facts", "pay_type")).toEqual(PAY_CODES.map((p) => [p.code, p.meaning]));
    const mapped = PAY_CODES.filter((p) => p.core !== null).map((p) => p.core);
    expect([...mapped].sort()).toEqual([...PAY_TYPES.keys].sort());
    // What core's pay types mean, written out, so a change of meaning on core's side fails here too.
    expect(PAY_TYPES.entries.map((e) => [e.key, e.label])).toEqual([
      ["not-stated", "Pay not stated"],
      ["hourly", "Hourly"],
      ["salary", "Salary, a year"],
    ]);
    expect(PAY_CODES.find((p) => p.core === "salary")?.meaning).toBe("a year");
    expect(PAY_CODES.find((p) => p.core === "hourly")?.meaning).toBe("an hour");
    // Fields of work: the program takes 1 to 255; every code of core's list but "none" (0) is in it.
    expect(/field_of_work: u8,\s*\/\/ 1 to 255\b/.test(jobs)).toBe(true);
    expect(FIELDS_OF_WORK.entries.every((e) => e.key === "none" ? e.code === 0 : e.code >= 1 && e.code <= 255)).toBe(true);
  });

  it("the constants", () => {
    const { names, letters, jobs } = SOURCES;
    expect(constant(names, "KIND_BUSINESS")).toBe(`${KIND_BUSINESS}u8`);
    expect(constant(names, "KIND_PERSON")).toBe(`${KIND_PERSON}u8`);
    expect(constant(names, "BLOCKS_PER_DAY")).toBe("28_800u32");
    expect(BLOCKS_PER_DAY).toBe(28_800);
    expect(constant(names, "RELEASE_HOLD_BLOCKS")).toBe("365u32 * BLOCKS_PER_DAY");
    expect(RELEASE_HOLD_BLOCKS).toBe(10_512_000);
    expect(constant(letters, "LETTER_BYTES")).toBe(`${LETTER_BYTES}u16`);
    expect(constant(letters, "PAGE_BYTES")).toBe(`${PAGE_BYTES}u16`);
    expect(constant(letters, "MAX_PAGES")).toBe(`${MAX_PAGES}u8`);
    expect(LETTER_BYTES).toBe(LETTER_FIELDS * 31);
    expect(PAGE_BYTES).toBe(PAGE_FIELDS * 31);
    expect(constant(jobs, "KIND_BUSINESS")).toBe(`${KIND_BUSINESS}u8`);
    expect(new RegExp(`const NOBODY: address = ${ZERO_ADDRESS};`).test(letters)).toBe(true);
    expect(constant(jobs, "OPEN")).toBe(`${STATUS_OPEN}u8`);
    expect(constant(jobs, "CLOSED")).toBe(`${STATUS_CLOSED}u8`);
    expect(constant(jobs, "REMOVED")).toBe(`${STATUS_REMOVED}u8`);
    expect(constant(jobs, "MAX_DAYS")).toBe(`${MAX_DAYS}u8`);
    expect(constant(jobs, "BODY_BYTES")).toBe(`${BODY_BYTES}u16`);
    expect(constant(jobs, "OPEN_CAP")).toBe(`${SETTING_OPEN_CAP}u8`);
    expect(constant(jobs, "POSTING_FEE")).toBe(`${SETTING_POSTING_FEE}u8`);
    expect(constant(jobs, "DEFAULT_OPEN_CAP")).toBe(`${DEFAULT_OPEN_CAP}u64`);
    expect(constant(jobs, "MAX_OPEN_CAP")).toBe(`${MAX_OPEN_CAP}u64`);
    expect(constant(jobs, "BLOCKS_PER_DAY")).toBe("28_800u32");
  });
});
