import type { Metadata } from "next";
import { NOT_FOUND } from "@/components/landing/copy";
import { NotFoundPage } from "@/components/landing/NotFoundPage";

// A wrong address. It names no canonical address, since it is not a copy of the front
// page, and the framework marks it noindex for search engines by itself.
export const metadata: Metadata = {
  title: NOT_FOUND.title,
  description: NOT_FOUND.text,
};

export default function NotFound() {
  return <NotFoundPage />;
}
