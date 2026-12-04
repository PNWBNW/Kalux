// ---------------------------------------------------------------------------
// A posting's status as a reader sees it.
//
//   removed   the app's published hide list names it; the app does not show it
//   closed    its business closed it on chain
//   expired   the chain has reached the height it ends at
//   open      none of these
//
// They are checked in that order, so a closed posting on the hide list reads
// as removed. Heights are block heights; the time a posting lasts is the
// jobs program's to set, so the height it ends at is passed in.
// ---------------------------------------------------------------------------

export const POSTING_STATUSES = ["open", "closed", "expired", "removed"] as const;
export type PostingStatus = (typeof POSTING_STATUSES)[number];

export type PostingState = {
  /** Whether the program still holds the posting open. */
  readonly open: boolean;
  /** The block height at which it stops being open, or null if it has none. */
  readonly endsAtHeight: number | null;
  /** Whether the app's hide list names it. */
  readonly hidden: boolean;
};

const isHeight = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

/**
 * The status at the chain's current `height`. An end height that is not a
 * whole number of at least 0 reads as expired, so a damaged value closes a
 * posting rather than keeping it open. A current height that is not one
 * cannot say anything has passed, so it expires nothing.
 */
export function postingStatus(state: PostingState, height: number): PostingStatus {
  if (state.hidden) return "removed";
  if (!state.open) return "closed";
  if (state.endsAtHeight !== null) {
    if (!isHeight(state.endsAtHeight)) return "expired";
    if (isHeight(height) && height >= state.endsAtHeight) return "expired";
  }
  return "open";
}

/** Whether applications may be sent to a posting with this status. */
export const takesApplications = (status: PostingStatus): boolean => status === "open";
