import { describe, expect, it } from "vitest";
import { type FunctionSpec, inputSpecs } from "../function_table";
import { buildProgramTable } from "../program_table";
import { BASE, type Reply, drive, expectConforms, json, leoFunctions, leoMappings, leoSource, leoStructs, status, testExplorer } from "../test_support";
import { parseValue } from "../value";
import { CARD_STRUCT, CARDS_FUNCTIONS, CARDS_MAPPINGS, decodeCardValue, issueCardInputs, readCard, readCardByKey, setCardShownInputs } from "./cards";

const ANA = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const BEN = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const SOURCE = leoSource("kalux_cards_v1");
const STRUCTS = leoStructs(SOURCE);
const TABLE = buildProgramTable("testnet", {
  kalux_names_v1: { edition: 0, sha256: "1".repeat(64) },
  kalux_cards_v1: { edition: 0, sha256: "6".repeat(64) },
});
/** "abc"'s key in the names program. */
const ABC_KEY = 347245478966234107304975183624799480131000846743421429385827536751456574004n;

describe("the tables match the program's source", () => {
  it("every function and its inputs, the mapping, the struct", () => {
    expect(leoFunctions(SOURCE)).toEqual(Object.fromEntries(Object.entries(CARDS_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, inputSpecs(v)])));
    expect(leoMappings(SOURCE)).toEqual(CARDS_MAPPINGS);
    expect(STRUCTS).toEqual({ Card: Object.entries(CARD_STRUCT) });
  });

  it("nothing in it counts: one mapping, three members, no number but the height", () => {
    expect(Object.keys(CARDS_MAPPINGS)).toEqual(["cards"]);
    expect(Object.values(CARD_STRUCT)).toEqual(["address", "u32", "bool"]);
  });
});

describe("input builders", () => {
  it("issue and set_shown take one bool", () => {
    const i = issueCardInputs(true);
    expect(i).toEqual({ ok: true, value: { program: "kalux_cards_v1", function: "issue", inputs: ["true"] } });
    if (i.ok) expectConforms(CARDS_FUNCTIONS.issue, i.value.inputs, STRUCTS);
    expect(setCardShownInputs(false)).toEqual({ ok: true, value: { program: "kalux_cards_v1", function: "set_shown", inputs: ["false"] } });
    expect(issueCardInputs(1 as unknown as boolean)).toEqual({ ok: false, reason: "bad_shown" });
    expect(setCardShownInputs("true" as unknown as boolean)).toEqual({ ok: false, reason: "bad_shown" });
  });
});

const CARDS = `${BASE}/program/kalux_cards_v1.aleo/mapping/`;
const NAMES = `${BASE}/program/kalux_names_v1.aleo/mapping/`;

function chain(values: Record<string, Reply>) {
  return testExplorer((url) => {
    for (const base of [CARDS, NAMES]) {
      if (url.startsWith(base)) {
        const [mapping, key] = url.slice(base.length).split("/");
        return [values[`${base === NAMES ? "names:" : ""}${mapping}/${decodeURIComponent(key!)}`] ?? json(null)];
      }
    }
    return [status(404)];
  });
}

const card = (holder = ANA, extra = "") => json(`{ holder: ${holder}, issued_at: 500u32, shown: true${extra} }`);

describe("reading a card", () => {
  it("by name, with whether its holder still owns the name", async () => {
    const values = { [`cards/${ABC_KEY}field`]: card(), [`names:owner_of/${ABC_KEY}field`]: json(ANA) };
    const { explorer, vc } = chain(values);
    expect(await drive(readCard({ explorer, table: TABLE }, "abc"), vc)).toEqual({ ok: true, value: { holder: ANA, issuedAt: 500, shown: true, holderName: "held" } });
    expect(await drive(readCardByKey({ explorer, table: TABLE }, ABC_KEY), vc)).toEqual({ ok: true, value: { holder: ANA, issuedAt: 500, shown: true, holderName: "held" } });
  });

  it("not held once the name is someone else's, or nobody's", async () => {
    const other = chain({ [`cards/${ABC_KEY}field`]: card(), [`names:owner_of/${ABC_KEY}field`]: json(BEN) });
    expect(await drive(readCard({ explorer: other.explorer, table: TABLE }, "abc"), other.vc)).toMatchObject({ ok: true, value: { holderName: "not_held" } });
    const none = chain({ [`cards/${ABC_KEY}field`]: card() });
    expect(await drive(readCard({ explorer: none.explorer, table: TABLE }, "abc"), none.vc)).toMatchObject({ ok: true, value: { holderName: "not_held" } });
    const down = chain({ [`cards/${ABC_KEY}field`]: card(), [`names:owner_of/${ABC_KEY}field`]: status(403) });
    expect(await drive(readCard({ explorer: down.explorer, table: TABLE }, "abc"), down.vc)).toMatchObject({ ok: true, value: { holderName: "unchecked" } });
  });

  it("null when none was issued; refuses bad input and malformed values", async () => {
    const empty = chain({});
    expect(await drive(readCard({ explorer: empty.explorer, table: TABLE }, "abc"), empty.vc)).toEqual({ ok: true, value: null });
    expect(await drive(readCard({ explorer: empty.explorer, table: TABLE }, "A"), empty.vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_name" });
    expect(await drive(readCardByKey({ explorer: empty.explorer, table: TABLE }, 0n), empty.vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_key" });
    expect(await drive(readCard({ explorer: empty.explorer }, "abc"), empty.vc)).toEqual({ ok: false, reason: "not_deployed", program: "kalux_cards_v1" });
    const extra = chain({ [`cards/${ABC_KEY}field`]: card(ANA, ", count: 1u32") });
    expect(await drive(readCard({ explorer: extra.explorer, table: TABLE }, "abc"), extra.vc)).toMatchObject({ ok: false, reason: "bad_value" });
  });

  it("the decoder is strict", () => {
    const v = (t: string) => {
      const p = parseValue(t);
      if (!p.ok) throw new Error(t);
      return p.value;
    };
    expect(decodeCardValue(v(`{ holder: ${ANA}, issued_at: 1u32, shown: false }`))).toEqual({ ok: true, value: { holder: ANA, issuedAt: 1, shown: false } });
    expect(decodeCardValue(v(`{ holder: ${ANA}, issued_at: 1u32, shown: 0u8 }`))).toEqual({ ok: false, reason: "wrong_type" });
    expect(decodeCardValue(v(`{ holder: 1field, issued_at: 1u32, shown: true }`))).toEqual({ ok: false, reason: "wrong_type" });
    expect(decodeCardValue(v(`{ issued_at: 1u32, holder: ${ANA}, shown: true }`)).ok).toBe(false);
    expect(decodeCardValue(v(`{ holder: ${ANA}, issued_at: 1u32.private, shown: true }`))).toEqual({ ok: false, reason: "wrong_type" });
  });
});
