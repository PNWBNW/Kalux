// For the tests only: a scripted explorer, a program table with the names program present, and a
// quick vault context. Nothing shipped imports this file.

import { type Explorer, type FetchLike, NAMES_MAPPINGS, NAMES_PROGRAM, type ProgramTable, NETWORKS, buildProgramTable, createExplorer } from "@kalux/chain";
import { MemoryStore, type VaultContext, vaultContext } from "@kalux/vault";

/** Answers by path after the network's base, as namesPath builds them. Unknown paths answer `200 null`. */
export type Script = Readonly<Record<string, unknown>>;

export function scriptedExplorer(script: Script = {}): { explorer: Explorer; asked: string[] } {
  const asked: string[] = [];
  const base = `${NETWORKS.testnet.explorerBase}/`;
  const fetch: FetchLike = async (url) => {
    const path = decodeURIComponent(url.startsWith(base) ? url.slice(base.length) : url);
    asked.push(path);
    const body = Object.hasOwn(script, path) ? script[path] : null;
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  const explorer = createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, cacheMs: { mapping: 0, height: 0 } });
  return { explorer, asked };
}

/** A testnet table in which the names program is deployed (the edition and hash are made up: no write reads them here). */
export const NAMES_LIVE: ProgramTable = buildProgramTable("testnet", { [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) } });

const namesEntry = NAMES_LIVE[NAMES_PROGRAM];

/** The names program's id in NAMES_LIVE, as the explorer is asked for it. */
export const NAMES_ID: string = namesEntry.present ? namesEntry.id : "";

/** The explorer path of one key of one of the names program's mappings. */
export const namesPath = (mapping: keyof typeof NAMES_MAPPINGS, key: string): string => `program/${NAMES_ID}/mapping/${mapping}/${key}`;

/** A vault in memory, with this device's real key derivation (600,000 rounds). */
export function memoryVault(now = () => 1_700_000_000_000): VaultContext {
  return vaultContext({ store: new MemoryStore(), now });
}

/** A strong passphrase for the tests. */
export const PASSPHRASE = "copper lantern river meadow";

/** Two valid Aleo addresses. */
export const ADDRESS_A = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
export const ADDRESS_B = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
