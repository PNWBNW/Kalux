// ---------------------------------------------------------------------------
// A closed list: a fixed set of values, each with a stable numeric code and a
// plain label. The codes are what the Leo programs store (as u8), so a code
// once given never changes and is never given to another value. New values
// take new codes at the end.
// ---------------------------------------------------------------------------

export type CodeEntry<K extends string> = { readonly key: K; readonly code: number; readonly label: string };

export type ClosedList<K extends string> = {
  readonly entries: readonly CodeEntry<K>[];
  readonly keys: readonly K[];
  /** The entry with this code, or undefined. Accepts anything, so a value read from the chain can go straight in. */
  byCode(code: unknown): CodeEntry<K> | undefined;
  /** The entry with this key, or undefined. */
  byKey(key: unknown): CodeEntry<K> | undefined;
  isKey(key: unknown): key is K;
  /** The code of a key. */
  codeOf(key: K): number;
};

/** The largest code a list may use: codes travel as u8. */
export const MAX_CODE = 255;

export function closedList<K extends string>(entries: readonly CodeEntry<K>[]): ClosedList<K> {
  const codes = new Map<number, CodeEntry<K>>();
  const keys = new Map<string, CodeEntry<K>>();
  for (const e of entries) {
    if (!Number.isInteger(e.code) || e.code < 0 || e.code > MAX_CODE) throw new Error(`Code out of range: ${e.key}`);
    if (codes.has(e.code) || keys.has(e.key)) throw new Error(`Code or key given twice: ${e.key}`);
    codes.set(e.code, e);
    keys.set(e.key, e);
  }
  const frozen = Object.freeze(entries.map((e) => Object.freeze({ ...e })));
  return Object.freeze({
    entries: frozen,
    keys: Object.freeze(frozen.map((e) => e.key)),
    byCode: (code: unknown) => (typeof code === "number" ? codes.get(code) : undefined),
    byKey: (key: unknown) => (typeof key === "string" ? keys.get(key) : undefined),
    isKey: (key: unknown): key is K => typeof key === "string" && keys.has(key),
    codeOf: (key: K) => {
      const e = keys.get(key);
      if (!e) throw new Error(`Not in the list: ${key}`);
      return e.code;
    },
  });
}
