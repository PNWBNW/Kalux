import { type PostingFacts, type PostingId, encodePostingBody, parsePostingId } from "@kalux/core";
import { hybridOffer, pack, toHex } from "@kalux/crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { mappingPath } from "../explorer_paths";
import { buildProgramTable } from "../program_table";
import { BASE, DEPLOYED_TABLE, type Reply, drive, expectConforms, json, leoSource, leoStructs, seeded, status, testExplorer } from "../test_support";
import {
  HIRING_ALGS_SEALABLE,
  HIRING_KEM_BYTES,
  JOBS_FUNCTIONS,
  closeInputs,
  hiringOfferOf,
  decodeHiringKemValue,
  decodePostingValue,
  fieldToPostingId,
  postInputs,
  postingIdToField,
  postingKeyText,
  postingStatusAt,
  readBoardCount,
  readBoardPage,
  readBusinessPostings,
  readJobSettings,
  readOpenCount,
  readPosting,
  removeInputs,
  setOpenCapInputs,
  setPostingFeeInputs,
  updateInputs,
} from "./jobs";
import { type ChainBody, preparePostingBody, readPostingBody, unpackPostingBytes } from "./posting_body";
import { parseValue } from "../value";

const ANA = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const BEN = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const STRUCTS = leoStructs(leoSource("kalux_jobs_v1"));
/** P-256's base point G, compressed (FIPS 186-4, D.1.2.3; y is odd). */
const G = Uint8Array.from(Buffer.from("036b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296", "hex"));
/** 31 bytes 02 01 00 ... 00, so the field is 0x0102 = 258. */
/** The last block a post may land in, as the tests send it. */
const VALID_UNTIL = 123_456;
const ID = parsePostingId(`0201${"00".repeat(29)}`).ok ? (`0201${"00".repeat(29)}` as PostingId) : (null as never);
const FACTS: PostingFacts = { fieldOfWork: "plumbing", jobKind: "full-time", placeType: "on-site", pay: { type: "hourly", currency: "usd", minCents: 2500, maxCents: 3500 } };
const FACTS_TEXT = "{ work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 1u8, pay_min: 2500u64, pay_max: 3500u64, field_of_work: 4u8 }";
const TEXT = { title: "Plumber", location: "Portland", description: "Fix pipes." };
/** The hybrid hiring key: G as its P-256 part, and the ML-KEM-768 key of a fixed seed. */
const OFFER = hybridOffer(G, new Uint8Array(64).fill(9));
const EK = OFFER.subarray(34);

const bodyBytes = (text = TEXT, key = G) => {
  const b = encodePostingBody({ hiringKey: key, ...text });
  if (!b.ok) throw new Error(b.reason);
  return b.value;
};
async function chainBody(text = TEXT): Promise<ChainBody> {
  const b = await preparePostingBody(bodyBytes(text));
  if (!b.ok) throw new Error(b.reason);
  return b.value;
}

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

describe("posting ids", () => {
  it("are the id's 31 bytes read little-endian, and back", () => {
    expect(postingIdToField(ID)).toBe(258n);
    expect(fieldToPostingId(258n)).toBe(ID);
    expect(fieldToPostingId(0n)).toBeNull();
    expect(fieldToPostingId(1n << 248n)).toBeNull();
    const random = seeded(11);
    for (let i = 0; i < 50; i++) {
      const hex = Array.from({ length: 31 }, () => Math.floor(random() * 256).toString(16).padStart(2, "0")).join("");
      const id = parsePostingId(hex);
      if (id.ok) expect(fieldToPostingId(postingIdToField(id.value))).toBe(id.value);
    }
  });

  it("a key is a struct key, sent percent-encoded", () => {
    const key = postingKeyText(ANA, 258n)!;
    expect(key).toBe(`{poster: ${ANA},id: 258field}`);
    const path = mappingPath("kalux_jobs_v1.aleo", "postings", key);
    expect(path.ok && path.value.path).toBe(`program/kalux_jobs_v1.aleo/mapping/postings/%7Bposter%3A%20${ANA}%2Cid%3A%20258field%7D`);
    // Any other spelling of a struct is refused, so nothing but this form reaches an address.
    for (const other of [`{ poster: ${ANA}, id: 258field }`, `{poster: ${ANA},id: 258field,}`, `{poster: ${ANA}.public,id: 258field}`, `{poster: ${ANA},id: [1field]}`, "{a: 1u8/..}", `{poster: ${ANA},poster: ${ANA}}`]) {
      expect(mappingPath("kalux_jobs_v1.aleo", "postings", other)).toEqual({ ok: false, reason: "bad_key" });
    }
    expect(postingKeyText("aleo1xyz", 1n)).toBeNull();
  });
});

describe("the posting body on chain", () => {
  it("packs smaller, fits 48 fields, and reads back exactly", async () => {
    const random = seeded(5);
    for (let i = 0; i < 10; i++) {
      const description = Array.from({ length: 50 + Math.floor(random() * 1500) }, () => "the quick brown fox jumps over a lazy dog "[Math.floor(random() * 42)]).join("").trim() || "x";
      const text = { title: "Job", location: "Here", description };
      const body = await chainBody(text);
      expect(body.length).toBeLessThanOrEqual(1488);
      expect(await readPostingBody(body.fields, body.length)).toEqual({ ok: true, value: { hiringKey: G, ...text } });
    }
  });

  it("refuses a body that is not one, and one that does not fit once packed", async () => {
    expect(await preparePostingBody(Uint8Array.of(1, 2, 3))).toEqual({ ok: false, reason: "bad_body" });
    const random = seeded(9);
    const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!$%&*+;=?@^_~";
    const noisy = Array.from({ length: 2000 }, () => alphabet[Math.floor(random() * alphabet.length)]).join("");
    expect(await preparePostingBody(bodyBytes({ title: "A".repeat(120), location: "B".repeat(120), description: noisy }))).toEqual({ ok: false, reason: "body_too_long" });
  });

  it("unpacking refuses broken packing, and never inflates past the limit", async () => {
    const body = bodyBytes();
    expect(await unpackPostingBytes(await pack(body))).toEqual({ ok: true, value: body });
    expect(await unpackPostingBytes(new Uint8Array(0))).toEqual({ ok: false, reason: "bad_packing" });
    expect(await unpackPostingBytes(Uint8Array.of(2, 1, 2))).toEqual({ ok: false, reason: "bad_packing" });
    expect(await unpackPostingBytes(new Uint8Array(2282))).toEqual({ ok: false, reason: "too_large" });
    expect(await unpackPostingBytes(Uint8Array.of(1, 0, 0, 0x09, 0x00, 0xff, 0xff))).toEqual({ ok: false, reason: "too_large" });
    // A bomb: a megabyte of zeros deflated, claiming to be 100 bytes.
    const zeros = new Uint8Array(1 << 20);
    const deflated = new Uint8Array(await new Response(new Blob([zeros]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
    const bomb = new Uint8Array(5 + deflated.length);
    bomb.set([1, 0, 0, 0, 100]);
    bomb.set(deflated, 5);
    expect(await unpackPostingBytes(bomb)).toEqual({ ok: false, reason: "bad_packing" });
    // Garbage after the marker, and a stated length the output does not reach.
    expect(await unpackPostingBytes(Uint8Array.of(1, 0, 0, 0, 10, 0xff, 0xfe, 0xfd))).toEqual({ ok: false, reason: "bad_packing" });
    const packed = await pack(new Uint8Array(500));
    packed[4] = (packed[4]! + 1) & 0xff;
    expect(await unpackPostingBytes(packed)).toEqual({ ok: false, reason: "bad_packing" });
  });

  it("unpacking refuses bytes after the end of the deflate stream, on every platform", async () => {
    const text = { title: "Job", location: "Here", description: "the quick brown fox jumps over the lazy dog ".repeat(14).trim() };
    const packed = await pack(bodyBytes(text));
    // The deflated form, byte for byte, pinned: a change to the packing fails here.
    expect(toHex(packed)).toBe(
      "01000002966364ce16bff8e9a18e93fb8f3dcf9e262f71f854ce5cdba8fbda78c1978596ae37661c9ac6c0ec959fc4c0e2915a94ca945e9291aa50589a999cad9054945f9ea790965fa190559a5b50ac905f965aa40092ce49acaa5448c94f5718553baa964cb500",
    );
    expect(await unpackPostingBytes(packed)).toEqual({ ok: true, value: bodyBytes(text) });
    for (const extra of [Uint8Array.of(0), Uint8Array.of(0xab), new Uint8Array(900).fill(0xab), packed.subarray(5)]) {
      const withExtra = new Uint8Array(packed.length + extra.length);
      withExtra.set(packed);
      withExtra.set(extra, packed.length);
      expect(await unpackPostingBytes(withExtra), `${extra.length} extra`).toEqual({ ok: false, reason: "bad_packing" });
    }
    // A stream cut short by a byte is refused too.
    expect(await unpackPostingBytes(packed.subarray(0, -1))).toEqual({ ok: false, reason: "bad_packing" });
    // The bodies preparePostingBody makes all read back, deflated or stored, of every length tried.
    const random = seeded(17);
    for (let i = 0; i < 40; i++) {
      const description = Array.from({ length: 1 + Math.floor(random() * 1800) }, () => "abcde fghij klmno "[Math.floor(random() * 18)]).join("").trim() || "x";
      const bytes = bodyBytes({ title: "Job", location: "Here", description });
      expect(await unpackPostingBytes(await pack(bytes))).toEqual({ ok: true, value: bytes });
    }
  });
});

describe("the builders", () => {
  it("post: the id, the business, the facts, the key, the days, the body and the last block it may land in, exactly", async () => {
    const body = await chainBody();
    const packed = await pack(bodyBytes());
    // The body is short, so deflating it does not pay and it is stored: 0x00 then the body.
    expect(packed[0]).toBe(0);
    const r = postInputs(ID, "abc", FACTS, body, OFFER, 30, VALID_UNTIL);
    const keyFields = handFields(G, 2);
    expect(keyFields[1]).toBe(`${0xc2 + 0x96 * 256}field`);
    expect(r).toEqual({
      ok: true,
      value: {
        program: "kalux_jobs_v1",
        function: "post",
        inputs: [
          "258field",
          "6513249field",
          FACTS_TEXT,
          `[${keyFields.join(", ")}]`,
          `{ alg: 1u8, length: 1184u16, words: [${handFields(EK, 51).join(", ")}] }`,
          "30u8",
          `{ length: ${packed.length}u16, words: [${handFields(packed, 48).join(", ")}] }`,
          "123456u32",
        ],
      },
    });
    if (r.ok) expectConforms(JOBS_FUNCTIONS.post, r.value.inputs, STRUCTS);
  });

  it("the README's worked example shows the facts literal the builder sends", () => {
    const readme = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "README.md"), "utf8");
    expect(readme).toContain(`| \`facts\` | \`${FACTS_TEXT}\` |`);
  });

  it("pay goes on chain as core's code, which is the program's: an hour 1, a day 2, a year 5, the whole job 6, not shown 0", async () => {
    const body = await chainBody();
    const factsOf = (pay: PostingFacts["pay"]) => {
      const r = updateInputs(ID, { ...FACTS, pay }, body, OFFER, 5);
      if (!r.ok) throw new Error(r.reason);
      expectConforms(JOBS_FUNCTIONS.update, r.value.inputs, STRUCTS);
      return r.value.inputs[1];
    };
    expect(factsOf({ type: "hourly", currency: "usd", minCents: 2500, maxCents: 3500 })).toBe(FACTS_TEXT);
    expect(factsOf({ type: "yearly", currency: "usd", minCents: 5_000_000, maxCents: 6_000_000 })).toBe("{ work_kind: 1u8, place: 1u8, pay_type: 5u8, currency: 1u8, pay_min: 5000000u64, pay_max: 6000000u64, field_of_work: 4u8 }");
    expect(factsOf({ type: "daily", currency: "usd", minCents: 20_000, maxCents: 20_000 })).toBe("{ work_kind: 1u8, place: 1u8, pay_type: 2u8, currency: 1u8, pay_min: 20000u64, pay_max: 20000u64, field_of_work: 4u8 }");
    expect(factsOf({ type: "whole-job", currency: "usd", minCents: 0, maxCents: 90_000 })).toBe("{ work_kind: 1u8, place: 1u8, pay_type: 6u8, currency: 1u8, pay_min: 0u64, pay_max: 90000u64, field_of_work: 4u8 }");
    expect(factsOf({ type: "not-shown", currency: "none", minCents: 0, maxCents: 0 })).toBe("{ work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 4u8 }");
  });

  it("update, close and the admin's three", async () => {
    const body = await chainBody();
    const u = updateInputs(ID, FACTS, body, OFFER, 1);
    expect(u.ok && [u.value.function, u.value.inputs[0], u.value.inputs[1], u.value.inputs[4]]).toEqual(["update", "258field", FACTS_TEXT, "1u8"]);
    if (u.ok) expectConforms(JOBS_FUNCTIONS.update, u.value.inputs, STRUCTS);
    expect(closeInputs(ID)).toEqual({ ok: true, value: { program: "kalux_jobs_v1", function: "close", inputs: ["258field"] } });
    expect(removeInputs(ANA, ID)).toEqual({ ok: true, value: { program: "kalux_jobs_v1", function: "remove", inputs: [ANA, "258field"] } });
    expect(removeInputs(ANA, 1n << 250n)).toEqual({ ok: true, value: { program: "kalux_jobs_v1", function: "remove", inputs: [ANA, `${1n << 250n}field`] } });
    expect(setOpenCapInputs(5)).toEqual({ ok: true, value: { program: "kalux_jobs_v1", function: "set_open_cap", inputs: ["5u64"] } });
    expect(setPostingFeeInputs(0n)).toEqual({ ok: true, value: { program: "kalux_jobs_v1", function: "set_posting_fee", inputs: ["0u64"] } });
    for (const [fn, r] of [["close", closeInputs(ID)], ["remove", removeInputs(ANA, ID)], ["set_open_cap", setOpenCapInputs(1000)], ["set_posting_fee", setPostingFeeInputs((1n << 64n) - 1n)]] as const) {
      expect(r.ok).toBe(true);
      if (r.ok) expectConforms(JOBS_FUNCTIONS[fn], r.value.inputs, STRUCTS);
    }
  });

  it("refuse what the program refuses before its on-chain code", async () => {
    const body = await chainBody();
    expect(postInputs(`00${"00".repeat(30)}` as PostingId, "abc", FACTS, body, OFFER, 5, VALID_UNTIL)).toEqual({ ok: false, reason: "bad_posting_id" });
    expect(postInputs("xyz" as PostingId, "abc", FACTS, body, OFFER, 5, VALID_UNTIL)).toEqual({ ok: false, reason: "bad_posting_id" });
    expect(postInputs(ID, "ab", FACTS, body, OFFER, 5, VALID_UNTIL)).toEqual({ ok: false, reason: "bad_name" });
    for (const days of [0, 31, 1.5, -1, Number.NaN]) expect(postInputs(ID, "abc", FACTS, body, OFFER, days, VALID_UNTIL)).toEqual({ ok: false, reason: "bad_days" });
    for (const until of [-1, 1.5, 2 ** 32, Number.NaN, Number.POSITIVE_INFINITY]) expect(postInputs(ID, "abc", FACTS, body, OFFER, 5, until)).toEqual({ ok: false, reason: "bad_valid_until" });
    expect(postInputs(ID, "abc", FACTS, body, OFFER, 5, 0).ok).toBe(true);
    expect(postInputs(ID, "abc", FACTS, body, OFFER, 5, 2 ** 32 - 1).ok).toBe(true);
    expect(updateInputs(ID, FACTS, body, OFFER, 31)).toEqual({ ok: false, reason: "bad_days" });
    const badFacts: unknown[] = [
      { ...FACTS, pay: { type: "hourly", currency: "usd", minCents: 3500, maxCents: 2500 } },
      { ...FACTS, pay: { type: "not-shown", currency: "none", minCents: 1, maxCents: 1 } },
      { ...FACTS, pay: { type: "hourly", currency: "usd", minCents: 0, maxCents: 0 } },
      { ...FACTS, pay: { type: "salary", currency: "usd", minCents: 1, maxCents: 2 } },
      { ...FACTS, fieldOfWork: "none" },
      { ...FACTS, jobKind: "gig" },
      { ...FACTS, placeType: "moon" },
      // The currency, as the program's facts_ok holds it: none with pay not shown, US dollars with pay shown.
      { ...FACTS, pay: { type: "hourly", currency: "none", minCents: 1, maxCents: 2 } },
      { ...FACTS, pay: { type: "hourly", currency: "usdcx", minCents: 1, maxCents: 2 } },
      { ...FACTS, pay: { type: "hourly", currency: "eur", minCents: 1, maxCents: 2 } },
      { ...FACTS, pay: { type: "not-shown", currency: "usd", minCents: 0, maxCents: 0 } },
    ];
    for (const f of badFacts) expect(postInputs(ID, "abc", f as PostingFacts, body, OFFER, 5, VALID_UNTIL)).toEqual({ ok: false, reason: "bad_facts" });
    const remote = await chainBody({ title: "Job", location: "", description: "Remote work." });
    expect(postInputs(ID, "abc", FACTS, remote, OFFER, 5, VALID_UNTIL)).toEqual({ ok: false, reason: "location_required" });
    expect(postInputs(ID, "abc", { ...FACTS, placeType: "remote" }, remote, OFFER, 5, VALID_UNTIL).ok).toBe(true);
    const fields = [...body.fields];
    fields[47] = 1n;
    expect(postInputs(ID, "abc", FACTS, { ...body, fields }, OFFER, 5, VALID_UNTIL)).toEqual({ ok: false, reason: "bad_body" });
    expect(postInputs(ID, "abc", FACTS, { ...body, length: 0 }, OFFER, 5, VALID_UNTIL)).toEqual({ ok: false, reason: "bad_body" });
    expect(postInputs(ID, "abc", FACTS, { ...body, length: 1489 }, OFFER, 5, VALID_UNTIL)).toEqual({ ok: false, reason: "body_too_long" });
    expect(postInputs(ID, "abc", FACTS, { ...body, fields: body.fields.slice(1) }, OFFER, 5, VALID_UNTIL)).toEqual({ ok: false, reason: "bad_body" });
    // A body put together by hand, even from a prepared one's parts, is refused: its key and fields could disagree.
    expect(postInputs(ID, "abc", FACTS, { ...body, decoded: { ...body.decoded, hiringKey: new Uint8Array(33).fill(5) } }, OFFER, 5, VALID_UNTIL)).toEqual({ ok: false, reason: "bad_body" });
    expect(postInputs(ID, "abc", FACTS, { ...body }, OFFER, 5, VALID_UNTIL)).toEqual({ ok: false, reason: "bad_body" });
    expect(Object.isFrozen(body) && Object.isFrozen(body.fields)).toBe(true);
    // The hiring key must be a hybrid offer crypto accepts, whose P-256 part is the body's key.
    const reserved = OFFER.slice();
    reserved[0] = 2;
    const otherP256 = hybridOffer(Uint8Array.from(Buffer.from("026b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296", "hex")), new Uint8Array(64).fill(9));
    for (const offer of [G, OFFER.subarray(0, 34), OFFER.subarray(0, -1), reserved, otherP256, new Uint8Array(OFFER.length), "x" as never]) {
      expect(postInputs(ID, "abc", FACTS, body, offer, 5, VALID_UNTIL)).toEqual({ ok: false, reason: "bad_hiring_key" });
      expect(updateInputs(ID, FACTS, body, offer, 5)).toEqual({ ok: false, reason: "bad_hiring_key" });
    }
    expect(removeInputs("aleo1xyz", ID)).toEqual({ ok: false, reason: "bad_address" });
    expect(removeInputs(ANA, 0n)).toEqual({ ok: false, reason: "bad_posting_id" });
    for (const cap of [0, 1001, 2.5]) expect(setOpenCapInputs(cap)).toEqual({ ok: false, reason: "bad_cap" });
    for (const fee of [-1, 1n << 64n, 0.5]) expect(setPostingFeeInputs(fee)).toEqual({ ok: false, reason: "bad_fee" });
  });
});

// Reading

const POSTED = 1_000;
const EXPIRES = POSTED + 30 * 28_800;

type PostingFields = { business: string; business_key: string; poster: string; work_kind: string; place: string; pay_type: string; currency: string; pay_min: string; pay_max: string; field_of_work: string; hiring_key: string; posted_at: string; updated_at: string; expires_at: string; status: string };

/** A `Posting` as the explorer returns it: one string, a member a line, an array spread over lines. */
function postingText(over: Partial<PostingFields> = {}, extra = ""): string {
  const [k0, k1] = handFields(G, 2);
  const m: PostingFields = {
    business: "6513249field",
    // abc's key (name_key.test.ts).
    business_key: "347245478966234107304975183624799480131000846743421429385827536751456574004field",
    poster: ANA,
    work_kind: "1u8",
    place: "1u8",
    pay_type: "1u8",
    currency: "1u8",
    pay_min: "2500u64",
    pay_max: "3500u64",
    field_of_work: "4u8",
    hiring_key: `[\n    ${k0},\n    ${k1}\n  ]`,
    posted_at: `${POSTED}u32`,
    updated_at: `${POSTED}u32`,
    expires_at: `${EXPIRES}u32`,
    status: "1u8",
    ...over,
  };
  return `{\n${Object.entries(m).map(([n, v]) => `  ${n}: ${v}`).join(",\n")}${extra}\n}`;
}

async function bodyText(text = TEXT): Promise<string> {
  const packed = await pack(bodyBytes(text));
  return `{\n  length: ${packed.length}u16,\n  words: [\n${handFields(packed, 48).map((f) => `    ${f}`).join(",\n")}\n  ]\n}`;
}

const JOBS = `${BASE}/program/kalux_jobs_v1.aleo/mapping/`;
const NAMES = `${BASE}/program/kalux_names_v1.aleo/mapping/`;
const keyOf = (poster: string, id: bigint) => postingKeyText(poster, id)!;

/** An explorer over a map of `mapping/key` (key as the program sees it) to replies; unset keys are `null`. */
function chain(values: Record<string, Reply>, height = 2_000) {
  return testExplorer((url) => {
    if (url === `${BASE}/block/height/latest`) return [json(height)];
    for (const base of [JOBS, NAMES]) {
      if (url.startsWith(base)) {
        const [mapping, key] = url.slice(base.length).split("/");
        return [values[`${base === NAMES ? "names:" : ""}${mapping}/${decodeURIComponent(key!)}`] ?? json(null)];
      }
    }
    return [status(404)];
  });
}

async function onePosting(values: Record<string, Reply>, options: { height?: number } = { height: 2_000 }) {
  const { explorer, vc } = chain(values);
  return drive(readPosting({ explorer, table: DEPLOYED_TABLE }, ANA, ID, options), vc);
}

const held = { "names:owner_of/347245478966234107304975183624799480131000846743421429385827536751456574004field": json(ANA) };
/** A `HiringKem` as the explorer returns it. */
const kemText = (alg = 1, length = 1184, words = handFields(EK, 51)) => `{\n  alg: ${alg}u8,\n  length: ${length}u16,\n  words: [\n${words.map((f) => `    ${f}`).join(",\n")}\n  ]\n}`;
const stored = async (over: Partial<PostingFields> = {}, extra = "") => ({
  [`postings/${keyOf(ANA, 258n)}`]: json(postingText(over, extra)),
  [`bodies/${keyOf(ANA, 258n)}`]: json(await bodyText()),
  [`hiring_kems/${keyOf(ANA, 258n)}`]: json(kemText()),
});

describe("reading one posting", () => {
  it("decodes the posting, its body and facts with core, and checks the name", async () => {
    const r = await onePosting({ ...(await stored()), ...held });
    expect(r).toEqual({
      ok: true,
      value: {
        key: { poster: ANA, id: ID },
        business: "abc",
        posting: { hiringKey: G, ...TEXT, ...FACTS },
        hiringOffer: OFFER,
        hiringAlg: 1,
        postedAt: POSTED,
        updatedAt: POSTED,
        expiresAt: EXPIRES,
        stored: "open",
        status: "open",
        height: 2_000,
        businessName: "held",
      },
    });
  });

  it("is open up to the block before its expiry, expired at the expiry height exactly", async () => {
    const values = { ...(await stored()), ...held };
    expect(await onePosting(values, { height: EXPIRES - 1 })).toMatchObject({ ok: true, value: { status: "open" } });
    expect(await onePosting(values, { height: EXPIRES })).toMatchObject({ ok: true, value: { status: "expired", stored: "open" } });
    expect(postingStatusAt("open", EXPIRES, EXPIRES)).toBe("expired");
    expect(postingStatusAt("open", EXPIRES, EXPIRES - 1)).toBe("open");
    expect(postingStatusAt("open", EXPIRES, 0, true)).toBe("removed");
  });

  it("reads every pay code the program allows as core's type of the same code", async () => {
    const types = ["not-shown", "hourly", "daily", "weekly", "monthly", "yearly", "whole-job"] as const;
    for (const [code, type] of types.entries()) {
      const range = code === 0 ? { currency: "0u8", pay_min: "0u64", pay_max: "0u64" } : { pay_min: "0u64", pay_max: "6000000u64" };
      expect(await onePosting({ ...(await stored({ pay_type: `${code}u8`, ...range })), ...held })).toMatchObject({
        ok: true,
        value: { posting: { pay: { type, currency: code === 0 ? "none" : "usd", minCents: 0, maxCents: code === 0 ? 0 : 6_000_000 } } },
      });
    }
  });

  it("closed and removed, from the stored status", async () => {
    expect(await onePosting({ ...(await stored({ status: "2u8", updated_at: "1500u32" })), ...held })).toMatchObject({ ok: true, value: { stored: "closed", status: "closed", updatedAt: 1500 } });
    expect(await onePosting({ ...(await stored({ status: "3u8", updated_at: "1500u32" })), ...held })).toMatchObject({ ok: true, value: { stored: "removed", status: "removed" } });
  });

  it("marks a posting whose business name its poster no longer holds", async () => {
    // Released and taken by another account after the hold, or released and not taken.
    expect(await onePosting({ ...(await stored()), "names:owner_of/347245478966234107304975183624799480131000846743421429385827536751456574004field": json(BEN) })).toMatchObject({ ok: true, value: { businessName: "not_held", status: "open" } });
    expect(await onePosting({ ...(await stored()) })).toMatchObject({ ok: true, value: { businessName: "not_held" } });
    // The names program could not be read: the posting still reads, unchecked.
    expect(await onePosting({ ...(await stored()), "names:owner_of/347245478966234107304975183624799480131000846743421429385827536751456574004field": status(403) })).toMatchObject({ ok: true, value: { businessName: "unchecked" } });
    const { explorer, vc } = chain({ ...(await stored()), ...held });
    const jobsOnly = buildProgramTable("testnet", { kalux_jobs_v1: { edition: 0, sha256: "3".repeat(64) } });
    expect(await drive(readPosting({ explorer, table: jobsOnly }, ANA, ID, { height: 1 }), vc)).toMatchObject({ ok: true, value: { businessName: "unchecked" } });
  });

  it("absent, and the height read from the chain when not given", async () => {
    expect(await onePosting({})).toEqual({ ok: true, value: null });
    expect(await onePosting({ ...(await stored()), ...held }, {})).toMatchObject({ ok: true, value: { height: 2_000 } });
  });

  it("refuses every posting the program could not have stored, or that disagrees with its body", async () => {
    const [k0] = handFields(G, 2);
    const lies: [Partial<PostingFields>, string][] = [
      [{ poster: BEN }, "poster_does_not_match_key"],
      [{ business: "0field" }, "bad_business_name"],
      [{ business: "65field" }, "bad_business_name"],
      // The name and its key must agree: another name's key, the name's own field, no key.
      [{ business_key: "76993510506104957914822134448200441275707179168022897948396624213565469632field" }, "business_key_does_not_match"],
      [{ business_key: "6513249field" }, "business_key_does_not_match"],
      [{ business_key: "0field" }, "business_key_does_not_match"],
      [{ business_key: "1u8" }, "business_key_does_not_match"],
      [{ status: "4u8" }, "bad_status"],
      [{ status: "0u8" }, "bad_status"],
      [{ updated_at: "999u32" }, "bad_heights"],
      [{ expires_at: `${POSTED + 28_799}u32`, status: "2u8" }, "bad_heights"],
      [{ expires_at: `${POSTED + 31 * 28_800}u32` }, "bad_heights"],
      [{ expires_at: `${POSTED + 28_801}u32` }, "bad_heights"],
      [{ hiring_key: `[${k0}, 65536field]` }, "bad_hiring_key"],
      [{ hiring_key: `[1field, 2field]` }, "bad_hiring_key"],
      // A code the program refuses, and amounts that break its rule for their type.
      [{ pay_type: "7u8" }, "bad_pay"],
      [{ pay_type: "0u8" }, "bad_pay"],
      // The currency, by the program's rule: 0 with pay not shown, 1 with pay shown; 2 is held.
      [{ currency: "0u8" }, "bad_pay"],
      [{ currency: "2u8" }, "bad_pay"],
      [{ currency: "3u8" }, "bad_pay"],
      [{ currency: "255u8" }, "bad_pay"],
      [{ pay_type: "0u8", currency: "1u8", pay_min: "0u64", pay_max: "0u64" }, "bad_pay"],
      [{ pay_type: "0u8", currency: "2u8", pay_min: "0u64", pay_max: "0u64" }, "bad_pay"],
      [{ currency: "1u16" }, "wrong_type"],
      [{ pay_min: "0u64", pay_max: "0u64" }, "bad_pay"],
      [{ field_of_work: "43u8" }, "bad_field_of_work"],
      [{ pay_min: "4000u64" }, "bad_pay"],
      [{ work_kind: "7u8" }, "bad_job_kind"],
      [{ field_of_work: "0u8" }, "bad_field_of_work"],
      [{ place: "1u16" }, "wrong_type"],
      [{ pay_max: `${(1n << 64n) - 1n}u64` }, "bad_pay"],
    ];
    for (const [over, problem] of lies) expect(await onePosting({ ...(await stored(over)), ...held }), problem).toEqual({ ok: false, reason: "bad_value", problem });
    expect(await onePosting({ ...(await stored({}, ",\n  extra: 1u8")), ...held })).toEqual({ ok: false, reason: "bad_value", problem: "wrong_members" });
    // A body that is missing, or carries another hiring key, or another place.
    expect(await onePosting({ [`postings/${keyOf(ANA, 258n)}`]: json(postingText()), ...held })).toEqual({ ok: false, reason: "bad_value", problem: "body_missing" });
    const otherKey = Uint8Array.from(Buffer.from("026b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296", "hex"));
    const packed = await pack(bodyBytes(TEXT, otherKey));
    const otherBody = `{ length: ${packed.length}u16, words: [${handFields(packed, 48).join(", ")}] }`;
    expect(await onePosting({ [`postings/${keyOf(ANA, 258n)}`]: json(postingText()), [`bodies/${keyOf(ANA, 258n)}`]: json(otherBody), ...held })).toEqual({ ok: false, reason: "bad_value", problem: "hiring_key_does_not_match_body" });
    const remote = { [`postings/${keyOf(ANA, 258n)}`]: json(postingText()), [`bodies/${keyOf(ANA, 258n)}`]: json(await bodyText({ title: "Job", location: "", description: "Remote." })), ...held };
    expect(await onePosting(remote)).toEqual({ ok: false, reason: "bad_value", problem: "location_required" });
    expect(await onePosting({ [`postings/${keyOf(ANA, 258n)}`]: json(postingText()), [`bodies/${keyOf(ANA, 258n)}`]: json("{ length: 0u16, words: [0field] }"), ...held })).toMatchObject({ ok: false, reason: "bad_value" });
    const padded = (await bodyText()).replace(/0field\n {2}\]/, "1field\n  ]");
    expect(await onePosting({ [`postings/${keyOf(ANA, 258n)}`]: json(postingText()), [`bodies/${keyOf(ANA, 258n)}`]: json(padded), ...held })).toEqual({ ok: false, reason: "bad_value", problem: "bad_packing" });
  });

  it("refuses a posting whose ML-KEM half is missing, of another algorithm or length, or not a key", async () => {
    const base = await stored();
    const kemKey = `hiring_kems/${keyOf(ANA, 258n)}`;
    const without = { ...base, ...held };
    delete (without as Record<string, Reply>)[kemKey];
    expect(await onePosting(without)).toEqual({ ok: false, reason: "bad_value", problem: "hiring_kem_missing" });
    const bad: [string, string][] = [
      [kemText(2, 1184), "bad_hiring_kem_length"],
      [kemText(2, 1569), "bad_hiring_kem_length"],
      [kemText(0, 1184), "bad_hiring_kem_algorithm"],
      [kemText(3, 1568), "bad_hiring_kem_algorithm"],
      [kemText(1, 1183), "bad_hiring_kem_length"],
      [kemText(1, 1568), "bad_hiring_kem_length"],
      // A non-zero field past the length.
      [kemText(1, 1184, [...handFields(EK, 39), ...Array.from({ length: 12 }, () => "1field")]), "bad_hiring_kem"],
      // Every coefficient 0xfff: fails FIPS 203's modulus check.
      [kemText(1, 1184, handFields(new Uint8Array(1184).fill(0xff), 51)), "bad_hiring_offer_bad_kem_key"],
      ["{ alg: 1u8, length: 1184u16 }", "wrong_members"],
      [kemText(1, 1184).replace("1u8", "1u16"), "wrong_type"],
    ];
    for (const [text, problem] of bad) expect(await onePosting({ ...base, ...held, [kemKey]: json(text) }), problem).toEqual({ ok: false, reason: "bad_value", problem });
    const v = parseValue(kemText());
    expect(v.ok && decodeHiringKemValue(v.value)).toEqual({ ok: true, value: { alg: 1, ek: EK } });
  });

  it("reads a posting with an ML-KEM-1024 hiring key, which this app cannot seal to yet", async () => {
    // The program accepts algorithm 2 at 1,568 bytes; crypto holds it back, so the offer is put
    // together and marked, never sealed to (apply refuses it).
    const ek1024 = new Uint8Array(1568).fill(7);
    const r = await onePosting({ ...(await stored()), ...held, [`hiring_kems/${keyOf(ANA, 258n)}`]: json(kemText(2, 1568, handFields(ek1024, 51))) });
    expect(r).toMatchObject({ ok: true, value: { hiringAlg: 2, status: "open" } });
    if (r.ok && r.value) expect(Array.from(r.value.hiringOffer)).toEqual([2, ...G, ...ek1024]);
    expect(HIRING_ALGS_SEALABLE).toEqual([1]);
    expect(HIRING_KEM_BYTES).toEqual({ 1: 1184, 2: 1568 });
    expect(hiringOfferOf(G, { alg: 2, ek: ek1024 })).toEqual({ ok: true, value: Uint8Array.from([2, ...G, ...ek1024]) });
    expect(hiringOfferOf(G, { alg: 2, ek: ek1024.subarray(1) })).toEqual({ ok: false, reason: "bad_hiring_kem" });
    expect(hiringOfferOf(G, { alg: 3, ek: ek1024 })).toEqual({ ok: false, reason: "bad_hiring_kem" });
  });

  it("refuses a bad poster or id before any request; not deployed; a failed read is passed on", async () => {
    const { explorer, vc, net } = chain({});
    expect(await drive(readPosting({ explorer, table: DEPLOYED_TABLE }, "aleo1xyz", ID), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
    expect(await drive(readPosting({ explorer, table: DEPLOYED_TABLE }, ANA, "00" as PostingId), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_posting_id" });
    expect(await drive(readPosting({ explorer }, ANA, ID), vc)).toEqual({ ok: false, reason: "not_deployed", program: "kalux_jobs_v1" });
    expect(net.calls).toHaveLength(0);
    expect(await onePosting({ [`postings/${keyOf(ANA, 258n)}`]: status(400) })).toMatchObject({ ok: false, reason: "http_error" });
  });

  it("the decoder alone, on a hostile value of every shape", () => {
    const cases: [string, string][] = [
      ["1u8", "not_a_struct"],
      ["[1u8]", "not_a_struct"],
      ["{ a: 1u8 }", "wrong_members"],
      [postingText().replace("poster", "posterx"), "wrong_members"],
      [postingText({ pay_min: "2500u128" }), "wrong_type"],
      [postingText({ expires_at: `${EXPIRES}u64` }), "wrong_type"],
    ];
    for (const [text, reason] of cases) {
      const v = parseValue(text);
      expect(v.ok, text).toBe(true);
      if (v.ok) expect(decodePostingValue(v.value), text).toEqual({ ok: false, reason });
    }
    const good = parseValue(postingText());
    expect(good.ok && decodePostingValue(good.value).ok).toBe(true);
  });
});

describe("pages of postings", () => {
  it("the board, newest first; one bad entry is a gap at its place", async () => {
    const values: Record<string, Reply> = {
      ...held,
      "board_count/0u8": json("4u32"),
      "board_at/3u32": json(`{\n  poster: ${ANA},\n  id: 258field\n}`),
      "board_at/2u32": json(`{\n  poster: ${ANA},\n  id: ${1n << 250n}field\n}`),
      "board_at/1u32": json(`{\n  poster: ${BEN},\n  id: 7field\n}`),
      "board_at/0u32": json("5u32"),
      ...(await stored()),
      [`postings/${keyOf(BEN, 7n)}`]: json(postingText({ poster: BEN })),
      [`bodies/${keyOf(BEN, 7n)}`]: json(await bodyText()),
      [`hiring_kems/${keyOf(BEN, 7n)}`]: json(kemText()),
    };
    const { explorer, vc } = chain(values);
    const page = await drive(readBoardPage({ explorer, table: DEPLOYED_TABLE }, { size: 10, height: 2_000 }), vc);
    if (!page.ok) throw new Error(page.reason);
    expect(page.value.total).toBe(4);
    expect(page.value.next).toBeNull();
    expect(page.value.entries.map((e) => (e.kind === "item" ? [e.index, e.item.key.poster, e.item.businessName] : [e.index, e.reason]))).toEqual([
      [3, ANA, "held"],
      [2, "bad_id"],
      [1, BEN, "not_held"],
      [0, "bad_id"],
    ]);
    expect(await drive(readBoardCount({ explorer, table: DEPLOYED_TABLE }), vc)).toEqual({ ok: true, value: 4 });
  });

  it("a page of two, then the next", async () => {
    const values: Record<string, Reply> = { "board_count/0u8": json("3u32") };
    const { explorer, vc } = chain(values);
    const first = await drive(readBoardPage({ explorer, table: DEPLOYED_TABLE }, { size: 2, height: 5 }), vc);
    expect(first.ok && [first.value.entries.map((e) => e.index), first.value.next]).toEqual([[2, 1], 1]);
    const empty = chain({});
    expect(await drive(readBoardPage({ explorer: empty.explorer, table: DEPLOYED_TABLE }, { size: 5, height: 5 }), empty.vc)).toEqual({ ok: true, value: { total: 0, entries: [], next: null } });
    expect(await drive(readBoardCount({ explorer: empty.explorer, table: DEPLOYED_TABLE }), empty.vc)).toEqual({ ok: true, value: 0 });
    // A count the program could not have stored is the page's failure, named as such.
    const bad = chain({ "board_count/0u8": json("3u64") });
    expect(await drive(readBoardPage({ explorer: bad.explorer, table: DEPLOYED_TABLE }, { size: 5, height: 5 }), bad.vc)).toEqual({ ok: false, reason: "bad_count" });
    const badBusiness = chain({ [`business_count/${ANA}`]: json("true") });
    expect(await drive(readBusinessPostings({ explorer: badBusiness.explorer, table: DEPLOYED_TABLE }, ANA, { size: 5, height: 5 }), badBusiness.vc)).toEqual({ ok: false, reason: "bad_count" });
    expect(await drive(readBoardPage({ explorer: bad.explorer }, { size: 5 }), bad.vc)).toEqual({ ok: false, reason: "not_deployed", program: "kalux_jobs_v1" });
  });

  it("a business's own postings, through its index", async () => {
    const values: Record<string, Reply> = {
      ...held,
      [`business_count/${ANA}`]: json("2u32"),
      [`business_at/{poster: ${ANA},index: 1u32}`]: json("258field"),
      [`business_at/{poster: ${ANA},index: 0u32}`]: json("0field"),
      ...(await stored()),
    };
    const { explorer, vc } = chain(values);
    const page = await drive(readBusinessPostings({ explorer, table: DEPLOYED_TABLE }, ANA, { size: 10, height: 2_000 }), vc);
    if (!page.ok) throw new Error(page.reason);
    expect(page.value.entries.map((e) => (e.kind === "item" ? e.item.key.id : e.reason))).toEqual([ID, "bad_id"]);
    expect(await drive(readBusinessPostings({ explorer, table: DEPLOYED_TABLE }, "aleo1xyz", { size: 1 }), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
  });
});

describe("settings and counts", () => {
  it("the defaults when unset, the values when set, and a cap the program could not hold refused", async () => {
    const unset = chain({});
    expect(await drive(readJobSettings({ explorer: unset.explorer, table: DEPLOYED_TABLE }), unset.vc)).toEqual({ ok: true, value: { openCap: 25, postingFee: 0n, postingAllowed: true } });
    const set = chain({ "settings/0u8": json("5u64"), "settings/1u8": json("1u64") });
    expect(await drive(readJobSettings({ explorer: set.explorer, table: DEPLOYED_TABLE }), set.vc)).toEqual({ ok: true, value: { openCap: 5, postingFee: 1n, postingAllowed: false } });
    const bad = chain({ "settings/0u8": json("0u64") });
    expect(await drive(readJobSettings({ explorer: bad.explorer, table: DEPLOYED_TABLE }), bad.vc)).toEqual({ ok: false, reason: "bad_value", problem: "bad_open_cap" });
    const wrong = chain({ "settings/1u8": json("1u8") });
    expect(await drive(readJobSettings({ explorer: wrong.explorer, table: DEPLOYED_TABLE }), wrong.vc)).toEqual({ ok: false, reason: "bad_value", problem: "wrong_type" });
  });

  it("open_count", async () => {
    const { explorer, vc } = chain({ [`open_count/${ANA}`]: json("3u32") });
    expect(await drive(readOpenCount({ explorer, table: DEPLOYED_TABLE }, ANA), vc)).toEqual({ ok: true, value: 3 });
    expect(await drive(readOpenCount({ explorer, table: DEPLOYED_TABLE }, BEN), vc)).toEqual({ ok: true, value: 0 });
    expect(await drive(readOpenCount({ explorer, table: DEPLOYED_TABLE }, "x"), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
  });
});
