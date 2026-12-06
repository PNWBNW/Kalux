// The bindings against the programs themselves: every function's inputs, every mapping's types,
// every struct's members and the constants are read from each program's Leo source and compared
// with the tables here, so a change on either side fails this file.
import { describe, expect, it } from "vitest";
import { leoFunctions, leoMappings, leoSource, leoStructs } from "../test_support";
import { type FunctionSpec, inputSpecs } from "../function_table";
import { CURRENCIES, CURRENCIES_ACCEPTED, FIELDS_OF_WORK, JOB_KINDS, PAY_TYPES, PLACE_TYPES } from "@kalux/core";
import {
  BODY_STRUCT,
  BUSINESS_SLOT_STRUCT,
  DEFAULT_OPEN_CAP,
  FACTS_STRUCT,
  HIRING_ALGS_SEALABLE,
  HIRING_KEM_BYTES,
  HIRING_KEM_STRUCT,
  JOBS_FUNCTIONS,
  JOBS_MAPPINGS,
  MAX_DAYS,
  MAX_OPEN_CAP,
  POSTING_KEY_STRUCT,
  POSTING_STRUCT,
  SETTING_OPEN_CAP,
  SETTING_POSTING_FEE,
  STATUS_CLOSED,
  STATUS_OPEN,
  STATUS_REMOVED,
} from "./jobs";
import { HELLO_BYTES, HELLO_RECORD, LETTERS_FUNCTIONS, LETTER_BYTES, LETTER_FIELDS, LETTER_RECORD, MAX_PAGES, PAGE_BYTES, PAGE_FIELDS, PAGE_RECORD, ZERO_ADDRESS } from "./letters";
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
    expect(leoFunctions(SOURCES.names)).toEqual(Object.fromEntries(Object.entries(NAMES_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, inputSpecs(v)])));
    expect(leoMappings(SOURCES.names)).toEqual(NAMES_MAPPINGS);
    expect(leoStructs(SOURCES.names)).toEqual({ NameInfo: pairs(NAME_INFO_STRUCT), Release: pairs(RELEASE_STRUCT) });
  });

  it("letters: every function and its inputs, the three records", () => {
    expect(leoFunctions(SOURCES.letters)).toEqual(Object.fromEntries(Object.entries(LETTERS_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, inputSpecs(v)])));
    expect(leoMappings(SOURCES.letters)).toEqual({});
    const s = leoStructs(SOURCES.letters);
    expect(s.Letter).toEqual(pairs(LETTER_RECORD));
    expect(s.Page).toEqual(pairs(PAGE_RECORD));
    expect(pairs(LETTER_RECORD).at(-1)).toEqual(["body", "[field; 32]"]);
    expect(pairs(PAGE_RECORD).at(-1)).toEqual(["body", "[field; 256]"]);
    expect(s.Hello).toEqual(pairs(HELLO_RECORD));
    expect(pairs(HELLO_RECORD).slice(0, 2)).toEqual([["owner", "address"], ["from", "address"]]);
    // A hello's capacity is a page's: the program checks its length against PAGE_BYTES.
    expect(HELLO_BYTES).toBe(PAGE_BYTES);
    expect(/fn hello\([^)]*\)[^{]*\{[^}]*length <= PAGE_BYTES/s.test(SOURCES.letters)).toBe(true);
    // `from` is the signer, never an input and never the caller.
    expect(/from: signer/.test(SOURCES.letters) && /let signer: address = std::ctx::signer\(\);/.test(SOURCES.letters)).toBe(true);
  });

  it("jobs: every function and its inputs, every mapping, every struct's members and their types in order", () => {
    expect(leoFunctions(SOURCES.jobs)).toEqual(Object.fromEntries(Object.entries(JOBS_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, inputSpecs(v)])));
    expect(leoMappings(SOURCES.jobs)).toEqual(JOBS_MAPPINGS);
    expect(leoStructs(SOURCES.jobs)).toEqual({
      Facts: pairs(FACTS_STRUCT),
      Posting: pairs(POSTING_STRUCT),
      Body: pairs(BODY_STRUCT),
      PostingKey: pairs(POSTING_KEY_STRUCT),
      BusinessSlot: pairs(BUSINESS_SLOT_STRUCT),
      HiringKem: pairs(HIRING_KEM_STRUCT),
    });
    // The algorithm and length the program accepts are the ones the binding sends.
    expect(constant(SOURCES.jobs, "KEM_ML_KEM_768")).toBe("1u8");
    expect(constant(SOURCES.jobs, "KEM_768_BYTES")).toBe(`${HIRING_KEM_BYTES[1]}u16`);
    expect(constant(SOURCES.jobs, "KEM_ML_KEM_1024")).toBe("2u8");
    expect(constant(SOURCES.jobs, "KEM_1024_BYTES")).toBe(`${HIRING_KEM_BYTES[2]}u16`);
    expect(Object.keys(HIRING_KEM_BYTES)).toEqual(["1", "2"]);
    // Each algorithm at its own length, and nothing else.
    expect(SOURCES.jobs).toMatch(
      /return \(k\.alg == KEM_ML_KEM_768 && k\.length == KEM_768_BYTES\)\s*\|\| \(k\.alg == KEM_ML_KEM_1024 && k\.length == KEM_1024_BYTES\);/,
    );
    // The app seals to ML-KEM-768 only: an accepted algorithm it cannot seal to yet is read and marked.
    expect(HIRING_ALGS_SEALABLE).toEqual([1]);
    expect(pairs(HIRING_KEM_STRUCT).at(-1)).toEqual(["words", "[field; 51]"]);
    expect(pairs(BODY_STRUCT)).toEqual([["length", "u16"], ["words", "[field; 48]"]]);
  });

  it("jobs: the codes in Facts mean what core's lists mean", () => {
    const jobs = SOURCES.jobs;
    // Kinds and places: the same codes, and the program's words are core's labels.
    expect(commentCodes(jobs, "Facts", "work_kind")).toEqual(JOB_KINDS.entries.map((e) => [e.code, e.label.toLowerCase()]));
    expect(commentCodes(jobs, "Facts", "place")).toEqual(PLACE_TYPES.entries.map((e) => [e.code, e.label.toLowerCase()]));
    // Pay: core's list is the program's, code for code and word for word, and nothing more.
    expect(commentCodes(jobs, "Facts", "pay_type")).toEqual(PAY_TYPES.entries.map((e) => [e.code, e.label.toLowerCase()]));
    expect(commentCodes(jobs, "Facts", "pay_type")).toHaveLength(7);
    // The program's rule for amounts, which core's payProblems follows: type 0 has none, any other
    // type needs max >= min and max >= 1, and the type is at most 6.
    // The currency goes with it: none with no pay, US dollars with pay (core's currencyFits).
    expect(jobs).toMatch(
      /f\.pay_type == 0u8\s*\?\s*\(f\.currency == CURRENCY_NONE && f\.pay_min == 0u64 && f\.pay_max == 0u64\)\s*:\s*\(f\.pay_type <= 6u8 && f\.currency == CURRENCY_USD_CENTS && f\.pay_max >= f\.pay_min && f\.pay_max >= 1u64\)/,
    );
    // The currency codes are core's table: 0 none, 1 US dollars, the only one accepted today; 2 USDCx, held.
    expect(constant(jobs, "CURRENCY_NONE")).toBe(`${CURRENCIES.codeOf("none")}u8`);
    expect(constant(jobs, "CURRENCY_USD_CENTS")).toBe(`${CURRENCIES.codeOf("usd")}u8`);
    expect(CURRENCIES_ACCEPTED).toEqual(["usd"]);
    expect(CURRENCIES.codeOf("usdcx")).toBe(2);
    expect(/currency: u8,\s*\/\/ 0 when pay is not shown; 1 US dollars in cents; 2 USDCx \(held\); 3 to 255 held/.test(jobs)).toBe(true);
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
