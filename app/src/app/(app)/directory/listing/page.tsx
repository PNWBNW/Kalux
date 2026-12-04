import type { Metadata } from "next";
import { ListingPage } from "@/components/directory/ListingPage";
import { DIRECTORY } from "@/components/directory/copy";

export const metadata: Metadata = { title: DIRECTORY.title("A listing") };

export default function Page() {
  return <ListingPage />;
}
