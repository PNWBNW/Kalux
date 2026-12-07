import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { HELD } from "@/components/credentials/held_copy";
import { HeldRoute } from "@/components/credentials/HeldRoute";

export const metadata: Metadata = { title: APP.title(HELD.mine.heading) };

export default function Page() {
  return <HeldRoute />;
}
