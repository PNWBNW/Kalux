// Whether this build can read marks at all: the one check a page makes before it loads the mark
// rule (standing.ts, with core's domain rule and its pinned suffix list), so a build without the
// marks program never loads it and never reads anything for a mark.

import { type ChainContext, MARKS_PROGRAM, NAMES_PROGRAM, type ProgramName, programTable } from "@kalux/chain";

/** Whether `program` is in the table `chain` reads by: its own, or the network's. */
export function programLive(chain: ChainContext, program: ProgramName): boolean {
  const table = chain.table ?? programTable(chain.explorer.network.name);
  return table[program].present;
}

/** False on both networks until the marks and names programs are deployed. */
export const marksLive = (chain: ChainContext | null): chain is ChainContext => chain !== null && programLive(chain, MARKS_PROGRAM) && programLive(chain, NAMES_PROGRAM);

/** Whether the names program can be read (the profile's D14 line needs only it). */
export const namesLive = (chain: ChainContext | null): chain is ChainContext => chain !== null && programLive(chain, NAMES_PROGRAM);
