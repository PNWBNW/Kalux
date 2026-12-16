// Check 7 of the acceptor's check (docs/architecture/HANDOFF.md, part 5): which deadline an offer
// has, and which records an acceptance sends. No imports beyond core's test of a deadline that
// counts and this folder's window, so it is tested on numbers alone.
//
// Candidates: the `accept_by` of every unspent JobOffer this account owns with the offer id (its
// copies: the same offer can land twice, and an offer id does not bind the deadline), and of each
// unspent slip (Extension) it owns with the offer id and the offer's business. A candidate counts
// when it is a whole day this app could set and less than 366 days of blocks ahead of the height
// read (core's deadlineCounts). The deadline is the latest candidate that counts; a tie between a
// copy and a slip goes to the copy. When it is a copy's own, the acceptance is `accept` with that
// copy. When it is a slip's, it is `accept_extended` with that slip and the copy whose own deadline
// is the latest that counts, which is earlier than the slip's. A slip that does not count is
// ignored, and so is a copy whose own deadline does not count while another copy's counts. The
// offer is `bad_offer` only when no copy's own deadline counts, and `past_accept_by` when the
// deadline leaves ACCEPT_WINDOW_BLOCKS or fewer (window.ts beforeBound). The order the records are
// given in never decides: only their deadlines do.

import { deadlineCounts } from "@kalux/core";
import { beforeBound } from "./window";

export type DeadlineChoice =
  /** `copy` and `slip` are indexes into what was given; `slip` is null for `accept`. */
  | { readonly ok: true; readonly copy: number; readonly slip: number | null; readonly deadline: number }
  /** `deadline` is the one check 7 gives, for the page; null when no copy's own counts. */
  | { readonly ok: false; readonly reason: "bad_offer" | "past_accept_by"; readonly deadline: number | null };

/** The index of the latest deadline among those that count; the first of equals, which differ in nothing a person signed. */
function latest(deadlines: readonly number[], height: number): number | null {
  let best: number | null = null;
  deadlines.forEach((d, i) => {
    if (deadlineCounts(d, height) && (best === null || d > (deadlines[best] as number))) best = i;
  });
  return best;
}

/** Check 7: the deadline of an offer from its copies' and slips' deadlines, at the height read. */
export function chooseDeadline(copies: readonly number[], slips: readonly number[], height: number): DeadlineChoice {
  const copy = latest(copies, height);
  if (copy === null) return { ok: false, reason: "bad_offer", deadline: null };
  const own = copies[copy] as number;
  const slip = latest(slips, height);
  const useSlip = slip !== null && (slips[slip] as number) > own;
  const deadline = useSlip ? (slips[slip as number] as number) : own;
  if (!beforeBound(height, deadline)) return { ok: false, reason: "past_accept_by", deadline };
  return { ok: true, copy, slip: useSlip ? slip : null, deadline };
}
