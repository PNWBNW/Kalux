import type { Metadata } from "next";
import { ResumePage } from "@/components/resume/ResumePage";
import { RESUME } from "@/components/resume/copy";

export const metadata: Metadata = { title: RESUME.title(RESUME.mine.heading) };

export default function Page() {
  return <ResumePage />;
}
