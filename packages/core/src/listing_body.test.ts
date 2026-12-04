import { describe, expect, it } from "vitest";
import { LISTING_TEXT_LIMITS } from "./listing";
import { LISTING_BODY_VERSION, MAX_LISTING_BODY_BYTES, decodeListingBody, encodeListingBody } from "./listing_body";

const body = { headline: "Roof repairs and new roofs", area: "Yakima County", description: "Cedar shake, metal and asphalt.\n\nFree estimates." };

function must<T>(r: { ok: true; value: T } | { ok: false; reason: unknown }): T {
  if (!r.ok) throw new Error(String(r.reason));
  return r.value;
}

describe("a listing's body", () => {
  it("round-trips, with and without a description", () => {
    expect(must(decodeListingBody(must(encodeListingBody(body))))).toEqual(body);
    const short = { ...body, description: "" };
    expect(must(decodeListingBody(must(encodeListingBody(short))))).toEqual(short);
  });

  it("writes the version byte and three lengths", () => {
    const bytes = must(encodeListingBody({ headline: "ab", area: "c", description: "" }));
    expect([...bytes]).toEqual([LISTING_BODY_VERSION, 0, 2, 0x61, 0x62, 0, 1, 0x63, 0, 0]);
  });

  it("holds the largest listing the form allows", () => {
    const largest = { headline: "h".repeat(LISTING_TEXT_LIMITS.headline), area: "a".repeat(LISTING_TEXT_LIMITS.area), description: "d".repeat(LISTING_TEXT_LIMITS.description) };
    const bytes = must(encodeListingBody(largest));
    expect(bytes.length).toBe(MAX_LISTING_BODY_BYTES);
    expect(MAX_LISTING_BODY_BYTES).toBe(1_747);
    expect(must(decodeListingBody(bytes))).toEqual(largest);
  });

  it.each([
    ["no headline", { ...body, headline: "" }],
    ["no area", { ...body, area: "" }],
    ["a headline on two lines", { ...body, headline: "a\nb" }],
    ["blank space at an end", { ...body, area: " Yakima" }],
    ["a headline too long", { ...body, headline: "x".repeat(121) }],
    ["a description too long", { ...body, description: "x".repeat(1_501) }],
    ["a number for text", { ...body, area: 5 as unknown as string }],
  ])("refuses to write %s", (_, input) => {
    expect(encodeListingBody(input)).toEqual({ ok: false, reason: "bad_text" });
  });

  it("refuses bytes it would not write, without throwing", () => {
    const good = must(encodeListingBody(body));
    expect(decodeListingBody("x")).toEqual({ ok: false, reason: "malformed" });
    expect(decodeListingBody(new Uint8Array(3))).toEqual({ ok: false, reason: "malformed" });
    expect(decodeListingBody(Uint8Array.of(2, ...good.subarray(1)))).toEqual({ ok: false, reason: "unsupported_version" });
    expect(decodeListingBody(Uint8Array.of(...good, 0))).toEqual({ ok: false, reason: "malformed" });
    expect(decodeListingBody(good.subarray(0, good.length - 1))).toEqual({ ok: false, reason: "malformed" });
    expect(decodeListingBody(new Uint8Array(MAX_LISTING_BODY_BYTES + 1).fill(1))).toEqual({ ok: false, reason: "too_large" });
    // A headline over its limit, a byte that is not UTF-8, text not in its kept form.
    expect(decodeListingBody(Uint8Array.of(1, 0, 121, ...new Uint8Array(121).fill(0x61), 0, 1, 0x61, 0, 0))).toEqual({ ok: false, reason: "too_large" });
    expect(decodeListingBody(Uint8Array.of(1, 0, 1, 0xff, 0, 1, 0x61, 0, 0))).toEqual({ ok: false, reason: "bad_text" });
    expect(decodeListingBody(Uint8Array.of(1, 0, 2, 0x20, 0x61, 0, 1, 0x61, 0, 0))).toEqual({ ok: false, reason: "bad_text" });
  });
});
