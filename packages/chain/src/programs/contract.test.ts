// The bindings against the programs themselves: every function's inputs, every mapping's types,
// every struct's members and the constants are read from each program's Leo source and compared
// with the tables here, so a change on either side fails this file.
import { describe, expect, it } from "vitest";
import { leoFunctions, leoMappings, leoSource, leoStructs } from "../test_support";
import type { FunctionSpec } from "./binding";
import { BODY_MEMBERS, BUSINESS_SLOT_MEMBERS, DEFAULT_OPEN_CAP, FACTS_MEMBERS, JOBS_FUNCTIONS, JOBS_MAPPINGS, MAX_DAYS, MAX_OPEN_CAP, POSTING_KEY_MEMBERS, POSTING_MEMBERS, SETTING_OPEN_CAP, SETTING_POSTING_FEE, STATUS_CLOSED, STATUS_OPEN, STATUS_REMOVED } from "./jobs";
import { LETTERS_FUNCTIONS, LETTER_BYTES, MAX_PAGES, PAGE_BYTES, ZERO_ADDRESS } from "./letters";
import { BLOCKS_PER_DAY, KIND_BUSINESS, KIND_PERSON, NAMES_FUNCTIONS, NAMES_MAPPINGS, RELEASE_HOLD_BLOCKS } from "./names";
import { BODY_BYTES } from "./posting_body";
import { JOBS_PROGRAM, LETTERS_PROGRAM, NAMES_PROGRAM } from "../program_names";

const constant = (text: string, name: string) => new RegExp(`const ${name}: \\w+ = ([^;]+);`).exec(text)?.[1]?.trim();

const SOURCES = { names: leoSource(NAMES_PROGRAM), letters: leoSource(LETTERS_PROGRAM), jobs: leoSource(JOBS_PROGRAM) };

describe("the tables match the programs' source", () => {
  it("names: every function and its inputs, every mapping", () => {
    expect(leoFunctions(SOURCES.names)).toEqual(Object.fromEntries(Object.entries(NAMES_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, v.inputs])));
    expect(leoMappings(SOURCES.names)).toEqual(NAMES_MAPPINGS);
    expect(leoStructs(SOURCES.names)).toEqual({
      NameInfo: [["kind", "u8"], ["field_of_work", "u8"], ["registered_at", "u32"]],
      Release: [["by", "address"], ["height", "u32"]],
    });
  });

  it("letters: every function and its inputs, the two records", () => {
    expect(leoFunctions(SOURCES.letters)).toEqual(Object.fromEntries(Object.entries(LETTERS_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, v.inputs])));
    expect(leoMappings(SOURCES.letters)).toEqual({});
    const s = leoStructs(SOURCES.letters);
    expect(s.Letter).toEqual([["owner", "address"], ["lookup", "[field; 2]"], ["length", "u16"], ["body", "[field; 32]"]]);
    expect(s.Page).toEqual([["owner", "address"], ["lookup", "[field; 2]"], ["page", "u8"], ["pages", "u8"], ["length", "u16"], ["body", "[field; 256]"]]);
  });

  it("jobs: every function and its inputs, every mapping, every struct's members in order", () => {
    expect(leoFunctions(SOURCES.jobs)).toEqual(Object.fromEntries(Object.entries(JOBS_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, v.inputs])));
    expect(leoMappings(SOURCES.jobs)).toEqual(JOBS_MAPPINGS);
    const s = leoStructs(SOURCES.jobs);
    expect(s.Facts!.map(([n]) => n)).toEqual([...FACTS_MEMBERS]);
    expect(s.Posting!.map(([n]) => n)).toEqual([...POSTING_MEMBERS]);
    expect(s.Body!.map(([n]) => n)).toEqual([...BODY_MEMBERS]);
    expect(s.PostingKey!.map(([n]) => n)).toEqual([...POSTING_KEY_MEMBERS]);
    expect(s.BusinessSlot!.map(([n]) => n)).toEqual([...BUSINESS_SLOT_MEMBERS]);
    expect(s.Body).toEqual([["length", "u16"], ["words", "[field; 48]"]]);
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
