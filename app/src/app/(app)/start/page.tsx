import type { Metadata } from "next";
import { SetupFlow } from "@/components/app/SetupFlow";
import { APP } from "@/components/app/copy";

export const metadata: Metadata = { title: APP.title("Create an account") };

export default function Page() {
  return <SetupFlow />;
}
