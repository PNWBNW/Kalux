import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { type ChainContext, type ChainPosting, readPosting } from "@kalux/chain";
import { scriptedExplorer } from "../../account/test_support";
import { EMPTY_FORM, centsOf, checkForm, dollarsOf, formOf } from "../../post/form";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import { SAMPLE_ACCOUNTS, SAMPLE_HEIGHT, SAMPLE_POSTINGS, sampleChain, sampleId } from "../jobs/sample_board";
import * as copy from "./copy";
import { POST_ENDS } from "./ends_copy";
import { type PostModel, PostModelProvider, fromDone, jobsOpen } from "./model";
import { CloseBody, EditBody, PostFromAddress, PostJobBody } from "./PostPages";
import { CloseConfirm, Done, PendingList, PostForm, PostingActions, PostTools, actWords, daysLeft, entryWords, previewPosting } from "./PostParts";
import { POST_PATHS, closeHref, editHref, postingIdIn } from "./paths";
import { at, linkProblems } from "../address/test_support";
import { DEFAULT_QUERY, type PostSampleQuery, type SampleBoard, postSample as postSampleOn, samplePick } from "./sample";

// The posting pages without a browser: every word in copy.ts, and each state of "Post a job",
// "Edit the posting", "Close the posting" and what "Your postings" adds, filled from the sample
// fixture, with the jobs program absent (as on the real build today) and present. Then the form's
// reading of amounts, and the source: the sample never reaches the real build.

// The page is given its address by the test, in place of the browser's.
vi.mock("../address/useAddress", async () => ({ useAddress: (await import("../address/test_support")).useGivenAddress }));

const { explorer } = scriptedExplorer();
const realChain: ChainContext = { explorer };
const P = copy.POST;
const CEDAR = SAMPLE_ACCOUNTS[0];
const BOARD: SampleBoard = { accounts: SAMPLE_ACCOUNTS, postings: SAMPLE_POSTINGS, height: SAMPLE_HEIGHT, id: sampleId, chain: () => sampleChain() };
const SAMPLE_POST_PICK = samplePick(BOARD);
const postSample = (query: PostSampleQuery, on: ChainContext) => postSampleOn(BOARD, query, on);

const render = (node: ReactNode, model: PostModel | null) => renderToStaticMarkup(<PostModelProvider value={model}>{node}</PostModelProvider>);

function copyStrings(value: unknown): string[] {
  if (typeof value === "function") {
    const out = (value as (...a: unknown[]) => unknown)(2, 2, 25);
    const one = (value as (...a: unknown[]) => unknown)(1, 1, 25);
    const named = typeof (value as (...a: unknown[]) => unknown).length === "number" && (value as (...a: unknown[]) => unknown).length <= 2 ? (value as (...a: unknown[]) => unknown)("Sample", "post") : null;
    return [out, one, named].filter((s): s is string => typeof s === "string");
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.values(value).flatMap(copyStrings);
  return strings(value);
}

const html: Record<string, string> = {};
let chain: ChainContext;
let model: PostModel;
let open: ChainPosting;
let expired: ChainPosting;
let closed: ChainPosting;

const filled = {
  ...EMPTY_FORM,
  title: "Sample: Roofer, cedar shake",
  location: "Bend, Oregon",
  description: "Sample: cedar shake and metal roofs.",
  fieldOfWork: "roofing",
  jobKind: "full-time",
  placeType: "on-site",
  payType: "hourly",
  payMin: "28",
  payMax: "36.50",
};

beforeAll(async () => {
  chain = await sampleChain();
  model = postSample(DEFAULT_QUERY, chain);
  const read = async (id: string) => {
    const r = await readPosting(chain, CEDAR, id as never);
    if (!r.ok || !r.value) throw new Error("sample posting");
    return r.value;
  };
  open = await read(SAMPLE_POST_PICK.open);
  expired = await read(SAMPLE_POST_PICK.expired);
  closed = { ...open, stored: "closed", status: "closed" };
  const absent = postSample({ ...DEFAULT_QUERY, absent: true }, chain);
  const realAbsent: PostModel = { ...absent, sample: false, jobsOpen: jobsOpen(realChain), connected: false };
  const noWallet = postSample({ ...DEFAULT_QUERY, connected: false }, chain);
  const asking = postSample({ ...DEFAULT_QUERY, stage: "asking_wallet" }, chain);
  const noop = () => {};

  Object.assign(html, {
    newPage: render(<PostJobBody height={open.height} />, model),
    newAbsent: render(<PostJobBody />, absent),
    newRealAbsent: render(<PostJobBody />, { ...realAbsent, data: realAbsent.data && { ...realAbsent.data, sends: { v: 1, entries: [] } } }),
    newNoWallet: render(<PostJobBody />, noWallet),
    newOtherWallet: render(<PostJobBody />, { ...noWallet, otherWallet: true }),
    newStandingFailed: render(<PostJobBody />, postSample({ ...DEFAULT_QUERY, standing: "failed" }, chain)),
    newDamaged: render(<PostJobBody />, { ...model, problem: "damaged" }),
    person: render(<PostJobBody />, { ...model, me: { ...model.me!, kind: "person" } }),
    noName: render(<PostJobBody />, { ...model, me: null }),
    filledForm: render(<PostForm model={model} mode="post" initial={filled} height={open.height} onDone={noop} />, model),
    asking: render(<PendingList model={asking} />, asking),
    pending: render(<PendingList model={model} />, model),
    editForm: render(<PostForm model={model} mode="edit" postingId={open.key.id} initial={formOf(open.posting, daysLeft(open))} height={open.height} onDone={noop} />, model),
    editNoKey: render(<PostForm model={model} mode="edit" postingId={open.key.id} initial={formOf(open.posting, daysLeft(open))} height={open.height} canSend={false} onDone={noop} />, model),
    editLoading: render(<EditBody id={open.key.id} />, model),
    editBadLink: render(<EditBody id={null} />, model),
    close: render(<CloseConfirm model={model} posting={open} onDone={noop} />, model),
    closeExpired: render(<CloseConfirm model={model} posting={expired} onDone={noop} />, model),
    closeAbsent: render(<CloseConfirm model={absent} posting={open} onDone={noop} />, absent),
    closeBadLink: render(<CloseBody id={null} />, model),
    donePost: render(<Done kind="post" postingId={open.key.id} poster={CEDAR} />, model),
    doneEdit: render(<Done kind="edit" postingId={open.key.id} poster={CEDAR} />, model),
    doneClose: render(<Done kind="close" postingId={open.key.id} poster={CEDAR} />, model),
    tools: render(<PostTools />, model),
    actionsOpen: render(<PostingActions model={{ ...model, data: model.data && { ...model.data, sends: { v: 1, entries: [] } } }} posting={open} />, model),
    actionsExpired: render(<PostingActions model={model} posting={expired} />, model),
    actionsClosed: render(<PostingActions model={model} posting={closed} />, model),
  });
}, 60_000);

describe("the posting pages' words", () => {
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

  it("claims no protection that is not built (rule K-04)", () => {
    for (const bad of ["end-to-end", "anonymous", "untraceable", "guarantee", "100%", "verified", "live now", "now live", "launched", "our server", "we store", "in the cloud", "cannot be copied", "only you"]) {
      expect(everything.includes(bad), bad).toBe(false);
    }
    for (const m of everything.matchAll(/\b(is|are) live\b/g)) expect(everything.slice(Math.max(0, m.index - 60), m.index), m[0]).toMatch(/\bwhen\b/);
  });

  it("says what is public, that closing is public and permanent, and what an edit does to the key", () => {
    const pub = P.publicNote.items.join(" ");
    expect(pub).toContain("Your business name, and the Shield account that posted it");
    expect(pub).toContain("The chain keeps every version");
    expect(P.publicNote.prover).toContain("Shield's proving service sees the whole posting");
    expect(readable(html.newPage!)).toContain(P.publicNote.heading);
    expect(P.close.warningTitle).toBe("Closing is public and permanent");
    expect(P.close.warning.join(" ")).toContain("no way to open a closed posting again");
    expect(readable(html.close!)).toContain(P.close.warningTitle);
    expect(readable(html.close!)).toContain(P.close.keeps);
    expect(readable(html.editForm!)).toContain(P.key.same);
    expect(readable(html.filledForm!)).toContain(P.key.made);
  });
});

describe("with the jobs program absent, as on the real build today", () => {
  it("the table says absent", () => {
    expect(jobsOpen(realChain)).toBe(false);
  });

  it("each page shows the form and what would be posted, says posting opens when the program is live, and offers no send", () => {
    for (const page of ["newAbsent", "newRealAbsent", "closeAbsent"]) {
      const t = readable(html[page]!);
      if (page !== "closeAbsent") expect(t, page).toContain(P.closed.title);
      expect(html[page], page).not.toContain(`>${P.send.post}<`);
      expect(html[page], page).not.toContain(`>${P.send.close}<`);
    }
    expect(readable(html.newRealAbsent!)).toContain(P.form.title);
    expect(readable(html.newRealAbsent!)).toContain(P.publicNote.heading);
    // The real model is no sample: no Sample label.
    expect(readable(html.newRealAbsent!)).not.toContain(P.sampleNote);
  });
});

describe("with the jobs program present", () => {
  it("Post a job: the count against the cap, the form, the preview, and the send button", () => {
    const t = readable(html.newPage!);
    const st = model.standing.standing!;
    expect(t).toContain(P.standing.count(st.openOnChain, st.onTheirWay, st.openCap));
    expect(t).toContain(P.sampleNote);
    expect(html.newPage).toContain(`>${P.send.post}<`);
    expect(t).toContain(P.preview.empty);
    expect(readable(html.newStandingFailed!)).toContain(P.standing.failed);
    expect(readable(html.newDamaged!)).toContain(P.damaged);
  });

  it("the preview shows the card as the board does, and nothing in it can be focused", () => {
    const h = html.filledForm!;
    expect(h).toMatch(/<div class="mt-4" inert="">/);
    const t = readable(h);
    expect(t).toContain("Sample: Roofer, cedar shake");
    expect(t).toContain("$28 to $36.50 an hour");
    expect(t).toContain("Bend, Oregon");
    expect(t).toContain("Sample: cedar shake and metal roofs.");
  });

  it("Shield not connected, or another account: says so and offers no send", () => {
    expect(readable(html.newNoWallet!)).toContain(P.noWallet.title);
    expect(readable(html.newOtherWallet!)).toContain(P.otherWallet.title);
    for (const page of ["newNoWallet", "newOtherWallet"]) expect(html[page], page).not.toContain(`>${P.send.post}<`);
  });

  it("only a business with its name posts", () => {
    expect(readable(html.person!)).toContain(P.notBusiness.title);
    expect(readable(html.noName!)).toContain(P.noName.title);
    for (const page of ["person", "noName"]) expect(html[page], page).not.toContain(P.form.title);
  });

  it("changes on their way: what stopped them, with Try again and Give up; while Shield asks, the wallet's stage", () => {
    const t = readable(html.pending!);
    expect(t).toContain(`${P.stage.failed}. ${P.stage.problem.declined}`);
    expect(t).toContain(`${P.stage.unknown}. ${P.stage.problem.uncertain}`);
    expect(t).toContain(P.stage.retry);
    expect(t).toContain(P.stage.discard);
    expect(t).toContain(P.stage.discardPost);
    // While Shield is asking in this tab, every entry says so, and its buttons that send or give up
    // wait. Check and clear only reads the chain, so it does not.
    const a = readable(html.asking!);
    expect(a).toContain(P.stage.asking);
    for (const b of html.asking!.matchAll(/<button\b([^>]*)>([^<]*)</g)) if (b[2] !== POST_ENDS.givenUp.clear) expect(b[1]).toContain('disabled=""');
    const entry = model.data!.sends.entries[0]!;
    expect(entryWords({ ...entry, status: "failed", problem: "refused", detail: "over_cap" }, "idle")).toBe(`${P.stage.failed}. ${P.refusal.over_cap}`);
    expect(entryWords({ ...entry, status: "waiting", problem: null }, "following")).toBe(P.stage.following);
    expect(entryWords({ ...entry, status: "waiting", problem: null }, "wallet_still_open")).toBe(P.stage.stillOpen);
    expect(entryWords({ ...entry, status: "asking", problem: null }, "idle")).toBe(P.stage.unfinished);
  });

  it("changes on their way: one live region speaks for the list, and says how a Try again or a Give up ended", () => {
    for (const page of ["pending", "asking"]) {
      const live = html[page]!.match(/aria-live=|role="status"|role="alert"/g) ?? [];
      // One polite region and one alert region for the whole list, not one per entry.
      expect(html[page]!.match(/role="status"/g), page).toHaveLength(1);
      expect(html[page]!.match(/role="alert"/g), page).toHaveLength(1);
      expect(live.length, page).toBe(3);
    }
    const id = model.data!.sends.entries[0]!.postingId;
    expect(actWords("retry", "Roofer", { ok: true, postingId: id })).toEqual({ words: P.stage.retried("Roofer"), alert: false });
    expect(actWords("discard", "Roofer", { ok: true, postingId: id, kept: true })).toEqual({ words: P.stage.discardedKept("Roofer"), alert: false });
    expect(actWords("discard", "Roofer", { ok: true, postingId: id, kept: false })).toEqual({ words: P.stage.discarded("Roofer"), alert: false });
    expect(actWords("retry", "Roofer", { ok: false, reason: "still_pending" })).toEqual({ words: P.refusal.still_pending, alert: true });
    // A send's own end is shown on its entry, so the list says nothing more.
    expect(actWords("retry", "Roofer", { ok: false, reason: "uncertain", shown: true })).toBeNull();
  });

  it("words that claim no more than the code does: Try again may send a second time, and an error may follow Shield", () => {
    expect(P.stage.problem.uncertain).not.toMatch(/never sends it twice/);
    expect(P.stage.problem.uncertain).toMatch(/second fee/);
    expect(P.refusal.unexpected).not.toMatch(/Nothing more was sent/);
  });

  it("Edit: the form filled from the chain; without the key here, no save", () => {
    const t = readable(html.editForm!);
    expect(html.editForm).toContain(`value="${open.posting.title}"`);
    expect(html.editForm).toContain(`>${P.send.edit}<`);
    expect(t).toContain(P.key.same);
    expect(html.editNoKey).not.toContain(`>${P.send.edit}<`);
    expect(readable(html.editLoading!)).toContain(P.edit.loading);
    expect(readable(html.editBadLink!)).toContain(P.edit.badLink.title);
    expect(readable(html.closeBadLink!)).toContain(P.edit.badLink.title);
  });

  it("Close: the warning, a box to tick and the button; an expired posting says it still counts", () => {
    expect(html.close).toContain(`>${P.send.close}<`);
    expect(html.close).toContain('type="checkbox"');
    expect(readable(html.close!)).toContain(P.close.confirm);
    expect(readable(html.closeExpired!)).toContain(P.close.expired);
  });

  it("a finished send says only what the chain has, with the way to the posting", () => {
    expect(readable(html.donePost!)).toContain(P.done.post.title);
    expect(html.donePost).toMatch(new RegExp(`href="/jobs/posting/?#poster=${CEDAR}`));
    expect(readable(html.doneEdit!)).toContain(P.done.edit.title);
    expect(readable(html.doneClose!)).toContain(P.done.close.text);
    expect(fromDone({ ok: true, postingId: open.key.id, outcome: { kind: "maybe", detail: "x" }, entry: null })).toEqual({ ok: false, reason: "uncertain", shown: true });
    expect(fromDone({ ok: true, postingId: open.key.id, outcome: { kind: "not_sent", problem: "declined", detail: "x" }, entry: null })).toEqual({ ok: false, reason: "declined", shown: true });
    expect(fromDone({ ok: true, postingId: open.key.id, outcome: { kind: "on_chain" }, entry: null })).toEqual({ ok: true, postingId: open.key.id });
  });

  it("Your postings: Post a job, the count, and each card's applications, edit and close while it takes them", () => {
    expect(readable(html.tools!)).toContain(P.yours.post);
    // Links are written without their last slash by the router; the paths are the same pages.
    const path = (href: string) => href.replace(/\/(#|$)/, "$1");
    expect(html.tools).toContain(`href="${path(POST_PATHS.new)}"`);
    expect(html.actionsOpen).toContain(`href="${path(editHref(open.key.id))}"`);
    expect(html.actionsOpen).toContain(`href="${path(closeHref(open.key.id))}"`);
    expect(readable(html.actionsOpen!)).toContain(P.yours.applications);
    // Expired: close only. Closed: applications only, still readable.
    expect(html.actionsExpired).not.toContain(">Edit<");
    expect(html.actionsExpired).toContain(">Close<");
    expect(html.actionsClosed).not.toContain(">Edit<");
    expect(html.actionsClosed).not.toContain(">Close<");
    expect(readable(html.actionsClosed!)).toContain(P.yours.applications);
  });

  it("gives every button a name and every field a label", () => {
    for (const [page, h] of Object.entries(html)) {
      for (const b of h.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
        const named = /aria-label="[^"]+"/.test(b[1] ?? "") || readable(b[2] ?? "").trim().length > 0;
        expect(named, `${page}: ${b[0].slice(0, 80)}`).toBe(true);
      }
      for (const f of h.matchAll(/<(?:input|select|textarea)\b[^>]*\bid="([^"]+)"/g)) expect(h.includes(`for="${f[1]}"`), `${page}: ${f[1]}`).toBe(true);
    }
  });
});

describe("the form", () => {
  it("reads amounts in dollars and cents, and only amounts", () => {
    expect(centsOf("")).toBeUndefined();
    expect(centsOf(" 28 ")).toBe(2800);
    expect(centsOf("$1,200.5")).toBe(120050);
    expect(centsOf("36.50")).toBe(3650);
    for (const bad of ["-1", "1.234", "abc", "1e5", "12.", "$-3"]) expect(centsOf(bad), bad).toBeNull();
    expect(dollarsOf(3650)).toBe("36.50");
    expect(dollarsOf(2800)).toBe("28");
  });

  it("checks through core and says each field's problem", () => {
    const empty = checkForm(EMPTY_FORM);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(Object.keys(empty.problems).sort()).toEqual(["description", "fieldOfWork", "jobKind", "placeType", "title"].sort());
    // A location is asked for once the place is known and it is not remote.
    const noPlace = checkForm({ ...filled, location: "" });
    expect(!noPlace.ok && Object.keys(noPlace.problems)).toEqual(["location"]);
    const good = checkForm(filled);
    expect(good.ok && good.posting.pay).toEqual({ type: "hourly", currency: "usd", minCents: 2800, maxCents: 3650 });
    expect(good.ok && good.days).toBe(30);
    const remote = checkForm({ ...filled, placeType: "remote", location: "" });
    expect(remote.ok).toBe(true);
    const bad = checkForm({ ...filled, payMin: "x", payMax: "10", days: "31" });
    expect(!bad.ok && bad.problems).toMatchObject({ payMin: expect.stringContaining("dollars"), days: "Choose from 1 to 30 days." });
    const upTo = checkForm({ ...filled, payMin: "" });
    expect(upTo.ok && upTo.posting.pay).toEqual({ type: "hourly", currency: "usd", minCents: 0, maxCents: 3650 });
    const hidden = checkForm({ ...filled, payType: "not-shown", payMin: "", payMax: "" });
    expect(hidden.ok && hidden.posting.pay).toEqual({ type: "not-shown", currency: "none", minCents: 0, maxCents: 0 });
    const mismatch = checkForm({ ...filled, payType: "not-shown" });
    expect(mismatch.ok).toBe(false);
  });

  it("puts a posting back in its fields, and the same posting comes out", () => {
    const good = checkForm(filled);
    if (!good.ok) throw new Error("form");
    const again = checkForm(formOf(good.posting, 12));
    expect(again.ok && [again.posting, again.days]).toEqual([good.posting, 12]);
    expect(daysLeft(open)).toBeGreaterThanOrEqual(1);
    expect(daysLeft(open)).toBeLessThanOrEqual(30);
  });

  it("the preview is null until the lists are chosen", () => {
    expect(previewPosting(EMPTY_FORM, "b", CEDAR, 10, 30)).toBeNull();
    const p = previewPosting(filled, "sample-cedar-roofing", CEDAR, 10, 30);
    expect(p && [p.posting.title, p.expiresAt]).toEqual(["Sample: Roofer, cedar shake", 10 + 30 * 28_800]);
  });

  it("an address names a posting only when its id checks", () => {
    expect(postingIdIn(new URLSearchParams(`id=${open.key.id}`))).toBe(open.key.id);
    for (const bad of ["", "id=00", "id=zz", `id=${open.key.id}0`]) expect(postingIdIn(new URLSearchParams(bad)), bad).toBeNull();
  });
});

describe("the address of the edit and close pages", () => {
  it("opens the posting named after #", () => {
    for (const [page, href] of [["edit", editHref(open.key.id)], ["close", closeHref(open.key.id)]] as const) {
      const text = readable(at(href, () => render(<PostFromAddress page={page} />, model)));
      expect(text, page).not.toContain(P.edit.badLink.title);
      expect(text, page).toContain(P.edit.loading);
    }
  });

  it("names nothing when the id is in the query: the page says the link names no posting", () => {
    for (const page of ["edit", "close"] as const) {
      const text = readable(at(`${POST_PATHS[page]}?id=${open.key.id}`, () => render(<PostFromAddress page={page} />, model)));
      expect(text, page).toContain(P.edit.badLink.title);
      expect(text, page).not.toContain(P.edit.loading);
    }
  });

  it("shows nothing until the page runs in a browser", () => {
    expect(render(<PostFromAddress page="edit" />, model)).toBe("");
    expect(render(<PostFromAddress page="close" />, model)).toBe("");
  });

  it("no link on any of these pages carries a query or goes to a path the app has no page for", () => {
    expect(Object.keys(html).length).toBeGreaterThan(10);
    for (const [page, h] of Object.entries(html)) expect(linkProblems(h), page).toEqual([]);
    expect(Object.values(html).join("")).toMatch(/href="\/jobs\/edit\/?#id=[0-9a-f]+"/);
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
      .filter((p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(join("post", "sample.tsx")) && !/\.test\.tsx?$/.test(p))
      .filter((p) => /["'][^"']*post\/sample["']/.test(readFileSync(p, "utf-8")) || (p.includes(join("components", "post")) && /["']\.\/sample["']/.test(readFileSync(p, "utf-8"))));
    expect(importers).toEqual([]);
  });

  it("the pages name no program and no product: both come from chain's table and core", () => {
    const dir = fileURLToPath(new URL("./", import.meta.url));
    for (const f of readdirSync(dir).filter((n) => /\.tsx?$/.test(n) && !n.endsWith(".test.tsx"))) {
      const text = readFileSync(join(dir, f), "utf-8");
      expect(/kalux_[a-z]+_v\d/.test(text), f).toBe(false);
      expect(/\bKalux\b/.test(text), f).toBe(false);
    }
  });

  it("the exported site, when built, holds none of it", () => {
    const out = join(appRoot, "out");
    if (!existsSync(out)) return;
    const exported = readdirSync(out, { recursive: true }).map(String).filter((n) => /\.(html|js|txt|css)$/.test(n)).map((n) => join(out, n));
    expect(exported.length).toBeGreaterThan(10);
    for (const path of exported) {
      const text = readFileSync(path, "utf8");
      for (const mark of ["SAMPLE-FIXTURE-POST", "Sample: Roofing estimator"]) expect(text.includes(mark), `${path}: ${mark}`).toBe(false);
    }
  });
});
