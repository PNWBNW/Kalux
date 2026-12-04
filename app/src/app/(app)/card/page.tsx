import type { Metadata } from "next";
import { CardPage } from "@/components/directory/CardPage";
import { DIRECTORY } from "@/components/directory/copy";

export const metadata: Metadata = { title: DIRECTORY.title(DIRECTORY.ownCard.heading) };

export default function Page() {
  return <CardPage />;
}
