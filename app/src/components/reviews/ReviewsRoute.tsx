"use client";

import { AppShell } from "../app/AppShell";
import { useAccount } from "../app/session";
import { BlockTimesProvider } from "../when/When";
import { LiveReviews } from "./review_model";
import { ReviewsPage } from "./ReviewsPage";

// The "Reviews" route, on the open account (LiveReviews). Nothing here imports the sample fixture
// (sample.tsx): only a page added for screenshots does, never a route of the app.

function WithBlockTimes() {
  const { chain } = useAccount();
  return (
    <BlockTimesProvider chain={chain}>
      <ReviewsPage />
    </BlockTimesProvider>
  );
}

export function ReviewsRoute() {
  return (
    <AppShell place="inside">
      <LiveReviews>
        <WithBlockTimes />
      </LiveReviews>
    </AppShell>
  );
}
