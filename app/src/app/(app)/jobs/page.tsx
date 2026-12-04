import type { Metadata } from "next";
import { BoardPage } from "@/components/jobs/BoardPage";
import { JOBS } from "@/components/jobs/copy";

export const metadata: Metadata = { title: JOBS.title(JOBS.board.heading) };

export default function Page() {
  return <BoardPage />;
}
