"use client";

// The signed-in app's root: the vault on this device, the explorer client, the Shield wallet and
// the open account. All of it is made in the browser after the page loads, never while the static
// files are built, so the exported pages hold no state of anyone's.

import { createExplorer, pickNetwork } from "@kalux/chain";
import { PRODUCT_NAME } from "@kalux/core";
import { IndexedDbStore, type VaultContext, vaultContext } from "@kalux/vault";
import { ShieldProvider } from "@kalux/wallet";
import { type ReactNode, useEffect, useState } from "react";
import { APP } from "./copy";
import { SessionProvider } from "./session";

type Made = { vault: VaultContext; explorer: ReturnType<typeof createExplorer> };

function make(): Made {
  const network = pickNetwork(process.env.NEXT_PUBLIC_KALUX_NETWORK);
  return {
    vault: vaultContext({ store: new IndexedDbStore() }),
    explorer: createExplorer({ network, fetch: (url, init) => globalThis.fetch(url, init) }),
  };
}

export function AppRoot({ children }: { children: ReactNode }) {
  const [made, setMade] = useState<Made | null>(null);
  useEffect(() => setMade(make()), []);
  if (!made) return <Opening />;
  return (
    <ShieldProvider explorer={made.explorer} appName={PRODUCT_NAME}>
      <SessionProvider vault={made.vault} chain={{ explorer: made.explorer }}>
        {children}
      </SessionProvider>
    </ShieldProvider>
  );
}

/** What shows before the browser has opened the vault: a quiet line, and a note for a browser without script. */
export function Opening() {
  return (
    <div className="page py-16" aria-busy="true">
      <p className="text-muted needs-script">{APP.opening}</p>
      <noscript>
        <p className="max-w-text text-step-1">{APP.needsScript}</p>
      </noscript>
    </div>
  );
}
