import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { MARKER } from "@/components/marks/marker_copy";
import { MarkerRoute } from "@/components/marks/MarkerRoute";

export const metadata: Metadata = { title: APP.title(MARKER.title) };

export default function Page() {
  return <MarkerRoute />;
}
