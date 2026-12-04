// How much room an application has left for resume facts, worked out before anything is sealed.
//
// An application goes as one signed hello record of the letters program: at most HELLO_BYTES
// (7,936) for the whole parcel, the hybrid answer and the envelope's overhead included. Attached
// facts travel as a disclosure (core's resume_disclosure.ts): a wrapper (format, version, root,
// the number of places) and, for each fact, its place, its salt, its bytes and the six hashes of
// its path to the root. A fact's entry is the same whichever other facts are shown with it, so
// what each fact costs is measured once, from a disclosure of every fact, and the size of any
// choice is the size of the bare application plus the wrapper plus the entries and the commas
// between them. `measure` gives exactly what `draftApplication` will find (a test holds it to
// that), so the page can say how many more facts fit and refuse before sealing, never after
// Shield signs.
//
// The sizes are the largest the parcel can be: the envelope may compress the text, so a parcel
// can come out smaller, never larger. Salts and hashes are random bytes and do not compress.

import type { Name, PostingId } from "@kalux/core";
import { HELLO_BYTES } from "@kalux/chain";
import { type Kept, showKept } from "../resume/service";
import { applicationSize } from "./service";

/** What attaching facts costs, from one resume under its commitment. */
export type FactCosts = {
  /** Bytes the disclosure's wrapper adds to a bare application (in place of `null`), before any fact. */
  readonly wrapper: number;
  /** Bytes each fact's own entry takes, by its place in the resume's list (the comma between two entries is one more). */
  readonly each: readonly number[];
};

/** What each fact of `kept` costs to attach; null when the resume has no facts or no root yet. */
export function factCosts(kept: Kept): FactCosts | null {
  if (!kept.commitment || kept.facts.length === 0) return null;
  const all = showKept(
    kept,
    kept.facts.map((_, i) => i),
  );
  if (!all.ok) return null;
  const d = all.value.disclosure;
  // ASCII only (base64url, numbers and the format's own words), so characters are bytes.
  const wrapper = JSON.stringify({ ...d, facts: [] }).length - "null".length;
  return { wrapper, each: d.facts.map((f) => JSON.stringify(f).length) };
}

export type Room = {
  /** The largest the application can seal into with the facts chosen: what `draftApplication` measures. */
  readonly largest: number;
  /** The most one hello record holds. */
  readonly limit: number;
  /** Bytes left in the record; below zero when the application does not fit. */
  readonly left: number;
  /** How many more of the facts not chosen would still fit, the shortest first. */
  readonly moreFit: number;
  /** With this note, the most facts that fit at all, the shortest first. */
  readonly mostFit: number;
  /** Facts not chosen that would not fit beside the ones chosen, by their place in the list. */
  readonly tooBig: ReadonlySet<number>;
};

/** What adding a fact of `cost` bytes adds to a disclosure already showing `shown` facts. */
const adding = (costs: FactCosts, shown: number, cost: number): number => (shown === 0 ? costs.wrapper + cost : cost + 1);

/** How many of `candidates` (costs) fit in `room` bytes on top of `shown` facts, the shortest first. */
function countFitting(costs: FactCosts, candidates: readonly number[], shown: number, room: number): number {
  let used = 0;
  let count = 0;
  for (const c of [...candidates].sort((a, b) => a - b)) {
    const add = adding(costs, shown + count, c);
    if (used + add > room) break;
    used += add;
    count++;
  }
  return count;
}

/**
 * The room an application to `postingId` from `name`, with this note, has for facts of `kept`, with
 * the facts at `chosen` (places in the resume's list) attached. Null when the note is not one the
 * application takes (the draft says why).
 */
export function measureRoom(postingId: PostingId, name: Name, note: string, costs: FactCosts | null, chosen: readonly number[]): Room | null {
  const bare = applicationSize(postingId, name, { note, disclosure: null });
  if (bare === null) return null;
  const picked = new Set(chosen);
  if (!costs) return { largest: bare, limit: HELLO_BYTES, left: HELLO_BYTES - bare, moreFit: 0, mostFit: 0, tooBig: new Set() };
  let largest = bare;
  let shown = 0;
  for (const i of [...picked].sort((a, b) => a - b)) {
    const c = costs.each[i];
    if (c === undefined) return null;
    largest += adding(costs, shown, c);
    shown++;
  }
  const left = HELLO_BYTES - largest;
  const rest = costs.each.flatMap((c, i) => (picked.has(i) ? [] : [{ c, i }]));
  const tooBig = new Set(rest.filter(({ c }) => adding(costs, shown, c) > left).map(({ i }) => i));
  return {
    largest,
    limit: HELLO_BYTES,
    left,
    moreFit: left < 0 ? 0 : countFitting(costs, rest.map(({ c }) => c), shown, left),
    mostFit: countFitting(costs, costs.each, 0, HELLO_BYTES - bare),
    tooBig,
  };
}
