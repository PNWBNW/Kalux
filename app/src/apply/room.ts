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
//
// Attached credentials (credentials.ts) are measured the same way, in bytes: each bound
// presentation is made from the vault for the fields picked, and its JSON text is its cost; the
// list adds `,"credentials":[` and `]` to the body, and a comma between two. The count of 4
// (core's MAX_APPLICATION_CREDENTIALS) is a ceiling only, so four short credentials fit and two
// with long summaries may not. An application that does not fit says what to drop (`drop`): one
// attachment whose removal alone makes it fit, or, when none does, several together, the one that
// saves most first.

import { MAX_APPLICATION_CREDENTIALS, type Name, type PostingId } from "@kalux/core";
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

/** What the credentials list adds to a body, before any credential: `,"credentials":[]`. */
export const CREDENTIALS_WRAPPER = ',"credentials":[]'.length;

/** The bytes attached credentials of these sizes add to a body: none, or the list with a comma between two. */
export const credentialsBytes = (sizes: readonly number[]): number =>
  sizes.length === 0 ? 0 : CREDENTIALS_WRAPPER + sizes.reduce((a, b) => a + b, 0) + sizes.length - 1;

/** Something attached that can be dropped: a credential by its place in the attached list, or a fact by its place in the resume's list. */
export type DropItem = { readonly kind: "credential"; readonly index: number } | { readonly kind: "fact"; readonly index: number };

/**
 * What to drop when the application does not fit. "any": each of `items` alone makes it fit (the
 * smallest loss first). "all": no one item does; dropping all of `items` together does, chosen one
 * at a time, the one that saves most first. Null when it
 * fits, or when nothing attached could make it fit (the note alone is too long).
 */
export type Drop = { readonly kind: "any" | "all"; readonly items: readonly DropItem[] } | null;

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
  /** The bytes the attached credentials take. */
  readonly credentials: number;
  /** How many more credentials the ceiling allows: MAX_APPLICATION_CREDENTIALS less those attached, never below 0. */
  readonly credentialsLeft: number;
  /** What to drop when it does not fit. */
  readonly drop: Drop;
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
/** The bytes the facts at `places` (places in the resume's list) add to a bare application. */
function factsBytes(costs: FactCosts | null, places: readonly number[]): number | null {
  if (places.length === 0) return 0;
  if (!costs) return null;
  let total = 0;
  for (const [n, i] of [...places].sort((a, b) => a - b).entries()) {
    const c = costs.each[i];
    if (c === undefined) return null;
    total += adding(costs, n, c);
  }
  return total;
}

/**
 * What to drop so that an application of `bare` bytes, with the facts at `facts` and credentials of
 * `sizes`, fits one hello record. Each choice is measured whole (dropping the last fact also drops
 * the disclosure's wrapper, the last credential the list's), never estimated.
 */
export function whatToDrop(bare: number, costs: FactCosts | null, facts: readonly number[], sizes: readonly number[]): Drop {
  const size = (f: readonly number[], c: readonly number[]) => bare + (factsBytes(costs, f) ?? 0) + credentialsBytes(c);
  if (size(facts, sizes) <= HELLO_BYTES) return null;
  type Option = { item: DropItem; f: number[]; c: number[] };
  const options = (f: readonly number[], c: readonly { size: number; index: number }[]): Option[] => [
    ...c.map((x) => ({ item: { kind: "credential", index: x.index } as DropItem, f: [...f], c: c.filter((y) => y !== x).map((y) => y.size) })),
    ...f.map((i) => ({ item: { kind: "fact", index: i } as DropItem, f: f.filter((j) => j !== i), c: c.map((y) => y.size) })),
  ];
  const creds = sizes.map((size, index) => ({ size, index }));
  // One item whose removal alone makes it fit: every such one, the smallest loss first.
  const alone = options(facts, creds)
    .map((o) => ({ ...o, after: size(o.f, o.c) }))
    .filter((o) => o.after <= HELLO_BYTES)
    .sort((a, b) => b.after - a.after);
  if (alone.length > 0) return { kind: "any", items: alone.map((o) => o.item) };
  // None alone: drop the item that saves most, again, until it fits.
  let f = [...facts];
  let c = creds;
  const items: DropItem[] = [];
  while (size(f, c.map((x) => x.size)) > HELLO_BYTES) {
    const best = options(f, c)
      .map((o) => ({ ...o, after: size(o.f, o.c) }))
      .sort((a, b) => a.after - b.after)[0];
    if (!best) return null;
    items.push(best.item);
    f = best.f;
    c = best.item.kind === "credential" ? c.filter((x) => x.index !== best.item.index) : c;
  }
  return { kind: "all", items };
}

/**
 * The room an application to `postingId` from `name`, with this note, has for facts of `kept`, with
 * the facts at `chosen` (places in the resume's list) and credentials of the sizes in `credentials`
 * (`presentationBytes` of each, in the order attached) attached. Null when the note is not one the
 * application takes (the draft says why).
 */
export function measureRoom(postingId: PostingId, name: Name, note: string, costs: FactCosts | null, chosen: readonly number[], credentials: readonly number[] = []): Room | null {
  const bare = applicationSize(postingId, name, { note, disclosure: null });
  if (bare === null) return null;
  const picked = new Set(chosen);
  const withCredentials = bare + credentialsBytes(credentials);
  const credentialsLeft = Math.max(0, MAX_APPLICATION_CREDENTIALS - credentials.length);
  const common = { limit: HELLO_BYTES, credentials: credentialsBytes(credentials), credentialsLeft };
  if (!costs) {
    const left = HELLO_BYTES - withCredentials;
    return { ...common, largest: withCredentials, left, moreFit: 0, mostFit: 0, tooBig: new Set(), drop: whatToDrop(bare, null, [], credentials) };
  }
  const facts = factsBytes(costs, [...picked]);
  if (facts === null) return null;
  const largest = withCredentials + facts;
  const shown = picked.size;
  const left = HELLO_BYTES - largest;
  const rest = costs.each.flatMap((c, i) => (picked.has(i) ? [] : [{ c, i }]));
  const tooBig = new Set(rest.filter(({ c }) => adding(costs, shown, c) > left).map(({ i }) => i));
  return {
    ...common,
    largest,
    left,
    moreFit: left < 0 ? 0 : countFitting(costs, rest.map(({ c }) => c), shown, left),
    mostFit: countFitting(costs, costs.each, 0, HELLO_BYTES - withCredentials),
    tooBig,
    drop: whatToDrop(bare, costs, [...picked], credentials),
  };
}
