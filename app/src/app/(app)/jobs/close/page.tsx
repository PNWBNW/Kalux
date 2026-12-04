import type { Metadata } from "next";
import { ClosePostingPage } from "@/components/post/PostPages";
import { POST } from "@/components/post/copy";

export const metadata: Metadata = { title: POST.title(POST.close.heading) };

export default function Page() {
  return <ClosePostingPage />;
}
