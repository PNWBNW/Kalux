import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { MESSAGES } from "@/components/messages/copy";
import { StartConversationRoute } from "@/components/messages/MessagesRoute";

export const metadata: Metadata = { title: APP.title(MESSAGES.start.heading) };

export default function Page() {
  return <StartConversationRoute />;
}
