"use client";

import { type ReactNode, Suspense } from "react";
import { useAddress } from "../address/useAddress";
import { AppShell } from "../app/AppShell";
import { CheckPageView, MinePage, ShowPageView } from "./HeldPages";
import { LiveHeld, useHeld } from "./held_model";

// The worker's three credentials routes (slice C5), each on the open account (LiveHeld). Nothing
// here imports the sample fixture (sample_held.tsx): only a page added for screenshots does.

function Frame({ children }: { children: ReactNode }) {
  return (
    <AppShell place="inside">
      <LiveHeld>{children}</LiveHeld>
    </AppShell>
  );
}

function Mine() {
  return <MinePage model={useHeld()} />;
}

/** The kept credential named after "#" (`id`, its reference in this account's vault). Another address opens the page afresh. */
function ShowFromAddress() {
  const model = useHeld();
  const address = useAddress();
  if (address === null) return null;
  const ref = address.get("id");
  return <ShowPageView key={ref ?? ""} model={model} credentialRef={ref} />;
}

function Check() {
  return <CheckPageView model={useHeld()} />;
}

export function HeldRoute() {
  return (
    <Frame>
      <Mine />
    </Frame>
  );
}

export function ShowCredentialRoute() {
  return (
    <Frame>
      <Suspense fallback={null}>
        <ShowFromAddress />
      </Suspense>
    </Frame>
  );
}

export function CheckCredentialRoute() {
  return (
    <Frame>
      <Check />
    </Frame>
  );
}
