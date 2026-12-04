// Reading typed pieces out of a parsed value: a struct's member, a field, a u32, an array of fields.
// Each answers a Result, so a value of the wrong shape is a failure the caller sees, never a throw.

import type { IntegerType, NumberType } from "./literal";
import { type Result, fail, ok } from "./result";
import type { AleoValue } from "./value";

export type ShapeFailure = "wrong_shape";

/** The member called `name` of a struct. */
export function member(value: AleoValue, name: string): Result<AleoValue, ShapeFailure> {
  if (value.kind !== "struct") return fail("wrong_shape");
  const found = value.members.find(([n]) => n === name);
  return found ? ok(found[1]) : fail("wrong_shape");
}

/** The number in a literal of exactly the given type (`12u32` read as u32 gives 12n; read as u64 it fails). */
export function numberOf(value: AleoValue, type: NumberType): Result<bigint, ShapeFailure> {
  if (value.kind !== "literal" || value.literal.type !== type || typeof value.literal.value !== "bigint") return fail("wrong_shape");
  return ok(value.literal.value);
}

/** An integer literal as a JavaScript number, for types up to 53 bits wide (u8, u16, u32, i8, i16, i32). */
export function smallIntegerOf(value: AleoValue, type: Extract<IntegerType, "u8" | "u16" | "u32" | "i8" | "i16" | "i32">): Result<number, ShapeFailure> {
  const n = numberOf(value, type);
  return n.ok ? ok(Number(n.value)) : n;
}

export function boolOf(value: AleoValue): Result<boolean, ShapeFailure> {
  if (value.kind !== "literal" || value.literal.type !== "bool") return fail("wrong_shape");
  return ok(value.literal.value);
}

export function addressOf(value: AleoValue): Result<string, ShapeFailure> {
  if (value.kind !== "literal" || value.literal.type !== "address") return fail("wrong_shape");
  return ok(value.literal.value);
}

/** Every element of an array of literals of one number type, in order. */
export function numbersOf(value: AleoValue, type: NumberType): Result<bigint[], ShapeFailure> {
  if (value.kind !== "array") return fail("wrong_shape");
  const out: bigint[] = [];
  for (const item of value.items) {
    const n = numberOf(item, type);
    if (!n.ok) return n;
    out.push(n.value);
  }
  return ok(out);
}
