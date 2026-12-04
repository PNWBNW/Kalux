import type { Metadata } from "next";
import { YourPostingsPage } from "@/components/jobs/YourPostingsPage";
import { JOBS } from "@/components/jobs/copy";

export const metadata: Metadata = { title: JOBS.title(JOBS.yours.heading) };

export default function Page() {
  return <YourPostingsPage />;
}
