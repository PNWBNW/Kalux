// Every place a name meets a program goes through this file: the name as a function's input, and
// the name's key, which is what the names program stores it under.
//
// Names are not a public directory (docs/plan/PLAN.md, decision 12, settled 2026-12-04). `register` and
// `claim_reserved` take the name as a private input, one field: the name's ASCII bytes read as a
// little-endian number (name.ts). The program checks the name in its circuit and computes its key
// there; every mapping of the names program is keyed by the key, and `name_of` holds the key:
//
//   key = the first 31 bytes of SHA3-256( utf8(NAME_KEY_TAG) || the name's 31 bytes ),
//         read as a little-endian unsigned integer
//
// where the name's 31 bytes are its characters followed by zero bytes. This file computes the same
// key in the browser; the test vectors in name_key.test.ts are asserted by the names program's own
// Leo tests too.
//
// A key cannot be computed back into a name, but it can be matched to one by hashing guesses: the
// key is unsalted and public beside its account, so every name of up to 6 characters can be found
// in under an hour on one CPU core, up to 7 in about a day. Whoever needs a name keeps it: the account its own (in the
// vault), a conversation the name its hello carried, the board the name a posting publishes.
// The jobs program's `post` takes the business name in the clear, since a posting publishes it,
// and computes the same key in its circuit to check the poster owns it.

import { sha3_256 } from "@kalux/crypto";
import { FIELD_BYTES, bytesToBigintLE } from "../field";
import { type NameFailure, nameProblem, nameToField } from "../name";
import { type Result, fail, ok } from "../result";
import { lit } from "./binding";

/** The domain tag of a name's key. Written out here and, as bytes, in the names and jobs programs' source. */
export const NAME_KEY_TAG = "KALUX::NAME_KEY::v1";

const TAG_BYTES = Uint8Array.from(NAME_KEY_TAG, (c) => c.charCodeAt(0));

/** The key the names program stores a name under: a field below 2^248. Refuses anything that is not a valid name. */
export function nameKey(name: string): Result<bigint, NameFailure> {
  const problem = nameProblem(name);
  if (problem) return fail(problem);
  const input = new Uint8Array(TAG_BYTES.length + FIELD_BYTES);
  input.set(TAG_BYTES, 0);
  for (let i = 0; i < name.length; i++) input[TAG_BYTES.length + i] = name.charCodeAt(i);
  return ok(bytesToBigintLE(sha3_256(input).subarray(0, FIELD_BYTES)));
}

/** The literal a function takes for the name itself (`register`'s and `claim_reserved`'s private name, `post`'s business). */
export function nameInput(name: string): Result<string, NameFailure> {
  const field = nameToField(name);
  return field.ok ? ok(lit("field", field.value)) : field;
}

/** The name's key as a literal: the key of the names program's mappings, and what `reserve`, `reserve_for`, `unreserve` and the assert functions take. */
export function nameMappingKey(name: string): Result<string, NameFailure> {
  const key = nameKey(name);
  return key.ok ? ok(lit("field", key.value)) : key;
}

/** A key as a literal, for a key the caller already holds (the admin's published list). Refuses 0 and anything not below 2^248. */
export function keyLiteral(key: bigint): Result<string, "bad_key"> {
  return typeof key === "bigint" && key > 0n && key < 1n << 248n ? ok(lit("field", key)) : fail("bad_key");
}
