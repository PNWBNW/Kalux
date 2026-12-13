// Identifiers in the address go after "#", never in the path or the query. A browser never sends
// the part after "#" to the site's host, so that host's request logs see which page was opened but
// never which posting, listing, request, conversation or name, nor who was looking for it. The
// explorer is another host, and it still sees each key a page reads (docs/architecture/ARCHITECTURE.md, "Names
// are keys, not a directory"). Every link builder in the app writes its identifiers through
// `fragmentHref`, and every page reads them back through `addressOf` (or `useAddress` in
// ./useAddress.ts).
//
// No page reads an identifier from the query. A link with the identifiers after "?" names nothing
// to the page that opens it, which says the link does not name an item and reads nothing from the
// network. The app was not hosted before this rule, so no link in that form was given out.
//
// Pure: no window, no React. `useAddress` is in ./useAddress.ts.

/**
 * Every key a link builder may write. Each one names something (a posting's poster, an id, a
 * registered name) or carries such a name inside it (`back`, the page to come back to after
 * logging in), so each is only ever written after "#".
 */
export const ADDRESS_KEYS = ["poster", "id", "name", "back", "request", "replaces"] as const;
export type AddressKey = (typeof ADDRESS_KEYS)[number];

/** What a page reads its identifiers from: the fragment, parsed. */
export type AddressParams = { get(name: string): string | null };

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

/**
 * The identifiers a page at `href` reads: its fragment and nothing else. Whatever the query holds
 * is left unread, so an identifier written there opens nothing.
 */
export function addressOf(href: string): URLSearchParams {
  let url: URL;
  try {
    url = new URL(href, BASE);
  } catch {
    return new URLSearchParams();
  }
  return fragmentParams(url.hash);
}
