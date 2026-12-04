import type { Metadata } from "next";
import { ProfilePage } from "@/components/directory/ProfilePage";
import { DIRECTORY } from "@/components/directory/copy";

export const metadata: Metadata = { title: DIRECTORY.title("A profile") };

export default function Page() {
  return <ProfilePage />;
}
