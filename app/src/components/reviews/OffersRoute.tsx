"use client";

import { AppShell } from "../app/AppShell";
import { LiveOffers } from "./model";
import { OffersPage } from "./OfferPanel";

// The "Job offers" route, on the open account (LiveOffers). Nothing here imports the sample
// fixture (sample.tsx): only a page added for screenshots does, never a route of the app.

export function OffersRoute() {
  return (
    <AppShell place="inside">
      <LiveOffers>
        <OffersPage />
      </LiveOffers>
    </AppShell>
  );
}
