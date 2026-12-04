import { describe, expect, it } from "vitest";
import { MAX_REQUEST_TEXT_BYTES, REQUEST_TEXT_LIMITS, decodeRequestText, encodeRequestText, looksLikeStreetAddress, validateRequest } from "./request";

// The request's area check and its words as bytes. The form's other checks are in
// listing_request.test.ts.

const words = { title: "Fence repair", area: "Walla Walla", description: "Three panels blown down.\nThe posts are fine." };

describe("an area is a town or a neighbourhood, never a street address", () => {
  it.each(["12 Alder Street", "1200 NE 45th St", "5th Avenue", "40 rue du Bac", "Apt 4, Tacoma", "PO Box 12", "Unit #3", "Suite 200 Spokane", "#12 Pine"])("refuses %s", (area) => {
    expect(looksLikeStreetAddress(area)).toBe(true);
    const r = validateRequest({ ...words, fieldOfWork: "home-repair", area });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.map((p) => [p.field, p.code])).toEqual([["area", "bad_format"]]);
  });
  it.each(["Walla Walla", "Capitol Hill, Seattle", "Seattle, WA 98101", "75001 Paris", "St. Louis", "Route 66 country", "Main Street"])("accepts %s", (area) => {
    expect(looksLikeStreetAddress(area)).toBe(false);
    expect(validateRequest({ ...words, fieldOfWork: "home-repair", area }).ok).toBe(true);
  });
});

describe("a request's words as bytes", () => {
  it("round-trips, canonically", () => {
    const bytes = encodeRequestText(words);
    expect(bytes.ok).toBe(true);
    if (!bytes.ok) return;
    expect(bytes.value[0]).toBe(1);
    expect(decodeRequestText(bytes.value)).toEqual({ ok: true, value: words });
  });
  it("the longest request fits the stated maximum", () => {
    const longest = { title: "t".repeat(REQUEST_TEXT_LIMITS.title), area: "a".repeat(REQUEST_TEXT_LIMITS.area), description: "d".repeat(REQUEST_TEXT_LIMITS.description) };
    const bytes = encodeRequestText(longest);
    expect(bytes.ok && bytes.value.length).toBe(MAX_REQUEST_TEXT_BYTES);
  });
  it("refuses words the form would not take", () => {
    expect(encodeRequestText({ ...words, title: "" })).toEqual({ ok: false, reason: "bad_text" });
    expect(encodeRequestText({ ...words, title: " padded " })).toEqual({ ok: false, reason: "bad_text" });
    expect(encodeRequestText({ ...words, area: "12 Alder Street" })).toEqual({ ok: false, reason: "bad_text" });
    expect(encodeRequestText({ ...words, title: "a\nb" })).toEqual({ ok: false, reason: "bad_text" });
    expect(encodeRequestText(null as never)).toEqual({ ok: false, reason: "bad_text" });
  });
  it("refuses bytes it would not write, without throwing", () => {
    const good = encodeRequestText(words);
    if (!good.ok) throw new Error();
    const b = good.value;
    expect(decodeRequestText("x")).toEqual({ ok: false, reason: "malformed" });
    expect(decodeRequestText(new Uint8Array(3))).toEqual({ ok: false, reason: "malformed" });
    expect(decodeRequestText(Uint8Array.of(2, ...b.subarray(1)))).toEqual({ ok: false, reason: "unsupported_version" });
    expect(decodeRequestText(Uint8Array.of(...b, 0))).toEqual({ ok: false, reason: "malformed" });
    expect(decodeRequestText(b.subarray(0, b.length - 1))).toEqual({ ok: false, reason: "malformed" });
    expect(decodeRequestText(new Uint8Array(MAX_REQUEST_TEXT_BYTES + 1))).toEqual({ ok: false, reason: "too_large" });
    // A street address read off chain is refused as the form refuses it.
    const street = new Uint8Array([1, 0, 1, 0x78, 0, 15, ...new TextEncoder().encode("12 Alder Street"), 0, 1, 0x78]);
    expect(decodeRequestText(street)).toEqual({ ok: false, reason: "bad_text" });
    // Bytes that are not UTF-8.
    expect(decodeRequestText(Uint8Array.of(1, 0, 1, 0xff, 0, 1, 0x61, 0, 1, 0x62))).toEqual({ ok: false, reason: "bad_text" });
  });
});
