import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { HELD } from "@/components/credentials/held_copy";
import { CheckCredentialRoute } from "@/components/credentials/HeldRoute";

export const metadata: Metadata = { title: APP.title(HELD.check.heading) };

export default function Page() {
  return <CheckCredentialRoute />;
}
