import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { OPPORTUNITIES } from "@/components/opportunities/copy";
import { OpportunitiesHomeRoute } from "@/components/opportunities/OpportunitiesPages";

export const metadata: Metadata = { title: APP.title(OPPORTUNITIES.nav) };

export default function Page() {
  return <OpportunitiesHomeRoute />;
}
