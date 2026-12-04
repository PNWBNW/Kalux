import { generateKeyPair } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import { CHUNK_LIMIT, FIELD_MODULUS } from "./field";
import { fieldsToLookupId, lookupIdToFields, lookupIdToU128s, u128sToLookupId } from "./lookup_id";
import { MAX_NAME_LENGTH, MIN_NAME_LENGTH, fieldToName, isValidName, nameProblem, nameToField } from "./name";
import { MAX_PACKED_BYTES, MAX_PACKED_FIELDS, fieldsFor, packBytes, unpackBytes } from "./packing";
import { fieldsToPublicKey, publicKeyToFields } from "./public_key";
import { seeded, seededBytes } from "./test_support";

const bytes = (...values: number[]) => new Uint8Array(values);
const range = (n: number) => Uint8Array.from({ length: n }, (_, i) => i);
const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const le = (b: Uint8Array) => [...b].reverse().reduce((n, x) => (n << 8n) | BigInt(x), 0n);

describe("names", () => {
  it("the worked examples in the README", () => {
    expect(nameToField("abc")).toEqual({ ok: true, value: 6513249n });
    expect(nameToField("kalux")).toEqual({ ok: true, value: 517366112619n });
    expect(nameToField("a-1")).toEqual({ ok: true, value: 3222881n });
    expect(fieldToName(6513249n)).toEqual({ ok: true, value: "abc" });
    expect(fieldToName(0x78756c616bn)).toEqual({ ok: true, value: "kalux" });
  });

  it("the boundaries: 3 and 31 characters, and one either side", () => {
    expect(MIN_NAME_LENGTH).toBe(3);
    expect(MAX_NAME_LENGTH).toBe(31);
    const longest = "z".repeat(31);
    const field = nameToField(longest);
    expect(field).toEqual({ ok: true, value: 216400656969249017182531558992952278769897949283213063921780411289298434682n });
    expect(field.ok && field.value < CHUNK_LIMIT && field.value < FIELD_MODULUS).toBe(true);
    expect(field.ok && fieldToName(field.value)).toEqual({ ok: true, value: longest });
    expect(nameToField("ab")).toEqual({ ok: false, reason: "too_short" });
    expect(nameToField("z".repeat(32))).toEqual({ ok: false, reason: "too_long" });
    expect(nameToField("a0z")).toMatchObject({ ok: true });
    expect(nameToField("000")).toMatchObject({ ok: true });
  });

  const invalid: [string, string][] = [
    ["Abc", "bad_character"],
    ["abC", "bad_character"],
    ["a_b", "bad_character"],
    ["a.b", "bad_character"],
    ["a b", "bad_character"],
    ["ab ", "bad_character"],
    [" ab", "bad_character"],
    ["abé", "bad_character"],
    ["ab\u0000", "bad_character"],
    ["a😀b", "bad_character"],
    ["-ab", "bad_hyphen"],
    ["ab-", "bad_hyphen"],
    ["a--b", "bad_hyphen"],
    ["---", "bad_hyphen"],
    ["", "too_short"],
    ["a", "too_short"],
    ["a-", "too_short"],
  ];
  for (const [name, reason] of invalid) {
    it(`refuse ${JSON.stringify(name)} (${reason})`, () => {
      expect(nameProblem(name)).toBe(reason);
      expect(isValidName(name)).toBe(false);
      expect(nameToField(name)).toEqual({ ok: false, reason });
    });
  }

  it("refuse what is not a string, without changing case or trimming", () => {
    expect(nameProblem(12)).toBe("not_a_name");
    expect(nameProblem(null)).toBe("not_a_name");
    expect(nameToField("ABC")).toEqual({ ok: false, reason: "bad_character" });
  });

  it("refuse every field that does not decode to a valid name", () => {
    const cases: [bigint, string][] = [
      [0n, "not_a_name"],
      [-1n, "not_a_name"],
      [CHUNK_LIMIT, "not_a_name"],
      [FIELD_MODULUS - 1n, "not_a_name"],
      [le(ascii("ab")), "too_short"],
      [le(ascii("ABC")), "bad_character"],
      [le(ascii("a b")), "bad_character"],
      [le(ascii("-ab")), "bad_hyphen"],
      [le(ascii("a--b")), "bad_hyphen"],
      [le(bytes(0x61, 0x00, 0x62)), "bad_character"], // a zero byte inside
      [le(bytes(0x61, 0x62, 0x63, 0xff)), "bad_character"],
    ];
    for (const [field, reason] of cases) expect(fieldToName(field), String(field)).toEqual({ ok: false, reason });
    expect(fieldToName(12 as unknown as bigint)).toEqual({ ok: false, reason: "not_a_name" });
  });

  it("decode is the exact inverse of encode, for random valid names", () => {
    const random = seeded(21);
    const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    const seen = new Map<bigint, string>();
    for (let i = 0; i < 2000; i++) {
      const length = MIN_NAME_LENGTH + Math.floor(random() * (MAX_NAME_LENGTH - MIN_NAME_LENGTH + 1));
      let name = "";
      for (let j = 0; j < length; j++) {
        const hyphen = j > 0 && j < length - 1 && name[j - 1] !== "-" && random() < 0.1;
        name += hyphen ? "-" : chars[Math.floor(random() * chars.length)];
      }
      const field = nameToField(name);
      expect(field.ok, name).toBe(true);
      if (!field.ok) continue;
      expect(fieldToName(field.value)).toEqual({ ok: true, value: name });
      const other = seen.get(field.value);
      expect(other === undefined || other === name).toBe(true);
      seen.set(field.value, name);
    }
  });
});

describe("packed bytes", () => {
  it("the worked example in the README", () => {
    expect(packBytes(bytes(1, 2, 3), 2)).toEqual({ ok: true, value: { fields: [197121n, 0n], length: 3 } });
    expect(unpackBytes([197121n, 0n], 3)).toEqual({ ok: true, value: bytes(1, 2, 3) });
  });

  it("the boundaries: 0, 30, 31, 32 and 62 bytes", () => {
    expect(fieldsFor(0)).toBe(0);
    expect(fieldsFor(30)).toBe(1);
    expect(fieldsFor(31)).toBe(1);
    expect(fieldsFor(32)).toBe(2);
    expect(fieldsFor(62)).toBe(2);
    expect(fieldsFor(63)).toBe(3);
    for (const n of [0, 1, 30, 31, 32, 61, 62]) {
      const data = range(n).map((x) => x + 200);
      const packed = packBytes(data, 2);
      expect(packed.ok, `${n} bytes`).toBe(true);
      if (!packed.ok) continue;
      expect(packed.value.length).toBe(n);
      expect(packed.value.fields).toHaveLength(2);
      for (const f of packed.value.fields) expect(f < CHUNK_LIMIT).toBe(true);
      expect(unpackBytes(packed.value.fields, n)).toEqual({ ok: true, value: data });
    }
    expect(packBytes(range(31), 1).ok).toBe(true);
    expect(packBytes(range(32), 1)).toEqual({ ok: false, reason: "too_long" });
    expect(packBytes(range(63), 2)).toEqual({ ok: false, reason: "too_long" });
  });

  it("a full 31-byte chunk of 0xff is still below the field's modulus", () => {
    const packed = packBytes(new Uint8Array(31).fill(0xff), 1);
    expect(packed.ok && packed.value.fields[0]).toBe(CHUNK_LIMIT - 1n);
    expect(CHUNK_LIMIT - 1n < FIELD_MODULUS).toBe(true);
  });

  it("trailing zero bytes survive, because the length travels", () => {
    const data = bytes(9, 0, 0);
    const packed = packBytes(data, 1);
    expect(packed.ok && packed.value.fields).toEqual([9n]);
    expect(unpackBytes([9n], 3)).toEqual({ ok: true, value: data });
    expect(unpackBytes([9n], 1)).toEqual({ ok: true, value: bytes(9) });
  });

  it("refuse a length the array cannot hold or a u16 cannot carry", () => {
    expect(unpackBytes([1n], 32)).toEqual({ ok: false, reason: "bad_length" });
    expect(unpackBytes([1n], -1)).toEqual({ ok: false, reason: "bad_length" });
    expect(unpackBytes([1n], 1.5)).toEqual({ ok: false, reason: "bad_length" });
    expect(unpackBytes([], 0)).toEqual({ ok: false, reason: "bad_length" });
    expect(packBytes(new Uint8Array(MAX_PACKED_BYTES + 1), fieldsFor(MAX_PACKED_BYTES + 1))).toEqual({ ok: false, reason: "too_long" });
    expect(packBytes(new Uint8Array(1), 0)).toEqual({ ok: false, reason: "bad_size" });
    expect(MAX_PACKED_FIELDS).toBe(2115);
    expect(packBytes(new Uint8Array(1), MAX_PACKED_FIELDS).ok).toBe(true);
    expect(packBytes(new Uint8Array(1), MAX_PACKED_FIELDS + 1)).toEqual({ ok: false, reason: "bad_size" });
    expect(packBytes(new Uint8Array(1), 1e9)).toEqual({ ok: false, reason: "bad_size" });
  });

  it("refuse non-zero padding after the last chunk", () => {
    expect(unpackBytes([1n, 0n, 0n], 1).ok).toBe(true);
    expect(unpackBytes([1n, 0n, 1n], 1)).toEqual({ ok: false, reason: "nonzero_padding" });
    expect(unpackBytes([0n, 5n], 0)).toEqual({ ok: false, reason: "nonzero_padding" });
  });

  it("refuse bits beyond the length inside the last chunk", () => {
    expect(unpackBytes([0x0102n], 1)).toEqual({ ok: false, reason: "bytes_past_length" });
    expect(unpackBytes([0x0102n], 2)).toEqual({ ok: true, value: bytes(2, 1) });
  });

  it("refuse a field of 2^248 or more, or below zero", () => {
    expect(unpackBytes([CHUNK_LIMIT], 31)).toEqual({ ok: false, reason: "field_out_of_range" });
    expect(unpackBytes([FIELD_MODULUS - 1n], 31)).toEqual({ ok: false, reason: "field_out_of_range" });
    expect(unpackBytes([-1n], 1)).toEqual({ ok: false, reason: "field_out_of_range" });
    expect(unpackBytes([1 as unknown as bigint], 1)).toEqual({ ok: false, reason: "field_out_of_range" });
  });

  it("decode is the exact inverse of encode, and no two byte strings share an encoding (seeded)", () => {
    const random = seeded(99);
    const seen = new Map<string, string>();
    for (let i = 0; i < 1500; i++) {
      const n = Math.floor(random() * 100);
      // short strings of few distinct bytes, so that near-collisions (trailing zeros, equal prefixes) come up often
      const data = Uint8Array.from({ length: n }, () => (random() < 0.5 ? 0 : Math.floor(random() * 3)));
      const packed = packBytes(data, 4);
      expect(packed.ok).toBe(true);
      if (!packed.ok) continue;
      expect(unpackBytes(packed.value.fields, packed.value.length)).toEqual({ ok: true, value: data });
      const key = `${packed.value.fields.join(",")}|${packed.value.length}`;
      const hex = Buffer.from(data).toString("hex");
      const before = seen.get(key);
      expect(before === undefined || before === hex).toBe(true);
      seen.set(key, hex);
    }
    for (let i = 0; i < 300; i++) {
      const data = seededBytes(random, Math.floor(random() * 300));
      const count = fieldsFor(data.length) + Math.floor(random() * 3) || 1;
      const packed = packBytes(data, count);
      expect(packed.ok && unpackBytes(packed.value.fields, packed.value.length)).toEqual({ ok: true, value: data });
    }
  });

  it("encode is the exact inverse of decode: every accepted (fields, length) comes back unchanged", () => {
    const random = seeded(5);
    for (let i = 0; i < 1000; i++) {
      const fields = Array.from({ length: 3 }, () => (random() < 0.3 ? 0n : le(seededBytes(random, 1 + Math.floor(random() * 31)))));
      const length = Math.floor(random() * 94);
      const decoded = unpackBytes(fields, length);
      if (!decoded.ok) continue;
      expect(packBytes(decoded.value, 3)).toEqual({ ok: true, value: { fields, length } });
    }
  });
});

describe("public keys", () => {
  it("a real key round trips through two fields, 31 bytes then 2", async () => {
    const pair = await generateKeyPair("session");
    const key = pair.publicKey;
    const fields = publicKeyToFields(key);
    expect(fields.ok).toBe(true);
    if (!fields.ok) return;
    expect(fields.value[0]).toBe(le(key.subarray(0, 31)));
    expect(fields.value[1]).toBe(le(key.subarray(31, 33)));
    expect(fields.value[1] < 1n << 16n).toBe(true);
    expect(fieldsToPublicKey(fields.value)).toEqual({ ok: true, value: key });
  });

  it("refuse bytes that are not a point, and fields that do not hold one", async () => {
    const notAPoint = new Uint8Array(33).fill(0);
    notAPoint[0] = 0x05;
    expect(publicKeyToFields(notAPoint)).toEqual({ ok: false, reason: "not_a_point" });
    expect(publicKeyToFields(new Uint8Array(32))).toEqual({ ok: false, reason: "bad_size" });
    expect(fieldsToPublicKey([le(notAPoint.subarray(0, 31)), 0n])).toEqual({ ok: false, reason: "not_a_point" });
    expect(fieldsToPublicKey([1n, 1n << 16n])).toEqual({ ok: false, reason: "bytes_past_length" });
    expect(fieldsToPublicKey([1n])).toEqual({ ok: false, reason: "bad_length" });
    expect(fieldsToPublicKey([1n, 1n, 0n])).toEqual({ ok: false, reason: "bad_length" });
  });
});

describe("lookup ids", () => {
  const id = range(32);

  it("the worked example in the README, as two fields", () => {
    expect(lookupIdToFields(id)).toEqual({ ok: true, value: [53206320320083115796502214552783413060461247639578808291150702859268522240n, 31n] });
    expect(fieldsToLookupId([53206320320083115796502214552783413060461247639578808291150702859268522240n, 31n])).toEqual({ ok: true, value: id });
  });

  it("the worked example in the README, as two u128s", () => {
    expect(lookupIdToU128s(id)).toEqual({ ok: true, value: [20011376718272490338853433276725592320n, 41362427191743139026751447860679676176n] });
    expect(u128sToLookupId([20011376718272490338853433276725592320n, 41362427191743139026751447860679676176n])).toEqual({ ok: true, value: id });
  });

  it("refuse a second field over one byte, the wrong count, and the wrong size", () => {
    expect(fieldsToLookupId([0n, 256n])).toEqual({ ok: false, reason: "bytes_past_length" });
    expect(fieldsToLookupId([0n])).toEqual({ ok: false, reason: "bad_length" });
    expect(lookupIdToFields(range(31))).toEqual({ ok: false, reason: "bad_size" });
    expect(lookupIdToU128s(range(33))).toEqual({ ok: false, reason: "bad_size" });
    expect(u128sToLookupId([1n << 128n, 0n])).toEqual({ ok: false, reason: "field_out_of_range" });
    expect(u128sToLookupId([0n])).toEqual({ ok: false, reason: "bad_length" });
  });

  it("round trip random ids both ways (seeded)", () => {
    const random = seeded(8);
    for (let i = 0; i < 500; i++) {
      const b = seededBytes(random, 32);
      const f = lookupIdToFields(b);
      const u = lookupIdToU128s(b);
      expect(f.ok && fieldsToLookupId(f.value)).toEqual({ ok: true, value: b });
      expect(u.ok && u128sToLookupId(u.value)).toEqual({ ok: true, value: b });
    }
  });
});
