"use client";

import { type ReactNode, Suspense } from "react";
import { useAddress } from "../address/useAddress";
import { AppShell } from "../app/AppShell";
import { THREAD_KEYS } from "./copy";
import { MessagesList, StartConversation, ThreadView, idFromQuery } from "./MessagesPages";
import { LiveMessages } from "./model";

// The three messages routes, each on the open account (LiveMessages). Nothing here imports the
// sample fixture (sample.tsx): only a page added for screenshots does, never a route of the app.

function Frame({ children }: { children: ReactNode }) {
  return (
    <AppShell place="inside">
      <LiveMessages>{children}</LiveMessages>
    </AppShell>
  );
}

export function MessagesListRoute() {
  return (
    <Frame>
      <MessagesList />
    </Frame>
  );
}

export function StartConversationRoute() {
  return (
    <Frame>
      <StartConversation />
    </Frame>
  );
}

/**
 * The conversation named after "#" in the address. Another id there (a link, Back, or an edit of
 * the address) opens that conversation afresh, with nothing kept from the one before.
 */
export function Thread() {
  const address = useAddress(THREAD_KEYS);
  if (address === null) return null;
  const id = idFromQuery(address.get("id"));
  return <ThreadView key={id ?? ""} id={id} />;
}

export function ThreadRoute() {
  return (
    <Frame>
      <Suspense fallback={null}>
        <Thread />
      </Suspense>
    </Frame>
  );
}
