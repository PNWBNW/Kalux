// The two Aleo networks this app knows, and the one place their addresses are written.

import { ChainError } from "./result";

export type NetworkName = "testnet" | "mainnet";

export type Network = {
  readonly name: NetworkName;
  /** The explorer's REST base for this network; every read is `<base>/<path>`. */
  readonly explorerBase: string;
  /** What the Shield wallet adapter is told the network is. */
  readonly walletNetwork: NetworkName;
  /** The number Aleo's own tools use for the network (`--network 1` is testnet). */
  readonly networkId: 0 | 1;
  /**
   * The timestamp in the network's first block (height 0), whole seconds since 1970 UTC. No block
   * of the network can be older, so a block time before it is not one of this network's.
   */
  readonly genesisTimestamp: number;
};

const EXPLORER_ORIGIN = "https://api.explorer.provable.com";

// The genesis timestamps were read from the explorer on 2026-12-04: `block/0` answers
// `header.metadata.timestamp` 1715776496 on testnet (2024-05-15) and 1725462000 on mainnet
// (2024-09-04 UTC).
export const NETWORKS: Readonly<Record<NetworkName, Network>> = Object.freeze({
  testnet: Object.freeze({ name: "testnet", explorerBase: `${EXPLORER_ORIGIN}/v2/testnet`, walletNetwork: "testnet", networkId: 1, genesisTimestamp: 1_715_776_496 }),
  mainnet: Object.freeze({ name: "mainnet", explorerBase: `${EXPLORER_ORIGIN}/v2/mainnet`, walletNetwork: "mainnet", networkId: 0, genesisTimestamp: 1_725_462_000 }),
});

/** The origin every explorer read goes to, for the app's content security policy. */
export const EXPLORER_ORIGINS: readonly string[] = [EXPLORER_ORIGIN];

export const DEFAULT_NETWORK: NetworkName = "testnet";

/**
 * The network named by a build-time setting. Unset or empty means testnet. Any other value than
 * "testnet" or "mainnet" is a mistake in the build's settings and throws, rather than quietly
 * reading the wrong network.
 */
export function pickNetwork(setting: string | undefined | null): Network {
  const value = (setting ?? "").trim();
  if (value === "") return NETWORKS[DEFAULT_NETWORK];
  if (value === "testnet" || value === "mainnet") return NETWORKS[value];
  throw new ChainError("unknown_network", `The network setting must be "testnet" or "mainnet"`);
}
