// What this package uses of a Shield wallet: a narrow slice of the pinned adapter's own interface
// (ShieldWalletAdapter from @provablehq/aleo-wallet-adapter-shield 1.5.0 has exactly these
// members, so the real adapter is passed in as it is, with no wrapper in between). The fake
// wallet (fake_wallet.ts) has the same members.
//
// What is left out cannot be reached through this package: deploying a program, decrypting a
// ciphertext, a transaction's transition view keys, the account's transaction history, balances
// and switching the wallet's network.

import { type Account, Network as WalletNetwork, type TransactionOptions, type TransactionStatusResponse } from "@provablehq/aleo-types";
import type { ConnectOptions, RecordStatusFilter, WalletDecryptPermission, WalletReadyState } from "@provablehq/aleo-wallet-standard";
import type { Network } from "@kalux/chain";

/** The adapter's events this package listens to. */
export type ShieldEvent = "readyStateChange" | "connect" | "disconnect" | "accountChange" | "networkChange";

// The adapter's emitter types each listener by its event; the store reads no listener argument.
type Listener = (...args: any[]) => void;

export type ShieldPort = {
  /** Whether Shield was found in the page (INSTALLED), can be paired over its relay (LOADABLE), or neither. */
  readonly readyState: WalletReadyState;
  readonly connected: boolean;
  /** The connected account; only its address is ever read. */
  readonly account?: Account | undefined;
  /** The network the wallet says it is on. */
  readonly network: WalletNetwork;
  connect(network: WalletNetwork, decryptPermission: WalletDecryptPermission, programs?: string[], options?: ConnectOptions): Promise<Account>;
  disconnect(): Promise<void>;
  /** Called by the write path only (send.ts). */
  executeTransaction(options: TransactionOptions): Promise<{ transactionId: string }>;
  transactionStatus(transactionId: string): Promise<TransactionStatusResponse>;
  signMessage(message: Uint8Array): Promise<Uint8Array>;
  requestRecords(program: string, includePlaintext: boolean, statusFilter?: RecordStatusFilter): Promise<unknown[]>;
  on(event: ShieldEvent, listener: Listener): unknown;
  off(event: ShieldEvent, listener: Listener): unknown;
};

/** True when the wallet says it is on this app's network. */
export const onNetwork = (port: Pick<ShieldPort, "network">, network: Network): boolean => String(port.network) === network.walletNetwork;

/** The connected account's address, or null. Public data: an address is all this package keeps. */
export function addressOf(port: Pick<ShieldPort, "connected" | "account">): string | null {
  if (!port.connected) return null;
  const address = port.account?.address;
  return typeof address === "string" && address !== "" ? address : null;
}

/** The adapter's value for this app's network, for connecting. */
export const walletNetworkOf = (network: Network): WalletNetwork => (network.walletNetwork === "mainnet" ? WalletNetwork.MAINNET : WalletNetwork.TESTNET);
