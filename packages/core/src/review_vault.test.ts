import { toBase64Url } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import { readCollection } from "./collections";
import { findPersonalDetail } from "./personal_details";
import { JOB_DAY_BLOCKS, LAST_ACCEPT_BY, packReplyWords, packReviewWords } from "./review";
import { EMPTY_JOBS, EMPTY_REVIEWS, JOB_FIELD_MODULUS, MAX_OFFERED_JOBS, isJobId, parseJobs, parseReviews } from "./review_vault";
import { localId } from "./test_support";

const CUSTOMER = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const BUSINESS = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z";
const b64 = (n: number, fill = 7) => toBase64Url(new Uint8Array(n).fill(fill));
const DAY = JOB_DAY_BLOCKS;

const offered = (over: Record<string, unknown> = {}) => ({
  ref: localId(),
  conversationId: localId(),
  customer: CUSTOMER,
  nonce: b64(31, 9),
  about: b64(32, 3),
  days: 14,
  acceptBy: 200 * DAY,
  job: null,
  accepted: false,
  at: 10,
  ...over,
});
const received = (over: Record<string, unknown> = {}) => ({ job: "12345", conversationId: localId(), business: BUSINESS, about: b64(32, 3), acceptBy: 200 * DAY, stage: "offered", at: 11, ...over });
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
    expect(parseJobs(EMPTY_JOBS)).toEqual({ ok: true, value: EMPTY_JOBS });
    const value = { v: 1, offered: [offered(), offered({ nonce: b64(31, 8), job: "99", accepted: true })], received: [received(), received({ job: "7", stage: "accepted" })] };
    expect(parseJobs(value)).toEqual({ ok: true, value });
    expect(readCollection("jobs", value)).toEqual({ ok: true, value: { kind: "jobs", value }, migrated: false });
  });

  it.each<[string, unknown]>([
    ["a nonce of 30 bytes", { offered: [offered({ nonce: b64(30) })] }],
    ["a nonce of zeros", { offered: [offered({ nonce: b64(31, 0) })] }],
    ["an about of 31 bytes", { offered: [offered({ about: b64(31) })] }],
    ["days outside the set", { offered: [offered({ days: 10 })] }],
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
