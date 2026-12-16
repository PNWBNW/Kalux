import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TAGS, TAG_SHAPE, fromHex, sha3_256, toHex } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import { MAX_PAY_CENTS } from "./pay";
import {
  TERMS_CLOSES,
  TERMS_CURRENCIES,
  TERMS_EMPLOYMENT_TYPES,
  TERMS_HEADER_BYTES,
  TERMS_KINDS,
  TERMS_LETTER,
  TERMS_MAX_AMOUNT,
  TERMS_MAX_BYTES,
  TERMS_PAY_FREQUENCIES,
  TERMS_PAY_TYPES,
  TERMS_PRICE_TYPES,
  TERMS_PROVIDERS,
  TERMS_RELATIONSHIPS,
  TERMS_SCOPE,
  TERMS_TAG,
  TERMS_TITLE,
  TERMS_WEEKDAYS,
  type BusinessTerms,
  type CustomerTerms,
  type JobTerms,
  type Terms,
  type TermsFailure,
  decodeTerms,
  encodeTerms,
  isTermsDate,
  isTermsText,
  readTermsText,
  termsHash,
} from "./terms";
import { JOB_KINDS, PAY_TYPES } from "./vocabulary";

const SRC = dirname(fileURLToPath(import.meta.url));
const bytesOf = (hex: string): Uint8Array => {
  const b = fromHex(hex);
  if (b === null) throw new Error("not hex");
  return b;
};

// ---- the fixture: written by ../scripts/terms_vectors.py, which derives it from part 4 alone ----

type Fixture = {
  terms: { name: string; values: Record<string, unknown>; fields: string; bytes: string; sha3_256: string; hash: string }[];
  must_refuse: { name: string; reason: TermsFailure; bytes: string }[];
  must_read: { name: string; bytes: string; hash: string }[];
};
const FIXTURE = JSON.parse(readFileSync(join(SRC, "terms.vectors.json"), "utf8")) as Fixture;

/** A fixture's values as a terms value: the salt as bytes. */
const termsOf = (values: Record<string, unknown>): Terms => ({ ...values, salt: bytesOf(values.salt as string) }) as Terms;

const [V1, V2, V3] = FIXTURE.terms.map((t) => termsOf(t.values)) as [JobTerms, CustomerTerms, BusinessTerms];
const BYTES = FIXTURE.terms.map((t) => bytesOf(t.bytes));
const [B1, B2, B3] = BYTES as [Uint8Array, Uint8Array, Uint8Array];

const encoded = (t: Terms): Uint8Array => {
  const r = encodeTerms(t);
  if (!r.ok) throw new Error(`not written: ${r.reason}`);
  return r.value;
};
const reason = (bytes: Uint8Array) => {
  const r = decodeTerms(bytes);
  return r.ok ? "read" : r.reason;
};
/** The bytes with `with` written at `at`, the rest unchanged. */
function patch(bytes: Uint8Array, at: number, with_: readonly number[]): Uint8Array {
  const out = Uint8Array.from(bytes);
  out.set(with_, at);
  return out;
}
const u16 = (n: number) => [n >> 8, n & 0xff];
const u64 = (n: bigint) => Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(8 * (7 - i))) & 0xffn));
const date = (y: number, m: number, d: number) => [...u16(y), m, d];
const UNSET = [0, 0, 0, 0];

describe("the test vectors of part 4", () => {
  it("are the ones the document prints, byte for byte", () => {
    const doc = readFileSync(join(SRC, "..", "..", "..", "docs", "architecture", "HANDOFF.md"), "utf8");
    const printed = [...doc.matchAll(/```\nterms bytes \((\d+); the fields are the first (\d+)\):\n([0-9a-f\n]+)\nSHA3-256: ([0-9a-f]+)\nterms hash: (\d+)field\n```/g)];
    expect(printed).toHaveLength(3);
    printed.forEach((m, i) => {
      const t = FIXTURE.terms[i]!;
      expect(m[3]!.replace(/\n/g, "")).toBe(t.bytes);
      expect(Number(m[1])).toBe(t.bytes.length / 2);
      expect(t.bytes.slice(0, Number(m[2]) * 2)).toBe(t.fields);
      expect(m[4]).toBe(t.sha3_256);
      expect(m[5]).toBe(t.hash);
    });
    const flat = doc.replace(/\s+/g, "");
    for (const r of FIXTURE.must_read) expect(flat).toContain(`termshash${r.hash}`);
  });

  it.each(FIXTURE.terms.map((t, i) => [t.name, i] as const))("%s: written, read and hashed exactly", (_, i) => {
    const t = FIXTURE.terms[i]!;
    const terms = termsOf(t.values);
    expect(toHex(encoded(terms))).toBe(t.bytes);
    expect(decodeTerms(bytesOf(t.bytes))).toEqual({ ok: true, value: terms });
    const tag = Uint8Array.from(TERMS_TAG, (c) => c.charCodeAt(0));
    const bytes = bytesOf(t.bytes);
    const input = new Uint8Array(tag.length + bytes.length);
    input.set(tag);
    input.set(bytes, tag.length);
    expect(toHex(sha3_256(input))).toBe(t.sha3_256);
    expect(termsHash(bytes)).toBe(BigInt(t.hash));
    expect(termsHash(bytes) < 1n << 248n).toBe(true);
  });

  it("the kind byte is at offset 1 and the salt at offsets 2 to 33", () => {
    for (const [i, b] of BYTES.entries()) {
      expect(b[0]).toBe(0x01);
      expect(b[1]).toBe(i + 1);
      expect(toHex(b.subarray(2, TERMS_HEADER_BYTES))).toBe(FIXTURE.terms[i]!.values.salt);
    }
  });

  it("the hash is 31 bytes of SHA3-256 read little-endian, as the name keys are made", () => {
    // Every value below 2^248 can come out, so the top byte of the field is the digest's 31st byte.
    const digest = sha3_256(Uint8Array.from([...Uint8Array.from(TERMS_TAG, (c) => c.charCodeAt(0)), ...B1]));
    expect(termsHash(B1) >> 240n).toBe(BigInt(digest[30]!));
    expect(termsHash(B1) & 0xffn).toBe(BigInt(digest[0]!));
    expect(TERMS_TAG).toMatch(TAG_SHAPE);
    // One registration: crypto's, which the export's tags sit beside.
    expect(TERMS_TAG).toBe(TAGS.TERMS);
  });
});

describe("must be refused, must be read", () => {
  it("holds the 34 cases of part 4 and the two to read", () => {
    expect(FIXTURE.must_refuse).toHaveLength(34);
    expect(FIXTURE.must_read).toHaveLength(2);
  });

  it.each(FIXTURE.must_refuse.map((r) => [r.name, r.reason, r.bytes] as const))("refuses %s (%s)", (_, why, hex) => {
    expect(decodeTerms(bytesOf(hex))).toEqual({ ok: false, reason: why });
  });

  it.each(FIXTURE.must_read.map((r) => [r.name, r.bytes, r.hash] as const))("reads %s, and hashes it as part 4 prints", (_, hex, hash) => {
    const bytes = bytesOf(hex);
    const read = decodeTerms(bytes);
    if (!read.ok) throw new Error(read.reason);
    expect(termsHash(bytes)).toBe(BigInt(hash));
    // Written again exactly as it was: the writer does not normalise.
    expect(toHex(encoded(read.value))).toBe(hex);
  });
});

describe("reading is strict: each refusal beside a twin that is read", () => {
  // Offsets in the kind 1 vector: title 34..51, employment 52, pay type 53, currency 54, rate 55..62,
  // pay frequency 63, start 64..67, minutes 68..69, week start 70, work days 71, letter 72.
  // Kind 2: title 34..50, scope 51..103, price 104, currency 105, amount 106..113, start 114..117,
  // end 118..121, closes 122, warranty 123..124, letter 125. Kind 3: title 34..54, relationship 55,
  // provider 56, scope 57..118, price 119, currency 120, amount 121..128, start 129..132,
  // end 133..136, net days 137..138, letter 139.
  it("the offsets are the vectors'", () => {
    expect([B1[52], B1[63], B1[70], B1[71], B1[72], B1[73]]).toEqual([1, 2, 1, 0x1f, 0, 0x2f]);
    expect([B2[104], B2[105], B2[122], B2[125], B2[126]]).toEqual([1, 1, 2, 0, 0]);
    expect([B3[55], B3[56], B3[119], B3[120], B3[137], B3[138], B3[139]]).toEqual([1, 2, 1, 1, 0, 30, 0]);
  });

  it("a format other than 01", () => {
    expect(reason(patch(B1, 0, [1]))).toBe("read");
    for (const f of [0, 2, 0xff]) for (const b of BYTES) expect(reason(patch(b, 0, [f]))).toBe("bad_format");
  });

  it("a kind other than 1 to 3", () => {
    for (const b of BYTES) expect(reason(b)).toBe("read");
    for (const k of [0, 4, 0xff]) for (const b of BYTES) expect(reason(patch(b, 1, [k]))).toBe("bad_kind");
  });

  it("a code outside its table, for every code of every kind", () => {
    const cases: [string, Uint8Array, number, number, number][] = [
      // name, vector, offset, the highest code (read), the first past it (refused)
      ["employment_type", B1, 52, 6, 7],
      ["pay_type", B1, 53, 6, 7],
      ["currency (kind 1)", B1, 54, 1, 2],
      ["pay_frequency", B1, 63, 5, 6],
      ["week_start", B1, 70, 7, 8],
      ["price_type (kind 2)", B2, 104, 3, 4],
      ["currency (kind 2)", B2, 105, 1, 2],
      ["closes", B2, 122, 3, 5],
      ["relationship", B3, 55, 4, 5],
      ["provider", B3, 56, 2, 3],
      ["price_type (kind 3)", B3, 119, 4, 5],
      ["currency (kind 3)", B3, 120, 1, 2],
    ];
    for (const [name, b, at, highest, past] of cases) {
      expect(reason(patch(b, at, [highest])), name).toBe("read");
      expect(reason(patch(b, at, [1])), name).toBe("read");
      expect(reason(patch(b, at, [past])), name).toBe("bad_code");
      expect(reason(patch(b, at, [0])), name).toBe("bad_code");
      expect(reason(patch(b, at, [0xff])), name).toBe("bad_code");
    }
  });

  it("a number outside its range", () => {
    const max = BigInt(TERMS_MAX_AMOUNT);
    for (const [b, at] of [[B1, 55], [B2, 106], [B3, 121]] as const) {
      expect(reason(patch(b, at, u64(1n)))).toBe("read");
      expect(reason(patch(b, at, u64(max)))).toBe("read");
      expect(reason(patch(b, at, u64(0n)))).toBe("out_of_range");
      expect(reason(patch(b, at, u64(max + 1n)))).toBe("out_of_range");
      expect(reason(patch(b, at, u64((1n << 64n) - 1n)))).toBe("out_of_range");
    }
    // minutes_a_week: 0 (not fixed) to 10,080.
    expect(reason(patch(B1, 68, u16(0)))).toBe("read");
    expect(reason(patch(B1, 68, u16(10_080)))).toBe("read");
    expect(reason(patch(B1, 68, u16(10_081)))).toBe("out_of_range");
    // warranty_days with closes 4: 1 to 3,650.
    expect(reason(patch(patch(B2, 122, [4]), 123, u16(3_650)))).toBe("read");
    expect(reason(patch(patch(B2, 122, [4]), 123, u16(1)))).toBe("read");
    expect(reason(patch(patch(B2, 122, [4]), 123, u16(3_651)))).toBe("out_of_range");
    // net_days: 0 to 365.
    expect(reason(patch(B3, 137, u16(0)))).toBe("read");
    expect(reason(patch(B3, 137, u16(365)))).toBe("read");
    expect(reason(patch(B3, 137, u16(366)))).toBe("out_of_range");
    expect(reason(patch(B3, 137, u16(0xffff)))).toBe("out_of_range");
  });

  it("a date that is not a real date", () => {
    const real = [date(2028, 2, 29), date(2000, 2, 29), date(2000, 1, 1), date(2199, 12, 31), date(2027, 4, 30), date(2027, 1, 31)];
    const unreal = [date(2027, 2, 29), date(2100, 2, 29), date(2027, 2, 30), date(2027, 4, 31), date(2027, 0, 1), date(2027, 13, 1), date(2027, 1, 0), date(2027, 1, 32), date(1999, 12, 31), date(2200, 1, 1), date(0, 1, 1), [0, 0, 0, 1]];
    for (const d of real) {
      expect(reason(patch(B1, 64, d)), String(d)).toBe("read");
      // Kind 3's end date, after a start date no later than any of them.
      expect(reason(patch(patch(B3, 129, date(2000, 1, 1)), 133, d)), String(d)).toBe("read");
    }
    for (const d of unreal) {
      expect(reason(patch(B1, 64, d)), String(d)).toBe("bad_date");
      expect(reason(patch(B2, 114, d)), String(d)).toBe("bad_date");
      expect(reason(patch(B3, 133, d)), String(d)).toBe("bad_date");
    }
  });

  it("a date unset where it must be set: kind 1's start; kinds 2 and 3 may leave either unset", () => {
    expect(reason(patch(B1, 64, UNSET))).toBe("date_unset");
    expect(reason(patch(B2, 114, UNSET))).toBe("read");
    expect(reason(patch(B2, 118, UNSET))).toBe("read");
    expect(reason(patch(patch(B3, 129, UNSET), 133, UNSET))).toBe("read");
  });

  it("a rule between fields: the end date before the start date", () => {
    for (const [b, start] of [[B2, 114], [B3, 129]] as const) {
      expect(reason(patch(patch(b, start, date(2027, 3, 1)), start + 4, date(2027, 3, 1)))).toBe("read");
      expect(reason(patch(patch(b, start, date(2027, 3, 1)), start + 4, date(2027, 2, 28)))).toBe("end_before_start");
      expect(reason(patch(patch(b, start, date(2028, 1, 1)), start + 4, date(2027, 12, 31)))).toBe("end_before_start");
    }
  });

  it("a rule between fields: closes 3 without an end date", () => {
    expect(reason(patch(B2, 122, [3]))).toBe("read");
    expect(reason(patch(patch(B2, 122, [3]), 118, UNSET))).toBe("closes_without_end_date");
    expect(reason(patch(patch(B2, 122, [1]), 118, UNSET))).toBe("read");
  });

  it("a rule between fields: warranty_days not matching closes", () => {
    expect(reason(patch(patch(B2, 122, [4]), 123, u16(90)))).toBe("read");
    expect(reason(patch(patch(B2, 122, [4]), 123, u16(0)))).toBe("warranty_mismatch");
    for (const closes of [1, 2, 3]) {
      expect(reason(patch(patch(B2, 122, [closes]), 123, u16(0)))).toBe("read");
      expect(reason(patch(patch(B2, 122, [closes]), 123, u16(90)))).toBe("warranty_mismatch");
    }
  });

  it("a rule between fields: bit 7 of work_days", () => {
    for (const d of [0, 0x01, 0x40, 0x7f]) expect(reason(patch(B1, 71, [d]))).toBe("read");
    for (const d of [0x80, 0x9f, 0xff]) expect(reason(patch(B1, 71, [d]))).toBe("work_days_bit_7");
  });

  it("a string that ends early: every shorter prefix of every vector", () => {
    for (const b of BYTES) for (let n = 0; n < b.length; n++) expect(reason(b.subarray(0, n)), `${b[1]}: ${n}`).toBe("ends_early");
  });

  it("any byte after the letter", () => {
    for (const b of BYTES) {
      expect(reason(b)).toBe("read");
      for (const extra of [[0], [0x41], [0, 0]]) expect(reason(Uint8Array.from([...b, ...extra]))).toBe("trailing_bytes");
    }
  });

  it("nothing else: a missing letter length is ending early, not some other refusal", () => {
    expect(reason(B2.subarray(0, 125))).toBe("ends_early");
    expect(reason(B2.subarray(0, 126))).toBe("ends_early");
    expect(reason(B2)).toBe("read");
  });
});

describe("the format rule", () => {
  const enc = new TextEncoder();
  const text = (s: string, shape = TERMS_TITLE) => {
    const r = readTermsText(enc.encode(s), shape);
    return r.ok ? "read" : r.reason;
  };
  const cp = (c: number) => String.fromCodePoint(c);

  const REFUSED: [number, number][] = [
    [0x0000, 0x001f], [0x007f, 0x009f], [0x00ad, 0x00ad], [0x034f, 0x034f], [0x061c, 0x061c], [0x115f, 0x1160], [0x17b4, 0x17b5],
    [0x180b, 0x180f], [0x200b, 0x200b], [0x200e, 0x200f], [0x2028, 0x202e], [0x2060, 0x206f], [0x3164, 0x3164], [0xfeff, 0xfeff],
    [0xffa0, 0xffa0], [0xfff0, 0xfffb], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a], [0xe0000, 0xe00ff], [0xe01f0, 0xe0fff],
  ];
  const EDGE: [number, number][] = [[0x0020, 0x0020], [0x00a0, 0x00a0], [0x1680, 0x1680], [0x2000, 0x200a], [0x202f, 0x202f], [0x205f, 0x205f], [0x3000, 0x3000]];
  const isRefused = (c: number) => REFUSED.some(([a, b]) => c >= a && c <= b);

  it("the lists above are part 4's own words, so they cannot drift from the document with the reader", () => {
    const doc = readFileSync(join(SRC, "..", "..", "..", "docs", "architecture", "HANDOFF.md"), "utf8").replace(/\s+/g, " ");
    // The code points named, in order, neighbours joined ("U+115F, U+1160" is one range, as above).
    const ranges = (words: string): [number, number][] => {
      const out: [number, number][] = [];
      for (const m of words.matchAll(/U\+([0-9A-F]{4,5})(?: to U\+([0-9A-F]{4,5}))?/g)) {
        const [a, b] = [parseInt(m[1]!, 16), parseInt(m[2] ?? m[1]!, 16)];
        const last = out[out.length - 1];
        if (last && last[1] + 1 === a) last[1] = b;
        else out.push([a, b]);
      }
      return out;
    };
    const edge = /does not start or end with (.*?) or, in a block, U\+000A\./.exec(doc);
    const none = /And it holds none of: (.*?), and all of U\+E0000 to U\+E0FFF except U\+E0100 to U\+E01EF\./.exec(doc);
    expect(edge, "the edge sentence").not.toBeNull();
    expect(none, "the refused sentence").not.toBeNull();
    expect(ranges(edge![1]!)).toEqual(EDGE);
    // "U+0000 to U+001F (but U+000A in a block)": the exception is the line break, not a range of its own.
    const refused = ranges(none![1]!.replace(" (but U+000A in a block)", ""));
    expect([...refused, [0xe0000, 0xe00ff], [0xe01f0, 0xe0fff]]).toEqual(REFUSED);
    // The parse sees what it looks for: a list one code point off is not the document's.
    expect(ranges("U+2000 to U+2009, U+202F")).not.toEqual(EDGE.slice(3, 5));
  });

  it("refuses every refused code point inside a line and a block, each list's ends and each range whole", () => {
    for (const [a, b] of REFUSED) {
      for (let c = a; c <= b; c++) {
        if (c === 0x0a) continue;
        expect(text(`a${cp(c)}b`), c.toString(16)).toBe("bad_character");
        expect(text(`a${cp(c)}b`, TERMS_SCOPE), c.toString(16)).toBe("bad_character");
      }
    }
  });

  it("reads the code point beside each refused range, where it is not refused itself", () => {
    for (const [a, b] of REFUSED) {
      for (const c of [a - 1, b + 1]) {
        if (c < 0 || isRefused(c)) continue;
        expect(text(`a${cp(c)}b`), c.toString(16)).toBe("read");
      }
    }
    // The variation selectors U+E0100 to U+E01EF, and the joiners, are read.
    for (const c of [0xe0100, 0xe01ef, 0x200c, 0x200d, 0xfe0f]) expect(text(`a${cp(c)}b`), c.toString(16)).toBe("read");
  });

  it("a line break: refused in a line, read inside a block, refused at either end of a block", () => {
    expect(text("a\nb")).toBe("bad_character");
    expect(text("a\nb", TERMS_SCOPE)).toBe("read");
    expect(text("a\n\nb", TERMS_LETTER)).toBe("read");
    expect(text("\nab", TERMS_SCOPE)).toBe("edge_space");
    expect(text("ab\n", TERMS_LETTER)).toBe("edge_space");
    expect(text("a\rb", TERMS_SCOPE)).toBe("bad_character");
  });

  it("white space of the list at either end is refused, and read in the middle", () => {
    for (const [a, b] of EDGE) {
      for (let c = a; c <= b; c++) {
        expect(text(`${cp(c)}ab`), c.toString(16)).toBe("edge_space");
        expect(text(`ab${cp(c)}`), c.toString(16)).toBe("edge_space");
        expect(text(`a${cp(c)}b`, TERMS_LETTER), c.toString(16)).toBe("read");
      }
    }
    // A tab is refused as a control character, wherever it is; other spaces the list does not name are read at an end.
    expect(text("\tab")).toBe("bad_character");
    expect(text(`${cp(0x180e)}ab`)).toBe("bad_character");
    expect(text(`ab${cp(0x2800)}`)).toBe("read");
  });

  it("bytes that are not well-formed UTF-8 are refused; their well-formed twins are read", () => {
    const raw = (...b: number[]) => {
      const r = readTermsText(Uint8Array.from([0x61, ...b, 0x62]), TERMS_TITLE);
      return r.ok ? "read" : r.reason;
    };
    expect(raw(0xe2, 0x82, 0xac)).toBe("read");
    expect(raw(0xf0, 0x9f, 0x98, 0x80)).toBe("read");
    expect(raw(0xf4, 0x8f, 0xbf, 0xbf)).toBe("read");
    expect(raw(0xed, 0x9f, 0xbf)).toBe("read");
    for (const bad of [
      [0x80], // a continuation byte alone
      [0xc3], // a lead byte alone
      [0xe2, 0x82], // cut short
      [0xc0, 0x80], // overlong
      [0xc1, 0xbf],
      [0xe0, 0x80, 0x80],
      [0xf0, 0x80, 0x80, 0x80],
      [0xed, 0xa0, 0x80], // a surrogate
      [0xed, 0xbf, 0xbf],
      [0xf4, 0x90, 0x80, 0x80], // past U+10FFFF
      [0xf5, 0x80, 0x80, 0x80],
      [0xff],
    ])
      expect(raw(...bad), bad.map((x) => x.toString(16)).join(" ")).toBe("bad_utf8");
  });

  it("each text's size: a title 1 to 120 bytes, a scope 1 to 4,000, a letter 0 to 16,000", () => {
    expect(text("")).toBe("text_size");
    expect(text("t")).toBe("read");
    expect(text("t".repeat(120))).toBe("read");
    expect(text("t".repeat(121))).toBe("text_size");
    // Bytes, not characters: 40 three-byte letters fit, one more does not.
    expect(text("€".repeat(40))).toBe("read");
    expect(text(`€`.repeat(40) + "t")).toBe("text_size");
    expect(text("", TERMS_SCOPE)).toBe("text_size");
    expect(text("s".repeat(4_000), TERMS_SCOPE)).toBe("read");
    expect(text("s".repeat(4_001), TERMS_SCOPE)).toBe("text_size");
    expect(text("", TERMS_LETTER)).toBe("read");
    expect(text("x".repeat(16_000), TERMS_LETTER)).toBe("read");
    expect(text("x".repeat(16_001), TERMS_LETTER)).toBe("text_size");
  });

  it("does not test for form C, and lets through what looks alike", () => {
    expect(text("Café repaint")).toBe("read");
    expect(text("Café repaint")).toBe("read");
    // A Cyrillic letter for a Latin one: the hash binds one of them, and both sides are shown that one.
    expect(text("Сafe")).toBe("read");
    expect(isTermsText("Café repaint", TERMS_TITLE)).toBe(true);
    expect(isTermsText("Cafe ", TERMS_TITLE)).toBe(false);
    expect(isTermsText("\ud800", TERMS_TITLE)).toBe(false);
    expect(isTermsText(7, TERMS_TITLE)).toBe(false);
  });

  it("the reader's code uses no normalising, no trimming and no Unicode property escape", () => {
    // terms.ts and every module of this package it imports.
    const files = ["terms.ts", "pay.ts", "currency.ts", "result.ts", "codes.ts", "vocabulary.ts"];
    const imports = [...read("terms.ts").matchAll(/\bfrom\s+"\.\/([a-z_]+)"/g)].map((m) => `${m[1]}.ts`);
    for (const f of imports) expect(files, f).toContain(f);
    for (const f of files) {
      const src = read(f);
      expect(src.match(/\.normalize\s*\(|\bnormalize\s*\(/)?.[0], f).toBeUndefined();
      expect(src.match(/\.trim(Start|End|Left|Right)?\s*\(/)?.[0], f).toBeUndefined();
      expect(src.match(/\\[pP]\{/)?.[0], f).toBeUndefined();
      expect(src.match(/\bTextDecoder\b|\bisWellFormed\b|\blocaleCompare\b|\bIntl\b/)?.[0], f).toBeUndefined();
    }
    // The scan sees what it looks for.
    expect(`s.normalize("NFC")`).toMatch(/\.normalize\s*\(/);
    expect(`s.trim()`).toMatch(/\.trim(Start|End|Left|Right)?\s*\(/);
    expect(String.raw`/\p{L}/u`).toMatch(/\\[pP]\{/);
  });
});

const read = (f: string) => readFileSync(join(SRC, f), "utf8");

describe("writing", () => {
  it("writes back exactly what it reads", () => {
    for (const b of [...BYTES, ...FIXTURE.must_read.map((r) => bytesOf(r.bytes))]) {
      const r = decodeTerms(b);
      if (!r.ok) throw new Error(r.reason);
      expect(toHex(encoded(r.value))).toBe(toHex(b));
    }
  });

  it("refuses to write what a reader refuses, for the reason a reader gives", () => {
    const cases: [string, Terms, TermsFailure][] = [
      ["a salt of 31 bytes", { ...V1, salt: new Uint8Array(31) }, "bad_salt"],
      ["a kind of 4", { ...V1, kind: 4 } as unknown as Terms, "bad_kind"],
      ["a title with a space at the end", { ...V1, title: "Finish carpenter " }, "edge_space"],
      ["a title with a zero-width space", { ...V1, title: "Finish​carpenter" }, "bad_character"],
      ["half of a surrogate pair", { ...V1, title: "Finish \ud800" }, "bad_utf8"],
      ["a title of 121 bytes", { ...V1, title: "t".repeat(121) }, "text_size"],
      ["a letter of 70,000 bytes", { ...V1, letter: "x".repeat(70_000) }, "text_size"],
      ["no start date in a job", { ...V1, startDate: null } as unknown as Terms, "date_unset"],
      ["a date of 0000-00-00", { ...V2, startDate: { year: 0, month: 0, day: 0 } }, "bad_date"],
      ["a date of 2027-02-29", { ...V2, startDate: { year: 2027, month: 2, day: 29 } }, "bad_date"],
      ["an amount past 2^53 - 1", { ...V2, amount: 2 ** 53 }, "out_of_range"],
      ["a rate of 0", { ...V1, rate: 0 }, "out_of_range"],
      ["a fractional amount", { ...V3, amount: 1.5 }, "out_of_range"],
      ["a code of 300", { ...V1, payType: 300 }, "bad_code"],
      ["a currency of 2", { ...V1, currency: 2 }, "bad_code"],
      ["work days with bit 7", { ...V1, workDays: 0x81 }, "work_days_bit_7"],
      ["closes 4 with no warranty", { ...V2, closes: 4 }, "warranty_mismatch"],
      ["the end before the start", { ...V3, endDate: { year: 2027, month: 3, day: 14 } }, "end_before_start"],
      ["net days 366", { ...V3, netDays: 366 }, "out_of_range"],
    ];
    for (const [name, t, why] of cases) expect(encodeTerms(t), name).toEqual({ ok: false, reason: why });
    expect(encodeTerms(null as unknown as Terms)).toEqual({ ok: false, reason: "not_terms" });
    expect(encodeTerms({ ...V1, title: 7 } as unknown as Terms)).toEqual({ ok: false, reason: "not_terms" });
    // Each twin, one field put right, is written.
    for (const t of [{ ...V1, title: "Finish carpenter" }, { ...V2, closes: 4, warrantyDays: 365 }, { ...V3, netDays: 365 }, { ...V2, amount: 2 ** 53 - 1 }, { ...V1, workDays: 0x7f }])
      expect(encodeTerms(t).ok).toBe(true);
  });

  it("does not normalise: the same text gives the same bytes, and other text other bytes", () => {
    const composed = encoded({ ...V2, title: "Café repaint" });
    const decomposed = encoded({ ...V2, title: "Café repaint" });
    expect(toHex(decomposed)).toBe(FIXTURE.must_read[0]!.bytes);
    expect(toHex(composed)).not.toBe(toHex(decomposed));
    expect(termsHash(composed)).not.toBe(termsHash(decomposed));
  });

  it("the sizes of part 4: fields of 57 to 176 bytes for kind 1, at most 4,179 and 4,180 for kinds 2 and 3, and 20,182 in all", () => {
    const fieldsOf = (t: Terms) => encoded({ ...t, letter: "" }).length - 2;
    expect(fieldsOf({ ...V1, title: "t" })).toBe(57);
    expect(fieldsOf({ ...V1, title: "t".repeat(120) })).toBe(176);
    expect(fieldsOf({ ...V2, title: "t".repeat(120), scope: "s".repeat(4_000) })).toBe(4_179);
    expect(fieldsOf({ ...V3, title: "t".repeat(120), scope: "s".repeat(4_000) })).toBe(4_180);
    const longest = encoded({ ...V3, title: "t".repeat(120), scope: "s".repeat(4_000), letter: "x".repeat(16_000) });
    expect(longest.length).toBe(TERMS_MAX_BYTES);
    expect(decodeTerms(longest).ok).toBe(true);
    expect(FIXTURE.terms.map((t) => t.fields.length / 2)).toEqual([72, 125, 139]);
  });
});

describe("the code tables", () => {
  const TABLES = [TERMS_KINDS, TERMS_EMPLOYMENT_TYPES, TERMS_PAY_TYPES, TERMS_CURRENCIES, TERMS_PAY_FREQUENCIES, TERMS_WEEKDAYS, TERMS_PRICE_TYPES, TERMS_CLOSES, TERMS_RELATIONSHIPS, TERMS_PROVIDERS];

  it("each runs from 1 with no gap, as the reader takes it", () => {
    for (const t of TABLES) expect(t.entries.map((e) => e.code)).toEqual(t.entries.map((_, i) => i + 1));
  });

  it("are part 4's: core's kinds of job and pay types without 0, US dollars only", () => {
    expect(TERMS_EMPLOYMENT_TYPES).toBe(JOB_KINDS);
    expect(TERMS_PAY_TYPES.entries).toEqual(PAY_TYPES.entries.filter((e) => e.code !== 0));
    expect(TERMS_CURRENCIES.entries.map((e) => [e.key, e.code])).toEqual([["usd", 1]]);
    expect(TERMS_PAY_FREQUENCIES.entries).toHaveLength(5);
    expect(TERMS_WEEKDAYS.entries.map((e) => e.key)).toEqual(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]);
    expect(TERMS_PRICE_TYPES.entries).toHaveLength(4);
    expect(TERMS_CLOSES.entries).toHaveLength(4);
    expect(TERMS_RELATIONSHIPS.entries).toHaveLength(4);
    expect(TERMS_PROVIDERS.entries).toHaveLength(2);
    expect(TERMS_MAX_AMOUNT).toBe(MAX_PAY_CENTS);
    expect(TERMS_MAX_AMOUNT).toBe(2 ** 53 - 1);
  });

  it("a date is real between 2000 and 2199", () => {
    expect(isTermsDate({ year: 2000, month: 2, day: 29 })).toBe(true);
    expect(isTermsDate({ year: 1900, month: 2, day: 28 })).toBe(false);
    expect(isTermsDate({ year: 2027, month: 2, day: 29 })).toBe(false);
    expect(isTermsDate(null)).toBe(false);
  });
});
