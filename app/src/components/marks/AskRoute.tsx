"use client";

import { type ReactNode, Suspense } from "react";
import { useAddress } from "../address/useAddress";
import { AppShell } from "../app/AppShell";
import { AskNamePage, YourMarkPage } from "./AskPages";
import { LiveMarkAsks } from "./ask_model";

// The two routes of asking for a name or a mark, each on the open account (LiveMarkAsks). Nothing
// here imports the sample fixture (sample.tsx): only a page added for screenshots does, never a
// route of the app.

function Frame({ children }: { children: ReactNode }) {
  return (
    <AppShell place="inside">
      <LiveMarkAsks>{children}</LiveMarkAsks>
    </AppShell>
  );
}

/** The name named after "#" in the address, if any. Another address opens the page afresh. */
export function AskNameFromAddress() {
  const address = useAddress();
  if (address === null) return null;
  const name = address.get("name") ?? "";
  return <AskNamePage key={name} initialName={name} />;
}

export function YourMarkRoute() {
  return (
    <Frame>
      <YourMarkPage />
    </Frame>
  );
}

export function AskNameRoute() {
  return (
    <Frame>
      <Suspense fallback={null}>
        <AskNameFromAddress />
      </Suspense>
    </Frame>
  );
}
