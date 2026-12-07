// Checking a write's inputs against the function's spec, before the wallet is asked.
//
// Each input must be an Aleo value in the one-line form @kalux/chain's formatValue writes, with
// no visibility suffix, and of exactly the shape the function takes: the right literal type, an
// array of the right length, a struct with the right members in the right order. Anything else is
// refused, so the wallet never proves a call the program would reject for its shape, and no input
// the app did not build through chain's codecs reaches the wallet, but for a record.
//
// One input may be a record (a RecordShape in the spec). That input is the record as Shield's
// record reader lists it (ShieldRecord: its program, its name, its plaintext), and it is checked
// another way: see checkRecordInput. What reaches the wallet for it is the plaintext alone, as
// Shield gave it, not rewritten.

import { type AleoValue, type FunctionSpec, type InputShape, type ProgramName, type RecordShape, type ValueFailure, formatValue, isRecordShape, parseValue } from "@kalux/chain";

export type RecordProblem = "not_a_record" | "other_program" | "other_record" | "wrong_record" | "spent";

export type InputProblem = ValueFailure | "not_text" | "visibility" | "not_canonical" | "wrong_shape" | RecordProblem;

/**
 * A record as Shield's `requestRecords` lists it, with the members this package reads. The names
 * are Shield's own (`programName`, `recordName`, `recordPlaintext`, `spent`, `status`); Shield
 * does not document them, and `RECORD_PROBE.md` is how they are confirmed. A caller passes what
 * the reader gave (`spendableRecords` picks them), not a record it wrote itself.
 */
export type ShieldRecord = {
  /** The id of the program the record belongs to, as Shield says: `<name>.aleo`. */
  readonly programName: string;
  /** The record's name in that program, as Shield says. */
  readonly recordName: string;
  /** The record's plaintext, as Shield hands it out. */
  readonly recordPlaintext: string;
  readonly spent?: boolean;
  readonly status?: string;
};

/** The record among a call's inputs: where it is, its plaintext (what is sent for it), and the account that plaintext names as owner. */
export type RecordInput = { readonly index: number; readonly name: string; readonly plaintext: string; readonly owner: string };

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
 * A plaintext does not say which program made it or what the record is called: checkRecordInput
 * checks those against what Shield says of the record. Never throws.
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
 * Checks a record as Shield listed it against the record a function takes, before Shield is
 * asked, and gives its plaintext and the account that plaintext names as owner:
 *
 * - "not_a_record": not an object with `programName`, `recordName` and `recordPlaintext` as text,
 *   or its plaintext is not a record (checkRecordText).
 * - "other_program": Shield says it belongs to another program than `programId`, the id the
 *   function table's program has on this network.
 * - "other_record": Shield calls it by another name than the one the function table gives.
 * - "wrong_record": its members are not the ones the function table gives (checkRecordText).
 * - "spent": Shield marks it spent (`spent: true`, or a `status` other than unspent).
 *
 * The program and the name are Shield's labels; the plaintext itself carries neither. Whether the
 * record exists, is unspent and is really this account's is for Shield and the chain to say.
 * Never throws.
 */
export function checkRecordInput(value: unknown, shape: RecordShape, programId: string | null): { readonly ok: true; readonly plaintext: string; readonly owner: string } | { readonly ok: false; readonly problem: RecordProblem } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { ok: false, problem: "not_a_record" };
  const entry = value as { programName?: unknown; recordName?: unknown; recordPlaintext?: unknown; spent?: unknown; status?: unknown };
  const { programName, recordName, recordPlaintext, spent, status } = entry;
  if (typeof programName !== "string" || typeof recordName !== "string" || typeof recordPlaintext !== "string") return { ok: false, problem: "not_a_record" };
  if (programId === null || programName !== programId) return { ok: false, problem: "other_program" };
  if (recordName !== shape.record) return { ok: false, problem: "other_record" };
  const text = checkRecordText(recordPlaintext, shape);
  if (!text.ok) return text;
  if (spent === true || (typeof status === "string" && status.toLowerCase() !== "unspent")) return { ok: false, problem: "spent" };
  return { ok: true, plaintext: recordPlaintext, owner: text.owner };
}

/**
 * Checks every input of a call against its function's spec. Never throws. When the function
 * takes a record, the answer names it, gives its plaintext (what is sent in its place) and the
 * account that plaintext gives as owner; whether that is the connected account is the write
 * path's to check, since nothing here knows the wallet. `programIdOf` gives the id a program has
 * on this network, for a record input's program check.
 */
export function checkInputs(spec: FunctionSpec, inputs: unknown, programIdOf: (program: ProgramName) => string | null = () => null): InputCheck {
  if (!Array.isArray(inputs)) return { ok: false, reason: "wrong_input_count", expected: spec.inputs.length, found: 0 };
  if (inputs.length !== spec.inputs.length) return { ok: false, reason: "wrong_input_count", expected: spec.inputs.length, found: inputs.length };
  let record: RecordInput | undefined;
  for (let index = 0; index < inputs.length; index++) {
    const [name, shape] = spec.inputs[index]!;
    const bad = (problem: InputProblem): InputCheck => ({ ok: false, reason: "bad_input", index, name, problem });
    const given: unknown = inputs[index];
    if (isRecordShape(shape)) {
      const checked = checkRecordInput(given, shape, programIdOf(shape.program));
      if (!checked.ok) return bad(checked.problem);
      record ??= { index, name, plaintext: checked.plaintext, owner: checked.owner };
      continue;
    }
    if (typeof given !== "string") return bad("not_text");
    const parsed = parseValue(given);
    if (!parsed.ok) return bad(parsed.reason);
    if (hasVisibility(parsed.value)) return bad("visibility");
    const canonical = formatValue(parsed.value);
    if (!canonical.ok || canonical.value !== given) return bad("not_canonical");
    if (!fitsShape(parsed.value, shape)) return bad("wrong_shape");
  }
  return record === undefined ? { ok: true } : { ok: true, record };
}
