// Where the directory pages live, as plain strings. This module imports nothing, so the landing
// page can link to the directory without reaching packages/chain (scripts/site_policy.mjs follows
// the landing page's imports and fails the landing-only build if any of them reaches the chain).
// The directory, one listing and a profile are open to anyone; a business's own listings and an
// account's own card need its account.

export const DIRECTORY_PATHS = { all: "/directory/", listing: "/directory/listing/", yours: "/directory/yours/", card: "/card/", profile: "/profile/" } as const;
