import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { CREDENTIALS } from "@/components/credentials/copy";
import { VouchRoute } from "@/components/credentials/CredentialsRoute";

export const metadata: Metadata = { title: APP.title(CREDENTIALS.vouch.heading) };

export default function Page() {
  return <VouchRoute />;
}
