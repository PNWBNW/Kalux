// Every place a name meets a program goes through this file, one function per use: the value a
// function takes, the key of a mapping, and a name read back out of a value.
//
// Today the names program takes the name in the clear: one field, the name's ASCII bytes read as
// a little-endian number (name.ts), and the same field is the key of its mappings. Whether only a
// hash of the name should be public is open (PLAN.md, decision 12). If that changes, this file and
// its tests change; the builders and readers that call it do not.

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
