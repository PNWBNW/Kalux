import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { ResponsesReceivedRoute } from "@/components/opportunities/ReceivedPages";
import { RECEIVED } from "@/components/opportunities/received_copy";

export const metadata: Metadata = { title: APP.title(RECEIVED.heading) };

export default function Page() {
  return <ResponsesReceivedRoute />;
}
