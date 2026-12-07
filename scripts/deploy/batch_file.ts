// The reservation batch file: every call the admin sends to reserve the list, as text.
//
// THE FILE (reservation_batches.txt)
//   One line per call, in the order the admin sends them; line 1 is batch 1. A line is the one
//   input the names program's reserve function for many keys takes, exactly as
//   packages/chain's `reserveManyInputs` writes it: an array of 16 field literals, the keys of
//   that batch's names in order, then `0field` in every slot left over.
//
//     [76993...field, 27213...field, ..., 0field]
//
//   ASCII only, each line ended by one line feed, nothing else: no header, no comment, no blank
//   line. So line N can be handed to the program as it is, and the file's SHA-256 says which
//   names go on chain and in which order.
//
// THE MANIFEST (reservation_batches.manifest.json)
//   The same batches for a reader: the file's SHA-256, the counts, and for each batch number its
//   names and their keys. It is a convenience. The file is what is sent; the manifest is checked
//   against it (`verifyBatchFile`), never the reverse.
//
// Both texts depend only on the list (packages/core `appReservationBatches`) and the key of each
// name (packages/chain `nameKey`): no date, no machine name, no random number. Written twice
// from one checkout they are the same bytes.
//
// Nothing here reads a file, a clock or the network, and nothing here holds or asks for a key.

import { type Result, appReservationBatches, appReservedWords, checkReservationOrder, fail, hasOnlyKeys, isRecord, ok } from "../../packages/core/src/index";
import { RESERVE_BATCH, keyLiteral, nameKey, reserveManyInputs, sha256Hex } from "../../packages/chain/src/index";

export const BATCH_FILE_FORMAT = 1;
export const BATCH_FILE_NAME = "reservation_batches.txt";
export const MANIFEST_NAME = "reservation_batches.manifest.json";

/** One call: its number (from 1), the keys it reserves (1 to 16, none zero), and their names when they are known. */
export type Batch = {
  readonly number: number;
  readonly keys: readonly bigint[];
  /** The name of each key, in the same order; null when only the file was read. */
  readonly names: readonly string[] | null;
};

export type BatchFile = {
  /** The file's text, exactly as written or read. */
  readonly text: string;
  /** The SHA-256 of the text's bytes, 64 lowercase hex characters. */
  readonly sha256: string;
  readonly batches: readonly Batch[];
  /** How many keys the batches hold in all. */
  readonly keys: number;
};

export type BuiltBatchFile = BatchFile & {
  readonly manifest: string;
  readonly manifestSha256: string;
};

/** Why a list of names could not be written as a batch file. */
export type BuildProblem =
  | { readonly problem: "no_batches" }
  /** A batch with no name, more than 16, or a name that is not one (`batch` from 1). */
  | { readonly problem: "bad_batch"; readonly batch: number; readonly why: string }
  /** A batch before the last with fewer than 16 names. */
  | { readonly problem: "short_batch"; readonly batch: number }
  /** A name whose key is already in an earlier slot (the same name twice). */
  | { readonly problem: "duplicate_name"; readonly batch: number; readonly name: string }
  /** The names are not the app's list in the app's order (packages/core `checkReservationOrder`). */
  | { readonly problem: "not_the_list"; readonly why: string; readonly name?: string };

/** Why a text is not a batch file. `line` counts from 1. */
export type FileProblem =
  | { readonly problem: "empty" }
  /** A carriage return, a missing final line feed, or a blank line. */
  | { readonly problem: "line_endings" }
  /** A line that is not an array of exactly 16 field literals written the one way this file writes them. */
  | { readonly problem: "bad_line"; readonly line: number }
  /** A key that is not below 2^248. */
  | { readonly problem: "bad_key"; readonly line: number }
  /** A line of 16 empty slots. */
  | { readonly problem: "no_keys"; readonly line: number }
  /** An empty slot before a key. */
  | { readonly problem: "hole"; readonly line: number }
  /** A line before the last with an empty slot. */
  | { readonly problem: "short_batch"; readonly line: number }
  /** A key that an earlier slot of the file already holds. */
  | { readonly problem: "duplicate_key"; readonly line: number };

/** Why a batch file failed its check. */
export type VerifyProblem =
  | FileProblem
  /** The file's SHA-256 is not the one expected (`found` is the file's). */
  | { readonly problem: "sha256_differs"; readonly expected: string; readonly found: string }
  /** `--expect` was not 64 lowercase hex characters. */
  | { readonly problem: "bad_expected_sha256" }
  /** The manifest is not JSON of the shape this folder writes. */
  | { readonly problem: "bad_manifest"; readonly why: string }
  /** The manifest names another file: its SHA-256 is not this file's. */
  | { readonly problem: "manifest_sha256_differs"; readonly expected: string; readonly found: string }
  /** The manifest and the file disagree about a batch (`batch` from 1; 0 for the counts). */
  | { readonly problem: "manifest_differs"; readonly batch: number; readonly why: string };

const SHA256_HEX = /^[0-9a-f]{64}$/;
/** A field literal as this file writes it: decimal, no sign, no leading zero. At most 77 digits, which covers the field. */
const KEY = "(?:0|[1-9][0-9]{0,76})field";
const LINE = new RegExp(`^\\[${KEY}(?:, ${KEY}){${RESERVE_BATCH - 1}}\\]$`);

export const isSha256Hex = (value: unknown): value is string => typeof value === "string" && SHA256_HEX.test(value);

/**
 * The batch file and its manifest for batches of names, in the order given. Every batch but the
 * last must be full (16 names), every name valid, and no name may come twice.
 */
export async function buildBatchFile(batchesOfNames: readonly (readonly string[])[]): Promise<Result<BuiltBatchFile, BuildProblem>> {
  if (!Array.isArray(batchesOfNames) || batchesOfNames.length === 0) return fail({ problem: "no_batches" });
  const lines: string[] = [];
  const batches: Batch[] = [];
  const seen = new Set<bigint>();
  let program = "";
  let fn = "";
  for (let i = 0; i < batchesOfNames.length; i++) {
    const number = i + 1;
    const names = batchesOfNames[i]!;
    const call = reserveManyInputs(names);
    if (!call.ok) return fail({ problem: "bad_batch", batch: number, why: call.reason });
    if (names.length < RESERVE_BATCH && number < batchesOfNames.length) return fail({ problem: "short_batch", batch: number });
    const keys: bigint[] = [];
    for (const name of names) {
      const key = nameKey(name);
      if (!key.ok) return fail({ problem: "bad_batch", batch: number, why: key.reason });
      if (seen.has(key.value)) return fail({ problem: "duplicate_name", batch: number, name });
      seen.add(key.value);
      keys.push(key.value);
    }
    program = call.value.program;
    fn = call.value.function;
    lines.push(call.value.inputs[0]!);
    batches.push(Object.freeze({ number, keys: Object.freeze(keys), names: Object.freeze([...names]) }));
  }
  const text = `${lines.join("\n")}\n`;
  // What was just written must read back as itself: the reader below is the format's one definition.
  const back = parseBatchFile(text);
  if (!back.ok) return fail({ problem: "bad_batch", batch: "line" in back.reason ? back.reason.line : 0, why: back.reason.problem });
  const sha256 = await sha256Hex(text);
  const manifest = manifestText({ program, fn, sha256, batches, keys: seen.size });
  return ok({ text, sha256, batches: Object.freeze(batches), keys: seen.size, manifest, manifestSha256: await sha256Hex(manifest) });
}

/**
 * The batch file for the app's own list: `appReservationBatches()`, the app's own words first,
 * then the business list (packages/core/src/reservation_order.ts). The list is checked against
 * the app's own rule before a byte is written.
 */
export async function buildReservationBatchFile(): Promise<Result<BuiltBatchFile, BuildProblem>> {
  const batches = appReservationBatches(RESERVE_BATCH);
  if (!batches.ok) return fail({ problem: "not_the_list", why: batches.reason });
  const order = checkReservationOrder(batches.value.flat());
  if (!order.ok) return fail({ problem: "not_the_list", why: order.reason.problem, ...("name" in order.reason ? { name: order.reason.name } : {}) });
  return buildBatchFile(batches.value);
}

/** How many of the list's first names are the app's own words (they fill the first batches). */
export const appWordCount = (): number => appReservedWords().length;

function manifestText(m: { program: string; fn: string; sha256: string; batches: readonly Batch[]; keys: number }): string {
  const text = (value: string) => JSON.stringify(value);
  const head = [
    `  "format": ${BATCH_FILE_FORMAT},`,
    `  "program": ${text(m.program)},`,
    `  "function": ${text(m.fn)},`,
    `  "batch_size": ${RESERVE_BATCH},`,
    `  "names": ${m.keys},`,
    `  "batches": ${m.batches.length},`,
    `  "file": ${text(BATCH_FILE_NAME)},`,
    `  "sha256": ${text(m.sha256)},`,
    `  "batch": {`,
  ];
  const rows = m.batches.map((b) => {
    const names = (b.names ?? []).map(text).join(", ");
    const keys = b.keys.map((k) => text(`${k}field`)).join(", ");
    return `    "${b.number}": { "names": [${names}], "keys": [${keys}] }`;
  });
  return `{\n${head.join("\n")}\n${rows.join(",\n")}\n  }\n}\n`;
}

/**
 * Reads a batch file strictly: every line an array of 16 field literals written the one way this
 * folder writes them, keys first and empty slots after, no key twice, and only the last line
 * short. A text that passes is, byte for byte, what `buildBatchFile` would write for its keys.
 */
export function parseBatchFile(text: unknown): Result<Batch[], FileProblem> {
  if (typeof text !== "string" || text === "") return fail({ problem: "empty" });
  if (text.includes("\r") || !text.endsWith("\n")) return fail({ problem: "line_endings" });
  const lines = text.slice(0, -1).split("\n");
  if (lines.some((l) => l === "")) return fail({ problem: "line_endings" });
  const batches: Batch[] = [];
  const seen = new Set<bigint>();
  for (let i = 0; i < lines.length; i++) {
    const line = i + 1;
    const l = lines[i]!;
    if (!LINE.test(l)) return fail({ problem: "bad_line", line });
    const slots = l.slice(1, -1).split(", ").map((s) => BigInt(s.slice(0, -"field".length)));
    const keys: bigint[] = [];
    let empty = false;
    for (const slot of slots) {
      if (slot === 0n) {
        empty = true;
        continue;
      }
      if (empty) return fail({ problem: "hole", line });
      if (!keyLiteral(slot).ok) return fail({ problem: "bad_key", line });
      if (seen.has(slot)) return fail({ problem: "duplicate_key", line });
      seen.add(slot);
      keys.push(slot);
    }
    if (keys.length === 0) return fail({ problem: "no_keys", line });
    if (keys.length < RESERVE_BATCH && line < lines.length) return fail({ problem: "short_batch", line });
    batches.push(Object.freeze({ number: line, keys: Object.freeze(keys), names: null }));
  }
  return ok(batches);
}

type Manifest = { readonly sha256: string; readonly names: number; readonly batches: readonly { readonly names: readonly string[]; readonly keys: readonly bigint[] }[] };

const HEAD_KEYS = ["format", "program", "function", "batch_size", "names", "batches", "file", "sha256", "batch"];

function parseManifest(text: unknown): Result<Manifest, string> {
  if (typeof text !== "string") return fail("not_text");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail("not_json");
  }
  if (!isRecord(json) || !hasOnlyKeys(json, HEAD_KEYS)) return fail("wrong_members");
  if (json.format !== BATCH_FILE_FORMAT) return fail("unknown_format");
  if (json.batch_size !== RESERVE_BATCH) return fail("wrong_batch_size");
  if (!isSha256Hex(json.sha256)) return fail("bad_sha256");
  const count = json.batches;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1) return fail("bad_count");
  if (typeof json.names !== "number" || !Number.isSafeInteger(json.names)) return fail("bad_count");
  if (!isRecord(json.batch) || Object.keys(json.batch).length !== count) return fail("bad_count");
  const batches: { names: string[]; keys: bigint[] }[] = [];
  for (let number = 1; number <= count; number++) {
    const row: unknown = json.batch[String(number)];
    if (!isRecord(row) || !hasOnlyKeys(row, ["names", "keys"])) return fail("bad_batch");
    const { names, keys } = row;
    if (!Array.isArray(names) || !Array.isArray(keys) || names.length !== keys.length) return fail("bad_batch");
    const outNames: string[] = [];
    const outKeys: bigint[] = [];
    for (let i = 0; i < names.length; i++) {
      const name: unknown = names[i];
      const key: unknown = keys[i];
      if (typeof name !== "string" || typeof key !== "string" || !/^[1-9][0-9]{0,76}field$/.test(key)) return fail("bad_batch");
      outNames.push(name);
      outKeys.push(BigInt(key.slice(0, -"field".length)));
    }
    batches.push({ names: outNames, keys: outKeys });
  }
  return ok({ sha256: json.sha256, names: json.names, batches });
}

export type VerifyOptions = {
  /** The manifest's text, when there is one to check the file against. */
  readonly manifest?: string;
  /** The SHA-256 the file must have: the one written in the pull request that reviewed it. */
  readonly expect?: string;
};

/**
 * Checks a batch file read from disk before anything is done with it: it parses, its SHA-256 is
 * the one expected (when one is given), and, when a manifest is given, the manifest is this
 * file's (the same SHA-256, the same batches, the same keys, and every name's key computed again
 * here equals the key beside it). Gives the batches back, with their names when the manifest had
 * them.
 */
export async function verifyBatchFile(text: unknown, options: VerifyOptions = {}): Promise<Result<BatchFile, VerifyProblem>> {
  if (options.expect !== undefined && !isSha256Hex(options.expect)) return fail({ problem: "bad_expected_sha256" });
  const parsed = parseBatchFile(text);
  if (!parsed.ok) return parsed;
  const fileText = text as string;
  const sha256 = await sha256Hex(fileText);
  if (options.expect !== undefined && options.expect !== sha256) return fail({ problem: "sha256_differs", expected: options.expect, found: sha256 });
  let batches = parsed.value;
  const keys = batches.reduce((n, b) => n + b.keys.length, 0);
  if (options.manifest !== undefined) {
    const manifest = parseManifest(options.manifest);
    if (!manifest.ok) return fail({ problem: "bad_manifest", why: manifest.reason });
    if (manifest.value.sha256 !== sha256) return fail({ problem: "manifest_sha256_differs", expected: manifest.value.sha256, found: sha256 });
    if (manifest.value.batches.length !== batches.length || manifest.value.names !== keys) return fail({ problem: "manifest_differs", batch: 0, why: "counts" });
    const named: Batch[] = [];
    for (const batch of batches) {
      const row = manifest.value.batches[batch.number - 1]!;
      if (row.keys.length !== batch.keys.length || row.keys.some((k, i) => k !== batch.keys[i])) return fail({ problem: "manifest_differs", batch: batch.number, why: "keys" });
      for (let i = 0; i < row.names.length; i++) {
        const key = nameKey(row.names[i]!);
        if (!key.ok || key.value !== batch.keys[i]) return fail({ problem: "manifest_differs", batch: batch.number, why: "name_is_not_its_key" });
      }
      named.push(Object.freeze({ number: batch.number, keys: batch.keys, names: Object.freeze([...row.names]) }));
    }
    batches = named;
  }
  return ok({ text: fileText, sha256, batches: Object.freeze(batches), keys });
}

/** A problem as one plain line for a person. */
export function describeProblem(p: BuildProblem | VerifyProblem): string {
  switch (p.problem) {
    case "no_batches":
      return "There are no batches to write.";
    case "bad_batch":
      return `Batch ${p.batch} cannot be written: ${p.why}.`;
    case "short_batch":
      return "batch" in p ? `Batch ${p.batch} is not the last and has fewer than ${RESERVE_BATCH} names.` : `Line ${p.line} is not the last and has an empty slot.`;
    case "duplicate_name":
      return `Batch ${p.batch} holds "${p.name}", which an earlier slot already holds.`;
    case "not_the_list":
      return `The names are not the app's list in the app's order: ${p.why}${p.name === undefined ? "" : ` ("${p.name}")`}.`;
    case "empty":
      return "The batch file is empty or is not text.";
    case "line_endings":
      return "The batch file must end every line with one line feed, with no blank line and no carriage return.";
    case "bad_line":
      return `Line ${p.line} is not an array of ${RESERVE_BATCH} field literals as this folder writes them.`;
    case "bad_key":
      return `Line ${p.line} holds a key that is not below 2^248.`;
    case "no_keys":
      return `Line ${p.line} holds no key.`;
    case "hole":
      return `Line ${p.line} has an empty slot before a key.`;
    case "duplicate_key":
      return `Line ${p.line} holds a key that an earlier slot already holds.`;
    case "sha256_differs":
      return `The batch file's SHA-256 is ${p.found}, not the expected ${p.expected}.`;
    case "bad_expected_sha256":
      return "The expected SHA-256 must be 64 lowercase hex characters.";
    case "bad_manifest":
      return `The manifest is not one this folder writes: ${p.why}.`;
    case "manifest_sha256_differs":
      return `The manifest is for a file with SHA-256 ${p.expected}; this file's is ${p.found}.`;
    case "manifest_differs":
      return p.batch === 0 ? "The manifest and the file do not hold the same number of batches and keys." : `The manifest and the file differ at batch ${p.batch}: ${p.why}.`;
  }
}
