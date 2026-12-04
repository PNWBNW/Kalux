import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type FunctionSpec, inputSpecs } from "../function_table";
import { buildProgramTable } from "../program_table";
import { BASE, type Reply, drive, expectConforms, json, leoFunctions, leoMappings, leoSource, leoStructs, status, testExplorer } from "../test_support";
import { parseValue } from "../value";
import {
  DEFAULT_LISTING_CAP,
  LISTING_BODY_BYTES,
  LISTING_BODY_STRUCT,
  LISTING_BUSINESS_SLOT_STRUCT,
  LISTING_FIELD_SLOT_STRUCT,
  LISTING_KEY_STRUCT,
  LISTING_LISTED,
  LISTING_REMOVED,
  LISTING_STRUCT,
  LISTING_WITHDRAWN,
  LISTINGS_FUNCTIONS,
  LISTINGS_MAPPINGS,
  MAX_LISTING_CAP,
  SETTING_LISTING_CAP,
  SETTING_LISTING_FEE,
  decodeListingBody,
  decodeListingKey,
  decodeListingValue,
  listingFieldSlotText,
  listingKeyText,
  publishListingInputs,
  readBusinessListings,
  readFieldListings,
  readListing,
  readListingBoardPage,
  readListingOpenCount,
  readListingSettings,
  removeListingInputs,
  setListingCapInputs,
  setListingFeeInputs,
  updateListingInputs,
  withdrawListingInputs,
} from "./listings";
import { nameKey } from "./name_key";
import { packedInput } from "./packed_struct";

const ANA = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const BEN = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const SOURCE = leoSource("kalux_listings_v1");
const STRUCTS = leoStructs(SOURCE);
const constant = (name: string) => new RegExp(`const ${name}: \\w+ = ([^;]+);`).exec(SOURCE)?.[1]?.trim();
const pairs = (struct: object) => Object.entries(struct);
const TABLE = buildProgramTable("testnet", {
  kalux_names_v1: { edition: 0, sha256: "1".repeat(64) },
  kalux_listings_v1: { edition: 0, sha256: "4".repeat(64) },
});
/** "abc" read as a field (its ASCII bytes little-endian), and its key, as kalux_jobs_v1's tests use them. */
const ABC = 6513249n;
const ABC_KEY = 347245478966234107304975183624799480131000846743421429385827536751456574004n;
/** "acme-bakery" and its key, as the listings program's Leo tests have them. */
const ACME_KEY = 356413739985471149949505508209818982480810304899275137548087515859798364736n;
const BODY = new TextEncoder().encode("Bakery. Bread and cakes, Portland.");

describe("the tables match the program's source", () => {
  it("every function and its inputs, every mapping, every struct", () => {
    expect(leoFunctions(SOURCE)).toEqual(Object.fromEntries(Object.entries(LISTINGS_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, inputSpecs(v)])));
    expect(leoMappings(SOURCE)).toEqual(LISTINGS_MAPPINGS);
    expect(STRUCTS).toEqual({
      Listing: pairs(LISTING_STRUCT),
      Body: pairs(LISTING_BODY_STRUCT),
      ListingKey: pairs(LISTING_KEY_STRUCT),
      BusinessSlot: pairs(LISTING_BUSINESS_SLOT_STRUCT),
      FieldSlot: pairs(LISTING_FIELD_SLOT_STRUCT),
    });
  });

  it("the constants", () => {
    expect(constant("KIND_BUSINESS")).toBe("1u8");
    expect(constant("LISTED")).toBe(`${LISTING_LISTED}u8`);
    expect(constant("WITHDRAWN")).toBe(`${LISTING_WITHDRAWN}u8`);
    expect(constant("REMOVED")).toBe(`${LISTING_REMOVED}u8`);
    expect(constant("BODY_BYTES")).toBe(`${LISTING_BODY_BYTES}u16`);
    expect(LISTING_BODY_BYTES).toBe(48 * 31);
    expect(constant("OPEN_CAP")).toBe(`${SETTING_LISTING_CAP}u8`);
    expect(constant("LISTING_FEE")).toBe(`${SETTING_LISTING_FEE}u8`);
    expect(constant("DEFAULT_OPEN_CAP")).toBe(`${DEFAULT_LISTING_CAP}u64`);
    expect(constant("MAX_OPEN_CAP")).toBe(`${MAX_LISTING_CAP}u64`);
  });

  it("the name key the program computes is the package's", () => {
    expect(nameKey("abc")).toEqual({ ok: true, value: ABC_KEY });
    expect(nameKey("acme-bakery")).toEqual({ ok: true, value: ACME_KEY });
    // The program's own Leo tests hold the same vector.
    const tests = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "programs", "kalux_listings_v1", "tests", "test_kalux_listings_v1.leo"), "utf8");
    expect(tests).toContain(`${ACME_KEY}field`);
  });
});

describe("input builders", () => {
  it("publish: the inputs are the function's, in order and type", () => {
    const r = publishListingInputs(258n, "abc", true, BODY);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.program).toBe("kalux_listings_v1");
    expect(r.value.function).toBe("publish");
    expectConforms(LISTINGS_FUNCTIONS.publish, r.value.inputs, STRUCTS);
    expect(r.value.inputs.slice(0, 3)).toEqual(["258field", `${ABC}field`, "true"]);
    expect(r.value.inputs[3]).toMatch(/^\{ ?length: 34u16/);
  });

  it("publish refuses what the program would refuse before it is sent", () => {
    expect(publishListingInputs(0n, "abc", true, BODY)).toEqual({ ok: false, reason: "bad_listing_id" });
    expect(publishListingInputs(1n << 248n, "abc", true, BODY)).toEqual({ ok: false, reason: "bad_listing_id" });
    expect(publishListingInputs(1n, "Abc", true, BODY)).toEqual({ ok: false, reason: "bad_name" });
    expect(publishListingInputs(1n, "ab", true, BODY)).toEqual({ ok: false, reason: "bad_name" });
    expect(publishListingInputs(1n, "abc", true, new Uint8Array(0))).toEqual({ ok: false, reason: "body_too_short" });
    expect(publishListingInputs(1n, "abc", true, new Uint8Array(LISTING_BODY_BYTES + 1))).toEqual({ ok: false, reason: "body_too_long" });
    expect(publishListingInputs(1n, "abc", "yes" as unknown as boolean, BODY)).toEqual({ ok: false, reason: "bad_body" });
    expect(publishListingInputs(1n, "abc", false, new Uint8Array(LISTING_BODY_BYTES)).ok).toBe(true);
  });

  it("update, withdraw and the admin's functions", () => {
    const u = updateListingInputs(7n, false, BODY);
    expect(u.ok).toBe(true);
    if (u.ok) expectConforms(LISTINGS_FUNCTIONS.update, u.value.inputs, STRUCTS);
    expect(updateListingInputs(7n, false, new Uint8Array(0))).toEqual({ ok: false, reason: "body_too_short" });
    expect(withdrawListingInputs(7n)).toEqual({ ok: true, value: { program: "kalux_listings_v1", function: "withdraw", inputs: ["7field"] } });
    expect(withdrawListingInputs(0n)).toEqual({ ok: false, reason: "bad_listing_id" });
    expect(removeListingInputs(ANA, 7n)).toEqual({ ok: true, value: { program: "kalux_listings_v1", function: "remove", inputs: [ANA, "7field"] } });
    expect(removeListingInputs("aleo1xyz", 7n)).toEqual({ ok: false, reason: "bad_address" });
    expect(setListingCapInputs(1)).toMatchObject({ ok: true, value: { inputs: ["1u64"] } });
    expect(setListingCapInputs(100)).toMatchObject({ ok: true, value: { inputs: ["100u64"] } });
    for (const bad of [0, 101, 1.5, Number.NaN]) expect(setListingCapInputs(bad)).toEqual({ ok: false, reason: "bad_cap" });
    expect(setListingFeeInputs(0)).toMatchObject({ ok: true, value: { inputs: ["0u64"] } });
    expect(setListingFeeInputs((1n << 64n) - 1n)).toMatchObject({ ok: true, value: { inputs: [`${(1n << 64n) - 1n}u64`] } });
    for (const bad of [-1, 1n << 64n, 0.5]) expect(setListingFeeInputs(bad)).toEqual({ ok: false, reason: "bad_fee" });
  });
});

// Reading

const LISTINGS = `${BASE}/program/kalux_listings_v1.aleo/mapping/`;
const NAMES = `${BASE}/program/kalux_names_v1.aleo/mapping/`;
const keyOf = (poster: string, id: bigint) => listingKeyText(poster, id)!;
const bodyText = (bytes = BODY) => {
  const p = packedInput(bytes, { fields: 48, min: 1, max: LISTING_BODY_BYTES });
  if (!p.ok) throw new Error(p.reason);
  return p.value;
};

type Fields = { business: string; business_key: string; poster: string; field_of_work: string; taking_clients: string; listed_at: string; updated_at: string; status: string };
const listingText = (over: Partial<Fields> = {}, extra = "") => {
  const f: Fields = {
    business: `${ABC}field`,
    business_key: `${ABC_KEY}field`,
    poster: ANA,
    field_of_work: "4u8",
    taking_clients: "true",
    listed_at: "100u32",
    updated_at: "150u32",
    status: "1u8",
    ...over,
  };
  return `{ ${Object.entries(f).map(([k, v]) => `${k}: ${v}`).join(", ")}${extra} }`;
};

function chain(values: Record<string, Reply>) {
  return testExplorer((url) => {
    for (const base of [LISTINGS, NAMES]) {
      if (url.startsWith(base)) {
        const [mapping, key] = url.slice(base.length).split("/");
        return [values[`${base === NAMES ? "names:" : ""}${mapping}/${decodeURIComponent(key!)}`] ?? json(null)];
      }
    }
    return [status(404)];
  });
}

const info = (kind: number, field: number) => json(`{ kind: ${kind}u8, field_of_work: ${field}u8, registered_at: 50u32 }`);
const held = { [`names:owner_of/${ABC_KEY}field`]: json(ANA), [`names:info/${ABC_KEY}field`]: info(1, 4) };
const stored = (over: Partial<Fields> = {}, id = 258n) => ({ [`listings/${keyOf(ANA, id)}`]: json(listingText(over)), [`bodies/${keyOf(ANA, id)}`]: json(bodyText()) });

async function one(values: Record<string, Reply>) {
  const { explorer, vc } = chain(values);
  return drive(readListing({ explorer, table: TABLE }, ANA, 258n), vc);
}

describe("reading one listing", () => {
  it("decodes the listing and its body, and checks the name", async () => {
    expect(await one({ ...stored(), ...held })).toEqual({
      ok: true,
      value: {
        key: { poster: ANA, id: 258n },
        business: "abc",
        businessKey: ABC_KEY,
        poster: ANA,
        fieldOfWork: 4,
        takingClients: true,
        listedAt: 100,
        updatedAt: 150,
        stored: "listed",
        body: BODY,
        businessName: "held",
      },
    });
  });

  it("says when the name changed hands or could not be checked", async () => {
    expect(await one({ ...stored(), [`names:owner_of/${ABC_KEY}field`]: json(BEN) })).toMatchObject({ ok: true, value: { businessName: "not_held" } });
    expect(await one({ ...stored(), [`names:owner_of/${ABC_KEY}field`]: status(403) })).toMatchObject({ ok: true, value: { businessName: "unchecked" } });
    expect(await one(stored())).toMatchObject({ ok: true, value: { businessName: "not_held" } });
  });

  it("is not held once the name moved to another field of work, or reads as unchecked", async () => {
    // The poster released its name and took it back in field 3: it still owns the name, but the
    // listing is in field 4, where update refuses it (programs/README.md, kalux_listings_v1).
    const owner = { [`names:owner_of/${ABC_KEY}field`]: json(ANA) };
    expect(await one({ ...stored(), ...owner, [`names:info/${ABC_KEY}field`]: info(1, 3) })).toMatchObject({ ok: true, value: { businessName: "not_held" } });
    expect(await one({ ...stored(), ...owner })).toMatchObject({ ok: true, value: { businessName: "not_held" } });
    expect(await one({ ...stored(), ...owner, [`names:info/${ABC_KEY}field`]: info(2, 0) })).toMatchObject({ ok: true, value: { businessName: "not_held" } });
    expect(await one({ ...stored(), ...owner, [`names:info/${ABC_KEY}field`]: status(403) })).toMatchObject({ ok: true, value: { businessName: "unchecked" } });
    expect(await one({ ...stored(), ...owner, [`names:info/${ABC_KEY}field`]: info(1, 4) })).toMatchObject({ ok: true, value: { businessName: "held" } });
  });

  it("null when there is none; refuses bad input; not deployed", async () => {
    expect(await one({})).toEqual({ ok: true, value: null });
    const { explorer, vc } = chain({});
    expect(await drive(readListing({ explorer, table: TABLE }, "aleo1xyz", 1n), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
    expect(await drive(readListing({ explorer, table: TABLE }, ANA, 0n), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_listing_id" });
    expect(await drive(readListing({ explorer }, ANA, 1n), vc)).toEqual({ ok: false, reason: "not_deployed", program: "kalux_listings_v1" });
  });

  it("refuses a malformed listing", async () => {
    const bad = async (over: Partial<Fields>, extra = "") => one({ [`listings/${keyOf(ANA, 258n)}`]: json(listingText(over, extra)), [`bodies/${keyOf(ANA, 258n)}`]: json(bodyText()), ...held });
    expect(await bad({ status: "4u8" })).toEqual({ ok: false, reason: "bad_value", problem: "bad_status" });
    expect(await bad({ status: "0u8" })).toEqual({ ok: false, reason: "bad_value", problem: "bad_status" });
    expect(await bad({ field_of_work: "0u8" })).toEqual({ ok: false, reason: "bad_value", problem: "bad_field_of_work" });
    expect(await bad({ updated_at: "99u32" })).toEqual({ ok: false, reason: "bad_value", problem: "bad_heights" });
    expect(await bad({ business_key: `${ACME_KEY}field` })).toEqual({ ok: false, reason: "bad_value", problem: "business_key_does_not_match" });
    expect(await bad({ business: "65field" })).toEqual({ ok: false, reason: "bad_value", problem: "bad_business_name" });
    expect(await bad({ poster: BEN })).toEqual({ ok: false, reason: "bad_value", problem: "poster_does_not_match_key" });
    expect(await bad({ taking_clients: "1u8" })).toEqual({ ok: false, reason: "bad_value", problem: "wrong_type" });
    expect(await bad({ listed_at: "100u64" })).toEqual({ ok: false, reason: "bad_value", problem: "wrong_type" });
    expect(await bad({}, ", extra: 1u8")).toMatchObject({ ok: false, reason: "bad_value" });
  });

  it("refuses a missing or malformed body", async () => {
    const withBody = (body: string | null) => one({ [`listings/${keyOf(ANA, 258n)}`]: json(listingText()), ...(body === null ? {} : { [`bodies/${keyOf(ANA, 258n)}`]: json(body) }), ...held });
    expect(await withBody(null)).toEqual({ ok: false, reason: "bad_value", problem: "body_missing" });
    const zeros = `[${Array(48).fill("0field").join(", ")}]`;
    expect(await withBody(`{ length: 0u16, words: ${zeros} }`)).toEqual({ ok: false, reason: "bad_value", problem: "bad_length" });
    expect(await withBody(`{ length: 1489u16, words: ${zeros} }`)).toEqual({ ok: false, reason: "bad_value", problem: "bad_length" });
    // A byte past the length: not what packing makes.
    const padded = `{ length: 1u16, words: [${["65535field", ...Array(47).fill("0field")].join(", ")}] }`;
    expect(await withBody(padded)).toEqual({ ok: false, reason: "bad_value", problem: "bad_packing" });
    // A field of 2^248: not a 31-byte chunk.
    const wide = `{ length: 1u16, words: [${[`${1n << 248n}field`, ...Array(47).fill("0field")].join(", ")}] }`;
    expect(await withBody(wide)).toMatchObject({ ok: false, reason: "bad_value" });
    // Too few words.
    expect(await withBody(`{ length: 1u16, words: [1field] }`)).toEqual({ ok: false, reason: "bad_value", problem: "wrong_type" });
  });

  it("keeps a withdrawn or removed listing's status when its body is missing or malformed, with an empty body", async () => {
    // The program checks only a body's length, so a body packing could not have made can be
    // published and then withdrawn; a reader must still see it as withdrawn or removed, not as a gap.
    const padded = `{ length: 1u16, words: [${["65535field", ...Array(47).fill("0field")].join(", ")}] }`;
    const read = (status: string, body: string | null) =>
      one({ [`listings/${keyOf(ANA, 258n)}`]: json(listingText({ status })), ...(body === null ? {} : { [`bodies/${keyOf(ANA, 258n)}`]: json(body) }), ...held });
    for (const [status, stored] of [["2u8", "withdrawn"], ["3u8", "removed"]] as const) {
      for (const body of [padded, null]) {
        const r = await read(status, body);
        expect(r).toMatchObject({ ok: true, value: { stored, businessName: "held" } });
        expect(r.ok && r.value !== null && r.value.body.length).toBe(0);
      }
      // A good body is still kept as published.
      expect(await read(status, bodyText())).toMatchObject({ ok: true, value: { stored, body: BODY } });
    }
    // Listed, the same body is still refused.
    expect(await read("1u8", padded)).toEqual({ ok: false, reason: "bad_value", problem: "bad_packing" });
    expect(await read("1u8", null)).toEqual({ ok: false, reason: "bad_value", problem: "body_missing" });
  });
});

describe("decoders", () => {
  it("a listing key", () => {
    const v = (t: string) => {
      const p = parseValue(t);
      if (!p.ok) throw new Error(t);
      return p.value;
    };
    expect(decodeListingKey(v(`{ poster: ${ANA}, id: 5field }`))).toEqual({ ok: true, value: { poster: ANA, id: 5n } });
    expect(decodeListingKey(v(`{ poster: ${ANA}, id: 0field }`))).toEqual({ ok: false, reason: "bad_listing_id" });
    expect(decodeListingKey(v(`{ id: 5field, poster: ${ANA} }`)).ok).toBe(false);
    expect(decodeListingKey(v(`{ poster: ${ANA}, id: 5u32 }`))).toEqual({ ok: false, reason: "wrong_type" });
    expect(decodeListingValue(v(listingText())).ok).toBe(true);
    expect(decodeListingBody(v(bodyText()))).toEqual({ ok: true, value: BODY });
  });
});

describe("pages and settings", () => {
  it("the whole directory and one field, newest first, a bad entry a gap", async () => {
    const values = {
      "board_count/0u8": json("3u32"),
      "board_at/0u32": json(`{ poster: ${ANA}, id: 258field }`),
      "board_at/1u32": json("5field"),
      "board_at/2u32": json(`{ poster: ${ANA}, id: 259field }`),
      ...stored(),
      ...stored({ taking_clients: "false" }, 259n),
      ...held,
      "field_count/4u8": json("1u32"),
      [`field_at/${listingFieldSlotText(4, 0)}`]: json(`{ poster: ${ANA}, id: 259field }`),
    };
    const { explorer, vc } = chain(values);
    const page = await drive(readListingBoardPage({ explorer, table: TABLE }, { size: 10 }), vc);
    expect(page.ok).toBe(true);
    if (!page.ok) return;
    expect(page.value.total).toBe(3);
    expect(page.value.entries.map((e) => e.kind)).toEqual(["item", "gap", "item"]);
    expect(page.value.entries[0]).toMatchObject({ kind: "item", index: 2, item: { key: { id: 259n }, takingClients: false } });
    expect(page.value.entries[1]).toMatchObject({ kind: "gap", index: 1, reason: "bad_id" });
    const field = await drive(readFieldListings({ explorer, table: TABLE }, 4, { size: 10 }), vc);
    expect(field).toMatchObject({ ok: true, value: { total: 1, entries: [{ kind: "item", item: { key: { id: 259n } } }] } });
    expect(await drive(readFieldListings({ explorer, table: TABLE }, 0, { size: 10 }), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_field_of_work" });
  });

  it("one business's listings", async () => {
    const values = {
      [`business_count/${ANA}`]: json("2u32"),
      [`business_at/{poster: ${ANA},index: 0u32}`]: json("258field"),
      [`business_at/{poster: ${ANA},index: 1u32}`]: json("0field"),
      ...stored(),
      ...held,
    };
    const { explorer, vc } = chain(values);
    const page = await drive(readBusinessListings({ explorer, table: TABLE }, ANA, { size: 10 }), vc);
    expect(page).toMatchObject({ ok: true, value: { total: 2, entries: [{ kind: "gap", reason: "bad_id" }, { kind: "item", item: { key: { poster: ANA, id: 258n } } }] } });
    expect(await drive(readBusinessListings({ explorer, table: TABLE }, "nope", { size: 10 }), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
  });

  it("the open count and the settings, with their defaults", async () => {
    const empty = chain({});
    expect(await drive(readListingOpenCount({ explorer: empty.explorer, table: TABLE }, ANA), empty.vc)).toEqual({ ok: true, value: 0 });
    expect(await drive(readListingSettings({ explorer: empty.explorer, table: TABLE }), empty.vc)).toEqual({ ok: true, value: { openCap: 5, listingFee: 0n, publishingAllowed: true } });
    const set = chain({ [`open_count/${ANA}`]: json("3u32"), "settings/0u8": json("12u64"), "settings/1u8": json("2u64") });
    expect(await drive(readListingOpenCount({ explorer: set.explorer, table: TABLE }, ANA), set.vc)).toEqual({ ok: true, value: 3 });
    expect(await drive(readListingSettings({ explorer: set.explorer, table: TABLE }), set.vc)).toEqual({ ok: true, value: { openCap: 12, listingFee: 2n, publishingAllowed: false } });
    const bad = chain({ "settings/0u8": json("101u64") });
    expect(await drive(readListingSettings({ explorer: bad.explorer, table: TABLE }), bad.vc)).toEqual({ ok: false, reason: "bad_value", problem: "bad_open_cap" });
  });
});
