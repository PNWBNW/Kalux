import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { YourResponsesRoute } from "@/components/opportunities/BoardPages";
import { RESPOND } from "@/components/opportunities/respond_copy";

export const metadata: Metadata = { title: APP.title(RESPOND.sent.heading) };

export default function Page() {
  return <YourResponsesRoute />;
}
