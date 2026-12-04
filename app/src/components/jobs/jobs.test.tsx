import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { PRODUCT_NAME } from "@kalux/core";
import { NETWORKS, createExplorer } from "@kalux/chain";
import { ShieldProvider, createFakeShield } from "@kalux/wallet";
import { memoryVault } from "../../account/test_support";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { NO_FILTERS, type PostingList, nextPage } from "./board";
import { BoardBody } from "./BoardPage";
import * as copy from "./copy";
import { JobsFrame } from "./JobsFrame";
import { failureText } from "./parts";
import { BadLink, PostingBody, PostingDetail } from "./PostingPage";
import type { ListState } from "./reads";
import { SAMPLE_ACCOUNTS, SAMPLE_HEIGHT, SAMPLE_POSTINGS, sampleChain, sampleId } from "./sample_board";
import { OwnList } from "./YourPostingsPage";

// The jobs pages' words and markup, checked without a browser: every string in copy.ts, and each
// state of the board, a posting and a business's own list, filled from the sample board through
// chain's readers. Then the source: the sample never reaches the real build.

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
    expect(copy.JOBS.timeNote).toContain("3 seconds a block");
    expect(copy.JOBS.timeNote).toContain("28,800");
    for (const page of ["boardFirst", "postingOpen", "ownList"]) expect(readable(html[page] ?? ""), page).toContain(copy.JOBS.timeNote);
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
    expect(more).toMatch(/<button[^>]*disabled=""[^>]*aria-busy="true"/);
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
    expect(all).toContain("Posted less than an hour ago · Closes in about 30 days");
    // Each card is one link to its posting, by poster and id.
    // (Outside the built site the link drops the folder's trailing slash; the export keeps it.)
    expect(html.boardAll).toMatch(new RegExp(`href="/jobs/posting/?\\?poster=${SAMPLE_ACCOUNTS[0]}&amp;id=${sampleId(SAMPLE_POSTINGS.length)}"`));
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

  it("Apply opens a panel that says applying comes next and needs an account; nothing is sent", () => {
    const open = readable(html.postingApply ?? "");
    expect(open).toContain(copy.JOBS.posting.applyPanel.title);
    expect(open).toContain("Nothing is sent from this page.");
    expect(open).toContain(copy.JOBS.posting.applyPanel.create);
    expect(html.postingApply).toMatch(/aria-expanded="true"/);
    expect(readable(html.postingApplySignedIn ?? "")).not.toContain(copy.JOBS.posting.applyPanel.create);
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
