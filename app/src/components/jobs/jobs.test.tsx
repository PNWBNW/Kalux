import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { PRODUCT_NAME } from "@kalux/core";
import { NETWORKS, createExplorer } from "@kalux/chain";
import { ShieldProvider, createFakeShield } from "@kalux/wallet";
import { memoryVault } from "../../account/test_support";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { NO_FILTERS, type PostingList, nextPage } from "./board";
import { BoardBody, BoardPage } from "./BoardPage";
import { fromHex } from "@kalux/crypto";
import { type ChainPosting } from "@kalux/chain";
import { encodePostingBody } from "@kalux/core";
import { PostingCard } from "./PostingCard";
import * as copy from "./copy";
import * as applyCopy from "../apply/copy";
import { JobsFrame } from "./JobsFrame";
import { failureText } from "./parts";
import { BadLink, PostingBody, PostingDetail, PostingFromAddress } from "./PostingPage";
import { at, linkProblems } from "../address/test_support";
import { postingHref } from "./paths";
import type { ListState } from "./reads";
import { SAMPLE_ACCOUNTS, SAMPLE_HEIGHT, SAMPLE_POSTINGS, sampleChain, sampleId } from "./sample_board";
import { OwnList } from "./YourPostingsPage";
import { WHEN } from "../when/copy";

// The jobs pages' words and markup, checked without a browser: every string in copy.ts, and each
// state of the board, a posting and a business's own list, filled from the sample board through
// chain's readers. Then the source: the sample never reaches the real build.

// The page is given its address by the test, in place of the browser's.
vi.mock("../address/useAddress", async () => ({ useAddress: (await import("../address/test_support")).useGivenAddress }));

const noop = () => {};
const explorer = createExplorer({ network: NETWORKS.testnet, fetch: async () => new Response("null") });

function visitor(): AccountContext {
  const nothing = async () => {};
  return {
    status: "out",
    vault: memoryVault(),
    chain: { explorer },
    session: null,
    state: null,
    problem: null,
    rememberedUntil: null,
    door: null,
    secret: null,
    hasRecoveryKey: null,
    namesOpen: false,
    step: "door",
    facts: { door: null, setup: null, profile: null, namesOpen: false },
    pickDoor: noop,
    open: nothing,
    reload: nothing,
    forgetSecret: noop,
    logOut: nothing,
  };
}

const render = (node: ReactNode) =>
  renderToStaticMarkup(
    <ShieldProvider explorer={explorer} appName={PRODUCT_NAME} port={createFakeShield()}>
      <AccountContextProvider value={visitor()}>{node}</AccountContextProvider>
    </ShieldProvider>,
  );

const board = (state: ListState, extra: Partial<Parameters<typeof BoardBody>[0]> = {}) =>
  render(<BoardBody state={state} filters={NO_FILTERS} onFilters={noop} showByName={false} onShowByName={noop} onMore={noop} onRetry={noop} {...extra} />);

let sampleList: PostingList;
let firstPage: PostingList;
let ownList: PostingList;
const html: Record<string, string> = {};

beforeAll(async () => {
  const chain = await sampleChain();
  const first = await nextPage(chain, { kind: "board" }, null);
  if (first.kind !== "ok") throw new Error(first.kind);
  firstPage = first.value;
  let list = first.value;
  while (list.next !== null) {
    const r = await nextPage(chain, { kind: "board" }, list);
    if (r.kind !== "ok") throw new Error(r.kind);
    list = r.value;
  }
  sampleList = list;
  const own = await nextPage(chain, { kind: "business", account: SAMPLE_ACCOUNTS[0] }, null);
  if (own.kind !== "ok") throw new Error(own.kind);
  ownList = own.value;

  const open = sampleList.entries.find((e) => e.kind === "posting" && e.posting.status === "open" && e.posting.businessName === "held");
  const closed = sampleList.entries.find((e) => e.kind === "posting" && e.posting.status === "closed");
  const unheld = sampleList.entries.find((e) => e.kind === "posting" && e.posting.businessName === "not_held");
  const removed = sampleList.entries.find((e) => e.kind === "posting" && e.posting.status === "removed");
  if (open?.kind !== "posting" || closed?.kind !== "posting" || unheld?.kind !== "posting" || removed?.kind !== "posting") throw new Error("sample lacks a case");

  Object.assign(html, {
    boardNotLive: board({ list: null, phase: "not_live", failure: null }),
    boardLoading: board({ list: null, phase: "first", failure: null }),
    boardFailed: board({ list: null, phase: "failed", failure: { reason: "rate_limited", retryAfterMs: 12_000, status: 429 } }),
    boardEmpty: board({ list: { total: 0, entries: [], next: null, height: 5 }, phase: "idle", failure: null }),
    boardFirst: board({ list: firstPage, phase: "idle", failure: null }),
    boardMore: board({ list: firstPage, phase: "more", failure: null }),
    boardMoreFailed: board({ list: firstPage, phase: "failed", failure: { reason: "server_error", status: 503 } }),
    boardAll: board({ list: sampleList, phase: "idle", failure: null }),
    boardShown: board({ list: sampleList, phase: "idle", failure: null }, { showByName: true }),
    boardNoMatch: board({ list: firstPage, phase: "idle", failure: null }, { filters: { ...NO_FILTERS, jobKind: "apprenticeship", placeType: "remote" } }),
    postingLoading: render(<PostingBody state={{ phase: "loading" }} onRetry={noop} signedIn={false} />),
    postingNotLive: render(<PostingBody state={{ phase: "not_live" }} onRetry={noop} signedIn={false} />),
    postingFailed: render(<PostingBody state={{ phase: "failed", failure: { reason: "timeout" } }} onRetry={noop} signedIn={false} />),
    postingNone: render(<PostingBody state={{ phase: "ready", posting: null }} onRetry={noop} signedIn={false} />),
    postingRemoved: render(<PostingBody state={{ phase: "ready", posting: removed.posting }} onRetry={noop} signedIn={false} />),
    postingOpen: render(<PostingBody state={{ phase: "ready", posting: open.posting }} onRetry={noop} signedIn={false} />),
    postingApply: render(<PostingDetail posting={open.posting} signedIn={false} applyOpen />),
    postingApplySignedIn: render(<PostingDetail posting={open.posting} signedIn applyOpen />),
    postingClosed: render(<PostingBody state={{ phase: "ready", posting: closed.posting }} onRetry={noop} signedIn={false} />),
    postingUnheld: render(<PostingBody state={{ phase: "ready", posting: unheld.posting }} onRetry={noop} signedIn={false} />),
    badMissing: render(<BadLink problem="missing" />),
    badPoster: render(<BadLink problem="bad_poster" />),
    badId: render(<BadLink problem="bad_id" />),
    ownEmpty: render(<OwnList state={{ list: { total: 0, entries: [], next: null, height: 5 }, phase: "idle", failure: null }} onMore={noop} onRetry={noop} />),
    ownList: render(<OwnList state={{ list: ownList, phase: "idle", failure: null }} onMore={noop} onRetry={noop} />),
    ownNotLive: render(<OwnList state={{ list: null, phase: "not_live", failure: null }} onMore={noop} onRetry={noop} />),
    visitorFrame: render(<JobsFrame>{"Sample"}</JobsFrame>),
  });
}, 60_000);

function copyStrings(value: unknown): string[] {
  if (typeof value === "function") {
    const out = (value as (...a: unknown[]) => unknown)(3, 3);
    const again = (value as (...a: unknown[]) => unknown)("Sample", "Sample");
    return [out, again].filter((s): s is string => typeof s === "string");
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.values(value).flatMap(copyStrings);
  return strings(value);
}

describe("the jobs pages' words", () => {
  const words = copyStrings(copy);
  let everything = "";
  beforeAll(() => {
    everything = [...words, ...Object.values(html).flatMap((h) => [readable(h), ...spoken(h)])].join("\n").toLowerCase();
  });

  it("has words to check", () => {
    expect(words.length).toBeGreaterThan(80);
  });

  it("has no em dash and no word from fishing", () => {
    for (const text of words) expect(text.includes(EM_DASH), text).toBe(false);
    for (const [page, h] of Object.entries(html)) expect(h.includes(EM_DASH), page).toBe(false);
    for (const word of FISHING) expect(word.exec(everything)?.[0], String(word)).toBeUndefined();
  });

  it("claims no protection that is not built, nothing live, nothing sent or published (rule K-04)", () => {
    const forbidden: readonly (string | RegExp)[] = [
      "end-to-end",
      "anonymous",
      "untraceable",
      "guarantee",
      "100%",
      "live now",
      "now live",
      "launched",
      "our server",
      "we store",
      "we keep",
      "synced",
      "backed up",
      "in the cloud",
      "encrypted",
      "sealed",
      "verified",
      /\bapplication (was )?sent\b/,
      /(?<!nothing )has been (sent|published|posted)\b/,
    ];
    for (const claim of forbidden) {
      const found = typeof claim === "string" ? everything.includes(claim) : claim.test(everything);
      expect(found, String(claim)).toBe(false);
    }
    // "Live" only ever as what a program will be, or what nothing is yet.
    for (const m of everything.matchAll(/\b(is|are) live\b/g)) expect(everything.slice(Math.max(0, m.index - 60), m.index), m[0]).toMatch(/\bwhen\b|nothing $/);
  });

  it("says every rough time is rough, and how it was worked out", () => {
    expect(copy.JOBS.timeNote).toContain("not 24 hours");
    expect(copy.JOBS.timeNote).toContain("28,800");
    expect(WHEN.note).toContain("3 seconds a block");
    // The board and a posting read block times; a business's own postings still count from heights.
    for (const page of ["boardFirst", "postingOpen"]) expect(readable(html[page] ?? ""), page).toContain(WHEN.note);
    expect(readable(html.ownList ?? "")).toContain(copy.JOBS.timeNote);
  });
});

describe("the board's states", () => {
  it("says plainly what opens when the jobs program is live, and reads nothing", () => {
    for (const page of ["boardNotLive", "postingNotLive", "ownNotLive"]) {
      expect(readable(html[page] ?? ""), page).toContain(copy.JOBS.notLive.title);
      expect(readable(html[page] ?? ""), page).toContain(copy.JOBS.beingBuilt);
    }
  });

  it("holds the list's place while reading, with a line for screen readers", () => {
    const loading = html.boardLoading ?? "";
    expect(loading).toContain('aria-busy="true"');
    expect(readable(loading)).toContain(copy.JOBS.board.loading);
    expect((loading.match(/min-h-60/g) ?? []).length).toBe(12);
  });

  it("puts the chain's reason in plain words, with a retry", () => {
    const failed = readable(html.boardFailed ?? "");
    expect(failed).toContain(copy.JOBS.failure.title);
    expect(failed).toContain("slow down. Try again in about 12 seconds.");
    expect(failed).toContain(copy.JOBS.retry);
    expect(failureText({ reason: "http_error", status: 404 })).toContain("(404)");
    expect(failureText({ reason: "never_heard_of" })).toContain("never_heard_of");
    for (const reason of ["timeout", "network", "rate_limited", "server_error", "unavailable", "http_error", "bad_body", "bad_count", "bad_value", "bad_input", "bad_page_options", "unexpected"]) {
      expect(failureText({ reason }), reason).not.toContain(reason);
    }
    // A failure after a page keeps what was read, and offers the retry where "Load more" was.
    const more = readable(html.boardMoreFailed ?? "");
    expect(more).toContain(copy.JOBS.failure.reasons.server_error!());
    expect(more).toContain("Sample:");
    expect(more).not.toContain(copy.JOBS.board.loadMore);
  });

  it("an empty board says so, and offers no filters", () => {
    expect(readable(html.boardEmpty ?? "")).toContain(copy.JOBS.board.empty.title);
    expect(html.boardEmpty).not.toContain("<select");
  });

  it("says where it is, and offers the next page until the end", () => {
    const first = readable(html.boardFirst ?? "");
    expect(first).toContain(copy.JOBS.board.where(12, SAMPLE_POSTINGS.length));
    expect(first).toContain(copy.JOBS.board.loadMore);
    expect(first).not.toContain(copy.JOBS.board.end);
    expect(first).toContain(copy.JOBS.filters.note);
    const more = html.boardMore ?? "";
    expect(readable(more)).toContain(copy.JOBS.board.loadingMore);
    // "Load more" says it is busy and stays a button that can hold focus: never turned off.
    const button = /<button[^>]*aria-busy="true"[^>]*>/.exec(more)?.[0] ?? "";
    expect(button).toContain('aria-disabled="true"');
    expect(button).not.toMatch(/\sdisabled=""/);
    const all = readable(html.boardAll ?? "");
    expect(all).toContain(copy.JOBS.board.where(SAMPLE_POSTINGS.length, SAMPLE_POSTINGS.length));
    expect(all).toContain(copy.JOBS.board.end);
    expect(all).not.toContain(copy.JOBS.board.loadMore);
  });

  it("marks the gap, leaves out what ended, hides the released name with a count, and never shows removed", () => {
    const all = readable(html.boardAll ?? "");
    expect(all).toContain(copy.JOBS.gap.title);
    expect(all).toContain(copy.JOBS.gap.reasons.bad_item);
    expect(all).toContain(copy.JOBS.board.ended(2));
    expect(all).toContain(copy.JOBS.board.hiddenByName(1));
    expect(all).toContain(copy.JOBS.board.show);
    for (const title of ["Sample: Sawmill helper", "Sample: Dishwasher, evenings", "Sample: Tractor driver", "Sample: Painter, exterior trim"]) expect(all, title).not.toContain(title);
    expect(all).toContain("Sample: Site cleanup crew");
    const shown = readable(html.boardShown ?? "");
    expect(shown).toContain("Sample: Sawmill helper");
    expect(shown).toContain(copy.JOBS.card.nameNotHeld);
    expect(shown).toContain(copy.JOBS.board.hide);
    expect(shown).not.toContain("Sample: Dishwasher, evenings");
  });

  it("shows each card's facts in core's words and the pay in dollars", () => {
    const all = readable(html.boardAll ?? "");
    expect(all).toContain("sample-cedar-roofing");
    expect(all).toContain("Bend, Oregon · On site");
    expect(all).toContain("$29 to $37 an hour");
    expect(all).toContain("$4,800 for the whole job");
    expect(all).toContain("Up to $24 an hour");
    expect(all).toContain(copy.JOBS.card.noPay);
    expect(all).toContain("Carpentry");
    expect(all).toContain("Apprenticeship");
    // The sample board has no chain here, so its pace is not read: the whole line, so that a bare "about 30 days" fails.
    expect(all).toContain("Posted less than an hour ago · Closes in about 30 days of 28,800 blocks. On testnet a block came about every 2.18 seconds on December 8, 2026, so that is likely less time.");
    expect(all).not.toMatch(/Closes in about 30 days(?! of 28,800 blocks)/);
    // Each card is one link to its posting, by poster and id.
    // (Outside the built site the link drops the folder's trailing slash; the export keeps it.)
    expect(html.boardAll).toMatch(new RegExp(`href="/jobs/posting/?#poster=${SAMPLE_ACCOUNTS[0]}&amp;id=${sampleId(SAMPLE_POSTINGS.length)}"`));
  });

  it("says when no posting read so far fits the filters", () => {
    expect(readable(html.boardNoMatch ?? "")).toContain(copy.JOBS.board.noMatch.title);
  });
});

describe("one posting's states", () => {
  it("shows every fact, its status, that it is public, and the Apply button", () => {
    const page = readable(html.postingOpen ?? "");
    for (const term of [copy.JOBS.posting.business, copy.JOBS.posting.jobKind, copy.JOBS.posting.placeType, copy.JOBS.posting.location, copy.JOBS.posting.fieldOfWork, copy.JOBS.posting.pay, copy.JOBS.posting.statusLabel, copy.JOBS.posting.posted, copy.JOBS.posting.closes, copy.JOBS.posting.poster, copy.JOBS.posting.id]) {
      expect(page, term).toContain(term);
    }
    expect(page).toContain(copy.JOBS.posting.public);
    expect(page).toContain(copy.JOBS.posting.about);
    expect(page).toContain("This is a sample posting");
    expect(html.postingOpen).toMatch(/<button[^>]*aria-expanded="false"[^>]*>Apply<\/button>/);
    expect(html.postingOpen).toMatch(/<div id="[^"]+-panel" hidden=""/);
  });

  it("Apply opens a panel: a visitor is asked to log in and come back, and nothing is sent", () => {
    const open = readable(html.postingApply ?? "");
    expect(open).toContain(applyCopy.APPLY.panel.visitorTitle);
    expect(open).toContain(applyCopy.APPLY.panel.logIn);
    expect(html.postingApply).toMatch(/href="\/login\/?#back=%2Fjobs%2Fposting%2F%23poster%3D/);
    expect(html.postingApply).toMatch(/aria-expanded="true"/);
    expect(html.postingApply).not.toContain(applyCopy.APPLY.panel.send);
    // Signed in but with nothing to send through: it says applying opens when the program is live.
    const signedIn = readable(html.postingApplySignedIn ?? "");
    expect(signedIn).toContain(applyCopy.APPLY.panel.closedTitle);
    expect(signedIn).not.toContain(applyCopy.APPLY.panel.logIn);
    expect(html.postingApplySignedIn).not.toContain(applyCopy.APPLY.panel.send);
  });

  it("a closed posting shows its facts and takes no applications", () => {
    const page = readable(html.postingClosed ?? "");
    expect(page).toContain(copy.JOBS.posting.ended);
    expect(page).toContain(copy.JOBS.posting.status.closed);
    expect(html.postingClosed).not.toContain(">Apply</button>");
  });

  it("warns when the business name is no longer the poster's", () => {
    expect(readable(html.postingUnheld ?? "")).toContain(copy.JOBS.posting.nameNotHeld.title);
    expect(readable(html.postingOpen ?? "")).not.toContain(copy.JOBS.posting.nameNotHeld.title);
  });

  it("never shows a removed posting's words", () => {
    const page = readable(html.postingRemoved ?? "");
    expect(page).toContain(copy.JOBS.posting.removed.title);
    expect(page).not.toContain("Dishwasher");
  });

  it("says what is wrong with a bad link, and that nothing was read", () => {
    expect(readable(html.badMissing ?? "")).toContain(copy.JOBS.posting.badLink.missing);
    expect(readable(html.badPoster ?? "")).toContain(copy.JOBS.posting.badLink.bad_poster);
    expect(readable(html.badId ?? "")).toContain(copy.JOBS.posting.badLink.bad_id);
    for (const page of ["badMissing", "badPoster", "badId"]) expect(readable(html[page] ?? "")).toContain(copy.JOBS.posting.badLink.line);
    expect(readable(html.postingNone ?? "")).toContain(copy.JOBS.posting.none.title);
    expect(readable(html.postingFailed ?? "")).toContain(copy.JOBS.failure.reasons.timeout!());
    expect(html.postingLoading).toContain('aria-busy="true"');
  });
});

describe("a business's own postings", () => {
  it("lists every one with its status, and says when there are none", () => {
    const list = readable(html.ownList ?? "");
    expect(list).toContain(copy.JOBS.posting.status.open);
    expect(list).toContain(copy.JOBS.posting.status.expired);
    expect(list).toContain("Sample: Painter, exterior trim");
    expect(readable(html.ownEmpty ?? "")).toContain(copy.JOBS.yours.empty.title);
    expect(readable(html.ownEmpty ?? "")).toContain(copy.JOBS.beingBuilt);
  });
});

describe("the frame for someone without an account", () => {
  it("offers to log in or create an account, and keeps the skip link and main landmark", () => {
    const page = readable(html.visitorFrame ?? "");
    expect(page).toContain(copy.JOBS.visitor.logIn);
    expect(page).toContain(copy.JOBS.visitor.create);
    expect(html.visitorFrame).toContain('<main id="main"');
    expect(html.visitorFrame).toContain('href="#main"');
  });
});

describe("the jobs pages' markup", () => {
  it("gives every field a label and points every aria reference at something on the page", () => {
    for (const [page, h] of Object.entries(html)) {
      for (const field of h.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
        const id = /\sid="([^"]+)"/.exec(field[0])?.[1];
        expect(Boolean(id && h.includes(`for="${id}"`)), `${page}: ${field[0]}`).toBe(true);
      }
      for (const m of h.matchAll(/aria-(?:describedby|controls|labelledby)="([^"]+)"/g)) {
        for (const id of (m[1] ?? "").split(" ")) expect(h.includes(`id="${id}"`), `${page}: ${id}`).toBe(true);
      }
    }
  });

  it("gives every icon-only button a name", () => {
    for (const [page, h] of Object.entries(html)) {
      for (const b of h.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
        const named = /aria-label="[^"]+"/.test(b[1] ?? "") || readable(b[2] ?? "").trim().length > 0;
        expect(named, `${page}: ${b[0].slice(0, 80)}`).toBe(true);
      }
    }
  });
});

describe("what a poster writes", () => {
  const key = fromHex("036b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296") as Uint8Array;
  let base: ChainPosting;
  beforeAll(() => {
    const open = sampleList.entries.find((e) => e.kind === "posting" && e.posting.status === "open" && e.posting.businessName === "held");
    if (open?.kind !== "posting") throw new Error("no open posting");
    base = open.posting;
  });
  const posted = (title: string, location: string, description: string): ChainPosting => {
    // Only text the jobs program would take: core's own encoder accepts it.
    expect(encodePostingBody({ hiringKey: key, title, location, description }).ok, title).toBe(true);
    return { ...base, posting: { ...base.posting, title, location, description } };
  };
  const tag = (markup: string, name: string, holding: string) => {
    const at = markup.indexOf(holding);
    expect(at, holding).toBeGreaterThan(-1);
    const open = markup.lastIndexOf(`<${name}`, at);
    return markup.slice(open, markup.indexOf(">", open) + 1);
  };

  it("a long unbroken title or location breaks inside its card, and no card can widen the list", () => {
    const title = "W".repeat(120);
    const location = "L".repeat(120);
    const card = render(<PostingCard posting={posted(title, location, "D".repeat(1900))} name="held" />);
    expect(tag(card, "h3", title)).toContain("[overflow-wrap:anywhere]");
    expect(tag(card, "span", location)).toContain("[overflow-wrap:anywhere]");
    expect(tag(card, "span", "an hour")).toContain("[overflow-wrap:anywhere]");
    // Every list's columns may shrink below their content: one column on a phone, and each item min-w-0.
    for (const page of ["boardFirst", "boardAll", "boardLoading", "ownList"]) {
      const h = html[page] ?? "";
      for (const grid of h.matchAll(/<ul class="([^"]*\bgrid\b[^"]*)"/g)) expect(grid[1], page).toContain("grid-cols-1");
      for (const li of h.matchAll(/<li\b[^>]*>/g)) if (!li[0].includes('class="')) expect.fail(`${page}: ${li[0]}`);
      for (const li of h.matchAll(/<ul class="[^"]*\bgrid\b[^"]*"[^>]*>(<li\b[^>]*>)/g)) expect(li[1], page).toContain("min-w-0");
    }
  });

  it("sets what a poster wrote in its own direction, so right-to-left text keeps its ends", () => {
    const title = "\u05e2\u05d5\u05d1\u05d3 \u05de\u05d7\u05e1\u05df 24/7 (\u05dc\u05d9\u05dc\u05d4)!";
    const location = "\u05ea\u05dc \u05d0\u05d1\u05d9\u05d1 5";
    const description = "\u05e2\u05d1\u05d5\u05d3\u05d4 \u05d1\u05dc\u05d9\u05dc\u05d4.";
    const p = posted(title, location, description);
    const card = render(<PostingCard posting={p} name="held" />);
    expect(tag(card, "a", title)).toContain('dir="auto"');
    expect(card).toContain(`<bdi dir="auto">${location}</bdi>`);
    const page = render(<PostingDetail posting={p} signedIn={false} />);
    expect(tag(page, "h1", title)).toContain('dir="auto"');
    expect(tag(page, "p", description)).toContain('dir="auto"');
    expect(tag(page, "dd", location)).toContain('dir="auto"');
  });

  it("says on the board and on every posting that this app does not check what a posting says", () => {
    expect(copy.JOBS.unchecked).toContain("This app does not check what it says.");
    const claim = "\u2714 Verified by an official hiring partner";
    const page = readable(render(<PostingDetail posting={posted(claim, "Bend", "Apply here.")} signedIn={false} />));
    expect(page).toContain(claim);
    expect(page).toContain(copy.JOBS.unchecked);
    expect(page.indexOf(copy.JOBS.unchecked)).toBeLessThan(page.indexOf(claim));
    expect(readable(html.postingOpen ?? "")).toContain(copy.JOBS.unchecked);
    expect(readable(render(<BoardPage />))).toContain(copy.JOBS.unchecked);
  });

  it("shows markup a poster wrote as text, and makes no link of an address in it", () => {
    const card = render(<PostingCard posting={posted("<img src=x onerror=alert(1)> https://elsewhere.example", "Bend", "x")} name="held" />);
    expect(card).not.toContain("<img");
    expect(card).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(card).not.toContain('href="https://elsewhere.example');
  });
});

describe("the board for a keyboard and a screen reader", () => {
  it("puts the postings under a heading of their own, after the filters", () => {
    const h = html.boardFirst ?? "";
    const filters = h.indexOf(copy.JOBS.filters.label);
    const postings = h.indexOf(`<h2 class="sr-only">${copy.JOBS.board.listHeading}</h2>`);
    expect(filters).toBeGreaterThan(-1);
    expect(postings).toBeGreaterThan(filters);
    expect(postings).toBeLessThan(h.indexOf("<h3"));
  });

  it("names the button that shows hidden postings by what it does, and gives it no pressed state", () => {
    expect(html.boardAll).not.toContain("aria-pressed");
    expect(html.boardShown).not.toContain("aria-pressed");
    expect(readable(html.boardAll ?? "")).toContain(copy.JOBS.board.show);
    expect(readable(html.boardShown ?? "")).toContain(copy.JOBS.board.hide);
  });

  it("counts a gap's place the way the list shows it, against the whole list", () => {
    const gap = sampleList.entries.find((e) => e.kind === "gap");
    if (!gap) throw new Error("no gap");
    expect(readable(html.boardAll ?? "")).toContain(copy.JOBS.gap.at(gap.index, sampleList.total));
    expect(copy.JOBS.gap.at(34, 35)).toBe("Posting 35 of 35, counted from the first one posted.");
  });

  it("says why nothing shows when every posting read so far has ended", () => {
    const ended = sampleList.entries.filter((e) => e.kind === "posting" && e.posting.status !== "open");
    expect(ended.length).toBeGreaterThan(0);
    const some = board({ list: { ...firstPage, entries: ended }, phase: "idle", failure: null });
    expect(readable(some)).toContain(copy.JOBS.board.noneOpen(true));
    const all = board({ list: { ...sampleList, entries: ended }, phase: "idle", failure: null });
    expect(readable(all)).toContain(copy.JOBS.board.noneOpen(false));
    expect(readable(html.boardFirst ?? "")).not.toContain(copy.JOBS.board.noneOpen(true));
  });

  it("offers to read the list again, and keeps the list on the screen while it does", () => {
    expect(readable(html.boardFirst ?? "")).toContain(copy.JOBS.board.refresh);
    expect(readable(html.ownList ?? "")).toContain(copy.JOBS.yours.refresh);
    const again = board({ list: firstPage, phase: "refresh", failure: null });
    expect(readable(again)).toContain(copy.JOBS.board.refreshing);
    expect(readable(again)).toContain(copy.JOBS.board.where(12, SAMPLE_POSTINGS.length));
    const button = /<button[^>]*aria-busy="true"[^>]*>/.exec(again)?.[0] ?? "";
    expect(button).toContain('aria-disabled="true"');
    expect(button).not.toMatch(/\sdisabled=""/);
  });

  it("does not call a list the whole board once more may have been posted", () => {
    expect(copy.JOBS.board.end).toContain("when this list was first read");
    expect(readable(html.boardAll ?? "")).toContain(copy.JOBS.board.end);
  });
});

describe("a posting's address", () => {
  const key = { poster: SAMPLE_ACCOUNTS[0], id: sampleId(1) };
  const bad = copy.JOBS.posting.badLink;

  it("opens the posting named after #", () => {
    const page = readable(at(postingHref(key), () => render(<PostingFromAddress />)));
    expect(page).not.toContain(bad.title);
    expect(page).toContain(copy.JOBS.posting.loading);
  });

  it("names nothing when the poster and id are in the query: the page says so and reads nothing", () => {
    const page = readable(at(`/jobs/posting/?poster=${key.poster}&id=${key.id}`, () => render(<PostingFromAddress />)));
    expect(page).toContain(bad.title);
    expect(page).toContain(bad.missing);
    expect(page).toContain(bad.line);
    expect(page).not.toContain(copy.JOBS.posting.loading);
  });

  it("shows nothing until the page runs in a browser", () => {
    expect(render(<PostingFromAddress />)).toBe("");
  });

  it("no link on any of these pages carries a query or goes to a path the app has no page for", () => {
    expect(Object.keys(html).length).toBeGreaterThan(10);
    for (const [page, h] of Object.entries(html)) expect(linkProblems(h), page).toEqual([]);
    // The check had links to read, a posting's among them.
    expect(Object.values(html).join("")).toMatch(/href="\/jobs\/posting\/?#poster=aleo1[a-z0-9]+&amp;id=[0-9a-f]+"/);
  });
});

describe("the source", () => {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const appRoot = fileURLToPath(new URL("../../..", import.meta.url));
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
    });
  }
  const shipped = files(root).filter((p) => !/\.test\.tsx?$/.test(p) && !p.endsWith("test_support.ts"));
  const code = (p: string) =>
    readFileSync(p, "utf8")
      .split("\n")
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .join("\n");

  it("imports the sample board only from the sample build's source, and that one from nowhere", () => {
    for (const path of shipped) {
      const text = code(path);
      if (!path.endsWith("sample_source.ts")) expect(/from ["'][^"']*sample_board["']/.test(text), path).toBe(false);
      expect(/["'][^"']*sample_source["']/.test(text), path).toBe(false);
    }
    expect(code(join(root, "components/jobs/source.ts"))).toContain("SAMPLE_BUILD: boolean = false");
  });

  it("never writes out a program id, and never the product's name", () => {
    for (const path of files(join(root, "components/jobs")).concat(files(join(root, "app/(app)/jobs")))) {
      if (/\.test\.tsx?$/.test(path)) continue;
      const text = code(path);
      expect(/kalux_[a-z]+_v\d+|\.aleo\b/.test(text), path).toBe(false);
      expect(/\bKalux\b/.test(text), path).toBe(false);
      expect(text.includes(EM_DASH), path).toBe(false);
    }
  });

  it("the exported site, when built, holds none of the sample", () => {
    const out = join(appRoot, "out");
    if (!existsSync(out)) return;
    const exported = readdirSync(out, { recursive: true }).map(String).filter((n) => /\.(html|js|txt|css)$/.test(n)).map((n) => join(out, n));
    expect(exported.length).toBeGreaterThan(10);
    for (const path of exported) {
      const text = readFileSync(path, "utf8");
      expect(text.includes("sample-cedar-roofing"), path).toBe(false);
      expect(text.includes(String(SAMPLE_HEIGHT)), path).toBe(false);
      expect(text.includes("sample-old-mill"), path).toBe(false);
      expect(text.includes("5a".repeat(30)), path).toBe(false);
    }
  });
});
