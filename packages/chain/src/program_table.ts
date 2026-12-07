// The program table: for each network, each of this app's programs is either absent or present
// with its program id, its pinned edition and the SHA-256 of its text. Built from deployments.ts
// and checked when it loads, so a table filled in half way stops the app at once rather than
// letting a write go out unpinned.

import { DEPLOYMENTS } from "./deployments";
import type { Network, NetworkName } from "./networks";
import { type Deployment, PROGRAM_NAMES, type ProgramName, isProgramName } from "./program_names";
import { ChainError } from "./result";

export type ProgramEntry =
  | { readonly name: ProgramName; readonly present: false }
  | { readonly name: ProgramName; readonly present: true; readonly id: string; readonly edition: number; readonly sha256: string };

export type ProgramTable = Readonly<Record<ProgramName, ProgramEntry>>;

const SHA256_HEX = /^[0-9a-f]{64}$/;
const MAX_EDITION = 0xffff;

/**
 * Aleo's own credits program, which pays every fee. It is not one of this app's programs and is
 * not in the table: the wallet asks Shield to allow it at connect, beside the table's programs.
 * The only id of a program outside this app's table that this app writes out.
 */
export const CREDITS_PROGRAM_ID = "credits.aleo";

/**
 * The programs' admin account: the address every program's constructor names in `@admin` (Joshua's
 * dedicated admin account, given 2026-12-04; a public address, never a key). A reader's page says
 * so when this account is the one acting, as the credentials reader does of an issuer.
 * `program_table.test.ts` holds it to every annotation and to `programs/run_tests.py`.
 */
export const ADMIN_ACCOUNT = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z";

/** A program's id on chain: its name and `.aleo`. */
export const programId = (name: ProgramName): string => `${name}.aleo`;

/**
 * The table for one network from a deployments list. Throws ChainError when the list names a
 * program this app does not know, or a deployment lacks a whole-number edition or a SHA-256.
 */
export function buildProgramTable(network: NetworkName, deployed: Readonly<Partial<Record<string, Deployment>>>): ProgramTable {
  if (typeof deployed !== "object" || deployed === null) throw new ChainError("bad_program_table", `The ${network} deployments are not a list`);
  for (const name of Object.keys(deployed)) {
    if (!isProgramName(name)) throw new ChainError("bad_program_table", `The ${network} deployments name an unknown program`);
  }
  const table = {} as Record<ProgramName, ProgramEntry>;
  for (const name of PROGRAM_NAMES) {
    const d = deployed[name];
    if (d === undefined) {
      table[name] = Object.freeze({ name, present: false as const });
      continue;
    }
    if (typeof d !== "object" || d === null) throw new ChainError("bad_program_table", `${name} on ${network}: not a deployment`);
    const { edition, sha256 } = d as Partial<Deployment>;
    if (typeof edition !== "number" || !Number.isInteger(edition) || edition < 0 || edition > MAX_EDITION) {
      throw new ChainError("bad_program_table", `${name} on ${network}: a deployed program needs its edition`);
    }
    if (typeof sha256 !== "string" || !SHA256_HEX.test(sha256)) {
      throw new ChainError("bad_program_table", `${name} on ${network}: a deployed program needs the SHA-256 of its text`);
    }
    table[name] = Object.freeze({ name, present: true as const, id: programId(name), edition, sha256 });
  }
  return Object.freeze(table);
}

const TABLES: Readonly<Record<NetworkName, ProgramTable>> = Object.freeze({
  testnet: buildProgramTable("testnet", DEPLOYMENTS.testnet),
  mainnet: buildProgramTable("mainnet", DEPLOYMENTS.mainnet),
});

/** The table for a network. */
export const programTable = (network: Network | NetworkName): ProgramTable => TABLES[typeof network === "string" ? network : network.name];

/** One program's entry on a network. */
export const programEntry = (network: Network | NetworkName, name: ProgramName): ProgramEntry => programTable(network)[name];

/** True when the program is deployed on the network. Today it is false for every program on both. */
export const isDeployed = (network: Network | NetworkName, name: ProgramName): boolean => programEntry(network, name).present;

/** The program id to call, or null when the program is not deployed there. */
export function deployedProgramId(network: Network | NetworkName, name: ProgramName): string | null {
  const entry = programEntry(network, name);
  return entry.present ? entry.id : null;
}
