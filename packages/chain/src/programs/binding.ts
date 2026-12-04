// What every program binding shares: the shape of a function's table and of a call the wallet
// signs, the reader's answer, and small helpers for building literals and reading mapping values
// strictly.
//
// A builder never reads the chain. It refuses, as a typed failure, anything the program would
// refuse before its on-chain code runs (an input's type, length or range). What the program
// refuses only in its on-chain code (a name already taken, a cap already full) the builder cannot
// know; each builder says which those are.
//
// A reader answers through the explorer client and never throws: a value, null when the network
// does not hold it, or a failure: the read's own, `not_deployed` when the program table has no
// entry for the program on the explorer's network, `bad_input` when the key could not be built,
// `bad_value` when the network holds something this program could not have written.

import type { Explorer, ReadFailure, ReadOptions } from "../explorer";
import { type Literal, numberLiteral } from "../literal";
import type { ProgramName } from "../program_names";
import { type ProgramTable, programTable } from "../program_table";
import { type Fail, type Ok, type Result, fail, ok } from "../result";
import { type AleoValue, formatValue } from "../value";

/** One input of a function: its name in the program, its Leo type, and whether it is public. */
export type InputSpec = { readonly name: string; readonly type: string; readonly visibility: "public" | "private" };

/** A function of a program: its inputs, in order. */
export type FunctionSpec = { readonly inputs: readonly InputSpec[] };

/** A mapping of a program: its key and value types, as written in the program. */
export type MappingSpec = { readonly key: string; readonly value: string };

/** What the wallet is handed to sign: the program by name, the function, and its inputs as Aleo literals in order. */
export type Call<P extends ProgramName = ProgramName, F extends string = string> = {
  readonly program: P;
  readonly function: F;
  readonly inputs: readonly string[];
};

/** Where readers read from: the explorer client, and the program table (the explorer's network's, unless one is given). */
export type ChainContext = {
  readonly explorer: Explorer;
  /** A table to use in place of the network's own. For the tests, and for a network a build has not recorded. */
  readonly table?: ProgramTable;
};

export type NotDeployed = { readonly ok: false; readonly reason: "not_deployed"; readonly program: ProgramName };
export type BadInput<P extends string = string> = { readonly ok: false; readonly reason: "bad_input"; readonly problem: P };
export type BadValue = { readonly ok: false; readonly reason: "bad_value"; readonly problem: string };

export type ReaderFailure<P extends string = string> = ReadFailure | NotDeployed | BadInput<P> | BadValue;
export type ReaderResult<T, P extends string = string> = Ok<T> | ReaderFailure<P>;

export const badInput = <P extends string>(problem: P): BadInput<P> => ({ ok: false, reason: "bad_input", problem });
export const badValue = (problem: string): BadValue => ({ ok: false, reason: "bad_value", problem });

/** The program id to read on the context's network, or null when the table lists the program as absent. */
export function programIdIn(context: ChainContext, program: ProgramName): string | null {
  const table = context.table ?? programTable(context.explorer.network);
  const entry = table[program];
  return entry.present ? entry.id : null;
}

/**
 * One mapping value, decoded. Null when the network does not hold the key; `bad_value` when the
 * value is not what `decode` accepts (a decoder that throws counts as refusing).
 */
export async function readMapping<T, P extends string = string>(
  context: ChainContext,
  program: ProgramName,
  mapping: string,
  key: Result<string, P>,
  decode: (value: AleoValue) => Result<T, string>,
  options: ReadOptions = {},
): Promise<ReaderResult<T | null, P>> {
  if (!key.ok) return badInput(key.reason);
  const id = programIdIn(context, program);
  if (id === null) return { ok: false, reason: "not_deployed", program };
  const read = await context.explorer.mapping(id, mapping, key.value, options);
  if (!read.ok) return read;
  if (!read.value.present) return ok(null);
  let decoded: Result<T, string>;
  try {
    decoded = decode(read.value.value);
  } catch {
    decoded = fail("decoder_failed");
  }
  return decoded.ok ? ok(decoded.value) : badValue(decoded.reason);
}

// Building inputs

/** A number literal; throws only when this file's own callers pass an unchecked value (a bug, never outside input). */
export function lit(type: Parameters<typeof numberLiteral>[0], value: bigint | number): string {
  const text = numberLiteral(type, value);
  if (text === null) throw new RangeError(`${String(value)} is not a ${type}`);
  return text;
}

const literal = (l: Literal): AleoValue => ({ kind: "literal", literal: l });

/** An array of fields as an input. */
export function fieldArray(fields: readonly bigint[]): string {
  return formatOrThrow({ kind: "array", items: fields.map((value) => literal({ type: "field", value })) });
}

/** An array of addresses as an input. */
export function addressArray(addresses: readonly string[]): string {
  return formatOrThrow({ kind: "array", items: addresses.map((value) => literal({ type: "address", value })) });
}

/** A struct of literals and arrays of fields, in the order given, as an input. */
export function structInput(members: readonly (readonly [string, Literal | readonly bigint[]])[]): string {
  return formatOrThrow({
    kind: "struct",
    members: members.map(([name, v]) => [name, Array.isArray(v) ? { kind: "array", items: (v as readonly bigint[]).map((value) => literal({ type: "field", value })) } : literal(v as Literal)] as const),
  });
}

function formatOrThrow(value: AleoValue): string {
  const text = formatValue(value);
  if (!text.ok) throw new RangeError(`An input did not format: ${text.reason}`);
  return text.value;
}

/** Whole number from `min` to `max`. */
export const isWhole = (n: unknown, min: number, max: number): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;

// Reading values strictly

/** The members of a struct, refusing one with any member missing, any extra, or any out of order. */
export function exactStruct<K extends string>(value: AleoValue, names: readonly K[]): Result<Record<K, AleoValue>, string> {
  if (value.kind !== "struct") return fail("not_a_struct");
  if (value.members.length !== names.length) return fail("wrong_members");
  const out = {} as Record<K, AleoValue>;
  for (let i = 0; i < names.length; i++) {
    const [name, v] = value.members[i]!;
    if (name !== names[i]) return fail("wrong_members");
    out[names[i]!] = v;
  }
  return ok(out);
}

/** A literal's number when it is exactly of `type` and carries no visibility, or carries one of `visibilities`. */
export function numberIn(value: AleoValue | undefined, type: Parameters<typeof numberLiteral>[0], visibilities: readonly (string | undefined)[] = [undefined]): bigint | null {
  if (value === undefined || value.kind !== "literal" || value.literal.type !== type || typeof value.literal.value !== "bigint") return null;
  return visibilities.includes(value.visibility) ? value.literal.value : null;
}

/** A small unsigned integer (u8, u16, u32) as a number. */
export function smallIn(value: AleoValue | undefined, type: "u8" | "u16" | "u32", visibilities: readonly (string | undefined)[] = [undefined]): number | null {
  const n = numberIn(value, type, visibilities);
  return n === null ? null : Number(n);
}

/** An address literal. */
export function addressIn(value: AleoValue | undefined, visibilities: readonly (string | undefined)[] = [undefined]): string | null {
  if (value === undefined || value.kind !== "literal" || value.literal.type !== "address") return null;
  return visibilities.includes(value.visibility) ? value.literal.value : null;
}

/** An array of exactly `length` fields. */
export function fieldsIn(value: AleoValue | undefined, length: number, visibilities: readonly (string | undefined)[] = [undefined]): bigint[] | null {
  if (value === undefined || value.kind !== "array" || value.items.length !== length) return null;
  const out: bigint[] = [];
  for (const item of value.items) {
    const n = numberIn(item, "field", visibilities);
    if (n === null) return null;
    out.push(n);
  }
  return out;
}

export type { Fail, Ok };
