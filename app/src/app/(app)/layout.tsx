import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppRoot } from "@/components/app/AppRoot";

// The signed-in app: setup, logging in, the person's side and the account page. One root for all
// of them, so the open account stays open while the person moves between them.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppRoot>{children}</AppRoot>;
}
