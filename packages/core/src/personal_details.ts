// ---------------------------------------------------------------------------
// Personal details in public words: a street address, an email address, a
// phone number.
//
// A review and a business's reply are public for good (the chain's history
// keeps them even after they are withdrawn or removed). An honest writer can
// put their own address or number in one without thinking, or a business can
// put its customer's in a reply. `findPersonalDetail` looks for the common
// written forms of each so the form can refuse them before anything is sent,
// and a reader can refuse words that hold one.
//
// It is a check that finds common forms, not a guarantee. It does not find a
// number or an address written out in words ("five five five, one two..."),
// a phone number with fewer than seven digits, a street address without a
// number before the street, or an email address spelled out in a way not
// listed below. And it can refuse fair words that happen to look like one of
// these ("3 best street tacos", "found them at example.com"); the problem it
// gives names the words it read, so the writer can put them another way.
//
// What it looks for:
//
//   email   name@domain.tld, also with spaces around the @; and the at and the
//           dot spelled out: "name at domain dot com", "name (at) domain
//           (dot) com", "name [at] domain.com". With a bare " at " the last
//           part must be a common ending (com, net, org, a country...), so "at
//           noon. Great" is not one.
//   phone   a run of digits with spaces, dots, hyphens, slashes or brackets
//           between them: 8 to 15 digits after a "+"; 10 to 15 digits; or 7 to
//           9 digits in groups the way numbers are written (555-1234, 612 345
//           678, 12 34 56 78). Not a date (12.04.2026, 2026-12-04), not two
//           years (2019-2021), not an amount after a currency sign.
//   street  a house number, then up to three words, then a kind of street:
//           "12 Alder Street", "1200 NE 45th St", "5 Oak Way", "40 rue du
//           Bac". After a number, "street", "avenue", "boulevard" and their
//           short forms count whatever the case of the words between; words
//           that are also plain English ("way", "drive", "road", "court",
//           "place"...) count only when a word between, or the kind itself,
//           starts with a capital, so "2 days on the road" is not one. Also a
//           street then its number ("Hauptstrasse 5", "Calle Mayor 12"), and an
//           apartment, suite or post office box with a number ("Apt 4", "PO
//           Box 12", "Suite 200").
// ---------------------------------------------------------------------------

export const PERSONAL_DETAIL_KINDS = ["street_address", "email_address", "phone_number"] as const;
export type PersonalDetailKind = (typeof PERSONAL_DETAIL_KINDS)[number];

/** A personal detail found in some words: what kind, where it starts (in UTF-16 units), and the words read as one. */
export type PersonalDetail = { readonly kind: PersonalDetailKind; readonly index: number; readonly text: string };

type Found = { index: number; text: string };

// ---- email ----------------------------------------------------------------------

const LOCAL = String.raw`[\p{L}\p{N}][\p{L}\p{N}._%+-]*`;
const LABEL = String.raw`[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?`;
/** Common last parts of an address, for the forms that are only an address when they end in one. */
const ENDINGS =
  "com|net|org|edu|gov|mil|info|biz|io|co|me|us|uk|ca|au|nz|ie|de|fr|es|it|nl|be|ch|at|se|no|dk|fi|pl|pt|br|mx|ar|in|jp|cn|kr|ru|za|app|dev|email|mail|online|site|xyz";
const BRACKETED = (word: string) => String.raw`\s*[(\[{<]\s*${word}\s*[)\]}>]\s*`;
/** name@domain.tld, spaces allowed around the @ when the ending is a common one. */
const EMAIL_PLAIN = new RegExp(String.raw`(?<![\p{L}\p{N}._%+-])${LOCAL}@${LABEL}(?:\.${LABEL})*\.\p{L}{2,}(?![\p{L}\p{N}])`, "u");
const EMAIL_SPACED = new RegExp(String.raw`(?<![\p{L}\p{N}._%+-])${LOCAL}\s*@\s*${LABEL}(?:\s*\.\s*${LABEL})*\s*\.\s*(?:${ENDINGS})(?![\p{L}\p{N}])`, "iu");
/** The at in brackets: any ending; the dot as a dot, in brackets or as a word. */
const DOT = String.raw`(?:\.|${BRACKETED("dot")}|\s+dot\s+)`;
const EMAIL_BRACKETED_AT = new RegExp(String.raw`(?<![\p{L}\p{N}._%+-])${LOCAL}${BRACKETED("at")}${LABEL}(?:${DOT}${LABEL})*${DOT}\p{L}{2,}(?![\p{L}\p{N}])`, "iu");
/** The at as a word: the ending must be a common one. */
const EMAIL_WORD_AT = new RegExp(String.raw`(?<![\p{L}\p{N}._%+-])${LOCAL}\s+at\s+${LABEL}(?:${DOT}${LABEL})*${DOT}(?:${ENDINGS})(?![\p{L}\p{N}])`, "iu");

function findEmail(text: string): Found | null {
  return earliest([EMAIL_PLAIN, EMAIL_SPACED, EMAIL_BRACKETED_AT, EMAIL_WORD_AT].map((re) => match(re, text)));
}

// ---- phone ----------------------------------------------------------------------

/** A run that may be a phone number: digits, with single separators between groups. */
const PHONE_RUN = /(?<![\p{L}\p{N}])(?:\+\s?)?\(?\d+\)?(?:(?:[ .\-/]|\)\s?|\s?\()\d+\)?)*(?![\p{L}\p{N}])/gu;
const YEAR = /^(19|20)\d\d$/;

function isDate(groups: readonly string[]): boolean {
  if (groups.length !== 3) return false;
  const [a, b, c] = groups as [string, string, string];
  const small = (g: string) => g.length <= 2;
  return (a.length === 4 && small(b) && small(c)) || (c.length === 4 && small(a) && small(b));
}

function isPhoneRun(run: string, before: string): boolean {
  const groups = run.match(/\d+/g) ?? [];
  const digits = groups.join("").length;
  if (digits > 15 || digits < 7) return false;
  if (/[$€£¥₹]\s*$/u.test(before)) return false;
  if (run.startsWith("+")) return digits >= 8;
  if (digits >= 10) return true;
  // 7 to 9 digits: only in the groups numbers are written in.
  if (groups.length < 2 || isDate(groups)) return false;
  if (groups.every((g) => YEAR.test(g))) return false;
  const lengths = groups.map((g) => g.length);
  if (lengths.length === 2) return lengths[0] === 3 && lengths[1] === 4 && /^\d{3}[ .-]\d{4}$/.test(run);
  return lengths.every((n) => n >= 2 && n <= 4);
}

function findPhone(text: string): Found | null {
  for (const m of text.matchAll(PHONE_RUN)) {
    const run = m[0].replace(/[ .\-/(]+$/, "");
    if (isPhoneRun(run, text.slice(0, m.index))) return { index: m.index, text: run };
  }
  return null;
}

// ---- street ---------------------------------------------------------------------

/** Kinds of street that are not also common English words: they count after a number whatever the case. */
const PLAIN_KINDS = "street|st|avenue|ave|av|boulevard|blvd|terrace|parkway|pkwy|crescent|rue|strasse|straße";
/** Kinds of street that are also ordinary words: they count only beside a capital letter. */
const WORD_KINDS = "road|rd|lane|ln|drive|dr|way|court|ct|place|pl|circle|cir|trail|trl|loop|alley|highway|hwy|row|square|sq";
const HOUSE = String.raw`(?<![\p{L}\p{N}.,])\d{1,6}[a-z]?(?:-\d{1,6}[a-z]?)?`;
const ANY_WORD = String.raw`[\p{L}\p{N}][\p{L}\p{N}'.-]*`;
/** Small words that sit between a number and a street in a sentence, never in an address: "2 dogs on my street". */
const NOT_BETWEEN = "on|in|at|of|to|by|for|from|my|our|your|his|her|their|its|the|a|an|this|that|these|those|and|or|but|up|down|along|across|around|near|off|past";
const BETWEEN = String.raw`(?:(?!(?:${NOT_BETWEEN})\s)${ANY_WORD}\s+)`;
const CAPITAL_WORD = String.raw`(?:\p{Lu}[\p{L}'.-]*|\d+(?:st|nd|rd|th)|N|S|E|W|NE|NW|SE|SW)`;
const STREET_PLAIN = new RegExp(String.raw`${HOUSE}\s+${BETWEEN}{0,3}(?:${PLAIN_KINDS})(?![\p{L}\p{N}])\.?`, "iu");
/** Case matters here, so the kinds are spelled in both cases and the words must start with a capital. */
const caseless = (words: string) =>
  words
    .split("|")
    .map((w) => `[${w[0]}${(w[0] as string).toUpperCase()}]${w.slice(1).replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`)}`)
    .join("|");
const STREET_CAPITAL_BETWEEN = new RegExp(String.raw`${HOUSE}\s+(?:${CAPITAL_WORD}\s+){1,3}(?:${caseless(WORD_KINDS)})(?![\p{L}\p{N}])`, "u");
const STREET_CAPITAL_KIND = new RegExp(String.raw`${HOUSE}\s+${BETWEEN}{0,3}(?:${WORD_KINDS.replace(/(^|\|)([a-z])/g, (_, bar: string, c: string) => `${bar}${c.toUpperCase()}`)})(?![\p{L}\p{N}])`, "u");
/** A street first, then its number: Hauptstrasse 5, Calle Mayor 12, Rua Augusta 274. */
const STREET_NAME_FIRST = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:\p{L}+(?:straße|strasse|str\.|weg|gasse|allee|platz)|(?:calle|avenida|rua|carrer|carrera|via|viale|piazza)\s+(?:\p{Lu}[\p{L}'.-]*\s+){1,3})\s*\d{1,5}[a-z]?(?![\p{L}\p{N}])`,
  "iu",
);
const UNIT = /(?<![\p{L}\p{N}])(?:apt|apartment|suite|ste|p\.?\s?o\.?\s?box|post office box)\.?\s*#?\s*\d+/iu;

function findStreet(text: string): Found | null {
  return earliest([STREET_PLAIN, STREET_CAPITAL_BETWEEN, STREET_CAPITAL_KIND, STREET_NAME_FIRST, UNIT].map((re) => match(re, text)));
}

// ---- together ---------------------------------------------------------------------

function match(re: RegExp, text: string): Found | null {
  const m = re.exec(text);
  return m ? { index: m.index, text: m[0].trim() } : null;
}

function earliest(found: readonly (Found | null)[]): Found | null {
  let best: Found | null = null;
  for (const f of found) if (f && (best === null || f.index < best.index)) best = f;
  return best;
}

/**
 * The first personal detail in some words, or null when none of the forms above is there. The
 * earliest in the text wins; at one place an email address comes before a phone number, and a
 * phone number before a street address.
 */
export function findPersonalDetail(text: unknown): PersonalDetail | null {
  if (typeof text !== "string" || text.length === 0) return null;
  const finds: [PersonalDetailKind, Found | null][] = [
    ["email_address", findEmail(text)],
    ["phone_number", findPhone(text)],
    ["street_address", findStreet(text)],
  ];
  let best: PersonalDetail | null = null;
  for (const [kind, f] of finds) if (f && (best === null || f.index < best.index)) best = { kind, index: f.index, text: f.text };
  return best;
}

const WHAT: Record<PersonalDetailKind, string> = {
  street_address: "a street address",
  email_address: "an email address",
  phone_number: "a phone number",
};

/** A sentence a form can show for a detail found, naming the words it read. `what` is what is public ("Reviews", "Replies"). */
export function personalDetailMessage(detail: PersonalDetail, what: string): string {
  const shown = detail.text.length > 60 ? `${detail.text.slice(0, 57)}...` : detail.text;
  return `"${shown}" reads as ${WHAT[detail.kind]}. ${what} are public for good: leave out addresses, email addresses and phone numbers, or put these words another way.`;
}
