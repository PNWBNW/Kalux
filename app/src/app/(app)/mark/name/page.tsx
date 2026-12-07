import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { ASK } from "@/components/marks/ask_copy";
import { AskNameRoute } from "@/components/marks/AskRoute";

export const metadata: Metadata = { title: APP.title(ASK.askName.title) };

export default function Page() {
  return <AskNameRoute />;
}
