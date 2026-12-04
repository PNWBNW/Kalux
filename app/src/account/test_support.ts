// For the tests only: a scripted explorer, a program table with the names program present, and a
// quick vault context. Nothing shipped imports this file.

import { type Explorer, type FetchLike, type ProgramTable, NETWORKS, buildProgramTable, createExplorer } from "@kalux/chain";
import { MemoryStore, type VaultContext, vaultContext } from "@kalux/vault";

/** Answers by path after the network's base, e.g. "program/kalux_names_v1.aleo/mapping/owner_of/6513249field". Unknown paths answer `200 null`. */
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
export const NAMES_LIVE: ProgramTable = buildProgramTable("testnet", { kalux_names_v1: { edition: 0, sha256: "0".repeat(64) } });

/** A vault in memory, with this device's real key derivation (600,000 rounds). */
export function memoryVault(now = () => 1_700_000_000_000): VaultContext {
  return vaultContext({ store: new MemoryStore(), now });
}

/** A strong passphrase for the tests. */
export const PASSPHRASE = "copper lantern river meadow";

/** Two valid Aleo addresses. */
export const ADDRESS_A = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
export const ADDRESS_B = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
