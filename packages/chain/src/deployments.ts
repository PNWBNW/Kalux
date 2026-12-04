// What is deployed, per network: the one data file the program table is built from.
//
// TODAY NOTHING IS DEPLOYED, on either network, so both lists are empty.
//
// When a program is deployed, add one line under its network, for example
//
//   kalux_names_v1: { edition: 0, sha256: "<64 lowercase hex characters>" },
//
// where `edition` is the explorer's `/program/<id>/latest_edition` and `sha256` is the SHA-256 of
// the UTF-8 text `/program/<id>` returns. Both are required: the type refuses a line with one
// missing, and program_table.ts checks the values again when it loads. A program not listed is
// absent, and the app hides what depends on it.

import type { Deployment, ProgramName } from "./program_names";

export const DEPLOYMENTS: {
  readonly testnet: Readonly<Partial<Record<ProgramName, Deployment>>>;
  readonly mainnet: Readonly<Partial<Record<ProgramName, Deployment>>>;
} = {
  testnet: {},
  mainnet: {},
};
