// Reading a public list kept in mappings, a page at a time, newest first.
//
// The shape: a count (how many items there have ever been), an index-to-id mapping (`at[i]` for
// i from 0 to count - 1, oldest first), and the item itself per id. A page is read from the top
// down with a bounded number of item reads at once. One bad entry never blanks the page: an index
// with no id, an id with no item, an item that does not parse, or a read that fails comes back as
// a gap at its place, saying why, and the rest of the page is still there. Only a failure to read
// the count fails the whole page, since without it there is nothing to page through, and so does
// the caller's abort: an aborted page answers "aborted", never a page of gaps.

import type { Explorer, ReadFailure, ReadOptions } from "./explorer";
import { numberLiteral, type UnsignedType } from "./literal";
import { type Fail, type Ok, ok } from "./result";
import type { AleoValue } from "./value";
import { numberOf } from "./value_read";

export type GapReason = "missing_id" | "bad_id" | "missing_item" | "bad_item" | "read_failed";

export type PageEntry<T> =
  | { readonly kind: "item"; readonly index: number; readonly id: string; readonly item: T }
  | { readonly kind: "gap"; readonly index: number; readonly reason: GapReason; readonly id?: string; readonly failure?: ReadFailure };

export type Page<T> = {
  /** How many items the list has ever had. */
  readonly total: number;
  /** This page, newest (highest index) first. */
  readonly entries: readonly PageEntry<T>[];
  /** Where the next, older page starts (pass it as `before`), or null when this page reached index 0. */
  readonly next: number | null;
};

/** Where a list's pieces are. Every read goes through the explorer client, so it is cached and limited there. */
export type ListSource<T> = {
  /** The total, or null when it was never set (an empty list). Fails "bad_count" when the value is not a count. */
  count(options: ReadOptions): Promise<Ok<number | null> | Fail<"bad_count"> | ReadFailure>;
  /** The id at an index, or null when there is none. Fails "bad_id" when the value is not an id. */
  idAt(index: number, options: ReadOptions): Promise<Ok<string | null> | Fail<"bad_id"> | ReadFailure>;
  /** The item for an id, or null when there is none. Fails "bad_item" when it does not parse. */
  item(id: string, options: ReadOptions): Promise<Ok<T | null> | Fail<"bad_item"> | ReadFailure>;
};

export type PageOptions = {
  /** Read indices below this one; the default is the total, so the newest page. */
  readonly before?: number;
  /** Items per page, from 1 to 100. */
  readonly size: number;
  /** Entries read at once, from 1 to 16 (default 4). The client's own limit applies as well. */
  readonly concurrency?: number;
  readonly signal?: AbortSignal;
};

export type PageFailure = ReadFailure | { readonly ok: false; readonly reason: "bad_page_options" | "bad_count" };

const MAX_PAGE = 100;
const MAX_CONCURRENCY = 16;

const isReadFailure = (r: Fail<string> | ReadFailure): r is ReadFailure => "attempts" in r;

async function readEntry<T>(source: ListSource<T>, index: number, options: ReadOptions): Promise<PageEntry<T>> {
  const id = await source.idAt(index, options);
  if (!id.ok) return isReadFailure(id) ? { kind: "gap", index, reason: "read_failed", failure: id } : { kind: "gap", index, reason: "bad_id" };
  if (id.value === null) return { kind: "gap", index, reason: "missing_id" };
  const item = await source.item(id.value, options);
  if (!item.ok) return isReadFailure(item) ? { kind: "gap", index, id: id.value, reason: "read_failed", failure: item } : { kind: "gap", index, id: id.value, reason: "bad_item" };
  if (item.value === null) return { kind: "gap", index, id: id.value, reason: "missing_item" };
  return { kind: "item", index, id: id.value, item: item.value };
}

/** Runs `work` over `inputs` with at most `limit` at once, keeping the order of `inputs`. */
async function mapLimited<I, O>(inputs: readonly I[], limit: number, work: (input: I) => Promise<O>): Promise<O[]> {
  const out: O[] = new Array(inputs.length);
  let next = 0;
  const worker = async () => {
    while (next < inputs.length) {
      const at = next++;
      out[at] = await work(inputs[at]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, inputs.length) }, worker));
  return out;
}

/** One page of a list, newest first. */
export async function readPage<T>(source: ListSource<T>, options: PageOptions): Promise<Ok<Page<T>> | PageFailure> {
  const { size, before, signal } = options;
  const concurrency = options.concurrency ?? 4;
  if (!Number.isInteger(size) || size < 1 || size > MAX_PAGE) return { ok: false, reason: "bad_page_options" };
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_CONCURRENCY) return { ok: false, reason: "bad_page_options" };
  if (before !== undefined && (!Number.isSafeInteger(before) || before < 0)) return { ok: false, reason: "bad_page_options" };
  const readOptions: ReadOptions = signal ? { signal } : {};
  const count = await source.count(readOptions);
  if (!count.ok) return count;
  const total = count.value ?? 0;
  if (!Number.isSafeInteger(total) || total < 0) return { ok: false, reason: "bad_count" };
  const top = Math.min(before ?? total, total);
  const indices: number[] = [];
  for (let i = top - 1; i >= 0 && indices.length < size; i--) indices.push(i);
  const entries = await mapLimited(indices, concurrency, (index) => readEntry(source, index, readOptions));
  // A page the caller gave up on is not a page of gaps: it is no page at all.
  if (signal?.aborted) return { ok: false, reason: "aborted", attempts: 0 };
  const lowest = indices.length > 0 ? indices[indices.length - 1]! : 0;
  return ok({ total, entries, next: lowest > 0 ? lowest : null });
}

export type MappingListSpec<T> = {
  readonly programId: string;
  /** The mapping holding the count, its key, and the integer type of the count. */
  readonly countMapping: string;
  readonly countKey: string;
  readonly countType: UnsignedType;
  /** The index-to-id mapping, and the integer type of its keys. */
  readonly indexMapping: string;
  readonly indexType: UnsignedType;
  /** The id from an index mapping value, as a key literal for the item mapping; null when it is not one. */
  readonly parseId: (value: AleoValue) => string | null;
  /** The item mapping. */
  readonly itemMapping: string;
  /** The item from its mapping value; null when it does not parse. */
  readonly parseItem: (value: AleoValue, id: string) => T | null;
};

/** A list source over three mappings of one program, read through the explorer client. */
export function mappingListSource<T>(explorer: Explorer, spec: MappingListSpec<T>): ListSource<T> {
  return {
    async count(options) {
      const r = await explorer.mapping(spec.programId, spec.countMapping, spec.countKey, options);
      if (!r.ok) return r;
      if (!r.value.present) return ok(null);
      const n = numberOf(r.value.value, spec.countType);
      return n.ok && n.value <= BigInt(Number.MAX_SAFE_INTEGER) ? ok(Number(n.value)) : { ok: false, reason: "bad_body", attempts: 0 };
    },
    async idAt(index, options) {
      const key = numberLiteral(spec.indexType, index);
      if (key === null) return { ok: false, reason: "bad_id" };
      const r = await explorer.mapping(spec.programId, spec.indexMapping, key, options);
      if (!r.ok) return r;
      if (!r.value.present) return ok(null);
      const value = r.value.value;
      const id = safely(() => spec.parseId(value));
      return id === null ? { ok: false, reason: "bad_id" } : ok(id);
    },
    async item(id, options) {
      const r = await explorer.mapping(spec.programId, spec.itemMapping, id, options);
      if (!r.ok) return r.reason === "bad_request" ? { ok: false, reason: "bad_item" } : r;
      if (!r.value.present) return ok(null);
      const value = r.value.value;
      const item = safely(() => spec.parseItem(value, id));
      return item === null ? { ok: false, reason: "bad_item" } : ok(item);
    },
  };
}

/** A parser's answer, with a throw read as "does not parse". */
function safely<T>(parse: () => T | null): T | null {
  try {
    return parse();
  } catch {
    return null;
  }
}
