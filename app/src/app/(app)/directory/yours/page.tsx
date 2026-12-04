import type { Metadata } from "next";
import { YourListingsPage } from "@/components/directory/YourListingsPage";
import { DIRECTORY } from "@/components/directory/copy";

export const metadata: Metadata = { title: DIRECTORY.title(DIRECTORY.yours.heading) };

export default function Page() {
  return <YourListingsPage />;
}
