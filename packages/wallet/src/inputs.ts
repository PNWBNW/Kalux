// Checking a write's inputs against the function's spec, before the wallet is asked.
//
// Each input must be an Aleo value in the one-line form @kalux/chain's formatValue writes, with
// no visibility suffix, and of exactly the shape the function takes: the right literal type, an
// array of the right length, a struct with the right members in the right order. Anything else is
// refused, so the wallet never proves a call the program would reject for its shape, and no input
// the app did not build through chain's codecs reaches the wallet, but for a record.
//
// One input may be a record (a RecordShape in the spec). That input is the record's plaintext as
// Shield hands it out, with a visibility on every literal, and it is checked another way: see
// checkRecordText. It reaches the wallet as it was given, not rewritten.

import { type AleoValue, type FunctionSpec, type InputShape, type RecordShape, type ValueFailure, formatValue, isRecordShape, parseValue } from "@kalux/chain";

export type InputProblem = ValueFailure | "not_text" | "visibility" | "not_canonical" | "wrong_shape" | "not_a_record" | "wrong_record";

/** The record among a call's inputs: where it is, and the account its plaintext names as owner. */
export type RecordInput = { readonly index: number; readonly name: string; readonly owner: string };

export type InputCheck =
  | { readonly ok: true; readonly record?: RecordInput }
  | { readonly ok: false; readonly reason: "wrong_input_count"; readonly expected: number; readonly found: number }
  | { readonly ok: false; readonly reason: "bad_input"; readonly index: number; readonly name: string; readonly problem: InputProblem };

function hasVisibility(value: AleoValue): boolean {
  switch (value.kind) {
    case "literal":
      return value.visibility !== undefined;
    case "array":
      return value.items.some(hasVisibility);
    case "struct":
      return value.members.some(([, v]) => hasVisibility(v));
  }
}

/** True when `value` has exactly the shape `shape`. */
export function fitsShape(value: AleoValue, shape: InputShape): boolean {
  if (typeof shape === "string") return value.kind === "literal" && value.literal.type === shape;
  if ("array" in shape) {
    return value.kind === "array" && value.items.length === shape.length && value.items.every((item) => fitsShape(item, shape.array));
  }
  if (value.kind !== "struct" || value.members.length !== shape.members.length) return false;
  return shape.members.every(([name, member], i) => {
    const found = value.members[i];
    return found !== undefined && found[0] === name && fitsShape(found[1], member);
  });
}

/** True when every literal in `value` carries exactly this visibility. */
function everyLiteralIs(value: AleoValue, visibility: "private" | "public"): boolean {
  switch (value.kind) {
    case "literal":
      return value.visibility === visibility;
    case "array":
      return value.items.every((item) => everyLiteralIs(item, visibility));
    case "struct":
      return value.members.every(([, v]) => everyLiteralIs(v, visibility));
  }
}

const isLiteralOf = (value: AleoValue | undefined, type: string, visibility: "private" | "public"): boolean =>
  value !== undefined && value.kind === "literal" && value.literal.type === type && value.visibility === visibility;

export type RecordTextCheck = { readonly ok: true; readonly owner: string } | { readonly ok: false; readonly problem: "not_a_record" | "wrong_record" };

/**
 * Checks a record's plaintext against the record the function takes, and gives the account it
 * names as owner. The text is what Shield hands out for a record, line breaks and all:
 *
 *   { owner: aleo1....private, <the record's members, each literal .private>, _nonce: <group>.public, _version: <u8>.public }
 *
 * - "not_a_record": not text, not one Aleo value, or not a record: it must start with a private
 *   `owner` address and end with a public `_nonce` (and after it, when there, a public
 *   `_version`).
 * - "wrong_record": a record, but its members are not the ones the function table gives for this
 *   record: another name, order, type or length, one missing or extra, or one that is not
 *   private.
 *
 * What this can and cannot tell: a plaintext does not say which program made it or what the record
 * is called, so a record of another program with exactly the same members passes here. Whether
 * the record exists, is unspent and is really this account's is for Shield and the chain to say.
 * Never throws.
 */
export function checkRecordText(text: unknown, shape: RecordShape): RecordTextCheck {
  if (typeof text !== "string") return { ok: false, problem: "not_a_record" };
  const parsed = parseValue(text);
  if (!parsed.ok || parsed.value.kind !== "struct") return { ok: false, problem: "not_a_record" };
  const members = [...parsed.value.members];
  const owner = members.shift();
  if (owner === undefined || owner[0] !== "owner" || !isLiteralOf(owner[1], "address", "private")) return { ok: false, problem: "not_a_record" };
  let last = members.pop();
  if (last !== undefined && last[0] === "_version") {
    if (!isLiteralOf(last[1], "u8", "public")) return { ok: false, problem: "not_a_record" };
    last = members.pop();
  }
  if (last === undefined || last[0] !== "_nonce" || !isLiteralOf(last[1], "group", "public")) return { ok: false, problem: "not_a_record" };
  if (members.some(([name]) => name === "owner" || name === "_nonce" || name === "_version")) return { ok: false, problem: "not_a_record" };
  if (members.length !== shape.members.length) return { ok: false, problem: "wrong_record" };
  for (let i = 0; i < members.length; i++) {
    const [name, value] = members[i]!;
    const [expected, memberShape] = shape.members[i]!;
    if (name !== expected || !fitsShape(value, memberShape) || !everyLiteralIs(value, "private")) return { ok: false, problem: "wrong_record" };
  }
  const address = owner[1].kind === "literal" && owner[1].literal.type === "address" ? owner[1].literal.value : "";
  return { ok: true, owner: address };
}

/**
 * Checks every input of a call against its function's spec. Never throws. When the function
 * takes a record, the answer names it and the account its plaintext gives as owner; whether that
 * is the connected account is the write path's to check, since nothing here knows the wallet.
 */
export function checkInputs(spec: FunctionSpec, inputs: unknown): InputCheck {
  if (!Array.isArray(inputs)) return { ok: false, reason: "wrong_input_count", expected: spec.inputs.length, found: 0 };
  if (inputs.length !== spec.inputs.length) return { ok: false, reason: "wrong_input_count", expected: spec.inputs.length, found: inputs.length };
  let record: RecordInput | undefined;
  for (let index = 0; index < inputs.length; index++) {
    const [name, shape] = spec.inputs[index]!;
    const bad = (problem: InputProblem): InputCheck => ({ ok: false, reason: "bad_input", index, name, problem });
    const text: unknown = inputs[index];
    if (isRecordShape(shape)) {
      const checked = checkRecordText(text, shape);
      if (!checked.ok) return bad(checked.problem);
      record ??= { index, name, owner: checked.owner };
      continue;
    }
    if (typeof text !== "string") return bad("not_text");
    const parsed = parseValue(text);
    if (!parsed.ok) return bad(parsed.reason);
    if (hasVisibility(parsed.value)) return bad("visibility");
    const canonical = formatValue(parsed.value);
    if (!canonical.ok || canonical.value !== text) return bad("not_canonical");
    if (!fitsShape(parsed.value, shape)) return bad("wrong_shape");
  }
  return record === undefined ? { ok: true } : { ok: true, record };
}
