// A struct of packed bytes and their length, `{ length: u16, words: [field; N] }`, as the listings
// and requests programs take and store it: a listing's or a request's body, a request's answer
// key, an answer's sealed reply. To those programs the bytes are opaque: they check the length
// against the bounds and nothing else. So the input builder refuses anything outside the bounds
// before a call is made, and the decoder refuses, on every read, anything `packBytes` could not
// have made (a length outside the bounds, a field of 2^248 or more, bits past the length, a
// non-zero field after the last chunk).

import { type Result, fail, ok } from "../result";
import { packBytes, unpackBytes } from "../packing";
import type { AleoValue } from "../value";
import { exactStruct, fieldsIn, smallIn, structInput } from "./binding";

/** The size of one such struct: its fields, and the least and most bytes the program accepts. */
export type PackedSize = { readonly fields: number; readonly min: number; readonly max: number };

/** The two members, in the order the programs declare them. */
export const PACKED_MEMBERS = ["length", "words"] as const;

/** The struct as an input literal: `{ length: 9u16, words: [..] }`. Refuses bytes outside the bounds. */
export function packedInput(bytes: Uint8Array, size: PackedSize): Result<string, "too_short" | "too_long" | "bad_bytes"> {
  if (!(bytes instanceof Uint8Array)) return fail("bad_bytes");
  if (bytes.length < size.min) return fail("too_short");
  if (bytes.length > size.max) return fail("too_long");
  const packed = packBytes(bytes, size.fields);
  if (!packed.ok) return fail(packed.reason === "too_long" ? "too_long" : "bad_bytes");
  return ok(
    structInput([
      ["length", { type: "u16", value: BigInt(packed.value.length) }],
      ["words", packed.value.fields],
    ]),
  );
}

/** The bytes a stored struct holds, strictly: both members and nothing else, the length in bounds, the packing exact. */
export function decodePacked(value: AleoValue, size: PackedSize): Result<Uint8Array<ArrayBuffer>, string> {
  const s = exactStruct(value, PACKED_MEMBERS);
  if (!s.ok) return s;
  const length = smallIn(s.value.length, "u16");
  const words = fieldsIn(s.value.words, size.fields);
  if (length === null || words === null) return fail("wrong_type");
  if (length < size.min || length > size.max) return fail("bad_length");
  const bytes = unpackBytes(words, length);
  return bytes.ok ? bytes : fail("bad_packing");
}
