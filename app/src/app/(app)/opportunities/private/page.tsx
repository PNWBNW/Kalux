import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { PrivateOpportunityRoute } from "@/components/opportunities/PrivatePages";
import { PRIVATE } from "@/components/opportunities/private_copy";

export const metadata: Metadata = { title: APP.title(PRIVATE.heading) };

export default function Page() {
  return <PrivateOpportunityRoute />;
}
