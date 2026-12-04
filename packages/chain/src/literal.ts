// Aleo literals in the text form the explorer returns and the wallet takes: `12u32`, `7field`,
// `true`, `aleo1...`.
//
// Strict on purpose. A number is written in its canonical form only: decimal digits, no leading
// zero (except `0` itself), no underscore, no plus sign, a minus sign only on a signed integer
// and never on zero. Each value is checked against its type's range. So `parseLiteral` and
// `formatLiteral` are exact inverses: one value has one text.

import { isAddress } from "./address";
import { FIELD_MODULUS, SCALAR_MODULUS } from "./field";
import { type Result, fail, ok } from "./result";

export const UNSIGNED_TYPES = ["u8", "u16", "u32", "u64", "u128"] as const;
export const SIGNED_TYPES = ["i8", "i16", "i32", "i64", "i128"] as const;
export type UnsignedType = (typeof UNSIGNED_TYPES)[number];
export type SignedType = (typeof SIGNED_TYPES)[number];
export type IntegerType = UnsignedType | SignedType;
export type NumberType = IntegerType | "field" | "group" | "scalar";
export type LiteralType = NumberType | "bool" | "address";

/** One literal. Every number is a bigint, whatever its width. */
export type Literal =
  | { readonly type: NumberType; readonly value: bigint }
  | { readonly type: "bool"; readonly value: boolean }
  | { readonly type: "address"; readonly value: string };

export type LiteralFailure = "not_a_literal" | "out_of_range" | "bad_address";

const BITS: Readonly<Record<IntegerType, bigint>> = {
  u8: 8n, u16: 16n, u32: 32n, u64: 64n, u128: 128n,
  i8: 8n, i16: 16n, i32: 32n, i64: 64n, i128: 128n,
};

const isUnsigned = (t: string): t is UnsignedType => (UNSIGNED_TYPES as readonly string[]).includes(t);
const isSigned = (t: string): t is SignedType => (SIGNED_TYPES as readonly string[]).includes(t);

/** The smallest and largest value of a number type. */
export function rangeOf(type: NumberType): { readonly min: bigint; readonly max: bigint } {
  if (type === "field" || type === "group") return { min: 0n, max: FIELD_MODULUS - 1n };
  if (type === "scalar") return { min: 0n, max: SCALAR_MODULUS - 1n };
  const bits = BITS[type];
  if (isUnsigned(type)) return { min: 0n, max: (1n << bits) - 1n };
  return { min: -(1n << (bits - 1n)), max: (1n << (bits - 1n)) - 1n };
}

const NUMBER = /^(-?)(0|[1-9][0-9]*)(u8|u16|u32|u64|u128|i8|i16|i32|i64|i128|field|group|scalar)$/;
/** Longer than any canonical literal (an address is 63 characters, a u128 or field under 90). */
const MAX_LITERAL_CHARS = 100;

/** A literal from its text. */
export function parseLiteral(text: string): Result<Literal, LiteralFailure> {
  if (typeof text !== "string" || text.length === 0 || text.length > MAX_LITERAL_CHARS) return fail("not_a_literal");
  if (text === "true") return ok({ type: "bool", value: true });
  if (text === "false") return ok({ type: "bool", value: false });
  if (text.startsWith("aleo1")) return isAddress(text) ? ok({ type: "address", value: text }) : fail("bad_address");
  const m = NUMBER.exec(text);
  if (!m) return fail("not_a_literal");
  const type = m[3] as NumberType;
  const negative = m[1] === "-";
  if (negative && (!isSigned(type) || m[2] === "0")) return fail("not_a_literal");
  const value = negative ? -BigInt(m[2]!) : BigInt(m[2]!);
  const { min, max } = rangeOf(type);
  if (value < min || value > max) return fail("out_of_range");
  return ok({ type, value });
}

/** A literal's text, after checking it is in range. */
export function formatLiteral(literal: Literal): Result<string, LiteralFailure> {
  switch (literal.type) {
    case "bool":
      return typeof literal.value === "boolean" ? ok(String(literal.value)) : fail("not_a_literal");
    case "address":
      return isAddress(literal.value) ? ok(literal.value) : fail("bad_address");
    default: {
      const type: string = literal.type;
      if (typeof literal.value !== "bigint" || !(isUnsigned(type) || isSigned(type) || type === "field" || type === "group" || type === "scalar")) {
        return fail("not_a_literal");
      }
      const { min, max } = rangeOf(literal.type);
      if (literal.value < min || literal.value > max) return fail("out_of_range");
      return ok(`${literal.value}${literal.type}`);
    }
  }
}

/** A number literal's text from a type and a value; null when out of range. A convenience for building inputs. */
export function numberLiteral(type: NumberType, value: bigint | number): string | null {
  if (typeof value === "number" && !Number.isSafeInteger(value)) return null;
  const r = formatLiteral({ type, value: BigInt(value) });
  return r.ok ? r.value : null;
}

/** True for a literal type this package reads and writes. */
export const isLiteralType = (t: string): t is LiteralType =>
  isUnsigned(t) || isSigned(t) || t === "field" || t === "group" || t === "scalar" || t === "bool" || t === "address";
