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

import { type Network, type ProgramName, type RecordShape, deployedProgramId, isProgramName } from "@kalux/chain";
import { checkRecordText } from "./inputs";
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
 * From what readRecords gave for a record's program, the plaintexts that can go in as that record
 * input of a write: Shield calls the record by the shape's name, does not mark it spent, and its
 * plaintext passes checkRecordText and names `address` as owner. Everything else is left out
 * without a word, as junk is everywhere (anyone can send a record to any address). The texts are
 * as Shield gave them, in Shield's order.
 *
 * The member names read here (`recordName`, `recordPlaintext`, `spent`, `status`) are Shield's
 * own and not documented; a record with none of the two status members counts as unspent, and
 * the chain refuses a spent one whatever was said here.
 */
export function spendableRecords(records: readonly unknown[], shape: RecordShape, address: string): string[] {
  const out: string[] = [];
  if (!Array.isArray(records)) return out;
  for (const raw of records) {
    if (typeof raw !== "object" || raw === null) continue;
    const entry = raw as { recordName?: unknown; recordPlaintext?: unknown; spent?: unknown; status?: unknown };
    if (entry.recordName !== shape.record) continue;
    if (entry.spent === true || (typeof entry.status === "string" && entry.status.toLowerCase() !== "unspent")) continue;
    const checked = checkRecordText(entry.recordPlaintext, shape);
    if (!checked.ok || checked.owner !== address) continue;
    out.push(entry.recordPlaintext as string);
  }
  return out;
}
