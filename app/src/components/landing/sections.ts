// The landing page's anchors, in page order, and every link that points at one.
// The page, the top bar and the footer all read from here, and landing.test.ts
// checks that no link points at an anchor the page doesn't have.

export const SECTION_IDS = [
  "discover",
  "work",
  "customers",
  "requests",
  "business",
  "card",
  "privacy",
  "cost",
  "sibling",
  "questions",
  "doors",
] as const;

export type SectionId = (typeof SECTION_IDS)[number];

export type SectionLink = { label: string; to: SectionId };

// The app's seven areas. On this page each one scrolls to the section that describes it.
export const NAV_LINKS: readonly SectionLink[] = [
  { label: "Discover", to: "discover" },
  { label: "Jobs", to: "work" },
  { label: "Businesses", to: "customers" },
  { label: "Services", to: "requests" },
  { label: "Opportunities", to: "business" },
  { label: "Messages", to: "privacy" },
  { label: "Profile", to: "card" },
];

export type DoorLink = { title: string; line: string; to: SectionId };

// The three doors. Equal weight, always in this order.
export const DOORS: readonly DoorLink[] = [
  {
    title: "I'm looking for work",
    line: "See jobs from local businesses and apply in private.",
    to: "work",
  },
  {
    title: "I run a business",
    line: "Post jobs, answer customer requests, and be found.",
    to: "business",
  },
  {
    title: "I need work done",
    line: "Find a business, or post what you need.",
    to: "customers",
  },
];

export const MAIN_ID = "main";

export function href(id: SectionId): string {
  return `#${id}`;
}
