import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { REQUESTS_PROGRAM } from "@kalux/chain";
import type { RequestInput } from "@kalux/core";
import { scriptedExplorer } from "../../account/test_support";
import { type Draft, draftRequest, requestsOpen } from "../../requests/service";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import { BoardPreview, OneRequestView, PrivateSend, RequestsHome, WriteRequest, idFromAddress } from "./RequestsPages";
import { OneRequestFromAddress } from "./RequestsRoute";
import { at, linkProblems } from "../address/test_support";
import * as copy from "./copy";
import { type RequestsModel, RequestsModelProvider } from "./model";
import { type SampleQuery, sampleModel } from "./sample";

// The requests pages without a browser: every word in copy.ts, and each state of "Requests" (a
// customer's own, a business's board, a worker's), writing a request with its public preview and
// its private path, and one request with the answer form, filled from the sample fixture, with the
// programs absent (as on the real build today) and present. Then the source: the sample never
// reaches the real build.

// The page is given its address by the test, in place of the browser's.
vi.mock("../address/useAddress", async () => ({ useAddress: (await import("../address/test_support")).useGivenAddress }));

const R = copy.REQUESTS;
const { explorer } = scriptedExplorer();
const realChain = { explorer };
const ACCOUNT = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";

const render = (node: ReactNode, model: RequestsModel) => renderToStaticMarkup(<RequestsModelProvider value={model}>{node}</RequestsModelProvider>);
const sample = (over: Partial<SampleQuery> = {}) => sampleModel({ as: "customer", absent: false, stage: "idle", ...over });
/** The model as the real build has it today: no program in the table, nothing sample about it. */
const real = (over: Partial<SampleQuery> = {}): RequestsModel => ({ ...sample({ absent: true, ...over }), sample: false, live: requestsOpen(realChain), kept: { v: 1, mine: [], answered: [], private: [] }, mine: { busy: false, rows: null, failure: null } });

function copyStrings(value: unknown): string[] {
  if (typeof value === "function") {
    const out = (value as (...a: unknown[]) => unknown)(2, 2);
    const named = (value as (...a: unknown[]) => unknown)("Sample", "Sample");
    return [out, named].filter((s): s is string => typeof s === "string");
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.values(value).flatMap(copyStrings);
  return strings(value);
}

const INPUT: RequestInput = { title: "Fix a leaking porch roof", fieldOfWork: "roofing", area: "Walla Walla", description: "Water comes in after heavy rain. Looking for someone this month." };
let draft: Draft;
const html: Record<string, string> = {};

beforeAll(async () => {
  const d = await draftRequest(INPUT, 14);
  if (!d.ok) throw new Error("draft");
  draft = d.draft;
  const customer = sample();
  const business = sample({ as: "business" });
  const one = await business.readOne("2001");
  const answeredRead = await business.readOne("2003");
  const closedRead = one.ok ? { ...one, request: { ...one.request, stored: "closed" as const } } : one;
  const endedRead = one.ok ? { ...one, request: { ...one.request, expiresAt: one.height } } : one;
  // A request Shield was asked to post, whose result was lost: it may be on chain.
  const failedRow = customer.mine.rows!.find((r) => r.kept.post === "failed")!;
  const askingRow = { ...failedRow, kept: { ...failedRow.kept, post: "asking" as const, postProblem: null } };
  const plumbingBusiness: RequestsModel = { ...business, field: { ok: true, code: 4, field: "plumbing" } };
  Object.assign(html, {
    mine: render(<RequestsHome />, customer),
    mineAbsent: render(<RequestsHome />, real()),
    mineAbsentKept: render(<RequestsHome />, sample({ absent: true })),
    mineEmpty: render(<RequestsHome />, sample({ empty: true })),
    mineAsking: render(<RequestsHome />, { ...customer, mine: { busy: false, rows: [askingRow], failure: null } }),
    mineFailedOnly: render(<RequestsHome />, { ...customer, mine: { busy: false, rows: [failedRow], failure: null } }),
    mineNoWallet: render(<RequestsHome />, { ...customer, connected: false }),
    mineOtherWallet: render(<RequestsHome />, { ...customer, connected: false, otherWallet: true }),
    board: render(<RequestsHome />, business),
    boardAbsent: render(<RequestsHome />, real({ as: "business" })),
    boardEmpty: render(<RequestsHome />, sample({ as: "business", empty: true })),
    boardNoField: render(<RequestsHome />, { ...business, field: { ok: false, reason: "not_held" } }),
    worker: render(<RequestsHome />, sample({ as: "worker" })),
    write: render(<WriteRequest />, customer),
    writeAbsent: render(<WriteRequest />, real()),
    writeBusiness: render(<WriteRequest />, business),
    preview: render(<BoardPreview model={customer} draft={draft} days={14} input={INPUT} onEdit={() => {}} />, customer),
    previewAbsent: render(<BoardPreview model={real()} draft={draft} days={14} input={INPUT} onEdit={() => {}} />, real()),
    previewAsking: render(<BoardPreview model={{ ...customer, stage: "asking_wallet" }} draft={draft} days={14} input={INPUT} onEdit={() => {}} />, customer),
    privateSend: render(<PrivateSend model={customer} draft={draft} input={INPUT} onEdit={() => {}} />, customer),
    privateAbsent: render(<PrivateSend model={real()} draft={draft} input={INPUT} onEdit={() => {}} />, real()),
    one: render(<OneRequestView id="2001" read={one} />, business),
    oneAnswered: render(<OneRequestView id="2003" read={answeredRead} />, business),
    oneClosed: render(<OneRequestView id="2001" read={closedRead} />, business),
    oneEnded: render(<OneRequestView id="2001" read={endedRead} />, business),
    oneCustomer: render(<OneRequestView id="2001" read={one} />, customer),
    oneOutside: render(<OneRequestView id="2001" read={one} />, plumbingBusiness),
    oneMissing: render(<OneRequestView id="9" read={{ ok: false, reason: "no_request" }} />, business),
    oneBadId: render(<OneRequestView id={null} read={null} />, business),
    oneAbsent: render(<OneRequestView id="2001" read={null} />, real({ as: "business" })),
    oneReading: render(<OneRequestView id="2001" read={null} />, business),
  });
}, 60_000);

describe("the requests pages' words", () => {
  const words = copyStrings(copy);
  let everything = "";
  beforeAll(() => {
    everything = [...words, ...Object.values(html).flatMap((h) => [readable(h), ...spoken(h)])].join("\n").toLowerCase();
  });

  it("has words to check", () => {
    expect(words.length).toBeGreaterThan(100);
  });

  it("has no em dash and no word from fishing", () => {
    for (const text of words) expect(text.includes(EM_DASH), text).toBe(false);
    for (const [page, h] of Object.entries(html)) expect(h.includes(EM_DASH), page).toBe(false);
    for (const word of FISHING) expect(word.exec(everything)?.[0], String(word)).toBeUndefined();
  });

  it("claims no protection that is not built (rule K-04)", () => {
    for (const bad of ["end-to-end", "anonymous", "untraceable", "guarantee", "100%", "verified", "live now", "now live", "launched", "our server", "we store", "in the cloud", "only you", "only businesses in its field can read", "nobody can see"]) {
      expect(everything.includes(bad), bad).toBe(false);
    }
    for (const m of everything.matchAll(/\b(is|are) live\b/g)) expect(everything.slice(Math.max(0, m.index - 60), m.index), m[0]).toMatch(/\bwhen\b/);
  });

  it("says plainly what is public and what the chain does not stop", () => {
    const limits = R.limits.items.join(" ");
    expect(limits).toContain("A request's words are public");
    expect(limits).toContain("Which business answered which request is public");
    expect(limits).toContain("does not keep anyone out");
    expect(limits).toContain("Shield's proving service sees the inputs");
    expect(R.answer.public).toContain("Which business answered is public");
    expect(R.privately.howItems.join(" ")).toContain("The business sees which account it came from");
    expect(R.mine.continueText).toContain("the business learns which account posted this request");
    expect(R.fee.text).toContain("never falls back to one");
  });
});

describe("a customer's requests", () => {
  it("lists each request with its state, its answers opened and an answer that did not open", () => {
    const t = readable(html.mine!);
    expect(t).toContain(R.sample);
    expect(t).toContain("Sample: a leak over the back porch");
    expect(t).toContain(R.mine.status.open);
    expect(t).toContain(R.mine.status.closed);
    expect(t).toContain(R.mine.status.failed);
    expect(t).toContain(R.stage.problem.declined);
    expect(t).toContain(R.mine.answers(23));
    expect(t).toContain(R.mine.answerFrom("sample-cedar-roofing"));
    expect(t).toContain(R.mine.nameChecked);
    expect(t).toContain(R.mine.unopened);
    // An answer that did not open shows no name; a gap in the answers is listed at its place.
    expect(t.match(/From /g) ?? []).toHaveLength(1);
    expect(t).toContain(R.mine.answerGap);
    expect(t).toContain(R.mine.moreAnswers(3, 23));
    expect(t).toContain(R.mine.olderAnswers);
    expect(t).toContain(R.mine.continueText);
    expect(t).toContain(R.mine.closeTitle);
    expect(t).toContain(R.mine.retryPost);
    expect(t).toContain(R.limits.heading);
  });

  it("lists a private request with where each business's copy is", () => {
    const t = readable(html.mine!);
    expect(t).toContain(R.mine.private);
    expect(t).toContain(R.mine.privateTo(3));
    expect(t).toContain(R.mine.toState.sent);
    expect(t).toContain(R.mine.toState.hello);
    expect(t).toContain(R.toProblem.not_found!);
    expect(t).toContain(R.mine.forward);
  });

  it("with the programs absent, says what opens when they are live and offers nothing that sends", () => {
    const t = readable(html.mineAbsent!);
    expect(requestsOpen(realChain)).toBe(false);
    expect(t).toContain(R.notLive.title);
    expect(t).not.toContain(R.sample);
    expect(t).not.toContain(R.mine.close);
    expect(t).not.toContain(R.mine.forward);
    expect(t).not.toContain(R.mine.continue);
    expect(t).toContain(R.mine.empty);
    // Requests kept from before stay listed, with nothing offered that sends.
    const kept = readable(html.mineAbsentKept!);
    expect(kept).toContain("Sample: a leak over the back porch");
    expect(kept).toContain(R.mine.status.unread);
    for (const w of [R.mine.close, R.mine.forward, R.mine.continue, R.mine.retryPost]) expect(kept).not.toContain(w);
  });

  it("dates a request never posted as written, not posted", () => {
    const t = readable(html.mineFailedOnly!);
    expect(t).toContain("Written ");
    expect(t).not.toContain("Posted ");
  });

  it("offers Forget only for a post Shield surely did not send, never for one still asking", () => {
    expect(readable(html.mineFailedOnly!)).toContain(R.mine.giveUp);
    const asking = readable(html.mineAsking!);
    expect(asking).toContain(R.mine.status.asking);
    expect(asking).toContain(R.mine.retryPost);
    expect(asking).not.toContain(R.mine.giveUp);
  });

  it("with nothing yet, says what to do", () => {
    expect(readable(html.mineEmpty!)).toContain(R.mine.empty);
  });

  it("without Shield, or with another account in Shield, says so and offers nothing that sends", () => {
    expect(readable(html.mineNoWallet!)).toContain(R.noWallet.title);
    expect(readable(html.mineNoWallet!)).not.toContain(R.mine.close);
    expect(readable(html.mineOtherWallet!)).toContain(R.otherWallet.title);
  });
});

describe("writing a request", () => {
  it("asks for the title, field, area, description, how long and how to send it", () => {
    const t = readable(html.write!);
    for (const w of [R.write.title, R.write.field, R.write.area, R.write.areaHint, R.write.description, R.write.how, R.write.onBoard, R.write.privately, R.write.days, R.write.check]) expect(t).toContain(w);
    expect(readable(html.writeAbsent!)).toContain(R.notLive.title);
    expect(readable(html.writeBusiness!)).toContain(R.refusal.not_a_customer!);
  });

  it("shows every public word before posting, and never the customer's account", () => {
    const t = readable(html.preview!);
    expect(t).toContain(R.preview.heading);
    for (const w of [INPUT.title, INPUT.area, INPUT.description, "Roofing", R.write.dayCount(14)] as string[]) expect(t).toContain(w);
    expect(t).not.toContain(ACCOUNT);
    expect(t).not.toContain("sample-you");
    expect(t).toContain(R.preview.notPublicItems[0]);
    expect(t).toContain(R.preview.shield);
    expect(t).toContain(R.fee.text);
    expect(t).toContain(R.fee.unknown);
    expect(html.preview).toMatch(/<button[^>]*>Post request<\/button>/);
    expect(html.preview).not.toMatch(/<button[^>]*disabled=""[^>]*>Post request/);
    expect(readable(html.previewAsking!)).toContain(R.stage.asking_wallet);
  });

  it("with the programs absent, the post button does nothing and the page says why", () => {
    expect(html.previewAbsent).toMatch(/<button[^>]*disabled=""[^>]*>Post request<\/button>/);
    expect(readable(html.previewAbsent!)).toContain(R.notLive.line);
  });

  it("the private path says each business sees the account, and offers the directory's businesses", () => {
    const t = readable(html.privateSend!);
    for (const i of R.privately.howItems) expect(t).toContain(i);
    expect(t).toContain(R.privately.names);
    expect(t).toContain(R.privately.load);
    expect(html.privateAbsent).toMatch(/<button[^>]*disabled=""[^>]*>Send privately<\/button>/);
    expect(readable(html.privateAbsent!)).toContain(R.privately.lettersClosed);
    expect(readable(html.privateAbsent!)).toContain(R.privately.listingsNotLive);
  });
});

describe("a business's board and answering", () => {
  it("lists its field's open requests, a gap where one did not read, the hidden count and more", () => {
    const t = readable(html.board!);
    expect(t).toContain(R.board.heading("Roofing"));
    expect(t).toContain("Sample: new roof on a small shed");
    expect(t).toContain(R.board.gap);
    expect(t).toContain(R.board.gapLine(1));
    expect(t).toContain(R.board.hidden(2));
    expect(t).toContain(R.board.more);
    expect(t).toContain(R.board.answered);
    expect(copy.requestHref("2001")).toBe("/requests/request/#id=2001");
    expect(html.board).toMatch(/href="\/requests\/request\/?#id=2001"/);
  });

  it("with the programs absent, says so; with no field, says why", () => {
    expect(readable(html.boardAbsent!)).toContain(R.notLive.title);
    expect(readable(html.boardEmpty!)).toContain(R.board.empty);
    expect(readable(html.boardNoField!)).toContain(R.board.noField.title);
  });

  it("a worker's account is told what requests are for", () => {
    expect(readable(html.worker!)).toContain(R.worker.title);
  });

  it("the answer form says the answer is sealed, that who answered is public, and sends once", () => {
    const t = readable(html.one!);
    expect(t).toContain("Sample: new roof on a small shed");
    expect(t).toContain(R.answer.heading);
    expect(t).toContain(R.answer.sealed);
    expect(t).toContain(R.answer.public);
    expect(t).toContain(R.answer.shield);
    expect(readable(html.oneAnswered!)).toContain(R.answer.once);
    expect(readable(html.oneAnswered!)).not.toContain(R.answer.send);
  });

  it("a closed, ended, missing or unreadable request takes no answer", () => {
    expect(readable(html.oneClosed!)).toContain(R.one.closed);
    expect(readable(html.oneEnded!)).toContain(R.one.expired);
    expect(readable(html.oneMissing!)).toContain(R.one.missing);
    expect(readable(html.oneBadId!)).toContain(R.one.badId);
    expect(readable(html.oneAbsent!)).toContain(R.notLive.title);
    expect(readable(html.oneReading!)).toContain(R.reading);
    for (const h of [html.oneClosed, html.oneEnded, html.oneMissing, html.oneAbsent]) expect(readable(h!)).not.toContain(R.answer.send);
    expect(readable(html.oneCustomer!)).toContain(R.answer.notBusiness);
  });

  it("a business from another field is told before it types, and shown no answer form", () => {
    const t = readable(html.oneOutside!);
    expect(t).toContain(R.one.outsideField);
    expect(t).not.toContain(R.answer.send);
    expect(t).not.toContain(R.answer.heading);
  });

  it("takes only a decimal id from the address, written the one way the app writes it", () => {
    for (const good of ["123", "2001", "0", "9".repeat(80)]) expect(idFromAddress(good)).toBe(good);
    for (const bad of [null, "", "12a", "-1", "1".repeat(81), "02001", "00", "2001 ", " 2001", "+2001", "2001\n", "２００１", "0x7d1", "2e3"]) expect(idFromAddress(bad), String(bad)).toBeNull();
  });
});

describe("a request's address", () => {
  it("opens the request named after #", () => {
    const page = readable(at(copy.requestHref("2001"), () => render(<OneRequestFromAddress />, sample({ as: "business" }))));
    expect(page).not.toContain(R.one.badId);
    expect(page).toContain(R.reading);
  });

  it("names nothing when the id is in the query: the page says the link holds no request id", () => {
    const page = readable(at("/requests/request/?id=2001", () => render(<OneRequestFromAddress />, sample({ as: "business" }))));
    expect(page).toContain(R.one.badId);
    expect(page).not.toContain(R.reading);
  });

  it("does not open one request under two addresses: an id with a leading zero names nothing", () => {
    const page = readable(at("/requests/request/#id=02001", () => render(<OneRequestFromAddress />, sample({ as: "business" }))));
    expect(page).toContain(R.one.badId);
  });

  it("shows nothing until the page runs in a browser", () => {
    expect(render(<OneRequestFromAddress />, sample())).toBe("");
  });

  it("no link on any of these pages carries a query or goes to a path the app has no page for", () => {
    expect(Object.keys(html).length).toBeGreaterThan(10);
    for (const [page, h] of Object.entries(html)) expect(linkProblems(h), page).toEqual([]);
    expect(Object.values(html).join("")).toMatch(/href="\/requests\/request\/?#id=[0-9]+"/);
  });
});

describe("the program table", () => {
  it("has no requests program today, so the real build offers nothing that sends", () => {
    expect(requestsOpen(realChain)).toBe(false);
    expect(REQUESTS_PROGRAM).toBeTruthy();
  });
});

describe("the sample never ships", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const appRoot = fileURLToPath(new URL("../../..", import.meta.url));
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });

  it("no file of the app imports it but its own test", () => {
    const importers = walk(root)
      .filter((p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(join("requests", "sample.tsx")) && !/\.test\.tsx?$/.test(p))
      .filter((p) => /["'][^"']*requests\/sample["']/.test(readFileSync(p, "utf-8")) || (p.includes(join("components", "requests")) && /["']\.\/sample["']/.test(readFileSync(p, "utf-8"))));
    expect(importers).toEqual([]);
  });

  it("the exported site, when built, holds none of it", () => {
    const out = join(appRoot, "out");
    if (!existsSync(out)) return;
    const exported = readdirSync(out, { recursive: true }).map(String).filter((n) => /\.(html|js|txt|css)$/.test(n)).map((n) => join(out, n));
    expect(exported.length).toBeGreaterThan(10);
    for (const path of exported) {
      const text = readFileSync(path, "utf8");
      for (const mark of ["SAMPLE-FIXTURE-REQUESTS", "sample-cedar-roofing", "Sample: a leak over the back porch", "sample-dune-plumbing"]) expect(text.includes(mark), `${path}: ${mark}`).toBe(false);
    }
    for (const page of ["requests/index.html", "requests/new/index.html", "requests/request/index.html"]) expect(existsSync(join(out, page)), page).toBe(true);
  });
});
