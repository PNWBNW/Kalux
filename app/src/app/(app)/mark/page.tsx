import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { ASK } from "@/components/marks/ask_copy";
import { YourMarkRoute } from "@/components/marks/AskRoute";

export const metadata: Metadata = { title: APP.title(ASK.mine.title) };

export default function Page() {
  return <YourMarkRoute />;
}
