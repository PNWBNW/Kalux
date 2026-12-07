"use client";

import { type ReactNode, Suspense } from "react";
import { useAddress } from "../address/useAddress";
import { AppShell } from "../app/AppShell";
import { VouchPage, VouchedPage, vouchTarget } from "./CredentialsPages";
import { LiveCredentials } from "./model";

// The two credentials routes, each on the open account (LiveCredentials). The panel in a
// conversation is the messages thread route's (../messages/MessagesRoute.tsx). Nothing here imports
// the sample fixture (sample.tsx): only a page added for screenshots does, never a route of the app.

function Frame({ children }: { children: ReactNode }) {
  return (
    <AppShell place="inside">
      <LiveCredentials>{children}</LiveCredentials>
    </AppShell>
  );
}

/**
 * The request named after "#" in the address: its conversation (`id`), the request and, when
 * replacing, the credential replaced. Another address opens the page afresh.
 */
export function VouchFromAddress() {
  const address = useAddress();
  if (address === null) return null;
  const target = vouchTarget((k) => address.get(k));
  return <VouchPage key={target ? `${target.id}/${target.request}/${target.replaces ?? ""}` : ""} target={target} />;
}

export function VouchRoute() {
  return (
    <Frame>
      <Suspense fallback={null}>
        <VouchFromAddress />
      </Suspense>
    </Frame>
  );
}

export function VouchedRoute() {
  return (
    <Frame>
      <VouchedPage />
    </Frame>
  );
}
