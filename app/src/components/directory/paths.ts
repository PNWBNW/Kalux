import type { ListingKey } from "@kalux/chain";
import { listingIdText } from "../../directory/directory";
import { fragmentHref } from "../address/fragment";

// Where the directory pages live. The directory, one listing and a profile are open to anyone; a
// business's own listings and an account's own card need its account.

export const DIRECTORY_PATHS = { all: "/directory/", listing: "/directory/listing/", yours: "/directory/yours/", card: "/card/", profile: "/profile/" } as const;

/** The keys of a listing's address, and of a profile's. */
export const LISTING_KEYS = ["poster", "id"] as const;
export const PROFILE_KEYS = ["name"] as const;

/** The address of one listing's page: its poster and id after "#", both checked when read. */
export function listingHref(key: ListingKey): string {
  return fragmentHref(DIRECTORY_PATHS.listing, { poster: key.poster, id: listingIdText(key.id) });
}

/** The address of a profile: the registered name after "#", checked when read. */
export function profileHref(name: string): string {
  return fragmentHref(DIRECTORY_PATHS.profile, { name });
}
