import type { Metadata } from "next";
import { ApplicationsPage } from "@/components/apply/ApplicationsPage";
import { APPLY } from "@/components/apply/copy";
import { JOBS } from "@/components/jobs/copy";

export const metadata: Metadata = { title: JOBS.title(APPLY.mine.heading) };

export default function Page() {
  return <ApplicationsPage />;
}
