import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FISHING } from "../copy_rules";
import * as copy from "./copy";
import { UNBROKEN_TERMS } from "./keep_together";
import { LandingPage } from "./LandingPage";
import { NotFoundPage } from "./NotFoundPage";
import { DOORS, MAIN_ID, NAV_LINKS, SECTION_IDS } from "./sections";

// What the pages say, and where their links go, checked without a browser.

const html = renderToStaticMarkup(<LandingPage />);
const notFoundHtml = renderToStaticMarkup(<NotFoundPage />);

// The words a visitor can read: the markup with tags and attributes taken out.
function readable(markup: string): string {
  return markup
    .replace(/<svg[\s\S]*?<\/svg>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

// The words a screen reader or a tooltip adds: names, titles and descriptions.
function spoken(markup: string): string[] {
  return [...markup.matchAll(/\s(?:aria-label|title|alt)="([^"]*)"/g)].map((match) => match[1] ?? "");
}

const visible = readable(html);

// Every string in copy.ts. A "key" is a name the code uses, not a word on the page.
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([name, inner]) => (name === "key" ? [] : strings(inner)));
  }
  return [];
}

const words = strings(copy);

// Everything either page can say, shown or spoken, in lower case.
const everything = [...words, visible, readable(notFoundHtml), ...spoken(html), ...spoken(notFoundHtml)]
  .join("\n")
  .toLowerCase();

function sectionHtml(id: string): string {
  const start = html.indexOf(`<section id="${id}"`);
  expect(start, `section ${id} is on the page`).toBeGreaterThan(-1);
  const end = html.indexOf("<section id=", start + 1);
  return html.slice(start, end === -1 ? html.indexOf("</main>") : end);
}

function sentences(text: string): string[] {
  return text.split(/(?<=[.?!])\s+/).filter(Boolean);
}

describe("the page's links", () => {
  it("has each anchor once", () => {
    expect(new Set(SECTION_IDS).size).toBe(SECTION_IDS.length);
    for (const id of [...SECTION_IDS, MAIN_ID]) {
      expect(html.split(`id="${id}"`).length - 1, `id ${id}`).toBe(1);
    }
  });

  it("has no in-page link to a missing id", () => {
    const hrefs = [...html.matchAll(/href="(#[^"]*)"/g)].map((match) => match[1] ?? "");
    expect(hrefs.length).toBeGreaterThan(20);
    for (const target of hrefs) expect(html.includes(`id="${target.slice(1)}"`), target).toBe(true);
  });

  it("goes into the app once, a text link to the directory for visitors", () => {
    const anchors = [...html.matchAll(/<a\s[^>]*>/g)].map((match) => match[0]);
    const inside = anchors.filter((tag) => /href="\//.test(tag));
    expect(inside).toEqual([expect.stringContaining('href="/directory/"')]);
    expect(inside[0]).not.toMatch(/\bbg-(primary|accent)\b/);
  });

  it("leaves the page for elsewhere in exactly two places, both plain links to the sibling product", () => {
    const anchors = [...html.matchAll(/<a\s[^>]*>/g)].map((match) => match[0]);
    const away = anchors.filter((tag) => !/href="#/.test(tag) && !tag.includes('href="/directory/"'));
    expect(away).toHaveLength(2);
    for (const tag of away) {
      expect(tag).toContain(`href="${copy.SIBLING.url}"`);
      expect(tag).toContain('rel="noopener"');
      // A text link, never a filled button.
      expect(tag).not.toMatch(/\bbg-(primary|accent)\b/);
    }
    expect(new URL(copy.SIBLING.url).host).not.toBe(new URL(copy.SITE.url).host);
  });

  it("names each link in the top bar for the section it scrolls to, and gives every such section a link", () => {
    expect(NAV_LINKS.map((link) => link.to)).toEqual([
      "work",
      "customers",
      "business",
      "card",
      "privacy",
      "cost",
      "questions",
    ]);
    // Not the names of areas of an app that does not exist.
    for (const area of ["Discover", "Jobs", "Businesses", "Services", "Opportunities", "Messages", "Profile"]) {
      expect(NAV_LINKS.map((link) => link.label)).not.toContain(area);
    }
    expect(DOORS.map((door) => door.to)).toEqual(["work", "business", "customers"]);
  });

  it("sends the wrong-address page's links back to the front page", () => {
    const hrefs = [...notFoundHtml.matchAll(/href="([^"]*)"/g)].map((match) => match[1] ?? "");
    expect(hrefs).toContain("/");
    for (const target of hrefs) {
      const known =
        target === "/" || target.startsWith("/#") || target === `#${MAIN_ID}` || target === copy.SIBLING.url;
      expect(known, target).toBe(true);
    }
  });
});

describe("the page's structure", () => {
  it("has one h1, and headings that never skip a level", () => {
    for (const markup of [html, notFoundHtml]) {
      const levels = [...markup.matchAll(/<h([1-6])[\s>]/g)].map((match) => Number(match[1]));
      expect(levels.filter((level) => level === 1)).toHaveLength(1);
      expect(levels[0]).toBe(1);
      levels.reduce((before, level) => {
        expect(level - before, `h${before} followed by h${level}`).toBeLessThanOrEqual(1);
        return level;
      });
    }
  });

  it("names every section by its own heading", () => {
    for (const labelled of html.matchAll(/aria-labelledby="([^"]+)"/g)) {
      expect(html.includes(`id="${labelled[1]}"`), labelled[1]).toBe(true);
    }
  });

  it("puts the sibling product near the end, as a small row", () => {
    const order = [...html.matchAll(/<section id="([^"]+)"/g)].map((match) => match[1]);
    expect(order.slice(-2)).toEqual(["sibling", "closing"]);
    const row = sectionHtml("sibling");
    expect(row).not.toContain("on-evergreen");
    expect(row).not.toMatch(/text-step-[345]/);
    expect(copy.SIBLING_NOTE.heading.startsWith(copy.SITE.name)).toBe(true);
  });

  it("hides nothing readable from a screen reader, so nothing is drawn as a control that is not one", () => {
    // Only pictures are hidden: an element marked aria-hidden never holds words of its own.
    expect(html).not.toMatch(/aria-hidden="true"[^>]*>\s*[A-Za-z]/);
    // The sample request list is a picture of a list. It has no buttons, real or drawn.
    const sample = sectionHtml("business");
    expect(sample).not.toContain("<button");
    expect(sample).not.toMatch(/>\s*(Answer|Pass)\s*</);
    expect(readable(sample)).toContain(copy.SAMPLES.inbox.note);
  });

  it("marks every control that needs script, and keeps both names of the theme switch in the markup", () => {
    const buttons = [...html.matchAll(/<button\s[^>]*>/g)].map((match) => match[0]);
    expect(buttons.length).toBe(2);
    for (const tag of buttons) expect(tag).toContain("needs-script");
    expect(html).toContain(copy.LABELS.toDark);
    expect(html).toContain(copy.LABELS.toLight);
  });

  it("carries the menu's links in the markup, for a page whose script has not run", () => {
    const panel = /<nav[^>]*class="[^"]*nav-panel[^"]*"[^>]*>[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
    for (const link of NAV_LINKS) expect(panel, link.label).toContain(`>${link.label}</a>`);
  });
});

describe("honesty (rule K-04)", () => {
  // Kalux is not live: no accounts, no postings, no prices, no users, no reviews.
  const FORBIDDEN: readonly (string | RegExp)[] = [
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
    // No price and no word on where fees go: neither is decided.
    /\bcents?\b/,
    "foundation",
    // Nothing about a person's activity (rule K-03).
    /\bactiv/,
  ];

  it("makes none of the claims that would say Kalux is live, priced or watching", () => {
    for (const claim of FORBIDDEN) {
      const found = typeof claim === "string" ? everything.includes(claim) : claim.test(everything);
      expect(found, String(claim)).toBe(false);
    }
  });

  it("says it is being built, at the top and in every section that describes a feature", () => {
    expect(visible).toContain(copy.STATUS);
    expect(html.indexOf(copy.STATUS)).toBeLessThan(html.indexOf('<section id="work"'));
    for (const id of ["work", "customers", "business", "card", "privacy", "cost", "questions"]) {
      expect(sectionHtml(id), id).toContain(copy.LABELS.beingBuilt);
    }
    expect(sectionHtml("privacy")).toContain(copy.PRIVACY.smallPrint);
  });

  it("ends by saying that accounts are not open, with no form and no address to write to", () => {
    const closing = sectionHtml("closing");
    expect(closing).toContain(`>${copy.CLOSING.heading}</h2>`);
    expect(copy.CLOSING.heading).toMatch(/not open yet/);
    expect(readable(closing)).toContain(copy.CLOSING.text);
    for (const markup of [html, notFoundHtml]) {
      expect(markup).not.toMatch(/<(form|input|textarea|select)\b/);
      expect(markup).not.toContain("mailto:");
    }
    expect(everything).not.toMatch(/[a-z0-9._-]+@[a-z0-9-]+\.[a-z]/);
  });

  // A sentence about a feature has to say for itself that the feature is not here yet.
  // The reader should never need a tag from a screen earlier.
  const NOT_YET = /\b(will|planned|being built|yet|later)\b/i;

  // Sentences that are true on the day as written, so they need no such word.
  const TRUE_TODAY = new Set([
    "A blockchain built for privacy.",
    "It lets an app prove something is true without showing the details behind it.",
    "Nothing sent to Aleo is ever deleted.",
    "Kalux is a sibling of Hewn, open-source accounting and payroll on Aleo, from the same builder.",
  ]);

  it("writes every sentence about a feature in the future tense, or says it is planned", () => {
    const { WORK, CUSTOMERS, BUSINESS, CARD, PRIVACY, COST, QUESTIONS, SIBLING_NOTE, CLOSING, HERO, SAMPLES } = copy;
    const about = [
      HERO.support,
      ...Object.values(copy.DOORS).map((door) => door.line),
      ...[WORK, CUSTOMERS, BUSINESS].flatMap((part) => [part.text, ...part.points]),
      SAMPLES.inbox.note,
      CARD.text,
      PRIVACY.text,
      PRIVACY.locks.text,
      PRIVACY.locks.limits,
      PRIVACY.noServer.text,
      PRIVACY.smallPrint,
      COST.text,
      ...QUESTIONS.items.map((item) => item.a),
      SIBLING_NOTE.text,
      CLOSING.text,
    ];
    const checked = about.flatMap(sentences);
    expect(checked.length).toBeGreaterThan(40);
    for (const sentence of checked) {
      expect(NOT_YET.test(sentence) || TRUE_TODAY.has(sentence), sentence).toBe(true);
    }
    // The allowance is not a loophole: each sentence in it is really on the page.
    for (const sentence of TRUE_TODAY) expect(checked, sentence).toContain(sentence);
  });

  // Reviews, credentials, the business mark and opportunities are built in the app over programs
  // that are not deployed (docs/plan/PLAN.md, decisions 18 to 20). Every line about one says, in that line,
  // that it is built and opens only when the programs are live, and none says that any exists today.
  it("says the four later features are built and open when the programs are live, never that they exist", () => {
    // Any word for one of the four, singular or plural, the vouching and the label's own words.
    const later = /\b(reviews?|credentials?|opportunit(y|ies)|marks?|markers?|vouch(es|ed|ing)?|domain checked)\b/i;
    const opens = `are built and will open when ${copy.SITE.name}'s programs are live on the Aleo network.`;
    const lists = new Set<string>(copy.PRIVACY.levels.flatMap((level) => [...level.items]));
    // The headline's "Opportunity" is the word, not the feature.
    expect(copy.HERO.headline).toBe("Where People and Opportunity Connect.");
    const exempt = new Set<string>([...lists, copy.HERO.headline]);
    const about = words.filter((text) => later.test(text) && !exempt.has(text));
    for (const topic of ["Reviews", "Credentials", "Opportunities", "Marks"]) {
      expect(about.filter((text) => text.includes(`${topic} ${opens}`)), topic).toHaveLength(1);
    }
    for (const text of about) expect(text, text).toContain(opens);
    // The pattern finds a line by the label's words or by vouching, even without the feature's name.
    expect(later.test('Once a business accepts, "Domain checked:" and its domain show beside its name.')).toBe(true);
    expect(later.test("A business you worked for will vouch for you.")).toBe(true);
    expect(later.test("Post an opportunity for other businesses.")).toBe(true);
    // The items in the privacy lists sit under the section's own line that it is not live yet.
    expect(copy.PRIVACY.smallPrint).toMatch(/not live yet/);
    for (const text of words) {
      expect(text, text).not.toMatch(/\bverified\b/i);
      expect(text, text).not.toMatch(/(read|see) (the|their|its) reviews/i);
      expect(text, text).not.toMatch(/only from real customers/i);
    }
  });

  it("shows on the card that an account exists and since when, and nothing else", () => {
    expect(copy.SAMPLES.card.rows.map((row) => row.term)).toEqual(["Kind of account", "On Kalux since"]);
    // No date on any sample.
    expect(strings(copy.SAMPLES).join(" ")).not.toMatch(/\b(19|20)\d\d\b/);
  });

  it("lists as public everything the privacy model makes public", () => {
    const [open, yours] = copy.PRIVACY.levels;
    // A request on the board is public words without the customer's name (decision 15); a
    // private request is the customer's to show, to the businesses they pick.
    expect(open.items).toContain("A request on the board, without your name");
    expect(open.items).toContain("That your account exists, and since when");
    expect(yours.items).toContain("A request you send to businesses you pick");
    for (const text of words) expect(text, text).not.toMatch(/read only by businesses in the field/);
    const kept = copy.QUESTIONS.items.find((item) => item.q === "Where will my data be kept?")?.a ?? "";
    expect(kept).toMatch(/sealed records on the Aleo network/);
    expect(kept).toMatch(/ever deleted/);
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
    expect(readable(sectionHtml("privacy"))).toContain(copy.PRIVACY.locks.limits);
    expect(copy.PRIVACY.locks.limits).toMatch(/does not change/);
    expect(copy.PRIVACY.locks.limits).toMatch(/ever deleted/);
    // The cost of the signed first message: the recipient holds proof of who sent it.
    expect(copy.PRIVACY.locks.limits).toMatch(/signed/);
    expect(copy.PRIVACY.locks.limits).toMatch(/hold proof that your account sent/);
    expect(copy.PRIVACY.locks.limits).toMatch(/only the outer lock/);
    // The answer to a first message makes the key too, so the limit is on each side's first.
    expect(copy.PRIVACY.locks.limits).toMatch(/first message each of you sends/);
    // What the outer lock alone covers is not built to hold against quantum computers.
    expect(copy.PRIVACY.locks.limits).toMatch(/who writes to whom are not built to hold against quantum computers/);
    // Shield's proving service sees the signing account and the recipient of every message.
    expect(copy.PRIVACY.locks.limits).toMatch(/for every message, which account sent it and who it goes to/);
  });

  // Shield's proving service sees which account applied to which posting (app/src/apply/README.md),
  // so nothing may say that where someone applied is private or stays between two parties.
  it("does not promise more about applying than the proving service allows", () => {
    const [, , always] = copy.PRIVACY.levels;
    expect(always.items).toContain("Who applied to what (nothing public shows it)");
    expect(always.items).not.toContain("Who applied to what");
    for (const text of words) {
      expect(text, text).not.toMatch(/stay between you/i);
      expect(text, text).not.toMatch(/where you applied will stay private/i);
    }
    expect(copy.WORK.points.join(" ")).toMatch(/Shield's proving service.* will see which posting you applied to/);
  });

  // No slice builds or plans interviews or agreements (docs/product/PRIVACY_MODEL.md: "Interview details
  // and agreements are not built in Kalux"), so neither the page nor its document promises them.
  // Job offers are built (app/src/reviews), so they stay.
  it("promises nothing about interviews or agreements, which nothing builds", () => {
    const path = fileURLToPath(new URL("../../../../docs/design/LANDING_PAGE.md", import.meta.url));
    const document = readFileSync(path, "utf8").toLowerCase();
    for (const text of [everything, document]) {
      expect(text).not.toMatch(/\binterviews?\b/);
      expect(text).not.toMatch(/\bagreements?\b/);
    }
    const [, , always] = copy.PRIVACY.levels;
    expect(always.items).toContain("Job offers");
    expect(copy.WORK.points).toContain("Offers and messages will be sealed between you and the business.");
  });

  // kalux_requests_v1: the field check sorts answers and keeps nobody out, which business answered
  // is public, and Shield's proving service sees the account that posts.
  it("does not draw a field of work as a gate, and says who can see a request and its answers", () => {
    for (const text of words) expect(text, text).not.toMatch(/only businesses in/i);
    const [board, chosen] = copy.CUSTOMERS.points;
    expect(board).toMatch(/Shield's proving service will see which account posted it/);
    expect(board).toMatch(/which business answered will be public/);
    expect(copy.BUSINESS.points.join(" ")).toMatch(/that you answered it will be public/);
    // The private path is built in the app (#31) and not live, and its first message is signed:
    // future tense, and no "only they can read it".
    expect(chosen).toMatch(/will also be able to send a request only to the businesses you pick/);
    expect(chosen).toMatch(/hold proof that it came from your account/);
    for (const text of words) expect(text, text).not.toMatch(/only they will be able to read/i);
  });

  // kalux_cards_v1 keeps holder, issue height and shown in a public mapping, shown or not.
  it("says hiding the card only asks apps not to draw it", () => {
    expect(copy.CARD.text).toMatch(/asks apps not to draw it/);
    expect(copy.CARD.text).toMatch(/still be able to see that it was issued, to which account, and when/);
    expect(copy.CARD.text).not.toMatch(/choose whether it is shown/);
  });

  it("keeps each algorithm's name on one line", () => {
    const privacy = sectionHtml("privacy");
    for (const term of UNBROKEN_TERMS) {
      const kept = privacy.split(`<span class="whitespace-nowrap">${term}</span>`).length - 1;
      const all = privacy.split(term).length - 1;
      expect(kept, term).toBeGreaterThan(0);
      // Every time the term is drawn, it is inside a span that does not wrap. The screen-reader
      // caption names no algorithm.
      expect(kept, term).toBe(all);
    }
  });

  it("draws the inner lock as the one built to hold against quantum computers, and not the outer", () => {
    const { diagram } = copy.PRIVACY.locks;
    const privacy = readable(sectionHtml("privacy"));
    for (const text of [diagram.outer, diagram.outerNote, diagram.inner, diagram.innerNote, diagram.message, diagram.caption]) {
      expect(privacy, text).toContain(text);
    }
    expect(diagram.innerNote).toMatch(/ML-KEM-768/);
    expect(diagram.innerNote).toMatch(/Built to hold against quantum computers/);
    expect(diagram.outerNote).toMatch(/Not built to hold against quantum computers/);
    // No third layer: the post-quantum part is inside lock two, not planned around it.
    expect(everything).not.toMatch(/third layer/);
    expect(copy.PRIVACY.locks.text).toMatch(/ML-KEM-768/);
    // The inner box comes inside the outer one, and the message inside both.
    const at = (text: string) => html.indexOf(text);
    expect(at(diagram.outer)).toBeLessThan(at(diagram.inner));
    expect(at(diagram.inner)).toBeLessThan(at(`${diagram.message}</p>`));
  });

  it("says there is a network fee, so nothing is called free", () => {
    for (const text of words) expect(text, text).not.toMatch(/\bfree\b/i);
    expect(copy.COST.rows.map((row) => row.who)).toContain("Anything sent on Aleo");
  });

  it("does not say where the name comes from", () => {
    for (const word of ["sahaptin", "sockeye", "the name kalux", "named after", "the word for"]) {
      expect(everything.includes(word), word).toBe(false);
    }
  });
});

describe("how the copy is written", () => {
  it("uses no em dash", () => {
    const emDash = String.fromCharCode(0x2014);
    for (const text of words) expect(text.includes(emDash), text).toBe(false);
  });

  // No word from fishing, anywhere a visitor or a search engine can read (docs/design/DESIGN.md, Voice).
  // The list is shared with the app's test (../copy_rules.ts).
  it("uses no word from fishing, on either page or in what is sent to search engines", () => {
    expect(everything).toContain(copy.SITE.description.toLowerCase());
    expect(everything).toContain(copy.NOT_FOUND.text.toLowerCase());
    for (const word of FISHING) expect(word.exec(everything)?.[0], String(word)).toBeUndefined();
  });

  it("agrees with docs/design/LANDING_PAGE.md, string for string", () => {
    const path = fileURLToPath(new URL("../../../../docs/design/LANDING_PAGE.md", import.meta.url));
    const document = readFileSync(path, "utf8").replace(/\s+/g, " ");
    for (const text of words) expect(document.includes(text), text).toBe(true);
    // And the document quotes nothing the page has dropped.
    for (const gone of ["one cent", "Foundation", "Activity", "a little cyan", "third layer", "so far it is one page"]) {
      expect(document.includes(gone), gone).toBe(false);
    }
  });
});
