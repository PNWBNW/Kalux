// Identifiers in the address go after "#", never in the path or the query. A browser never sends
// the part after "#" to the host, so a static host's request logs see which page was opened but
// never which posting, listing, request, conversation or name, nor who was looking for it. Every
// link builder in the app writes its identifiers through `fragmentHref`, and every page reads them
// back through `addressOf` (or the hook in ./useAddress.ts).
//
// Links written before this rule carried the identifiers in the query, after "?".
// They still open the right page: `addressOf` reads such a link as if it had been written the new
// way, and `movedToFragment` gives the address to put in the address bar instead, so the
// identifiers leave the query after the first load. The host saw that first request; nothing can
// take that back, and no request after it carries them.
//
// Pure: no window, no React. The hook is in ./useAddress.ts.

/**
 * Every key a link builder may write. Each one names something (a posting's poster, an id, a
 * registered name) or carries such a name inside it (`back`, the page to come back to after
 * logging in), so each is only ever written after "#".
 */
export const ADDRESS_KEYS = ["poster", "id", "name", "back"] as const;
export type AddressKey = (typeof ADDRESS_KEYS)[number];

/** What a page reads its identifiers from: the fragment, parsed. */
export type AddressParams = { get(name: string): string | null };

/** Changes a value read from an old link before it moves to the fragment; null drops it. */
export type Rewrite = (key: AddressKey, value: string) => string | null;

const BASE = "https://kalux.invalid";

/**
 * A page's address with its identifiers after "#": `/jobs/posting/#poster=…&id=…`. The path is
 * one of the app's own, with no query and no fragment of its own; the values are encoded, so a
 * value can never end the fragment early or add a key.
 */
export function fragmentHref(path: string, parts: Readonly<Partial<Record<AddressKey, string>>>): string {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("?") || path.includes("#")) throw new Error(`not a path of this app: ${path}`);
  const fragment = new URLSearchParams();
  for (const key of ADDRESS_KEYS) {
    const value = parts[key];
    if (value !== undefined) fragment.set(key, value);
  }
  const text = fragment.toString();
  return text === "" ? path : `${path}#${text}`;
}

/** The fragment of an address (`#a=1&b=2`, or `a=1&b=2`), parsed. */
export function fragmentParams(hash: string): URLSearchParams {
  return new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
}

function parse(href: string): URL | null {
  try {
    return new URL(href, BASE);
  } catch {
    return null;
  }
}

/**
 * The same address with the page's identifiers moved from the query to the fragment, as a path
 * (`/jobs/posting/#poster=…&id=…`), or null when the query holds none of `keys`. When the fragment
 * already names the item, the fragment wins and the query's copies are only removed. Other query
 * keys (none in the app's own links) stay where they are.
 */
export function movedToFragment(href: string, keys: readonly AddressKey[], rewrite?: Rewrite): string | null {
  const url = parse(href);
  if (url === null) return null;
  const found = keys.filter((k) => url.searchParams.has(k));
  if (found.length === 0) return null;
  const fragment = fragmentParams(url.hash);
  const fragmentNames = keys.some((k) => fragment.has(k));
  for (const key of found) {
    const value = url.searchParams.get(key) ?? "";
    url.searchParams.delete(key);
    if (fragmentNames) continue;
    const kept = rewrite ? rewrite(key, value) : value;
    if (kept !== null) fragment.set(key, kept);
  }
  const text = fragment.toString();
  return `${url.pathname}${url.search}${text === "" ? "" : `#${text}`}`;
}

/**
 * The identifiers a page at `href` reads: its fragment, after any old-form query has been moved
 * there (`movedToFragment`). A page opened from an old link therefore reads the same thing before
 * and after its address is replaced.
 */
export function addressOf(href: string, keys: readonly AddressKey[], rewrite?: Rewrite): URLSearchParams {
  const moved = movedToFragment(href, keys, rewrite);
  const url = parse(moved ?? href);
  return url === null ? new URLSearchParams() : fragmentParams(url.hash);
}
