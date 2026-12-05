// Building explorer addresses, and refusing to build one from anything that is not a valid Aleo
// program id, identifier, literal, struct key or transaction id. Nothing a caller passes can add a
// path segment, a query or a fragment: each piece is checked against a pattern with no slash, no
// percent sign, no question mark and no dot except the `.aleo` of a program id. A struct key is
// checked to be exactly the form `structKey` writes, and only then percent-encoded by this file.
//
// Only public things go into an address: a program id, a mapping name, a public mapping's key, a
// transaction id. Nothing private ever has a reason to be here.

import { isTransactionId } from "./address";
import { type Literal, formatLiteral, parseLiteral } from "./literal";
import type { Network } from "./networks";
import { type Result, fail, ok } from "./result";
import { parseValue } from "./value";

export type PathFailure = "bad_program_id" | "bad_identifier" | "bad_key" | "bad_transaction_id" | "bad_height";

/** An Aleo program id: a lowercase identifier and `.aleo`, the identifier at most 31 characters. */
const PROGRAM_ID = /^[a-z][a-z0-9_]{0,30}\.aleo$/;
/** An Aleo identifier (a mapping's name): a letter, then letters, digits and underscores, 31 characters at most. */
const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]{0,30}$/;

export const isProgramId = (text: unknown): text is string => typeof text === "string" && PROGRAM_ID.test(text);
export const isIdentifier = (text: unknown): text is string => typeof text === "string" && IDENTIFIER.test(text);

export type ReadPath =
  | { readonly kind: "mapping"; readonly path: string }
  | { readonly kind: "program"; readonly path: string }
  | { readonly kind: "edition"; readonly path: string }
  | { readonly kind: "height"; readonly path: string }
  | { readonly kind: "transaction"; readonly path: string }
  | { readonly kind: "block"; readonly path: string };

/**
 * A mapping key that is a struct of literals, in the one form this package sends:
 * `{poster: aleo1...,id: 1field}`, each member as `name: literal`, joined by a comma alone. That is
 * the form checked against a local node (programs/README.md, Known limits). Null when a name is not
 * an identifier or a literal does not format.
 */
export function structKey(members: readonly (readonly [string, Literal])[]): string | null {
  if (!Array.isArray(members) || members.length === 0) return null;
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const [name, literal] of members) {
    if (!isIdentifier(name) || seen.has(name)) return null;
    seen.add(name);
    const text = formatLiteral(literal);
    if (!text.ok) return null;
    parts.push(`${name}: ${text.value}`);
  }
  return `{${parts.join(",")}}`;
}

/** The text of a struct key when `key` is exactly a form `structKey` writes, or null. */
function canonicalStructKey(key: string): string | null {
  if (!key.startsWith("{")) return null;
  const value = parseValue(key);
  if (!value.ok || value.value.kind !== "struct") return null;
  const members: [string, Literal][] = [];
  for (const [name, v] of value.value.members) {
    if (v.kind !== "literal" || v.visibility !== undefined) return null;
    members.push([name, v.literal]);
  }
  const text = structKey(members);
  return text === key ? text : null;
}

export function mappingPath(programId: string, mapping: string, key: string): Result<ReadPath, PathFailure> {
  if (!isProgramId(programId)) return fail("bad_program_id");
  if (!isIdentifier(mapping)) return fail("bad_identifier");
  if (typeof key !== "string") return fail("bad_key");
  const struct = canonicalStructKey(key);
  if (struct !== null) return ok({ kind: "mapping", path: `program/${programId}/mapping/${mapping}/${encodeURIComponent(struct)}` });
  const literal = parseLiteral(key);
  if (!literal.ok) return fail("bad_key");
  return ok({ kind: "mapping", path: `program/${programId}/mapping/${mapping}/${key}` });
}

export function programPath(programId: string): Result<ReadPath, PathFailure> {
  return isProgramId(programId) ? ok({ kind: "program", path: `program/${programId}` }) : fail("bad_program_id");
}

export function editionPath(programId: string): Result<ReadPath, PathFailure> {
  return isProgramId(programId) ? ok({ kind: "edition", path: `program/${programId}/latest_edition` }) : fail("bad_program_id");
}

export const heightPath = (): ReadPath => ({ kind: "height", path: "block/height/latest" });

export function transactionPath(id: string): Result<ReadPath, PathFailure> {
  return isTransactionId(id) ? ok({ kind: "transaction", path: `transaction/confirmed/${id}` }) : fail("bad_transaction_id");
}

/** The highest block height the explorer client reads: a u32, as the chain's heights are. */
export const MAX_HEIGHT = 0xffff_ffff;

/** Whether `height` is a block height this package reads: a whole number from 0 to MAX_HEIGHT. */
export const isHeight = (height: unknown): height is number => typeof height === "number" && Number.isSafeInteger(height) && height >= 0 && height <= MAX_HEIGHT;

/** One block, by its height. Only the digits of a checked height go into the address. */
export function blockPath(height: number): Result<ReadPath, PathFailure> {
  return isHeight(height) ? ok({ kind: "block", path: `block/${height}` }) : fail("bad_height");
}

/** The full address of a read on a network. */
export const urlOf = (network: Network, path: ReadPath): string => `${network.explorerBase}/${path.path}`;
