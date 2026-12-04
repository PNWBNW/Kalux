import type { Metadata } from "next";
import { LoginPage } from "@/components/app/LoginPage";
import { APP } from "@/components/app/copy";

export const metadata: Metadata = { title: APP.title("Log in") };

export default function Page() {
  return <LoginPage />;
}
