import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { OPPORTUNITIES } from "@/components/opportunities/copy";
import { EditOpportunityRoute } from "@/components/opportunities/OpportunitiesPages";

export const metadata: Metadata = { title: APP.title(OPPORTUNITIES.edit.heading) };

export default function Page() {
  return <EditOpportunityRoute />;
}
