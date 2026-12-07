import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { OPPORTUNITIES } from "@/components/opportunities/copy";
import { YourOpportunitiesRoute } from "@/components/opportunities/OpportunitiesPages";

export const metadata: Metadata = { title: APP.title(OPPORTUNITIES.yours.heading) };

export default function Page() {
  return <YourOpportunitiesRoute />;
}
