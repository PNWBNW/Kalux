import { describe, expect, it } from "vitest";
import { digitValue, findPersonalDetail, personalDetailMessage } from "./personal_details";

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
    ["I live at 22B Baker Road", "22B Baker Road"],
    ["22b Baker Road", "22b Baker Road"],
    ["Flat at 14A-16B Mill Lane", "14A-16B Mill Lane"],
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

  it.each([
    ["Mail _john@example.com", "_john@example.com"],
    ["Mail +john@example.com", "+john@example.com"],
    ["Mail __@example.com", "__@example.com"],
  ])("finds a local part that starts with a sign: %s", (text, found) => {
    expect(findPersonalDetail(text)).toEqual({ kind: "email_address", index: 5, text: found });
  });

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

  it.each([
    ["Call 555 - 123 - 4567", "555 - 123 - 4567"],
    ["Call 555 / 123 / 4567 today", "555 / 123 / 4567"],
    ["+44 20 - 7946 - 0958", "+44 20 - 7946 - 0958"],
  ])("finds a number with a space beside its separators: %s", (text, found) => {
    expect(findPersonalDetail(text)).toEqual({ kind: "phone_number", index: text.indexOf(found), text: found });
  });

  // Two groups with a space beside the separator read as a range, so "555 - 1234" is a stated gap.
  it.each(["12 - 04 - 2026", "2026 / 12 / 04", "2019 - 2021", "$100 - 1500", "10 - 12 weeks", "rooms 2 - 3 - 4", "5 - 10 - 2026", "we paid 450 - 1200", "we paid 450 \u2013 1200", "ring 555 - 1234", "quoted 1200 - 1500"])(
    "leaves %s",
    (text) => expect(findPersonalDetail(text)).toBeNull(),
  );
});

// The same detail typed another way is the same detail: the finders read a folded copy, and say
// what they found in the words as written. Each string here passes the text rule (text.ts), so
// before the folded copy it passed the forms, was packed and read back.
describe("look-alikes", () => {
  it.each<[string, string, string]>([
    ["a no-break space between groups", "Call me on 555\u00a0123\u00a04567", "555\u00a0123\u00a04567"],
    ["a narrow no-break space, as French numbers are typed", "appelez 06\u202f12\u202f34\u202f56\u202f78", "06\u202f12\u202f34\u202f56\u202f78"],
    ["a thin space", "Call 555\u2009123\u20094567", "555\u2009123\u20094567"],
    ["an ideographic space", "Call 555\u3000123\u30004567", "555\u3000123\u30004567"],
    ["en dashes", "Call 555\u2013123\u20134567", "555\u2013123\u20134567"],
    ["figure dashes", "Call 555\u2012123\u20124567", "555\u2012123\u20124567"],
    ["non-breaking hyphens", "Call 555\u2011123\u20114567", "555\u2011123\u20114567"],
    ["minus signs", "Call 555\u2212123\u22124567", "555\u2212123\u22124567"],
    ["en dashes with spaces", "Call 555 \u2013 123 \u2013 4567", "555 \u2013 123 \u2013 4567"],
    ["fullwidth digits", "Call \uff15\uff15\uff15-\uff11\uff12\uff13-\uff14\uff15\uff16\uff17", "\uff15\uff15\uff15-\uff11\uff12\uff13-\uff14\uff15\uff16\uff17"],
    ["fullwidth digits and hyphens", "Call \uff15\uff15\uff15\uff0d\uff11\uff12\uff13\uff14", "\uff15\uff15\uff15\uff0d\uff11\uff12\uff13\uff14"],
    ["Arabic-Indic digits", "Call \u0665\u0665\u0665\u0661\u0662\u0663\u0664\u0665\u0666\u0667", "\u0665\u0665\u0665\u0661\u0662\u0663\u0664\u0665\u0666\u0667"],
    ["Devanagari digits", "Call \u096b\u096b\u096b-\u0967\u0968\u0969\u096a", "\u096b\u096b\u096b-\u0967\u0968\u0969\u096a"],
    ["a fullwidth plus", "Call \uff0b44 20 7946 0958", "\uff0b44 20 7946 0958"],
    ["a soft hyphen inside the digits", "Call 555\u00ad123\u00ad4567", "555\u00ad123\u00ad4567"],
  ])("finds a phone number with %s", (_, text, found) => {
    expect(findPersonalDetail(text)).toEqual({ kind: "phone_number", index: text.indexOf(found), text: found });
  });

  it.each<[string, string, string]>([
    ["a fullwidth @", "Mail john\uff20example.com", "john\uff20example.com"],
    ["a small @", "Mail john\ufe6bexample.com", "john\ufe6bexample.com"],
    ["a variation selector before the @", "Mail john\ufe0f@example.com", "john\ufe0f@example.com"],
    ["a variation selector of the second set", "Mail john\u{e0100}@example.com", "john\u{e0100}@example.com"],
    ["a zero-width joiner before a fullwidth @", "Mail john\u200d\uff20example.com", "john\u200d\uff20example.com"],
    ["a fullwidth dot", "Mail john@example\uff0ecom", "john@example\uff0ecom"],
    ["fullwidth letters", "Mail \uff4a\uff4f\uff48\uff4e@example.com", "\uff4a\uff4f\uff48\uff4e@example.com"],
  ])("finds an email address with %s", (_, text, found) => {
    expect(findPersonalDetail(text)).toEqual({ kind: "email_address", index: 5, text: found });
  });

  it.each<[string, string, string]>([
    ["a fullwidth house number", "I am at \uff11\uff12 Alder Street", "\uff11\uff12 Alder Street"],
    ["a no-break space after the number", "I am at 12\u00a0Alder Street", "12\u00a0Alder Street"],
    ["Arabic-Indic digits", "Apt \u0664", "Apt \u0664"],
    ["a variation selector in the kind", "12 Alder Str\ufe0feet", "12 Alder Str\ufe0feet"],
  ])("finds a street address with %s", (_, text, found) => {
    expect(findPersonalDetail(text)).toEqual({ kind: "street_address", index: text.indexOf(found), text: found });
  });

  it("gives the place and the words as written, where folding changes the length before and inside them", () => {
    // Before: a ligature that folds to two letters, a character that draws nothing, and digits of two UTF-16 units each.
    const number = "\u{1d7d3}\u{1d7d3}\u{1d7d3}-\u{1d7cf}\u{1d7d0}\u{1d7d1}-\u{1d7d2}\u{1d7d3}\u{1d7d4}\u{1d7d5}";
    const text = `O\ufb03ce\ufe0f \u2460: ${number} \ud83d\udc4d`;
    expect(findPersonalDetail(text)).toEqual({ kind: "phone_number", index: text.indexOf(number), text: number });
    // A match that ends inside one character's folded form takes the whole character.
    expect(findPersonalDetail("ring 555 123 456\u2466 now")).toEqual({ kind: "phone_number", index: 5, text: "555 123 456\u2466" });
    // The earliest still wins, counted in the words as written.
    const both = "\ud83d\udc4d\ufe0f sam\uff20example.com or 555\u2013123\u20134567";
    expect(findPersonalDetail(both)).toEqual({ kind: "email_address", index: 4, text: "sam\uff20example.com" });
  });

  it.each([
    "2019\u20132021",
    "12\u201304\u20132026",
    "open 9\u20135, Monday\u2013Friday",
    "\uffe5 1200\u20131500",
    "Great work \ud83d\udc4d\ud83c\udffd on time \u2764\ufe0f",
    "1\ufe0f\u20e3 fast 2\ufe0f\u20e3 tidy 3\ufe0f\u20e3 fair",
    "40 m\u00b2 in 2 days",
    "\u0627\u0644\u0639\u0645\u0644 \u0645\u0645\u062a\u0627\u0632 \u0665/\u0665",
    "\u4ed5\u4e8b\u304c\u4e01\u5be7\u3067\u3057\u305f\u3002\uff13\u65e5\u3067\u7d42\u308f\u308a\u307e\u3057\u305f\u3002",
    "\ud800 a lone half of a pair",
  ])("leaves %s", (text) => expect(findPersonalDetail(text)).toBeNull());

  it("reads the digits of every script by their place in their run of ten", () => {
    // Every run of decimal digits in Unicode is whole sets of ten, which is what digitValue leans on.
    let run = 0;
    let digits = 0;
    for (let c = 0; c <= 0x10ffff + 1; c++) {
      if (c <= 0x10ffff && !(c >= 0xd800 && c <= 0xdfff) && /\p{Nd}/u.test(String.fromCodePoint(c))) {
        run++;
        digits++;
      } else if (run > 0) {
        expect(run % 10, `the run ending before U+${c.toString(16)}`).toBe(0);
        run = 0;
      }
    }
    expect(digits).toBeGreaterThanOrEqual(650);
    for (const zero of [0x30, 0x660, 0x6f0, 0x966, 0x9e6, 0xe50, 0xff10, 0x1d7ce, 0x1d7d8, 0x1d7f6, 0x1e950]) {
      for (let v = 0; v < 10; v++) expect(digitValue(zero + v), `U+${(zero + v).toString(16)}`).toBe(v);
    }
  });

  it("takes the longest words the form allows in a few milliseconds, whatever they are made of", () => {
    const worst = [
      `a@${"a-".repeat(740)}!`,
      `a@${"a.".repeat(740)}1`,
      `a @ ${"a . ".repeat(370)}1`,
      `1 ${"Ab ".repeat(495)}x`,
      `${"1 ".repeat(740)}x`,
      `${"1 - ".repeat(370)}x`,
      `a at ${"b dot ".repeat(245)}zz9`,
      "\ufdfa".repeat(500),
      "\uff11\u00a0".repeat(250),
      "\uff11\u2013".repeat(250),
      `\uff41\uff20${"\uff41\uff0e".repeat(248)}1`,
      "\u{1d7d3}".repeat(375),
    ];
    for (const text of worst) {
      expect(new TextEncoder().encode(text).length, text.slice(0, 12)).toBeLessThanOrEqual(1_500);
      const start = performance.now();
      for (let i = 0; i < 20; i++) findPersonalDetail(text);
      expect((performance.now() - start) / 20, text.slice(0, 12)).toBeLessThan(50);
    }
  });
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
    for (const text of ["call five five five, one two three four", "Main Street", "12 old mill road", "ring 12345", "sam at mail dot zz", "Call 555\n123\n4567"]) expect(findPersonalDetail(text), text).toBeNull();
  });

  it("refuses the fair words the README lists", () => {
    expect(findPersonalDetail("the 3 best street tacos")?.kind).toBe("street_address");
    expect(findPersonalDetail("450 1200")?.kind).toBe("phone_number");
    expect(findPersonalDetail("paid 450-1200")?.kind).toBe("phone_number");
    expect(findPersonalDetail("paid 450\u20131200")?.kind).toBe("phone_number");
    expect(findPersonalDetail("pipes of 100 - 200 - 300 mm")?.kind).toBe("phone_number");
    expect(findPersonalDetail("Invoice 2026-12-04-001 was right")).toEqual({ kind: "phone_number", index: 8, text: "2026-12-04-001" });
    expect(findPersonalDetail("rated 10/10/10/10")).toEqual({ kind: "phone_number", index: 6, text: "10/10/10/10" });
    expect(findPersonalDetail("met them at kalux.app")?.kind).toBe("email_address");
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

  it("never cuts a character in half when it cuts what it read short", () => {
    const lone = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
    // The 57th and 58th characters are each two UTF-16 units, so a cut at 57 units would fall inside one.
    const text = `12 ${"a".repeat(53)}\u{1f600}\u{1f600} Street`;
    const message = personalDetailMessage({ kind: "street_address", index: 0, text }, "Reviews");
    expect(lone.test(message)).toBe(false);
    expect(message.startsWith(`"12 ${"a".repeat(53)}\u{1f600}..." reads as a street address.`)).toBe(true);
    // Sixty characters are shown whole, even when they are more than sixty units.
    const sixty = "\u{1f600}".repeat(60);
    expect(personalDetailMessage({ kind: "street_address", index: 0, text: sixty }, "Reviews").startsWith(`"${sixty}" reads`)).toBe(true);
  });
});
