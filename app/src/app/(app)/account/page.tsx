import type { Metadata } from "next";
import { AccountPage } from "@/components/app/AccountPage";
import { APP } from "@/components/app/copy";

export const metadata: Metadata = { title: APP.title("Your account") };

export default function Page() {
  return <AccountPage />;
}
