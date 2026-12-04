// ---------------------------------------------------------------------------
// Which of the other side's counters a conversation has read, and which to
// look at next.
//
// Each side numbers its own messages 0, 1, 2, ... (a slot is the writer's
// side and that counter; see `lookupId` in @kalux/crypto). The reader keeps:
//
//   nextIn   one past the highest counter read so far (0 at the start)
//   gaps     counters below nextIn that have not arrived yet
//
// It looks at every gap and at the WINDOW counters from nextIn on. So when
// one message is lost (a send that failed after its counter was used), the
// next ones still arrive, the lost one waits as a gap, and the conversation
// does not stall. Only WINDOW missing counters in a row stall it.
//
// A counter read once is never read again: below nextIn and not a gap, it is
// a duplicate. At most MAX_GAPS gaps are kept; when there would be more, the
// oldest are given up, and a message arriving in one of those later reads as
// a duplicate and is not kept.
// ---------------------------------------------------------------------------

import { MAX_COUNTER } from "@kalux/crypto";

/** How many counters past the highest read the reader looks at. */
export const READ_WINDOW = 8;
/** The most missing counters a conversation keeps looking for. */
export const MAX_GAPS = 64;

export type Incoming = { readonly nextIn: number; readonly gaps: readonly number[] };

export const EMPTY_INCOMING: Incoming = { nextIn: 0, gaps: [] };

export type CounterClass =
  /** At or past nextIn, inside the window. */
  | "new"
  /** One of the gaps. */
  | "gap"
  /** Read before (or given up). */
  | "seen"
  /** Past the window: not looked at yet. */
  | "beyond"
  /** Not a counter at all. */
  | "bad";

export const isCounter = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= MAX_COUNTER;

export function classify(state: Incoming, counter: unknown): CounterClass {
  if (!isCounter(counter)) return "bad";
  if (counter < state.nextIn) return state.gaps.includes(counter) ? "gap" : "seen";
  return counter < state.nextIn + READ_WINDOW ? "new" : "beyond";
}

/** The state once `counter` has been read. Only for a counter `classify` calls "new" or "gap". */
export function markRead(state: Incoming, counter: number): Incoming {
  if (counter < state.nextIn) return { nextIn: state.nextIn, gaps: state.gaps.filter((g) => g !== counter) };
  const skipped: number[] = [];
  for (let c = state.nextIn; c < counter; c++) skipped.push(c);
  const gaps = [...state.gaps, ...skipped];
  return { nextIn: counter + 1, gaps: gaps.slice(Math.max(0, gaps.length - MAX_GAPS)) };
}

/** The counters to look at next: every gap, then the window from nextIn. */
export function countersToRead(state: Incoming): number[] {
  const out = [...state.gaps];
  for (let c = state.nextIn; c < state.nextIn + READ_WINDOW && c <= MAX_COUNTER; c++) out.push(c);
  return out;
}

/** Whether a stored state is one this module could have made. */
export function isIncoming(raw: unknown): raw is Incoming {
  if (typeof raw !== "object" || raw === null) return false;
  const r = raw as Record<string, unknown>;
  if (!isCounter(r.nextIn) && r.nextIn !== MAX_COUNTER + 1) return false;
  if (!Array.isArray(r.gaps) || r.gaps.length > MAX_GAPS) return false;
  const nextIn = r.nextIn as number;
  let last = -1;
  for (const g of r.gaps as unknown[]) {
    if (!isCounter(g) || g >= nextIn || g <= last) return false;
    last = g;
  }
  return true;
}
