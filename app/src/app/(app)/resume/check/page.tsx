import type { Metadata } from "next";
import { CheckPage } from "@/components/resume/CheckPage";
import { RESUME } from "@/components/resume/copy";

export const metadata: Metadata = { title: RESUME.title(RESUME.check.heading) };

export default function Page() {
  return <CheckPage />;
}
