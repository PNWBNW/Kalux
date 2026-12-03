import { DOORS as DOOR_WORDS, NAV } from "./copy";

// The landing page's anchors, in page order, and every link that points at one.
// The page, the top bar and the footer all read from here. A link's target is typed, so
// one that points at an anchor missing from this list does not compile, and
// landing.test.tsx checks that the page really carries each anchor once.

export const SECTION_IDS = [
  "top",
  "work",
  "customers",
  "business",
  "card",
  "privacy",
  "cost",
  "questions",
  "sibling",
  "closing",
] as const;

export type SectionId = (typeof SECTION_IDS)[number];

export type SectionLink = { label: string; to: SectionId };

// The page's own links, in page order. Each is named for the section it scrolls to, not
// for an area of the app: there is no app to open yet.
export const NAV_LINKS: readonly SectionLink[] = [
  { label: NAV.work, to: "work" },
  { label: NAV.customers, to: "customers" },
  { label: NAV.business, to: "business" },
  { label: NAV.card, to: "card" },
  { label: NAV.privacy, to: "privacy" },
  { label: NAV.cost, to: "cost" },
  { label: NAV.questions, to: "questions" },
];

export type DoorLink = { title: string; line: string; to: SectionId };

// The three doors. Equal weight, always in this order.
export const DOORS: readonly DoorLink[] = [
  { ...DOOR_WORDS.work, to: "work" },
  { ...DOOR_WORDS.business, to: "business" },
  { ...DOOR_WORDS.customers, to: "customers" },
];

export const MAIN_ID = "main";

// A link to a section. From another page, pass the landing page's path as `from`.
export function href(id: SectionId, from = ""): string {
  return `${from}#${id}`;
}
