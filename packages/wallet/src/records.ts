// Reading the connected account's records of one of this app's programs through Shield, with
// their plaintexts, for letters later.
//
// The records are handed to the caller as Shield gives them: the shape of each record is Shield's
// own and is not checked here, so the caller reads each one defensively and ignores what it does
// not expect. Anyone can send a record to any address, so a record's presence says nothing about
// who sent it. Nothing here stores, caches or logs a record.
//
// With the default "upon_request" decrypt choice (connection.ts), Shield asks the person before it
// returns plaintexts. The adapter takes no page, cursor or height: each read returns every record
// Shield holds for the program.

import { type Network, type NetworkName, type ProgramName, type RecordShape, deployedProgramId, isProgramName } from "@kalux/chain";
import { type ShieldRecord, checkRecordInput } from "./inputs";
import { type ShieldPort, addressOf, onNetwork } from "./port";
import { shortMessage, walletRefusal } from "./wallet_errors";

export type RecordStatus = "all" | "unspent" | "spent";

export type RecordsResult =
  | { readonly ok: true; readonly value: { readonly address: string; readonly records: readonly unknown[] } }
  | { readonly ok: false; readonly reason: "unknown_program" | "bad_status" | "not_in_table" | "not_connected" | "wrong_network" | "bad_answer" }
  | { readonly ok: false; readonly reason: "declined" | "program_not_allowed" | "failed"; readonly message: string };

export type RecordsOptions = {
  readonly status?: RecordStatus;
};

/**
 * The connected account's records of `program`, plaintexts included. The program id Shield is
 * asked for comes from @kalux/chain's table for the network, never from the caller. Never rejects.
 */
export async function readRecords(port: ShieldPort, network: Network, program: ProgramName, options: RecordsOptions = {}): Promise<RecordsResult> {
  if (!isProgramName(program)) return { ok: false, reason: "unknown_program" };
  const id = deployedProgramId(network, program);
  if (id === null) return { ok: false, reason: "not_in_table" };
  const address = addressOf(port);
  if (address === null) return { ok: false, reason: "not_connected" };
  if (!onNetwork(port, network)) return { ok: false, reason: "wrong_network" };
  const status = options.status ?? "all";
  if (status !== "all" && status !== "unspent" && status !== "spent") return { ok: false, reason: "bad_status" };
  try {
    const records: unknown = await port.requestRecords(id, true, status);
    if (!Array.isArray(records)) return { ok: false, reason: "bad_answer" };
    if (addressOf(port) !== address) return { ok: false, reason: "not_connected" };
    return { ok: true, value: { address, records: Object.freeze([...records]) } };
  } catch (error) {
    return { ok: false, reason: walletRefusal(error), message: shortMessage(error) };
  }
}

/**
 * From what readRecords gave for a record's program, the records that can go in as that record
 * input of a write, as the write path wants them: each passes checkRecordInput (Shield says it is
 * of the shape's program on this network and by the shape's name, does not mark it spent, and its
 * plaintext is well formed with the shape's members) and its plaintext names `address` as owner.
 * Everything else is left out without a word, as junk is everywhere (anyone can send a record to
 * any address). A record Shield lists more than once (the same plaintext, whatever its line breaks
 * and spaces) is given once, as Shield first listed it. Each is a frozen copy of the members the
 * write path reads, in Shield's order.
 *
 * The member names read here (`programName`, `recordName`, `recordPlaintext`, `spent`, `status`)
 * are Shield's own and not documented; a record with neither status member counts as unspent, one
 * with a mark this package does not read as unspent is left out, and the chain refuses a spent one
 * whatever was said here.
 */
export function spendableRecords(records: readonly unknown[], shape: RecordShape, address: string, network: Network | NetworkName): ShieldRecord[] {
  const out: ShieldRecord[] = [];
  if (!Array.isArray(records)) return out;
  const programId = deployedProgramId(network, shape.program);
  // Shield may list one record twice (two scans of the chain): one entry for each plaintext, read without its layout.
  const seen = new Set<string>();
  for (const raw of records) {
    const checked = checkRecordInput(raw, shape, programId);
    if (!checked.ok || checked.owner !== address) continue;
    const key = checked.plaintext.replace(/\s+/g, "");
    if (seen.has(key)) continue;
    seen.add(key);
    const entry = raw as ShieldRecord;
    out.push(Object.freeze({ programName: entry.programName, recordName: entry.recordName, recordPlaintext: checked.plaintext, ...(entry.spent === undefined ? {} : { spent: entry.spent }), ...(entry.status === undefined ? {} : { status: entry.status }) }));
  }
  return out;
}
