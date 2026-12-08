// The last stretch before a bound in which this app no longer sends an acceptance or a review.
// No imports, so the pages' words (components/reviews/copy.ts, review_copy.ts) can use it without
// loading the reviews service and the wallet. service.ts re-exports both.

/** How many blocks after the height read an acceptance or a review may land: its `valid_until` is always the height read plus this. About 45 minutes at the pace measured on testnet (an hour only at 3 seconds a block; days_copy.ts blocksTime). This app's choice. */
export const ACCEPT_WINDOW_BLOCKS = 1_200;
/**
 * Whether an acceptance or a review read at height `h` may still be sent before `bound` (an
 * offer's deadline for an acceptance, and for sending the offer again; the end of the review
 * window for a review). Its `valid_until`, `h + ACCEPT_WINDOW_BLOCKS`, must stay below the bound:
 * a call that named the bound would publish it, and every bound is a whole multiple of a day's
 * blocks, so it would give the offer's deadline away and could pair a review with its acceptance.
 * So this app stops offering either ACCEPT_WINDOW_BLOCKS before its bound, and refuses before Shield is
 * asked. This app's choice.
 */
export const beforeBound = (h: number, bound: number): boolean => h + ACCEPT_WINDOW_BLOCKS < bound;
