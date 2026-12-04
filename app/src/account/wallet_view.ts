// What the Shield step says and offers in each of the wallet package's connection states: one
// plain line and the one next step. Pure, so every state is tested without a browser.

import type { ShieldState } from "@kalux/wallet";

export type WalletAction = "none" | "connect" | "get_shield" | "link" | "wait";

export type WalletView = {
  readonly tone: "info" | "warning" | "error" | "success";
  readonly message: string;
  readonly action: WalletAction;
  /** Where to get Shield, when it is missing. */
  readonly href?: string;
};

export type WalletWords = {
  readonly looking: string;
  readonly missing: string;
  readonly ready: string;
  readonly connecting: string;
  readonly connected: (address: string) => string;
  readonly refused: string;
  readonly failed: (message: string) => string;
  readonly wrongNetwork: (found: string, expected: string) => string;
  readonly disconnected: string;
  readonly accountChanged: string;
};

/** An address cut for reading: the start and the end, which a person can compare with Shield's. */
export function shortAddress(address: string): string {
  return address.length > 20 ? `${address.slice(0, 10)}...${address.slice(-6)}` : address;
}

export function walletView(state: ShieldState, words: WalletWords): WalletView {
  switch (state.status) {
    case "looking":
      return { tone: "info", message: words.looking, action: "wait" };
    case "missing":
      return { tone: "warning", message: words.missing, action: "get_shield", href: state.getShieldUrl };
    case "ready":
      return { tone: "info", message: words.ready, action: "connect" };
    case "connecting":
      return { tone: "info", message: words.connecting, action: "wait" };
    case "connected":
      return { tone: "success", message: words.connected(shortAddress(state.address)), action: "link" };
    case "refused":
      return { tone: "warning", message: words.refused, action: "connect" };
    case "connect_failed":
      return { tone: "error", message: words.failed(state.message), action: "connect" };
    case "wrong_network":
      return { tone: "warning", message: words.wrongNetwork(state.found, state.expected), action: "connect" };
    case "dropped":
      return { tone: "warning", message: state.cause === "account_changed" ? words.accountChanged : words.disconnected, action: "connect" };
  }
}
