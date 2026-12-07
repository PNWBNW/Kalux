// What a business's profile shows of its reviews, read from the chain only: the account that holds
// the name now (`owner_of`), whether it is a business's (`account_kind`; a person's account is never
// reviewed), whether the name was held by another account before (`released`), then that account's
// reviews a page at a time, newest first (chain's `readBusinessReviews`).
//
// Reviews follow the business account, not the name: a business that changes its name keeps them,
// and an account that takes over a released name does not get the earlier holder's. So a profile
// whose name was released by another account says so (the moved-name mark).
//
// Only shown reviews are drawn. A withdrawn or a removed review is left out, with its reply,
// whatever the mapping holds, and counted as left out. A review whose words this app could not
// have written (core's `readReviewWords` refuses them) is a gap at its place, as the directory does
// for a listing; a reply that does not read is left out under its review, which says so.
//
// The count and the average are of the shown reviews read so far: the stars added up over the shown
// reviews, divided by how many there are. Nothing else is counted, and the reviewer is never named:
// nothing here reads, keeps or shows who wrote a review.

import { type ChainContext, type ChainReview, type PageEntry, readAccountKind, readBusinessReviews, readOwnerOf, readRelease } from "@kalux/chain";
import { type ReviewTag, readReplyWords, readReviewWords, tagsFromByte } from "@kalux/core";
import { offersOpen } from "./service";

/** How many review entries one page reads. */
export const REVIEWS_PAGE_SIZE = 12;

export type ShownReview = {
  readonly job: string;
  readonly stars: number;
  readonly tags: readonly ReviewTag[];
  /** In its kept form; empty for a rating alone. */
  readonly words: string;
  /** The block the review was written in. */
  readonly reviewedAt: number;
  /** The block of its last change: its revision, when revised. */
  readonly updatedAt: number;
  readonly revised: boolean;
  /** The revision the review is at, which a reply answers. */
  readonly revision: 0 | 1;
  readonly reply: { readonly words: string; readonly repliedAt: number; readonly revision: 0 | 1 } | null;
  /** A shown reply whose words did not read: left out, and the page says so. */
  readonly replyUnread: boolean;
};

export type ProfileEntry = { readonly kind: "review"; readonly index: number; readonly review: ShownReview } | { readonly kind: "gap"; readonly index: number };

export type ReviewsPageRead = {
  /** The business account the reviews are about. */
  readonly account: string;
  /** The name was released by another account before this one took it: its reviews stayed with that account. */
  readonly moved: boolean;
  /** Reviews ever written about the account (`business_count`), shown or not. */
  readonly total: number;
  /** This page's shown reviews and gaps, newest first. Withdrawn and removed reviews are not here. */
  readonly entries: readonly ProfileEntry[];
  /** Withdrawn and removed reviews on this page, left out. */
  readonly leftOut: number;
  /** Where the next page starts, or null when this was the last. */
  readonly next: number | null;
};

export type ProfileReviewsRead =
  /** The reviews or names program is not in this network's table. */
  | { readonly state: "not_live" }
  /** Nobody holds the name. */
  | { readonly state: "no_name" }
  /** The name is held by a person's account, which is never reviewed. */
  | { readonly state: "person" }
  | { readonly state: "failed" }
  | { readonly state: "read"; readonly page: ReviewsPageRead };

/** Words read off chain for one shown review, or null when they are not words this app could have written. */
async function shownOf(job: string, r: ChainReview): Promise<ShownReview | null> {
  const words = await readReviewWords(r.words.bytes);
  const tags = tagsFromByte(r.tags);
  if (!words.ok || !tags.ok) return null;
  let reply: ShownReview["reply"] = null;
  let replyUnread = false;
  if (r.reply !== null && r.reply.state === "shown") {
    const w = await readReplyWords(r.reply.words.bytes);
    if (w.ok) reply = { words: w.value, repliedAt: r.reply.repliedAt, revision: r.reply.revision };
    else replyUnread = true;
  }
  return { job, stars: r.stars, tags: tags.value, words: words.value, reviewedAt: r.reviewedAt, updatedAt: r.updatedAt, revised: r.revision === 1, revision: r.revision, reply, replyUnread };
}

/** One page of the entries chain read, as a profile shows them. */
export async function shownEntries(entries: readonly PageEntry<ChainReview>[]): Promise<{ entries: ProfileEntry[]; leftOut: number }> {
  const out: ProfileEntry[] = [];
  let leftOut = 0;
  for (const e of entries) {
    if (e.kind === "gap") {
      out.push({ kind: "gap", index: e.index });
      continue;
    }
    // The state decides before the words: withdrawn and removed reviews are left out whatever they hold.
    if (e.item.state !== "shown") {
      leftOut++;
      continue;
    }
    const shown = await shownOf(e.item.job.toString(), e.item);
    out.push(shown ? { kind: "review", index: e.index, review: shown } : { kind: "gap", index: e.index });
  }
  return { entries: out, leftOut };
}

/** A page of a business account's reviews, by account. `moved` is the caller's to decide. */
export async function readAccountReviews(chain: ChainContext, account: string, moved: boolean, before?: number, signal?: AbortSignal): Promise<ProfileReviewsRead> {
  if (!offersOpen(chain)) return { state: "not_live" };
  const page = await readBusinessReviews(chain, account, { size: REVIEWS_PAGE_SIZE, ...(before !== undefined ? { before } : {}), ...(signal ? { signal } : {}) });
  if (!page.ok) return page.reason === "not_deployed" ? { state: "not_live" } : { state: "failed" };
  const shown = await shownEntries(page.value.entries);
  return { state: "read", page: { account, moved, total: page.value.total, entries: shown.entries, leftOut: shown.leftOut, next: page.value.next } };
}

/** The reviews a profile shows under `name`: who holds it now, whether that is a business, whether the name moved, then a page of reviews. */
export async function readProfileReviews(chain: ChainContext, name: string, before?: number, signal?: AbortSignal): Promise<ProfileReviewsRead> {
  if (!offersOpen(chain)) return { state: "not_live" };
  const options = signal ? { signal } : {};
  const [owner, release] = await Promise.all([readOwnerOf(chain, name, options), readRelease(chain, name, options)]);
  if (!owner.ok || !release.ok) return (!owner.ok && owner.reason === "not_deployed") || (!release.ok && release.reason === "not_deployed") ? { state: "not_live" } : { state: "failed" };
  if (owner.value === null) return { state: "no_name" };
  const kind = await readAccountKind(chain, owner.value, options);
  if (!kind.ok) return { state: "failed" };
  if (kind.value !== "business") return { state: kind.value === "person" ? "person" : "no_name" };
  const moved = release.value !== null && release.value.by !== owner.value;
  return readAccountReviews(chain, owner.value, moved, before, signal);
}

export type ReviewSummary = {
  /** Shown reviews read so far. */
  readonly shown: number;
  /** Their stars added up. */
  readonly stars: number;
  /** Their average to one decimal place, or null when there is none. */
  readonly average: number | null;
  /** Withdrawn and removed reviews read so far, left out. */
  readonly leftOut: number;
  /** Entries read so far that did not read. */
  readonly gaps: number;
};

/** The count and the average of the shown reviews in the pages read so far, and what was left out. Gaps and left-out reviews never count toward the average. */
export function summarize(pages: readonly ReviewsPageRead[]): ReviewSummary {
  let shown = 0;
  let stars = 0;
  let leftOut = 0;
  let gaps = 0;
  for (const p of pages) {
    leftOut += p.leftOut;
    for (const e of p.entries) {
      if (e.kind === "gap") gaps++;
      else {
        shown++;
        stars += e.review.stars;
      }
    }
  }
  return { shown, stars, average: shown === 0 ? null : Math.round((stars / shown) * 10) / 10, leftOut, gaps };
}
