"use client";

import { type ReactNode, Suspense } from "react";
import { useAddress } from "../address/useAddress";
import { AppShell } from "../app/AppShell";
import { REQUEST_KEYS } from "./copy";
import { OneRequest, RequestsHome, WriteRequest, idFromQuery } from "./RequestsPages";
import { LiveRequests } from "./model";

// The three requests routes, each on the open account (LiveRequests). Nothing here imports the
// sample fixture (sample.tsx): only a page added for screenshots does, never a route of the app.

function Frame({ children }: { children: ReactNode }) {
  return (
    <AppShell place="inside">
      <LiveRequests>{children}</LiveRequests>
    </AppShell>
  );
}

export function RequestsHomeRoute() {
  return (
    <Frame>
      <RequestsHome />
    </Frame>
  );
}

export function WriteRequestRoute() {
  return (
    <Frame>
      <WriteRequest />
    </Frame>
  );
}

/**
 * The request named after "#" in the address. Another id there (a link, Back, or an edit of the
 * address) opens that request afresh, with nothing kept from the one before.
 */
export function OneRequestFromQuery() {
  const address = useAddress(REQUEST_KEYS);
  if (address === null) return null;
  const id = idFromQuery(address.get("id"));
  return <OneRequest key={id ?? ""} id={id} />;
}

export function OneRequestRoute() {
  return (
    <Frame>
      <Suspense fallback={null}>
        <OneRequestFromQuery />
      </Suspense>
    </Frame>
  );
}
