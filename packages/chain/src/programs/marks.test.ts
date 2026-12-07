import { MARK_CHECKS, MARK_KNOWN_CHECKS, MAX_MARK_DOMAIN_BYTES, MIN_MARK_DOMAIN_BYTES, markCheckSentences, markLabel } from "@kalux/core";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isAddress } from "../address";
import { type FunctionSpec, inputSpecs } from "../function_table";
import { MARKS_PROGRAM } from "../program_names";
import { buildProgramTable } from "../program_table";
import { ChainError } from "../result";
import { BASE, type Reply, drive, expectConforms, json, leoFunctions, leoMappings, leoSource, leoStructs, seeded, status, testExplorer } from "../test_support";
import { parseValue } from "../value";
import { ZERO_ADDRESS } from "./letters";
import {
  type ChainMark,
  type ChainMarker,
  MARKER_STRUCT,
  MARKER_TRUSTED,
  MARKS_FUNCTIONS,
  MARKS_MAPPINGS,
  MARK_DOMAIN_FIELDS,
  MARK_MAX_DAYS,
  MARK_STRUCT,
  type MarkRequest,
  type MarkStandingInput,
  acceptMarkInputs,
  addMarkerInputs,
  decodeMarkValue,
  decodeMarkerValue,
  dropMarkInputs,
  markInputs,
  markStanding,
  packMarkDomain,
  readMark,
  readMarkByKey,
  readMarkStanding,
  readMarker,
  retireMarkerInputs,
  unmarkInputs,
  unpackMarkDomain,
} from "./marks";
import { BLOCKS_PER_DAY } from "./names";

const ANA = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const BEN = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const CAL = "aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6";
const SOURCE = leoSource(MARKS_PROGRAM);
const STRUCTS = leoStructs(SOURCE);
const README = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "programs", "README.md"), "utf8");
const TABLE = buildProgramTable("testnet", {
  kalux_names_v1: { edition: 0, sha256: "1".repeat(64) },
  kalux_marks_v1: { edition: 0, sha256: "7".repeat(64) },
});
/** "abc"'s key in the names program. */
const ABC_KEY = 347245478966234107304975183624799480131000846743421429385827536751456574004n;
const DOMAIN = "acmeplumbing.com";

const constant = (text: string, name: string) => new RegExp(`const ${name}: \\w+ = ([^;]+);`).exec(text)?.[1]?.trim();

/** A program's section of programs/README.md, up to the next program's. */
function readmeSection(program: string): string {
  const start = README.indexOf(`\n## ${program}\n`);
  const end = README.indexOf("\n## ", start + 1);
  return README.slice(start, end);
}

/** The function table of a README section: each function's inputs as `name: type`. */
function readmeFunctions(section: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const m of section.matchAll(/^\| `(\w+)` \| ([^|]+) \|/gm)) out[m[1]!] ??= [...m[2]!.matchAll(/`(\w+: [^`]+)`/g)].map((i) => i[1]!);
  return out;
}

/** Bytes as 31-byte little-endian fields, written out here apart from the package's packing. */
function handFields(bytes: Uint8Array, count: number): bigint[] {
  const out: bigint[] = [];
  for (let i = 0; i < count; i++) {
    let n = 0n;
    const chunk = bytes.subarray(i * 31, i * 31 + 31);
    for (let j = chunk.length - 1; j >= 0; j--) n = n * 256n + BigInt(chunk[j]!);
    out.push(n);
  }
  return out;
}

const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

describe("the tables match the program's source and its README", () => {
  it("every function and its inputs, the mappings, the structs", () => {
    expect(leoFunctions(SOURCE)).toEqual(Object.fromEntries(Object.entries(MARKS_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, inputSpecs(v)])));
    expect(leoMappings(SOURCE)).toEqual(MARKS_MAPPINGS);
    expect(STRUCTS).toEqual({ Mark: Object.entries(MARK_STRUCT), Marker: Object.entries(MARKER_STRUCT) });
  });

  it("every function in programs/README.md, with the same inputs in the same order", () => {
    const section = readmeSection(MARKS_PROGRAM);
    const fromTable = Object.fromEntries(Object.entries(MARKS_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, inputSpecs(v).map((i) => `${i.name}: ${i.type}`)]));
    expect(readmeFunctions(section)).toEqual(fromTable);
    expect(section).toContain(`mapping marks:   field   => Mark`);
    expect(section).toContain(`mapping markers: address => Marker`);
  });

  it("the constants: check bits, domain sizes, life, NEVER and NOBODY", () => {
    expect(constant(SOURCE, "DOMAIN_FILE")).toBe(`${MARK_CHECKS.DOMAIN_FILE}u8`);
    expect(constant(SOURCE, "DOMAIN_DNS")).toBe(`${MARK_CHECKS.DOMAIN_DNS}u8`);
    expect(constant(SOURCE, "OFFICIAL_DOMAIN")).toBe(`${MARK_CHECKS.OFFICIAL_DOMAIN}u8`);
    // Bit 8 is not in the program, which takes any bit; the README names it with the other three.
    expect(MARK_CHECKS.PUBLIC_REGISTER).toBe(8);
    expect(MARK_KNOWN_CHECKS).toBe(15);
    expect(readmeSection(MARKS_PROGRAM)).toMatch(/The app knows 1 \(.+?\), 2 \(.+?\), 4 \(.+?\)\s+and 8 \(/s);
    expect(constant(SOURCE, "MIN_DOMAIN_BYTES")).toBe(`${MIN_MARK_DOMAIN_BYTES}u16`);
    expect(constant(SOURCE, "MAX_DOMAIN_BYTES")).toBe(`${MAX_MARK_DOMAIN_BYTES}u16`);
    expect(constant(SOURCE, "DOMAIN_FIELDS")).toBe(`${MARK_DOMAIN_FIELDS}u32`);
    expect(constant(SOURCE, "FIELD_BYTES")).toBe("31u16");
    expect(constant(SOURCE, "MAX_DAYS")).toBe(`${MARK_MAX_DAYS}u16`);
    expect(constant(SOURCE, "BLOCKS_PER_DAY")).toBe(`${BLOCKS_PER_DAY.toLocaleString("en-US").replace(/,/g, "_")}u32`);
    expect(constant(SOURCE, "NEVER")).toBe(`${MARKER_TRUSTED}u32`);
    expect(constant(SOURCE, "NOBODY")).toBe(ZERO_ADDRESS);
  });

  it("accept_mark compares exactly the four members the builder sends back", () => {
    for (const member of ["checks", "domain_len", "domain", "evidence"]) expect(SOURCE).toContain(`assert_eq(current.${member}, ${member});`);
    expect(inputSpecs(MARKS_FUNCTIONS.accept_mark).map((i) => i.name)).toEqual(["checks", "domain_len", "domain", "evidence"]);
  });

  it("an end that does not count is read as the program reads it", () => {
    expect(SOURCE).toContain("return m.ended_by == NOBODY || (m.ended_by != m.holder && ender.void_from <= m.ended_at);");
    expect(SOURCE).toContain("markers.get_or_use(current.ended_by, Marker { added_at: 0u32, void_from: NEVER })");
  });

  it("no number that counts: two mappings, heights and bits only", () => {
    expect(Object.keys(MARKS_MAPPINGS)).toEqual(["marks", "markers"]);
  });
});

describe("the domain codec", () => {
  it("packs as the program reads it: 31-byte little-endian fields, nothing past the length", () => {
    const p = packMarkDomain(DOMAIN);
    expect(p).toEqual({ ok: true, value: { length: 16, fields: handFields(ascii(DOMAIN), 9) } });
    const long = `${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.com`;
    expect(long.length).toBe(247);
    const q = packMarkDomain(long);
    expect(q).toEqual({ ok: true, value: { length: 247, fields: handFields(ascii(long), 9) } });
    expect(q.ok && q.value.fields[8]).toBe(0n);
    expect(packMarkDomain(null)).toEqual({ ok: true, value: { length: 0, fields: Array(9).fill(0n) } });
  });

  it("refuses what core does not take as a domain", () => {
    for (const bad of ["ACME.com", "a.b", "acme", "acme..com", "-acme.com", "acme .com", `${"a".repeat(250)}.com`, "", 7 as unknown as string]) expect(packMarkDomain(bad), String(bad)).toEqual({ ok: false, reason: "bad_domain" });
  });

  it("unpacks exactly, and refuses anything packing does not make", () => {
    const random = seeded(3);
    for (let i = 0; i < 30; i++) {
      const label = Array.from({ length: 3 + Math.floor(random() * 50) }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(random() * 36)]).join("");
      const domain = `${label}.org`;
      const p = packMarkDomain(domain);
      expect(p.ok && unpackMarkDomain(p.value.length, p.value.fields)).toEqual({ ok: true, value: domain });
    }
    const fields = handFields(ascii(DOMAIN), 9);
    expect(unpackMarkDomain(0, Array(9).fill(0n))).toEqual({ ok: true, value: null });
    expect(unpackMarkDomain(0, [1n, ...Array(8).fill(0n)])).toEqual({ ok: false, reason: "nonzero_past_length" });
    expect(unpackMarkDomain(15, fields)).toEqual({ ok: false, reason: "nonzero_past_length" });
    expect(unpackMarkDomain(16, [fields[0]!, 1n, ...Array(7).fill(0n)])).toEqual({ ok: false, reason: "nonzero_past_length" });
    expect(unpackMarkDomain(16, [1n << 248n, ...Array(8).fill(0n)])).toEqual({ ok: false, reason: "bad_domain_packing" });
    expect(unpackMarkDomain(16, fields.slice(0, 8))).toEqual({ ok: false, reason: "bad_domain_length" });
    expect(unpackMarkDomain(280, fields)).toEqual({ ok: false, reason: "bad_domain_length" });
    expect(unpackMarkDomain(5, handFields(Uint8Array.of(0x61, 0x62, 0xc3, 0xa9, 0x2e), 9))).toEqual({ ok: false, reason: "not_ascii" });
    expect(unpackMarkDomain(5, handFields(Uint8Array.of(0x61, 0x62, 0, 0x63, 0x2e), 9))).toEqual({ ok: false, reason: "not_ascii" });
  });
});

const EVIDENCE = 123_456_789n;
const REQUEST: MarkRequest = { name: "abc", account: ANA, marker: BEN, checks: 1, domain: DOMAIN, evidence: EVIDENCE, days: 365 };

describe("input builders", () => {
  it("mark: the key from the name, never typed in, and every input of its type", () => {
    const m = markInputs(REQUEST);
    const fields = handFields(ascii(DOMAIN), 9).map((f) => `${f}field`);
    expect(m).toEqual({ ok: true, value: { program: "kalux_marks_v1", function: "mark", inputs: [`${ABC_KEY}field`, ANA, "1u8", "16u16", `[${fields.join(", ")}]`, `${EVIDENCE}field`, "365u16"] } });
    if (m.ok) expectConforms(MARKS_FUNCTIONS.mark, m.value.inputs, STRUCTS);
    const register = markInputs({ ...REQUEST, checks: 8, domain: null, days: 1 });
    expect(register.ok && register.value.inputs.slice(2)).toEqual(["8u8", "0u16", `[${Array(9).fill("0field").join(", ")}]`, `${EVIDENCE}field`, "1u16"]);
    // Unknown bits pass, as on chain.
    expect(markInputs({ ...REQUEST, checks: 1 | 16 }).ok).toBe(true);
    expect(markInputs({ ...REQUEST, checks: 1 | 4, days: MARK_MAX_DAYS }).ok).toBe(true);
  });

  it("mark refuses everything the program's circuit refuses", () => {
    const cases: [Partial<MarkRequest>, string][] = [
      [{ name: "Abc" }, "bad_name"],
      [{ name: "a" }, "bad_name"],
      [{ account: "aleo1xyz" }, "bad_address"],
      [{ account: ZERO_ADDRESS }, "zero_address"],
      [{ marker: "nope" }, "bad_address"],
      [{ marker: ZERO_ADDRESS }, "zero_address"],
      [{ account: BEN }, "own_account"],
      [{ checks: 0 }, "bad_checks"],
      [{ checks: 256 }, "bad_checks"],
      [{ checks: 4, domain: null }, "bad_checks"],
      [{ checks: 1, domain: null }, "bad_checks"],
      [{ checks: 8 }, "bad_checks"],
      [{ domain: "ACME.COM" }, "bad_domain"],
      [{ evidence: 0n }, "bad_evidence"],
      [{ evidence: -1n }, "bad_evidence"],
      [{ evidence: 8444461749428370424248824938781546531375899335154063827935233455917409239041n }, "bad_evidence"],
      [{ days: 0 }, "bad_days"],
      [{ days: 401 }, "bad_days"],
      [{ days: 1.5 }, "bad_days"],
    ];
    for (const [change, reason] of cases) expect(markInputs({ ...REQUEST, ...change }), `${JSON.stringify(change, (_, v) => (typeof v === "bigint" ? String(v) : v))}`).toEqual({ ok: false, reason });
  });

  it("the admin's two, unmark, and drop_mark", () => {
    const add = addMarkerInputs(BEN);
    expect(add).toEqual({ ok: true, value: { program: "kalux_marks_v1", function: "add_marker", inputs: [BEN] } });
    if (add.ok) expectConforms(MARKS_FUNCTIONS.add_marker, add.value.inputs, STRUCTS);
    expect(addMarkerInputs(ZERO_ADDRESS)).toEqual({ ok: false, reason: "zero_address" });
    expect(addMarkerInputs("x")).toEqual({ ok: false, reason: "bad_address" });
    const retire = retireMarkerInputs(BEN, 900);
    expect(retire).toEqual({ ok: true, value: { program: "kalux_marks_v1", function: "retire_marker", inputs: [BEN, "900u32"] } });
    if (retire.ok) expectConforms(MARKS_FUNCTIONS.retire_marker, retire.value.inputs, STRUCTS);
    expect(retireMarkerInputs(BEN, MARKER_TRUSTED - 1).ok).toBe(true);
    for (const bad of [MARKER_TRUSTED, -1, 1.5]) expect(retireMarkerInputs(BEN, bad)).toEqual({ ok: false, reason: "bad_void_from" });
    expect(retireMarkerInputs("x", 1)).toEqual({ ok: false, reason: "bad_address" });
    expect(retireMarkerInputs(ZERO_ADDRESS, 1)).toEqual({ ok: false, reason: "zero_address" });
    for (const u of [unmarkInputs("abc"), unmarkInputs(ABC_KEY)]) {
      expect(u).toEqual({ ok: true, value: { program: "kalux_marks_v1", function: "unmark", inputs: [`${ABC_KEY}field`] } });
      if (u.ok) expectConforms(MARKS_FUNCTIONS.unmark, u.value.inputs, STRUCTS);
    }
    expect(unmarkInputs("ABC")).toEqual({ ok: false, reason: "bad_name" });
    expect(unmarkInputs(0n)).toEqual({ ok: false, reason: "bad_key" });
    expect(unmarkInputs(1n << 248n)).toEqual({ ok: false, reason: "bad_key" });
    expect(dropMarkInputs()).toEqual({ program: "kalux_marks_v1", function: "drop_mark", inputs: [] });
  });

  it("accept_mark sends back the stored mark's four members, the fields as stored", () => {
    // A field set past 2^248 inside the length: the program stores it, so the accept must send it as is.
    const stored = { ...PENDING, domainFields: [(1n << 250n) + 5n, ...Array(8).fill(0n)] };
    const a = acceptMarkInputs(stored);
    expect(a).toEqual({ ok: true, value: { program: "kalux_marks_v1", function: "accept_mark", inputs: ["1u8", "16u16", `[${[(1n << 250n) + 5n, ...Array(8).fill(0n)].map((f) => `${f}field`).join(", ")}]`, `${EVIDENCE}field`] } });
    if (a.ok) expectConforms(MARKS_FUNCTIONS.accept_mark, a.value.inputs, STRUCTS);
    const ok = acceptMarkInputs(PENDING);
    expect(ok.ok && ok.value.inputs[2]).toBe(`[${handFields(ascii(DOMAIN), 9).map((f) => `${f}field`).join(", ")}]`);
    for (const bad of [null, { ...PENDING, checks: 0 }, { ...PENDING, domainFields: PENDING.domainFields.slice(1) }, { ...PENDING, evidence: 0n }, { ...PENDING, domainLength: 70_000 }, { ...PENDING, acceptedAt: -1 }, { ...PENDING, endedBy: 5 }]) expect(acceptMarkInputs(bad as ChainMark)).toEqual({ ok: false, reason: "bad_mark" });
  });

  it("accept_mark refuses a mark the program would refuse as already accepted or ended", () => {
    // main.leo accept_mark: assert_eq(current.accepted_at, 0u32) and assert_eq(current.ended_by, NOBODY), whoever ended it.
    expect(acceptMarkInputs(MARK)).toEqual({ ok: false, reason: "not_acceptable" });
    for (const endedBy of [ANA, BEN]) expect(acceptMarkInputs({ ...PENDING, endedAt: MARKED + 10, endedBy })).toEqual({ ok: false, reason: "not_acceptable" });
    expect(SOURCE).toMatch(/assert_eq\(current\.accepted_at, 0u32\);\s*assert_eq\(current\.ended_by, NOBODY\);/);
  });
});

const MARKED = 1_000;
const MARK: ChainMark = {
  holder: ANA,
  by: BEN,
  checks: 1,
  domainLength: 16,
  domainFields: handFields(ascii(DOMAIN), 9),
  evidence: EVIDENCE,
  markedAt: MARKED,
  expiresAt: MARKED + 30 * BLOCKS_PER_DAY,
  acceptedAt: 1_100,
  endedAt: 0,
  endedBy: null,
};
/** The same mark before the holder accepts it. */
const PENDING: ChainMark = { ...MARK, acceptedAt: 0 };

/** A Mark value as the explorer returns one. */
function markText(m: ChainMark, extra = ""): string {
  return `{\n  holder: ${m.holder},\n  by: ${m.by},\n  checks: ${m.checks}u8,\n  domain_len: ${m.domainLength}u16,\n  domain: [\n    ${m.domainFields.map((f) => `${f}field`).join(",\n    ")}\n  ],\n  evidence: ${m.evidence}field,\n  marked_at: ${m.markedAt}u32,\n  expires_at: ${m.expiresAt}u32,\n  accepted_at: ${m.acceptedAt}u32,\n  ended_at: ${m.endedAt}u32,\n  ended_by: ${m.endedBy ?? ZERO_ADDRESS}${extra}\n}`;
}

const decode = (m: ChainMark, extra = "") => {
  const v = parseValue(markText(m, extra));
  if (!v.ok) throw new Error("does not parse");
  return decodeMarkValue(v.value);
};

describe("decoding a mark", () => {
  it("every member, strictly", () => {
    expect(isAddress(CAL)).toBe(true);
    expect(decode(MARK)).toEqual({ ok: true, value: MARK });
    const ended = { ...MARK, endedAt: 5_000, endedBy: CAL };
    expect(decode(ended)).toEqual({ ok: true, value: ended });
    const register = { ...MARK, checks: 8, domainLength: 0, domainFields: Array(9).fill(0n) };
    expect(decode(register)).toEqual({ ok: true, value: register });
    // An unknown bit decodes: the program takes it. markStanding hides it.
    expect(decode({ ...MARK, checks: 1 | 32 }).ok).toBe(true);
    // Ended after expiry: the program lets either end an expired mark.
    expect(decode({ ...MARK, endedAt: MARK.expiresAt + 5, endedBy: ANA }).ok).toBe(true);
    // Ended before it was accepted.
    expect(decode({ ...MARK, acceptedAt: 0, endedAt: MARKED, endedBy: BEN }).ok).toBe(true);
  });

  it("refuses anything the program could not have written", () => {
    const cases: [Partial<ChainMark>, string][] = [
      [{ holder: ZERO_ADDRESS }, "bad_accounts"],
      [{ by: ZERO_ADDRESS }, "bad_accounts"],
      [{ by: ANA }, "bad_accounts"],
      [{ checks: 0 }, "bad_checks"],
      [{ checks: 4 }, "bad_checks"],
      [{ checks: 8 }, "bad_checks"],
      [{ checks: 1, domainLength: 0, domainFields: Array(9).fill(0n) }, "bad_checks"],
      [{ domainLength: 3 }, "bad_domain_length"],
      [{ domainLength: 254 }, "bad_domain_length"],
      [{ domainFields: [...handFields(ascii(DOMAIN), 1), 7n, ...Array(7).fill(0n)] }, "bad_domain_length"],
      [{ evidence: 0n }, "bad_evidence"],
      [{ expiresAt: MARKED }, "bad_heights"],
      [{ expiresAt: MARKED + BLOCKS_PER_DAY + 1 }, "bad_heights"],
      [{ expiresAt: MARKED + 401 * BLOCKS_PER_DAY }, "bad_heights"],
      [{ acceptedAt: MARKED - 1 }, "bad_heights"],
      [{ acceptedAt: MARK.expiresAt }, "bad_heights"],
      [{ endedAt: 5 }, "bad_heights"],
      [{ endedAt: MARKED - 1, endedBy: BEN }, "bad_heights"],
      [{ endedAt: 1_099, endedBy: BEN }, "bad_heights"],
    ];
    for (const [change, reason] of cases) expect(decode({ ...MARK, ...change }), JSON.stringify(Object.keys(change))).toEqual({ ok: false, reason });
    expect(decode(MARK, ",\n  extra: 1u8").ok).toBe(false);
    const wrong = parseValue(markText(MARK).replace("checks: 1u8", "checks: 1u16"));
    expect(wrong.ok && decodeMarkValue(wrong.value)).toEqual({ ok: false, reason: "wrong_type" });
  });

  it("a marker's entry", () => {
    const v = parseValue("{ added_at: 10u32, void_from: 4294967295u32 }");
    expect(v.ok && decodeMarkerValue(v.value)).toEqual({ ok: true, value: { addedAt: 10, voidFrom: MARKER_TRUSTED } });
    const w = parseValue("{ added_at: 10u32 }");
    expect(w.ok && decodeMarkerValue(w.value).ok).toBe(false);
  });
});

const TRUSTED: ChainMarker = { account: BEN, addedAt: 10, voidFrom: MARKER_TRUSTED };
const BASE_INPUT: MarkStandingInput = { mark: MARK, name: { owner: ANA, kind: "business" }, marker: TRUSTED, ender: undefined, height: 5_000, shown: ANA };

describe("markStanding: the six rules, in order", () => {
  const standing = (change: Partial<MarkStandingInput>, mark: Partial<ChainMark> = {}) => markStanding({ ...BASE_INPUT, ...change, mark: change.mark === null ? null : { ...MARK, ...mark } });

  it("shows an accepted, standing mark with core's words", () => {
    expect(standing({})).toEqual({ shown: true, mark: MARK, domain: DOMAIN, sentences: markCheckSentences(1, DOMAIN), label: { line: `Domain checked: ${DOMAIN}`, second: null }, endIgnored: false });
    expect(standing({}, { checks: 1 | 2 | 4 })).toMatchObject({ shown: true, label: markLabel(7, DOMAIN), sentences: markCheckSentences(7, DOMAIN) });
    const seven = standing({}, { checks: 7 });
    expect(seven.shown && seven.sentences).toHaveLength(3);
    expect(standing({}, { checks: 8, domainLength: 0, domainFields: Array(9).fill(0n) })).toMatchObject({ shown: true, domain: null, label: { line: "Found in a business register", second: null } });
  });

  it("rule 1: no mark, or not accepted", () => {
    expect(standing({ mark: null })).toEqual({ shown: false, rule: 1, reason: "no_mark" });
    expect(standing({}, { acceptedAt: 0 })).toEqual({ shown: false, rule: 1, reason: "not_accepted" });
    // Rule 1 comes first: an unaccepted mark that also expired says not accepted.
    expect(standing({ height: MARK.expiresAt + 10 }, { acceptedAt: 0 })).toEqual({ shown: false, rule: 1, reason: "not_accepted" });
  });

  it("rule 2: ended, or expired at expires_at exactly", () => {
    expect(standing({}, { endedAt: 2_000, endedBy: ANA })).toEqual({ shown: false, rule: 2, reason: "ended", endedBy: "holder" });
    expect(standing({ ender: TRUSTED }, { endedAt: 2_000, endedBy: BEN })).toEqual({ shown: false, rule: 2, reason: "ended", endedBy: "marker" });
    expect(standing({ height: MARK.expiresAt - 1 })).toMatchObject({ shown: true });
    expect(standing({ height: MARK.expiresAt })).toEqual({ shown: false, rule: 2, reason: "expired" });
  });

  it("rule 3: the shown account, the holder and the name's owner are one, and the name a business's", () => {
    expect(standing({ shown: BEN })).toEqual({ shown: false, rule: 3, reason: "not_the_holder" });
    expect(standing({ name: { owner: CAL, kind: "business" } })).toEqual({ shown: false, rule: 3, reason: "name_not_held" });
    expect(standing({ name: { owner: null, kind: null } })).toEqual({ shown: false, rule: 3, reason: "name_not_held" });
    expect(standing({ name: { owner: ANA, kind: "person" } })).toEqual({ shown: false, rule: 3, reason: "not_a_business" });
    expect(standing({ name: { owner: ANA, kind: null } })).toEqual({ shown: false, rule: 3, reason: "not_a_business" });
  });

  it("rule 4: the marker trusted at marked_at", () => {
    expect(standing({ marker: undefined })).toEqual({ shown: false, rule: 4, reason: "marker_not_read" });
    expect(standing({ marker: { ...TRUSTED, account: CAL } })).toEqual({ shown: false, rule: 4, reason: "marker_not_read" });
    expect(standing({ marker: null })).toEqual({ shown: false, rule: 4, reason: "marker_unknown" });
    expect(standing({ marker: { ...TRUSTED, voidFrom: MARKED } })).toEqual({ shown: false, rule: 4, reason: "marker_void" });
    expect(standing({ marker: { ...TRUSTED, voidFrom: 3 } })).toEqual({ shown: false, rule: 4, reason: "marker_void" });
    // Retired later than the mark: the mark still shows.
    expect(standing({ marker: { ...TRUSTED, voidFrom: MARKED + 1 } })).toMatchObject({ shown: true });
  });

  it("rule 5: every bit known, the domain exactly as packed and one core would show", () => {
    expect(standing({}, { checks: 1 | 16 })).toEqual({ shown: false, rule: 5, reason: "unknown_check" });
    expect(standing({}, { checks: 1 | 128 })).toEqual({ shown: false, rule: 5, reason: "unknown_check" });
    const upper = "ACMEPLUMBING.COM";
    expect(standing({}, { domainFields: handFields(ascii(upper), 9) })).toEqual({ shown: false, rule: 5, reason: "bad_domain" });
    expect(standing({}, { domainFields: [(1n << 248n) + 1n, ...Array(8).fill(0n)] })).toEqual({ shown: false, rule: 5, reason: "bad_domain" });
    expect(standing({}, { domainFields: handFields(Uint8Array.of(...ascii("acmeplumbing.co"), 0xff), 9) })).toEqual({ shown: false, rule: 5, reason: "bad_domain" });
    expect(standing({}, { domainLength: 4, domainFields: handFields(ascii("acme"), 9) })).toEqual({ shown: false, rule: 5, reason: "bad_domain" });
  });

  it("rule 6: an end by a marker voided at or before it is ignored; the holder's end always counts", () => {
    const ended = { endedAt: 2_000, endedBy: CAL };
    expect(standing({ ender: undefined }, ended)).toEqual({ shown: false, rule: 6, reason: "ender_not_read" });
    expect(standing({ ender: TRUSTED }, ended)).toEqual({ shown: false, rule: 6, reason: "ender_not_read" });
    expect(standing({ ender: { account: CAL, addedAt: 5, voidFrom: MARKER_TRUSTED } }, ended)).toEqual({ shown: false, rule: 2, reason: "ended", endedBy: "marker" });
    expect(standing({ ender: { account: CAL, addedAt: 5, voidFrom: 2_001 } }, ended)).toEqual({ shown: false, rule: 2, reason: "ended", endedBy: "marker" });
    // Not in markers: counts, as the program's get_or_use with NEVER reads it.
    expect(standing({ ender: null }, ended)).toEqual({ shown: false, rule: 2, reason: "ended", endedBy: "marker" });
    expect(standing({ ender: { account: CAL, addedAt: 5, voidFrom: 2_000 } }, ended)).toMatchObject({ shown: true, endIgnored: true });
    expect(standing({ ender: { account: CAL, addedAt: 5, voidFrom: 1_500 } }, ended)).toMatchObject({ shown: true, endIgnored: true });
    // The marker that made it, voided after the mark and at or before its own end: the end is ignored, the mark stands.
    expect(standing({ marker: { ...TRUSTED, voidFrom: 2_000 }, ender: { ...TRUSTED, voidFrom: 2_000 } }, { endedAt: 2_000, endedBy: BEN })).toMatchObject({ shown: true, endIgnored: true });
    // The holder's end counts whatever the entries say.
    expect(standing({ ender: { account: ANA, addedAt: 5, voidFrom: 0 } }, { endedAt: 2_000, endedBy: ANA })).toEqual({ shown: false, rule: 2, reason: "ended", endedBy: "holder" });
    // An ignored end still leaves the other rules to apply.
    expect(standing({ ender: { account: CAL, addedAt: 5, voidFrom: 2_000 }, height: MARK.expiresAt }, ended)).toEqual({ shown: false, rule: 2, reason: "expired" });
  });

  it("throws only for a height that is not a block height", () => {
    for (const height of [-1, 1.5, 2 ** 32, Number.NaN]) expect(() => standing({ height })).toThrow(ChainError);
  });
});

const MARKS = `${BASE}/program/kalux_marks_v1.aleo/mapping/`;
const NAMES = `${BASE}/program/kalux_names_v1.aleo/mapping/`;

function chain(values: Record<string, Reply>, height = 5_000) {
  return testExplorer((url) => {
    if (url === `${BASE}/block/height/latest`) return [json(height)];
    for (const base of [MARKS, NAMES]) {
      if (url.startsWith(base)) {
        const [mapping, key] = url.slice(base.length).split("/");
        return [values[`${base === NAMES ? "names:" : ""}${mapping}/${decodeURIComponent(key!)}`] ?? json(null)];
      }
    }
    return [status(404)];
  });
}

const info = (kind: number, field: number) => json(`{\n  kind: ${kind}u8,\n  field_of_work: ${field}u8,\n  registered_at: 20u32\n}`);
const markerValue = (voidFrom = MARKER_TRUSTED) => json(`{ added_at: 10u32, void_from: ${voidFrom}u32 }`);
const HELD: Record<string, Reply> = {
  [`marks/${ABC_KEY}field`]: json(markText(MARK)),
  [`names:owner_of/${ABC_KEY}field`]: json(ANA),
  [`names:info/${ABC_KEY}field`]: info(1, 4),
  [`markers/${BEN}`]: markerValue(),
};

describe("reading marks and markers", () => {
  it("a mark by name or by key, null when none", async () => {
    const { explorer, vc } = chain(HELD);
    expect(await drive(readMark({ explorer, table: TABLE }, "abc"), vc)).toEqual({ ok: true, value: MARK });
    expect(await drive(readMarkByKey({ explorer, table: TABLE }, ABC_KEY), vc)).toEqual({ ok: true, value: MARK });
    const empty = chain({});
    expect(await drive(readMark({ explorer: empty.explorer, table: TABLE }, "abc"), empty.vc)).toEqual({ ok: true, value: null });
    expect(await drive(readMark({ explorer: empty.explorer, table: TABLE }, "ABC"), empty.vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_name" });
    expect(await drive(readMarkByKey({ explorer: empty.explorer, table: TABLE }, 0n), empty.vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_key" });
    const broken = chain({ [`marks/${ABC_KEY}field`]: json(markText({ ...MARK, evidence: 0n })) });
    expect(await drive(readMark({ explorer: broken.explorer, table: TABLE }, "abc"), broken.vc)).toMatchObject({ ok: false, reason: "bad_value" });
    expect(await drive(readMark({ explorer: empty.explorer, table: buildProgramTable("testnet", {}) }, "abc"), empty.vc)).toEqual({ ok: false, reason: "not_deployed", program: "kalux_marks_v1" });
  });

  it("a marker, with its account; null when never added", async () => {
    const { explorer, vc } = chain(HELD);
    expect(await drive(readMarker({ explorer, table: TABLE }, BEN), vc)).toEqual({ ok: true, value: TRUSTED });
    expect(await drive(readMarker({ explorer, table: TABLE }, CAL), vc)).toEqual({ ok: true, value: null });
    expect(await drive(readMarker({ explorer, table: TABLE }, "x"), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
  });
});

describe("readMarkStanding", () => {
  const judge = async (values: Record<string, Reply>, shown = ANA, nameOrKey: string | bigint = "abc", options: { height?: number } = {}) => {
    const { explorer, vc, net } = chain(values);
    const r = await drive(readMarkStanding({ explorer, table: TABLE }, nameOrKey, shown, options), vc);
    return { r, urls: net.calls.map((c) => c.url) };
  };

  it("reads the mark, the name, the marker and the height, and judges", async () => {
    const { r, urls } = await judge(HELD);
    expect(r).toMatchObject({ ok: true, value: { shown: true, domain: DOMAIN, endIgnored: false } });
    expect(urls.some((u) => u.endsWith("/block/height/latest"))).toBe(true);
    expect((await judge(HELD, ANA, ABC_KEY)).r).toMatchObject({ ok: true, value: { shown: true } });
    expect((await judge(HELD, BEN)).r).toEqual({ ok: true, value: { shown: false, rule: 3, reason: "not_the_holder" } });
    expect((await judge({ ...HELD, [`names:info/${ABC_KEY}field`]: info(2, 0) })).r).toEqual({ ok: true, value: { shown: false, rule: 3, reason: "not_a_business" } });
    expect((await judge({ ...HELD, [`markers/${BEN}`]: json(null) })).r).toEqual({ ok: true, value: { shown: false, rule: 4, reason: "marker_unknown" } });
    expect((await judge(HELD, ANA, "abc", { height: MARK.expiresAt })).r).toEqual({ ok: true, value: { shown: false, rule: 2, reason: "expired" } });
  });

  it("no mark: no further read", async () => {
    const { r, urls } = await judge({});
    expect(r).toEqual({ ok: true, value: { shown: false, rule: 1, reason: "no_mark" } });
    expect(urls.filter((u) => u.includes("/mapping/"))).toHaveLength(1);
  });

  it("reads the ender only when someone other than the holder ended it", async () => {
    const byCal = { ...HELD, [`marks/${ABC_KEY}field`]: json(markText({ ...MARK, endedAt: 2_000, endedBy: CAL })) };
    expect((await judge(byCal)).r).toEqual({ ok: true, value: { shown: false, rule: 2, reason: "ended", endedBy: "marker" } });
    expect((await judge({ ...byCal, [`markers/${CAL}`]: markerValue(2_000) })).r).toMatchObject({ ok: true, value: { shown: true, endIgnored: true } });
    const byHolder = { ...HELD, [`marks/${ABC_KEY}field`]: json(markText({ ...MARK, endedAt: 2_000, endedBy: ANA })) };
    const h = await judge(byHolder);
    expect(h.r).toEqual({ ok: true, value: { shown: false, rule: 2, reason: "ended", endedBy: "holder" } });
    expect(h.urls.some((u) => u.includes(`/markers/${ANA}`))).toBe(false);
  });

  it("any read that fails fails the answer; never a mark on a guess", async () => {
    for (const failing of [`marks/${ABC_KEY}field`, `names:owner_of/${ABC_KEY}field`, `names:info/${ABC_KEY}field`, `markers/${BEN}`]) {
      const { r } = await judge({ ...HELD, [failing]: status(403) });
      expect(r.ok, failing).toBe(false);
    }
    const { r } = await judge({ ...HELD, [`names:info/${ABC_KEY}field`]: json("{ kind: 9u8 }") });
    expect(r).toMatchObject({ ok: false, reason: "bad_value" });
  });

  it("refuses bad input", async () => {
    expect((await judge(HELD, "x")).r).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
    expect((await judge(HELD, ANA, "ABC")).r).toEqual({ ok: false, reason: "bad_input", problem: "bad_name" });
    expect((await judge(HELD, ANA, 0n)).r).toEqual({ ok: false, reason: "bad_input", problem: "bad_key" });
    expect((await judge(HELD, ANA, "abc", { height: -1 })).r).toMatchObject({ ok: false, reason: "bad_value" });
  });
});
