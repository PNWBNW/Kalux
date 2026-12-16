// The review pages without a browser: every word in review_copy.ts against the voice rules and the
// lines the brief fixes; the "Reviews" page on both sides (a customer writing, revising,
// withdrawing, retrying; a business replying) with the reviews program present and absent; the
// reviews on a profile (count and average of shown reviews only, the label on each, the limits
// line, the moved-name mark, the timing and proving-service notice); that nothing names who wrote a
// review; and that no route holds the sample and the exported site holds none of it.

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { acceptByFor, reviewOpenUntil } from "@kalux/core";
import { ACCEPT_WINDOW_BLOCKS } from "../../reviews/service";
import { EM_DASH, FISHING, readable, spoken } from "../copy_rules";
import { buildBook } from "../messages/sample";
import { ProfileReviewsView } from "./ProfileReviews";
import { REVIEWS, REVIEWS_PATHS, MOVED_MARK, READER_NOTICE, REVIEW_LABEL, REVIEW_LIMITS, WRITER_NOTICE } from "./review_copy";
import { type ReviewsModel, ReviewsModelProvider, giveUpLine, reviewInput, reviewLine } from "./review_model";
import { ReviewsPage, replyState, yourState } from "./ReviewsPage";
import { samplePage } from "./sample";

const book = buildBook();
const conv = [...book.conversations.values()][0];
if (!conv) throw new Error("the messages sample has no conversation");
const ACCOUNT = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const HEIGHT = 12_000_000;
const OPEN = acceptByFor(HEIGHT - 40 * 28_800, 14) as number;
const CLOSED = acceptByFor(HEIGHT - 380 * 28_800, 7) as number;

const nope = async () => ({ ok: false, line: "x" });
function model(over: Partial<ReviewsModel> = {}): ReviewsModel {
  return {
    sample: false,
    live: true,
    kind: "person",
    connected: true,
    otherWallet: false,
    stage: "idle",
    store: { jobs: { v: 2, offered: [], received: [] }, reviews: { v: 1, written: [], replies: [] }, sends: { v: 1, authored: [], replies: [] } },
    problem: null,
    height: HEIGHT,
    parties: [{ name: conv.them.name, account: conv.them.address, id: conv.id }],
    own: { phase: "idle", pages: [] },
    moreOwn: async () => {},
    write: nope,
    revise: nope,
    withdraw: nope,
    retry: nope,
    giveUp: nope,
    reply: nope,
    retryReply: nope,
    giveUpReply: nope,
    check: nope,
    ...over,
  };
}

const render = (node: ReactNode, m: ReviewsModel) => renderToStaticMarkup(<ReviewsModelProvider value={m}>{node}</ReviewsModelProvider>);
const count = (text: string, part: string) => text.split(part).length - 1;
const received = (n: number, acceptBy = OPEN) => ({ job: String(n), conversationId: conv.id, business: ACCOUNT, about: "AA", acceptBy, stage: "accepted" as const, kind: null, partner: null, terms: null, slip: null, onward: null, handoff: null, at: 1 });
const written = (n: number, extra: object = {}) => ({ job: String(n), business: ACCOUNT, acceptBy: OPEN, stars: 4, tags: 0b10001, words: "Tidy and on time.", revision: 0 as const, withdrawn: false, onChain: true, at: 1, ...extra });

function copyStrings(value: unknown): string[] {
  if (typeof value === "function") {
    const f = value as (...a: unknown[]) => unknown;
    // A countdown takes an Until, not a number; the words test adds those itself.
    if (value === REVIEWS.window.left) return [true, false].flatMap((measured) => [f({ measured, words: "about 5 days" })]).filter((s): s is string => typeof s === "string");
    return [f(1), f(2), f(0), f(3, 1)].filter((s): s is string => typeof s === "string");
  }
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(copyStrings);
  if (value && typeof value === "object") return Object.values(value).flatMap(copyStrings);
  return [];
}

describe("the words", () => {
  const all = [...copyStrings(REVIEWS), REVIEW_LABEL, REVIEW_LIMITS, MOVED_MARK, READER_NOTICE, ...WRITER_NOTICE];
  it("follow the voice rules: no em dash, nothing from fishing", () => {
    expect(all.length).toBeGreaterThan(100);
    for (const s of all) {
      expect(s.includes(EM_DASH), s).toBe(false);
      for (const f of FISHING) expect(f.test(s.toLowerCase()), `${s} ${f}`).toBe(false);
    }
  });

  it("carry the label, the limits line, the moved-name mark and the notice as the brief has them", () => {
    expect(REVIEW_LABEL).toBe("From an account that accepted a job offer from this business");
    expect(REVIEW_LIMITS).toMatch(/^A business can still review itself through accounts it controls\./);
    expect(MOVED_MARK).toBe("This name was held by another account before; its reviews stay with that account.");
    expect(WRITER_NOTICE.join(" ")).toBe(
      "Your review shows the block it was written in. Someone who knows when you hired this business may work out it was you. Shield's proving service sees your account while it proves.",
    );
    expect(READER_NOTICE).toMatch(/block it was written in/);
    expect(READER_NOTICE).toMatch(/proving service/);
  });

  it("say before posting what stays in the chain's history, and what the writer and the business must leave out (K-04)", () => {
    expect(REVIEWS.form.wordsHint).toMatch(/^Do not name people\./);
    expect(REVIEWS.form.what).toContain("Withdrawing clears the review from what the reviews program shows now, but the chain's history keeps the words for good. So does a revision: the words it replaced stay in the chain's history.");
    // C1: a review never names the end of its window, so no line warns that it may (window.ts beforeBound).
    expect(REVIEWS.form.what).toContain("You can post a review until about 45 minutes (1,200 blocks) before the time to review this job ends. After that this app does not send one.");
    expect(REVIEWS.window.closing).toBe("Too late to review this job here: this app stops sending reviews about 45 minutes (1,200 blocks) before the time to review ends.");
    for (const line of [...REVIEWS.form.what, REVIEWS.window.closing]) expect(line).not.toMatch(/about an hour/);
    expect(REVIEWS.form.what.join(" ")).not.toMatch(/worked out/);
    expect(REVIEWS.withdraw.confirm).toBe(
      "Withdrawing clears the stars, tags and words from what the reviews program shows now and hides the business's reply. The chain's history still keeps them. It cannot be undone, and this job cannot be reviewed again.",
    );
    expect(REVIEWS.reply.what).toContain("Do not name or describe the customer: the review does not say who wrote it, and your reply must not either.");
    expect(REVIEWS.reply.what).toContain("If the review is withdrawn or removed, your reply is hidden with it. The chain's history still keeps your words.");
    // No line promises an erasure: every line about clearing says the history keeps it.
    for (const line of [...REVIEWS.form.what, REVIEWS.withdraw.confirm, ...REVIEWS.reply.what]) {
      if (/clears|hidden/.test(line) && !/the chain keeps that a review/.test(line)) expect(line, line).toMatch(/history/);
    }
  });

  it("never call a review verified or a writer a verified customer (K-04)", () => {
    for (const s of all) expect(/verified/i.test(s), s).toBe(false);
  });

  it("an outcome or a refusal reads as its line; the form's problems pass through", () => {
    expect(reviewLine({ ok: true, job: "1", outcome: { kind: "on_chain", transactionId: "at1" } as never }, "posted")).toEqual({ ok: true, line: REVIEWS.outcome.posted });
    expect(reviewLine({ ok: true, job: "1", outcome: { kind: "not_sent", problem: "declined", detail: "declined" } }, "posted").line).toBe(REVIEWS.outcome.declined);
    expect(reviewLine({ ok: true, job: "1", outcome: { kind: "maybe", transactionId: null } as never }, "revised").line).toBe(REVIEWS.outcome.uncertain);
    const problems = [{ field: "stars" as const, code: "out_of_range" as const, message: "Choose from one to five stars." }];
    expect(reviewLine({ ok: false, reason: "bad_words", problems }, "posted")).toEqual({ ok: false, line: REVIEWS.refusal.bad_words, problems });
    expect(reviewLine({ ok: false, reason: "past_window" }, "posted").line).toBe(REVIEWS.refusal.past_window);
    expect(giveUpLine({ ok: true, result: "removed" }, "posted").line).toBe(REVIEWS.outcome.forgotten);
    expect(giveUpLine({ ok: true, result: "landed" }, "withdrawn").line).toBe(REVIEWS.outcome.withdrawn);
    expect(giveUpLine({ ok: true, result: "given_up" }, "posted").line).toBe(REVIEWS.outcome.givenUp);
    expect(reviewInput({ stars: null, tags: ["tidy"], words: "" })).toEqual({ stars: undefined, tags: ["tidy"], words: "" });
  });
});

describe("the page, a customer", () => {
  it("an accepted job with no review: the form, what is public, the notice, the window and the link to tell the business first", () => {
    const m = model({ store: { ...model().store!, jobs: { v: 2, offered: [], received: [received(1)] } } });
    const html = render(<ReviewsPage />, m);
    const t = readable(html);
    expect(t).toContain(REVIEWS.page.jobsTitle);
    for (const w of REVIEWS.form.what) expect(t).toContain(w);
    expect(t).toContain(WRITER_NOTICE[0]);
    expect(t).toContain(REVIEWS.form.tellFirst);
    // Rendered without a chain the pace is not read: the days are days of 28,800 blocks, and the line gives the pace measured on testnet.
    expect(t).toMatch(/About \d+ days of 28,800 blocks left to review this job\. On testnet a block came about every 2\.18 seconds on December 8, 2026, so that is likely less time\./);
    expect(count(html, 'type="radio"')).toBe(5);
    expect(count(html, 'type="checkbox"')).toBe(6);
    expect(html).toContain("<textarea");
    // No stars picked yet: the button waits for them.
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*\sdisabled=""/);
    expect(html).toMatch(new RegExp(`href="/messages/thread/?#id=${conv.id}"`));
    expect(spoken(html).every((s) => !s.includes(EM_DASH))).toBe(true);
  });

  it("a job past its window says so and offers no form", () => {
    const m = model({ store: { ...model().store!, jobs: { v: 2, offered: [], received: [received(1, CLOSED)] } } });
    const html = render(<ReviewsPage />, m);
    expect(readable(html)).toContain(REVIEWS.window.closed);
    expect(html).not.toContain("<textarea");
  });

  it("1,200 blocks (about 45 minutes) before the window closes, no form: this app no longer sends a review then (C1)", () => {
    const closes = reviewOpenUntil(OPEN);
    const m = (height: number) => model({ height, store: { ...model().store!, jobs: { v: 2, offered: [], received: [received(1)] } } });
    // In that last stretch the window has not ended on chain, so the page says only that this app stops.
    for (const h of [closes - 500, closes - ACCEPT_WINDOW_BLOCKS, closes]) {
      const html = render(<ReviewsPage />, m(h));
      expect(readable(html)).toContain(REVIEWS.window.closing);
      expect(readable(html)).not.toContain(REVIEWS.window.closed);
      expect(html).not.toContain("<textarea");
    }
    expect(readable(render(<ReviewsPage />, m(closes + 1)))).toContain(REVIEWS.window.closed);
    expect(render(<ReviewsPage />, m(closes + 1))).not.toContain("<textarea");
    const html = render(<ReviewsPage />, m(closes - 1_300));
    expect(readable(html)).toContain("left to review this job");
    expect(html).toContain("<textarea");
  });

  it("a posted review: its words, revise once and withdraw; once revised, withdraw only", () => {
    const store = (w: object) => ({ jobs: { v: 2 as const, offered: [], received: [received(1)] }, reviews: { v: 1 as const, written: [written(1, w)], replies: [] }, sends: { v: 1 as const, authored: [], replies: [] } });
    const first = readable(render(<ReviewsPage />, model({ store: store({}) })));
    expect(first).toContain("Tidy and on time.");
    expect(first).toContain(REVIEWS.yours.states.posted);
    expect(first).toContain(REVIEWS.revise.button);
    expect(first).toContain(REVIEWS.withdraw.button);
    const revised = readable(render(<ReviewsPage />, model({ store: store({ revision: 1 }) })));
    expect(revised).toContain(REVIEWS.yours.revisedLine);
    expect(revised).not.toContain(REVIEWS.revise.button);
    expect(revised).toContain(REVIEWS.withdraw.button);
    const withdrawn = readable(render(<ReviewsPage />, model({ store: store({ withdrawn: true, words: "", stars: 0, tags: 0 }) })));
    expect(withdrawn).toContain(REVIEWS.yours.withdrawnLine);
    expect(withdrawn).not.toContain(REVIEWS.withdraw.button);
  });

  it("a change that may have been sent: the line, try again and give up", () => {
    const prior = written(1);
    const entry = { job: "1", change: "revise" as const, status: "failed" as const, problem: "uncertain" as const, mayHaveLanded: true, lastTry: { at: 1, transactionId: null }, landBy: null, txIds: [], prior };
    const m = model({ store: { jobs: { v: 2, offered: [], received: [received(1)] }, reviews: { v: 1, written: [written(1, { revision: 1, onChain: false })] , replies: [] }, sends: { v: 1, authored: [entry], replies: [] } } });
    const t = readable(render(<ReviewsPage />, m));
    expect(t).toContain(REVIEWS.yours.states.uncertain);
    expect(t).toContain(REVIEWS.yours.change.revise);
    expect(t).toContain(REVIEWS.outcome.uncertain);
    expect(t).toContain(REVIEWS.yours.retry);
    expect(t).toContain(REVIEWS.yours.giveUp);
    expect(t).not.toContain(REVIEWS.revise.button);
    expect(yourState(written(1), { ...entry, status: "given_up" })).toBe("given_up");
    expect(yourState(written(1), { ...entry, mayHaveLanded: false, problem: "declined" })).toBe("failed");
    expect(yourState(written(1), { ...entry, status: "asking" })).toBe("asking");
    expect(yourState(written(1), null)).toBe("posted");
  });

  it("a revision given up never holds up withdrawing: the withdraw button is offered, revising is not", () => {
    const prior = written(1);
    const entry = { job: "1", change: "revise" as const, status: "given_up" as const, problem: "uncertain" as const, mayHaveLanded: true, lastTry: { at: 1, transactionId: null }, landBy: null, txIds: [], prior };
    const store = (e: object) => ({ jobs: { v: 2 as const, offered: [], received: [received(1)] }, reviews: { v: 1 as const, written: [written(1, { revision: 1, onChain: false })], replies: [] }, sends: { v: 1 as const, authored: [e as typeof entry], replies: [] } });
    const t = readable(render(<ReviewsPage />, model({ store: store(entry) })));
    expect(t).toContain(REVIEWS.yours.givenUpLine);
    expect(t).toContain(REVIEWS.withdraw.button);
    expect(t).not.toContain(REVIEWS.revise.button);
    expect(t).not.toContain(REVIEWS.yours.retry);
    // A withdrawal given up, or a review given up, offers nothing more.
    for (const e of [{ ...entry, change: "withdraw" as const }, { ...entry, change: "write" as const, prior: null }]) {
      expect(readable(render(<ReviewsPage />, model({ store: store(e) })))).not.toContain(REVIEWS.withdraw.button);
    }
  });

  it("no accepted job: says what a review needs and links to job offers", () => {
    const html = render(<ReviewsPage />, model());
    expect(readable(html)).toContain(REVIEWS.page.noJobs);
    expect(html).toMatch(/href="\/offers\/?"/);
    expect(REVIEWS_PATHS.home).toBe("/reviews/");
  });

  it("with the program absent: being built, and nothing can be sent", () => {
    const m = model({ live: false, connected: false, store: { ...model().store!, jobs: { v: 2, offered: [], received: [received(1)] } } });
    const html = render(<ReviewsPage />, m);
    const t = readable(html);
    expect(t).toContain(REVIEWS.beingBuilt);
    expect(t).toContain(REVIEWS.notLive);
    expect(t).toContain(REVIEWS.notLiveSend);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*\sdisabled=""/);
  });
});

describe("the page, a business", () => {
  const page = samplePage(false, 4);
  it("its reviews, each with the label; a reply form where none is sent; a reply drawn under its review; a reply not sent with try again", () => {
    const reply = { job: "80004", revision: 1 as const, status: "failed" as const, problem: "declined" as const, mayHaveLanded: false, lastTry: null, txIds: [] };
    const m = model({
      kind: "business",
      own: { phase: "read", pages: [page] },
      store: { jobs: { v: 2, offered: [], received: [] }, reviews: { v: 1, written: [], replies: [{ job: "80004", revision: 1, words: "Thanks for coming back to us.", onChain: false, at: 1 }] }, sends: { v: 1, authored: [], replies: [reply] } },
    });
    const html = render(<ReviewsPage />, m);
    const t = readable(html);
    expect(t).toContain(REVIEWS.page.aboutTitle);
    expect(count(t, REVIEW_LABEL)).toBe(4);
    expect(t).toContain(REVIEWS.reply.fromBusiness);
    expect(t).toContain("Thanks for coming back to us.");
    expect(t).toContain(REVIEWS.reply.states.failed);
    expect(t).toContain(REVIEWS.outcome.declined);
    // Two reviews have no reply at their revision and none kept: two forms.
    expect(count(t, REVIEWS.reply.button)).toBe(2);
    for (const w of REVIEWS.reply.what) expect(t).toContain(w);
    expect(t).toContain(REVIEWS.reply.unread);
    expect(t).toContain(REVIEWS.review.gap);
    expect(t).toContain(REVIEWS.profile.leftOut(2));
    expect(t).toContain(REVIEWS.profile.more);
    // A business with no jobs of its own to review sees only its side.
    expect(t).not.toContain(REVIEWS.page.jobsTitle);
    expect(replyState(null, true)).toBe("posted");
    expect(replyState({ ...reply, status: "given_up" }, false)).toBe("given_up");
  });

  it("with the program absent: being built", () => {
    const t = readable(render(<ReviewsPage />, model({ kind: "business", live: false, own: { phase: "not_live", pages: [] } })));
    expect(t).toContain(REVIEWS.beingBuilt);
    expect(t).toContain(REVIEWS.profile.notLive);
  });
});

describe("the reviews on a profile", () => {
  const view = (over: Partial<Parameters<typeof ProfileReviewsView>[0]> = {}) =>
    readable(renderToStaticMarkup(<ProfileReviewsView phase="read" pages={[samplePage(false)]} height={HEIGHT} busy={false} onMore={() => {}} onRetry={() => {}} {...over} />));

  it("the count and the average of the shown reviews only, the label on each, the limits line and the notice", () => {
    const t = view();
    // Shown: 5, 4, 3 and 4 stars. The gap and the two left out do not count.
    expect(t).toContain(`${REVIEWS.profile.count(4)}. ${REVIEWS.profile.average(4)}.`);
    expect(t).toContain("4.0");
    expect(t).toContain("(4)");
    expect(count(t, REVIEW_LABEL)).toBe(4);
    expect(t).toContain(REVIEW_LIMITS);
    expect(t).toContain(READER_NOTICE);
    expect(t).toContain(REVIEWS.profile.averageRule);
    expect(t).toContain(REVIEWS.profile.leftOut(2));
    expect(t).toContain(REVIEWS.profile.gaps(1));
    expect(t).toContain(REVIEWS.review.gap);
    expect(t).not.toContain(MOVED_MARK);
    expect(t).not.toContain(REVIEWS.profile.soFar);
  });

  it("a reply to the earlier version says so under a revised review", () => {
    const base = samplePage(false).entries.find((e) => e.kind === "review" && e.review.reply !== null);
    if (!base || base.kind !== "review") throw new Error("the sample has no reply");
    const page = (revision: 0 | 1) => ({ ...samplePage(false), entries: [{ ...base, review: { ...base.review, revision, revised: revision === 1 } }] });
    const earlier = view({ pages: [page(1)] });
    expect(earlier).toContain(REVIEWS.reply.toEarlier);
    const same = view({ pages: [page(0)] });
    expect(same).toContain(REVIEWS.reply.fromBusiness);
    expect(same).not.toContain(REVIEWS.reply.toEarlier);
  });

  it("an average of 4.5 fills four stars, never five, and leaves the number to the words", () => {
    const base = samplePage(false);
    const reviews = base.entries.filter((e) => e.kind === "review").slice(0, 2);
    const pages = [{ ...base, leftOut: 0, entries: reviews.map((e, i) => (e.kind === "review" ? { ...e, review: { ...e.review, stars: i === 0 ? 5 : 4 } } : e)) }];
    const html = renderToStaticMarkup(<ProfileReviewsView phase="read" pages={pages} height={HEIGHT} busy={false} onMore={() => {}} onRetry={() => {}} />);
    expect(readable(html)).toContain(REVIEWS.profile.average(4.5));
    const rating = html.slice(html.indexOf("4.5"), html.indexOf("(2)"));
    expect(count(rating, 'fill="currentColor"')).toBe(4);
    expect(rating).not.toContain("5 of 5 stars");
    expect(rating).toContain('aria-hidden="true"');
  });

  it("the moved-name mark, and 'read so far' while more remain", () => {
    const t = view({ pages: [samplePage(true, 1)] });
    expect(t).toContain(MOVED_MARK);
    expect(t).toContain(REVIEWS.profile.soFar);
    expect(t).toContain(REVIEWS.profile.more);
  });

  it("names nobody: no account is drawn, and no word says who wrote a review", () => {
    const html = renderToStaticMarkup(<ProfileReviewsView phase="read" pages={[samplePage(true, 1)]} height={HEIGHT} busy={false} onMore={() => {}} onRetry={() => {}} />);
    expect(html).not.toMatch(/aleo1[a-z0-9]{20,}/);
    expect(readable(html)).not.toMatch(/\b(by|from) [a-z0-9-]+\.?$/m);
  });

  it("each state: being built, a person's account, a name nobody holds, a failed read, loading", () => {
    expect(view({ phase: "not_live", pages: [] })).toContain(REVIEWS.beingBuilt);
    expect(view({ phase: "not_live", pages: [] })).toContain(REVIEWS.profile.notLive);
    expect(view({ phase: "person", pages: [] })).toContain(REVIEWS.profile.person);
    expect(view({ phase: "no_name", pages: [] })).toBe("");
    const failed = view({ phase: "failed", pages: [] });
    expect(failed).toContain(REVIEWS.profile.failed);
    expect(failed).toContain(REVIEWS.profile.retry);
    expect(view({ phase: "loading", pages: [] })).toContain(REVIEWS.profile.loading);
    expect(view({ pages: [{ ...samplePage(false), entries: [], leftOut: 3 }] })).toContain(REVIEWS.profile.none);
  });

  it("the profile page draws them under the name's mark", () => {
    const source = readFileSync(fileURLToPath(new URL("../directory/ProfilePage.tsx", import.meta.url)), "utf8");
    expect(source).toMatch(/<MarkPanel[^\n]*\/>\s*\n\s*\{source\.chain !== null \? <ProfileReviews name=\{name\} chain=\{source\.chain\} \/> : null\}/);
  });
});

describe("routes and links", () => {
  const appRoot = fileURLToPath(new URL("../../", import.meta.url));
  it("is a route of the app; the accepted offers link to it; nav is left to its own slice", () => {
    expect(existsSync(join(appRoot, "app/(app)/reviews/page.tsx"))).toBe(true);
    const panel = readFileSync(join(appRoot, "components/reviews/OfferPanel.tsx"), "utf8");
    expect(count(panel, "REVIEWS_PATHS.home")).toBe(2);
  });
});

describe("the sample never reaches the real build", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const appRoot = fileURLToPath(new URL("../../../", import.meta.url));
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });

  it("no file of the app imports it (sample.tsx, beside the offers' fixture) but the tests", () => {
    const fixture = readFileSync(join(root, "components/reviews/sample.tsx"), "utf8");
    expect(fixture).toContain("SAMPLE-FIXTURE-REVIEWS");
    const importers = walk(root)
      .filter((p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(join("reviews", "sample.tsx")) && !/\.test\.tsx?$/.test(p))
      .filter((p) => /["'][^"']*reviews\/sample["']/.test(readFileSync(p, "utf-8")) || (p.includes(join("components", "reviews")) && /["']\.\/sample["']/.test(readFileSync(p, "utf-8"))));
    expect(importers).toEqual([]);
  });

  it("the exported site, when built, holds none of it", () => {
    const out = join(appRoot, "out");
    if (!existsSync(out)) return;
    const exported = readdirSync(out, { recursive: true }).map(String).filter((n) => /\.(html|js|txt|css)$/.test(n)).map((n) => join(out, n));
    expect(exported.length).toBeGreaterThan(10);
    expect(exported.some((p) => p.includes(join("reviews", "index.html")) || p.endsWith("reviews.html"))).toBe(true);
    for (const path of exported) {
      const t = readFileSync(path, "utf8");
      for (const mark of ["SAMPLE-FIXTURE-REVIEWS", "Sample: nothing was sent.", "Thanks for coming back to us.", "Clear quote, on time, and they left the yard"]) expect(t.includes(mark), `${path}: ${mark}`).toBe(false);
    }
  });
});
