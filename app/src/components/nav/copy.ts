// The words for the app's places in the top bar, and for the landing page's one link into the
// directory.
//
// Rules (nav.test.tsx holds them): nothing claims what is not built (rule K-04); no em dash; no
// word from fishing.

export const PLACES = {
  /** The top bar's link to the directory. */
  directory: "Directory",
  /** The button that holds the places a phone has no room for, when none of them is the current page. */
  more: "More",
  /** What a screen reader hears for that button's list. */
  moreLabel: "More places",
  /** The navigation a visitor sees: the places open without an account. */
  visitorNav: "Places",
} as const;

export const LANDING_DIRECTORY = {
  /** The landing page's one link into the directory, for visitors. */
  link: "Browse the business directory",
  note: "Anyone can read it, without an account. Listings appear there once the listings program is deployed on the Aleo network.",
} as const;
