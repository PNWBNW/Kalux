import type { Metadata } from "next";
import { PostJobPage } from "@/components/post/PostPages";
import { POST } from "@/components/post/copy";

export const metadata: Metadata = { title: POST.title(POST.form.heading) };

export default function Page() {
  return <PostJobPage />;
}
