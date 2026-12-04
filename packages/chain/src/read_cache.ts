// A small in-memory cache of answers, each kept for a lifetime that depends on the kind of read.
// It lives as long as the explorer client does (the browser tab) and holds public chain data only.
// When full, the oldest entry goes first.

export type CacheEntry<T> = { readonly value: T; readonly expiresAt: number };

export type ReadCache<T> = {
  get(key: string, now: number): T | undefined;
  set(key: string, value: T, expiresAt: number): void;
  clear(): void;
  readonly size: number;
};

export function createReadCache<T>(maxEntries: number): ReadCache<T> {
  const entries = new Map<string, CacheEntry<T>>();
  return {
    get size() {
      return entries.size;
    },
    get(key, now) {
      const e = entries.get(key);
      if (!e) return undefined;
      if (e.expiresAt <= now) {
        entries.delete(key);
        return undefined;
      }
      return e.value;
    },
    set(key, value, expiresAt) {
      entries.delete(key);
      entries.set(key, { value, expiresAt });
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
    clear() {
      entries.clear();
    },
  };
}
