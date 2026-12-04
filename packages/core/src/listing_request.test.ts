import { describe, expect, it } from "vitest";
import { LISTING_TEXT_LIMITS, type ListingInput, validateListing } from "./listing";
import { PRODUCT, PRODUCT_NAME, PRODUCT_TAGLINE, PRODUCT_URL } from "./product";
import { REQUEST_TEXT_LIMITS, type RequestInput, validateRequest } from "./request";

const listing: ListingInput = { headline: "Roof repairs and new roofs", fieldOfWork: "roofing", area: "Yakima County", description: "", takingClients: true };
const request: RequestInput = { title: "Fence repair", fieldOfWork: "home-repair", area: "Walla Walla", description: "Three panels blown down." };

const fieldsOf = (r: { ok: boolean; problems?: readonly { field: string; code: string }[] }) => (r.ok ? [] : (r.problems ?? []).map((p) => [p.field, p.code]));

describe("validateListing", () => {
  it("accepts a good listing, with no description", () => {
    expect(validateListing(listing)).toEqual({ ok: true, value: { ...listing, description: "" } });
    expect(validateListing({ ...listing, description: undefined }).ok).toBe(true);
  });
  it.each<[string, ListingInput, string[][]]>([
    ["no headline", { ...listing, headline: "" }, [["headline", "required"]]],
    ["no area", { ...listing, area: " " }, [["area", "required"]]],
    ["field none", { ...listing, fieldOfWork: "none" }, [["fieldOfWork", "not_in_list"]]],
    ["taking clients not said", { ...listing, takingClients: "yes" }, [["takingClients", "required"]]],
    ["a headline on two lines", { ...listing, headline: "a\nb" }, [["headline", "one_line"]]],
  ])("refuses %s", (_, input, expected) => {
    expect(fieldsOf(validateListing(input))).toEqual(expected);
  });
  it("holds its limits at the boundary", () => {
    for (const field of ["headline", "area", "description"] as const) {
      const limit = LISTING_TEXT_LIMITS[field];
      expect(validateListing({ ...listing, [field]: "x".repeat(limit) }).ok).toBe(true);
      expect(fieldsOf(validateListing({ ...listing, [field]: "x".repeat(limit + 1) }))).toEqual([[field, "too_long"]]);
    }
  });
});

describe("form validators given something that is not a form", () => {
  it("answer with problems, never by throwing", () => {
    for (const raw of [null, undefined, 5, "x", []]) {
      expect(validateListing(raw as never).ok).toBe(false);
      expect(validateRequest(raw as never).ok).toBe(false);
    }
  });
});

describe("validateRequest", () => {
  it("accepts a good request", () => {
    expect(validateRequest(request)).toEqual({ ok: true, value: request });
  });
  it.each<[string, RequestInput, string[][]]>([
    ["no title", { ...request, title: undefined }, [["title", "required"]]],
    ["no description", { ...request, description: "" }, [["description", "required"]]],
    ["no field", { ...request, fieldOfWork: undefined }, [["fieldOfWork", "not_in_list"]]],
    ["field none", { ...request, fieldOfWork: "none" }, [["fieldOfWork", "not_in_list"]]],
    ["no area", { ...request, area: "" }, [["area", "required"]]],
  ])("refuses %s", (_, input, expected) => {
    expect(fieldsOf(validateRequest(input))).toEqual(expected);
  });
  it("holds its limits at the boundary", () => {
    for (const field of ["title", "area", "description"] as const) {
      const limit = REQUEST_TEXT_LIMITS[field];
      expect(validateRequest({ ...request, [field]: "x".repeat(limit) }).ok).toBe(true);
      expect(fieldsOf(validateRequest({ ...request, [field]: "x".repeat(limit + 1) }))).toEqual([[field, "too_long"]]);
    }
  });
});

describe("the product's one name", () => {
  it("is written once, here", () => {
    expect(PRODUCT_NAME).toBe("Kalux");
    expect(PRODUCT_TAGLINE).toBe("Work · Trade · Connect");
    expect(PRODUCT_URL).toBe("https://kalux.hewnaccounting.com");
    expect(PRODUCT).toEqual({ name: PRODUCT_NAME, tagline: PRODUCT_TAGLINE, url: PRODUCT_URL });
    expect(new URL(PRODUCT_URL).origin).toBe(PRODUCT_URL);
  });
});
