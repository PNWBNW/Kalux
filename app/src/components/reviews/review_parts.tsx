"use client";

// The parts a review is drawn with, on the "Reviews" page and on a business's profile: its stars,
// its tags, its words, the label every review carries, when it was written, and the business's
// reply. Nothing here names who wrote it: a review is drawn from what the chain holds, which is
// never the writer's account.

import { BriefcaseBusiness, Star } from "lucide-react";
import type { ReactNode } from "react";
import type { ReviewTag } from "@kalux/core";
import type { ShownReview } from "../../reviews/profile";
import { Chip } from "../ui/Tag";
import { Ago } from "../when/When";
import { REVIEWS, REVIEW_LABEL, tagLabel } from "./review_copy";

export const TEXTAREA =
  "mt-2 block w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger disabled:opacity-45";
export const LINK = "inline-flex min-h-11 items-center text-step--1 font-semibold text-primary underline-offset-4 hover:underline";

/** How an action ended, as one line under it. */
export function ActLine({ result }: { result: { readonly ok: boolean; readonly line: string } | null }) {
  if (!result) return null;
  return (
    <p role={result.ok ? "status" : "alert"} className={`mt-3 max-w-text text-step--1 font-medium ${result.ok ? "text-text" : "text-danger"}`}>
      {result.line}
    </p>
  );
}

/** Five stars, the first `n` filled, read out as "n of 5 stars"; `hidden` when words beside them carry the number. */
export function Stars({ n, size = 18, hidden = false }: { n: number; size?: number; hidden?: boolean }) {
  const label = hidden ? { "aria-hidden": true as const } : { role: "img", "aria-label": REVIEWS.stars.of(n) };
  return (
    <span className="inline-flex items-center gap-0.5 text-primary" {...label}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} aria-hidden="true" size={size} strokeWidth={1.75} fill={i <= n ? "currentColor" : "none"} />
      ))}
    </span>
  );
}

export function TagChips({ tags }: { tags: readonly ReviewTag[] }) {
  if (tags.length === 0) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {tags.map((t) => (
        <li key={t}>
          <Chip>{tagLabel(t)}</Chip>
        </li>
      ))}
    </ul>
  );
}

/** The label every review carries. */
export function ReviewLabel() {
  return (
    <p className="mt-2 flex items-start gap-2 text-step--1 text-muted">
      <BriefcaseBusiness aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
      <span>{REVIEW_LABEL}</span>
    </p>
  );
}

/** When a block was made: how long ago once the height is known, its number until then. */
export function WrittenAt({ at, height, reply = false }: { at: number; height: number | null; reply?: boolean }) {
  if (height === null) return <span>{reply ? REVIEWS.review.repliedAt(at) : REVIEWS.review.writtenAt(at)}</span>;
  return <Ago at={at} height={height} render={reply ? REVIEWS.review.replied : REVIEWS.review.written} />;
}

/** Words as they were kept: line breaks kept, long words broken to fit. */
export function Words({ text }: { text: string }) {
  if (text === "") return <p className="mt-2 max-w-text text-step--1 text-muted">{REVIEWS.review.noWords}</p>;
  return <p className="mt-2 max-w-text whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</p>;
}

/** One shown review as the chain holds it, with its reply. `children` goes under it (the business's reply form). */
export function ShownReviewView({ review, height, children }: { review: ShownReview; height: number | null; children?: ReactNode }) {
  return (
    <article className="rounded-md border border-line p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Stars n={review.stars} />
        <span className="text-step--1 text-muted">
          <WrittenAt at={review.reviewedAt} height={height} />
        </span>
        {review.revised ? <Chip>{REVIEWS.review.revised}</Chip> : null}
      </div>
      <ReviewLabel />
      <TagChips tags={review.tags} />
      <Words text={review.words} />
      {review.reply ? (
        <div className="mt-4 border-l-2 border-line-strong pl-4">
          <p className="text-step--1 font-semibold">{review.reply.revision === review.revision ? REVIEWS.reply.fromBusiness : REVIEWS.reply.toEarlier}</p>
          <p className="text-step--1 text-muted">
            <WrittenAt at={review.reply.repliedAt} height={height} reply />
          </p>
          <Words text={review.reply.words} />
        </div>
      ) : null}
      {review.replyUnread ? <p className="mt-3 max-w-text text-step--1 text-muted">{REVIEWS.reply.unread}</p> : null}
      {children}
    </article>
  );
}

export function GapView() {
  return <p className="rounded-md border border-dashed border-line p-4 text-step--1 text-muted">{REVIEWS.review.gap}</p>;
}
