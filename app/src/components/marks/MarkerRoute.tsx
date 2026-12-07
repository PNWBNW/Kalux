"use client";

import { AppShell } from "../app/AppShell";
import { MarkerPage } from "./MarkerPage";
import { LiveMarker } from "./marker_model";

// The route of "Check a business", on the open account (LiveMarker). Nothing here imports the
// sample fixture (marker_sample.tsx): only a page added for screenshots does, never a route.

export function MarkerRoute() {
  return (
    <AppShell place="inside">
      <LiveMarker>
        <MarkerPage />
      </LiveMarker>
    </AppShell>
  );
}
