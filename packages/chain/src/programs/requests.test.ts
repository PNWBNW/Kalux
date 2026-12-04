import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type FunctionSpec, inputSpecs } from "../function_table";
import { buildProgramTable } from "../program_table";
import { BASE, type Reply, drive, expectConforms, json, leoFunctions, leoMappings, leoSource, leoStructs, status, testExplorer } from "../test_support";
import { parseValue } from "../value";
import { packedInput } from "./packed_struct";
import {
  ANSWER_KEY_BYTES,
  ANSWER_KEY_MIN_BYTES,
  ANSWER_KEY_STRUCT,
  ANSWER_REF_STRUCT,
  ANSWER_SLOT_STRUCT,
  ANSWER_STRUCT,
  REPLY_BYTES,
  REPLY_STRUCT,
  REQUEST_BLOCKS_PER_DAY,
  REQUEST_BODY_BYTES,
  REQUEST_BODY_STRUCT,
  REQUEST_CLOSED,
  REQUEST_FIELD_SLOT_STRUCT,
  REQUEST_ID_TAG,
  REQUEST_MAX_DAYS,
  REQUEST_OPEN,
  REQUEST_REMOVED,
  REQUEST_STRUCT,
  REQUESTS_FUNCTIONS,
  REQUESTS_MAPPINGS,
  SETTING_REQUEST_FEE,
  answerRefText,
  answerRequestInputs,
  answerSlotText,
  closeRequestInputs,
  decodeAnswerValue,
  decodeRequestValue,
  postRequestInputs,
  readAnswer,
  readAnswersPage,
  readFieldRequests,
  readRequest,
  readRequestBoardPage,
  readRequestSettings,
  removeRequestInputs,
  requestFieldSlotText,
  requestId,
  requestSecretFrom,
  setRequestFeeInputs,
  takesAnswers,
} from "./requests";

const ANA = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const BEN = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const SOURCE = leoSource("kalux_requests_v1");
const STRUCTS = leoStructs(SOURCE);
const constant = (name: string) => new RegExp(`const ${name}: \\w+ = ([^;]+);`).exec(SOURCE)?.[1]?.trim();
const pairs = (struct: object) => Object.entries(struct);
const TABLE = buildProgramTable("testnet", { kalux_requests_v1: { edition: 0, sha256: "5".repeat(64) } });
/** The ids of the secrets 1 and 2, as the program's Leo tests assert them. */
const ID1 = 259474991858178432164543585519279078870310383946620546548705907429573731295n;
const ID2 = 369582122463774265110664652024198162378412514625764099836385074031917346154n;
const KEY = new Uint8Array(33).fill(3);
const BODY = new TextEncoder().encode("Fix a leaking tap, north Portland, this week.");
const SEALED = new Uint8Array(200).map((_, i) => (i * 7 + 1) & 0xff);

describe("the tables match the program's source", () => {
  it("every function and its inputs, every mapping, every struct", () => {
    expect(leoFunctions(SOURCE)).toEqual(Object.fromEntries(Object.entries(REQUESTS_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, inputSpecs(v)])));
    expect(leoFunctions(SOURCE).post![0]).toEqual({ name: "secret", type: "field", visibility: "private" });
    expect(leoFunctions(SOURCE).close![0]).toEqual({ name: "secret", type: "field", visibility: "private" });
    expect(leoMappings(SOURCE)).toEqual(REQUESTS_MAPPINGS);
    expect(STRUCTS).toEqual({
      Request: pairs(REQUEST_STRUCT),
      Body: pairs(REQUEST_BODY_STRUCT),
      AnswerKey: pairs(ANSWER_KEY_STRUCT),
      Reply: pairs(REPLY_STRUCT),
      Answer: pairs(ANSWER_STRUCT),
      AnswerRef: pairs(ANSWER_REF_STRUCT),
      AnswerSlot: pairs(ANSWER_SLOT_STRUCT),
      FieldSlot: pairs(REQUEST_FIELD_SLOT_STRUCT),
    });
  });

  it("the constants", () => {
    expect(constant("OPEN")).toBe(`${REQUEST_OPEN}u8`);
    expect(constant("CLOSED")).toBe(`${REQUEST_CLOSED}u8`);
    expect(constant("REMOVED")).toBe(`${REQUEST_REMOVED}u8`);
    expect(constant("BLOCKS_PER_DAY")).toBe("28_800u32");
    expect(REQUEST_BLOCKS_PER_DAY).toBe(28_800);
    expect(constant("MAX_DAYS")).toBe(`${REQUEST_MAX_DAYS}u8`);
    expect(constant("BODY_BYTES")).toBe(`${REQUEST_BODY_BYTES}u16`);
    expect(constant("MIN_KEY_BYTES")).toBe(`${ANSWER_KEY_MIN_BYTES}u16`);
    expect(constant("KEY_BYTES")).toBe(`${ANSWER_KEY_BYTES}u16`);
    expect(constant("REPLY_BYTES")).toBe(`${REPLY_BYTES}u16`);
    expect(constant("REQUEST_FEE")).toBe(`${SETTING_REQUEST_FEE}u8`);
    expect([REQUEST_BODY_BYTES, ANSWER_KEY_BYTES, REPLY_BYTES]).toEqual([48 * 31, 52 * 31, 96 * 31]);
    // A one-byte algorithm code, a compressed P-256 key (33 bytes) and an ML-KEM-1024
    // encapsulation key (1,568 bytes) fit, with 10 bytes to spare.
    expect(ANSWER_KEY_BYTES).toBeGreaterThanOrEqual(1 + 33 + 1_568);
    // The tag, as bytes in the source.
    const tag = /const REQUEST_ID_TAG: \[u8; (\d+)\] = \[([^\]]+)\]/.exec(SOURCE)!;
    expect(Number(tag[1])).toBe(REQUEST_ID_TAG.length);
    expect(tag[2]!.split(",").map((s) => s.trim()).filter((s) => s !== "").map((s) => String.fromCharCode(Number.parseInt(s, 10))).join("")).toBe(REQUEST_ID_TAG);
  });
});

describe("a request's id", () => {
  it("is the program's: the vectors its Leo tests assert", () => {
    expect(requestId(1n)).toEqual({ ok: true, value: ID1 });
    expect(requestId(2n)).toEqual({ ok: true, value: ID2 });
    const tests = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "programs", "kalux_requests_v1", "tests", "test_kalux_requests_v1.leo"), "utf8");
    expect(tests).toContain(`const ID1: field = ${ID1}field;`);
    expect(tests).toContain(`const ID2: field = ${ID2}field;`);
  });

  it("refuses what the program refuses", () => {
    expect(requestId(0n)).toEqual({ ok: false, reason: "bad_secret" });
    expect(requestId(1n << 248n)).toEqual({ ok: false, reason: "bad_secret" });
    expect(requestId(-1n)).toEqual({ ok: false, reason: "bad_secret" });
    expect(requestId((1n << 248n) - 1n).ok).toBe(true);
  });

  it("a secret from 31 bytes", () => {
    const one = new Uint8Array(31);
    one[0] = 1;
    expect(requestSecretFrom(one)).toEqual({ ok: true, value: 1n });
    expect(requestSecretFrom(new Uint8Array(31))).toEqual({ ok: false, reason: "bad_secret" });
    expect(requestSecretFrom(new Uint8Array(32).fill(1))).toEqual({ ok: false, reason: "bad_secret" });
  });
});

describe("input builders", () => {
  it("post: the secret first, as a field, then the public inputs, in order and type", () => {
    const r = postRequestInputs(1n, 4, KEY, 7, BODY);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.function).toBe("post");
    expectConforms(REQUESTS_FUNCTIONS.post, r.value.inputs, STRUCTS);
    expect(r.value.inputs[0]).toBe("1field");
    expect(r.value.inputs[1]).toBe("4u8");
    expect(r.value.inputs[3]).toBe("7u8");
    expect(postRequestInputs(1n, 4, new Uint8Array(ANSWER_KEY_BYTES), REQUEST_MAX_DAYS, new Uint8Array(REQUEST_BODY_BYTES)).ok).toBe(true);
  });

  it("post refuses what the program would refuse", () => {
    expect(postRequestInputs(0n, 4, KEY, 7, BODY)).toEqual({ ok: false, reason: "bad_secret" });
    expect(postRequestInputs(1n << 248n, 4, KEY, 7, BODY)).toEqual({ ok: false, reason: "bad_secret" });
    expect(postRequestInputs(1n, 0, KEY, 7, BODY)).toEqual({ ok: false, reason: "bad_field_of_work" });
    expect(postRequestInputs(1n, 256, KEY, 7, BODY)).toEqual({ ok: false, reason: "bad_field_of_work" });
    expect(postRequestInputs(1n, 4, new Uint8Array(32), 7, BODY)).toEqual({ ok: false, reason: "key_too_short" });
    expect(postRequestInputs(1n, 4, new Uint8Array(ANSWER_KEY_BYTES + 1), 7, BODY)).toEqual({ ok: false, reason: "key_too_long" });
    expect(postRequestInputs(1n, 4, KEY, 0, BODY)).toEqual({ ok: false, reason: "bad_days" });
    expect(postRequestInputs(1n, 4, KEY, 31, BODY)).toEqual({ ok: false, reason: "bad_days" });
    expect(postRequestInputs(1n, 4, KEY, 7, new Uint8Array(0))).toEqual({ ok: false, reason: "body_too_short" });
    expect(postRequestInputs(1n, 4, KEY, 7, new Uint8Array(REQUEST_BODY_BYTES + 1))).toEqual({ ok: false, reason: "body_too_long" });
  });

  it("close, answer and the admin's functions", () => {
    expect(closeRequestInputs(2n)).toEqual({ ok: true, value: { program: "kalux_requests_v1", function: "close", inputs: ["2field"] } });
    expect(closeRequestInputs(0n)).toEqual({ ok: false, reason: "bad_secret" });
    const a = answerRequestInputs(ID1, SEALED);
    expect(a.ok).toBe(true);
    if (a.ok) expectConforms(REQUESTS_FUNCTIONS.answer, a.value.inputs, STRUCTS);
    expect(answerRequestInputs(ID1, new Uint8Array(0))).toEqual({ ok: false, reason: "reply_too_short" });
    expect(answerRequestInputs(ID1, new Uint8Array(REPLY_BYTES + 1))).toEqual({ ok: false, reason: "reply_too_long" });
    expect(answerRequestInputs(ID1, new Uint8Array(REPLY_BYTES)).ok).toBe(true);
    expect(answerRequestInputs(1n << 248n, SEALED)).toEqual({ ok: false, reason: "bad_request_id" });
    expect(removeRequestInputs(ID1)).toEqual({ ok: true, value: { program: "kalux_requests_v1", function: "remove", inputs: [`${ID1}field`] } });
    expect(setRequestFeeInputs(0)).toMatchObject({ ok: true, value: { inputs: ["0u64"] } });
    expect(setRequestFeeInputs(-1)).toEqual({ ok: false, reason: "bad_fee" });
  });
});

// Reading

const REQUESTS = `${BASE}/program/kalux_requests_v1.aleo/mapping/`;
const packed = (bytes: Uint8Array, fields: number, min: number, max: number) => {
  const p = packedInput(bytes, { fields, min, max });
  if (!p.ok) throw new Error(p.reason);
  return p.value;
};
const bodyText = () => packed(BODY, 48, 1, REQUEST_BODY_BYTES);
const keyText = () => packed(KEY, 52, ANSWER_KEY_MIN_BYTES, ANSWER_KEY_BYTES);
const replyWords = () => {
  const p = packed(SEALED, 96, 1, REPLY_BYTES);
  return /words: (\[.*\])/.exec(p)![1]!;
};

type Fields = { field_of_work: string; posted_at: string; updated_at: string; expires_at: string; status: string };
const requestText = (over: Partial<Fields> = {}) => {
  const f: Fields = { field_of_work: "4u8", posted_at: "100u32", updated_at: "100u32", expires_at: `${100 + 7 * REQUEST_BLOCKS_PER_DAY}u32`, status: "1u8", ...over };
  return `{ ${Object.entries(f).map(([k, v]) => `${k}: ${v}`).join(", ")} }`;
};
const answerText = (over: Record<string, string> = {}) => {
  const f = { business_key: "77field", answered_at: "120u32", length: `${SEALED.length}u16`, words: replyWords(), ...over };
  return `{ ${Object.entries(f).map(([k, v]) => `${k}: ${v}`).join(", ")} }`;
};

function chain(values: Record<string, Reply>) {
  return testExplorer((url) => {
    if (url.startsWith(REQUESTS)) {
      const [mapping, key] = url.slice(REQUESTS.length).split("/");
      return [values[`${mapping}/${decodeURIComponent(key!)}`] ?? json(null)];
    }
    return [status(404)];
  });
}

const stored = (id = ID1, over: Partial<Fields> = {}) => ({
  [`requests/${id}field`]: json(requestText(over)),
  [`bodies/${id}field`]: json(bodyText()),
  [`answer_keys/${id}field`]: json(keyText()),
});

async function one(values: Record<string, Reply>, id = ID1) {
  const { explorer, vc } = chain(values);
  return drive(readRequest({ explorer, table: TABLE }, id), vc);
}

describe("reading one request", () => {
  it("decodes the request, its body and its answer key", async () => {
    expect(await one(stored())).toEqual({
      ok: true,
      value: { id: ID1, fieldOfWork: 4, postedAt: 100, updatedAt: 100, expiresAt: 100 + 7 * 28_800, stored: "open", body: BODY, answerKey: KEY },
    });
  });

  it("null when there is none; refuses bad input; not deployed", async () => {
    expect(await one({})).toEqual({ ok: true, value: null });
    const { explorer, vc } = chain({});
    expect(await drive(readRequest({ explorer, table: TABLE }, -1n), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_request_id" });
    expect(await drive(readRequest({ explorer }, ID1), vc)).toEqual({ ok: false, reason: "not_deployed", program: "kalux_requests_v1" });
  });

  it("refuses a malformed request", async () => {
    const bad = (over: Partial<Fields>) => one(stored(ID1, over));
    expect(await bad({ status: "0u8" })).toEqual({ ok: false, reason: "bad_value", problem: "bad_status" });
    expect(await bad({ status: "4u8" })).toEqual({ ok: false, reason: "bad_value", problem: "bad_status" });
    expect(await bad({ field_of_work: "0u8" })).toEqual({ ok: false, reason: "bad_value", problem: "bad_field_of_work" });
    expect(await bad({ updated_at: "99u32" })).toEqual({ ok: false, reason: "bad_value", problem: "bad_heights" });
    // Open, yet changed after posting: only close and remove change updated_at, and both change the status.
    expect(await bad({ updated_at: "101u32" })).toEqual({ ok: false, reason: "bad_value", problem: "bad_heights" });
    expect(await bad({ updated_at: "101u32", status: "2u8" })).toMatchObject({ ok: true, value: { stored: "closed", updatedAt: 101 } });
    expect(await bad({ updated_at: "101u32", status: "3u8" })).toMatchObject({ ok: true, value: { stored: "removed", updatedAt: 101 } });
    expect(await bad({ expires_at: "100u32" })).toEqual({ ok: false, reason: "bad_value", problem: "bad_expiry" });
    expect(await bad({ expires_at: `${101 + 28_800}u32` })).toEqual({ ok: false, reason: "bad_value", problem: "bad_expiry" });
    expect(await bad({ expires_at: `${100 + 31 * 28_800}u32` })).toEqual({ ok: false, reason: "bad_value", problem: "bad_expiry" });
    expect(await bad({ posted_at: "100u64" })).toEqual({ ok: false, reason: "bad_value", problem: "wrong_type" });
  });

  it("refuses a missing or malformed body or key", async () => {
    const { [`answer_keys/${ID1}field`]: _, ...noKey } = stored();
    expect(await one(noKey)).toEqual({ ok: false, reason: "bad_value", problem: "answer_key_missing" });
    const zeros = (n: number) => `[${Array(n).fill("0field").join(", ")}]`;
    expect(await one({ ...stored(), [`answer_keys/${ID1}field`]: json(`{ length: 32u16, words: ${zeros(52)} }`) })).toEqual({ ok: false, reason: "bad_value", problem: "bad_length" });
    expect(await one({ ...stored(), [`answer_keys/${ID1}field`]: json(`{ length: 33u16, words: ${zeros(48)} }`) })).toEqual({ ok: false, reason: "bad_value", problem: "wrong_type" });
    expect(await one({ ...stored(), [`bodies/${ID1}field`]: json(`{ length: 2u16, words: [${["16777215field", ...Array(47).fill("0field")].join(", ")}] }`) })).toEqual({ ok: false, reason: "bad_value", problem: "bad_packing" });
  });
});

describe("answers", () => {
  it("one answer, and a request's answers page", async () => {
    const values = {
      [`answers/${answerRefText(ID1, ANA)}`]: json(answerText()),
      [`answers/${answerRefText(ID1, BEN)}`]: json(answerText({ length: "0u16" })),
      [`answer_count/${ID1}field`]: json("3u32"),
      [`answer_at/${answerSlotText(ID1, 0)}`]: json(ANA),
      [`answer_at/${answerSlotText(ID1, 1)}`]: json(BEN),
      [`answer_at/${answerSlotText(ID1, 2)}`]: json("5field"),
    };
    const { explorer, vc } = chain(values);
    expect(await drive(readAnswer({ explorer, table: TABLE }, ID1, ANA), vc)).toEqual({ ok: true, value: { request: ID1, business: ANA, businessKey: 77n, answeredAt: 120, sealed: SEALED } });
    expect(await drive(readAnswer({ explorer, table: TABLE }, ID2, ANA), vc)).toEqual({ ok: true, value: null });
    expect(await drive(readAnswer({ explorer, table: TABLE }, ID1, "x"), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
    const page = await drive(readAnswersPage({ explorer, table: TABLE }, ID1, { size: 10 }), vc);
    expect(page).toMatchObject({
      ok: true,
      value: { total: 3, entries: [{ kind: "gap", reason: "bad_id" }, { kind: "gap", reason: "bad_item" }, { kind: "item", item: { business: ANA, sealed: SEALED } }] },
    });
  });

  it("the answer decoder refuses what the program could not have stored", () => {
    const v = (t: string) => {
      const p = parseValue(t);
      if (!p.ok) throw new Error(t);
      return p.value;
    };
    expect(decodeAnswerValue(v(answerText())).ok).toBe(true);
    expect(decodeAnswerValue(v(answerText({ length: "2977u16" })))).toEqual({ ok: false, reason: "bad_length" });
    expect(decodeAnswerValue(v(answerText({ business_key: `${1n << 248n}field` })))).toEqual({ ok: false, reason: "bad_business_key" });
    expect(decodeAnswerValue(v(answerText({ length: "199u16" })))).toEqual({ ok: false, reason: "bad_packing" });
    expect(decodeAnswerValue(v(answerText({ answered_at: "1u8" })))).toEqual({ ok: false, reason: "wrong_type" });
  });
});

describe("pages, state and settings", () => {
  it("the board and one field, newest first", async () => {
    const values = {
      "board_count/0u8": json("2u32"),
      "board_at/0u32": json(`${ID1}field`),
      "board_at/1u32": json(`${ID2}field`),
      ...stored(ID1),
      ...stored(ID2, { status: "2u8" }),
      "field_count/4u8": json("1u32"),
      [`field_at/${requestFieldSlotText(4, 0)}`]: json(`${ID1}field`),
    };
    const { explorer, vc } = chain(values);
    expect(await drive(readRequestBoardPage({ explorer, table: TABLE }, { size: 5 }), vc)).toMatchObject({
      ok: true,
      value: { total: 2, entries: [{ kind: "item", item: { id: ID2, stored: "closed" } }, { kind: "item", item: { id: ID1, stored: "open" } }], next: null },
    });
    expect(await drive(readFieldRequests({ explorer, table: TABLE }, 4, { size: 5 }), vc)).toMatchObject({ ok: true, value: { total: 1, entries: [{ item: { id: ID1 } }] } });
    expect(await drive(readFieldRequests({ explorer, table: TABLE }, 256, { size: 5 }), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_field_of_work" });
  });

  it("takes answers while open and before its expiry", () => {
    const p = parseValue(requestText());
    if (!p.ok) throw new Error("parse");
    const r = decodeRequestValue(p.value);
    if (!r.ok) throw new Error(r.reason);
    expect(takesAnswers(r.value, 100)).toBe(true);
    expect(takesAnswers(r.value, r.value.expiresAt - 1)).toBe(true);
    expect(takesAnswers(r.value, r.value.expiresAt)).toBe(false);
    expect(takesAnswers({ ...r.value, stored: "closed" }, 100)).toBe(false);
  });

  it("the fee setting, unset 0", async () => {
    const empty = chain({});
    expect(await drive(readRequestSettings({ explorer: empty.explorer, table: TABLE }), empty.vc)).toEqual({ ok: true, value: { requestFee: 0n, postingAllowed: true } });
    const set = chain({ "settings/0u8": json("9u64") });
    expect(await drive(readRequestSettings({ explorer: set.explorer, table: TABLE }), set.vc)).toEqual({ ok: true, value: { requestFee: 9n, postingAllowed: false } });
  });
});
