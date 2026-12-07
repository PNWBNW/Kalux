import { CURRENCIES, FIELDS_OF_WORK } from "@kalux/core";
import { hybridOffer } from "@kalux/crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { mappingPath } from "../explorer_paths";
import { type FunctionSpec, inputSpecs } from "../function_table";
import { OPPORTUNITIES_PROGRAM } from "../program_names";
import { buildProgramTable } from "../program_table";
import { BASE, type Reply, drive, expectConforms, json, leoFunctions, leoMappings, leoSource, leoStructs, seeded, seededBytes, status, testExplorer } from "../test_support";
import { parseValue } from "../value";
import { HIRING_ALGS_SEALABLE, HIRING_KEM_BYTES } from "./jobs";
import { BLOCKS_PER_DAY } from "./names";
import {
  ANY_FIELD,
  DEFAULT_OPPORTUNITY_CAP,
  MAX_OPPORTUNITY_CAP,
  OPPORTUNITIES_FUNCTIONS,
  OPPORTUNITIES_MAPPINGS,
  OPPORTUNITY_BLOCKS_PER_DAY,
  OPPORTUNITY_BODY_BYTES,
  OPPORTUNITY_BODY_FIELDS,
  OPPORTUNITY_BODY_STRUCT,
  OPPORTUNITY_BUSINESS_SLOT_STRUCT,
  OPPORTUNITY_CLOSED,
  OPPORTUNITY_FACTS_STRUCT,
  OPPORTUNITY_FACT_RANGES,
  OPPORTUNITY_FIELD_SLOT_STRUCT,
  OPPORTUNITY_KEY_STRUCT,
  OPPORTUNITY_MAX_DAYS,
  OPPORTUNITY_OPEN,
  OPPORTUNITY_REMOVED,
  OPPORTUNITY_STRUCT,
  type OpportunityFactCodes,
  type OpportunityPost,
  RESPONSE_ALGS_SEALABLE,
  RESPONSE_KEM_BYTES,
  RESPONSE_KEM_FIELDS,
  RESPONSE_KEM_STRUCT,
  SETTING_OPPORTUNITY_CAP,
  SETTING_OPPORTUNITY_FEE,
  closeOpportunityInputs,
  decodeOpportunityValue,
  decodeResponseKemValue,
  isOpportunityField,
  opportunityBusinessSlotText,
  opportunityFactsFit,
  opportunityFieldSlotText,
  opportunityIdBytes,
  opportunityIdFromBytes,
  opportunityKeyText,
  opportunityStatusAt,
  postOpportunityInputs,
  readBusinessOpportunities,
  readFieldOpportunities,
  readOpportunity,
  readOpportunityBoardCount,
  readOpportunityBoardPage,
  readOpportunityOpenCount,
  readOpportunitySettings,
  removeOpportunityInputs,
  responseOfferOf,
  setOpportunityCapInputs,
  setOpportunityFeeInputs,
  updateOpportunityInputs,
} from "./opportunities";

const ANA = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const BEN = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const SOURCE = leoSource(OPPORTUNITIES_PROGRAM);
const STRUCTS = leoStructs(SOURCE);
const README = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "programs", "README.md"), "utf8");
const TABLE = buildProgramTable("testnet", {
  kalux_names_v1: { edition: 0, sha256: "1".repeat(64) },
  kalux_opportunities_v1: { edition: 0, sha256: "8".repeat(64) },
});
/** "abc" as a name field, and its key in the names program. */
const ABC_FIELD = 6513249n;
const ABC_KEY = 347245478966234107304975183624799480131000846743421429385827536751456574004n;
/** P-256's base point G, compressed (FIPS 186-4, D.1.2.3; y is odd). */
const G = Uint8Array.from(Buffer.from("036b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296", "hex"));
/** The hybrid response key: G as its P-256 part, and the ML-KEM-768 key of a fixed seed. */
const OFFER = hybridOffer(G, new Uint8Array(64).fill(9));
const EK = OFFER.subarray(34);
const VALID_UNTIL = 123_456;
const FACTS: OpportunityFactCodes = { kind: 1, direction: 2, place: 3, valueType: 2, currency: 1, valueMin: 2500, valueMax: 3500 };
const NO_VALUE: OpportunityFactCodes = { kind: 5, direction: 1, place: 2, valueType: 0, currency: 0, valueMin: 0, valueMax: 0 };
const BODY = seededBytes(seeded(4), 700);

const constant = (text: string, name: string) => new RegExp(`const ${name}: \\w+ = ([^;]+);`).exec(text)?.[1]?.trim();

/** The codes a member's comment in a struct of the source lists: `// 1 offering, 2 seeking` as [1, 2]. */
function commentCodes(text: string, struct: string, member: string): number[] {
  const body = new RegExp(`struct ${struct} \\{([^}]*)\\}`).exec(text)?.[1] ?? "";
  const comment = new RegExp(`^\\s*${member}: \\w+,\\s*// (.+)$`, "m").exec(body)?.[1] ?? "";
  return comment.split(/[,;]/).map((part) => Number(/^\s*(\d+) /.exec(part)?.[1] ?? Number.NaN));
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Bytes as 31-byte little-endian fields, written out here apart from the package's packing. */
function handFields(bytes: Uint8Array, count: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    let n = 0n;
    const chunk = bytes.subarray(i * 31, i * 31 + 31);
    for (let j = chunk.length - 1; j >= 0; j--) n = n * 256n + BigInt(chunk[j]!);
    out.push(`${n}field`);
  }
  return out;
}

function readmeFunctions(section: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const m of section.matchAll(/^\| `(\w+)` \| ([^|]+) \|/gm)) out[m[1]!] ??= [...m[2]!.matchAll(/`(\w+: [^`]+)`/g)].map((i) => i[1]!);
  return out;
}

const SECTION = (() => {
  const start = README.indexOf(`\n## ${OPPORTUNITIES_PROGRAM}\n`);
  return README.slice(start, README.indexOf("\n## ", start + 1));
})();

describe("the tables match the program's source and its README", () => {
  it("every function and its inputs, the mappings, the structs", () => {
    expect(leoFunctions(SOURCE)).toEqual(Object.fromEntries(Object.entries(OPPORTUNITIES_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, inputSpecs(v)])));
    expect(leoMappings(SOURCE)).toEqual(OPPORTUNITIES_MAPPINGS);
    expect(STRUCTS).toEqual({
      Facts: Object.entries(OPPORTUNITY_FACTS_STRUCT),
      Opportunity: Object.entries(OPPORTUNITY_STRUCT),
      ResponseKem: Object.entries(RESPONSE_KEM_STRUCT),
      Body: Object.entries(OPPORTUNITY_BODY_STRUCT),
      OpportunityKey: Object.entries(OPPORTUNITY_KEY_STRUCT),
      BusinessSlot: Object.entries(OPPORTUNITY_BUSINESS_SLOT_STRUCT),
      FieldSlot: Object.entries(OPPORTUNITY_FIELD_SLOT_STRUCT),
    });
  });

  it("every function in programs/README.md, with the same inputs in the same order", () => {
    const fromTable = Object.fromEntries(Object.entries(OPPORTUNITIES_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, inputSpecs(v).map((i) => `${i.name}: ${i.type}`)]));
    expect(readmeFunctions(SECTION)).toEqual(fromTable);
    for (const [name, spec] of Object.entries(OPPORTUNITIES_MAPPINGS)) expect(SECTION).toMatch(new RegExp(`mapping ${name}:\\s+${spec.key}\\s+=> ${spec.value}\\b`));
  });

  it("the constants: statuses, days, sizes, the response key's algorithms, the settings", () => {
    expect(constant(SOURCE, "OPEN")).toBe(`${OPPORTUNITY_OPEN}u8`);
    expect(constant(SOURCE, "CLOSED")).toBe(`${OPPORTUNITY_CLOSED}u8`);
    expect(constant(SOURCE, "REMOVED")).toBe(`${OPPORTUNITY_REMOVED}u8`);
    expect(constant(SOURCE, "BLOCKS_PER_DAY")).toBe("28_800u32");
    expect(OPPORTUNITY_BLOCKS_PER_DAY).toBe(BLOCKS_PER_DAY);
    expect(constant(SOURCE, "MAX_DAYS")).toBe(`${OPPORTUNITY_MAX_DAYS}u8`);
    expect(constant(SOURCE, "BODY_BYTES")).toBe(`${OPPORTUNITY_BODY_BYTES}u16`);
    expect(OPPORTUNITY_BODY_FIELDS * 31).toBe(OPPORTUNITY_BODY_BYTES);
    expect({ [Number.parseInt(constant(SOURCE, "KEM_ML_KEM_768")!)]: Number.parseInt(constant(SOURCE, "KEM_768_BYTES")!), [Number.parseInt(constant(SOURCE, "KEM_ML_KEM_1024")!)]: Number.parseInt(constant(SOURCE, "KEM_1024_BYTES")!) }).toEqual(RESPONSE_KEM_BYTES);
    expect(RESPONSE_KEM_BYTES).toEqual(HIRING_KEM_BYTES);
    expect(RESPONSE_ALGS_SEALABLE).toEqual(HIRING_ALGS_SEALABLE);
    expect(RESPONSE_KEM_FIELDS * 31).toBeGreaterThanOrEqual(Math.max(...Object.values(RESPONSE_KEM_BYTES)));
    expect(constant(SOURCE, "OPEN_CAP")).toBe(`${SETTING_OPPORTUNITY_CAP}u8`);
    expect(constant(SOURCE, "OPPORTUNITY_FEE")).toBe(`${SETTING_OPPORTUNITY_FEE}u8`);
    expect(constant(SOURCE, "DEFAULT_OPEN_CAP")).toBe(`${DEFAULT_OPPORTUNITY_CAP}u64`);
    expect(constant(SOURCE, "MAX_OPEN_CAP")).toBe(`${MAX_OPPORTUNITY_CAP}u64`);
  });

  it("the facts: the codes each member's comment lists are the ranges the codec takes", () => {
    expect(commentCodes(SOURCE, "Facts", "kind")).toEqual(range(...OPPORTUNITY_FACT_RANGES.kind));
    expect(commentCodes(SOURCE, "Facts", "direction")).toEqual(range(...OPPORTUNITY_FACT_RANGES.direction));
    expect(commentCodes(SOURCE, "Facts", "place")).toEqual(range(...OPPORTUNITY_FACT_RANGES.place));
    expect(commentCodes(SOURCE, "Facts", "value_type")).toEqual(range(...OPPORTUNITY_FACT_RANGES.valueType));
    expect(SOURCE).toContain("let kind_ok: bool = f.kind >= 1u8 && f.kind <= 5u8;");
    expect(SOURCE).toContain("let direction_ok: bool = f.direction >= 1u8 && f.direction <= 2u8;");
    expect(SOURCE).toContain("let place_ok: bool = f.place >= 1u8 && f.place <= 3u8;");
    expect(SOURCE).toContain("f.value_type <= 5u8 && f.currency == CURRENCY_USD");
  });

  it("the currency is core's one table: the program's two codes, and the only one it accepts with a value", () => {
    expect(constant(SOURCE, "CURRENCY_NONE")).toBe(`${CURRENCIES.byKey("none")!.code}u8`);
    expect(constant(SOURCE, "CURRENCY_USD")).toBe(`${CURRENCIES.byKey("usd")!.code}u8`);
    // The codec takes exactly what the program takes: no value with currency 0, a value with currency 1.
    for (const currency of [0, 1, 2, 3, 255]) {
      expect(opportunityFactsFit({ ...NO_VALUE, currency }), `none ${currency}`).toBe(currency === 0);
      expect(opportunityFactsFit({ ...FACTS, currency }), `value ${currency}`).toBe(currency === 1);
    }
    // USDCx has a code in core and the program holds it: a value in it is refused until an upgrade widens the check.
    expect(CURRENCIES.byKey("usdcx")!.code).toBe(2);
  });
});

describe("ids and keys", () => {
  it("ids are 31 bytes read little-endian, from 1 to 2^248 - 1", () => {
    const bytes = Uint8Array.of(2, 1, ...new Uint8Array(29));
    expect(opportunityIdFromBytes(bytes)).toBe(258n);
    expect(opportunityIdBytes(258n)).toEqual(bytes);
    expect(opportunityIdFromBytes(new Uint8Array(31))).toBeNull();
    expect(opportunityIdFromBytes(new Uint8Array(32))).toBeNull();
    expect(opportunityIdBytes(0n)).toBeNull();
    expect(opportunityIdBytes(1n << 248n)).toBeNull();
  });

  it("keys are struct keys in the program's member order", () => {
    expect(opportunityKeyText(ANA, 258n)).toBe(`{poster: ${ANA},id: 258field}`);
    expect(opportunityBusinessSlotText(ANA, 3)).toBe(`{poster: ${ANA},index: 3u32}`);
    expect(opportunityFieldSlotText(0, 0)).toBe("{field_of_work: 0u8,index: 0u32}");
    expect(opportunityFieldSlotText(4, 9)).toBe("{field_of_work: 4u8,index: 9u32}");
    const path = mappingPath("kalux_opportunities_v1.aleo", "field_at", opportunityFieldSlotText(4, 9)!);
    expect(path.ok).toBe(true);
    expect(opportunityKeyText("x", 1n)).toBeNull();
    expect(opportunityFieldSlotText(256, 0)).toBeNull();
    expect(opportunityBusinessSlotText(ANA, -1)).toBeNull();
  });
});

describe("the facts codec", () => {
  it("takes what facts_ok takes, and nothing else", () => {
    expect(opportunityFactsFit(FACTS)).toBe(true);
    expect(opportunityFactsFit(NO_VALUE)).toBe(true);
    expect(opportunityFactsFit({ ...FACTS, valueMin: 0, valueMax: 1 })).toBe(true);
    expect(opportunityFactsFit({ ...FACTS, valueMin: 7, valueMax: 7 })).toBe(true);
    const bad: Partial<OpportunityFactCodes>[] = [
      { kind: 0 },
      { kind: 6 },
      { direction: 0 },
      { direction: 3 },
      { place: 0 },
      { place: 4 },
      { valueType: 6 },
      { valueMin: 3600 },
      { valueMin: 0, valueMax: 0 },
      { valueMax: Number.MAX_SAFE_INTEGER + 1 },
      { valueMin: -1 },
      { kind: 1.5 },
    ];
    for (const change of bad) expect(opportunityFactsFit({ ...FACTS, ...change }), JSON.stringify(change)).toBe(false);
    for (const change of [{ valueMin: 1 }, { valueMax: 1 }, { currency: 1 }]) expect(opportunityFactsFit({ ...NO_VALUE, ...change }), JSON.stringify(change)).toBe(false);
    expect(opportunityFactsFit(null as unknown as OpportunityFactCodes)).toBe(false);
  });

  it("the field of work: 0 or a code of core's list", () => {
    expect(isOpportunityField(ANY_FIELD)).toBe(true);
    for (const f of FIELDS_OF_WORK.entries) expect(isOpportunityField(f.code), f.key).toBe(f.key !== "none" || f.code === 0);
    expect(isOpportunityField(250)).toBe(false);
    expect(isOpportunityField(-1)).toBe(false);
  });
});

const POST: OpportunityPost = { id: 258n, business: "abc", fieldOfWork: 4, facts: FACTS, responseOffer: OFFER, days: 30, body: BODY, validUntil: VALID_UNTIL };
const FACTS_TEXT = "{ kind: 1u8, direction: 2u8, place: 3u8, value_type: 2u8, currency: 1u8, value_min: 2500u64, value_max: 3500u64 }";
const kemInput = () => `{ alg: 1u8, length: 1184u16, words: [${handFields(EK, 51).join(", ")}] }`;
const bodyInput = () => `{ length: ${BODY.length}u16, words: [${handFields(BODY, 48).join(", ")}] }`;

describe("input builders", () => {
  it("post: every input of its type, the key split in two halves as the program packs them", () => {
    const p = postOpportunityInputs(POST);
    expect(p).toEqual({
      ok: true,
      value: {
        program: "kalux_opportunities_v1",
        function: "post",
        inputs: ["258field", `${ABC_FIELD}field`, "4u8", FACTS_TEXT, `[${handFields(G, 2).join(", ")}]`, kemInput(), "30u8", bodyInput(), `${VALID_UNTIL}u32`],
      },
    });
    if (p.ok) expectConforms(OPPORTUNITIES_FUNCTIONS.post, p.value.inputs, STRUCTS);
    const any = postOpportunityInputs({ ...POST, fieldOfWork: 0, facts: NO_VALUE, days: 1, body: Uint8Array.of(7) });
    expect(any.ok && [any.value.inputs[2], any.value.inputs[3], any.value.inputs[6]]).toEqual(["0u8", "{ kind: 5u8, direction: 1u8, place: 2u8, value_type: 0u8, currency: 0u8, value_min: 0u64, value_max: 0u64 }", "1u8"]);
    expect(postOpportunityInputs({ ...POST, body: new Uint8Array(OPPORTUNITY_BODY_BYTES) }).ok).toBe(true);
  });

  it("post refuses everything the program's circuit refuses", () => {
    const cases: [Partial<OpportunityPost>, string][] = [
      [{ id: 0n }, "bad_opportunity_id"],
      [{ id: 1n << 248n }, "bad_opportunity_id"],
      [{ business: "ABC" }, "bad_name"],
      [{ fieldOfWork: 250 }, "bad_field_of_work"],
      [{ facts: { ...FACTS, kind: 6 } }, "bad_facts"],
      [{ facts: { ...FACTS, currency: 2 } }, "bad_facts"],
      [{ responseOffer: OFFER.subarray(0, 100) }, "bad_response_key"],
      [{ responseOffer: Uint8Array.of(2, ...OFFER.subarray(1)) }, "bad_response_key"],
      [{ days: 0 }, "bad_days"],
      [{ days: 31 }, "bad_days"],
      [{ body: new Uint8Array(0) }, "body_too_short"],
      [{ body: new Uint8Array(OPPORTUNITY_BODY_BYTES + 1) }, "body_too_long"],
      [{ body: "x" as unknown as Uint8Array }, "bad_body"],
      [{ validUntil: -1 }, "bad_valid_until"],
      [{ validUntil: 2 ** 32 }, "bad_valid_until"],
    ];
    for (const [change, reason] of cases) expect(postOpportunityInputs({ ...POST, ...change }), JSON.stringify(Object.keys(change))).toEqual({ ok: false, reason });
  });

  it("update, close and the admin's three", () => {
    const u = updateOpportunityInputs({ id: 258n, facts: FACTS, responseOffer: OFFER, days: 7, body: BODY, validUntil: 9 });
    expect(u.ok && u.value.function).toBe("update");
    expect(u.ok && u.value.inputs).toEqual(["258field", FACTS_TEXT, `[${handFields(G, 2).join(", ")}]`, kemInput(), "7u8", bodyInput(), "9u32"]);
    if (u.ok) expectConforms(OPPORTUNITIES_FUNCTIONS.update, u.value.inputs, STRUCTS);
    expect(updateOpportunityInputs({ id: 258n, facts: FACTS, responseOffer: OFFER, days: 31, body: BODY, validUntil: 9 })).toEqual({ ok: false, reason: "bad_days" });
    const c = closeOpportunityInputs(258n, 9);
    expect(c).toEqual({ ok: true, value: { program: "kalux_opportunities_v1", function: "close", inputs: ["258field", "9u32"] } });
    if (c.ok) expectConforms(OPPORTUNITIES_FUNCTIONS.close, c.value.inputs, STRUCTS);
    expect(closeOpportunityInputs(0n, 9)).toEqual({ ok: false, reason: "bad_opportunity_id" });
    expect(closeOpportunityInputs(1n, 1.5)).toEqual({ ok: false, reason: "bad_valid_until" });
    const r = removeOpportunityInputs(BEN, 1n << 250n);
    expect(r).toEqual({ ok: true, value: { program: "kalux_opportunities_v1", function: "remove", inputs: [BEN, `${1n << 250n}field`] } });
    if (r.ok) expectConforms(OPPORTUNITIES_FUNCTIONS.remove, r.value.inputs, STRUCTS);
    expect(removeOpportunityInputs("x", 1n)).toEqual({ ok: false, reason: "bad_address" });
    expect(removeOpportunityInputs(BEN, 0n)).toEqual({ ok: false, reason: "bad_opportunity_id" });
    const cap = setOpportunityCapInputs(MAX_OPPORTUNITY_CAP);
    expect(cap).toEqual({ ok: true, value: { program: "kalux_opportunities_v1", function: "set_open_cap", inputs: ["1000u64"] } });
    if (cap.ok) expectConforms(OPPORTUNITIES_FUNCTIONS.set_open_cap, cap.value.inputs, STRUCTS);
    for (const bad of [0, 1001, 1.5]) expect(setOpportunityCapInputs(bad)).toEqual({ ok: false, reason: "bad_cap" });
    const fee = setOpportunityFeeInputs((1n << 64n) - 1n);
    expect(fee.ok && fee.value.inputs).toEqual([`${(1n << 64n) - 1n}u64`]);
    if (fee.ok) expectConforms(OPPORTUNITIES_FUNCTIONS.set_opportunity_fee, fee.value.inputs, STRUCTS);
    expect(setOpportunityFeeInputs(0).ok).toBe(true);
    for (const bad of [-1, 1n << 64n, 2 ** 60]) expect(setOpportunityFeeInputs(bad)).toEqual({ ok: false, reason: "bad_fee" });
  });
});

const POSTED = 1_000;
const EXPIRES = POSTED + 30 * 28_800;

type OpportunityFields = Record<keyof typeof OPPORTUNITY_STRUCT, string>;

/** An `Opportunity` as the explorer returns it. */
function opportunityText(over: Partial<OpportunityFields> = {}, extra = ""): string {
  const [k0, k1] = handFields(G, 2);
  const m: OpportunityFields = {
    business: `${ABC_FIELD}field`,
    business_key: `${ABC_KEY}field`,
    poster: ANA,
    kind: "1u8",
    direction: "2u8",
    place: "3u8",
    value_type: "2u8",
    currency: "1u8",
    value_min: "2500u64",
    value_max: "3500u64",
    field_of_work: "4u8",
    response_key: `[\n    ${k0},\n    ${k1}\n  ]`,
    posted_at: `${POSTED}u32`,
    updated_at: `${POSTED}u32`,
    expires_at: `${EXPIRES}u32`,
    status: "1u8",
    ...over,
  };
  return `{\n${Object.entries(m).map(([n, v]) => `  ${n}: ${v}`).join(",\n")}${extra}\n}`;
}

const bodyText = (bytes = BODY) => `{\n  length: ${bytes.length}u16,\n  words: [\n${handFields(bytes, 48).map((f) => `    ${f}`).join(",\n")}\n  ]\n}`;
const kemText = (alg = 1, length = 1184, words = handFields(EK, 51)) => `{\n  alg: ${alg}u8,\n  length: ${length}u16,\n  words: [\n${words.map((f) => `    ${f}`).join(",\n")}\n  ]\n}`;

describe("decoding", () => {
  const decode = (over: Partial<OpportunityFields> = {}, extra = "") => {
    const v = parseValue(opportunityText(over, extra));
    if (!v.ok) throw new Error("does not parse");
    return decodeOpportunityValue(v.value);
  };

  it("an opportunity, strictly", () => {
    expect(decode()).toEqual({ ok: true, value: { business: "abc", businessKey: ABC_KEY, poster: ANA, facts: FACTS, fieldOfWork: 4, responseKey: G, postedAt: POSTED, updatedAt: POSTED, expiresAt: EXPIRES, stored: "open" } });
    expect(decode({ field_of_work: "0u8" }).ok).toBe(true);
    expect(decode({ value_type: "0u8", currency: "0u8", value_min: "0u64", value_max: "0u64" }).ok).toBe(true);
    // Closed after it expired: updated_at past expires_at.
    expect(decode({ status: "2u8", updated_at: `${EXPIRES + 9}u32` }).ok).toBe(true);
    const cases: [Partial<OpportunityFields>, string][] = [
      [{ business: "1field" }, "bad_business_name"],
      [{ business_key: "5field" }, "business_key_does_not_match"],
      [{ kind: "6u8" }, "bad_facts"],
      [{ currency: "2u8" }, "bad_facts"],
      [{ value_min: "3501u64" }, "bad_facts"],
      [{ value_max: `${2n ** 60n}u64` }, "bad_value_amount"],
      [{ field_of_work: "250u8" }, "bad_field_of_work"],
      [{ response_key: "[\n 4field,\n 0field\n ]" }, "bad_response_key"],
      [{ status: "0u8" }, "bad_status"],
      [{ status: "4u8" }, "bad_status"],
      [{ updated_at: `${POSTED - 1}u32` }, "bad_heights"],
      [{ expires_at: `${POSTED + 28_799}u32`, status: "2u8" }, "bad_heights"],
      [{ expires_at: `${POSTED + 31 * 28_800}u32` }, "bad_heights"],
      [{ expires_at: `${POSTED + 28_801}u32` }, "bad_heights"],
      [{ kind: "1u16" }, "wrong_type"],
    ];
    for (const [change, reason] of cases) expect(decode(change), JSON.stringify(change)).toEqual({ ok: false, reason });
    expect(decode({}, ",\n  extra: 1u8").ok).toBe(false);
  });

  it("the ML-KEM half, and the whole offer from both halves", () => {
    const v = parseValue(kemText());
    expect(v.ok && decodeResponseKemValue(v.value)).toEqual({ ok: true, value: { alg: 1, ek: EK } });
    const w = parseValue(kemText(2, 1568, handFields(new Uint8Array(1568).fill(3), 51)));
    expect(w.ok && decodeResponseKemValue(w.value)).toEqual({ ok: true, value: { alg: 2, ek: new Uint8Array(1568).fill(3) } });
    for (const [alg, length, reason] of [[3, 1184, "bad_response_kem_algorithm"], [1, 1568, "bad_response_kem_length"], [2, 1184, "bad_response_kem_length"]] as const) {
      const x = parseValue(kemText(alg, length));
      expect(x.ok && decodeResponseKemValue(x.value)).toEqual({ ok: false, reason });
    }
    const past = parseValue(kemText(1, 1184, [...handFields(EK, 51).slice(0, 50), "9field"]));
    expect(past.ok && decodeResponseKemValue(past.value)).toEqual({ ok: false, reason: "bad_response_kem" });
    expect(responseOfferOf(G, { alg: 1, ek: EK })).toEqual({ ok: true, value: OFFER });
    // ML-KEM-1024: the program takes it, crypto holds it back, so only its length is checked.
    expect(responseOfferOf(G, { alg: 2, ek: new Uint8Array(1568) }).ok).toBe(true);
    // An ML-KEM-768 key that fails FIPS 203's modulus check.
    expect(responseOfferOf(G, { alg: 1, ek: new Uint8Array(1184).fill(0xff) }).ok).toBe(false);
  });

  it("the status at a height", () => {
    expect(opportunityStatusAt("open", 100, 99)).toBe("open");
    expect(opportunityStatusAt("open", 100, 100)).toBe("expired");
    expect(opportunityStatusAt("closed", 100, 5)).toBe("closed");
    expect(opportunityStatusAt("removed", 100, 5)).toBe("removed");
    expect(opportunityStatusAt("open", 100, 5, true)).toBe("removed");
  });
});

const OPPS = `${BASE}/program/kalux_opportunities_v1.aleo/mapping/`;
const NAMES = `${BASE}/program/kalux_names_v1.aleo/mapping/`;
const keyOf = (poster: string, id: bigint) => opportunityKeyText(poster, id)!;
const HELD = { [`names:owner_of/${ABC_KEY}field`]: json(ANA) };

function chain(values: Record<string, Reply>, height = 2_000) {
  return testExplorer((url) => {
    if (url === `${BASE}/block/height/latest`) return [json(height)];
    for (const base of [OPPS, NAMES]) {
      if (url.startsWith(base)) {
        const [mapping, key] = url.slice(base.length).split("/");
        return [values[`${base === NAMES ? "names:" : ""}${mapping}/${decodeURIComponent(key!)}`] ?? json(null)];
      }
    }
    return [status(404)];
  });
}

/** One opportunity's three mappings. */
const stored = (poster = ANA, id = 258n, over: Partial<OpportunityFields> = {}) => ({
  [`opportunities/${keyOf(poster, id)}`]: json(opportunityText({ poster, ...over })),
  [`bodies/${keyOf(poster, id)}`]: json(bodyText()),
  [`response_kems/${keyOf(poster, id)}`]: json(kemText()),
});

describe("reading one opportunity", () => {
  const one = (values: Record<string, Reply>, options: { height?: number } = { height: 2_000 }, poster = ANA) => {
    const { explorer, vc } = chain(values);
    return drive(readOpportunity({ explorer, table: TABLE }, poster, 258n, options), vc);
  };

  it("with its body, the whole response key, its status and the held check", async () => {
    expect(await one({ ...stored(), ...HELD })).toEqual({
      ok: true,
      value: {
        business: "abc",
        businessKey: ABC_KEY,
        poster: ANA,
        facts: FACTS,
        fieldOfWork: 4,
        responseKey: G,
        postedAt: POSTED,
        updatedAt: POSTED,
        expiresAt: EXPIRES,
        stored: "open",
        key: { poster: ANA, id: 258n },
        body: BODY,
        responseOffer: OFFER,
        responseAlg: 1,
        status: "open",
        height: 2_000,
        businessName: "held",
      },
    });
    expect(await one({ ...stored(), ...HELD }, { height: EXPIRES })).toMatchObject({ ok: true, value: { status: "expired", stored: "open" } });
    expect(await one({ ...stored(), ...HELD }, {})).toMatchObject({ ok: true, value: { height: 2_000 } });
  });

  it("the held check: owner_of by the key computed from the published name", async () => {
    expect(await one(stored())).toMatchObject({ ok: true, value: { businessName: "not_held" } });
    expect(await one({ ...stored(), [`names:owner_of/${ABC_KEY}field`]: json(BEN) })).toMatchObject({ ok: true, value: { businessName: "not_held" } });
    expect(await one({ ...stored(), [`names:owner_of/${ABC_KEY}field`]: status(403) })).toMatchObject({ ok: true, value: { businessName: "unchecked" } });
  });

  it("null when absent; bad input and values refused", async () => {
    expect(await one(HELD)).toEqual({ ok: true, value: null });
    expect(await one({ ...stored(), [`bodies/${keyOf(ANA, 258n)}`]: json(null) })).toEqual({ ok: false, reason: "bad_value", problem: "body_missing" });
    expect(await one({ ...stored(), [`response_kems/${keyOf(ANA, 258n)}`]: json(null) })).toEqual({ ok: false, reason: "bad_value", problem: "response_kem_missing" });
    expect(await one({ ...stored(ANA, 258n, { poster: BEN }) })).toEqual({ ok: false, reason: "bad_value", problem: "poster_does_not_match_key" });
    const { explorer, vc } = chain({});
    expect(await drive(readOpportunity({ explorer, table: TABLE }, "x", 1n), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
    expect(await drive(readOpportunity({ explorer, table: TABLE }, ANA, 0n), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_opportunity_id" });
    expect(await drive(readOpportunity({ explorer }, ANA, 1n), vc)).toEqual({ ok: false, reason: "not_deployed", program: "kalux_opportunities_v1" });
  });
});

describe("pages", () => {
  it("the board, newest first; one bad entry is a gap at its place", async () => {
    const values: Record<string, Reply> = {
      ...HELD,
      "board_count/0u8": json("4u32"),
      "board_at/3u32": json(`{\n  poster: ${ANA},\n  id: 258field\n}`),
      "board_at/2u32": json(`{\n  poster: ${ANA},\n  id: ${1n << 250n}field\n}`),
      "board_at/1u32": json(`{\n  poster: ${BEN},\n  id: 7field\n}`),
      "board_at/0u32": json(`{\n  poster: ${ANA},\n  id: 9field\n}`),
      ...stored(),
      ...stored(BEN, 7n),
      ...stored(ANA, 9n, { kind: "9u8" }),
    };
    const { explorer, vc } = chain(values);
    const page = await drive(readOpportunityBoardPage({ explorer, table: TABLE }, { size: 10, height: 2_000 }), vc);
    if (!page.ok) throw new Error(page.reason);
    expect(page.value.total).toBe(4);
    expect(page.value.entries.map((e) => (e.kind === "item" ? [e.index, e.item.key.poster, e.item.businessName] : [e.index, e.reason]))).toEqual([
      [3, ANA, "held"],
      [2, "bad_id"],
      [1, BEN, "not_held"],
      [0, "bad_item"],
    ]);
    expect(await drive(readOpportunityBoardCount({ explorer, table: TABLE }), vc)).toEqual({ ok: true, value: 4 });
    const bad = chain({ "board_count/0u8": json("3u64") });
    expect(await drive(readOpportunityBoardPage({ explorer: bad.explorer, table: TABLE }, { size: 5, height: 5 }), bad.vc)).toEqual({ ok: false, reason: "bad_count" });
  });

  it("a business's own, through its index", async () => {
    const values: Record<string, Reply> = {
      ...HELD,
      [`business_count/${ANA}`]: json("2u32"),
      [`business_at/{poster: ${ANA},index: 1u32}`]: json("258field"),
      [`business_at/{poster: ${ANA},index: 0u32}`]: json("0field"),
      ...stored(),
    };
    const { explorer, vc } = chain(values);
    const page = await drive(readBusinessOpportunities({ explorer, table: TABLE }, ANA, { size: 10, height: 2_000 }), vc);
    if (!page.ok) throw new Error(page.reason);
    expect(page.value.entries.map((e) => (e.kind === "item" ? e.item.key.id : e.reason))).toEqual([258n, "bad_id"]);
    expect(await drive(readBusinessOpportunities({ explorer, table: TABLE }, "x", { size: 1 }), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
  });

  /** Field 4 and field 0, each a list of (id, posted_at), oldest first, all by ANA. */
  function fields(own: [bigint, number][], any: [bigint, number][], extra: Record<string, Reply> = {}) {
    const values: Record<string, Reply> = { ...HELD, "field_count/4u8": json(`${own.length}u32`), "field_count/0u8": json(`${any.length}u32`), ...extra };
    const add = (field: number, list: [bigint, number][]) =>
      list.forEach(([id, at], i) => {
        values[`field_at/{field_of_work: ${field}u8,index: ${i}u32}`] ??= json(`{\n  poster: ${ANA},\n  id: ${id}field\n}`);
        Object.assign(values, stored(ANA, id, { field_of_work: `${field}u8`, posted_at: `${at}u32`, updated_at: `${at}u32`, expires_at: `${at + 28_800}u32` }));
      });
    add(4, own);
    add(0, any);
    Object.assign(values, extra);
    return chain(values);
  }

  it("a field merged with field 0, by posted_at, the field's own first on a tie, paged with a cursor per list", async () => {
    const { explorer, vc } = fields(
      [[11n, 100], [12n, 300], [13n, 500]],
      [[21n, 200], [22n, 300], [23n, 600]],
    );
    const ctx = { explorer, table: TABLE };
    const first = await drive(readFieldOpportunities(ctx, 4, { size: 3, height: 50 }), vc);
    if (!first.ok) throw new Error(first.reason);
    expect(first.value.totals).toEqual({ field: 3, any: 3 });
    expect(first.value.entries.map((e) => [e.from, e.entry.kind === "item" ? e.entry.item.key.id : e.entry.reason])).toEqual([["any", 23n], ["field", 13n], ["field", 12n]]);
    expect(first.value.next).toEqual({ field: 1, any: 2 });
    const second = await drive(readFieldOpportunities(ctx, 4, { size: 3, height: 50, before: first.value.next! }), vc);
    if (!second.ok) throw new Error(second.reason);
    expect(second.value.entries.map((e) => [e.from, e.entry.kind === "item" ? e.entry.item.key.id : e.entry.reason])).toEqual([["any", 22n], ["any", 21n], ["field", 11n]]);
    expect(second.value.next).toBeNull();
    // Both lists still had entries before the cursor, so both counts were read again.
    expect(second.value.totals).toEqual({ field: 3, any: 3 });
    // Field 0 alone: only those open to any field.
    const any = await drive(readFieldOpportunities(ctx, ANY_FIELD, { size: 10, height: 50 }), vc);
    expect(any.ok && any.value.totals).toEqual({ field: null, any: 3 });
    expect(any.ok && any.value.entries.map((e) => [e.from, e.entry.kind === "item" ? e.entry.item.key.id : null])).toEqual([["any", 23n], ["any", 22n], ["any", 21n]]);
    expect(any.ok && any.value.next).toBeNull();
  });

  it("one list read to its start keeps the other going; a gap takes its place at once", async () => {
    const { explorer, vc } = fields(
      [[11n, 100], [12n, 300]],
      [[21n, 200], [22n, 400], [23n, 600]],
      // Field 4's newest index holds an opportunity of field 0: a gap, never shown under field 4.
      { "field_at/{field_of_work: 4u8,index: 1u32}": json(`{\n  poster: ${ANA},\n  id: 23field\n}`) },
    );
    const ctx = { explorer, table: TABLE };
    const page = await drive(readFieldOpportunities(ctx, 4, { size: 2, height: 50 }), vc);
    if (!page.ok) throw new Error(page.reason);
    expect(page.value.entries.map((e) => [e.from, e.entry.kind === "item" ? e.entry.item.key.id : e.entry.reason])).toEqual([["field", "bad_item"], ["any", 23n]]);
    expect(page.value.next).toEqual({ field: 1, any: 2 });
    const rest = await drive(readFieldOpportunities(ctx, 4, { size: 10, height: 50, before: page.value.next! }), vc);
    expect(rest.ok && rest.value.entries.map((e) => [e.from, e.entry.kind === "item" ? e.entry.item.key.id : e.entry.reason])).toEqual([["any", 22n], ["any", 21n], ["field", 11n]]);
    expect(rest.ok && rest.value.next).toBeNull();
    const done = await drive(readFieldOpportunities(ctx, 4, { size: 3, height: 50, before: { field: 0, any: 1 } }), vc);
    expect(done.ok && [done.value.entries.map((e) => e.from), done.value.next]).toEqual([["any"], null]);
    // A list the cursor says is read to its start is not read again: its total is null, never 0.
    expect(done.ok && done.value.totals).toEqual({ field: null, any: 3 });
    const neither = await drive(readFieldOpportunities(ctx, 4, { size: 3, height: 50, before: { field: 0, any: 0 } }), vc);
    expect(neither).toEqual({ ok: true, value: { totals: { field: null, any: null }, entries: [], next: null } });
  });

  it("refuses a field or cursor it cannot read, and fails on a count it cannot read", async () => {
    const { explorer, vc } = fields([], []);
    const ctx = { explorer, table: TABLE };
    expect(await drive(readFieldOpportunities(ctx, 250, { size: 3 }), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_field_of_work" });
    expect(await drive(readFieldOpportunities(ctx, 4, { size: 3, before: { field: -1, any: 0 } }), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_cursor" });
    expect(await drive(readFieldOpportunities(ctx, 4, { size: 3, height: 5 }), vc)).toEqual({ ok: true, value: { totals: { field: 0, any: 0 }, entries: [], next: null } });
    const down = chain({ "field_count/0u8": status(403) });
    expect((await drive(readFieldOpportunities({ explorer: down.explorer, table: TABLE }, 4, { size: 3, height: 5 }), down.vc)).ok).toBe(false);
  });
});

describe("settings and counts", () => {
  it("the defaults when unset, the values when set, and a cap the program could not hold refused", async () => {
    const unset = chain({});
    expect(await drive(readOpportunitySettings({ explorer: unset.explorer, table: TABLE }), unset.vc)).toEqual({ ok: true, value: { openCap: 10, opportunityFee: 0n, postingAllowed: true } });
    const set = chain({ "settings/0u8": json("5u64"), "settings/1u8": json("1u64") });
    expect(await drive(readOpportunitySettings({ explorer: set.explorer, table: TABLE }), set.vc)).toEqual({ ok: true, value: { openCap: 5, opportunityFee: 1n, postingAllowed: false } });
    for (const cap of ["0u64", "1001u64"]) {
      const bad = chain({ "settings/0u8": json(cap) });
      expect(await drive(readOpportunitySettings({ explorer: bad.explorer, table: TABLE }), bad.vc)).toEqual({ ok: false, reason: "bad_value", problem: "bad_open_cap" });
    }
  });

  it("open_count", async () => {
    const { explorer, vc } = chain({ [`open_count/${ANA}`]: json("3u32") });
    expect(await drive(readOpportunityOpenCount({ explorer, table: TABLE }, ANA), vc)).toEqual({ ok: true, value: 3 });
    expect(await drive(readOpportunityOpenCount({ explorer, table: TABLE }, BEN), vc)).toEqual({ ok: true, value: 0 });
    expect(await drive(readOpportunityOpenCount({ explorer, table: TABLE }, "x"), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
  });
});
