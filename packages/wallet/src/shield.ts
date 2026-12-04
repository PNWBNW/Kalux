// The real Shield adapter, and which way the page can reach Shield.
//
// Shield only: no other wallet is offered. The adapter packages are pinned exactly in
// package.json (adapter-shield 1.5.0, wallet-standard 1.6.0, aleo-types 1.3.0; adapter-core 1.3.0
// comes in through adapter-shield). This package does not depend on adapter-react: its React
// provider keeps the chosen wallet's name in localStorage and disconnects when its props change
// identity, and this package keeps no storage at all.
//
// Two ways in:
// - "injected": the Shield extension on a computer, or Shield's own browser on a phone, puts
//   Shield into the page. This is the default and the only way in unless the app opts in to the
//   relay.
// - "relay": a plain phone browser pairs with the Shield app over Shield's relay
//   (wss://relay.shield.app). Off unless the app turns it on: the adapter then writes the
//   pairing (its channel key and secret, the address and the grant) to localStorage itself, under
//   its own keys, which rule K-07 does not allow without a decision.
// Anything else is "none": Shield cannot be reached from this page.

import { ShieldWalletAdapter } from "@provablehq/aleo-wallet-adapter-shield";
import { WalletReadyState } from "@provablehq/aleo-wallet-standard";
import type { ShieldPort } from "./port";

/** Where a person gets Shield (the extension for a computer, the app for a phone). */
export const SHIELD_SITE_URL = "https://www.shield.app/";

/** Shield's relay, the one host the released Shield app dials; the app's content security policy must allow it when the relay is on. */
export const SHIELD_RELAY_URL = "wss://relay.shield.app";

export type ShieldRoute = "injected" | "relay" | "none";

export type ShieldAdapterOptions = {
  /** The name Shield shows beside the page's origin when it asks for approval. Display only. */
  readonly appName?: string;
  /** An https address of the icon Shield shows beside the name. */
  readonly appIconUrl?: string;
  /** Let a plain phone browser pair with the Shield app over the relay. Off by default (see above). */
  readonly phoneRelay?: boolean;
};

/** The real adapter, passed to the rest of this package as it is. */
export function createShieldAdapter(options: ShieldAdapterOptions = {}): ShieldPort {
  return new ShieldWalletAdapter({
    remote: options.phoneRelay ? { relayUrl: SHIELD_RELAY_URL } : false,
    appName: options.appName ?? "Kalux",
    ...(options.appIconUrl ? { appIconUrl: options.appIconUrl } : {}),
  });
}

/** True on a phone, by the same test the adapter makes before it opens the Shield app. */
export function isPhone(userAgent: string | undefined = typeof navigator === "undefined" ? undefined : navigator.userAgent): boolean {
  return typeof userAgent === "string" && /android|iphone|ipad|ipod/i.test(userAgent);
}

/**
 * How this page can reach Shield. The adapter says LOADABLE wherever the relay is on, but only a
 * phone can act on the link that opens the Shield app, so a computer without the extension has
 * no way in.
 */
export function shieldRoute(readyState: WalletReadyState, phone: boolean, phoneRelay: boolean): ShieldRoute {
  if (readyState === WalletReadyState.INSTALLED) return "injected";
  if (readyState === WalletReadyState.LOADABLE && phone && phoneRelay) return "relay";
  return "none";
}
