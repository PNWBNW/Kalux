import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { OFFERS } from "@/components/reviews/copy";
import { OffersRoute } from "@/components/reviews/OffersRoute";

export const metadata: Metadata = { title: APP.title(OFFERS.nav) };

export default function Page() {
  return <OffersRoute />;
}
