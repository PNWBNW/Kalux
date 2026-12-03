import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as copy from "./copy";
import { LandingPage } from "./LandingPage";
import { DOORS, MAIN_ID, NAV_LINKS, SECTION_IDS } from "./sections";

// What the page says, and where its links go, checked without a browser.

const html = renderToStaticMarkup(<LandingPage />);

// The words a visitor can read: the markup with tags and attributes taken out.
const visible = html
  .replace(/<svg[\s\S]*?<\/svg>/g, " ")
  .replace(/<[^>]+>/g, " ")
  .replace(/&#x27;/g, "'")
  .replace(/&amp;/g, "&")
  .replace(/\s+/g, " ");

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

const words = strings(copy);

function sectionHtml(id: string): string {
  const start = html.indexOf(`<section id="${id}"`);
  expect(start, `section ${id} is on the page`).toBeGreaterThan(-1);
  const end = html.indexOf("<section id=", start + 1);
  return html.slice(start, end === -1 ? undefined : end);
}

describe("the page's links", () => {
  it("has each anchor once", () => {
    expect(new Set(SECTION_IDS).size).toBe(SECTION_IDS.length);
    for (const id of [...SECTION_IDS, MAIN_ID]) {
      expect(html.split(`id="${id}"`).length - 1, `id ${id}`).toBe(1);
    }
  });

  it("points every navigation link and door at an anchor that exists", () => {
    const known = new Set<string>(SECTION_IDS);
    for (const link of NAV_LINKS) expect(known.has(link.to), link.label).toBe(true);
    for (const door of DOORS) expect(known.has(door.to), door.title).toBe(true);
    expect(DOORS).toHaveLength(3);
  });

  it("has no in-page link to a missing id, and leaves the page only for the sibling product", () => {
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1] ?? "");
    expect(hrefs.length).toBeGreaterThan(20);
    for (const target of hrefs) {
      if (target.startsWith("#")) {
        expect(html.includes(`id="${target.slice(1)}"`), target).toBe(true);
      } else {
        expect(target).toBe(copy.SIBLING.url);
      }
    }
  });
});

describe("the page's structure", () => {
  it("has one h1, and headings that never skip a level", () => {
    const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map((match) => Number(match[1]));
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    expect(levels[0]).toBe(1);
    levels.reduce((before, level) => {
      expect(level - before, `h${before} followed by h${level}`).toBeLessThanOrEqual(1);
      return level;
    });
  });

  it("names every section by its own heading", () => {
    for (const labelled of html.matchAll(/aria-labelledby="([^"]+)"/g)) {
      expect(html.includes(`id="${labelled[1]}"`), labelled[1]).toBe(true);
    }
  });
});

describe("honesty (rule K-04)", () => {
  // Kalux is not live: no accounts, no postings, no prices, no users.
  const FORBIDDEN = [
    "live now",
    "now live",
    "is live",
    "we're live",
    "launched",
    "join thousands",
    "trusted by",
    "customers love",
    "sign up",
    "sign in",
    "log in",
    "get started",
    "create your account",
    "open an account",
    "download",
    "$",
    "%",
    "per month",
    "testnet",
    "mainnet",
  ];

  it("makes none of the claims that would say Kalux is live", () => {
    const all = [...words, visible].join("\n").toLowerCase();
    for (const claim of FORBIDDEN) expect(all.includes(claim), `"${claim}"`).toBe(false);
  });

  it("says it is being built, at the top and in every section that describes a feature", () => {
    expect(visible).toContain(copy.STATUS);
    expect(html.indexOf(copy.STATUS)).toBeLessThan(html.indexOf('<section id="work"'));
    for (const id of ["work", "customers", "business", "card", "privacy", "cost"]) {
      expect(sectionHtml(id), id).toContain(copy.LABELS.beingBuilt);
    }
    expect(sectionHtml("doors")).toContain(copy.CLOSING.note);
  });

  it("labels every example as a sample", () => {
    const { jobs, listing, request, inbox, card } = copy.SAMPLES;
    const titles = [...jobs.map((job) => job.title), listing.name, request.title, inbox.title, card.name];
    const tags = html.split(`>${copy.LABELS.sample}</span>`).length - 1;
    expect(tags).toBe(titles.length);
    for (const title of titles) {
      const at = html.indexOf(`>${title}<`);
      expect(at, title).toBeGreaterThan(-1);
      // The tag sits in the same card as the title, a few elements away at most.
      const near = html.slice(Math.max(0, at - 600), at + 600);
      expect(near, title).toContain(`>${copy.LABELS.sample}</span>`);
    }
  });

  it("states the known limits wherever it describes the two locks", () => {
    expect(sectionHtml("privacy")).toContain(copy.PRIVACY.locks.limits);
    expect(copy.PRIVACY.locks.limits).toMatch(/does not change/);
    expect(copy.PRIVACY.locks.limits).toMatch(/ever deleted/);
  });

  it("does not say where the name comes from", () => {
    const all = [...words, visible].join("\n").toLowerCase();
    for (const word of ["sahaptin", "sockeye", "the name kalux", "named after", "the word for"]) {
      expect(all.includes(word), word).toBe(false);
    }
  });
});

describe("how the copy is written", () => {
  it("uses no em dash", () => {
    const emDash = String.fromCharCode(0x2014);
    for (const text of words) expect(text.includes(emDash), text).toBe(false);
  });

  it("keeps the page's own address and the sibling's apart", () => {
    expect(new URL(copy.SITE.url).host).toBe("kalux.hewnaccounting.com");
    expect(new URL(copy.SIBLING.url).host).not.toBe(new URL(copy.SITE.url).host);
  });
});
