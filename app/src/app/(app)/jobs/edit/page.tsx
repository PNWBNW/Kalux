import type { Metadata } from "next";
import { EditPostingPage } from "@/components/post/PostPages";
import { POST } from "@/components/post/copy";

export const metadata: Metadata = { title: POST.title(POST.edit.heading) };

export default function Page() {
  return <EditPostingPage />;
}
