import type { Metadata } from "next";
import { DirectoryPage } from "@/components/directory/DirectoryPage";
import { DIRECTORY } from "@/components/directory/copy";

export const metadata: Metadata = { title: DIRECTORY.title(DIRECTORY.directory.heading) };

export default function Page() {
  return <DirectoryPage />;
}
