import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { REQUESTS } from "@/components/requests/copy";
import { WriteRequestRoute } from "@/components/requests/RequestsRoute";

export const metadata: Metadata = { title: APP.title(REQUESTS.write.heading) };

export default function Page() {
  return <WriteRequestRoute />;
}
