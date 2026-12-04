import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { MESSAGES } from "@/components/messages/copy";
import { MessagesListRoute } from "@/components/messages/MessagesRoute";

export const metadata: Metadata = { title: APP.title(MESSAGES.title) };

export default function Page() {
  return <MessagesListRoute />;
}
