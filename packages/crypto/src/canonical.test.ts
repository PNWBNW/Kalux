import { describe, expect, it } from "vitest";
import { concatBytes, copyBytes, u32be } from "./bytes";
import { type FactRecord, MAX_RECORD_BYTES, MAX_RECORD_FIELDS, MAX_VALUE_BYTES, decodeRecord, encodeRecord } from "./canonical";
import { fromHex, toHex } from "./encoding";
import { CryptoError } from "./errors";

const hex = (s: string) => fromHex(s.replace(/\s+/g, "")) as Uint8Array<ArrayBuffer>;
const ascii = (s: string) => new TextEncoder().encode(s);
const bad = (run: () => unknown) => {
  try {
    run();
  } catch (e) {
    return e instanceof CryptoError ? e.code : `not a CryptoError: ${String(e)}`;
  }
  return "encoded";
};
/** One field as the format writes it. */
const field = (name: string, type: number, value: Uint8Array) => concatBytes(u32be(name.length), ascii(name), new Uint8Array([type]), u32be(value.length), value);
const record = (kind: string, ...fields: Uint8Array[]) => concatBytes(new Uint8Array([0x01]), u32be(kind.length), ascii(kind), u32be(fields.length), ...fields);

const job: FactRecord = { kind: "job", fields: { title: "Baker", employer: "Sample Bakery", years: 4n } };

describe("encodeRecord", () => {
  it("writes the bytes the format says, field by field", () => {
    const expected = hex(`
      01
      00000003 6a6f62
      00000003
      00000008 656d706c6f796572 01 0000000d 53616d706c652042616b657279
      00000005 7469746c65       01 00000005 42616b6572
      00000005 7965617273       02 00000008 0000000000000004
    `);
    expect(toHex(encodeRecord(job))).toBe(toHex(expected));
  });

  it("writes every type", () => {
    const all: FactRecord = { kind: "all", fields: { a_text: "é", b_int: -2n, c_yes: true, d_no: false, e_bytes: new Uint8Array([0, 255]) } };
    const expected = record(
      "all",
      field("a_text", 0x01, new Uint8Array([0xc3, 0xa9])),
      field("b_int", 0x02, hex("fffffffffffffffe")),
      field("c_yes", 0x03, new Uint8Array([1])),
      field("d_no", 0x03, new Uint8Array([0])),
      field("e_bytes", 0x04, new Uint8Array([0, 255])),
    );
    expect(toHex(encodeRecord(all))).toBe(toHex(expected));
  });

  it("doesn't depend on the order the fields were written in", () => {
    const a = encodeRecord({ kind: "job", fields: { employer: "Sample Bakery", title: "Baker", years: 4n } });
    const b = encodeRecord({ kind: "job", fields: { years: 4n, title: "Baker", employer: "Sample Bakery" } });
    expect(toHex(a)).toBe(toHex(b));
  });

  it("gives the same bytes for the same text typed two ways (composed and decomposed)", () => {
    const composed = encodeRecord({ kind: "name", fields: { name: "café" } });
    const decomposed = encodeRecord({ kind: "name", fields: { name: "café" } });
    expect(toHex(composed)).toBe(toHex(decomposed));
  });

  it("gives different bytes for values that look alike but differ in type", () => {
    const seen = new Set(
      [
        { v: "1" },
        { v: 1n },
        { v: true },
        { v: new Uint8Array([1]) },
        { v: new Uint8Array([0x31]) },
        { v: "" },
        { v: new Uint8Array(0) },
        { v: 0n },
        { v: false },
      ].map((fields) => toHex(encodeRecord({ kind: "k", fields }))),
    );
    expect(seen.size).toBe(9);
  });

  it("gives different bytes when a value moves between fields, or a field between kinds", () => {
    const a = encodeRecord({ kind: "k", fields: { ab: "c" } });
    const b = encodeRecord({ kind: "k", fields: { a: "bc" } });
    const c = encodeRecord({ kind: "ka", fields: { b: "c" } });
    const d = encodeRecord({ kind: "k", fields: { a: "b", c: "" } });
    expect(new Set([a, b, c, d].map(toHex)).size).toBe(4);
  });

  it("writes the whole range of a 64-bit integer and refuses anything past it", () => {
    const at = (v: bigint) => toHex(encodeRecord({ kind: "k", fields: { v } })).slice(-16);
    expect(at(0n)).toBe("0000000000000000");
    expect(at(-1n)).toBe("ffffffffffffffff");
    expect(at(2n ** 63n - 1n)).toBe("7fffffffffffffff");
    expect(at(-(2n ** 63n))).toBe("8000000000000000");
    expect(bad(() => encodeRecord({ kind: "k", fields: { v: 2n ** 63n } }))).toBe("bad_record");
    expect(bad(() => encodeRecord({ kind: "k", fields: { v: -(2n ** 63n) - 1n } }))).toBe("bad_record");
  });

  it("refuses a number: an integer is a bigint, so 1 and 1.0 and 1e0 can't be confused", () => {
    for (const v of [1, 1.5, Number.NaN, null, undefined, {}, [1], new Date(0)]) {
      expect(bad(() => encodeRecord({ kind: "k", fields: { v: v as never } }))).toBe("bad_record");
    }
  });

  it("refuses text that isn't well-formed Unicode", () => {
    expect(bad(() => encodeRecord({ kind: "k", fields: { v: "half \ud83d" } }))).toBe("bad_record");
  });

  it("refuses a kind or a field name outside the allowed shape", () => {
    for (const name of ["", "Job", "9lives", "_x", "a-b", "a b", "é", "a".repeat(65), "__proto__"]) {
      expect(bad(() => encodeRecord({ kind: name, fields: { v: "x" } })), `kind ${name}`).toBe("bad_record");
      expect(bad(() => encodeRecord({ kind: "k", fields: JSON.parse(`{${JSON.stringify(name)}: "x"}`) })), `field ${name}`).toBe("bad_record");
    }
    expect(bad(() => encodeRecord({ kind: "a".repeat(64), fields: { ["b".repeat(64)]: "x" } }))).toBe("encoded");
  });

  it("refuses no fields, too many fields, too long a value, and too long a record", () => {
    expect(bad(() => encodeRecord({ kind: "k", fields: {} }))).toBe("bad_record");
    const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`f${i}`, true]));
    expect(bad(() => encodeRecord({ kind: "k", fields: many(MAX_RECORD_FIELDS) }))).toBe("encoded");
    expect(bad(() => encodeRecord({ kind: "k", fields: many(MAX_RECORD_FIELDS + 1) }))).toBe("bad_record");
    expect(bad(() => encodeRecord({ kind: "k", fields: { v: new Uint8Array(MAX_VALUE_BYTES) } }))).toBe("encoded");
    expect(bad(() => encodeRecord({ kind: "k", fields: { v: new Uint8Array(MAX_VALUE_BYTES + 1) } }))).toBe("bad_record");
    const heavy = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`f${i}`, new Uint8Array(MAX_VALUE_BYTES)]));
    expect(bad(() => encodeRecord({ kind: "k", fields: heavy }))).toBe("bad_record");
    expect(encodeRecord({ kind: "k", fields: many(MAX_RECORD_FIELDS) }).length).toBeLessThan(MAX_RECORD_BYTES);
  });

  it("refuses what isn't a record", () => {
    for (const junk of [null, undefined, "job", { kind: "job" }, { fields: {} }, { kind: "job", fields: null }]) {
      expect(bad(() => encodeRecord(junk as never))).toBe("bad_record");
    }
  });
});

describe("decodeRecord", () => {
  it("gives back the record", () => {
    const all: FactRecord = { kind: "all", fields: { a_text: "名前 é 😀", b_int: -(2n ** 63n), c_yes: true, d_no: false, e_bytes: new Uint8Array([0, 255]), f_empty: "" } };
    const decoded = decodeRecord(encodeRecord(all));
    expect(decoded).not.toBeNull();
    expect(decoded?.kind).toBe("all");
    expect({ ...decoded?.fields }).toEqual(all.fields);
    expect(toHex(encodeRecord(decoded as FactRecord))).toBe(toHex(encodeRecord(all)));
  });

  it("reads a field called constructor or to_string as a plain field", () => {
    const odd: FactRecord = { kind: "k", fields: { constructor: "a", to_string: "b", has_own_property: "c" } };
    const decoded = decodeRecord(encodeRecord(odd));
    expect({ ...decoded?.fields }).toEqual(odd.fields);
  });

  it("refuses bytes cut short at any point, and bytes with anything after the end", () => {
    const bytes = encodeRecord(job);
    for (let length = 0; length < bytes.length; length++) expect(decodeRecord(bytes.subarray(0, length)), `length ${length}`).toBeNull();
    expect(decodeRecord(concatBytes(bytes, new Uint8Array([0])))).toBeNull();
  });

  it("refuses fields out of order, and a field given twice", () => {
    const a = field("a", 0x01, ascii("x"));
    const b = field("b", 0x01, ascii("y"));
    expect(decodeRecord(record("k", a, b))).not.toBeNull();
    expect(decodeRecord(record("k", b, a))).toBeNull();
    expect(decodeRecord(record("k", a, a))).toBeNull();
  });

  it("refuses a second spelling of a value", () => {
    expect(decodeRecord(record("k", field("v", 0x03, new Uint8Array([2]))))).toBeNull(); // a boolean that isn't 0 or 1
    expect(decodeRecord(record("k", field("v", 0x03, new Uint8Array([1, 0]))))).toBeNull(); // a boolean of two bytes
    expect(decodeRecord(record("k", field("v", 0x02, new Uint8Array([4]))))).toBeNull(); // an integer of one byte
    expect(decodeRecord(record("k", field("v", 0x02, new Uint8Array(9))))).toBeNull(); // an integer of nine
    expect(decodeRecord(record("k", field("v", 0x01, new Uint8Array([0xff]))))).toBeNull(); // text that isn't UTF-8
    expect(decodeRecord(record("k", field("v", 0x01, new TextEncoder().encode("café"))))).toBeNull(); // text not in NFC
    expect(decodeRecord(record("k", field("v", 0x01, new TextEncoder().encode("café"))))).not.toBeNull();
  });

  it("refuses an unknown type, an unknown format, a bad name, no fields, and a count that doesn't match", () => {
    expect(decodeRecord(record("k", field("v", 0x05, ascii("x"))))).toBeNull();
    expect(decodeRecord(record("k", field("v", 0x00, ascii("x"))))).toBeNull();
    const good = record("k", field("v", 0x01, ascii("x")));
    const otherFormat = copyBytes(good);
    otherFormat[0] = 0x02;
    expect(decodeRecord(otherFormat)).toBeNull();
    expect(decodeRecord(record("K", field("v", 0x01, ascii("x"))))).toBeNull();
    expect(decodeRecord(record("k", field("V", 0x01, ascii("x"))))).toBeNull();
    expect(decodeRecord(record("k"))).toBeNull();
    const countTooHigh = copyBytes(good);
    countTooHigh[9] = 2;
    expect(decodeRecord(countTooHigh)).toBeNull();
  });

  it("refuses a length that points past the end, without reading there", () => {
    const huge = concatBytes(new Uint8Array([0x01]), u32be(0xffffffff), ascii("k"));
    expect(decodeRecord(huge)).toBeNull();
    const hugeCount = concatBytes(new Uint8Array([0x01]), u32be(1), ascii("k"), u32be(0xffffffff));
    expect(decodeRecord(hugeCount)).toBeNull();
  });

  it("refuses what isn't bytes or is over the size limit, without throwing", () => {
    for (const junk of [null, undefined, "01", 1, {}, [1], new Uint8Array(0), new Uint8Array(MAX_RECORD_BYTES + 1)]) expect(decodeRecord(junk)).toBeNull();
  });

  it("accepts only what encodeRecord would write: 2000 changed copies either fail or encode back to themselves", () => {
    const bytes = encodeRecord(job);
    for (let i = 0; i < 2000; i++) {
      const changed = copyBytes(bytes);
      const at = Math.floor(Math.random() * changed.length);
      changed[at] = Math.floor(Math.random() * 256);
      const decoded = decodeRecord(changed);
      if (decoded !== null) expect(toHex(encodeRecord(decoded))).toBe(toHex(changed));
    }
  });
});
