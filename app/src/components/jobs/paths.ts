import type { PostingKey } from "@kalux/chain";

// Where the jobs pages live. The board and one posting are open to anyone; a business's own
// postings need its account.

export const JOBS_PATHS = { board: "/jobs/", posting: "/jobs/posting/", yours: "/jobs/yours/" } as const;

/** The address of one posting's page: its poster and id in the query, both checked when read. */
export function postingHref(key: PostingKey): string {
  return `${JOBS_PATHS.posting}?poster=${encodeURIComponent(key.poster)}&id=${encodeURIComponent(key.id)}`;
}
