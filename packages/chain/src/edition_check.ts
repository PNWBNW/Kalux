// The pinned-edition check of rule K-09, run before every signature.
//
// A program that can be upgraded in place may change what a function does under the same name,
// and a wallet proves against whatever is on chain without saying which edition that is. So before
// a write, each program it will call is read from the explorer: its latest edition, and the SHA-256
// of its text. Both must equal the program table's pins. Anything else refuses the write: a program
// the table lists as absent, a program the explorer does not have, a different edition, a different
// text, or a read that failed. An explorer that cannot be reached refuses too: nothing is signed
// unchecked.
//
// Every read here is fresh (never from the cache), and the check runs right before the wallet is
// asked. It trusts the one explorer it reads. An honest explorer's report of an upgrade refuses the
// write. A misreport can make the app refuse. A dishonest explorer could also report the pinned
// edition and text while the chain holds another, and this check would not see it: there is no
// second source yet. Nor can it see an upgrade in the seconds between the check and the network
// taking the transaction.

import type { Explorer, ReadFailure } from "./explorer";
import { PROGRAM_NAMES, type ProgramName } from "./program_names";
import { programEntry } from "./program_table";
import { fail, ok } from "./result";
import { sha256Hex } from "./sha256";

export type EditionProblem =
  | { readonly program: ProgramName; readonly reason: "not_deployed" }
  | { readonly program: ProgramName; readonly reason: "absent_on_chain" }
  | { readonly program: ProgramName; readonly reason: "wrong_edition"; readonly expected: number; readonly found: number }
  | { readonly program: ProgramName; readonly reason: "wrong_text"; readonly expected: string; readonly found: string }
  | { readonly program: ProgramName; readonly reason: "read_failed"; readonly failure: ReadFailure };

export type EditionCheckFailure = { readonly ok: false; readonly reason: "refused"; readonly problems: readonly EditionProblem[] } | { readonly ok: false; readonly reason: "nothing_to_check" | "unknown_program" };

export type EditionCheck = { readonly ok: true; readonly value: readonly ProgramName[] } | EditionCheckFailure;

async function checkOne(explorer: Explorer, name: ProgramName, signal: AbortSignal | undefined): Promise<EditionProblem | null> {
  const entry = programEntry(explorer.network, name);
  if (!entry.present) return { program: name, reason: "not_deployed" };
  const options = { fresh: true, ...(signal ? { signal } : {}) };
  const [edition, text] = await Promise.all([explorer.programEdition(entry.id, options), explorer.programText(entry.id, options)]);
  if (!edition.ok) return { program: name, reason: "read_failed", failure: edition };
  if (!text.ok) return { program: name, reason: "read_failed", failure: text };
  if (!edition.value.present || !text.value.present) return { program: name, reason: "absent_on_chain" };
  if (edition.value.edition !== entry.edition) return { program: name, reason: "wrong_edition", expected: entry.edition, found: edition.value.edition };
  const digest = await sha256Hex(text.value.text);
  if (digest !== entry.sha256) return { program: name, reason: "wrong_text", expected: entry.sha256, found: digest };
  return null;
}

/**
 * Checks every program a write will call against the table, on the explorer's network. Answers
 * ok with the programs checked, or a refusal listing every problem found. Never throws.
 */
export async function checkEditions(explorer: Explorer, programs: readonly ProgramName[], options: { readonly signal?: AbortSignal } = {}): Promise<EditionCheck> {
  try {
    if (!Array.isArray(programs) || programs.length === 0) return fail("nothing_to_check");
    if (programs.some((p) => !(PROGRAM_NAMES as readonly string[]).includes(p))) return fail("unknown_program");
    const unique = [...new Set(programs)];
    const found = await Promise.all(unique.map((name) => checkOne(explorer, name, options.signal)));
    const problems = found.filter((p): p is EditionProblem => p !== null);
    if (problems.length > 0) return { ok: false, reason: "refused", problems };
    return ok(unique);
  } catch {
    return { ok: false, reason: "refused", problems: programs.filter((p): p is ProgramName => (PROGRAM_NAMES as readonly string[]).includes(p)).map((program) => ({ program, reason: "read_failed" as const, failure: { ok: false as const, reason: "unexpected" as const, attempts: 0 } })) };
  }
}
