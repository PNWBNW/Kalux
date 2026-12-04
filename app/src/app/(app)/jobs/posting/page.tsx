import type { Metadata } from "next";
import { PostingPage } from "@/components/jobs/PostingPage";
import { JOBS } from "@/components/jobs/copy";

export const metadata: Metadata = { title: JOBS.title("A job posting") };

export default function Page() {
  return <PostingPage />;
}
