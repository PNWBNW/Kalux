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

import { type Network, type ProgramName, type ProgramTable, isProgramName, programTable } from "@kalux/chain";
import { type ShieldPort, addressOf, onNetwork } from "./port";
import { shortMessage, walletRefusal } from "./wallet_errors";

export type RecordStatus = "all" | "unspent" | "spent";

export type RecordsResult =
  | { readonly ok: true; readonly value: { readonly address: string; readonly records: readonly unknown[] } }
  | { readonly ok: false; readonly reason: "unknown_program" | "bad_status" | "not_in_table" | "not_connected" | "wrong_network" | "bad_answer" }
  | { readonly ok: false; readonly reason: "declined" | "program_not_allowed" | "failed"; readonly message: string };

export type RecordsOptions = {
  readonly status?: RecordStatus;
  /** The program table; this network's table from @kalux/chain unless a test gives another. */
  readonly table?: ProgramTable;
};

/** The connected account's records of `program`, plaintexts included. Never rejects. */
export async function readRecords(port: ShieldPort, network: Network, program: ProgramName, options: RecordsOptions = {}): Promise<RecordsResult> {
  if (!isProgramName(program)) return { ok: false, reason: "unknown_program" };
  const entry = (options.table ?? programTable(network))[program];
  if (!entry?.present) return { ok: false, reason: "not_in_table" };
  const address = addressOf(port);
  if (address === null) return { ok: false, reason: "not_connected" };
  if (!onNetwork(port, network)) return { ok: false, reason: "wrong_network" };
  const status = options.status ?? "all";
  if (status !== "all" && status !== "unspent" && status !== "spent") return { ok: false, reason: "bad_status" };
  try {
    const records: unknown = await port.requestRecords(entry.id, true, status);
    if (!Array.isArray(records)) return { ok: false, reason: "bad_answer" };
    if (addressOf(port) !== address) return { ok: false, reason: "not_connected" };
    return { ok: true, value: { address, records: Object.freeze([...records]) } };
  } catch (error) {
    return { ok: false, reason: walletRefusal(error), message: shortMessage(error) };
  }
}
