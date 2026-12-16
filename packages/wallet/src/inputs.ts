// Checking a write's inputs against the function's spec, before the wallet is asked.
//
// Each input must be an Aleo value in the one-line form @kalux/chain's formatValue writes, with
// no visibility suffix, and of exactly the shape the function takes: the right literal type, an
// array of the right length, a struct with the right members in the right order. Anything else is
// refused, so the wallet never proves a call the program would reject for its shape, and no input
// the app did not build through chain's codecs reaches the wallet, but for a record.
//
// Up to two inputs may be records (a RecordShape in the spec; the write path refuses a function
// listed with more). Each is the record as Shield's record reader lists it (ShieldRecord: its
// program, its name, its plaintext), and each is checked another way, on its own: see
// checkRecordInput. Two record inputs that are one record (the same nonce, which no two records
// share, however the text is laid out) are refused, since a record is spent once. What reaches the wallet for each is its
// plaintext alone, as Shield gave it, not rewritten.

import { type AleoValue, type FunctionSpec, type InputShape, type ProgramName, type RecordShape, type ValueFailure, formatValue, isRecordShape, parseValue } from "@kalux/chain";

export type RecordProblem = "not_a_record" | "other_program" | "other_record" | "wrong_record" | "spent" | "same_record";

export type InputProblem = ValueFailure | "not_text" | "visibility" | "not_canonical" | "wrong_shape" | RecordProblem;

/**
 * A record as Shield's `requestRecords` lists it, with the members this package reads. The names
 * are Shield's own (`programName`, `recordName`, `recordPlaintext`, `spent`, `status`); Shield
 * does not document them, and `docs/operations/RECORD_PROBE.md` is how they are confirmed. A caller passes what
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

/** A record among a call's inputs: where it is, its plaintext (what is sent for it), and the account that plaintext names as owner. */
export type RecordInput = { readonly index: number; readonly name: string; readonly plaintext: string; readonly owner: string };

export type InputCheck =
  /** `records`: the call's record inputs (one or two) in the order the function takes them; left out when it takes none. */
  | { readonly ok: true; readonly records?: readonly RecordInput[] }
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

/** How many literals a value of this shape holds. */
function literalCount(shape: InputShape): number {
  if (typeof shape === "string") return 1;
  if ("array" in shape) return shape.length * literalCount(shape.array);
  return shape.members.reduce((sum, [, member]) => sum + literalCount(member), 0);
}

/**
 * The longest plaintext taken for a record of this shape: 1 KiB for each of its literals (its
 * members, its owner, its nonce and its version) and 4 KiB more. A literal Shield writes, with its
 * member name, visibility and indentation, is well under that; anything longer is padding.
 */
export function recordTextLimit(shape: RecordShape): number {
  return 4096 + 1024 * (3 + shape.members.reduce((sum, [, member]) => sum + literalCount(member), 0));
}

export type RecordTextCheck = { readonly ok: true; readonly owner: string } | { readonly ok: false; readonly problem: "not_a_record" | "wrong_record" };

/**
 * Checks a record's plaintext against the record the function takes, and gives the account it
 * names as owner. The text is what Shield hands out for a record, line breaks and all:
 *
 *   { owner: aleo1....private, <the record's members, each literal .private>, _nonce: <group>.public, _version: <u8>.public }
 *
 * - "not_a_record": not text, longer than recordTextLimit, not one Aleo value, or not a record: it must start with a private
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
  if (typeof text !== "string" || text.length > recordTextLimit(shape)) return { ok: false, problem: "not_a_record" };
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
 * - "spent": Shield does not mark it unspent. Only `spent` absent or `false`, with `status` absent
 *   or the text "unspent" in any letter case, counts as unspent; any other mark (`spent: "true"`,
 *   `spent: 1`, a status that is not text) is taken as spent.
 *
 * The program and the name are Shield's labels; the plaintext itself carries neither. Whether the
 * record exists, is unspent and is really this account's is for Shield and the chain to say.
 * Never throws.
 */
export function checkRecordInput(value: unknown, shape: RecordShape, programId: string | null): { readonly ok: true; readonly plaintext: string; readonly owner: string } | { readonly ok: false; readonly problem: Exclude<RecordProblem, "same_record"> } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { ok: false, problem: "not_a_record" };
  const entry = value as { programName?: unknown; recordName?: unknown; recordPlaintext?: unknown; spent?: unknown; status?: unknown };
  const { programName, recordName, recordPlaintext, spent, status } = entry;
  if (typeof programName !== "string" || typeof recordName !== "string" || typeof recordPlaintext !== "string") return { ok: false, problem: "not_a_record" };
  if (programId === null || programName !== programId) return { ok: false, problem: "other_program" };
  if (recordName !== shape.record) return { ok: false, problem: "other_record" };
  const text = checkRecordText(recordPlaintext, shape);
  if (!text.ok) return text;
  const unspent = (spent === undefined || spent === false) && (status === undefined || (typeof status === "string" && status.toLowerCase() === "unspent"));
  if (!unspent) return { ok: false, problem: "spent" };
  return { ok: true, plaintext: recordPlaintext, owner: text.owner };
}

/**
 * A record's nonce, from a plaintext checkRecordText has taken, or null. No two records share a
 * nonce, so two inputs with one nonce are one record, however each is laid out and with or without
 * its `_version`: comparing the texts alone would miss that.
 */
function nonceOf(plaintext: string): bigint | null {
  const parsed = parseValue(plaintext);
  if (!parsed.ok || parsed.value.kind !== "struct") return null;
  const nonce = parsed.value.members.find(([name]) => name === "_nonce")?.[1];
  return nonce !== undefined && nonce.kind === "literal" && typeof nonce.literal.value === "bigint" ? nonce.literal.value : null;
}

/**
 * Checks every input of a call against its function's spec. Never throws. For each record the
 * function takes, the answer names it, gives its plaintext (what is sent in its place) and the
 * account that plaintext gives as owner; whether that is the connected account is the write
 * path's to check, since nothing here knows the wallet. A record input that is the same record as
 * an earlier one (the same nonce, which no two records share) is refused at its
 * own place as "same_record". How many records a function may take is the write path's to say.
 * `programIdOf` gives the id a program has on this network, for a record input's program check.
 */
export function checkInputs(spec: FunctionSpec, inputs: unknown, programIdOf: (program: ProgramName) => string | null = () => null): InputCheck {
  if (!Array.isArray(inputs)) return { ok: false, reason: "wrong_input_count", expected: spec.inputs.length, found: 0 };
  if (inputs.length !== spec.inputs.length) return { ok: false, reason: "wrong_input_count", expected: spec.inputs.length, found: inputs.length };
  const records: RecordInput[] = [];
  const nonces: bigint[] = [];
  for (let index = 0; index < inputs.length; index++) {
    const [name, shape] = spec.inputs[index]!;
    const bad = (problem: InputProblem): InputCheck => ({ ok: false, reason: "bad_input", index, name, problem });
    const given: unknown = inputs[index];
    if (isRecordShape(shape)) {
      const checked = checkRecordInput(given, shape, programIdOf(shape.program));
      if (!checked.ok) return bad(checked.problem);
      const nonce = nonceOf(checked.plaintext);
      if (nonce === null) return bad("not_a_record");
      if (nonces.includes(nonce)) return bad("same_record");
      nonces.push(nonce);
      records.push(Object.freeze({ index, name, plaintext: checked.plaintext, owner: checked.owner }));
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
  return records.length === 0 ? { ok: true } : { ok: true, records: Object.freeze(records) };
}

/** Every literal in `value`, as text that could show it: an address, a number with its type, and a long number alone. */
function literalTexts(value: AleoValue, out: string[]): void {
  switch (value.kind) {
    case "literal": {
      const { literal } = value;
      if (literal.type === "address") out.push(literal.value);
      else if (literal.type !== "bool") {
        const digits = literal.value.toString();
        out.push(`${digits}${literal.type}`);
        if (digits.replace("-", "").length >= 6) out.push(digits);
      }
      return;
    }
    case "array":
      for (const item of value.items) literalTexts(item, out);
      return;
    case "struct":
      for (const [, member] of value.members) literalTexts(member, out);
  }
}

/**
 * True when `text` (a wallet's error message) may repeat the record whose plaintext is
 * `plaintext`: it has a brace, a visibility, a record's own member name or an address, or any
 * of the record's literals (its owner, a number with its type, a long number alone). Such a
 * message is not shown or kept. Errs towards true. Never throws.
 */
export function mentionsRecord(text: string, plaintext: string): boolean {
  const flat = text.replace(/\s+/g, "");
  if (/[{}]|\.private|\.public|_nonce|_version|aleo1/i.test(flat)) return true;
  const parsed = parseValue(plaintext);
  if (!parsed.ok) return true;
  const literals: string[] = [];
  literalTexts(parsed.value, literals);
  return literals.some((literal) => literal !== "" && flat.includes(literal));
}
