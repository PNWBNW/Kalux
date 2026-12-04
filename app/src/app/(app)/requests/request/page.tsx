import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { REQUESTS } from "@/components/requests/copy";
import { OneRequestRoute } from "@/components/requests/RequestsRoute";

export const metadata: Metadata = { title: APP.title(REQUESTS.nav) };

export default function Page() {
  return <OneRequestRoute />;
}
