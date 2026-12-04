import { describe, expect, it } from "vitest";
import { isAddress, isTransactionId } from "./address";
import { bech32mChecksum, bech32mDecode, bech32mEncode } from "./bech32m";
import { EDWARDS_D, SQRT_MINUS_ONE, isSubgroupX, powMod, sqrtMod } from "./curve";
import { FIELD_MODULUS, SCALAR_MODULUS } from "./field";
import { type Literal, formatLiteral, numberLiteral, parseLiteral, rangeOf } from "./literal";
import { seeded, seededBytes } from "./test_support";
import { type AleoValue, MAX_VALUE_DEPTH, formatValue, parseValue } from "./value";
import { addressOf, boolOf, member, numberOf, numbersOf, smallIntegerOf } from "./value_read";

// The public address of the network's own credits program, read from the explorer.
const CREDITS_PROGRAM_ADDRESS = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

const lit = (text: string): Literal => {
  const r = parseLiteral(text);
  if (!r.ok) throw new Error(`${text}: ${r.reason}`);
  return r.value;
};
const parsed = (text: string): AleoValue => {
  const r = parseValue(text);
  if (!r.ok) throw new Error(`${text}: ${r.reason}`);
  return r.value;
};

describe("literals", () => {
  it("read each type", () => {
    expect(lit("0u8")).toEqual({ type: "u8", value: 0n });
    expect(lit("255u8")).toEqual({ type: "u8", value: 255n });
    expect(lit("65535u16")).toEqual({ type: "u16", value: 65535n });
    expect(lit("4294967295u32")).toEqual({ type: "u32", value: 4294967295n });
    expect(lit("18446744073709551615u64")).toEqual({ type: "u64", value: 18446744073709551615n });
    expect(lit("340282366920938463463374607431768211455u128")).toEqual({ type: "u128", value: (1n << 128n) - 1n });
    expect(lit("-128i8")).toEqual({ type: "i8", value: -128n });
    expect(lit("127i8")).toEqual({ type: "i8", value: 127n });
    expect(lit("-170141183460469231731687303715884105728i128")).toEqual({ type: "i128", value: -(1n << 127n) });
    expect(lit("7field")).toEqual({ type: "field", value: 7n });
    expect(lit(`${FIELD_MODULUS - 1n}field`)).toEqual({ type: "field", value: FIELD_MODULUS - 1n });
    expect(lit(`${SCALAR_MODULUS - 1n}scalar`)).toEqual({ type: "scalar", value: SCALAR_MODULUS - 1n });
    expect(lit("3group")).toEqual({ type: "group", value: 3n });
    expect(lit("true")).toEqual({ type: "bool", value: true });
    expect(lit("false")).toEqual({ type: "bool", value: false });
    expect(lit(CREDITS_PROGRAM_ADDRESS)).toEqual({ type: "address", value: CREDITS_PROGRAM_ADDRESS });
  });

  it("keep numbers past 2^53 exact", () => {
    const big = "9007199254740993u64"; // 2^53 + 1, which a JavaScript number cannot hold
    expect(lit(big).value).toBe(9007199254740993n);
    expect(formatLiteral(lit(big))).toEqual({ ok: true, value: big });
  });

  it("round trip at every type's limits", () => {
    for (const type of ["u8", "u16", "u32", "u64", "u128", "i8", "i16", "i32", "i64", "i128", "field", "group", "scalar"] as const) {
      const { min, max } = rangeOf(type);
      for (const v of [min, max, 0n, 1n]) {
        const text = formatLiteral({ type, value: v });
        expect(text.ok, `${v}${type}`).toBe(true);
        if (text.ok) expect(parseLiteral(text.value)).toEqual({ ok: true, value: { type, value: v } });
      }
      expect(formatLiteral({ type, value: max + 1n })).toEqual({ ok: false, reason: "out_of_range" });
      expect(formatLiteral({ type, value: min - 1n })).toEqual({ ok: false, reason: "out_of_range" });
    }
  });

  const malformed: [string, string][] = [
    ["", "not_a_literal"],
    ["12", "not_a_literal"],
    ["u8", "not_a_literal"],
    ["12u9", "not_a_literal"],
    ["12U8", "not_a_literal"],
    ["012u8", "not_a_literal"],
    ["00u8", "not_a_literal"],
    ["1_000u32", "not_a_literal"],
    ["+1u8", "not_a_literal"],
    ["-1u8", "not_a_literal"],
    ["-0i8", "not_a_literal"],
    ["-1field", "not_a_literal"],
    ["1.5u8", "not_a_literal"],
    [" 1u8", "not_a_literal"],
    ["1u8 ", "not_a_literal"],
    ["0x10u8", "not_a_literal"],
    ["True", "not_a_literal"],
    ["1e3u32", "not_a_literal"],
    ["256u8", "out_of_range"],
    ["128i8", "out_of_range"],
    ["-129i8", "out_of_range"],
    [`${1n << 128n}u128`, "out_of_range"],
    [`${FIELD_MODULUS}field`, "out_of_range"],
    [`${SCALAR_MODULUS}scalar`, "out_of_range"],
    ["aleo1", "bad_address"],
    [CREDITS_PROGRAM_ADDRESS.toUpperCase(), "not_a_literal"],
    [`${"1".repeat(101)}u8`, "not_a_literal"],
  ];
  for (const [text, reason] of malformed) {
    it(`refuse ${JSON.stringify(text.length > 30 ? `${text.slice(0, 27)}...` : text)}`, () => {
      expect(parseLiteral(text)).toEqual({ ok: false, reason });
    });
  }

  it("refuse a value of the wrong JavaScript type when formatting", () => {
    expect(formatLiteral({ type: "u8", value: 1 as unknown as bigint })).toEqual({ ok: false, reason: "not_a_literal" });
    expect(formatLiteral({ type: "u7" as "u8", value: 1n })).toEqual({ ok: false, reason: "not_a_literal" });
    expect(formatLiteral({ type: "bool", value: "yes" as unknown as boolean })).toEqual({ ok: false, reason: "not_a_literal" });
    expect(formatLiteral({ type: "address", value: "aleo1x" })).toEqual({ ok: false, reason: "bad_address" });
  });

  it("build inputs with numberLiteral", () => {
    expect(numberLiteral("u32", 12)).toBe("12u32");
    expect(numberLiteral("u8", 256)).toBeNull();
    expect(numberLiteral("u64", 2 ** 60)).toBeNull(); // past 2^53: pass a bigint instead
    expect(numberLiteral("u64", 2n ** 60n)).toBe(`${2n ** 60n}u64`);
  });
});

describe("the moduli", () => {
  // The 64-bit limbs, least significant first, as snarkVM writes them in
  // curves/src/bls12_377/fr.rs and curves/src/edwards_bls12/fr.rs (README cites the commit).
  const fromLimbs = (limbs: bigint[]) => limbs.reduceRight((n, limb) => (n << 64n) | limb, 0n);
  it("match snarkVM's limbs", () => {
    expect(fromLimbs([725501752471715841n, 6461107452199829505n, 6968279316240510977n, 1345280370688173398n])).toBe(FIELD_MODULUS);
    expect(fromLimbs([13356249993388743167n, 5950279507993463550n, 10965441865914903552n, 336320092672043349n])).toBe(SCALAR_MODULUS);
    expect(FIELD_MODULUS.toString(2)).toHaveLength(253);
    expect(SCALAR_MODULUS.toString(2)).toHaveLength(251);
  });
});

describe("addresses", () => {
  it("accept a real one", () => {
    expect(isAddress(CREDITS_PROGRAM_ADDRESS)).toBe(true);
  });

  it("refuse every single flipped character", () => {
    for (let i = 5; i < CREDITS_PROGRAM_ADDRESS.length; i++) {
      const c = CREDITS_PROGRAM_ADDRESS[i]!;
      const other = CHARSET[(CHARSET.indexOf(c) + 1) % 32]!;
      const flipped = CREDITS_PROGRAM_ADDRESS.slice(0, i) + other + CREDITS_PROGRAM_ADDRESS.slice(i + 1);
      expect(isAddress(flipped), `position ${i}`).toBe(false);
    }
  });

  it("refuse two characters swapped, a wrong prefix, the wrong length, upper case and characters outside the set", () => {
    const a = CREDITS_PROGRAM_ADDRESS;
    expect(isAddress(a.slice(0, 10) + a[11] + a[10] + a.slice(12))).toBe(false);
    expect(isAddress(`aleo2${a.slice(5)}`)).toBe(false);
    expect(isAddress(`alex1${a.slice(5)}`)).toBe(false);
    expect(isAddress(a.slice(0, -1))).toBe(false);
    expect(isAddress(`${a}q`)).toBe(false);
    expect(isAddress(a.toUpperCase())).toBe(false);
    expect(isAddress(`${a.slice(0, 20)}b${a.slice(21)}`)).toBe(false); // "b" is not in the set
    expect(isAddress(`${a.slice(0, 20)}1${a.slice(21)}`)).toBe(false);
    expect(isAddress(12)).toBe(false);
  });

  it("refuse a valid checksum over bytes that are not a field value, or with padding bits set", () => {
    const tooBig = new Uint8Array(32).fill(0xff);
    expect(isAddress(bech32mEncode("aleo", tooBig))).toBe(false);
    const zero = bech32mEncode("aleo", new Uint8Array(32));
    expect(isAddress(zero)).toBe(true);
    // The last data character carries 1 bit of data and 4 bits of padding; set a padding bit
    // and give the string a correct checksum, so only the padding check can refuse it.
    const data = [...zero.slice(5, 5 + 52)].map((c) => CHARSET.indexOf(c));
    data[51] = data[51]! | 1;
    const padded = `aleo1${[...data, ...bech32mChecksum("aleo", data)].map((v) => CHARSET[v]).join("")}`;
    expect(bech32mDecode(padded, "aleo", 32)).toBeNull();
  });

  // Which small x coordinates the network's own address parser accepts, recorded by running it
  // (snarkVM's Address::from_str, through its WebAssembly build) over x = 0 to 39.
  const NETWORK_ACCEPTS = [0, 2, 18, 26, 30, 33, 34, 36];
  const addressOfX = (x: bigint) => {
    const bytes = new Uint8Array(32);
    let r = x;
    for (let i = 0; i < 32; i++, r >>= 8n) bytes[i] = Number(r & 0xffn);
    return bech32mEncode("aleo", bytes);
  };

  it("accept exactly the x coordinates the network's own parser accepts", () => {
    for (let x = 0; x < 40; x++) expect(isAddress(addressOfX(BigInt(x))), `x = ${x}`).toBe(NETWORK_ACCEPTS.includes(x));
    // The curve's generator is in the subgroup.
    expect(isAddress(addressOfX(1540945439182663264862696551825005342995406165131907382295858612069623286213n))).toBe(true);
  });

  it("refuse a checksummed x that is on the curve but outside the subgroup, and one that is on no point", () => {
    const rejected = Array.from({ length: 40 }, (_, x) => BigInt(x)).filter((x) => !NETWORK_ACCEPTS.includes(Number(x)));
    const onCurve = (x: bigint) => {
      const x2 = (x * x) % FIELD_MODULUS;
      const den = (EDWARDS_D * x2 - 1n + FIELD_MODULUS) % FIELD_MODULUS;
      return sqrtMod(((FIELD_MODULUS - x2 - 1n) * powMod(den, FIELD_MODULUS - 2n)) % FIELD_MODULUS) !== null;
    };
    const outsideSubgroup = rejected.filter(onCurve);
    const offCurve = rejected.filter((x) => !onCurve(x));
    expect(outsideSubgroup.length).toBeGreaterThan(0);
    expect(offCurve.length).toBeGreaterThan(0);
    for (const x of [...outsideSubgroup, ...offCurve]) expect(isSubgroupX(x)).toBe(false);
    // i is on the curve with y = 0, a point of order 4.
    expect((SQRT_MINUS_ONE * SQRT_MINUS_ONE) % FIELD_MODULUS).toBe(FIELD_MODULUS - 1n);
    expect(isSubgroupX(SQRT_MINUS_ONE)).toBe(false);
  });

  it("a square root found is a square root", () => {
    const random = seeded(11);
    for (let i = 0; i < 50; i++) {
      const a = BigInt(Math.floor(random() * 2 ** 31)) ** 7n % FIELD_MODULUS;
      const r = sqrtMod(a);
      if (r !== null) expect((r * r) % FIELD_MODULUS).toBe(a);
      else expect(powMod(a, (FIELD_MODULUS - 1n) / 2n)).toBe(FIELD_MODULUS - 1n);
    }
  });

  it("round trip random bytes through bech32m", () => {
    const random = seeded(7);
    for (let i = 0; i < 200; i++) {
      const bytes = seededBytes(random, 32);
      expect(bech32mDecode(bech32mEncode("aleo", bytes), "aleo", 32)).toEqual(bytes);
    }
  });

  it("check transaction ids the same way", () => {
    const id = bech32mEncode("at", new Uint8Array(32).fill(1));
    expect(isTransactionId(id)).toBe(true);
    expect(isTransactionId(id.replace(/^at1/, "aleo1"))).toBe(false);
    expect(isTransactionId(`${id.slice(0, -1)}${id.endsWith("q") ? "p" : "q"}`)).toBe(false);
  });
});

describe("values", () => {
  it("read a struct as the explorer writes it", () => {
    const text = "{\n  owner_name: 6513249field,\n  posted_height: 20614010u32,\n  open: true,\n  pay_max: 4500u64\n}";
    const v = parsed(text);
    expect(v.kind).toBe("struct");
    expect(member(v, "posted_height")).toEqual({ ok: true, value: { kind: "literal", literal: { type: "u32", value: 20614010n } } });
    const height = member(v, "posted_height");
    expect(height.ok && smallIntegerOf(height.value, "u32")).toEqual({ ok: true, value: 20614010 });
    const open = member(v, "open");
    expect(open.ok && boolOf(open.value)).toEqual({ ok: true, value: true });
    expect(member(v, "nothing")).toEqual({ ok: false, reason: "wrong_shape" });
  });

  it("read an array of fields", () => {
    const v = parsed("{\n  words: [\n    1field,\n    2field,\n    0field\n  ]\n}");
    const words = member(v, "words");
    expect(words.ok && numbersOf(words.value, "field")).toEqual({ ok: true, value: [1n, 2n, 0n] });
    expect(words.ok && numbersOf(words.value, "u8")).toEqual({ ok: false, reason: "wrong_shape" });
  });

  it("read a record's plaintext with visibility on each literal", () => {
    const text = `{\n  owner: ${CREDITS_PROGRAM_ADDRESS}.private,\n  amount: 100u64.private,\n  inner: { a: [1u8.private, 2u8.private] },\n  _nonce: 5group.public,\n  _version: 1u8.public\n}`;
    const v = parsed(text);
    const owner = member(v, "owner");
    expect(owner.ok && owner.value).toEqual({ kind: "literal", literal: { type: "address", value: CREDITS_PROGRAM_ADDRESS }, visibility: "private" });
    expect(owner.ok && addressOf(owner.value)).toEqual({ ok: true, value: CREDITS_PROGRAM_ADDRESS });
    const amount = member(v, "amount");
    expect(amount.ok && numberOf(amount.value, "u64")).toEqual({ ok: true, value: 100n });
    expect(amount.ok && numberOf(amount.value, "u32")).toEqual({ ok: false, reason: "wrong_shape" });
    expect(parseValue(formatValue(v).ok ? (formatValue(v) as { value: string }).value : "")).toEqual({ ok: true, value: v });
  });

  it("round trip through the one-line form", () => {
    const samples = [
      "1u8",
      "[1u8, 2u8, 3u8]",
      "{ a: 1u8, b: [true, false], c: { d: -5i16 } }",
      `{ owner: ${CREDITS_PROGRAM_ADDRESS}.private, n: 3u32.constant }`,
      "[[1field, 2field], [3field, 4field]]",
    ];
    for (const s of samples) {
      const v = parsed(s);
      const out = formatValue(v);
      expect(out).toEqual({ ok: true, value: s });
      expect(parseValue(s.replace(/ /g, "\n  "))).toEqual({ ok: true, value: v });
    }
  });

  it("round trip random values", () => {
    const random = seeded(11);
    const leaf = (): AleoValue => {
      const pick = Math.floor(random() * 4);
      if (pick === 0) return { kind: "literal", literal: { type: "u64", value: BigInt(Math.floor(random() * 2 ** 32)) * 2n ** 30n } };
      if (pick === 1) return { kind: "literal", literal: { type: "field", value: BigInt(Math.floor(random() * 2 ** 40)) ** 5n % FIELD_MODULUS } };
      if (pick === 2) return { kind: "literal", literal: { type: "bool", value: random() < 0.5 } };
      return { kind: "literal", literal: { type: "i32", value: BigInt(Math.floor(random() * 2 ** 31)) - 2n ** 30n }, visibility: "private" };
    };
    const make = (depth: number): AleoValue => {
      if (depth > 3 || random() < 0.4) return leaf();
      const n = 1 + Math.floor(random() * 4);
      if (random() < 0.5) return { kind: "array", items: Array.from({ length: n }, () => make(depth + 1)) };
      return { kind: "struct", members: Array.from({ length: n }, (_, i) => [`m${i}`, make(depth + 1)] as const) };
    };
    for (let i = 0; i < 300; i++) {
      const v = make(0);
      const text = formatValue(v);
      expect(text.ok).toBe(true);
      if (text.ok) expect(parseValue(text.value)).toEqual({ ok: true, value: v });
    }
  });

  const bad: [string, string][] = [
    ["", "malformed"],
    ["[]", "malformed"],
    ["{}", "malformed"],
    ["[1u8,]", "malformed"],
    ["[1u8 2u8]", "malformed"],
    ["{ a: 1u8, }", "malformed"],
    ["{ a 1u8 }", "malformed"],
    ["{ a: 1u8 b: 2u8 }", "malformed"],
    ["{ 1a: 1u8 }", "malformed"],
    ["{ a: 1u8, a: 2u8 }", "duplicate_member"],
    ["[1u8", "malformed"],
    ["1u8]", "malformed"],
    ["1u8 2u8", "malformed"],
    ["1u8.secret", "malformed"],
    ["1u8.private.public", "not_a_literal"],
    ["\"1u8\"", "malformed"],
    ["[1u9]", "not_a_literal"],
    ["[256u8]", "out_of_range"],
    ["{ a: aleo1xyz }", "bad_address"],
  ];
  for (const [text, reason] of bad) {
    it(`refuse ${JSON.stringify(text)}`, () => {
      expect(parseValue(text)).toEqual({ ok: false, reason });
    });
  }

  it("refuse nesting past Aleo's depth, and accept it up to there", () => {
    const deep = (n: number) => `${"[".repeat(n)}1u8${"]".repeat(n)}`;
    expect(parseValue(deep(MAX_VALUE_DEPTH - 1)).ok).toBe(true);
    expect(parseValue(deep(MAX_VALUE_DEPTH))).toEqual({ ok: false, reason: "too_deep" });
    expect(parseValue(deep(10_000))).toEqual({ ok: false, reason: "too_deep" });
  });

  it("refuse an array longer than 2048 and a struct with more than 32 members", () => {
    expect(parseValue(`[${Array(2048).fill("1u8").join(", ")}]`).ok).toBe(true);
    expect(parseValue(`[${Array(2049).fill("1u8").join(", ")}]`)).toEqual({ ok: false, reason: "too_large" });
    const members = (n: number) => `{ ${Array.from({ length: n }, (_, i) => `m${i}: 1u8`).join(", ")} }`;
    expect(parseValue(members(32)).ok).toBe(true);
    expect(parseValue(members(33))).toEqual({ ok: false, reason: "too_large" });
  });

  it("refuse to format what Aleo cannot hold", () => {
    expect(formatValue({ kind: "array", items: [] })).toEqual({ ok: false, reason: "malformed" });
    expect(formatValue({ kind: "struct", members: [] })).toEqual({ ok: false, reason: "malformed" });
    const one: AleoValue = { kind: "literal", literal: { type: "u8", value: 1n } };
    expect(formatValue({ kind: "struct", members: [["a", one], ["a", one]] })).toEqual({ ok: false, reason: "duplicate_member" });
    expect(formatValue({ kind: "struct", members: [["bad name", one]] })).toEqual({ ok: false, reason: "malformed" });
    expect(formatValue({ kind: "literal", literal: { type: "u8", value: 300n } })).toEqual({ ok: false, reason: "out_of_range" });
    expect(formatValue({ kind: "literal", literal: { type: "u8", value: 1n }, visibility: "secret" as "private" })).toEqual({ ok: false, reason: "malformed" });
  });

  it("never throws on text it was not meant for", () => {
    const random = seeded(3);
    const alphabet = "[]{},: .0123456789uifeldtrsaxpvbgc_\n";
    for (let i = 0; i < 2000; i++) {
      const text = Array.from({ length: Math.floor(random() * 40) }, () => alphabet[Math.floor(random() * alphabet.length)]).join("");
      const r = parseValue(text);
      if (r.ok) expect(parseValue((formatValue(r.value) as { value: string }).value)).toEqual(r);
    }
  });
});
