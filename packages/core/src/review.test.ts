import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  DEADLINE_HORIZON_BLOCKS,
  DEFAULT_OFFER_DAYS,
  JOB_DAY_BLOCKS,
  KNOWN_TAG_BITS,
  LAST_ACCEPT_BY,
  MAX_ACCEPT_BY,
  MAX_OFFER_DAYS,
  MAX_REVIEW_WORDS_ENCODED,
  MIN_OFFER_DAYS,
  OFFER_DAYS,
  REVIEW_TAGS,
  REVIEW_TEXT_BYTES,
  REVIEW_WINDOW_BLOCKS,
  REVIEW_WORDS_ALWAYS_FIT_BYTES,
  REVIEW_WORDS_MAX_BYTES,
  acceptByFor,
  deadlineCounts,
  decodeReviewWords,
  encodeReviewWords,
  isAcceptBy,
  isOfferDayCount,
  isStars,
  isWrittenTagByte,
  packReplyWords,
  packReviewWords,
  readReplyWords,
  readReviewWords,
  reviewOpenUntil,
  tagsFromByte,
  tagsToByte,
  validateReply,
  validateReview,
} from "./review";

const utf8 = (s: string) => new TextEncoder().encode(s);
const u32be = (n: number) => Uint8Array.of(n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
/** Letters and spaces in no pattern deflate can use much: about 5.7 bits a letter. */
function letters(n: number, seed = 7): string {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  let x = seed;
  let out = "";
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    out += i % 9 === 8 ? " " : abc[(x >>> 16) % abc.length];
  }
  return out.replace(/ +$/, "x");
}

describe("stars", () => {
  it("are whole numbers 1 to 5", () => {
    for (const s of [1, 2, 3, 4, 5]) expect(isStars(s)).toBe(true);
    for (const s of [0, 6, 2.5, -1, "3", null, Number.NaN]) expect(isStars(s)).toBe(false);
  });
});

describe("tags", () => {
  it("keep their bits: a bit once given never moves", () => {
    expect(REVIEW_TAGS.entries.map((e) => [e.key, e.code])).toEqual([
      ["on-time", 0],
      ["tidy", 1],
      ["clear-communication", 2],
      ["fair-price", 3],
      ["good-work", 4],
      ["would-hire-again", 5],
    ]);
    expect(KNOWN_TAG_BITS).toBe(0b0011_1111);
  });

  it("go to a byte and back, in the list's order", () => {
    expect(tagsToByte([])).toEqual({ ok: true, value: 0 });
    expect(tagsToByte(["would-hire-again", "on-time"])).toEqual({ ok: true, value: 0b10_0001 });
    expect(tagsFromByte(0b10_0001)).toEqual({ ok: true, value: ["on-time", "would-hire-again"] });
    expect(tagsFromByte(KNOWN_TAG_BITS)).toEqual({ ok: true, value: REVIEW_TAGS.keys });
  });

  it("a reader ignores bits it does not know; a writer sets none", () => {
    expect(tagsFromByte(0b1100_0000)).toEqual({ ok: true, value: [] });
    expect(tagsFromByte(0b1100_0010)).toEqual({ ok: true, value: ["tidy"] });
    expect(isWrittenTagByte(0b0000_0010)).toBe(true);
    expect(isWrittenTagByte(0b0100_0010)).toBe(false);
  });

  it("refuses a tag not in the list, one given twice, and a value that is not a byte", () => {
    expect(tagsToByte(["on-time", "on-time"])).toEqual({ ok: false, reason: "repeated_tag" });
    expect(tagsToByte(["friendly"])).toEqual({ ok: false, reason: "unknown_tag" });
    expect(tagsToByte("on-time")).toEqual({ ok: false, reason: "unknown_tag" });
    for (const v of [256, -1, 1.5, "1", null]) expect(tagsFromByte(v)).toEqual({ ok: false, reason: "not_a_byte" });
  });
});

describe("the words as bytes", () => {
  it("are the version and the text", () => {
    const bytes = encodeReviewWords("Fixed the leak.");
    expect(bytes).toEqual({ ok: true, value: Uint8Array.of(1, ...utf8("Fixed the leak.")) });
    expect(decodeReviewWords(Uint8Array.of(1, ...utf8("Fixed the leak.")))).toEqual({ ok: true, value: "Fixed the leak." });
  });

  it("refuse what would not be written, without throwing", () => {
    expect(encodeReviewWords("")).toEqual({ ok: false, reason: "bad_text" });
    expect(encodeReviewWords(" padded ")).toEqual({ ok: false, reason: "bad_text" });
    expect(encodeReviewWords("Call 555-123-4567")).toEqual({ ok: false, reason: "personal_detail" });
    expect(decodeReviewWords("x")).toEqual({ ok: false, reason: "malformed" });
    expect(decodeReviewWords(new Uint8Array(0))).toEqual({ ok: false, reason: "malformed" });
    expect(decodeReviewWords(Uint8Array.of(1))).toEqual({ ok: false, reason: "malformed" });
    expect(decodeReviewWords(Uint8Array.of(2, 0x61))).toEqual({ ok: false, reason: "unsupported_version" });
    expect(decodeReviewWords(Uint8Array.of(1, 0xff))).toEqual({ ok: false, reason: "bad_text" });
    expect(decodeReviewWords(Uint8Array.of(1, ...utf8("a\u0007")))).toEqual({ ok: false, reason: "bad_text" });
    expect(decodeReviewWords(Uint8Array.of(1, ...utf8("a\r\nb")))).toEqual({ ok: false, reason: "bad_text" });
    expect(decodeReviewWords(new Uint8Array(MAX_REVIEW_WORDS_ENCODED + 1).fill(0x61))).toEqual({ ok: false, reason: "too_large" });
    expect(decodeReviewWords(Uint8Array.of(1, ...utf8("sam@example.com")))).toEqual({ ok: false, reason: "personal_detail" });
  });
});

describe("a review's words on chain", () => {
  it("no words are no bytes, and no bytes read as no words", async () => {
    expect(await packReviewWords("")).toEqual({ ok: true, value: new Uint8Array(0) });
    expect(await readReviewWords(new Uint8Array(0))).toEqual({ ok: true, value: "" });
  });

  it("short words are stored, longer ones deflated, and both read back", async () => {
    const short = await packReviewWords("Good.");
    expect(short).toEqual({ ok: true, value: Uint8Array.of(0, 1, ...utf8("Good.")) });
    const long = "On time and tidy. ".repeat(80).trim();
    const packed = await packReviewWords(long);
    if (!packed.ok) throw new Error(packed.reason);
    expect(packed.value[0]).toBe(1);
    expect(packed.value.length).toBeLessThan(200);
    expect(await readReviewWords(packed.value)).toEqual({ ok: true, value: long });
  });

  it("990 bytes of text always fit; 1,500 fit only when they deflate to 992", async () => {
    const fits = await packReviewWords(letters(REVIEW_WORDS_ALWAYS_FIT_BYTES));
    expect(fits.ok && fits.value.length).toBeLessThanOrEqual(REVIEW_TEXT_BYTES);
    expect(await packReviewWords(letters(REVIEW_WORDS_MAX_BYTES))).toEqual({ ok: false, reason: "too_long" });
    const repetitive = "Tidy work. ".repeat(200).slice(0, REVIEW_WORDS_MAX_BYTES).trim();
    expect((await packReviewWords(repetitive)).ok).toBe(true);
    expect(await packReviewWords(`${repetitive}${"x".repeat(10)}`)).toEqual({ ok: false, reason: "bad_text" });
  });

  it("refuses personal details and text the form would not take", async () => {
    expect(await packReviewWords("Great job. I am at 12 Alder Street.")).toEqual({ ok: false, reason: "personal_detail" });
    expect(await packReviewWords("Email me: sam@example.com")).toEqual({ ok: false, reason: "personal_detail" });
    expect(await packReviewWords("ok​")).toEqual({ ok: false, reason: "bad_text" });
    expect(await packReviewWords(null as never)).toEqual({ ok: false, reason: "bad_text" });
  });

  it("reads words another encoder deflated", async () => {
    const text = "Came on time, left it tidy.\nWould hire again.";
    const inner = Uint8Array.of(1, ...utf8(text));
    const other = Uint8Array.of(1, ...u32be(inner.length), ...deflateRawSync(inner));
    expect(await readReviewWords(other)).toEqual({ ok: true, value: text });
  });

  it("refuses what it would not have written, without throwing", async () => {
    expect(await readReviewWords("x" as never)).toEqual({ ok: false, reason: "malformed" });
    expect(await readReviewWords(new Uint8Array(REVIEW_TEXT_BYTES + 1))).toEqual({ ok: false, reason: "too_large" });
    expect(await readReviewWords(Uint8Array.of(7, 1, 0x61))).toEqual({ ok: false, reason: "bad_packing" });
    expect(await readReviewWords(Uint8Array.of(1, 0, 0, 0, 3, 0xff, 0xff))).toEqual({ ok: false, reason: "bad_packing" });
    // A stated length past the longest text is refused before anything is inflated.
    expect(await readReviewWords(Uint8Array.of(1, ...u32be(MAX_REVIEW_WORDS_ENCODED + 1), ...deflateRawSync(new Uint8Array(10))))).toEqual({ ok: false, reason: "too_large" });
    // A packed empty text is not how no words are written.
    expect(await readReviewWords(Uint8Array.of(0))).toEqual({ ok: false, reason: "malformed" });
    expect(await readReviewWords(Uint8Array.of(0, 1))).toEqual({ ok: false, reason: "malformed" });
    expect(await readReviewWords(Uint8Array.of(0, 2, 0x61))).toEqual({ ok: false, reason: "unsupported_version" });
    expect(await readReviewWords(Uint8Array.of(0, 1, ...utf8("Call 555-123-4567")))).toEqual({ ok: false, reason: "personal_detail" });
  });

  // Each of these passes the text rule, and before the finders read a folded copy each was taken by
  // the form, packed and read back: a no-break space, a narrow no-break space, spaced hyphens, en
  // dashes, fullwidth and Arabic-Indic digits, a fullwidth @, a fullwidth house number, a capital
  // house letter, and a local part that starts with a sign. (A variation selector after a letter
  // no longer passes the text rule: the test below.)
  it.each([
    "Great job. Call me on 555\u00a0123\u00a04567",
    "Super travail, appelez 06\u202f12\u202f34\u202f56\u202f78",
    "Great job. Call 555 - 123 - 4567",
    "Great job. Call 555\u2013123\u20134567",
    "Great job. Call \uff15\uff15\uff15-\uff11\uff12\uff13-\uff14\uff15\uff16\uff17",
    "Great job. Call \u0665\u0665\u0665\u0661\u0662\u0663\u0664\u0665\u0666\u0667",
    "Great job. Mail john\uff20example.com",
    "Great job. I am at \uff11\uff12 Alder Street",
    "Great job. I live at 22B Baker Road",
    "Great job. Mail _john@example.com",
  ])("refuses a detail typed another way, in the form, when packed and when read: %j", async (text) => {
    expect(text.normalize("NFC")).toBe(text);
    const form = validateReview({ stars: 5, words: text });
    expect(form.ok).toBe(false);
    if (!form.ok) expect(form.problems.map((p) => [p.field, p.code])).toEqual([["words", "bad_format"]]);
    expect(validateReply({ words: text }).ok).toBe(false);
    expect(await packReviewWords(text)).toEqual({ ok: false, reason: "personal_detail" });
    expect(await packReplyWords(text)).toEqual({ ok: false, reason: "personal_detail" });
    expect(encodeReviewWords(text)).toEqual({ ok: false, reason: "personal_detail" });
    // As another writer could have put them on chain: stored, and deflated.
    const inner = Uint8Array.of(1, ...utf8(text));
    expect(await readReviewWords(Uint8Array.of(0, ...inner))).toEqual({ ok: false, reason: "personal_detail" });
    expect(await readReplyWords(Uint8Array.of(1, ...u32be(inner.length), ...deflateRawSync(inner)))).toEqual({ ok: false, reason: "personal_detail" });
  });

  it("refuses a variation selector hidden in an email address as a character, in the form, when packed and when read", async () => {
    const text = "Great job. Mail john\ufe0f@example.com";
    const form = validateReview({ stars: 5, words: text });
    expect(form.ok).toBe(false);
    if (!form.ok) expect(form.problems.map((p) => [p.field, p.code])).toEqual([["words", "bad_characters"]]);
    expect(validateReply({ words: text }).ok).toBe(false);
    expect(await packReviewWords(text)).toEqual({ ok: false, reason: "bad_text" });
    expect(await packReplyWords(text)).toEqual({ ok: false, reason: "bad_text" });
    const inner = Uint8Array.of(1, ...utf8(text));
    expect(await readReviewWords(Uint8Array.of(0, ...inner))).toEqual({ ok: false, reason: "bad_text" });
  });
});

describe("a reply's words on chain", () => {
  it("are never empty", async () => {
    expect(await packReplyWords("")).toEqual({ ok: false, reason: "bad_text" });
    expect(await readReplyWords(new Uint8Array(0))).toEqual({ ok: false, reason: "empty" });
  });

  it("pack and read back as a review's do, with the same refusals", async () => {
    const packed = await packReplyWords("Thank you. We fixed the gutter the next week.");
    if (!packed.ok) throw new Error(packed.reason);
    expect(await readReplyWords(packed.value)).toEqual({ ok: true, value: "Thank you. We fixed the gutter the next week." });
    expect(await packReplyWords("We know you live at 12 Alder Street.")).toEqual({ ok: false, reason: "personal_detail" });
    expect(await packReplyWords(letters(REVIEW_WORDS_MAX_BYTES))).toEqual({ ok: false, reason: "too_long" });
  });
});

describe("the forms", () => {
  it("take a review with stars, tags and words, cleaned", () => {
    expect(validateReview({ stars: 5, tags: ["fair-price", "on-time"], words: "  Good work.\r\nOn time.  " })).toEqual({
      ok: true,
      value: { stars: 5, tags: ["on-time", "fair-price"], tagByte: 0b1001, words: "Good work.\nOn time." },
    });
  });

  it("take a rating alone, with the words empty or left out", () => {
    expect(validateReview({ stars: 3, words: "" })).toEqual({ ok: true, value: { stars: 3, tags: [], tagByte: 0, words: "" } });
    expect(validateReview({ stars: 5 })).toEqual({ ok: true, value: { stars: 5, tags: [], tagByte: 0, words: "" } });
    expect(validateReview({ stars: 5, tags: ["tidy"], words: undefined })).toEqual({ ok: true, value: { stars: 5, tags: ["tidy"], tagByte: 0b10, words: "" } });
    // Words that are there and are not text are still refused, and a reply's words are never optional.
    const notText = validateReview({ stars: 5, words: 7 });
    expect(notText.ok).toBe(false);
    if (!notText.ok) expect(notText.problems.map((p) => [p.field, p.code])).toEqual([["words", "required"]]);
    expect(validateReview({ stars: 5, words: null }).ok).toBe(false);
    expect(validateReply({}).ok).toBe(false);
  });

  it("say what is wrong with each field", () => {
    const r = validateReview({ stars: 6, tags: ["friendly"], words: "x".repeat(REVIEW_WORDS_MAX_BYTES + 1) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.map((p) => [p.field, p.code])).toEqual([["stars", "out_of_range"], ["tags", "not_in_list"], ["words", "too_long"]]);
    expect(validateReview(null as never).ok).toBe(false);
  });

  it("refuse personal details in a review and in a reply, naming what was read", () => {
    const r = validateReview({ stars: 4, tags: [], words: "Call me on 555-123-4567 with questions." });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.problems).toHaveLength(1);
      expect(r.problems[0]).toMatchObject({ field: "words", code: "bad_format" });
      expect(r.problems[0]?.message).toMatch(/^"555-123-4567" reads as a phone number\. Reviews are public for good/);
    }
    const reply = validateReply({ words: "Thanks, see you at 12 Alder Street." });
    expect(reply.ok).toBe(false);
    if (!reply.ok) expect(reply.problems[0]?.message).toMatch(/reads as a street address\. Replies are public for good/);
    expect(validateReply({ words: "  Thank you.  " })).toEqual({ ok: true, value: { words: "Thank you." } });
    expect(validateReply({ words: "" }).ok).toBe(false);
  });
});

describe("heights", () => {
  it("match the reviews program's constants", () => {
    expect(REVIEW_WINDOW_BLOCKS).toBe(10_512_000);
    expect(MAX_ACCEPT_BY).toBe(4_284_455_295);
    expect(LAST_ACCEPT_BY % JOB_DAY_BLOCKS).toBe(0);
    expect(LAST_ACCEPT_BY).toBeLessThanOrEqual(MAX_ACCEPT_BY);
    expect(LAST_ACCEPT_BY + JOB_DAY_BLOCKS).toBeGreaterThan(MAX_ACCEPT_BY);
    expect(reviewOpenUntil(LAST_ACCEPT_BY)).toBeLessThanOrEqual(0xffff_ffff);
  });

  it("the form's days today: a deadline is always a whole day, at least the days chosen ahead and less than one more", () => {
    expect(OFFER_DAYS).toEqual([7, 14, 30]);
    expect(DEFAULT_OFFER_DAYS).toBe(14);
    for (const height of [0, 1, 28_799, 28_800, 28_801, 9_999_999])
      for (const days of OFFER_DAYS) {
        const at = acceptByFor(height, days);
        if (at === null) throw new Error("none");
        expect(isAcceptBy(at)).toBe(true);
        expect(at - height).toBeGreaterThanOrEqual(days * JOB_DAY_BLOCKS);
        expect(at - height).toBeLessThan((days + 1) * JOB_DAY_BLOCKS);
      }
    expect(acceptByFor(28_800, 7)).toBe(8 * 28_800);
  });

  it("takes any whole number of days from 1 to 365: a multiple of 28,800, never 366 days or more ahead", () => {
    expect([MIN_OFFER_DAYS, MAX_OFFER_DAYS]).toEqual([1, 365]);
    expect(DEADLINE_HORIZON_BLOCKS).toBe(10_540_800);
    // Heights at, just after and just before a whole day, and far along.
    for (const height of [0, 1, 28_799, 28_800, 28_801, 9_999_999, 1_000_000_000]) {
      for (let days = MIN_OFFER_DAYS; days <= MAX_OFFER_DAYS; days++) {
        const at = acceptByFor(height, days);
        if (at === null) throw new Error(`none for ${days} days at ${height}`);
        expect(at % JOB_DAY_BLOCKS).toBe(0);
        expect(isAcceptBy(at)).toBe(true);
        expect(at - height).toBeGreaterThanOrEqual(days * JOB_DAY_BLOCKS);
        expect(at - height).toBeLessThan((days + 1) * JOB_DAY_BLOCKS);
        expect(at - height).toBeLessThan(DEADLINE_HORIZON_BLOCKS);
        expect(deadlineCounts(at, height)).toBe(true);
      }
    }
    // The farthest a deadline the app writes can be: 365 days and one day less one block.
    expect(acceptByFor(1, 365)! - 1).toBe(10_540_799);
    expect(acceptByFor(28_800, 1)).toBe(2 * 28_800);
    expect(acceptByFor(28_800, 365)).toBe(366 * 28_800);
  });

  it("refuses days that are not a whole number from 1 to 365; 365 and 1 pass beside them", () => {
    for (const days of [0, 366, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "7", null]) {
      expect(isOfferDayCount(days), String(days)).toBe(false);
      expect(acceptByFor(100, days as number), String(days)).toBeNull();
    }
    for (const days of [1, 2, 10, 364, 365]) {
      expect(isOfferDayCount(days)).toBe(true);
      expect(acceptByFor(100, days)).not.toBeNull();
    }
  });

  it("a deadline counts when it is a whole day less than 366 days ahead of the height read", () => {
    const h = 1_000 * JOB_DAY_BLOCKS;
    // At the edge: 365 days ahead counts, 366 does not; one block either side of the edge.
    expect(deadlineCounts(h + 365 * JOB_DAY_BLOCKS, h)).toBe(true);
    expect(deadlineCounts(h + 366 * JOB_DAY_BLOCKS, h)).toBe(false);
    expect(deadlineCounts(h + 366 * JOB_DAY_BLOCKS, h + 1)).toBe(true);
    expect(deadlineCounts(h + 366 * JOB_DAY_BLOCKS, h - 1)).toBe(false);
    // Not a whole day: refused, while the whole day beside it counts.
    expect(deadlineCounts(h + 30 * JOB_DAY_BLOCKS + 1, h)).toBe(false);
    expect(deadlineCounts(h + 30 * JOB_DAY_BLOCKS, h)).toBe(true);
    // Already passed: it still counts (whether it leaves time to accept is another test).
    expect(deadlineCounts(h - JOB_DAY_BLOCKS, h)).toBe(true);
    // Far ahead, past the last the program takes, 0, or not a number: never.
    for (const v of [LAST_ACCEPT_BY + JOB_DAY_BLOCKS, 0, -JOB_DAY_BLOCKS, String(h), null]) expect(deadlineCounts(v, h)).toBe(false);
    expect(deadlineCounts(LAST_ACCEPT_BY, LAST_ACCEPT_BY - 365 * JOB_DAY_BLOCKS)).toBe(true);
    expect(deadlineCounts(LAST_ACCEPT_BY, LAST_ACCEPT_BY - 366 * JOB_DAY_BLOCKS)).toBe(false);
    // A height that is not one: never.
    for (const height of [-1, 1.5, Number.NaN]) expect(deadlineCounts(h, height)).toBe(false);
  });

  it("refuses a height that is not one, and a deadline past the last", () => {
    expect(acceptByFor(-1, 7)).toBeNull();
    expect(acceptByFor(1.5, 7)).toBeNull();
    expect(acceptByFor(LAST_ACCEPT_BY, 7)).toBeNull();
    for (const v of [0, 28_801, LAST_ACCEPT_BY + JOB_DAY_BLOCKS, "28800", null]) expect(isAcceptBy(v)).toBe(false);
  });
});
