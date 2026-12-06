// For the tests only. Nothing shipped imports this file.
//
// What a rendered page's links may be: a source scan can be passed by spelling a builder another
// way; what a page renders cannot. So the page tests hand their HTML to `linkProblems`, which
// refuses any link on this site that carries a query, or that goes to a path the app has no page
// for (an identifier in the path).
//
// And the address a page is given: `useAddress` reads the browser's, and these tests have no browser
// (scripts/check_fragment.mjs is the check that has one). A page test puts `useGivenAddress` in
// its place and renders its page `at` an address, to hold that the page opens what the
// fragment names and nothing the query does.

import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type AddressParams, addressOf } from "./fragment";

const given: { href: string | null } = { href: null };

/** Stands in for `useAddress` in a page test: the address `at` gave, read as `useAddress` reads it. */
export const useGivenAddress = (): AddressParams | null => (given.href === null ? null : addressOf(given.href));

/** What `render` gives with the page at this address on the site (`/jobs/posting/#poster=…`). */
export function at<T>(address: string, render: () => T): T {
  given.href = `https://kalux.invalid${address}`;
  try {
    return render();
  } finally {
    given.href = null;
  }
}

const PAGES = fileURLToPath(new URL("../../app/", import.meta.url));
const PUBLIC = fileURLToPath(new URL("../../../public/", import.meta.url));

/** Every folder under the app's pages, as the router names it: `(group)` folders name nothing. */
function folders(dir: string, path: string): Array<{ path: string; hasPage: boolean; folder: string }> {
  const here = { path, hasPage: existsSync(join(dir, "page.tsx")), folder: dir };
  const below = readdirSync(dir)
    .filter((f) => statSync(join(dir, f)).isDirectory())
    .flatMap((f) => folders(join(dir, f), /^\(.*\)$/.test(f) ? path : `${path}${f}/`));
  return [here, ...below];
}

/** The app's own pages, by path with a closing slash: every folder that holds a `page.tsx`. */
export function appRoutes(): string[] {
  return folders(PAGES, "/")
    .filter((f) => f.hasPage)
    .map((f) => f.path)
    .sort();
}

/**
 * Folders whose name the router fills in from the address (`[id]`, `[...rest]`): a page under one
 * would take an identifier in its path. The static export has none.
 */
export function filledInFolders(): string[] {
  return folders(PAGES, "/")
    .map((f) => f.path)
    .filter((p) => p.includes("[") || p.includes("]"));
}

const unescape = (text: string): string => text.replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

/** Every `href` in rendered HTML, as the browser would read it. */
export function hrefsIn(html: string): string[] {
  return [...html.matchAll(/\shref="([^"]*)"/g)].map((m) => unescape(m[1] ?? ""));
}

/**
 * What is wrong with one link, or null. A link to this site may only go to one of the app's pages
 * (or a file it serves), with nothing before "#" but that page's path. Links to other sites and
 * links within the page ("#main") are not this check's matter.
 */
export function linkProblem(href: string, routes: readonly string[] = appRoutes()): string | null {
  if (href.startsWith("#") || /^(https?:|mailto:)/.test(href)) return null;
  if (!href.startsWith("/") || href.startsWith("//")) return `not a path of this app: ${href}`;
  const before = href.split("#")[0] ?? "";
  if (before.includes("?")) return `a query: ${href}`;
  const path = before.endsWith("/") ? before : `${before}/`;
  if (routes.includes(path)) return null;
  if (!before.endsWith("/") && !before.includes("..") && existsSync(join(PUBLIC, before))) return null;
  return `a path the app has no page for: ${href}`;
}

/** Every problem with the links in rendered HTML; empty when each is one the app may write. */
export function linkProblems(html: string): string[] {
  const routes = appRoutes();
  return hrefsIn(html).flatMap((href) => linkProblem(href, routes) ?? []);
}
