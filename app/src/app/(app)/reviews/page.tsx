import type { Metadata } from "next";
import { APP } from "@/components/app/copy";
import { REVIEWS } from "@/components/reviews/review_copy";
import { ReviewsRoute } from "@/components/reviews/ReviewsRoute";

export const metadata: Metadata = { title: APP.title(REVIEWS.nav) };

export default function Page() {
  return <ReviewsRoute />;
}
