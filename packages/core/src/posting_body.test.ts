import { describe, expect, it } from "vitest";
import { POSTING_TEXT_LIMITS, postingFactCodes, validateJobPosting } from "./posting";
import { type BodyFailure, MAX_POSTING_BODY_BYTES, type PostingBody, decodePostingBody, encodePostingBody, parsePosting } from "./posting_body";
import { BASE_POINT, bytesFrom, intBelow, pick, seeded } from "./test_support";

const body: PostingBody = { hiringKey: BASE_POINT, title: "Line cook", location: "Bend, OR", description: "Evenings.\nNo experience needed." };

const encode = (b: PostingBody): Uint8Array => {
  const r = encodePostingBody(b);
  if (!r.ok) throw new Error(r.reason);
  return r.value;
};
const reason = (bytes: unknown): BodyFailure | "ok" => {
  const r = decodePostingBody(bytes);
  return r.ok ? "ok" : r.reason;
};

describe("a posting body", () => {
  it("round trips", () => {
    const bytes = encode(body);
    expect(bytes[0]).toBe(1);
    expect(decodePostingBody(bytes)).toEqual({ ok: true, value: body });
  });

  it("has the layout the README gives", () => {
    const bytes = encode({ ...body, title: "ab", location: "", description: "xyz" });
    expect([...bytes.slice(34)]).toEqual([0, 2, 0x61, 0x62, 0, 0, 0, 3, 0x78, 0x79, 0x7a]);
    expect([...bytes.slice(1, 34)]).toEqual([...BASE_POINT]);
  });

  it("at the largest size round trips, and that size is MAX_POSTING_BODY_BYTES", () => {
    const big = { ...body, title: "t".repeat(POSTING_TEXT_LIMITS.title), location: "l".repeat(POSTING_TEXT_LIMITS.location), description: "d".repeat(POSTING_TEXT_LIMITS.description) };
    const bytes = encode(big);
    expect(bytes.length).toBe(MAX_POSTING_BODY_BYTES);
    expect(MAX_POSTING_BODY_BYTES).toBe(2_280);
    expect(decodePostingBody(bytes)).toEqual({ ok: true, value: big });
  });

  it("is not written from a bad key or text that would not pass the form", () => {
    expect(encodePostingBody({ ...body, hiringKey: new Uint8Array(33) })).toEqual({ ok: false, reason: "bad_key" });
    expect(encodePostingBody({ ...body, title: " untrimmed" })).toEqual({ ok: false, reason: "bad_text" });
    expect(encodePostingBody({ ...body, title: "" })).toEqual({ ok: false, reason: "bad_text" });
    expect(encodePostingBody({ ...body, description: "x".repeat(POSTING_TEXT_LIMITS.description + 1) })).toEqual({ ok: false, reason: "bad_text" });
  });

  describe("decoding refuses", () => {
    const good = encode(body);
    const titleLenAt = 34;

    it("what is not bytes", () => {
      for (const v of [null, undefined, "abc", [1, 2, 3], new ArrayBuffer(50), { length: 50 }]) expect(reason(v)).toBe("malformed");
    });
    it("bytes too short to hold a body", () => {
      expect(reason(new Uint8Array(0))).toBe("malformed");
      expect(reason(good.slice(0, 39))).toBe("malformed");
    });
    it("another version", () => {
      const b = good.slice();
      b[0] = 2;
      expect(reason(b)).toBe("unsupported_version");
      b[0] = 0;
      expect(reason(b)).toBe("unsupported_version");
    });
    it("a key that is not one", () => {
      const b = good.slice();
      b[1] = 0x04;
      expect(reason(b)).toBe("bad_key");
    });
    it("a body cut short", () => {
      expect(reason(good.slice(0, good.length - 1))).toBe("malformed");
    });
    it("bytes after the description", () => {
      expect(reason(Uint8Array.from([...good, 0]))).toBe("malformed");
    });
    it("a length larger than the field's limit", () => {
      const b = good.slice();
      b[titleLenAt] = 0xff;
      expect(reason(b)).toBe("too_large");
    });
    it("a body longer than any valid one", () => {
      expect(reason(new Uint8Array(MAX_POSTING_BODY_BYTES + 1))).toBe("too_large");
    });
    it("text that is not UTF-8", () => {
      const b = encode({ ...body, title: "ab" });
      b[titleLenAt + 2] = 0xff;
      expect(reason(b)).toBe("bad_text");
    });
    it("text not in its kept form, or that the form refuses", () => {
      for (const title of [" ab", "ab ", "é", "a\nb", "a‮b", "﻿ab"]) {
        const t = new TextEncoder().encode(title);
        const b = Uint8Array.from([...good.slice(0, titleLenAt), 0, t.length, ...t, ...good.slice(titleLenAt + 2 + 9)]);
        expect(reason(b), JSON.stringify(title)).toBe("bad_text");
      }
    });
    it("an empty title or description", () => {
      const b = Uint8Array.from([...good.slice(0, titleLenAt), 0, 0, 0, 0, 0, 0]);
      expect(reason(b)).toBe("bad_text");
    });
  });

  it("decodes any bytes without throwing (seeded random and mutated bodies)", () => {
    const rand = seeded(42);
    const good = encode(body);
    for (let i = 0; i < 3000; i++) {
      let b: Uint8Array;
      if (i % 2 === 0) b = bytesFrom(rand, intBelow(rand, 300));
      else {
        b = good.slice();
        for (let n = 1 + intBelow(rand, 3); n > 0; n--) b[intBelow(rand, b.length)] = intBelow(rand, 256);
      }
      const r = decodePostingBody(b);
      if (r.ok) {
        // Whatever decodes must encode back to exactly the same bytes.
        expect(encodePostingBody(r.value)).toEqual({ ok: true, value: b });
      }
    }
  });

  it("round trips random valid bodies", () => {
    const rand = seeded(9);
    const words = ["roof", "café", "naïve", "日本", "plumbing", "€", "🙂", "a", "z"];
    const text = (max: number, lines: boolean) => {
      let s = "";
      while (true) {
        const w = pick(rand, words) + (lines && rand() < 0.1 ? "\n" : " ");
        if (new TextEncoder().encode(s + w).length > max) break;
        s += w;
        if (rand() < 0.05) break;
      }
      return s.trim() || "x";
    };
    for (let i = 0; i < 300; i++) {
      const b = { hiringKey: BASE_POINT, title: text(120, false), location: rand() < 0.3 ? "" : text(120, false), description: text(2_000, true) };
      expect(decodePostingBody(encode(b))).toEqual({ ok: true, value: b });
    }
  });
});

describe("a whole posting read off chain", () => {
  const facts = { fieldOfWork: 22, jobKind: 1, placeType: 1, payType: 1, currency: 1, payMinCents: 1_800, payMaxCents: 2_200 };

  it("joins the body and the facts", () => {
    const r = parsePosting(encode(body), facts);
    expect(r.ok && { ...r.value, hiringKey: [...r.value.hiringKey] }).toEqual({
      ...body,
      hiringKey: [...BASE_POINT],
      fieldOfWork: "food-service",
      jobKind: "full-time",
      placeType: "on-site",
      pay: { type: "hourly", currency: "usd", minCents: 1_800, maxCents: 2_200 },
    });
  });

  it("applies the rule across the two: a location is needed unless the work is remote", () => {
    const noPlace = encode({ ...body, location: "" });
    expect(parsePosting(noPlace, facts)).toEqual({ ok: false, reason: "location_required" });
    expect(parsePosting(noPlace, { ...facts, placeType: 3 })).toEqual({ ok: false, reason: "location_required" });
    expect(parsePosting(noPlace, { ...facts, placeType: 2 }).ok).toBe(true);
  });

  it("says which part was refused", () => {
    expect(parsePosting(new Uint8Array(3), facts)).toEqual({ ok: false, reason: "malformed" });
    expect(parsePosting(encode(body), { ...facts, jobKind: 99 })).toEqual({ ok: false, reason: "bad_job_kind" });
    expect(parsePosting(encode(body), null)).toEqual({ ok: false, reason: "malformed" });
  });

  it("every posting it accepts, the form accepts too (seeded)", () => {
    const rand = seeded(11);
    let accepted = 0;
    for (let i = 0; i < 300; i++) {
      const b = { ...body, location: rand() < 0.4 ? "" : "Bend, OR" };
      const f = { fieldOfWork: intBelow(rand, 44), jobKind: intBelow(rand, 8), placeType: intBelow(rand, 5), payType: intBelow(rand, 9), currency: intBelow(rand, 3), payMinCents: intBelow(rand, 3_000), payMaxCents: intBelow(rand, 3_000) };
      const r = parsePosting(encode(b), f);
      if (!r.ok) continue;
      accepted++;
      const p = r.value;
      const form = validateJobPosting({ ...p, payType: p.pay.type, currency: p.pay.currency, payMin: p.pay.minCents, payMax: p.pay.maxCents });
      expect(form.ok, JSON.stringify(f)).toBe(true);
      expect(postingFactCodes(p)).toMatchObject({ placeType: f.placeType, jobKind: f.jobKind, currency: f.currency });
    }
    expect(accepted).toBeGreaterThan(10);
  });
});
