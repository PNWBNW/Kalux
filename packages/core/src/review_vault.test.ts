import { toBase64Url } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import { readCollection } from "./collections";
import { findPersonalDetail } from "./personal_details";
import { JOB_DAY_BLOCKS, LAST_ACCEPT_BY, packReplyWords, packReviewWords } from "./review";
import { EMPTY_JOBS, EMPTY_REVIEWS, JOBS_VERSION, JOB_FIELD_MODULUS, MAX_EARLIER_DEADLINES, MAX_OFFERED_JOBS, isJobId, parseJobs, parseReviews } from "./review_vault";
import { TERMS_HEADER_BYTES, TERMS_MAX_BYTES } from "./terms";
import { localId } from "./test_support";

const CUSTOMER = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const BUSINESS = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z";
const b64 = (n: number, fill = 7) => toBase64Url(new Uint8Array(n).fill(fill));
const DAY = JOB_DAY_BLOCKS;
/** Terms bytes by their shape, as the collection keeps them: format byte, then the kind, `n` bytes in all. */
const terms = (kind: number, n = 120) => toBase64Url(new Uint8Array(n).fill(5).map((b, i) => (i === 0 ? 1 : i === 1 ? kind : b)));

const offered = (over: Record<string, unknown> = {}) => ({
  ref: localId(),
  conversationId: localId(),
  customer: CUSTOMER,
  nonce: b64(31, 9),
  about: b64(32, 3),
  kind: 1,
  partner: 0,
  terms: terms(1),
  days: 14,
  acceptBy: 200 * DAY,
  earlier: [],
  offerId: null,
  job: null,
  accepted: false,
  onward: null,
  handoff: null,
  at: 10,
  ...over,
});
const received = (over: Record<string, unknown> = {}) => ({
  job: "12345",
  conversationId: localId(),
  business: BUSINESS,
  about: b64(32, 3),
  acceptBy: 200 * DAY,
  stage: "offered",
  kind: null,
  partner: null,
  terms: null,
  slip: null,
  onward: null,
  handoff: null,
  at: 11,
  ...over,
});
const written = (over: Record<string, unknown> = {}) => ({
  job: "12345",
  business: BUSINESS,
  acceptBy: 200 * DAY,
  stars: 4,
  tags: 0b10_0001,
  words: "On time.\nWould hire again.",
  revision: 0,
  withdrawn: false,
  onChain: false,
  at: 12,
  ...over,
});
const reply = (over: Record<string, unknown> = {}) => ({ job: "12345", revision: 0, words: "Thank you.", onChain: true, at: 13, ...over });

describe("job ids", () => {
  it("are below the modulus of Aleo's field, worked out from the curve and not copied", () => {
    // The scalar field of BLS12-377: r = x^4 - x^2 + 1 for the curve's parameter x. The chain
    // package keeps the same number as FIELD_MODULUS; core cannot import it, so this is the tie.
    const x = 0x8508c00000000001n;
    expect(JOB_FIELD_MODULUS).toBe(x ** 4n - x ** 2n + 1n);
    expect(JOB_FIELD_MODULUS.toString(2).length).toBe(253);
  });

  it("are the decimal text of a field element", () => {
    for (const v of ["0", "1", "12345", (JOB_FIELD_MODULUS - 1n).toString()]) expect(isJobId(v)).toBe(true);
    for (const v of [JOB_FIELD_MODULUS.toString(), "01", "-1", "1field", "", 12345, null]) expect(isJobId(v)).toBe(false);
  });
});

describe("the jobs collection", () => {
  it("reads the empty one, and offers on both sides", () => {
    expect(JOBS_VERSION).toBe(2);
    expect(parseJobs(EMPTY_JOBS)).toEqual({ ok: true, value: EMPTY_JOBS });
    const value = { v: 2, offered: [offered(), offered({ nonce: b64(31, 8), job: "99", accepted: true })], received: [received(), received({ job: "7", stage: "accepted" })] };
    expect(parseJobs(value)).toEqual({ ok: true, value });
    expect(readCollection("jobs", value)).toEqual({ ok: true, value: { kind: "jobs", value }, migrated: false });
  });

  it("reads the members of the hand-off when a later slice fills them", () => {
    const value = {
      v: 2,
      offered: [
        offered({ kind: 3, partner: 1, terms: terms(3), days: 365, earlier: [100 * DAY, 150 * DAY], offerId: "77", job: "99", accepted: true, onward: CUSTOMER, handoff: "4242" }),
        offered({ nonce: b64(31, 8), kind: 2, partner: 65_535, terms: terms(2, TERMS_MAX_BYTES), days: 1 }),
        // The twins of the boundaries refused below: the shortest terms, the most earlier deadlines.
        offered({ nonce: b64(31, 6), terms: terms(1, TERMS_HEADER_BYTES + 2), earlier: Array.from({ length: MAX_EARLIER_DEADLINES }, (_, i) => (i + 1) * DAY), acceptBy: (MAX_EARLIER_DEADLINES + 2) * DAY }),
      ],
      received: [received({ kind: 2, partner: 1, terms: terms(2), slip: 200 * DAY, onward: CUSTOMER, handoff: "4242", stage: "accepted" }), received({ job: "7", kind: 1, partner: 0 })],
    };
    expect(parseJobs(value)).toEqual({ ok: true, value });
  });

  it("does not read version 1, which was never written on a real build: nothing is migrated", () => {
    const v1 = { v: 1, offered: [], received: [] };
    expect(parseJobs(v1)).toEqual({ ok: false, reason: "damaged" });
    expect(readCollection("jobs", v1)).toEqual({ ok: false, reason: "unknown_version" });
    expect(readCollection("jobs", { ...v1, v: 3 })).toEqual({ ok: false, reason: "newer_version" });
    // The twin: the same empty lists at version 2 read.
    expect(readCollection("jobs", { ...v1, v: 2 })).toMatchObject({ ok: true, migrated: false });
  });

  it.each<[string, unknown]>([
    ["a nonce of 30 bytes", { offered: [offered({ nonce: b64(30) })] }],
    ["a nonce of zeros", { offered: [offered({ nonce: b64(31, 0) })] }],
    ["an about of 31 bytes", { offered: [offered({ about: b64(31) })] }],
    ["days of 0", { offered: [offered({ days: 0 })] }],
    ["days of 366", { offered: [offered({ days: 366 })] }],
    ["days not whole", { offered: [offered({ days: 7.5 })] }],
    ["a kind of 0", { offered: [offered({ kind: 0, terms: terms(0) })] }],
    ["a kind of 4", { offered: [offered({ kind: 4, terms: terms(4) })] }],
    ["terms of another kind", { offered: [offered({ kind: 2, terms: terms(1) })] }],
    ["terms shorter than a header and a letter length", { offered: [offered({ terms: terms(1, TERMS_HEADER_BYTES + 1) })] }],
    ["terms past the largest", { offered: [offered({ terms: terms(1, TERMS_MAX_BYTES + 1) })] }],
    ["terms that are not base64url", { offered: [offered({ terms: "a+b/" })] }],
    ["a partner past a u16", { offered: [offered({ partner: 65_536 })] }],
    ["a partner below 0", { offered: [offered({ partner: -1 })] }],
    ["no earlier list", { offered: [offered({ earlier: null })] }],
    ["an earlier deadline not on a whole day", { offered: [offered({ earlier: [100 * DAY + 1] })] }],
    ["an earlier deadline equal to the current one", { offered: [offered({ earlier: [200 * DAY] })] }],
    ["earlier deadlines not rising", { offered: [offered({ earlier: [150 * DAY, 100 * DAY] })] }],
    ["too many earlier deadlines", { offered: [offered({ earlier: Array.from({ length: MAX_EARLIER_DEADLINES + 1 }, (_, i) => (i + 1) * DAY), acceptBy: (MAX_EARLIER_DEADLINES + 2) * DAY })] }],
    ["an offer id past the field", { offered: [offered({ offerId: JOB_FIELD_MODULUS.toString() })] }],
    ["two offers with one offer id", { offered: [offered({ offerId: "5" }), offered({ nonce: b64(31, 8), offerId: "5" })] }],
    ["an onward account before acceptance", { offered: [offered({ onward: CUSTOMER, handoff: "1" })] }],
    ["an onward account with no hand-off value", { offered: [offered({ job: "9", accepted: true, onward: CUSTOMER })] }],
    ["a hand-off value with no onward account", { offered: [offered({ job: "9", accepted: true, handoff: "1" })] }],
    ["a member missing", { offered: [(() => { const o: Record<string, unknown> = offered(); delete o.earlier; return o; })()] }],
    ["a received kind with no partner", { received: [received({ kind: 1 })] }],
    ["a received partner with no kind", { received: [received({ partner: 0 })] }],
    ["received terms with no kind", { received: [received({ terms: terms(1) })] }],
    ["received terms of another kind", { received: [received({ kind: 2, partner: 0, terms: terms(1) })] }],
    ["a received slip not on a whole day", { received: [received({ slip: 200 * DAY + 1 })] }],
    ["a received onward account that is the business", { received: [received({ onward: BUSINESS })] }],
    ["a received hand-off value with no onward account", { received: [received({ handoff: "1" })] }],
    ["a received member missing", { received: [(() => { const r: Record<string, unknown> = received(); delete r.slip; return r; })()] }],
    ["a deadline not on a whole day", { offered: [offered({ acceptBy: 200 * DAY + 1 })] }],
    ["a deadline past the last", { offered: [offered({ acceptBy: LAST_ACCEPT_BY + DAY })] }],
    ["accepted with no job id", { offered: [offered({ accepted: true })] }],
    ["a customer that is not an address", { offered: [offered({ customer: "aleo1nope" })] }],
    ["a job id past the field", { offered: [offered({ job: JOB_FIELD_MODULUS.toString() })] }],
    ["two offers with one reference", (() => { const ref = localId(); return { offered: [offered({ ref }), offered({ ref, nonce: b64(31, 8) })] }; })()],
    ["two offers with one nonce", { offered: [offered(), offered()] }],
    ["two offers with one job id", { offered: [offered({ job: "5" }), offered({ nonce: b64(31, 8), job: "5" })] }],
    ["two received offers with one job id", { received: [received(), received()] }],
    ["a stage not in the list", { received: [received({ stage: "done" })] }],
    ["an extra member", { received: [received({ extra: 1 })] }],
    ["a sparse list", { received: [, received()] }],
    ["too many offers", { offered: Array.from({ length: MAX_OFFERED_JOBS + 1 }, (_, i) => offered({ nonce: toBase64Url(new Uint8Array(31).fill(1).map((b, j) => (j < 4 ? (i >> (8 * j)) & 0xff : b))) })) }],
  ])("is damaged with %s", (_, over) => {
    expect(parseJobs({ ...EMPTY_JOBS, ...(over as object) })).toEqual({ ok: false, reason: "damaged" });
  });
});

describe("the reviews collection", () => {
  it("reads the empty one, reviews written and replies sent", () => {
    expect(parseReviews(EMPTY_REVIEWS)).toEqual({ ok: true, value: EMPTY_REVIEWS });
    const value = {
      v: 1,
      written: [written(), written({ job: "8", words: "", tags: 0, revision: 1, onChain: true }), written({ job: "9", stars: 0, tags: 0, words: "", withdrawn: true })],
      replies: [reply(), reply({ revision: 1, words: "We came back and fixed it." })],
    };
    expect(parseReviews(value)).toEqual({ ok: true, value });
    expect(readCollection("reviews", value)).toEqual({ ok: true, value: { kind: "reviews", value }, migrated: false });
  });

  it.each<[string, unknown]>([
    ["stars out of range", { written: [written({ stars: 6 })] }],
    ["a tag bit not in the list", { written: [written({ tags: 0b0100_0000 })] }],
    ["words not in their kept form", { written: [written({ words: " Good. " })] }],
    ["words with a character that draws nothing", { written: [written({ words: "Good\u200b work." })] }],
    ["words past 1,500 bytes", { written: [written({ words: "x".repeat(1_501) })] }],
    ["words that are not text", { written: [written({ words: 7 })] }],
    ["a withdrawn review that kept its words", { written: [written({ withdrawn: true, stars: 0, tags: 0 })] }],
    ["a withdrawn review that kept its stars", { written: [written({ withdrawn: true, words: "", tags: 0 })] }],
    ["a revision of 2", { written: [written({ revision: 2 })] }],
    ["two reviews of one job", { written: [written(), written()] }],
    ["an empty reply", { replies: [reply({ words: "" })] }],
    ["a reply not in its kept form", { replies: [reply({ words: "Thank you.\r\n" })] }],
    ["two replies to one revision", { replies: [reply(), reply({ words: "Again." })] }],
    ["a business that is not an address", { written: [written({ business: "sam" })] }],
  ])("is damaged with %s", (_, over) => {
    expect(parseReviews({ ...EMPTY_REVIEWS, ...(over as object) })).toEqual({ ok: false, reason: "damaged" });
  });

  // The personal-detail check finds common forms and later versions may tighten it. Words an earlier
  // version kept must still read, or one review would make every review and reply unreadable and
  // the account could no longer revise or withdraw any of them. The check runs when words are
  // written and each time they are packed to send, not here.
  it("reads words a personal-detail check would refuse, and packing them to send still refuses them", async () => {
    const kept = ["Call 555-123-4567", "Write to sam@example.com", "We came to 12 Alder Street.", "Call 555 - 123 - 4567", "Call me on 555\u00a0123\u00a04567"];
    for (const words of kept) expect(findPersonalDetail(words), words).not.toBeNull();
    const value = {
      v: 1,
      written: [written(), ...kept.map((words, i) => written({ job: String(100 + i), words }))],
      replies: [reply(), ...kept.map((words, i) => reply({ job: String(100 + i), words }))],
    };
    expect(parseReviews(value)).toEqual({ ok: true, value });
    expect(readCollection("reviews", value)).toEqual({ ok: true, value: { kind: "reviews", value }, migrated: false });
    for (const words of kept) {
      expect(await packReviewWords(words)).toEqual({ ok: false, reason: "personal_detail" });
      expect(await packReplyWords(words)).toEqual({ ok: false, reason: "personal_detail" });
    }
  });
});
