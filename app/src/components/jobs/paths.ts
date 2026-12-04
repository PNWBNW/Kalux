import type { PostingKey } from "@kalux/chain";
import { addressOf, fragmentHref } from "../address/fragment";
import { parsePostingQuery } from "./board";

// Where the jobs pages live. The board and one posting are open to anyone; a business's own
// postings and a person's own applications need its account.

export const JOBS_PATHS = { board: "/jobs/", posting: "/jobs/posting/", yours: "/jobs/yours/", applications: "/jobs/applications/" } as const;

/** The keys of a posting's address. */
export const POSTING_KEYS = ["poster", "id"] as const;

/** The address of one posting's page: its poster and id after "#", both checked when read. */
export function postingHref(key: PostingKey): string {
  return fragmentHref(JOBS_PATHS.posting, { poster: key.poster, id: key.id });
}

/** The log-in page, asked (after "#") to come back to this posting once the account is open. */
export function logInFor(key: PostingKey, login: string): string {
  return fragmentHref(login, { back: postingHref(key) });
}

/**
 * Where to go back to after logging in, from the `back` the log-in page was given: only ever a
 * posting's page on this site, rebuilt from its checked poster and id, so a link can never send
 * someone elsewhere. The posting may be named after "#" or, in a link written before that rule, in
 * the query; the result always names it after "#". Null for anything else.
 */
export function safeBack(back: string | null): string | null {
  if (back === null || !back.startsWith("/") || back.startsWith("//") || back.includes("\\")) return null;
  let url: URL;
  try {
    url = new URL(back, "https://kalux.invalid");
  } catch {
    return null;
  }
  if (url.origin !== "https://kalux.invalid") return null;
  if (url.pathname !== JOBS_PATHS.posting && url.pathname !== JOBS_PATHS.posting.slice(0, -1)) return null;
  const query = parsePostingQuery(addressOf(`${url.pathname}${url.search}${url.hash}`, POSTING_KEYS));
  return query.ok ? postingHref({ poster: query.poster, id: query.id }) : null;
}
