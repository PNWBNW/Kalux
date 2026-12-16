import { MAX_ACCEPT_BY, MAX_STARS, MIN_STARS, REVIEW_TEXT_BYTES, REVIEW_WINDOW_BLOCKS } from "@kalux/core";
import { describe, expect, it } from "vitest";
import { AUTHORED_RECORD, EXTENSION_RECORD, type FunctionSpec, JOB_OFFER_RECORD, OFFER_COPY_RECORD, REVIEW_TICKET_RECORD, inputSpecs, leoType } from "../function_table";
import { buildProgramTable } from "../program_table";
import { BASE, type Reply, drive, json, leoFunctions, leoMappings, leoSource, leoStructs, ofType, status, testExplorer } from "../test_support";
import { parseValue } from "../value";
import { ZERO_ADDRESS } from "./letters";
import { packedInput } from "./packed_struct";
import {
  ACCEPTED_FIELDS,
  AUTHORED_FIELDS,
  EXTENSION_FIELDS,
  HANDOFF_SEED_STRUCT,
  JOB_ACCEPTED_FIELDS,
  JOB_OFFER_FIELDS,
  JOB_SEED_STRUCT,
  type ListedRecord,
  MAX_PARTNER_ID,
  NO_PARTNER,
  OFFER_BUSINESS,
  OFFER_COPY_FIELDS,
  OFFER_CUSTOMER_WORK,
  OFFER_JOB,
  OFFER_SEED_STRUCT,
  PARTNER_ACTIVE,
  PARTNER_RETIRED,
  REVIEW_MAX_ACCEPT_BY,
  REVIEW_MAX_REVISIONS,
  REVIEW_REMOVED,
  REVIEW_REPLY_STRUCT,
  REVIEW_SHOWN,
  REVIEW_SLOT_STRUCT,
  REVIEW_STRUCT,
  REVIEW_TEXT_STRUCT,
  REVIEW_TICKET_FIELDS,
  REVIEW_WINDOW,
  REVIEW_WITHDRAWN,
  REVIEWS_FUNCTIONS,
  REVIEWS_MAPPINGS,
  REVIEWS_TEXT_BYTES,
  SETTING_OFFER_FEE,
  acceptExtendedInputs,
  acceptInputs,
  addPartnerInputs,
  decodeAcceptedRecord,
  decodeAuthoredRecord,
  decodeExtensionRecord,
  decodeJobAcceptedRecord,
  decodeJobOfferAnyKind,
  decodeJobOfferRecord,
  decodeOfferCopyRecord,
  decodeReviewTicketRecord,
  extendInputs,
  offerInputs,
  readBusinessReviews,
  readPartner,
  readPartners,
  readReview,
  readReviewCount,
  readReviewSettings,
  removeReplyInputs,
  removeReviewInputs,
  replyInputs,
  retirePartnerInputs,
  reviewInputs,
  reviewSlotText,
  reviewTally,
  reviseInputs,
  setOfferFeeInputs,
  withdrawReviewInputs,
} from "./reviews";

const ANA = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const BEN = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
/** A third account: the onward account named for the hand-off when it is not the acceptor's own. */
const CAL = "aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e";
const SOURCE = leoSource("kalux_reviews_v1");
const STRUCTS = leoStructs(SOURCE);
const constant = (name: string) => new RegExp(`const ${name}: \\w+ = ([^;]+);`).exec(SOURCE)?.[1]?.trim();
const pairs = (struct: object) => Object.entries(struct);
const TABLE = buildProgramTable("testnet", { kalux_reviews_v1: { edition: 0, sha256: "7".repeat(64) } });
const FULL_TABLE = buildProgramTable("testnet", { kalux_reviews_v1: { edition: 0, sha256: "7".repeat(64) }, kalux_names_v1: { edition: 0, sha256: "1".repeat(64) } });
const run = (start: number, length: number) => Uint8Array.from({ length }, (_, i) => (start + i) & 0xff);
const NONCE = run(1, 31);
const SALT = run(40, 31);
const ABOUT = run(100, 32);
const WORDS = new TextEncoder().encode("Fixed the leak the same day.");

/** A record's plaintext as Shield hands it out: each member private, then the nonce and version, public, a member a line. */
function plaintext(members: Record<string, string>, extra: Record<string, string> = {}): string {
  const lines = Object.entries(members).map(([n, v]) => `  ${n}: ${v.startsWith("[") ? `[ ${v.slice(1, -1).split(", ").map((x) => `${x}.private`).join(", ")} ]` : `${v}.private`}`);
  const tail = Object.entries({ _nonce: "1234group.public", _version: "1u8.public", ...extra }).map(([n, v]) => `  ${n}: ${v}`);
  return `{\n${[...lines, ...tail].join(",\n")}\n}`;
}

const listed = (recordName: string, text: string, programName = "kalux_reviews_v1.aleo"): ListedRecord => Object.freeze({ programName, recordName, recordPlaintext: text, spent: false });
/** `about` as the app packs it: bytes 0 to 30, then byte 31. */
const aboutFields = (() => {
  let a = 0n;
  for (let i = 30; i >= 0; i--) a = (a << 8n) | BigInt(ABOUT[i]!);
  return `[${a}field, ${ABOUT[31]}field]`;
})();

/** What the offer says beside its accounts and deadline, as every record carrying it holds it: kind 1, terms hash 99, partner 1, ext 0. */
const TERMS = { kind: "1u8", terms: "99field", partner: "1u16", ext: "0field" };
const offerMembers = (over: Record<string, string> = {}) => ({ owner: ANA, business: BEN, offer_id: "77field", accept_by: "403200u32", about: aboutFields, ...TERMS, ...over });
const copyMembers = (over: Record<string, string> = {}) => ({ owner: BEN, to: ANA, offer_id: "77field", accept_by: "403200u32", about: aboutFields, ...TERMS, ...over });
const slipMembers = (over: Record<string, string> = {}) => ({ owner: ANA, business: BEN, offer_id: "77field", accept_by: "806400u32", ...over });
const ticketMembers = (over: Record<string, string> = {}) => ({ owner: ANA, business: BEN, offer_id: "77field", job: "88field", accept_by: "403200u32", ...over });
const jobAcceptedMembers = (over: Record<string, string> = {}) => {
  const { kind, terms, partner, ext } = TERMS;
  return { owner: BEN, offer_id: "77field", job: "88field", onward: CAL, kind, terms, partner, handoff: "66field", accept_by: "403200u32", ext, ...over };
};
const acceptedMembers = (over: Record<string, string> = {}) => {
  const { kind, terms, partner, ext } = TERMS;
  return { owner: CAL, business: BEN, offer_id: "77field", kind, terms, partner, handoff: "66field", accept_by: "403200u32", ext, ...over };
};
const authoredMembers = (over: Record<string, string> = {}) => ({ owner: ANA, job: "88field", revision: "0u8", ...over });
const OFFER = listed("JobOffer", plaintext(offerMembers()));
const COPY = listed("OfferCopy", plaintext(copyMembers()));
const SLIP = listed("Extension", plaintext(slipMembers()));
const TICKET = listed("ReviewTicket", plaintext(ticketMembers()));
const AUTHORED = listed("Authored", plaintext(authoredMembers()));
/** The domain tag of a hash in the program: the tag's ASCII bytes read as one little-endian number. */
const tagNumber = (tag: string) => [...new TextEncoder().encode(tag)].reduceRight((n, b) => (n << 8n) | BigInt(b), 0n);

/** Every input but the records conforms to its type; the records, first, are the listed objects themselves. */
function expectRecordCall(spec: FunctionSpec, inputs: readonly (string | ListedRecord)[], ...records: ListedRecord[]) {
  const specs = inputSpecs(spec);
  expect(inputs.length).toBe(specs.length);
  records.forEach((record, i) => expect(inputs[i]).toBe(record));
  specs.slice(records.length).forEach((s, i) => {
    const input = inputs[i + records.length];
    const v = parseValue(input as string);
    expect(v.ok && ofType(v.value, s.type, STRUCTS), `${s.name}: ${String(input)}`).toBe(true);
  });
}

describe("the tables match the program's source", () => {
  it("every function and its inputs, every mapping, every struct and record", () => {
    expect(leoFunctions(SOURCE)).toEqual(Object.fromEntries(Object.entries(REVIEWS_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, inputSpecs(v)])));
    expect(leoMappings(SOURCE)).toEqual(REVIEWS_MAPPINGS);
    expect(STRUCTS).toEqual({
      OfferSeed: pairs(OFFER_SEED_STRUCT),
      JobSeed: pairs(JOB_SEED_STRUCT),
      HandoffSeed: pairs(HANDOFF_SEED_STRUCT),
      Review: pairs(REVIEW_STRUCT),
      Text: pairs(REVIEW_TEXT_STRUCT),
      Reply: pairs(REVIEW_REPLY_STRUCT),
      Slot: pairs(REVIEW_SLOT_STRUCT),
      JobOffer: pairs(JOB_OFFER_FIELDS),
      OfferCopy: pairs(OFFER_COPY_FIELDS),
      Extension: pairs(EXTENSION_FIELDS),
      ReviewTicket: pairs(REVIEW_TICKET_FIELDS),
      JobAccepted: pairs(JOB_ACCEPTED_FIELDS),
      Accepted: pairs(ACCEPTED_FIELDS),
      Authored: pairs(AUTHORED_FIELDS),
    });
    // The offer id binds nine members, the hand-off value four, in the order the program hashes them.
    expect(Object.keys(OFFER_SEED_STRUCT)).toEqual(["tag", "nonce", "to", "business", "about", "kind", "terms", "partner", "ext"]);
    expect(Object.keys(HANDOFF_SEED_STRUCT)).toEqual(["tag", "offer_id", "salt", "partner"]);
  });

  it("the records a function spends are the program's records, owner left out", () => {
    for (const [shape, fields] of [
      [JOB_OFFER_RECORD, JOB_OFFER_FIELDS],
      [OFFER_COPY_RECORD, OFFER_COPY_FIELDS],
      [EXTENSION_RECORD, EXTENSION_FIELDS],
      [REVIEW_TICKET_RECORD, REVIEW_TICKET_FIELDS],
      [AUTHORED_RECORD, AUTHORED_FIELDS],
    ] as const) {
      expect(shape.program).toBe("kalux_reviews_v1");
      expect([["owner", "address"], ...shape.members.map(([n, s]) => [n, leoType(s)])]).toEqual(pairs(fields));
    }
    // Exactly these six spend a record, and only accept_extended spends two (an offer, then a slip);
    // every other function takes none. The two hand-off records are never spent.
    const spent = Object.entries(REVIEWS_FUNCTIONS as Record<string, FunctionSpec>)
      .map(([name, spec]) => [name, spec.inputs.flatMap(([, shape]) => (typeof shape === "object" && "record" in shape ? [shape.record] : []))] as const)
      .filter(([, records]) => records.length > 0);
    expect(spent).toEqual([
      ["extend", ["OfferCopy"]],
      ["accept", ["JobOffer"]],
      ["accept_extended", ["JobOffer", "Extension"]],
      ["review", ["ReviewTicket"]],
      ["revise", ["Authored"]],
      ["withdraw", ["Authored"]],
    ]);
  });

  it("the public inputs: only valid_until among the hand-off's four, the partner id of the admin's two", () => {
    const publicOf = (fn: string) =>
      inputSpecs((REVIEWS_FUNCTIONS as Record<string, FunctionSpec>)[fn]!)
        .filter((i) => i.visibility === "public")
        .map((i) => i.name);
    expect(["offer", "extend", "accept", "accept_extended"].map(publicOf)).toEqual([[], [], ["valid_until"], ["valid_until"]]);
    expect(["add_partner", "retire_partner"].map(publicOf)).toEqual([["id"], ["id"]]);
    expect([REVIEWS_FUNCTIONS.add_partner.admin, REVIEWS_FUNCTIONS.retire_partner.admin, REVIEWS_FUNCTIONS.extend.admin]).toEqual([true, true, false]);
  });

  it("the constants, and core's numbers are the program's", () => {
    expect(constant("SHOWN")).toBe(`${REVIEW_SHOWN}u8`);
    expect(constant("WITHDRAWN")).toBe(`${REVIEW_WITHDRAWN}u8`);
    expect(constant("REMOVED")).toBe(`${REVIEW_REMOVED}u8`);
    expect(constant("REVIEW_WINDOW")).toBe("10_512_000u32");
    expect(REVIEW_WINDOW).toBe(365 * 28_800);
    expect(constant("MAX_ACCEPT_BY")).toBe("4_284_455_295u32");
    expect(REVIEW_MAX_ACCEPT_BY).toBe(4_284_455_295);
    expect(constant("TEXT_BYTES")).toBe(`${REVIEWS_TEXT_BYTES}u16`);
    expect(constant("MAX_REVISIONS")).toBe(`${REVIEW_MAX_REVISIONS}u8`);
    expect(constant("OFFER_FEE")).toBe(`${SETTING_OFFER_FEE}u8`);
    expect(constant("KIND_BUSINESS")).toBe("1u8");
    expect(constant("NOBODY")).toBe(ZERO_ADDRESS);
    expect([constant("OFFER_JOB"), constant("OFFER_CUSTOMER_WORK"), constant("OFFER_BUSINESS")]).toEqual([`${OFFER_JOB}u8`, `${OFFER_CUSTOMER_WORK}u8`, `${OFFER_BUSINESS}u8`]);
    expect([OFFER_JOB, OFFER_CUSTOMER_WORK, OFFER_BUSINESS]).toEqual([1, 2, 3]);
    expect([constant("PARTNER_ACTIVE"), constant("PARTNER_RETIRED")]).toEqual([`${PARTNER_ACTIVE}u8`, `${PARTNER_RETIRED}u8`]);
    expect([NO_PARTNER, MAX_PARTNER_ID]).toEqual([0, 2 ** 16 - 1]);
    // The three domain tags, each its ASCII bytes read as a little-endian number (part 3 of the hand-off).
    expect(constant("OFFER_ID_TAG")).toBe(`${tagNumber("KALUX::OFFER_ID::v1")}field`);
    expect(constant("JOB_ID_TAG")).toBe(`${tagNumber("KALUX::JOB_ID::v1")}field`);
    expect(constant("HANDOFF_TAG")).toBe(`${tagNumber("KALUX::HANDOFF::v1")}field`);
    expect(tagNumber("KALUX::HANDOFF::v1")).toBe(4308732727755235320037776036807495142621515n);
    // Core writes the words and picks the deadlines by the same numbers.
    expect([REVIEW_TEXT_BYTES, REVIEW_WINDOW_BLOCKS, MAX_ACCEPT_BY, MIN_STARS, MAX_STARS]).toEqual([REVIEWS_TEXT_BYTES, REVIEW_WINDOW, REVIEW_MAX_ACCEPT_BY, 1, 5]);
  });

  it("the circuit checks the builders make before a call", () => {
    const flat = SOURCE.replace(/\s+/g, " ");
    expect(flat).toContain(
      "assert_neq(to, NOBODY); assert_neq(to, business); assert(accept_by <= MAX_ACCEPT_BY); assert(kind >= OFFER_JOB && kind <= OFFER_BUSINESS); assert_neq(terms, 0field); assert_eq(ext, 0field);",
    );
    expect(flat).toContain("assert_neq(nonce, 0field); let bits: [bool; 253] = Serialize::to_bits_raw(nonce); for k: u32 in 248u32..253u32 { assert(!bits[k]); }");
    // extend: later, and within the bound.
    expect(flat).toContain("assert(accept_by > copy.accept_by); assert(accept_by <= MAX_ACCEPT_BY);");
    // accept, then accept_extended: the onward account, the slip, the deadline each uses.
    expect(flat).toContain("assert_neq(onward, NOBODY); assert_neq(onward, offer.business); assert(valid_until <= offer.accept_by);");
    expect(flat).toContain(
      "assert_eq(slip.offer_id, offer.offer_id); assert_eq(slip.business, offer.business); assert(slip.accept_by > offer.accept_by); assert_neq(onward, NOBODY); assert_neq(onward, offer.business); assert(valid_until <= slip.accept_by);",
    );
    // The partner list: added once, never 0; retired only while active.
    expect(flat).toContain("assert_neq(id, 0u16); assert(!partners.contains(id)); partners.set(id, PARTNER_ACTIVE);");
    expect(flat).toContain("assert_eq(partners.get(id), PARTNER_ACTIVE); partners.set(id, PARTNER_RETIRED);");
    expect(flat).toContain("assert(valid_until <= ticket.accept_by + REVIEW_WINDOW);");
    expect(flat).toContain("return stars >= 1u8 && stars <= 5u8;");
    expect(flat).toContain("assert(authored.revision < MAX_REVISIONS);");
    expect(flat).toContain("assert(text.length >= 1u16 && text.length <= TEXT_BYTES);");
    expect(flat.match(/assert\(text\.length <= TEXT_BYTES\);/g)).toHaveLength(2);
  });
});

describe("input builders", () => {
  const OFFER_REQUEST = { business: BEN, to: ANA, nonce: NONCE, acceptBy: 403_200, about: ABOUT, kind: OFFER_JOB, terms: 99n, partner: 1 };

  it("offer: eight private inputs, in order and type, ext always 0", () => {
    const r = offerInputs(OFFER_REQUEST);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.function).toBe("offer");
    const specs = inputSpecs(REVIEWS_FUNCTIONS.offer);
    expect(specs.map((s) => s.name)).toEqual(["to", "nonce", "accept_by", "about", "kind", "terms", "partner", "ext"]);
    expect(specs.every((s) => s.visibility === "private")).toBe(true);
    expect(r.value.inputs).toHaveLength(8);
    r.value.inputs.forEach((input, i) => {
      const v = parseValue(input as string);
      expect(v.ok && ofType(v.value, specs[i]!.type, STRUCTS)).toBe(true);
    });
    expect(r.value.inputs[0]).toBe(ANA);
    // The nonce's 31 bytes little-endian: 1, 2, ..., 31.
    let n = 0n;
    for (let i = 30; i >= 0; i--) n = (n << 8n) | BigInt(NONCE[i]!);
    expect(r.value.inputs[1]).toBe(`${n}field`);
    expect(r.value.inputs[2]).toBe("403200u32");
    expect(r.value.inputs[3]).toBe(aboutFields);
    expect(r.value.inputs.slice(4)).toEqual(["1u8", "99field", "1u16", "0field"]);
    // Each kind, no partner, the largest partner id and the largest terms hash pass.
    expect(offerInputs({ ...OFFER_REQUEST, kind: OFFER_BUSINESS, partner: NO_PARTNER })).toMatchObject({ ok: true, value: { inputs: [ANA, `${n}field`, "403200u32", aboutFields, "3u8", "99field", "0u16", "0field"] } });
    expect(offerInputs({ ...OFFER_REQUEST, kind: OFFER_CUSTOMER_WORK }).ok).toBe(true);
    expect(offerInputs({ ...OFFER_REQUEST, partner: MAX_PARTNER_ID }).ok).toBe(true);
    expect(offerInputs({ ...OFFER_REQUEST, terms: (1n << 248n) - 1n }).ok).toBe(true);
  });

  it("offer refuses what the circuit refuses, and a terms hash wider than 31 bytes", () => {
    const base = OFFER_REQUEST;
    expect(offerInputs({ ...base, to: "aleo1x" })).toEqual({ ok: false, reason: "bad_address" });
    expect(offerInputs({ ...base, business: ANA.toUpperCase() })).toEqual({ ok: false, reason: "bad_address" });
    expect(offerInputs({ ...base, to: ZERO_ADDRESS })).toEqual({ ok: false, reason: "zero_address" });
    expect(offerInputs({ ...base, to: BEN })).toEqual({ ok: false, reason: "to_self" });
    expect(offerInputs({ ...base, nonce: new Uint8Array(31) })).toEqual({ ok: false, reason: "bad_nonce" });
    expect(offerInputs({ ...base, nonce: run(1, 32) })).toEqual({ ok: false, reason: "bad_nonce" });
    expect(offerInputs({ ...base, acceptBy: REVIEW_MAX_ACCEPT_BY + 1 })).toEqual({ ok: false, reason: "bad_accept_by" });
    expect(offerInputs({ ...base, acceptBy: -1 })).toEqual({ ok: false, reason: "bad_accept_by" });
    expect(offerInputs({ ...base, acceptBy: REVIEW_MAX_ACCEPT_BY }).ok).toBe(true);
    expect(offerInputs({ ...base, about: run(0, 31) })).toEqual({ ok: false, reason: "bad_about" });
    for (const kind of [0, 4, 1.5, -1]) expect(offerInputs({ ...base, kind }), `kind ${kind}`).toEqual({ ok: false, reason: "bad_kind" });
    for (const terms of [0n, -1n, 1n << 248n]) expect(offerInputs({ ...base, terms }), `terms ${terms}`).toEqual({ ok: false, reason: "bad_terms" });
    expect(offerInputs({ ...base, terms: 99 as never })).toEqual({ ok: false, reason: "bad_terms" });
    for (const partner of [-1, MAX_PARTNER_ID + 1, 0.5]) expect(offerInputs({ ...base, partner }), `partner ${partner}`).toEqual({ ok: false, reason: "bad_partner" });
  });

  it("extend: the OfferCopy as listed, unchanged, then a later deadline", () => {
    const r = extendInputs(COPY, 806_400);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.function).toBe("extend");
    expectRecordCall(REVIEWS_FUNCTIONS.extend, r.value.inputs, COPY);
    expect(r.value.inputs[1]).toBe("806400u32");
    expect(extendInputs(COPY, 403_201).ok).toBe(true);
    expect(extendInputs(COPY, REVIEW_MAX_ACCEPT_BY).ok).toBe(true);
    // Not later, or past the bound, as the circuit refuses.
    expect(extendInputs(COPY, 403_200)).toEqual({ ok: false, reason: "not_later" });
    expect(extendInputs(COPY, 1)).toEqual({ ok: false, reason: "not_later" });
    expect(extendInputs(COPY, REVIEW_MAX_ACCEPT_BY + 1)).toEqual({ ok: false, reason: "bad_accept_by" });
    // Only an unspent OfferCopy of this program, as listed.
    expect(extendInputs(OFFER, 806_400)).toEqual({ ok: false, reason: "other_record" });
    expect(extendInputs({ ...COPY, spent: true }, 806_400)).toEqual({ ok: false, reason: "spent" });
    expect(extendInputs(COPY.recordPlaintext as never, 806_400)).toEqual({ ok: false, reason: "not_listed" });
  });

  it("accept: the JobOffer as listed, unchanged, then the salt, the onward account and the public height", () => {
    const r = acceptInputs(OFFER, SALT, ANA, 403_200);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expectRecordCall(REVIEWS_FUNCTIONS.accept, r.value.inputs, OFFER);
    expect(r.value.inputs[2]).toBe(ANA);
    expect(r.value.inputs[3]).toBe("403200u32");
    // Onward: the acceptor's own by default, or another account; never the zero address or the business.
    expect(acceptInputs(OFFER, SALT, CAL, 1)).toMatchObject({ ok: true, value: { inputs: [OFFER, expect.any(String), CAL, "1u32"] } });
    expect(acceptInputs(OFFER, SALT, ZERO_ADDRESS, 1)).toEqual({ ok: false, reason: "zero_address" });
    expect(acceptInputs(OFFER, SALT, BEN, 1)).toEqual({ ok: false, reason: "onward_business" });
    expect(acceptInputs(OFFER, SALT, "aleo1x", 1)).toEqual({ ok: false, reason: "bad_address" });
    expect(acceptInputs(OFFER, SALT, ANA, 403_201)).toEqual({ ok: false, reason: "past_accept_by" });
    expect(acceptInputs(OFFER, SALT, ANA, 2 ** 32)).toEqual({ ok: false, reason: "bad_valid_until" });
    expect(acceptInputs(OFFER, new Uint8Array(31), ANA, 1)).toEqual({ ok: false, reason: "bad_salt" });
    expect(acceptInputs(TICKET, SALT, ANA, 1)).toEqual({ ok: false, reason: "other_record" });
    expect(acceptInputs(listed("JobOffer", OFFER.recordPlaintext, "kalux_jobs_v1.aleo"), SALT, ANA, 1)).toEqual({ ok: false, reason: "other_program" });
    expect(acceptInputs(OFFER.recordPlaintext as never, SALT, ANA, 1)).toEqual({ ok: false, reason: "not_listed" });
  });

  it("accept_extended: the JobOffer and the slip as listed, unchanged, then the salt, onward and the height, up to the slip's deadline", () => {
    const r = acceptExtendedInputs(OFFER, SLIP, SALT, ANA, 806_400);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.function).toBe("accept_extended");
    expectRecordCall(REVIEWS_FUNCTIONS.accept_extended, r.value.inputs, OFFER, SLIP);
    expect(r.value.inputs.slice(3)).toEqual([ANA, "806400u32"]);
    // Past the slip, refused; a slip one block later than the offer, taken.
    expect(acceptExtendedInputs(OFFER, SLIP, SALT, ANA, 806_401)).toEqual({ ok: false, reason: "past_accept_by" });
    const slip = (over: Record<string, string>) => listed("Extension", plaintext(slipMembers(over)));
    expect(acceptExtendedInputs(OFFER, slip({ accept_by: "403201u32" }), SALT, ANA, 403_201).ok).toBe(true);
    // A slip that is not later, for another offer, from another business, or another owner's.
    expect(acceptExtendedInputs(OFFER, slip({ accept_by: "403200u32" }), SALT, ANA, 1)).toEqual({ ok: false, reason: "not_later" });
    expect(acceptExtendedInputs(OFFER, slip({ accept_by: "100u32" }), SALT, ANA, 1)).toEqual({ ok: false, reason: "not_later" });
    expect(acceptExtendedInputs(OFFER, slip({ offer_id: "78field" }), SALT, ANA, 1)).toEqual({ ok: false, reason: "other_offer" });
    expect(acceptExtendedInputs(OFFER, slip({ business: CAL }), SALT, ANA, 1)).toEqual({ ok: false, reason: "other_business" });
    expect(acceptExtendedInputs(OFFER, slip({ owner: CAL }), SALT, ANA, 1)).toEqual({ ok: false, reason: "other_owner" });
    // As accept: onward, salt, height.
    expect(acceptExtendedInputs(OFFER, SLIP, SALT, ZERO_ADDRESS, 1)).toEqual({ ok: false, reason: "zero_address" });
    expect(acceptExtendedInputs(OFFER, SLIP, SALT, BEN, 1)).toEqual({ ok: false, reason: "onward_business" });
    expect(acceptExtendedInputs(OFFER, SLIP, SALT, CAL, 1).ok).toBe(true);
    expect(acceptExtendedInputs(OFFER, SLIP, new Uint8Array(31), ANA, 1)).toEqual({ ok: false, reason: "bad_salt" });
    expect(acceptExtendedInputs(OFFER, SLIP, SALT, ANA, -1)).toEqual({ ok: false, reason: "bad_valid_until" });
    // Each record in its place, unspent.
    expect(acceptExtendedInputs(SLIP, OFFER, SALT, ANA, 1)).toEqual({ ok: false, reason: "other_record" });
    expect(acceptExtendedInputs(OFFER, OFFER, SALT, ANA, 1)).toEqual({ ok: false, reason: "other_record" });
    expect(acceptExtendedInputs(OFFER, { ...SLIP, spent: true }, SALT, ANA, 1)).toEqual({ ok: false, reason: "spent" });
    expect(acceptExtendedInputs({ ...OFFER, status: "spent" }, SLIP, SALT, ANA, 1)).toEqual({ ok: false, reason: "spent" });
  });

  it("review: the ticket, stars, tags, words and the last block, within the window", () => {
    const r = reviewInputs(TICKET, { stars: 5, tags: 0b101, words: WORDS, validUntil: 403_200 + REVIEW_WINDOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expectRecordCall(REVIEWS_FUNCTIONS.review, r.value.inputs, TICKET);
    expect(r.value.inputs.slice(1, 3)).toEqual(["5u8", "5u8"]);
    expect(reviewInputs(TICKET, { stars: 3, tags: 0, words: new Uint8Array(0), validUntil: 1 })).toMatchObject({ ok: true, value: { inputs: [TICKET, "3u8", "0u8", `{ length: 0u16, words: [${Array(32).fill("0field").join(", ")}] }`, "1u32"] } });
    expect(reviewInputs(TICKET, { stars: 5, tags: 0, words: WORDS, validUntil: 403_201 + REVIEW_WINDOW })).toEqual({ ok: false, reason: "past_review_window" });
    expect(reviewInputs(TICKET, { stars: 0, tags: 0, words: WORDS, validUntil: 1 })).toEqual({ ok: false, reason: "bad_stars" });
    expect(reviewInputs(TICKET, { stars: 6, tags: 0, words: WORDS, validUntil: 1 })).toEqual({ ok: false, reason: "bad_stars" });
    expect(reviewInputs(TICKET, { stars: 5, tags: 256, words: WORDS, validUntil: 1 })).toEqual({ ok: false, reason: "bad_tags" });
    expect(reviewInputs(TICKET, { stars: 5, tags: 0, words: new Uint8Array(REVIEWS_TEXT_BYTES + 1), validUntil: 1 })).toEqual({ ok: false, reason: "text_too_long" });
    expect(reviewInputs(TICKET, { stars: 5, tags: 0, words: new Uint8Array(REVIEWS_TEXT_BYTES), validUntil: 1 }).ok).toBe(true);
    expect(reviewInputs(AUTHORED, { stars: 5, tags: 0, words: WORDS, validUntil: 1 })).toEqual({ ok: false, reason: "other_record" });
  });

  it("revise and withdraw spend the Authored; revise refuses a second revision", () => {
    const r = reviseInputs(AUTHORED, { stars: 4, tags: 1, words: WORDS });
    expect(r.ok).toBe(true);
    if (r.ok) expectRecordCall(REVIEWS_FUNCTIONS.revise, r.value.inputs, AUTHORED);
    const once = listed("Authored", plaintext(authoredMembers({ revision: "1u8" })));
    expect(reviseInputs(once, { stars: 4, tags: 1, words: WORDS })).toEqual({ ok: false, reason: "already_revised" });
    expect(withdrawReviewInputs(once)).toEqual({ ok: true, value: { program: "kalux_reviews_v1", function: "withdraw", inputs: [once] } });
    expect(withdrawReviewInputs(TICKET)).toEqual({ ok: false, reason: "other_record" });
  });

  it("a record the listing does not mark unspent is refused, as the wallet's checkRecordInput refuses it", () => {
    const mark = (over: Record<string, unknown>) => ({ ...AUTHORED, ...over }) as unknown as ListedRecord;
    for (const over of [{ spent: true }, { spent: "true" }, { spent: 1 }, { spent: null }, { status: "spent" }, { status: 1 }, { status: "" }, { spent: false, status: "Spent" }]) {
      expect(withdrawReviewInputs(mark(over)), JSON.stringify(over)).toEqual({ ok: false, reason: "spent" });
      expect(reviseInputs(mark(over), { stars: 4, tags: 1, words: WORDS }), JSON.stringify(over)).toEqual({ ok: false, reason: "spent" });
    }
    expect(acceptInputs({ ...OFFER, spent: true }, SALT, ANA, 1)).toEqual({ ok: false, reason: "spent" });
    expect(reviewInputs({ ...TICKET, status: "spent" }, { stars: 5, tags: 0, words: WORDS, validUntil: 1 })).toEqual({ ok: false, reason: "spent" });
    // Absent, false, and "unspent" in any letter case pass.
    const { spent: _s, ...unmarked } = AUTHORED;
    for (const r of [unmarked as ListedRecord, mark({ spent: false }), mark({ status: "unspent" }), mark({ spent: false, status: "UNSPENT" })]) {
      expect(withdrawReviewInputs(r)).toEqual({ ok: true, value: { program: "kalux_reviews_v1", function: "withdraw", inputs: [r] } });
    }
  });

  it("reply and the admin's functions", () => {
    const r = replyInputs(88n, WORDS);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.inputs[0]).toBe("88field");
      const v = parseValue(r.value.inputs[1] as string);
      expect(v.ok && ofType(v.value, "Text", STRUCTS)).toBe(true);
    }
    expect(replyInputs(88n, new Uint8Array(0))).toEqual({ ok: false, reason: "text_too_short" });
    expect(replyInputs(88n, new Uint8Array(REVIEWS_TEXT_BYTES + 1))).toEqual({ ok: false, reason: "text_too_long" });
    expect(replyInputs(-1n, WORDS)).toEqual({ ok: false, reason: "bad_job" });
    expect(removeReviewInputs(88n)).toEqual({ ok: true, value: { program: "kalux_reviews_v1", function: "remove", inputs: ["88field"] } });
    expect(removeReplyInputs(88n)).toEqual({ ok: true, value: { program: "kalux_reviews_v1", function: "remove_reply", inputs: ["88field"] } });
    expect(removeReviewInputs(8444461749428370424248824938781546531375899335154063827935233455917409239041n)).toEqual({ ok: false, reason: "bad_job" });
    expect(setOfferFeeInputs(0)).toMatchObject({ ok: true, value: { inputs: ["0u64"] } });
    expect(setOfferFeeInputs(-1)).toEqual({ ok: false, reason: "bad_fee" });
  });

  it("add_partner and retire_partner: one public u16, never 0", () => {
    expect(addPartnerInputs(1)).toEqual({ ok: true, value: { program: "kalux_reviews_v1", function: "add_partner", inputs: ["1u16"] } });
    expect(retirePartnerInputs(MAX_PARTNER_ID)).toEqual({ ok: true, value: { program: "kalux_reviews_v1", function: "retire_partner", inputs: ["65535u16"] } });
    for (const id of [NO_PARTNER, -1, MAX_PARTNER_ID + 1, 1.5]) {
      expect(addPartnerInputs(id), `add ${id}`).toEqual({ ok: false, reason: "bad_partner" });
      expect(retirePartnerInputs(id), `retire ${id}`).toEqual({ ok: false, reason: "bad_partner" });
    }
  });
});

describe("records", () => {
  it("decode all seven, from the plaintext or as listed", () => {
    const terms = { kind: 1, terms: 99n, partner: 1 };
    expect(decodeJobOfferRecord(OFFER)).toEqual({ ok: true, value: { owner: ANA, business: BEN, offerId: 77n, acceptBy: 403_200, about: ABOUT, ...terms } });
    expect(decodeJobOfferRecord(OFFER.recordPlaintext)).toMatchObject({ ok: true });
    expect(decodeOfferCopyRecord(COPY)).toEqual({ ok: true, value: { owner: BEN, to: ANA, offerId: 77n, acceptBy: 403_200, about: ABOUT, ...terms } });
    expect(decodeExtensionRecord(SLIP)).toEqual({ ok: true, value: { owner: ANA, business: BEN, offerId: 77n, acceptBy: 806_400 } });
    expect(decodeReviewTicketRecord(TICKET)).toEqual({ ok: true, value: { owner: ANA, business: BEN, offerId: 77n, job: 88n, acceptBy: 403_200 } });
    expect(decodeJobAcceptedRecord(listed("JobAccepted", plaintext(jobAcceptedMembers())))).toEqual({
      ok: true,
      value: { owner: BEN, offerId: 77n, job: 88n, onward: CAL, ...terms, handoff: 66n, acceptBy: 403_200 },
    });
    expect(decodeAcceptedRecord(listed("Accepted", plaintext(acceptedMembers())))).toEqual({ ok: true, value: { owner: CAL, business: BEN, offerId: 77n, ...terms, handoff: 66n, acceptBy: 403_200 } });
    // The acceptor may name itself as onward; partner 0 and kind 3 read as they are.
    expect(decodeJobAcceptedRecord(plaintext(jobAcceptedMembers({ onward: ANA, partner: "0u16", kind: "3u8" })))).toMatchObject({ ok: true, value: { onward: ANA, partner: 0, kind: 3 } });
    expect(decodeAcceptedRecord(plaintext(acceptedMembers({ owner: ANA, partner: "0u16" })))).toMatchObject({ ok: true, value: { owner: ANA, partner: 0 } });
    expect(decodeAuthoredRecord(AUTHORED)).toEqual({ ok: true, value: { owner: ANA, job: 88n, revision: 0 } });
    // A record without a version, and one written on one line, read the same.
    expect(decodeAuthoredRecord(`{ owner: ${ANA}.private, job: 88field.private, revision: 1u8.private, _nonce: 5group.public }`)).toEqual({ ok: true, value: { owner: ANA, job: 88n, revision: 1 } });
  });

  it("refuse a record whose members lie", () => {
    const offer = (over: Record<string, string>, extra?: Record<string, string>) => decodeJobOfferRecord(plaintext(offerMembers(over), extra));
    expect(offer({ owner: BEN })).toEqual({ ok: false, reason: "to_self" });
    expect(offer({ owner: ZERO_ADDRESS })).toEqual({ ok: false, reason: "to_self" });
    expect(offer({ accept_by: `${REVIEW_MAX_ACCEPT_BY + 1}u32` })).toEqual({ ok: false, reason: "bad_accept_by" });
    expect(offer({ accept_by: "5u64" })).toEqual({ ok: false, reason: "wrong_type" });
    expect(offer({ about: "[1field, 256field]" })).toEqual({ ok: false, reason: "bad_about" });
    expect(offer({ about: `[${1n << 248n}field, 0field]` })).toEqual({ ok: false, reason: "bad_about" });
    expect(offer({ about: "[1field, 2field, 3field]" })).toEqual({ ok: false, reason: "wrong_type" });
    expect(offer({}, { _nonce: "1234group.private" })).toEqual({ ok: false, reason: "not_a_record" });
    expect(decodeJobOfferRecord(OFFER.recordPlaintext.replace(`business: ${BEN}.private`, `business: ${BEN}.public`))).toEqual({ ok: false, reason: "wrong_type" });
    const { about: _, ...noAbout } = offerMembers();
    expect(decodeJobOfferRecord(plaintext(noAbout))).toEqual({ ok: false, reason: "wrong_members" });
    expect(decodeJobOfferRecord(plaintext({ ...offerMembers(), extra: "1u8" }))).toEqual({ ok: false, reason: "wrong_members" });
    expect(decodeJobOfferRecord(plaintext({ business: BEN, owner: ANA, offer_id: "77field", accept_by: "403200u32", about: aboutFields, ...TERMS }))).toEqual({ ok: false, reason: "wrong_members" });
    expect(decodeJobOfferRecord({ recordName: "OfferCopy", recordPlaintext: OFFER.recordPlaintext })).toEqual({ ok: false, reason: "other_record" });
    expect(decodeJobOfferRecord("not a record")).toEqual({ ok: false, reason: "not_a_record" });
    expect(decodeReviewTicketRecord(plaintext(ticketMembers({ owner: BEN })))).toEqual({ ok: false, reason: "to_self" });
    // What `offer` refuses, in each record that carries it, beside a twin that reads.
    const carriers = [
      (over: Record<string, string>) => decodeJobOfferRecord(plaintext(offerMembers(over))),
      (over: Record<string, string>) => decodeOfferCopyRecord(plaintext(copyMembers(over))),
      (over: Record<string, string>) => decodeJobAcceptedRecord(plaintext(jobAcceptedMembers(over))),
      (over: Record<string, string>) => decodeAcceptedRecord(plaintext(acceptedMembers(over))),
    ];
    for (const read of carriers) {
      expect(read({ kind: "3u8", partner: "65535u16" })).toMatchObject({ ok: true });
      expect(read({ kind: "0u8" })).toEqual({ ok: false, reason: "bad_kind" });
      expect(read({ kind: "4u8" })).toEqual({ ok: false, reason: "bad_kind" });
      expect(read({ terms: "0field" })).toEqual({ ok: false, reason: "bad_terms" });
      expect(read({ ext: "1field" })).toEqual({ ok: false, reason: "bad_ext" });
      expect(read({ partner: "1u8" })).toEqual({ ok: false, reason: "wrong_type" });
      expect(read({ accept_by: `${REVIEW_MAX_ACCEPT_BY + 1}u32` })).toEqual({ ok: false, reason: "bad_accept_by" });
    }
    // The acceptor's check 3 (HANDOFF.md, part 5): the JobOffer read with its kind and `ext` as they
    // are, so the page can say why; every other refusal stays, each beside the twin that reads.
    const anyKind = (over: Record<string, string>) => decodeJobOfferAnyKind(plaintext(offerMembers(over)));
    expect(anyKind({})).toEqual({ ok: true, value: { owner: ANA, business: BEN, offerId: 77n, acceptBy: 403_200, about: ABOUT, kind: 1, terms: 99n, partner: 1, ext: 0n } });
    expect(anyKind({ kind: "4u8" })).toMatchObject({ ok: true, value: { kind: 4, ext: 0n } });
    expect(anyKind({ kind: "0u8" })).toMatchObject({ ok: true, value: { kind: 0 } });
    expect(anyKind({ ext: "1field" })).toMatchObject({ ok: true, value: { kind: 1, ext: 1n } });
    expect(anyKind({ terms: "0field" })).toEqual({ ok: false, reason: "bad_terms" });
    expect(anyKind({ owner: BEN })).toEqual({ ok: false, reason: "to_self" });
    expect(anyKind({ kind: "4u16" })).toEqual({ ok: false, reason: "wrong_type" });
    expect(anyKind({ accept_by: `${REVIEW_MAX_ACCEPT_BY + 1}u32` })).toEqual({ ok: false, reason: "bad_accept_by" });
    expect(decodeJobOfferAnyKind({ recordName: "OfferCopy", recordPlaintext: OFFER.recordPlaintext })).toEqual({ ok: false, reason: "other_record" });
    // The onward account: never the business, never the zero address.
    expect(decodeJobAcceptedRecord(plaintext(jobAcceptedMembers({ onward: BEN })))).toEqual({ ok: false, reason: "bad_onward" });
    expect(decodeJobAcceptedRecord(plaintext(jobAcceptedMembers({ onward: ZERO_ADDRESS })))).toEqual({ ok: false, reason: "bad_onward" });
    expect(decodeAcceptedRecord(plaintext(acceptedMembers({ owner: BEN })))).toEqual({ ok: false, reason: "bad_onward" });
    expect(decodeAcceptedRecord(plaintext(acceptedMembers({ owner: ZERO_ADDRESS })))).toEqual({ ok: false, reason: "bad_onward" });
    // A slip to the business itself or to nobody; a slip past the bound; a slip read as another record.
    expect(decodeExtensionRecord(plaintext(slipMembers({ owner: BEN })))).toEqual({ ok: false, reason: "to_self" });
    expect(decodeExtensionRecord(plaintext(slipMembers({ owner: ZERO_ADDRESS })))).toEqual({ ok: false, reason: "to_self" });
    expect(decodeExtensionRecord(plaintext(slipMembers({ accept_by: `${REVIEW_MAX_ACCEPT_BY + 1}u32` })))).toEqual({ ok: false, reason: "bad_accept_by" });
    expect(decodeExtensionRecord(plaintext(slipMembers({ accept_by: `${REVIEW_MAX_ACCEPT_BY}u32` })))).toMatchObject({ ok: true });
    expect(decodeExtensionRecord(OFFER)).toEqual({ ok: false, reason: "other_record" });
    expect(decodeAcceptedRecord(listed("JobAccepted", plaintext(jobAcceptedMembers())))).toEqual({ ok: false, reason: "other_record" });
    // The old five-member offer, before the hand-off, is not this program's record.
    expect(decodeJobOfferRecord(plaintext({ owner: ANA, business: BEN, offer_id: "77field", accept_by: "403200u32", about: aboutFields }))).toEqual({ ok: false, reason: "wrong_members" });
    expect(decodeJobAcceptedRecord(plaintext({ owner: BEN, offer_id: "77field", job: "88field" }))).toEqual({ ok: false, reason: "wrong_members" });
    expect(decodeAuthoredRecord(plaintext(authoredMembers({ revision: "2u8" })))).toEqual({ ok: false, reason: "bad_revision" });
  });

  it("refuse the shapes the wallet's checkRecordText refuses: _nonce or _version out of place, a member with no visibility", () => {
    const one = (body: string) => `{ ${body} }`;
    const owner = `owner: ${ANA}.private`;
    const data = "job: 88field.private, revision: 0u8.private";
    const shapes: Record<string, string> = {
      nonceFirst: one(`_nonce: 5group.public, ${owner}, ${data}`),
      nonceInside: one(`${owner}, _nonce: 5group.public, ${data}`),
      versionBeforeNonce: one(`${owner}, ${data}, _version: 1u8.public, _nonce: 5group.public`),
      versionTwice: one(`${owner}, ${data}, _version: 1u8.public, _nonce: 5group.public, _version: 1u8.public`),
      versionAlone: one(`${owner}, ${data}, _version: 1u8.public`),
      versionPrivate: one(`${owner}, ${data}, _nonce: 5group.public, _version: 1u8.private`),
    };
    for (const [label, text] of Object.entries(shapes)) {
      expect(decodeAuthoredRecord(text), label).toEqual({ ok: false, reason: "not_a_record" });
      expect(withdrawReviewInputs(listed("Authored", text)), label).toEqual({ ok: false, reason: "not_a_record" });
    }
    // A member with no visibility suffix is not as Shield writes a record: the owner, a data member, an array item.
    const bare = [
      one(`owner: ${ANA}, ${data}, _nonce: 5group.public`),
      one(`${owner}, job: 88field, revision: 0u8.private, _nonce: 5group.public`),
      one(`${owner}, job: 88field.private, revision: 0u8, _nonce: 5group.public`),
    ];
    for (const text of bare) {
      expect(decodeAuthoredRecord(text), text).toEqual({ ok: false, reason: "wrong_type" });
      expect(withdrawReviewInputs(listed("Authored", text)), text).toEqual({ ok: false, reason: "wrong_type" });
    }
    const aboutLine = /about: \[ (\S+)\.private, (\S+)\.private \]/;
    expect(aboutLine.test(OFFER.recordPlaintext)).toBe(true);
    const bareAbout = OFFER.recordPlaintext.replace(aboutLine, "about: [ $1, $2.private ]");
    expect(decodeJobOfferRecord(bareAbout)).toEqual({ ok: false, reason: "wrong_type" });
    // The shape Shield writes still reads, with and without a version.
    expect(decodeAuthoredRecord(one(`${owner}, ${data}, _nonce: 5group.public, _version: 1u8.public`)).ok).toBe(true);
    expect(decodeAuthoredRecord(one(`${owner}, ${data}, _nonce: 5group.public`)).ok).toBe(true);
  });
});

// Reading

const REVIEWS = `${BASE}/program/kalux_reviews_v1.aleo/mapping/`;
const NAMES = `${BASE}/program/kalux_names_v1.aleo/mapping/`;
const textValue = (bytes: Uint8Array, min = 0) => {
  const p = packedInput(bytes, { fields: 32, min, max: REVIEWS_TEXT_BYTES });
  if (!p.ok) throw new Error(p.reason);
  return p.value;
};
const zeros = `[${Array(32).fill("0field").join(", ")}]`;
const CLEARED = `{ length: 0u16, words: ${zeros} }`;

type ReviewFields = { business: string; reviewed_at: string; updated_at: string; revision: string; status: string; stars: string; tags: string };
const reviewText = (over: Partial<ReviewFields> = {}) => {
  const f: ReviewFields = { business: BEN, reviewed_at: "500u32", updated_at: "500u32", revision: "0u8", status: "1u8", stars: "4u8", tags: "3u8", ...over };
  return `{\n  ${Object.entries(f).map(([k, v]) => `${k}: ${v}`).join(",\n  ")}\n}`;
};
const replyText = (over: Record<string, string> = {}) => {
  const words = /words: (\[.*\])/.exec(textValue(WORDS, 1))![1]!;
  const f = { revision: "0u8", replied_at: "600u32", status: "1u8", length: `${WORDS.length}u16`, words, ...over };
  return `{ ${Object.entries(f).map(([k, v]) => `${k}: ${v}`).join(", ")} }`;
};

function chain(values: Record<string, Reply>) {
  return testExplorer((url) => {
    for (const [base, prefix] of [
      [REVIEWS, ""],
      [NAMES, "names:"],
    ] as const) {
      if (url.startsWith(base)) {
        const [mapping, key] = url.slice(base.length).split("/");
        return [values[`${prefix}${mapping}/${decodeURIComponent(key!)}`] ?? json(null)];
      }
    }
    return [status(404)];
  });
}

const stored = (job: bigint, over: Partial<ReviewFields> = {}, text = textValue(WORDS), reply?: string): Record<string, Reply> => ({
  [`reviews/${job}field`]: json(reviewText(over)),
  [`texts/${job}field`]: json(text),
  ...(reply === undefined ? {} : { [`replies/${job}field`]: json(reply) }),
});

async function one(values: Record<string, Reply>, job = 88n) {
  const { explorer, vc } = chain(values);
  return drive(readReview({ explorer, table: TABLE }, job), vc);
}

describe("reading one review", () => {
  it("a shown review with its words and reply", async () => {
    expect(await one(stored(88n, {}, textValue(WORDS), replyText()))).toEqual({
      ok: true,
      value: {
        job: 88n,
        business: BEN,
        reviewedAt: 500,
        updatedAt: 500,
        revision: 0,
        state: "shown",
        stars: 4,
        tags: 3,
        words: { bytes: WORDS, padded: false },
        reply: { revision: 0, repliedAt: 600, state: "shown", words: { bytes: WORDS, padded: false } },
      },
    });
  });

  it("a rating alone, a revised review, a withdrawn one with its reply hidden, a removed reply beside a shown review", async () => {
    expect(await one(stored(88n, {}, CLEARED))).toMatchObject({ ok: true, value: { words: { bytes: new Uint8Array(0), padded: false }, reply: null } });
    expect(await one(stored(88n, { revision: "1u8", updated_at: "700u32" }, textValue(WORDS), replyText()))).toMatchObject({ ok: true, value: { revision: 1, updatedAt: 700, reply: { revision: 0 } } });
    const hidden = replyText({ status: "2u8", length: "0u16", words: zeros });
    expect(await one(stored(88n, { status: "2u8", stars: "0u8", tags: "0u8", updated_at: "900u32" }, CLEARED, hidden))).toMatchObject({
      ok: true,
      value: { state: "withdrawn", stars: 0, reply: { state: "hidden", words: { bytes: new Uint8Array(0) } } },
    });
    const removedReply = replyText({ status: "3u8", length: "0u16", words: zeros });
    expect(await one(stored(88n, {}, textValue(WORDS), removedReply))).toMatchObject({ ok: true, value: { state: "shown", reply: { state: "removed" } } });
    expect(await one(stored(88n, { status: "3u8", stars: "0u8", tags: "0u8" }, CLEARED, removedReply))).toMatchObject({ ok: true, value: { state: "removed", reply: { state: "removed" } } });
  });

  it("words past the length are read up to the length and marked, as the program stores them", async () => {
    // "abc" with a fourth byte set in the same field, and a second field set past the length.
    const padded = `{ length: 3u16, words: [${0x64636261}field, 9field, ${Array(30).fill("0field").join(", ")}] }`;
    expect(await one(stored(88n, {}, padded))).toMatchObject({ ok: true, value: { words: { bytes: new TextEncoder().encode("abc"), padded: true } } });
  });

  it("null when there is none; refuses bad input; not deployed", async () => {
    expect(await one({})).toEqual({ ok: true, value: null });
    const { explorer, vc } = chain({});
    expect(await drive(readReview({ explorer, table: TABLE }, -1n), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_job" });
    expect(await drive(readReview({ explorer }, 88n), vc)).toEqual({ ok: false, reason: "not_deployed", program: "kalux_reviews_v1" });
  });

  it("refuses what the program could not have written", async () => {
    const bad = (over: Partial<ReviewFields>, text = textValue(WORDS), reply?: string) => one(stored(88n, over, text, reply));
    const problem = (p: string) => ({ ok: false, reason: "bad_value", problem: p });
    expect(await bad({ status: "0u8" })).toEqual(problem("bad_status"));
    expect(await bad({ status: "4u8" })).toEqual(problem("bad_status"));
    expect(await bad({ revision: "2u8" })).toEqual(problem("bad_revision"));
    expect(await bad({ updated_at: "499u32" })).toEqual(problem("bad_heights"));
    expect(await bad({ updated_at: "501u32" })).toEqual(problem("bad_heights"));
    expect(await bad({ stars: "0u8" })).toEqual(problem("bad_stars"));
    expect(await bad({ stars: "6u8" })).toEqual(problem("bad_stars"));
    expect(await bad({ status: "2u8", stars: "4u8", tags: "0u8" })).toEqual(problem("not_cleared"));
    expect(await bad({ status: "2u8", stars: "0u8", tags: "1u8" }, CLEARED)).toEqual(problem("not_cleared"));
    expect(await bad({ status: "2u8", stars: "0u8", tags: "0u8" })).toEqual(problem("not_cleared"));
    expect(await bad({ reviewed_at: "500u64" })).toEqual(problem("wrong_type"));
    expect(await bad({}, `{ length: 993u16, words: ${zeros} }`)).toEqual(problem("bad_length"));
    expect(await bad({}, `{ length: 3u16, words: [${1n << 248n}field, ${Array(31).fill("0field").join(", ")}] }`)).toEqual(problem("field_out_of_range"));
    const { [`texts/88field`]: _, ...noText } = stored(88n);
    expect(await one(noText)).toEqual(problem("text_missing"));
    // Replies that do not fit their review.
    expect(await bad({}, textValue(WORDS), replyText({ revision: "1u8" }))).toEqual(problem("bad_reply_revision"));
    expect(await bad({}, textValue(WORDS), replyText({ replied_at: "499u32" }))).toEqual(problem("bad_reply_height"));
    expect(await bad({}, textValue(WORDS), replyText({ status: "2u8", length: "0u16", words: zeros }))).toEqual(problem("bad_reply_status"));
    expect(await bad({ status: "2u8", stars: "0u8", tags: "0u8" }, CLEARED, replyText())).toEqual(problem("bad_reply_status"));
    expect(await bad({}, textValue(WORDS), replyText({ status: "3u8" }))).toEqual(problem("reply_not_cleared"));
    expect(await bad({}, textValue(WORDS), replyText({ length: "0u16", words: zeros }))).toEqual(problem("bad_reply_length"));
    expect(await bad({}, textValue(WORDS), replyText({ status: "0u8" }))).toEqual(problem("bad_reply_status"));
  });
});

describe("a business's reviews", () => {
  const slot = (i: number) => `business_at/${reviewSlotText(BEN, i)}`;

  it("a page newest first, withdrawn and removed with their state, one bad entry a gap, and the tally", async () => {
    const values = {
      [`business_count/${BEN}`]: json("6u32"),
      [slot(0)]: json("10field"),
      [slot(1)]: json("11field"),
      [slot(2)]: json("12field"),
      [slot(3)]: json("13field"),
      [slot(4)]: json("1u8"),
      [slot(5)]: json("15field"),
      ...stored(10n, { stars: "5u8" }),
      ...stored(11n, { status: "2u8", stars: "0u8", tags: "0u8" }, CLEARED),
      ...stored(12n, { status: "3u8", stars: "0u8", tags: "0u8" }, CLEARED),
      ...stored(13n, { business: ANA }),
      ...stored(15n, { stars: "3u8" }),
    };
    const { explorer, vc } = chain(values);
    const page = await drive(readBusinessReviews({ explorer, table: TABLE }, BEN, { size: 10 }), vc);
    expect(page).toMatchObject({
      ok: true,
      value: {
        total: 6,
        next: null,
        entries: [
          { kind: "item", index: 5, item: { job: 15n, state: "shown", stars: 3 } },
          { kind: "gap", index: 4, reason: "bad_id" },
          { kind: "gap", index: 3, reason: "bad_item" },
          { kind: "item", index: 2, item: { job: 12n, state: "removed" } },
          { kind: "item", index: 1, item: { job: 11n, state: "withdrawn" } },
          { kind: "item", index: 0, item: { job: 10n, state: "shown", stars: 5 } },
        ],
      },
    });
    if (page.ok) expect(reviewTally(page.value.entries)).toEqual({ shown: 2, withdrawn: 1, removed: 1, gaps: 2, shownStars: 8 });
  });

  it("an index entry whose review is not there is a gap; pages go down by `before`", async () => {
    const values = { [`business_count/${BEN}`]: json("3u32"), [slot(0)]: json("10field"), [slot(1)]: json("11field"), [slot(2)]: json("12field"), ...stored(10n), ...stored(12n) };
    const { explorer, vc } = chain(values);
    const first = await drive(readBusinessReviews({ explorer, table: TABLE }, BEN, { size: 2 }), vc);
    expect(first).toMatchObject({ ok: true, value: { total: 3, next: 1, entries: [{ kind: "item", index: 2 }, { kind: "gap", index: 1, reason: "missing_item" }] } });
    expect(await drive(readBusinessReviews({ explorer, table: TABLE }, BEN, { size: 2, before: 1 }), vc)).toMatchObject({ ok: true, value: { next: null, entries: [{ kind: "item", index: 0 }] } });
  });

  it("the count, 0 when unset; a count of another type fails the page; bad input; not deployed", async () => {
    const { explorer, vc } = chain({ [`business_count/${BEN}`]: json("4u32"), [`business_count/${ANA}`]: json("4u64") });
    expect(await drive(readReviewCount({ explorer, table: TABLE }, BEN), vc)).toEqual({ ok: true, value: 4 });
    expect(await drive(readReviewCount({ explorer, table: TABLE }, ZERO_ADDRESS), vc)).toEqual({ ok: true, value: 0 });
    expect(await drive(readReviewCount({ explorer, table: TABLE }, ANA), vc)).toEqual({ ok: false, reason: "bad_value", problem: "wrong_type" });
    expect(await drive(readBusinessReviews({ explorer, table: TABLE }, ANA, { size: 2 }), vc)).toEqual({ ok: false, reason: "bad_count" });
    expect(await drive(readReviewCount({ explorer, table: TABLE }, "aleo1x"), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
    expect(await drive(readBusinessReviews({ explorer, table: TABLE }, "aleo1x", { size: 2 }), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
    expect(await drive(readBusinessReviews({ explorer }, BEN, { size: 2 }), vc)).toEqual({ ok: false, reason: "not_deployed", program: "kalux_reviews_v1" });
  });

  it("the partner list: active, retired, never added; read in the order given", async () => {
    const { explorer, vc } = chain({ "partners/1u16": json("1u8"), "partners/2u16": json("2u8"), "partners/4u16": json("3u8"), "partners/5u16": json("1u32") });
    const ctx = { explorer, table: TABLE };
    expect(await drive(readPartner(ctx, 1), vc)).toEqual({ ok: true, value: "active" });
    expect(await drive(readPartner(ctx, 2), vc)).toEqual({ ok: true, value: "retired" });
    expect(await drive(readPartner(ctx, 3), vc)).toEqual({ ok: true, value: "never_added" });
    // A status the program never writes, or of another type.
    expect(await drive(readPartner(ctx, 4), vc)).toEqual({ ok: false, reason: "bad_value", problem: "bad_partner_status" });
    expect(await drive(readPartner(ctx, 5), vc)).toEqual({ ok: false, reason: "bad_value", problem: "wrong_type" });
    // 0 is no partner app: never on the list, never read.
    for (const id of [NO_PARTNER, -1, MAX_PARTNER_ID + 1]) expect(await drive(readPartner(ctx, id), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_partner" });
    expect(await drive(readPartners(ctx, [3, 1, 2]), vc)).toEqual({
      ok: true,
      value: [
        { id: 3, status: "never_added" },
        { id: 1, status: "active" },
        { id: 2, status: "retired" },
      ],
    });
    // One bad read fails the whole; a repeated, empty or bad list is refused before any read.
    expect(await drive(readPartners(ctx, [1, 4]), vc)).toEqual({ ok: false, reason: "bad_value", problem: "bad_partner_status" });
    for (const ids of [[], [1, 1], [0, 1], [1, 70_000]]) expect(await drive(readPartners(ctx, ids), vc), JSON.stringify(ids)).toEqual({ ok: false, reason: "bad_input", problem: "bad_partner" });
    expect(await drive(readPartner({ explorer }, 1), vc)).toEqual({ ok: false, reason: "not_deployed", program: "kalux_reviews_v1" });
  });

  it("the offer fee setting, unset 0", async () => {
    const empty = chain({});
    expect(await drive(readReviewSettings({ explorer: empty.explorer, table: FULL_TABLE }), empty.vc)).toEqual({ ok: true, value: { offerFee: 0n, offersAllowed: true } });
    const set = chain({ "settings/0u8": json("9u64") });
    expect(await drive(readReviewSettings({ explorer: set.explorer, table: FULL_TABLE }), set.vc)).toEqual({ ok: true, value: { offerFee: 9n, offersAllowed: false } });
  });
});
