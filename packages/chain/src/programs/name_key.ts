// Every place a name meets a program goes through this file, one function per use: the value a
// function takes, the key of a mapping, and a name read back out of a value.
//
// Today the names program takes the name in the clear: one field, the name's ASCII bytes read as
// a little-endian number (name.ts), and the same field is the key of its mappings. Whether only a
// hash of the name should be public is open (PLAN.md, decision 12).
//
// If the program takes a hash instead, `nameInput` and `nameMappingKey` change here and their
// callers do not, as long as the hash needs only the name. If it needs the kind too (a hash for
// persons' names only), they need the kind, and of their callers only `register`,
// `claim_reserved`, `assert_business`, `assert_person` and `post` know it; `reserve`,
// `unreserve` and the readers keyed by a name (`readOwnerOf`, `readNameInfo`, `readReserved`,
// `readRelease`) would take a kind as well. A hash cannot be read back into a name, so
// `nameFromValue` would go, and with it the name in what its callers return: `readNameOf`, and a
// posting's `business` (`decodePostingValue`, `ChainPosting.business`, and the name check that
// reads `owner_of` with it). Those would need the name from somewhere else.

import { fieldToName, type NameFailure, nameToField } from "../name";
import { type Result, fail, ok } from "../result";
import type { AleoValue } from "../value";
import { lit, numberIn } from "./binding";

/** The literal a function takes for a name (`register`, `reserve`, `post`'s business, ...). */
export function nameInput(name: string): Result<string, NameFailure> {
  const field = nameToField(name);
  return field.ok ? ok(lit("field", field.value)) : field;
}

/** The key a name is stored under in the names program's mappings (`owner_of`, `info`, `reserved`, `released`). */
export function nameMappingKey(name: string): Result<string, NameFailure> {
  return nameInput(name);
}

/** A name read out of a value the chain holds (`name_of`'s value, a posting's business). Refuses any field that is not a valid name. */
export function nameFromValue(value: AleoValue): Result<string, NameFailure> {
  const field = numberIn(value, "field");
  return field === null ? fail("not_a_name") : fieldToName(field);
}
