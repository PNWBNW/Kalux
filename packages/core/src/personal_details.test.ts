import { describe, expect, it } from "vitest";
import { findPersonalDetail, personalDetailMessage } from "./personal_details";

// What the check finds and what it leaves, including the fair words it is known to refuse. It is a
// check that finds common forms, not a guarantee (the top of personal_details.ts).

describe("street addresses", () => {
  it.each([
    ["12 Alder Street", "12 Alder Street"],
    ["They came to 1200 NE 45th St on time", "1200 NE 45th St"],
    ["12 alder street", "12 alder street"],
    ["5 Oak Way", "5 Oak Way"],
    ["12 Old Mill Road, Yakima", "12 Old Mill Road"],
    ["40 rue du Bac", "40 rue"],
    ["Hauptstrasse 5", "Hauptstrasse 5"],
    ["Hauptstraße 5", "Hauptstraße 5"],
    ["Calle Mayor 12", "Calle Mayor 12"],
    ["I live in Apt 4", "Apt 4"],
    ["PO Box 12", "PO Box 12"],
    ["Suite 200", "Suite 200"],
  ])("finds %s", (text, found) => {
    expect(findPersonalDetail(text)).toEqual({ kind: "street_address", index: text.indexOf(found), text: found });
  });

  it.each(["2 days on the road", "2 dogs on my street", "took 2 days way too long", "a 3 hour drive", "#1 plumber in town", "replaced the unit 3 times", "a 3 lane highway", "Main Street", "St. Louis", "they did 3 rooms in 2 days"])(
    "leaves %s",
    (text) => expect(findPersonalDetail(text)).toBeNull(),
  );
});

describe("email addresses", () => {
  it.each(["john@example.com", "write to j.doe+jobs@mail.example.co.uk today", "john @ gmail.com", "john at gmail dot com", "john (at) gmail (dot) com", "john [at] gmail.com", "John at Gmail.com", "ana@correo.es"])(
    "finds %s",
    (text) => expect(findPersonalDetail(text)?.kind).toBe("email_address"),
  );

  it.each(["arrived at noon. Great", "met @ noon. Great", "they were at home", "@ridge-homes on the board"])("leaves %s", (text) => expect(findPersonalDetail(text)).toBeNull());

  it("refuses a website after a bare at, a known fair refusal", () => {
    expect(findPersonalDetail("found them at example.com")).toEqual({ kind: "email_address", index: 6, text: "them at example.com" });
  });
});

describe("phone numbers", () => {
  it.each(["(555) 123-4567", "555-123-4567", "555.123.4567", "+44 20 7946 0958", "+1 555 123 4567", "020 7946 0958", "555-1234", "call 555 1234", "612 345 678", "06 12 34 56 78", "5551234567"])(
    "finds %s",
    (text) => expect(findPersonalDetail(text)?.kind).toBe("phone_number"),
  );

  it.each(["12.04.2026", "2026-12-04", "4/12/2026", "2019-2021", "$100-1500", "paid 1,200 dollars", "1 200 000", "from 1998 to 2004", "rated 10/10", "at 9.30", "4 stars", "12 500 for the roof"])(
    "leaves %s",
    (text) => expect(findPersonalDetail(text)).toBeNull(),
  );
});

describe("together", () => {
  it("names the earliest, and gives nothing for words with none, empty words or not words", () => {
    const text = "Great roof. Call 555-123-4567 or write to sam@example.com, 12 Alder Street.";
    expect(findPersonalDetail(text)).toEqual({ kind: "phone_number", index: text.indexOf("555"), text: "555-123-4567" });
    expect(findPersonalDetail("On time, tidy, fair price.\nWould hire again.")).toBeNull();
    expect(findPersonalDetail("")).toBeNull();
    expect(findPersonalDetail(42)).toBeNull();
  });

  it("does not see the forms the README lists as gaps", () => {
    for (const text of ["call five five five, one two three four", "Main Street", "12 old mill road", "ring 12345", "sam at mail dot zz"]) expect(findPersonalDetail(text), text).toBeNull();
  });

  it("refuses the fair words the README lists", () => {
    expect(findPersonalDetail("the 3 best street tacos")?.kind).toBe("street_address");
    expect(findPersonalDetail("450 1200")?.kind).toBe("phone_number");
  });

  it("says what it read, cut short when long", () => {
    const d = findPersonalDetail("john@example.com");
    if (!d) throw new Error();
    expect(personalDetailMessage(d, "Reviews")).toBe(
      '"john@example.com" reads as an email address. Reviews are public for good: leave out addresses, email addresses and phone numbers, or put these words another way.',
    );
    const long = findPersonalDetail(`${"a".repeat(70)}@example.com`);
    if (!long) throw new Error();
    expect(personalDetailMessage(long, "Replies")).toMatch(/^"a{57}\.\.\." reads as an email address\. Replies/);
  });
});
