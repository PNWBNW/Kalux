import { describe, expect, it } from "vitest";
import { buildProgramTable } from "../program_table";
import { BASE, DEPLOYED_TABLE, type Reply, drive, expectConforms, json, leoSource, leoStructs, status, testExplorer } from "../test_support";
import { nameInput, nameMappingKey } from "./name_key";
import {
  NAMES_FUNCTIONS,
  RELEASE_HOLD_BLOCKS,
  assertBusinessInputs,
  assertPersonInputs,
  claimReservedInputs,
  holdIsOver,
  openRegistrationInputs,
  readAccountKind,
  readNameInfo,
  readNameOf,
  readOwnerOf,
  readRegistrationOpen,
  readRelease,
  readReserved,
  readReservedFor,
  registerInputs,
  releaseInputs,
  reserveForInputs,
  reserveInputs,
  reserveManyInputs,
  unreserveInputs,
} from "./names";

const ANA = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const BEN = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const STRUCTS = leoStructs(leoSource("kalux_names_v1"));
const PROGRAM_PATH = `${BASE}/program/kalux_names_v1.aleo/mapping/`;
/** The keys of "kalux" and "abc" (name_key.test.ts). */
const KALUX_KEY = "76993510506104957914822134448200441275707179168022897948396624213565469632field";
const ABC_KEY = "347245478966234107304975183624799480131000846743421429385827536751456574004field";

describe("a name as the program takes it", () => {
  it("the name itself, for register and claim_reserved: one field, the name's bytes little-endian", () => {
    expect(nameInput("abc")).toEqual({ ok: true, value: "6513249field" });
    expect(nameInput("kalux")).toEqual({ ok: true, value: "517366112619field" });
    expect(nameInput("a-1")).toEqual({ ok: true, value: "3222881field" });
  });

  it("its key, for everything else: a hash, never the name's own field", () => {
    expect(nameMappingKey("kalux")).toEqual({ ok: true, value: KALUX_KEY });
    expect(nameMappingKey("abc")).toEqual({ ok: true, value: ABC_KEY });
    expect(nameMappingKey("kalux")).not.toEqual(nameInput("kalux"));
  });

  it("refuses what is not a name", () => {
    for (const [name, reason] of [
      ["ab", "too_short"],
      ["a".repeat(32), "too_long"],
      ["Kalux", "bad_character"],
      [" kalux", "bad_character"],
      ["-ab", "bad_hyphen"],
      ["ab-", "bad_hyphen"],
      ["a--b", "bad_hyphen"],
    ] as const) {
      expect(nameInput(name)).toEqual({ ok: false, reason });
      expect(nameMappingKey(name)).toEqual({ ok: false, reason });
    }
  });
});

describe("the builders", () => {
  it("register: the name, then the kind and field of work as u8", () => {
    const r = registerInputs("abc", "business", "plumbing");
    expect(r).toEqual({ ok: true, value: { program: "kalux_names_v1", function: "register", inputs: ["6513249field", "1u8", "4u8"] } });
    expect(registerInputs("ana-k", "person", "none")).toEqual({ ok: true, value: { program: "kalux_names_v1", function: "register", inputs: ["460322860641field", "2u8", "0u8"] } });
    if (r.ok) expectConforms(NAMES_FUNCTIONS.register, r.value.inputs, STRUCTS);
  });

  it("register refuses a bad name, an unknown kind or field, and a kind and field that do not fit", () => {
    expect(registerInputs("ab", "business", "plumbing")).toEqual({ ok: false, reason: "too_short" });
    expect(registerInputs("abc", "robot" as never, "plumbing")).toEqual({ ok: false, reason: "bad_kind" });
    expect(registerInputs("abc", "business", "knitting" as never)).toEqual({ ok: false, reason: "bad_field_of_work" });
    expect(registerInputs("abc", "business", "none")).toEqual({ ok: false, reason: "kind_and_field_do_not_fit" });
    expect(registerInputs("abc", "person", "plumbing")).toEqual({ ok: false, reason: "kind_and_field_do_not_fit" });
  });

  it("the rest: the admin's by key (claim_reserved by name), the assert functions by key", () => {
    expect(releaseInputs()).toEqual({ program: "kalux_names_v1", function: "release", inputs: [] });
    expect(openRegistrationInputs()).toEqual({ program: "kalux_names_v1", function: "open_registration", inputs: [] });
    expect(NAMES_FUNCTIONS.open_registration.admin).toBe(true);
    expectConforms(NAMES_FUNCTIONS.open_registration, openRegistrationInputs().inputs, STRUCTS);
    expect(reserveInputs("kalux")).toEqual({ ok: true, value: { program: "kalux_names_v1", function: "reserve", inputs: [KALUX_KEY] } });
    expect(unreserveInputs("kalux")).toEqual({ ok: true, value: { program: "kalux_names_v1", function: "unreserve", inputs: [KALUX_KEY] } });
    expect(reserveForInputs("kalux", BEN)).toEqual({ ok: true, value: { program: "kalux_names_v1", function: "reserve_for", inputs: [KALUX_KEY, BEN] } });
    expect(claimReservedInputs("kalux", "business", "computers")).toEqual({ ok: true, value: { program: "kalux_names_v1", function: "claim_reserved", inputs: ["517366112619field", "1u8", "36u8"] } });
    expect(assertBusinessInputs("abc", ANA)).toEqual({ ok: true, value: { program: "kalux_names_v1", function: "assert_business", inputs: [ABC_KEY, ANA] } });
    expect(assertPersonInputs("abc", BEN)).toEqual({ ok: true, value: { program: "kalux_names_v1", function: "assert_person", inputs: [ABC_KEY, BEN] } });
    for (const fn of ["reserve", "reserve_many", "reserve_for", "unreserve", "claim_reserved", "assert_business", "assert_person"] as const) {
      const r =
        fn === "reserve" ? reserveInputs("abc")
        : fn === "reserve_many" ? reserveManyInputs(["abc", "kalux"])
        : fn === "reserve_for" ? reserveForInputs("abc", ANA)
        : fn === "unreserve" ? unreserveInputs("abc")
        : fn === "claim_reserved" ? claimReservedInputs("abc", "person", "none")
        : fn === "assert_business" ? assertBusinessInputs("abc", ANA)
        : assertPersonInputs("abc", ANA);
      expect(r.ok).toBe(true);
      if (r.ok) expectConforms(NAMES_FUNCTIONS[fn], r.value.inputs, STRUCTS);
    }
    expect(reserveInputs("A")).toEqual({ ok: false, reason: "bad_character" });
    expect(unreserveInputs("x")).toEqual({ ok: false, reason: "too_short" });
    expect(claimReservedInputs("kalux", "person", "plumbing")).toEqual({ ok: false, reason: "kind_and_field_do_not_fit" });
    expect(assertBusinessInputs("abc", "aleo1nope")).toEqual({ ok: false, reason: "bad_address" });
    expect(assertPersonInputs("a_c", ANA)).toEqual({ ok: false, reason: "bad_character" });
    expect(reserveForInputs("abc", "aleo1nope")).toEqual({ ok: false, reason: "bad_address" });
    expect(reserveForInputs("abc", "aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc")).toEqual({ ok: false, reason: "bad_address" });
    expect(reserveForInputs("Abc", ANA)).toEqual({ ok: false, reason: "bad_character" });
  });

  it("reserve_many: 1 to 16 keys, in order, the empty slots zero", () => {
    const r = reserveManyInputs(["kalux", "abc"]);
    expect(r).toEqual({ ok: true, value: { program: "kalux_names_v1", function: "reserve_many", inputs: [`[${[KALUX_KEY, ABC_KEY, ...Array(14).fill("0field")].join(", ")}]`] } });
    const full = reserveManyInputs(Array.from({ length: 16 }, (_, i) => `name-${i}`));
    expect(full.ok && full.value.inputs[0]!.includes("0field")).toBe(false);
    expect(reserveManyInputs([])).toEqual({ ok: false, reason: "no_names" });
    expect(reserveManyInputs(Array.from({ length: 17 }, (_, i) => `name-${i}`))).toEqual({ ok: false, reason: "too_many_names" });
    expect(reserveManyInputs(["abc", "A"])).toEqual({ ok: false, reason: "bad_character" });
  });
});

/** An explorer whose names mappings answer from `values` (mapping/key => reply); anything else is unset. */
function names(values: Record<string, Reply>) {
  return testExplorer((url) => {
    const path = url.startsWith(PROGRAM_PATH) ? url.slice(PROGRAM_PATH.length) : "";
    return [values[path] ?? json(null)];
  });
}

const read = async <T>(values: Record<string, Reply>, fn: (ctx: { explorer: ReturnType<typeof names>["explorer"]; table: typeof DEPLOYED_TABLE }) => Promise<T>) => {
  const { explorer, vc, net } = names(values);
  const r = await drive(fn({ explorer, table: DEPLOYED_TABLE }), vc);
  return { r, net };
};

describe("the readers", () => {
  it("owner_of by the name's key; name_of gives the key, never a name", async () => {
    expect((await read({ "owner_of/76993510506104957914822134448200441275707179168022897948396624213565469632field": json(ANA) }, (c) => readOwnerOf(c, "kalux"))).r).toEqual({ ok: true, value: ANA });
    expect((await read({}, (c) => readOwnerOf(c, "kalux"))).r).toEqual({ ok: true, value: null });
    expect((await read({ [`name_of/${ANA}`]: json("76993510506104957914822134448200441275707179168022897948396624213565469632field") }, (c) => readNameOf(c, ANA))).r).toEqual({ ok: true, value: 76993510506104957914822134448200441275707179168022897948396624213565469632n });
  });

  it("a key the program could not have stored is bad_value", async () => {
    for (const bad of ["0field", `${1n << 248n}field`, "5u8", "{ a: 1field }"]) {
      const { r } = await read({ [`name_of/${ANA}`]: json(bad) }, (c) => readNameOf(c, ANA));
      expect(r.ok, bad).toBe(false);
      expect(!r.ok && r.reason, bad).toBe("bad_value");
    }
    expect((await read({ "owner_of/76993510506104957914822134448200441275707179168022897948396624213565469632field": json("76993510506104957914822134448200441275707179168022897948396624213565469632field") }, (c) => readOwnerOf(c, "kalux"))).r).toMatchObject({ ok: false, reason: "bad_value" });
  });

  it("info, strictly, as the explorer returns a struct", async () => {
    const info = (kind: number, field: number, extra = "") => json(`{\n  kind: ${kind}u8,\n  field_of_work: ${field}u8,\n  registered_at: 20614010u32${extra}\n}`);
    expect((await read({ "info/347245478966234107304975183624799480131000846743421429385827536751456574004field": info(1, 4) }, (c) => readNameInfo(c, "abc"))).r).toEqual({ ok: true, value: { kind: "business", fieldOfWorkCode: 4, fieldOfWork: "plumbing", registeredAt: 20614010 } });
    expect((await read({ "info/347245478966234107304975183624799480131000846743421429385827536751456574004field": info(2, 0) }, (c) => readNameInfo(c, "abc"))).r).toEqual({ ok: true, value: { kind: "person", fieldOfWorkCode: 0, fieldOfWork: "none", registeredAt: 20614010 } });
    // A code the program allows and this app's list does not have yet.
    expect((await read({ "info/347245478966234107304975183624799480131000846743421429385827536751456574004field": info(1, 200) }, (c) => readNameInfo(c, "abc"))).r).toEqual({ ok: true, value: { kind: "business", fieldOfWorkCode: 200, fieldOfWork: null, registeredAt: 20614010 } });
    for (const bad of [info(1, 0), info(2, 3), info(3, 1), info(0, 0), info(1, 4, ",\n  extra: 1u8"), json("{ field_of_work: 4u8, kind: 1u8, registered_at: 1u32 }"), json("{ kind: 1u16, field_of_work: 4u8, registered_at: 1u32 }"), json("1u8")]) {
      expect((await read({ "info/347245478966234107304975183624799480131000846743421429385827536751456574004field": bad }, (c) => readNameInfo(c, "abc"))).r).toMatchObject({ ok: false, reason: "bad_value" });
    }
  });

  it("account_kind, reserved, reserved_for", async () => {
    expect((await read({ [`account_kind/${ANA}`]: json("2u8") }, (c) => readAccountKind(c, ANA))).r).toEqual({ ok: true, value: "person" });
    expect((await read({}, (c) => readAccountKind(c, ANA))).r).toEqual({ ok: true, value: null });
    expect((await read({ [`account_kind/${ANA}`]: json("7u8") }, (c) => readAccountKind(c, ANA))).r).toMatchObject({ ok: false, reason: "bad_value" });
    expect((await read({ "reserved/76993510506104957914822134448200441275707179168022897948396624213565469632field": json("true") }, (c) => readReserved(c, "kalux"))).r).toEqual({ ok: true, value: true });
    expect((await read({}, (c) => readReserved(c, "kalux"))).r).toEqual({ ok: true, value: false });
    expect((await read({ "reserved/76993510506104957914822134448200441275707179168022897948396624213565469632field": json("false") }, (c) => readReserved(c, "kalux"))).r).toMatchObject({ ok: false, reason: "bad_value" });
    expect((await read({ "reserved_for/76993510506104957914822134448200441275707179168022897948396624213565469632field": json(BEN) }, (c) => readReservedFor(c, "kalux"))).r).toEqual({ ok: true, value: BEN });
    expect((await read({}, (c) => readReservedFor(c, "kalux"))).r).toEqual({ ok: true, value: null });
    expect((await read({ "reserved_for/76993510506104957914822134448200441275707179168022897948396624213565469632field": json("true") }, (c) => readReservedFor(c, "kalux"))).r).toMatchObject({ ok: false, reason: "bad_value" });
  });

  it("registration_open: false until the admin opens it, read at 0u8", async () => {
    expect((await read({}, (c) => readRegistrationOpen(c))).r).toEqual({ ok: true, value: false });
    const open = await read({ "registration_open/0u8": json("true") }, (c) => readRegistrationOpen(c));
    expect(open.r).toEqual({ ok: true, value: true });
    expect(open.net.calls.some((c) => c.url.endsWith("/registration_open/0u8"))).toBe(true);
    for (const bad of ["false", "1u8", "0field"]) {
      expect((await read({ "registration_open/0u8": json(bad) }, (c) => readRegistrationOpen(c))).r, bad).toMatchObject({ ok: false, reason: "bad_value" });
    }
    const { explorer, vc, net } = names({});
    expect(await drive(readRegistrationOpen({ explorer, table: buildProgramTable("testnet", {}) }), vc)).toEqual({ ok: false, reason: "not_deployed", program: "kalux_names_v1" });
    expect(net.calls).toHaveLength(0);
  });

  it("released, with the end of the hold at the program's own comparison", async () => {
    const { r } = await read({ "released/76993510506104957914822134448200441275707179168022897948396624213565469632field": json(`{\n  by: ${ANA},\n  height: 100u32\n}`) }, (c) => readRelease(c, "kalux"));
    expect(r).toEqual({ ok: true, value: { by: ANA, height: 100, holdEndsAt: 100 + RELEASE_HOLD_BLOCKS } });
    if (r.ok && r.value) {
      expect(holdIsOver(r.value, 100 + RELEASE_HOLD_BLOCKS - 1)).toBe(false);
      expect(holdIsOver(r.value, 100 + RELEASE_HOLD_BLOCKS)).toBe(true);
    }
    expect((await read({ "released/76993510506104957914822134448200441275707179168022897948396624213565469632field": json(`{ height: 100u32, by: ${ANA} }`) }, (c) => readRelease(c, "kalux"))).r).toMatchObject({ ok: false, reason: "bad_value" });
  });

  it("refuses a bad key before any request, says when the program is not deployed, and passes a read's failure on", async () => {
    const bad = await read({}, (c) => readOwnerOf(c, "A"));
    expect(bad.r).toEqual({ ok: false, reason: "bad_input", problem: "bad_character" });
    const badAddress = await read({}, (c) => readNameOf(c, "aleo1xyz"));
    expect(badAddress.r).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
    expect(bad.net.calls.length + badAddress.net.calls.length).toBe(0);
    const { explorer, vc, net } = names({});
    const undeployed = await drive(readOwnerOf({ explorer, table: buildProgramTable("testnet", {}) }, "kalux"), vc);
    expect(undeployed).toEqual({ ok: false, reason: "not_deployed", program: "kalux_names_v1" });
    // The network's own table: nothing is deployed today.
    expect(await drive(readOwnerOf({ explorer }, "kalux"), vc)).toEqual({ ok: false, reason: "not_deployed", program: "kalux_names_v1" });
    expect(net.calls).toHaveLength(0);
    expect((await read({ "owner_of/76993510506104957914822134448200441275707179168022897948396624213565469632field": status(403) }, (c) => readOwnerOf(c, "kalux"))).r).toMatchObject({ ok: false, reason: "http_error", status: 403 });
  });
});
