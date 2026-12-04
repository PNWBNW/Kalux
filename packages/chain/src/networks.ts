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
};

const EXPLORER_ORIGIN = "https://api.explorer.provable.com";

export const NETWORKS: Readonly<Record<NetworkName, Network>> = Object.freeze({
  testnet: Object.freeze({ name: "testnet", explorerBase: `${EXPLORER_ORIGIN}/v2/testnet`, walletNetwork: "testnet", networkId: 1 }),
  mainnet: Object.freeze({ name: "mainnet", explorerBase: `${EXPLORER_ORIGIN}/v2/mainnet`, walletNetwork: "mainnet", networkId: 0 }),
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
