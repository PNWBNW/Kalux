// A name on chain is one field: the name's ASCII bytes read as a little-endian unsigned integer,
// the first character least significant. "abc" is 97 + 98 * 256 + 99 * 65536 = 6513249field.
//
// A name is 3 to 31 characters of a to z, 0 to 9 and the hyphen; it starts and ends with a letter
// or a digit, and has no two hyphens in a row. 31 bytes are 248 bits, so a name always fits a
// field. No character is a zero byte, so the field gives back exactly one name: the decoding is
// the exact inverse of the encoding, and any field that does not decode to a valid name is refused.
// Names are public by design: the name itself is the mapping key, with nothing hashed.

import { CHUNK_LIMIT, bigintToBytesLE, bytesToBigintLE } from "./field";
import { type Result, fail, ok } from "./result";

export const MIN_NAME_LENGTH = 3;
export const MAX_NAME_LENGTH = 31;

export type NameFailure = "too_short" | "too_long" | "bad_character" | "bad_hyphen" | "not_a_name";

const ALLOWED = /^[a-z0-9-]*$/;

/** Why `name` is not a valid name, or null when it is one. */
export function nameProblem(name: unknown): NameFailure | null {
  if (typeof name !== "string") return "not_a_name";
  if (!ALLOWED.test(name)) return "bad_character";
  if (name.length < MIN_NAME_LENGTH) return "too_short";
  if (name.length > MAX_NAME_LENGTH) return "too_long";
  if (name.startsWith("-") || name.endsWith("-") || name.includes("--")) return "bad_hyphen";
  return null;
}

export const isValidName = (name: unknown): name is string => nameProblem(name) === null;

/** The field a name is stored under. Refuses anything that is not a valid name; it never changes case or trims. */
export function nameToField(name: string): Result<bigint, NameFailure> {
  const problem = nameProblem(name);
  if (problem) return fail(problem);
  const bytes = new Uint8Array(name.length);
  for (let i = 0; i < name.length; i++) bytes[i] = name.charCodeAt(i);
  return ok(bytesToBigintLE(bytes));
}

/** The name a field holds, only when it is a valid name. Anything else is refused and must never be shown. */
export function fieldToName(field: bigint): Result<string, NameFailure> {
  if (typeof field !== "bigint" || field <= 0n || field >= CHUNK_LIMIT) return fail("not_a_name");
  let length = 0;
  for (let rest = field; rest > 0n; rest >>= 8n) length++;
  const bytes = bigintToBytesLE(field, length);
  if (!bytes) return fail("not_a_name");
  let name = "";
  for (const b of bytes) name += String.fromCharCode(b);
  const problem = nameProblem(name);
  return problem ? fail(problem) : ok(name);
}
