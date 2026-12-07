import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { OPPORTUNITIES_PROGRAM } from "@kalux/chain";
import { scriptedExplorer } from "../../account/test_support";
import { EMPTY_FORM, formOf } from "../../opportunities/form";
import { programsLive } from "../../opportunities/service";
import { at, linkProblems } from "../address/test_support";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import * as copy from "./copy";
import { type OpportunitiesModel, OpportunitiesModelProvider } from "./model";
import { CloseConfirm, KeptLine, OpportunityFormView, actWords, daysLeft, discardNote, mayStartSend } from "./OpportunitiesParts";
import { SETTLED_BLOCKS } from "../../opportunities/service";
import type { SendEntry } from "../../opportunities/sending";
import { OpportunitiesHome, OpportunityFromAddress, PostOpportunityBody, YoursBody } from "./OpportunitiesPages";
import { valueText } from "./OpportunityCard";
import { closeHref, editHref, opportunityIdIn } from "./paths";
import { SAMPLE_IDS, type SampleQuery, sampleModel } from "./sample";
import { RESPOND } from "./respond_copy";
import { type RespondModel, RespondModelProvider } from "./respond_model";
import { sampleRespondModel } from "./sample_responses";

// The opportunity pages without a browser: every word in copy.ts, and each page (the home for a
// business and for a person, posting, editing with the new-key choice, closing, and the business's
// own list) filled from the sample fixture, with the program absent (as on the real build today)
// and present. Then the source: the sample never reaches the real build.

// The page is given its address by the test, in place of the browser's.
vi.mock("../address/useAddress", async () => ({ useAddress: (await import("../address/test_support")).useGivenAddress }));

const O = copy.OPPORTUNITIES;
const { explorer } = scriptedExplorer();
const realChain = { explorer };

/** The respond model that goes with an opportunities model: the sample's, or the real build's (no program in the table). */
const respondFor = (model: OpportunitiesModel): RespondModel => {
  const r = sampleRespondModel({ as: model.me?.kind === "person" ? "worker" : "business", absent: !model.live, stage: model.stage });
  return model.sample ? r : { ...r, sample: false };
};
const render = (node: ReactNode, model: OpportunitiesModel) =>
  renderToStaticMarkup(
    <OpportunitiesModelProvider value={model}>
      <RespondModelProvider value={respondFor(model)}>{node}</RespondModelProvider>
    </OpportunitiesModelProvider>,
  );
const sample = (over: Partial<SampleQuery> = {}) => sampleModel({ as: "business", absent: false, stage: "idle", ...over });
/** The model as the real build has it today: no program in the table, nothing sample about it. */
const real = (over: Partial<SampleQuery> = {}): OpportunitiesModel => ({ ...sample({ absent: true, empty: true, ...over }), sample: false, live: programsLive(realChain) });

function copyStrings(value: unknown): string[] {
  if (typeof value === "function") {
    const out = (value as (...a: unknown[]) => unknown)(2, 2, 2);
    const named = (value as (...a: unknown[]) => unknown)("Sample", "Sample", "Sample");
    return [out, named].filter((s): s is string => typeof s === "string");
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.values(value).flatMap(copyStrings);
  return strings(value);
}

const html: Record<string, string> = {};

beforeAll(async () => {
  const business = sample();
  const one = await business.readOwn(SAMPLE_IDS.open);
  const closed = await business.readOwn(SAMPLE_IDS.closed);
  if (!one.ok || !one.row || !one.row.read || !closed.ok || !closed.row) throw new Error("sample rows");
  const row = one.row;
  const editForm = formOf(row.read!, daysLeft(row));
  const full = { ...business, data: { ...business.data!, keys: { ...business.data!.keys, opportunity: { ...business.data!.keys.opportunity, [SAMPLE_IDS.open]: Array.from({ length: 16 }, () => ({ publicKey: "A", scalar: "A" })) }, kemOpportunity: { ...business.data!.keys.kemOpportunity, [SAMPLE_IDS.open]: Array.from({ length: 16 }, () => "A") } } } };
  const noKeys = { ...business, data: { ...business.data!, keys: { ...business.data!.keys, opportunity: {}, kemOpportunity: {} } } };
  Object.assign(html, {
    home: render(<OpportunitiesHome />, business),
    homeAbsent: render(<OpportunitiesHome />, real()),
    homeWorker: render(<OpportunitiesHome />, sample({ as: "worker" })),
    homeOpening: render(<OpportunitiesHome />, { ...business, me: null }),
    post: render(<PostOpportunityBody height={5_120_000} />, business),
    postAbsent: render(<PostOpportunityBody />, real()),
    postNoWallet: render(<PostOpportunityBody />, { ...business, connected: false }),
    postOtherWallet: render(<PostOpportunityBody />, { ...business, connected: false, otherWallet: true }),
    postAsking: render(<PostOpportunityBody />, { ...business, stage: "asking_wallet" }),
    postWorker: render(<PostOpportunityBody />, sample({ as: "worker" })),
    editForm: render(<OpportunityFormView model={business} mode="edit" opportunityId={SAMPLE_IDS.open} initial={editForm} height={row.chain.height} onDone={() => {}} />, business),
    editNoKey: render(<OpportunityFormView model={noKeys} mode="edit" opportunityId={SAMPLE_IDS.open} initial={editForm} height={row.chain.height} keyLocked onDone={() => {}} />, noKeys),
    yoursNoKeys: render(<YoursBody />, noKeys),
    kept: render(<KeptLine />, business),
    editFull: render(<OpportunityFormView model={full} mode="edit" opportunityId={SAMPLE_IDS.open} initial={editForm} height={row.chain.height} onDone={() => {}} />, full),
    editPage: at(editHref(SAMPLE_IDS.open), () => render(<OpportunityFromAddress page="edit" />, business)),
    editBadLink: at("/opportunities/edit/#id=xyz", () => render(<OpportunityFromAddress page="edit" />, business)),
    closeConfirm: render(<CloseConfirm model={business} id={SAMPLE_IDS.open} row={row} onDone={() => {}} />, business),
    closePage: at(closeHref(SAMPLE_IDS.open), () => render(<OpportunityFromAddress page="close" />, business)),
    yours: render(<YoursBody />, business),
    yoursEmpty: render(<YoursBody />, sample({ empty: true })),
    yoursAbsent: render(<YoursBody />, real()),
    yoursWorker: render(<YoursBody />, sample({ as: "worker" })),
    emptyForm: render(<OpportunityFormView model={business} mode="post" initial={EMPTY_FORM} height={0} onDone={() => {}} />, business),
  });
}, 60_000);

describe("the opportunity pages' words", () => {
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
    for (const bad of ["end-to-end", "anonymous", "untraceable", "guarantee", "100%", "verified", "live now", "now live", "launched", "our server", "we store", "in the cloud", "only you", "nobody can see", "respond now"]) {
      expect(everything.includes(bad), bad).toBe(false);
    }
    for (const m of everything.matchAll(/\b(is|are) live\b/g)) expect(everything.slice(Math.max(0, m.index - 60), m.index), m[0]).toMatch(/\b(when|once|until)\b/);
  });

  it("says plainly what is public and what stays in the account", () => {
    const items = O.publicNote.items.join(" ");
    expect(items).toContain("Your business name, and the Shield account that posted it");
    expect(items).toContain("The chain keeps every version");
    expect(O.publicNote.privateItems.join(" ")).toContain("kept encrypted in this account on this device");
    expect(O.publicNote.prover).toContain("Shield's proving service sees the whole opportunity");
    expect(O.key.made).toContain("before Shield is asked");
    expect(O.key.newKeyHint).toContain("Every earlier key stays kept");
    expect(O.key.newKeyHint).toContain("16");
  });
});

describe("the pages", () => {
  it("with the program absent, as on the real build: says so, offers no send, and shows nothing as sample", () => {
    for (const page of ["homeAbsent", "postAbsent", "yoursAbsent"]) {
      const t = readable(html[page]!);
      expect(t, page).not.toContain(O.sample);
      expect(t, page).not.toContain(O.send.post);
    }
    expect(readable(html.postAbsent!)).toContain(O.closed.title);
    expect(readable(html.yoursAbsent!)).toContain(O.yours.notLive.title);
    expect(readable(html.homeAbsent!)).toContain(RESPOND.board.notLive.title);
    expect(readable(html.homeAbsent!)).not.toContain(RESPOND.respond.send);
  });

  it("the home: a business gets the way to post, to its own list and to its responses; a person is told only businesses post; both get the board", () => {
    const b = readable(html.home!);
    expect(b).toContain(O.sample);
    expect(b).toContain(O.home.post);
    expect(b).toContain(O.home.yours);
    expect(b).toContain(O.home.sent);
    expect(b).toContain(RESPOND.board.heading);
    expect(b).toContain("Sample: framing crew for two houses");
    const w = readable(html.homeWorker!);
    expect(w).toContain(O.home.notBusiness.title);
    expect(w).not.toContain(O.home.post);
    expect(w).toContain(RESPOND.board.heading);
    // The pages that post, edit and close carry no Respond: that is on one opportunity's own page.
    for (const h of Object.values(html)) expect(readable(h)).not.toContain(RESPOND.respond.send);
  });

  it("posting: the form, its preview, what is public, the standing, the changes on their way with Try again and Give up", () => {
    const t = readable(html.post!);
    for (const words of [O.form.heading, O.form.title, O.form.fieldOfWork, O.form.anyField, O.form.kind, O.form.direction, O.form.place, O.form.valueType, O.form.days, O.preview.heading, O.publicNote.heading, O.key.made, O.send.post, O.stage.retry, O.stage.discard, O.givenUp.tag, O.givenUp.clear]) {
      expect(t, words).toContain(words);
    }
    expect(t).toContain(O.standing.count(2, 2, 10));
    expect(t).toContain(O.stage.discardPost);
    expect(readable(html.postWorker!)).toContain(O.home.notBusiness.title);
    expect(readable(html.postWorker!)).not.toContain(O.send.post);
    expect(readable(html.postNoWallet!)).toContain(O.noWallet.title);
    expect(readable(html.postNoWallet!)).not.toContain(O.send.post);
    expect(readable(html.postOtherWallet!)).toContain(O.otherWallet.title);
  });

  it("editing: the field of work stays, the new-key choice with the count, and no choice once 16 are kept", () => {
    const t = readable(html.editForm!);
    expect(t).toContain(O.form.fieldFixed);
    expect(t).toContain(O.key.kept(2));
    expect(t).toContain(O.key.newKey);
    expect(t).toContain(O.send.edit);
    expect(html.editForm).toContain('type="checkbox"');
    const full = readable(html.editFull!);
    expect(full).toContain(O.key.kept(16));
    expect(full).toContain(O.key.full);
    expect(full).not.toContain(O.key.newKey);
    // The page reads the opportunity first; a link naming none says so.
    expect(readable(html.editPage!)).toContain(O.edit.loading);
    expect(readable(html.editBadLink!)).toContain(O.edit.badLink.title);
  });

  it("the home while the account opens or has no name: not told only a business posts", () => {
    const t = readable(html.homeOpening!);
    expect(t).toContain(O.noName.title);
    expect(t).not.toContain(O.home.notBusiness.title);
    expect(t).not.toContain(O.home.post);
  });

  it("editing from a device with none of the opportunity's keys: Save is there, with a new key ticked and locked on", () => {
    const t = readable(html.editNoKey!);
    expect(t).toContain(O.send.edit);
    expect(t).toContain(O.key.noKey.locked);
    expect(t).not.toContain(O.key.same);
    expect(html.editNoKey).toMatch(/<input[^>]*type="checkbox"[^>]*disabled=""[^>]*checked=""|<input[^>]*type="checkbox"[^>]*checked=""[^>]*disabled=""/);
    // Your opportunities offers Edit for it all the same.
    expect(html.yoursNoKeys).toMatch(new RegExp(`href="/opportunities/edit/?#id=${SAMPLE_IDS.open}"`));
    expect(O.key.noKey.text).not.toMatch(/Edit from that device/);
  });

  it("a post kept and not posted: the form says where it is in place of the button, and no press starts a second send", () => {
    const t = readable(html.kept!);
    expect(t).toContain(O.send.kept);
    expect(t).not.toContain(O.send.post);
    expect(mayStartSend(false, "idle")).toBe(true);
    expect(mayStartSend(true, "idle")).toBe(false);
    for (const stage of ["checking", "asking_wallet", "following", "wallet_still_open"] as const) expect(mayStartSend(false, stage), stage).toBe(false);
  });

  it("Give up on a change Shield may have sent: says from which block, and does not say it was given up", () => {
    const base = { opportunityId: SAMPLE_IDS.open, action: "update", status: "failed", mayHaveLanded: false, landBy: null } as unknown as SendEntry;
    expect(discardNote(base)).toBe(O.stage.discardChange);
    const maybe = { ...base, mayHaveLanded: true, landBy: 5_000_000 } as SendEntry;
    expect(discardNote(maybe)).toBe(O.stage.discardChangeMaybe(5_000_000 + SETTLED_BLOCKS + 1));
    expect(discardNote({ ...maybe, action: "close" })).toBe(O.stage.discardChangeMaybe(5_000_000 + SETTLED_BLOCKS + 1));
    expect(O.stage.discardChange).not.toMatch(/may have sent/);
    const said = actWords("discard", "Tear-offs", { ok: false, reason: "may_still_land", after: 5_000_101 });
    expect(said).toEqual({ words: O.stage.notGivenUp("Tear-offs", 5_000_101), alert: false });
    expect(said!.words).toContain("not given up");
  });

  it("closing: the warning, the box to tick, the card with its status", () => {
    const t = readable(html.closeConfirm!);
    expect(t).toContain(O.close.warningTitle);
    expect(t).toContain(O.close.confirm);
    expect(t).toContain(O.send.close);
    expect(t).toContain(O.card.status.open);
    expect(readable(html.closePage!)).toContain(O.close.heading);
  });

  it("your opportunities: each with its status and value, Edit and Close only while it may take them, and a gap marked", () => {
    const t = readable(html.yours!);
    expect(t).toContain(O.yours.heading);
    expect(t).toContain("Sample: tear-offs to subcontract");
    expect(t).toContain(O.card.status.closed);
    expect(t).toContain(O.card.noValue);
    expect(t).toContain(O.yours.gap);
    expect(t).toContain(O.yours.total(4));
    expect(t).toContain("$4,000 to $6,500 for the whole job, in US dollars");
    // Next's link writes the path without its closing slash when rendered outside the app.
    const link = (page: "edit" | "close", id: string) => new RegExp(`href="/opportunities/${page}/?#id=${id}"`);
    expect(html.yours).toMatch(link("edit", SAMPLE_IDS.open));
    expect(html.yours).toMatch(link("close", SAMPLE_IDS.open));
    expect(html.yours).not.toMatch(link("edit", SAMPLE_IDS.closed));
    expect(html.yours).not.toMatch(link("close", SAMPLE_IDS.closed));
    expect(readable(html.yoursEmpty!)).toContain(O.yours.empty.title);
    expect(readable(html.yoursWorker!)).toContain(O.home.notBusiness.title);
  });

  it("reads an opportunity id only after # and only one that checks", () => {
    expect(opportunityIdIn(new URLSearchParams(`id=${SAMPLE_IDS.open}`))).toBe(SAMPLE_IDS.open);
    for (const bad of ["", "xyz", "00".repeat(31), SAMPLE_IDS.open.slice(2)]) expect(opportunityIdIn(new URLSearchParams(`id=${bad}`)), bad).toBeNull();
    expect(editHref(SAMPLE_IDS.open)).toBe(`/opportunities/edit/#id=${SAMPLE_IDS.open}`);
  });

  it("shows a value only with its currency", () => {
    expect(valueText({ type: "not-shown", currency: "none", min: 0, max: 0 })).toBeNull();
    expect(valueText({ type: "hourly", currency: "usd", min: 0, max: 5000 })).toBe("Up to $50 an hour, in US dollars");
  });

  it("no link on any of these pages carries a query or goes to a path the app has no page for", () => {
    expect(Object.keys(html).length).toBeGreaterThan(15);
    for (const [page, h] of Object.entries(html)) expect(linkProblems(h), page).toEqual([]);
  });
});

describe("the program table", () => {
  it("has no opportunities program today, so the real build offers nothing that sends", () => {
    expect(programsLive(realChain)).toBe(false);
    expect(OPPORTUNITIES_PROGRAM).toBeTruthy();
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
      .filter((p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(join("opportunities", "sample.tsx")) && !p.endsWith(join("opportunities", "sample_responses.ts")) && !p.endsWith(join("opportunities", "sample_received.ts")) && !p.endsWith(join("opportunities", "sample_private.ts")) && !/\.test\.tsx?$/.test(p))
      .filter((p) => /["'][^"']*opportunities\/sample(_responses|_received|_private)?["']/.test(readFileSync(p, "utf-8")) || (p.includes(join("components", "opportunities")) && /["']\.\/sample(_responses|_received|_private)?["']/.test(readFileSync(p, "utf-8"))));
    expect(importers).toEqual([]);
  });

  it("the exported site, when built, holds none of it", () => {
    const out = join(appRoot, "out");
    if (!existsSync(out)) return;
    const exported = readdirSync(out, { recursive: true }).map(String).filter((n) => /\.(html|js|txt|css)$/.test(n)).map((n) => join(out, n));
    expect(exported.length).toBeGreaterThan(10);
    for (const path of exported) {
      const text = readFileSync(path, "utf8");
      for (const mark of ["SAMPLE-FIXTURE-OPPORTUNITIES", "sample-cedar-roofing", "Sample: tear-offs to subcontract", "Sample: spare scaffolding for sale", "SAMPLE-FIXTURE-OPPORTUNITY-BOARD", "sample-pine-builders", "Sample: framing crew for two houses", "SAMPLE-FIXTURE-OPPORTUNITY-RESPONSES", "sample-aspen-roof-co", "Sample: tear-off and reroof", "SAMPLE-FIXTURE-OPPORTUNITY-PRIVATE", "sample-birch-roofs", "Sample: cedar shake tear-offs to subcontract", "Sample: spare scaffolding to lend"]) expect(text.includes(mark), `${path}: ${mark}`).toBe(false);
    }
    for (const page of ["opportunities/index.html", "opportunities/new/index.html", "opportunities/edit/index.html", "opportunities/close/index.html", "opportunities/yours/index.html", "opportunities/sent/index.html", "opportunities/responses/index.html", "opportunities/private/index.html"]) expect(existsSync(join(out, page)), page).toBe(true);
  });
});
