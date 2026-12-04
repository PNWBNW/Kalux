import type { ListingKey } from "@kalux/chain";
import { listingIdText } from "../../directory/directory";

// Where the directory pages live. The directory, one listing and a profile are open to anyone; a
// business's own listings and an account's own card need its account.

export const DIRECTORY_PATHS = { all: "/directory/", listing: "/directory/listing/", yours: "/directory/yours/", card: "/card/", profile: "/profile/" } as const;

/** The address of one listing's page: its poster and id in the query, both checked when read. */
export function listingHref(key: ListingKey): string {
  return `${DIRECTORY_PATHS.listing}?poster=${encodeURIComponent(key.poster)}&id=${listingIdText(key.id)}`;
}

/** The address of a profile: the registered name in the query, checked when read. */
export function profileHref(name: string): string {
  return `${DIRECTORY_PATHS.profile}?name=${encodeURIComponent(name)}`;
}
