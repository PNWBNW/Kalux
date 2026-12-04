import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { LETTERS_PROGRAM } from "@kalux/chain";
import { scriptedExplorer } from "../../account/test_support";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import { PostingDetail } from "../jobs/PostingPage";
import { logInFor, postingHref, safeBack } from "../jobs/paths";
import { programOpen } from "../messages/model";
import { ApplicationsBody } from "./ApplicationsPage";
import * as copy from "./copy";
import { type ApplyModel, ApplyModelProvider } from "./model";
import { SAMPLE_PICK, type SampleQuery, loadSample, samplePosting } from "./sample";

// The application pages without a browser: every word in copy.ts, and each state of the Apply
// panel, "Your applications" and the applications a business received, filled from the sample
// fixture, with the programs absent (as on the real build today) and with them present. Then the
// way back from logging in, and the source: the sample never reaches the real build.

const { explorer } = scriptedExplorer();
const realChain = { explorer };
const A = copy.APPLY;

const render = (node: ReactNode, model: ApplyModel | null) => renderToStaticMarkup(<ApplyModelProvider value={model}>{node}</ApplyModelProvider>);

async function sample(over: Partial<SampleQuery> = {}): Promise<{ model: ApplyModel; posting: ReturnType<typeof samplePosting> }> {
  return loadSample({ as: "worker", absent: false, stage: "idle", posting: SAMPLE_PICK.form, ...over });
}

function copyStrings(value: unknown): string[] {
  if (typeof value === "function") {
    const out = (value as (...a: unknown[]) => unknown)(2, 2);
    const named = (value as (...a: unknown[]) => unknown)("Sample", "Sample");
    return [out, named].filter((s): s is string => typeof s === "string");
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.values(value).flatMap(copyStrings);
  return strings(value);
}

const html: Record<string, string> = {};

beforeAll(async () => {
  const worker = await sample();
  const workerAbsent = await sample({ absent: true });
  const business = await sample({ as: "business", posting: SAMPLE_PICK.own });
  const businessAbsent = await sample({ as: "business", posting: SAMPLE_PICK.own, absent: true });
  const realAbsent: ApplyModel = { ...workerAbsent.model, sample: false, lettersOpen: programOpen(realChain, LETTERS_PROGRAM), connected: false };
  const unheld = { ...worker.posting, businessName: "not_held" as const };
  const asking = { ...worker.model, stage: "asking_wallet" as const, data: worker.model.data && { ...worker.model.data, applying: { ...worker.model.data.applying, entries: worker.model.data.applying.entries.map((e) => ({ ...e, status: "asking" as const, problem: null })) } } };

  Object.assign(html, {
    visitor: render(<PostingDetail posting={worker.posting} signedIn={false} applyOpen />, null),
    form: render(<PostingDetail posting={worker.posting} signedIn applyOpen />, worker.model),
    formAbsent: render(<PostingDetail posting={worker.posting} signedIn applyOpen />, workerAbsent.model),
    formRealAbsent: render(<PostingDetail posting={worker.posting} signedIn applyOpen />, realAbsent),
    formNoWallet: render(<PostingDetail posting={worker.posting} signedIn applyOpen />, { ...worker.model, connected: false }),
    formOtherWallet: render(<PostingDetail posting={worker.posting} signedIn applyOpen />, { ...worker.model, connected: false, otherWallet: true }),
    formUnheld: render(<PostingDetail posting={unheld} signedIn applyOpen />, worker.model),
    formDamaged: render(<PostingDetail posting={worker.posting} signedIn applyOpen />, { ...worker.model, problem: "applying_damaged" }),
    applied: render(<PostingDetail posting={samplePosting(SAMPLE_PICK.interview)} signedIn />, worker.model),
    failed: render(<PostingDetail posting={samplePosting(SAMPLE_PICK.failed)} signedIn />, worker.model),
    failedAbsent: render(<PostingDetail posting={samplePosting(SAMPLE_PICK.failed)} signedIn />, workerAbsent.model),
    asking: render(<PostingDetail posting={samplePosting(SAMPLE_PICK.failed)} signedIn />, asking),
    closedPosting: render(<PostingDetail posting={samplePosting(SAMPLE_PICK.closed)} signedIn />, worker.model),
    businessOnOther: render(<PostingDetail posting={samplePosting(SAMPLE_PICK.interview)} signedIn applyOpen />, business.model),
    received: render(<PostingDetail posting={business.posting} signedIn />, business.model),
    receivedAbsent: render(<PostingDetail posting={business.posting} signedIn />, businessAbsent.model),
    receivedNoKey: render(<PostingDetail posting={samplePosting(SAMPLE_PICK.ownNoKey)} signedIn />, business.model),
    mine: render(<ApplicationsBody />, worker.model),
    mineAbsent: render(<ApplicationsBody />, realAbsent),
    mineEmpty: render(<ApplicationsBody />, { ...realAbsent, data: realAbsent.data && { ...realAbsent.data, applying: { v: 1, entries: [], titles: {} }, applications: { v: 1, entries: [], markers: [] } } }),
    mineBusiness: render(<ApplicationsBody />, business.model),
  });
}, 60_000);

describe("the application pages' words", () => {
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
    // "Live" only ever as what a program will be.
    for (const m of everything.matchAll(/\b(is|are) live\b/g)) expect(everything.slice(Math.max(0, m.index - 60), m.index), m[0]).toMatch(/\bwhen\b/);
  });

  it("says plainly what the chain does not stop", () => {
    const limits = A.limits.items.join(" ");
    expect(limits).toContain("a second account could apply again");
    // The cost of the signature, said on both sides (rule K-04): the record proves who sent it.
    expect(limits).toContain("the business keeps a record that proves your account sent it, so it cannot be denied later");
    const theirs = A.received.limits.items.join(" ");
    expect(theirs).toContain("takes one only when that account holds the name in it");
    expect(theirs).toContain("you keep a record that proves which account sent it");
    expect(theirs).not.toContain("being built");
    // A second application under a name is kept and marked, never set aside unseen.
    expect(theirs).toContain("kept and marked, beside the first");
    expect(theirs).toContain("The chain delivers letters to closed and ended postings too");
    // Who can tell that someone applied (rule K-04): never "nobody".
    expect(theirs).toContain("Shield's proving service");
    expect(limits).toContain("Shield's proving service sees which account sent an application");
    expect(limits).toContain("anyone who can read your letters can tell which postings you applied to");
    expect(A.panel.prover).toContain("it can tell you applied to this job");
    expect(readable(html.form!)).toContain(A.panel.prover);
    // A closed posting is this app's refusal, not the chain's.
    expect(A.panel.refusal.closed).toBe("This posting is closed. This app sends no applications to it.");
    expect(readable(html.mine!)).toContain(A.limits.heading);
    expect(readable(html.received!)).toContain(A.received.limits.heading);
  });
});

describe("with the programs absent, as on the real build today", () => {
  it("the table says absent", () => {
    expect(programOpen(realChain, LETTERS_PROGRAM)).toBe(false);
  });

  it("the panel shows what would be sent, says applying opens when the program is live, and offers no Send", () => {
    for (const page of ["formAbsent", "formRealAbsent"]) {
      const t = readable(html[page]!);
      expect(t, page).toContain(A.panel.closedTitle);
      expect(t, page).toContain(A.panel.previewTitle);
      expect(html[page], page).not.toContain(`>${A.panel.send}<`);
    }
  });

  it("an application that did not land offers Give up but no Try again", () => {
    const t = readable(html.failedAbsent!);
    expect(t).toContain(A.stage.problem.declined);
    expect(html.failedAbsent).not.toContain(`>${A.stage.retry}<`);
    expect(html.failedAbsent).toContain(`>${A.stage.giveUp}<`);
  });

  it("'Your applications' says nothing has been sent, and lists none", () => {
    expect(readable(html.mineAbsent!)).toContain(A.mine.closed);
    expect(readable(html.mineEmpty!)).toContain(A.mine.empty);
  });

  it("a business's posting says applications arrive when the program is live, with no check", () => {
    const t = readable(html.receivedAbsent!);
    expect(t).toContain(A.received.closed);
    expect(t).toContain(A.beingBuilt);
    expect(t).not.toContain(A.received.check);
  });
});

describe("applying", () => {
  it("a visitor is asked to log in, with a way back to this posting", () => {
    const t = readable(html.visitor!);
    expect(t).toContain(A.panel.visitorTitle);
    expect(html.visitor).toContain(`href="${logInFor(samplePosting(SAMPLE_PICK.form).key, "/login/").replace("/?", "?").replaceAll("&", "&amp;")}"`);
    expect(html.visitor).not.toContain(`>${A.panel.send}<`);
  });

  it("shows exactly what will be sent and to whom, then Send", () => {
    const p = samplePosting(SAMPLE_PICK.form);
    const t = readable(html.form!);
    expect(t).toContain(A.panel.to(p.business));
    for (const shown of [A.panel.previewTo, A.panel.previewAccount, A.panel.previewPosting, A.panel.previewId, A.panel.previewName, A.panel.previewNote, A.panel.previewFacts]) expect(t, shown).toContain(shown);
    for (const shown of [p.business, p.key.poster, p.posting.title, p.key.id, "sample-ana", A.panel.previewNoNote, A.panel.oneLetter]) expect(t, shown).toContain(shown);
    expect(t).toContain(A.panel.once);
    expect(html.form).toMatch(new RegExp(`<button[^>]*>${A.panel.send}</button>`));
    // The resume's groups, each its own checkbox, none ticked: nothing from it is sent unless chosen.
    expect(t).toContain(A.panel.factsLegend);
    expect(t).toContain("Work history");
    expect(html.form).not.toMatch(/<input[^>]*type="checkbox"[^>]*checked/);
  });

  it("says why Shield is not asked: not connected, or connected to another account", () => {
    expect(readable(html.formNoWallet!)).toContain(A.panel.noWallet.title);
    expect(readable(html.formOtherWallet!)).toContain(A.panel.otherWallet.title);
    for (const page of ["formNoWallet", "formOtherWallet"]) expect(html[page], page).not.toContain(`>${A.panel.send}<`);
  });

  it("refuses before anything is sealed when the business name is no longer the poster's", () => {
    expect(readable(html.formUnheld!)).toContain(A.panel.refusal.name_not_held);
    expect(html.formUnheld).toMatch(new RegExp(`<button[^>]*aria-disabled="true"[^>]*>${A.panel.send}</button>`));
  });

  it("a business account is told only people apply", () => {
    expect(readable(html.businessOnOther!)).toContain(A.panel.businessTitle);
    expect(html.businessOnOther).not.toContain(`>${A.panel.send}<`);
  });

  it("says when what the account keeps did not read", () => {
    expect(readable(html.formDamaged!)).toContain(A.panel.damaged);
  });

  it("an application on chain shows where it stands, with the conversation; no second Apply", () => {
    const t = readable(html.applied!);
    expect(t).toContain(A.panel.applied.title);
    expect(t).toContain(A.stage.onChain);
    expect(t).toContain("Interviewing");
    expect(html.applied).toMatch(/href="\/messages\/thread\/?\?id=/);
    expect(html.applied).not.toContain(`>${A.panel.open}</button>`);
  });

  it("one that did not land says why, with Try again and Give up", () => {
    const t = readable(html.failed!);
    expect(t).toContain(`${A.stage.failed}. ${A.stage.problem.declined}`);
    expect(html.failed).toContain(`>${A.stage.retry}<`);
    expect(html.failed).toContain(`>${A.stage.giveUp}<`);
  });

  it("while Shield is asked, says so and offers nothing to press again", () => {
    const t = readable(html.asking!);
    expect(t).toContain(A.stage.asking);
    expect(html.asking).not.toContain(`>${A.stage.retry}<`);
  });

  it("a closed posting takes no applications", () => {
    expect(html.closedPosting).not.toContain(`>${A.panel.open}</button>`);
  });
});

describe("your applications", () => {
  it("lists each with its job, its business and where it stands", () => {
    const t = readable(html.mine!);
    expect(t).toContain(A.mine.heading);
    expect(t).toContain(samplePosting(SAMPLE_PICK.interview).posting.title);
    expect(t).toContain(A.mine.at("sample-harbor-cafe"));
    expect(t).toContain("Interviewing");
    expect(t).toContain("Applied");
    expect(t).toContain(A.stage.problem.declined);
    expect(t).toContain(A.stage.problem.uncertain);
    // (Outside the built site a link drops the folder's trailing slash; the export keeps it.)
    expect(html.mine).toContain(`href="${postingHref(samplePosting(SAMPLE_PICK.sent).key).replace("/?", "?").replaceAll("&", "&amp;")}"`);
    expect(readable(html.mine!)).toContain(A.sample);
  });

  it("has one live region for the send in progress, not one per row", () => {
    expect((html.mine!.match(/<li/g) ?? []).length).toBeGreaterThan(2);
    expect((html.mine!.match(/aria-live/g) ?? []).length).toBe(1);
    // The page with one pending application keeps its row's words live.
    expect((html.failed!.match(/aria-live/g) ?? []).length).toBe(1);
    expect(A.panel.refusedOther.in_progress).toContain("another tab or window");
  });

  it("a business is pointed to its postings instead", () => {
    expect(readable(html.mineBusiness!)).toContain(A.mine.notPerson.title);
  });
});

describe("applications received", () => {
  it("shows each application under the name it claims, its note and chosen resume, and its conversation", () => {
    const t = readable(html.received!);
    expect(t).toContain(A.received.heading);
    for (const name of ["sample-ana", "sample-jon-b", "sample-lee-m"]) expect(t, name).toContain(`${A.received.claimed} ${name}`);
    // Never "Reply to <name>": nothing confirms the name's holder wrote it.
    expect(t).not.toMatch(/Reply to sample/);
    expect(t.split(A.received.open).length - 1).toBe(4);
    // The second application under a name is listed and marked, once.
    expect(t.split(A.received.second).length - 1).toBe(1);
    expect(t).toContain("Sample: a second application under the same name.");
    expect(t).toContain(A.received.repeats(1));
    expect(t).toContain("Sample: I can start next Monday and have my own tools.");
    expect(t).toContain(A.received.noNote);
    expect(t).toContain("Finish carpentry");
    expect(t).toContain(A.received.unread(1));
    expect(t).toContain(A.received.found(2));
    expect(t).toContain(A.received.dropped(2));
    expect((html.received!.match(/href="\/messages\/thread\/?\?id=/g) ?? []).length).toBe(4);
    // The business sees its applications, never an Apply button on its own posting.
    expect(html.received).not.toContain(`>${A.panel.open}</button>`);
  });

  it("says plainly when the posting's key is not in this account", () => {
    expect(readable(html.receivedNoKey!)).toContain(A.received.notKept.title);
  });
});

describe("the pages' markup", () => {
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

  it("gives every button a name", () => {
    for (const [page, h] of Object.entries(html)) {
      for (const b of h.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
        const named = /aria-label="[^"]+"/.test(b[1] ?? "") || readable(b[2] ?? "").trim().length > 0;
        expect(named, `${page}: ${b[0].slice(0, 80)}`).toBe(true);
      }
    }
  });
});

describe("coming back after logging in", () => {
  const p = samplePosting(SAMPLE_PICK.form);
  it("takes only a posting's page on this site, rebuilt from its checked parts", () => {
    expect(safeBack(postingHref(p.key))).toBe(postingHref(p.key));
    expect(safeBack(decodeURIComponent(new URL(logInFor(p.key, "/login/"), "https://x.invalid").searchParams.get("back") ?? ""))).toBe(postingHref(p.key));
    expect(safeBack(`/jobs/posting?poster=${p.key.poster}&id=${p.key.id}`)).toBe(postingHref(p.key));
  });

  it("refuses anything else", () => {
    for (const bad of [
      null,
      "",
      "https://elsewhere.example/jobs/posting/?poster=x&id=y",
      `//elsewhere.example/jobs/posting/?poster=${p.key.poster}&id=${p.key.id}`,
      `/\\elsewhere.example/jobs/posting/?poster=${p.key.poster}&id=${p.key.id}`,
      "javascript:alert(1)",
      "/side/",
      "/jobs/posting/",
      `/jobs/posting/?poster=aleo1bad&id=${p.key.id}`,
      `/jobs/posting/?poster=${p.key.poster}&id=00`,
      `/jobs/yours/?poster=${p.key.poster}&id=${p.key.id}`,
    ]) {
      expect(safeBack(bad), String(bad)).toBeNull();
    }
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
      .filter((p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(join("apply", "sample.tsx")) && !/\.test\.tsx?$/.test(p))
      .filter((p) => /["'][^"']*apply\/sample["']/.test(readFileSync(p, "utf-8")) || (p.includes(join("components", "apply")) && /["']\.\/sample["']/.test(readFileSync(p, "utf-8"))));
    expect(importers).toEqual([]);
  });

  it("the exported site, when built, holds none of it", () => {
    const out = join(appRoot, "out");
    if (!existsSync(out)) return;
    const exported = readdirSync(out, { recursive: true }).map(String).filter((n) => /\.(html|js|txt|css)$/.test(n)).map((n) => join(out, n));
    expect(exported.length).toBeGreaterThan(10);
    for (const path of exported) {
      const text = readFileSync(path, "utf8");
      for (const mark of ["SAMPLE-FIXTURE-APPLY", "sample-ana", "sample-jon-b", "Sample: I can start next Monday"]) expect(text.includes(mark), `${path}: ${mark}`).toBe(false);
    }
  });
});
