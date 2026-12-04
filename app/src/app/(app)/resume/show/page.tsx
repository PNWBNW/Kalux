import type { Metadata } from "next";
import { ShowPage } from "@/components/resume/ShowPage";
import { RESUME } from "@/components/resume/copy";

export const metadata: Metadata = { title: RESUME.title(RESUME.show.heading) };

export default function Page() {
  return <ShowPage />;
}
