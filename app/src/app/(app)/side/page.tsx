import type { Metadata } from "next";
import { SidePage } from "@/components/app/SidePage";
import { APP } from "@/components/app/copy";

export const metadata: Metadata = { title: APP.title("Your side") };

export default function Page() {
  return <SidePage />;
}
