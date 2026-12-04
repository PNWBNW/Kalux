"use client";

import { useSearchParams } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { AppShell } from "../app/AppShell";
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

export function Thread() {
  const params = useSearchParams();
  return <ThreadView id={idFromQuery(params.get("id"))} />;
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
