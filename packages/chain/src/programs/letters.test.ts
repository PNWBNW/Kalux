import { describe, expect, it } from "vitest";
import { expectConforms, leoSource, leoStructs, seeded, seededBytes } from "../test_support";
import {
  HELLO_BYTES,
  LETTERS_FUNCTIONS,
  LETTER_BYTES,
  type LetterPiece,
  MAX_PAGED_BYTES,
  PAGE_BYTES,
  ZERO_ADDRESS,
  decodeLetterRecord,
  helloInputs,
  joinPages,
  messageCalls,
  sendInputs,
  sendManyInputs,
  sendPageInputs,
  splitPages,
} from "./letters";

const ANA = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const BEN = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const STRUCTS = leoStructs(leoSource("kalux_letters_v1"));
/** The lookup id whose bytes are 00 01 02 ... 1f, and its two fields (the chain README's example). */
const LOOKUP = Uint8Array.from({ length: 32 }, (_, i) => i);
const LOOKUP_FIELDS = "[53206320320083115796502214552783413060461247639578808291150702859268522240field, 31field]";
const zeros = (n: number) => Array(n).fill("0field");

describe("the builders", () => {
  it("send: the recipient, the lookup id as two fields, the length, 32 packed fields", () => {
    const r = sendInputs(ANA, LOOKUP, Uint8Array.of(1, 2, 3));
    expect(r).toEqual({ ok: true, value: { program: "kalux_letters_v1", function: "send", inputs: [ANA, LOOKUP_FIELDS, "3u16", `[${["197121field", ...zeros(31)].join(", ")}]`] } });
    if (r.ok) expectConforms(LETTERS_FUNCTIONS.send, r.value.inputs, STRUCTS);
    const full = sendInputs(ANA, LOOKUP, new Uint8Array(LETTER_BYTES).fill(0xff));
    expect(full.ok && full.value.inputs[2]).toBe("992u16");
  });

  it("send refuses what the program refuses", () => {
    expect(sendInputs(ZERO_ADDRESS, LOOKUP, Uint8Array.of(1))).toEqual({ ok: false, reason: "zero_address" });
    expect(sendInputs("aleo1xyz", LOOKUP, Uint8Array.of(1))).toEqual({ ok: false, reason: "bad_address" });
    expect(sendInputs(ANA, new Uint8Array(32), Uint8Array.of(1))).toEqual({ ok: false, reason: "zero_lookup_id" });
    expect(sendInputs(ANA, new Uint8Array(31).fill(1), Uint8Array.of(1))).toEqual({ ok: false, reason: "bad_lookup_id" });
    expect(sendInputs(ANA, LOOKUP, new Uint8Array(0))).toEqual({ ok: false, reason: "empty" });
    expect(sendInputs(ANA, LOOKUP, new Uint8Array(LETTER_BYTES + 1))).toEqual({ ok: false, reason: "too_long" });
  });

  it("send_page: page and count as u8, 256 packed fields", () => {
    const r = sendPageInputs(BEN, LOOKUP, 1, 3, Uint8Array.of(0xff));
    expect(r).toEqual({ ok: true, value: { program: "kalux_letters_v1", function: "send_page", inputs: [BEN, LOOKUP_FIELDS, "1u8", "3u8", "1u16", `[${["255field", ...zeros(255)].join(", ")}]`] } });
    if (r.ok) expectConforms(LETTERS_FUNCTIONS.send_page, r.value.inputs, STRUCTS);
    const one = Uint8Array.of(1);
    expect(sendPageInputs(BEN, LOOKUP, 0, 0, one)).toEqual({ ok: false, reason: "bad_pages" });
    expect(sendPageInputs(BEN, LOOKUP, 0, 17, one)).toEqual({ ok: false, reason: "bad_pages" });
    expect(sendPageInputs(BEN, LOOKUP, 3, 3, one)).toEqual({ ok: false, reason: "page_out_of_range" });
    expect(sendPageInputs(BEN, LOOKUP, -1, 3, one)).toEqual({ ok: false, reason: "page_out_of_range" });
    expect(sendPageInputs(BEN, LOOKUP, 0.5, 3, one)).toEqual({ ok: false, reason: "page_out_of_range" });
    expect(sendPageInputs(BEN, LOOKUP, 0, 1, new Uint8Array(PAGE_BYTES + 1))).toEqual({ ok: false, reason: "too_long" });
    expect(sendPageInputs(BEN, LOOKUP, 15, 16, new Uint8Array(PAGE_BYTES)).ok).toBe(true);
    expect(sendPageInputs(ZERO_ADDRESS, LOOKUP, 0, 1, one)).toEqual({ ok: false, reason: "zero_address" });
  });

  it("hello: the recipient, the lookup id, the length, 256 packed fields; refuses what the program refuses", () => {
    const r = helloInputs(BEN, LOOKUP, Uint8Array.of(0xff));
    expect(r).toEqual({ ok: true, value: { program: "kalux_letters_v1", function: "hello", inputs: [BEN, LOOKUP_FIELDS, "1u16", `[${["255field", ...zeros(255)].join(", ")}]`] } });
    if (r.ok) expectConforms(LETTERS_FUNCTIONS.hello, r.value.inputs, STRUCTS);
    expect(HELLO_BYTES).toBe(7936);
    expect(helloInputs(BEN, LOOKUP, new Uint8Array(HELLO_BYTES)).ok).toBe(true);
    expect(helloInputs(BEN, LOOKUP, new Uint8Array(HELLO_BYTES + 1))).toEqual({ ok: false, reason: "too_long" });
    expect(helloInputs(BEN, LOOKUP, new Uint8Array(0))).toEqual({ ok: false, reason: "empty" });
    expect(helloInputs(ZERO_ADDRESS, LOOKUP, Uint8Array.of(1))).toEqual({ ok: false, reason: "zero_address" });
    expect(helloInputs("aleo1xyz", LOOKUP, Uint8Array.of(1))).toEqual({ ok: false, reason: "bad_address" });
    expect(helloInputs(BEN, new Uint8Array(32), Uint8Array.of(1))).toEqual({ ok: false, reason: "zero_lookup_id" });
  });

  it("send_many: eight places, the unused ones the signer's", () => {
    const r = sendManyInputs([BEN], ANA, LOOKUP, Uint8Array.of(9));
    expect(r.ok && r.value.inputs[0]).toBe(`[${[BEN, ...Array(7).fill(ANA)].join(", ")}]`);
    if (r.ok) expectConforms(LETTERS_FUNCTIONS.send_many, r.value.inputs, STRUCTS);
    expect(sendManyInputs(Array(8).fill(BEN), ANA, LOOKUP, Uint8Array.of(9)).ok).toBe(true);
    expect(sendManyInputs([], ANA, LOOKUP, Uint8Array.of(9))).toEqual({ ok: false, reason: "no_recipients" });
    expect(sendManyInputs(Array(9).fill(BEN), ANA, LOOKUP, Uint8Array.of(9))).toEqual({ ok: false, reason: "too_many_recipients" });
    expect(sendManyInputs([BEN, ZERO_ADDRESS], ANA, LOOKUP, Uint8Array.of(9))).toEqual({ ok: false, reason: "zero_address" });
    expect(sendManyInputs([BEN], ZERO_ADDRESS, LOOKUP, Uint8Array.of(9))).toEqual({ ok: false, reason: "zero_address" });
    expect(sendManyInputs([BEN], ANA, new Uint8Array(32), Uint8Array.of(9))).toEqual({ ok: false, reason: "zero_lookup_id" });
    expect(sendManyInputs([BEN], ANA, LOOKUP, new Uint8Array(993))).toEqual({ ok: false, reason: "too_long" });
  });

  it("cutting into pages, and the calls for a message of any size", () => {
    expect(splitPages(new Uint8Array(0))).toEqual({ ok: false, reason: "empty" });
    expect(splitPages(new Uint8Array(MAX_PAGED_BYTES + 1))).toEqual({ ok: false, reason: "too_long" });
    expect(splitPages(new Uint8Array(MAX_PAGED_BYTES)).ok && (splitPages(new Uint8Array(MAX_PAGED_BYTES)) as { value: Uint8Array[] }).value.length).toBe(16);
    const sizes = (n: number) => {
      const r = splitPages(new Uint8Array(n));
      return r.ok ? r.value.map((p) => p.length) : r.reason;
    };
    expect(sizes(PAGE_BYTES)).toEqual([PAGE_BYTES]);
    expect(sizes(PAGE_BYTES + 1)).toEqual([PAGE_BYTES, 1]);
    const short = messageCalls(ANA, LOOKUP, new Uint8Array(LETTER_BYTES));
    expect(short.ok && short.value.map((c) => c.function)).toEqual(["send"]);
    const long = messageCalls(ANA, LOOKUP, new Uint8Array(LETTER_BYTES + 1).fill(7));
    expect(long.ok && long.value.map((c) => [c.function, c.inputs[2], c.inputs[3]])).toEqual([["send_page", "0u8", "1u8"]]);
    // The largest sealed envelope the crypto package makes (65,566 bytes) takes 9 pages.
    const largest = messageCalls(ANA, LOOKUP, new Uint8Array(65_566).fill(1));
    expect(largest.ok && largest.value.length).toBe(9);
    expect(messageCalls(ZERO_ADDRESS, LOOKUP, new Uint8Array(5000))).toEqual({ ok: false, reason: "zero_address" });
  });
});

/** A record as the wallet returns it, built from a call's inputs. `edit` changes the text to make it lie. */
function recordFrom(inputs: readonly string[], kind: "Letter" | "Page" | "Hello", edit: (members: [string, string][]) => [string, string][] = (m) => m) {
  const priv = (v: string) => (v.startsWith("[") ? `[\n${v.slice(1, -1).split(", ").map((x) => `    ${x}.private`).join(",\n")}\n  ]` : `${v}.private`);
  const names = kind === "Letter" ? ["owner", "lookup", "length", "body"] : kind === "Hello" ? ["owner", "from", "lookup", "length", "body"] : ["owner", "lookup", "page", "pages", "length", "body"];
  const members = edit(names.map((n, i) => [n, priv(inputs[i]!)] as [string, string]));
  return `{\n${[...members, ["_nonce", "72037856912846704071group.public"], ["_version", "1u8.public"]].map(([n, v]) => `  ${n}: ${v}`).join(",\n")}\n}`;
}

const letterRecord = (bytes: Uint8Array, owner = ANA) => {
  const r = sendInputs(owner, LOOKUP, bytes);
  if (!r.ok) throw new Error(r.reason);
  return recordFrom(r.value.inputs, "Letter");
};

const pageRecord = (page: number, pages: number, bytes: Uint8Array, lookup = LOOKUP, edit?: (m: [string, string][]) => [string, string][]) => {
  const r = sendPageInputs(ANA, lookup, page, pages, bytes);
  if (!r.ok) throw new Error(r.reason);
  return recordFrom(r.value.inputs, "Page", edit);
};

/** A Hello record to `owner` from `from`: the hello's inputs with `from` put after the owner, as the program does. */
const helloRecord = (bytes: Uint8Array, from = BEN, owner = ANA, edit?: (m: [string, string][]) => [string, string][]) => {
  const r = helloInputs(owner, LOOKUP, bytes);
  if (!r.ok) throw new Error(r.reason);
  const [to, ...rest] = r.value.inputs;
  return recordFrom([to!, from, ...rest], "Hello", edit);
};

const set = (name: string, value: string) => (m: [string, string][]) => m.map(([n, v]) => [n, n === name ? value : v] as [string, string]);

describe("reading a record", () => {
  it("a letter, as text or as the wallet's object", () => {
    const text = letterRecord(Uint8Array.of(1, 2, 3));
    const want = { ok: true, value: { kind: "letter", owner: ANA, lookupId: LOOKUP, bytes: Uint8Array.of(1, 2, 3) } };
    expect(decodeLetterRecord(text)).toEqual(want);
    expect(decodeLetterRecord({ recordName: "Letter", recordPlaintext: text, spent: false })).toEqual(want);
    expect(decodeLetterRecord({ recordName: "Page", recordPlaintext: text })).toEqual({ ok: false, reason: "unknown_record" });
    expect(decodeLetterRecord({ recordName: "credits", recordPlaintext: text })).toEqual({ ok: false, reason: "unknown_record" });
  });

  it("a page", () => {
    const text = pageRecord(2, 5, new Uint8Array(PAGE_BYTES).fill(4));
    const r = decodeLetterRecord({ recordName: "Page", recordPlaintext: text });
    expect(r.ok && r.value.kind === "page" && [r.value.page, r.value.pages, r.value.bytes.length]).toEqual([2, 5, PAGE_BYTES]);
  });

  it("a hello names the account that signed it", () => {
    const text = helloRecord(new Uint8Array(1300).fill(7));
    const want = { ok: true, value: { kind: "signed_hello", owner: ANA, from: BEN, lookupId: LOOKUP, bytes: new Uint8Array(1300).fill(7) } };
    expect(decodeLetterRecord(text)).toEqual(want);
    expect(decodeLetterRecord({ recordName: "Hello", recordPlaintext: text })).toEqual(want);
    // A wallet naming another record than its members show is refused, each way round.
    expect(decodeLetterRecord({ recordName: "Letter", recordPlaintext: text })).toEqual({ ok: false, reason: "unknown_record" });
    expect(decodeLetterRecord({ recordName: "Page", recordPlaintext: text })).toEqual({ ok: false, reason: "unknown_record" });
    expect(decodeLetterRecord({ recordName: "Hello", recordPlaintext: letterRecord(Uint8Array.of(1)) })).toEqual({ ok: false, reason: "unknown_record" });
  });

  it("refuses a hello whose fields lie", () => {
    const cases: [string, string][] = [
      [helloRecord(Uint8Array.of(1), "aleo1xyz"), "not_a_record"],
      [helloRecord(Uint8Array.of(1), "5u8"), "wrong_type"],
      [helloRecord(Uint8Array.of(1), BEN, ANA, set("from", `${BEN}.public`)), "wrong_type"],
      [helloRecord(Uint8Array.of(1), BEN, ANA, set("length", "7937u16.private")), "bad_length"],
      [helloRecord(Uint8Array.of(1), BEN, ANA, set("length", "0u16.private")), "bad_length"],
      // Without `from` it reads as a Letter, whose body is 32 fields, not 256.
      [helloRecord(Uint8Array.of(1), BEN, ANA, (m) => m.filter(([n]) => n !== "from")), "wrong_type"],
      [helloRecord(Uint8Array.of(1), BEN, ANA, (m) => [m[1]!, m[0]!, ...m.slice(2)]), "wrong_members"],
      [helloRecord(Uint8Array.of(1), BEN, ANA, (m) => [m[0]!, m[1]!, m[2]!, ["page", "0u8.private"], ["pages", "1u8.private"], ...m.slice(3)]), "wrong_members"],
      [helloRecord(Uint8Array.of(1), BEN, ANA, set("lookup", "[0field.private, 0field.private]")), "zero_lookup_id"],
    ];
    for (const [text, reason] of cases) expect(decodeLetterRecord(text), reason).toEqual({ ok: false, reason });
  });

  it("refuses a record whose fields lie", () => {
    const letter = sendInputs(ANA, LOOKUP, Uint8Array.of(1, 2, 3));
    if (!letter.ok) throw new Error();
    const inputs = letter.value.inputs;
    const body32 = (fields: string[]) => `[${[...fields, ...zeros(32 - fields.length)].map((f) => `${f}.private`).join(", ")}]`;
    const cases: [string, string][] = [
      [recordFrom(inputs, "Letter", set("length", "993u16.private")), "bad_length"],
      [recordFrom(inputs, "Letter", set("length", "0u16.private")), "bad_length"],
      [recordFrom(inputs, "Letter", set("length", "2u16.private")), "bytes_past_length"],
      [recordFrom(inputs, "Letter", set("body", body32(["197121field", "1field"]))), "nonzero_padding"],
      [recordFrom(inputs, "Letter", set("body", body32([`${1n << 248n}field`]))), "field_out_of_range"],
      [recordFrom(inputs, "Letter", set("body", `[${Array(31).fill("0field.private").join(", ")}]`)), "wrong_type"],
      [recordFrom(inputs, "Letter", set("lookup", "[0field.private, 0field.private]")), "zero_lookup_id"],
      [recordFrom(inputs, "Letter", set("lookup", "[1field.private, 256field.private]")), "bad_lookup_id"],
      [recordFrom(inputs, "Letter", set("length", "3u32.private")), "wrong_type"],
      [recordFrom(inputs, "Letter", set("length", "3u16.public")), "wrong_type"],
      [recordFrom(inputs, "Letter", (m) => m.filter(([n]) => n !== "body")), "wrong_members"],
      [recordFrom(inputs, "Letter", (m) => [...m, ["extra", "1u8.private"]]), "wrong_members"],
      [recordFrom(inputs, "Letter", (m) => [m[1]!, m[0]!, m[2]!, m[3]!]), "wrong_members"],
      [recordFrom(inputs, "Letter").replace(/,\n {2}_nonce: [^,]+/, ""), "not_a_record"],
      [recordFrom(inputs, "Letter").replace("group.public", "group.private"), "not_a_record"],
      ["not a record", "not_a_record"],
      ["1u8", "not_a_record"],
    ];
    for (const [text, reason] of cases) expect(decodeLetterRecord(text), reason).toEqual({ ok: false, reason });
    const page = sendPageInputs(ANA, LOOKUP, 0, 2, Uint8Array.of(1));
    if (!page.ok) throw new Error();
    expect(decodeLetterRecord(recordFrom(page.value.inputs, "Page", set("page", "2u8.private")))).toEqual({ ok: false, reason: "page_out_of_range" });
    expect(decodeLetterRecord(recordFrom(page.value.inputs, "Page", set("pages", "0u8.private")))).toEqual({ ok: false, reason: "bad_pages" });
    expect(decodeLetterRecord(recordFrom(page.value.inputs, "Page", set("pages", "17u8.private")))).toEqual({ ok: false, reason: "bad_pages" });
    expect(decodeLetterRecord(recordFrom(page.value.inputs, "Page", set("length", "7937u16.private")))).toEqual({ ok: false, reason: "bad_length" });
    expect(decodeLetterRecord(null)).toEqual({ ok: false, reason: "not_a_record" });
    expect(decodeLetterRecord(5)).toEqual({ ok: false, reason: "not_a_record" });
  });
});

const decodePage = (text: string): LetterPiece => {
  const r = decodeLetterRecord(text);
  if (!r.ok) throw new Error(r.reason);
  return r.value;
};

describe("joining pages", () => {
  const message = seededBytes(seeded(7), PAGE_BYTES * 2 + 100);
  const pieces = () => {
    const pages = splitPages(message);
    if (!pages.ok) throw new Error();
    return pages.value.map((p, i) => decodePage(pageRecord(i, 3, p)));
  };

  it("in any order, and a page that lands twice with the same bytes", () => {
    const [a, b, c] = pieces();
    expect(joinPages([c!, a!, b!])).toEqual({ ok: true, value: message });
    expect(joinPages([b!, c!, a!, b!])).toEqual({ ok: true, value: message });
  });

  it("refuses gaps, duplicates that differ, pages that disagree on the count or the lookup id", () => {
    const [a, b, c] = pieces();
    expect(joinPages([a!, c!])).toEqual({ ok: false, reason: "missing_page" });
    expect(joinPages([])).toEqual({ ok: false, reason: "no_pages" });
    const otherB = decodePage(pageRecord(1, 3, new Uint8Array(PAGE_BYTES).fill(9)));
    expect(joinPages([a!, b!, otherB, c!])).toEqual({ ok: false, reason: "conflicting_page" });
    const otherCount = decodePage(pageRecord(2, 4, Uint8Array.of(1)));
    expect(joinPages([a!, b!, otherCount])).toEqual({ ok: false, reason: "different_counts" });
    const otherLookup = decodePage(pageRecord(2, 3, Uint8Array.of(1), new Uint8Array(32).fill(5)));
    expect(joinPages([a!, b!, otherLookup])).toEqual({ ok: false, reason: "different_lookup_ids" });
    const shortMiddle = decodePage(pageRecord(1, 3, Uint8Array.of(1)));
    expect(joinPages([a!, shortMiddle, c!])).toEqual({ ok: false, reason: "short_page" });
    expect(joinPages([a!, decodePage(letterRecord(Uint8Array.of(1)))])).toEqual({ ok: false, reason: "not_a_page" });
  });

  it("a message sealed again under the same lookup id never joins; resending the same pages does", () => {
    // The first attempt lands pages 0 and 2; the retry seals again (new bytes) and lands 0 and 1.
    const first = pieces();
    const resealed = seededBytes(seeded(8), message.length);
    const pages = splitPages(resealed);
    if (!pages.ok) throw new Error();
    const second = pages.value.map((p, i) => decodePage(pageRecord(i, 3, p)));
    expect(joinPages([first[0]!, first[2]!, second[0]!, second[1]!])).toEqual({ ok: false, reason: "conflicting_page" });
    // Pages of two seals that never overlap still join, into bytes that will not open: only the seal's own check can tell.
    expect(joinPages([first[0]!, first[2]!, second[1]!])).toMatchObject({ ok: true });
    // Resending the first attempt's own pages joins, however many land twice.
    expect(joinPages([first[0]!, first[2]!, first[0]!, first[1]!, first[2]!])).toEqual({ ok: true, value: message });
  });

  it("checks pieces made by hand: the owner, the page against the count, the lengths, one page that fits a letter", () => {
    const [a, b, c] = pieces();
    expect(joinPages([a!, b!, { ...c!, owner: BEN } as LetterPiece])).toEqual({ ok: false, reason: "different_owners" });
    expect(joinPages([a!, b!, c!, { ...c!, page: 5 } as LetterPiece])).toEqual({ ok: false, reason: "page_out_of_range" });
    expect(joinPages([a!, b!, c!, { ...c!, page: -1 } as LetterPiece])).toEqual({ ok: false, reason: "page_out_of_range" });
    expect(joinPages([a!, b!, { ...c!, bytes: new Uint8Array(0) } as LetterPiece])).toEqual({ ok: false, reason: "bad_length" });
    expect(joinPages([a!, b!, { ...c!, bytes: new Uint8Array(PAGE_BYTES + 1) } as LetterPiece])).toEqual({ ok: false, reason: "bad_length" });
    expect(joinPages([{ ...a!, pages: 17 } as LetterPiece])).toEqual({ ok: false, reason: "bad_pages" });
    const one = (n: number) => decodePage(pageRecord(0, 1, new Uint8Array(n).fill(3)));
    expect(joinPages([one(5)])).toEqual({ ok: false, reason: "fits_a_letter" });
    expect(joinPages([one(LETTER_BYTES)])).toEqual({ ok: false, reason: "fits_a_letter" });
    expect(joinPages([one(LETTER_BYTES + 1)])).toEqual({ ok: true, value: new Uint8Array(LETTER_BYTES + 1).fill(3) });
  });

  it("every message cut, sent and read back is the same message (seeded)", () => {
    const random = seeded(2026);
    for (let i = 0; i < 25; i++) {
      const size = 1 + Math.floor(random() * (PAGE_BYTES * 3));
      const sealed = seededBytes(random, size);
      const calls = messageCalls(BEN, LOOKUP, sealed);
      if (!calls.ok) throw new Error(calls.reason);
      const read = calls.value.map((c) => decodePage(recordFrom(c.inputs, c.function === "send" ? "Letter" : "Page")));
      if (read[0]!.kind === "letter") expect(read[0]!.bytes).toEqual(sealed);
      else {
        const shuffled = [...read].sort(() => random() - 0.5);
        expect(joinPages(shuffled)).toEqual({ ok: true, value: sealed });
      }
    }
  });
});
