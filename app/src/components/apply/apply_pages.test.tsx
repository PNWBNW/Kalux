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
import { linkProblems } from "../address/test_support";
import { programOpen } from "../messages/model";
import { ApplicationsBody } from "./ApplicationsPage";
import * as copy from "./copy";
import * as factsCopy from "./facts_copy";
import { ApplyForm } from "./ApplyParts";
import { RESUME } from "../resume/copy";
import { rootText } from "@kalux/core";
import { rootOf } from "../../resume/service";
import { type ApplyModel, ApplyModelProvider } from "./model";
import { SAMPLE_PICK, type SampleQuery, loadSample, samplePicks, samplePosting, samplePreset } from "./sample";
import * as credentialsCopy from "./credentials_copy";
import { HELD } from "../credentials/held_copy";
import { checkAttached } from "../../apply/credentials";
import { receivedOn } from "../../apply/view";
import { ReceivedCredentials } from "./AttachCredentials";
import { factCosts, measureRoom } from "../../apply/room";

// The application pages without a browser: every word in copy.ts, and each state of the Apply
// panel, "Your applications" and the applications a business received, filled from the sample
// fixture, with the programs absent (as on the real build today) and with them present. Then the
// way back from logging in, and the source: the sample never reaches the real build.

const { explorer } = scriptedExplorer();
const realChain = { explorer };
const A = copy.APPLY;
const F = factsCopy.APPLY_FACTS;
const C = credentialsCopy.APPLY_CREDENTIALS;

const render = (node: ReactNode, model: ApplyModel | null) => renderToStaticMarkup(<ApplyModelProvider value={model}>{node}</ApplyModelProvider>);

async function sample(over: Partial<SampleQuery> = {}): Promise<{ model: ApplyModel; posting: ReturnType<typeof samplePosting> }> {
  return loadSample({ as: "worker", absent: false, stage: "idle", posting: SAMPLE_PICK.form, resume: "sample", ...over });
}

function copyStrings(value: unknown): string[] {
  if (typeof value === "function") {
    const f = value as (...a: unknown[]) => unknown;
    const tries = [[2, 2, 2], ["Sample", "Sample", "Sample"], [["Sample"]], [["Sample", "Sample"]]];
    return tries.flatMap((args) => {
      try {
        const s = f(...args);
        return typeof s === "string" ? [s] : [];
      } catch {
        return [];
      }
    });
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.values(value).flatMap(copyStrings);
  return strings(value);
}

const html: Record<string, string> = {};
let overFacts: number[] = [];
let overLeft = 0;

beforeAll(async () => {
  const worker = await sample();
  const workerAbsent = await sample({ absent: true });
  const business = await sample({ as: "business", posting: SAMPLE_PICK.own });
  const businessAbsent = await sample({ as: "business", posting: SAMPLE_PICK.own, absent: true });
  const realAbsent: ApplyModel = { ...workerAbsent.model, sample: false, lettersOpen: programOpen(realChain, LETTERS_PROGRAM), connected: false };
  const unheld = { ...worker.posting, businessName: "not_held" as const };
  const long = await sample({ resume: "long" });
  const none = await sample({ resume: "none" });
  const asking = { ...worker.model, stage: "asking_wallet" as const, data: worker.model.data && { ...worker.model.data, applying: { ...worker.model.data.applying, entries: worker.model.data.applying.entries.map((e) => ({ ...e, status: "asking" as const, problem: null })) } } };

  // Credentials attached on the Apply panel, as the form makes them: two, then the most, then the
  // ones that do not fit beside the long resume's facts.
  const two = samplePicks(0, 1);
  const four = samplePicks(0, 1, 2, 3);
  const withSummary = samplePicks([0, [1, 2, 3, 4, 5, 6]]);
  const presetTwo = await samplePreset(two);
  const presetFour = await samplePreset(four);
  const presetSummary = await samplePreset(withSummary);
  const presetAbsent = await samplePreset(two, true);
  // The most of the long resume's facts that fit alone, so that the long credential then does not.
  const longKept = long.model.data!.resume;
  const costs = factCosts(longKept);
  const summarySize = presetSummary.presented.ok ? JSON.stringify(presetSummary.presented.credentials[0]).length : 0;
  let mostFacts = 0;
  for (let k = 1; k <= 24; k++) {
    const r = measureRoom(long.posting.key.id, long.model.me!.name!, "", costs, Array.from({ length: k }, (_, i) => i));
    if (r && r.left >= 0) mostFacts = k;
  }
  overFacts = Array.from({ length: mostFacts }, (_, i) => i);
  const overRoom = measureRoom(long.posting.key.id, long.model.me!.name!, "", costs, overFacts, [summarySize]);
  overLeft = overRoom?.left ?? 0;
  // The real build's chain: the credentials program absent from the table, so the check says it cannot read yet.
  const realOutcomes = presetTwo.presented.ok ? await checkAttached(realChain, presetTwo.presented.credentials, worker.model.me!.address, { today: "2026-12", known: [] }) : [];
  const longWithCredentials = { ...long.model, data: long.model.data && { ...long.model.data, credentials: worker.model.data!.credentials } };
  const withKept = (credentials: NonNullable<ApplyModel["data"]>["credentials"]): ApplyModel => ({ ...worker.model, data: worker.model.data && { ...worker.model.data, credentials } });
  // Another app's application carrying one credential twice: the business's page shows it once.
  const bData = business.model.data!;
  const twoRow = Object.values(bData.lists)
    .flatMap((l) => receivedOn(bData.book, l))
    .find((r) => (business.model.checked?.[r.conversationId]?.length ?? 0) >= 2)!;
  const twoChecked = business.model.checked![twoRow.conversationId]!;
  const repeatModel: ApplyModel = { ...business.model, checked: { ...business.model.checked, [twoRow.conversationId]: [twoChecked[0]!, twoChecked[1]!, twoChecked[0]!] } };
  const repeatRow = { ...twoRow, credentials: [twoRow.credentials[0]!, twoRow.credentials[1]!, twoRow.credentials[0]!] };

  Object.assign(html, {
    credTwo: render(<ApplyForm posting={worker.posting} model={worker.model} initialCredentials={two} preset={presetTwo} />, worker.model),
    credFour: render(<ApplyForm posting={worker.posting} model={worker.model} initialCredentials={four} preset={presetFour} />, worker.model),
    credAbsent: render(<ApplyForm posting={worker.posting} model={workerAbsent.model} initialCredentials={two} preset={presetAbsent} />, workerAbsent.model),
    credReal: render(<ApplyForm posting={worker.posting} model={realAbsent} initialCredentials={two} preset={{ presented: presetTwo.presented, outcomes: realOutcomes }} />, realAbsent),
    credEmpty: render(
      <ApplyForm posting={worker.posting} model={worker.model} initialCredentials={[{ ref: two[0]!.ref, chosen: [] }]} preset={{ presented: { ok: false, reason: "credential_empty" }, outcomes: null }} />,
      worker.model,
    ),
    credOver: render(<ApplyForm posting={long.posting} model={longWithCredentials} initialChosen={overFacts} initialCredentials={withSummary} preset={presetSummary} />, longWithCredentials),
    credNone: render(<PostingDetail posting={worker.posting} signedIn applyOpen />, withKept([])),
    credDamaged: render(<PostingDetail posting={worker.posting} signedIn applyOpen />, withKept(null)),
    receivedRepeat: render(<ReceivedCredentials row={repeatRow} model={repeatModel} />, repeatModel),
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
    formPicked: render(<ApplyForm posting={worker.posting} model={worker.model} initialChosen={[1, 5]} />, worker.model),
    formAll: render(<ApplyForm posting={worker.posting} model={worker.model} initialChosen={[0, 1, 2, 3, 4, 5, 6, 7]} />, worker.model),
    formLong: render(<ApplyForm posting={long.posting} model={long.model} initialChosen={Array.from({ length: 24 }, (_, i) => i)} />, long.model),
    formLongNote: render(<ApplyForm posting={long.posting} model={long.model} initialNote={"x".repeat(2_000)} />, long.model),
    formNoResume: render(<PostingDetail posting={none.posting} signedIn applyOpen />, none.model),
  });
}, 60_000);

describe("the application pages' words", () => {
  const words = [...copyStrings(copy), ...copyStrings(factsCopy), ...copyStrings(credentialsCopy)];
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
    expect(html.visitor).toContain(`href="${logInFor(samplePosting(SAMPLE_PICK.form).key, "/login/").replace("/#", "#").replaceAll("&", "&amp;")}"`);
    expect(html.visitor).not.toContain(`>${A.panel.send}<`);
  });

  it("shows exactly what will be sent and to whom, then Send", () => {
    const p = samplePosting(SAMPLE_PICK.form);
    const t = readable(html.form!);
    expect(t).toContain(A.panel.to(p.business));
    for (const shown of [A.panel.previewTo, A.panel.previewAccount, A.panel.previewPosting, A.panel.previewId, A.panel.previewName, A.panel.previewNote, F.preview.facts]) expect(t, shown).toContain(shown);
    for (const shown of [p.business, p.key.poster, p.posting.title, p.key.id, "sample-ana", A.panel.previewNoNote, A.panel.oneLetter]) expect(t, shown).toContain(shown);
    expect(t).toContain(A.panel.once);
    expect(html.form).toMatch(new RegExp(`<button[^>]*>${A.panel.send}</button>`));
    // The same picker as Show facts: each fact its own checkbox, by group, none ticked. Nothing from
    // the resume is sent unless chosen, and attaching nothing is allowed.
    expect(t).toContain(F.legend);
    expect(t).toContain("Finish carpentry");
    expect((html.form!.match(/<input id="[^"]*-facts-fact-\d+"[^>]*type="checkbox"/g) ?? []).length).toBe(8);
    expect(html.form).not.toMatch(/<input[^>]*type="checkbox"[^>]*checked/);
    expect(t).toContain(F.preview.none);
    expect(t).toContain(F.room.heading);
    expect(html.form).toMatch(new RegExp(`<button[^>]*>${A.panel.send}</button>`));
    expect(html.form).not.toMatch(new RegExp(`<button[^>]*aria-disabled="true"[^>]*>${A.panel.send}</button>`));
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
    expect(t).toContain(A.panel.applied.text);
    expect(A.panel.applied.text).toContain("the conversation your application starts");
    expect(t).toContain(A.stage.onChain);
    expect(t).toContain("Interviewing");
    expect(html.applied).toMatch(/href="\/messages\/thread\/?#id=/);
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

describe("attaching resume facts", () => {
  it("shows exactly what the business will see, with the business's own check, and what stays hidden", () => {
    const t = readable(html.formPicked!);
    expect(t).toContain(F.preview.count(2));
    expect(t).toContain(F.preview.readerHeading);
    expect(t).toContain(RESUME.reader.okTitle);
    expect(t).toContain(RESUME.reader.shownHeading(2));
    expect(t).toContain("Finish carpentry");
    expect(t).toContain(F.preview.hiddenHeading);
    expect(t).toContain(F.preview.hidden(6));
    expect((html.formPicked!.match(/<input[^>]*type="checkbox"[^>]*checked/g) ?? []).length).toBe(2);
    expect(html.formPicked).toMatch(new RegExp(`<button[^>]*>${A.panel.send}</button>`));
    expect(html.formPicked).not.toMatch(new RegExp(`<button[^>]*aria-disabled="true"[^>]*>${A.panel.send}</button>`));
  });

  it("says how much room is left and how many more facts fit", () => {
    const t = readable(html.formPicked!);
    expect(t).toMatch(/[0-9,]+ of 7,936 bytes free\./);
    expect(t).toMatch(/Room for \d+ facts? more, the shortest first\./);
    expect(t).toContain(F.room.why);
    const all = readable(html.formAll!);
    expect(all).toContain(F.preview.hidden(0));
  });

  it("refuses too many facts before anything is sealed, with the count that would fit", () => {
    const t = readable(html.formLong!);
    const m = /Too long by ([0-9,]+) bytes, so nothing can be sent\. With this note at most (\d+) facts fit, the shortest first, and you picked 24\./.exec(t);
    expect(m).not.toBeNull();
    // Said once, in the room box; the warning under the preview gives the short refusal.
    expect(t.split("Too long by").length - 1).toBe(1);
    expect(t).toContain(A.panel.refusal.too_long);
    expect(Number(m![2])).toBeGreaterThan(5);
    expect(Number(m![2])).toBeLessThan(24);
    expect(html.formLong).toMatch(new RegExp(`<button[^>]*aria-disabled="true"[^>]*>${A.panel.send}</button>`));
    // A long note leaves less room: fewer fit beside it.
    const n = /Up to (\d+) facts fit beside this note/.exec(readable(html.formLongNote!));
    expect(n).not.toBeNull();
    expect(Number(n![1])).toBeLessThan(Number(m![2]));
  });

  it("shows the resume's full root, says it links what each business is shown, and offers a new root", () => {
    const t = readable(html.form!);
    expect(t).toContain(F.root.heading);
    expect(t).toContain(F.root.linked);
    expect(t).toContain(F.root.newRoot);
    expect(t).toMatch(/([0-9a-f]{4} ){15}[0-9a-f]{4}/);
    expect(F.root.linked).toContain("Two businesses who compare roots can tell they were shown parts of the same resume");
  });

  it("with no resume, sends the name and note and points to Your resume", () => {
    const t = readable(html.formNoResume!);
    expect(t).toContain(F.noResume);
    expect(html.formNoResume).toMatch(/href="\/resume\/?"/);
    expect(html.formNoResume).not.toMatch(/<input id="[^"]*-fact-\d+"[^>]*type="checkbox"/);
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
    expect(html.mine).toContain(`href="${postingHref(samplePosting(SAMPLE_PICK.sent).key).replace("/#", "#").replaceAll("&", "&amp;")}"`);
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
    for (const name of ["sample-ana", "sample-jon-b", "sample-lee-m", "sample-kim-r", "sample-bo-t"]) expect(t, name).toContain(`${A.received.claimed} ${name}`);
    // Never "Reply to <name>": nothing confirms the name's holder wrote it.
    expect(t).not.toMatch(/Reply to sample/);
    expect(t.split(A.received.open).length - 1).toBe(6);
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
    expect((html.received!.match(/href="\/messages\/thread\/?#id=/g) ?? []).length).toBe(6);
    // The business sees its applications, never an Apply button on its own posting.
    expect(html.received).not.toContain(`>${A.panel.open}</button>`);
  });

  it("checks each application's facts with the reader's check: proven facts and the full root, or failed, or none", () => {
    const t = readable(html.received!);
    // Four disclosures check out (two pairs from one resume each), one fails, one application has none.
    expect(t.split(RESUME.reader.okTitle).length - 1).toBe(4);
    expect(t.split(RESUME.reader.refusedTitle).length - 1).toBe(1);
    expect(t).toContain(RESUME.reader.refused.not_in_root);
    expect(t).toContain(F.received.failed);
    expect(t).toContain(F.received.none);
    // The failed one's note still reads.
    expect(t).toContain("Sample: weekends only until June, then full time.");
    // The full root, all 64 characters, and the two from one resume say so.
    expect(t).toMatch(/([0-9a-f]{4} ){15}[0-9a-f]{4}/);
    // Never that a fact is true: said next to every set of facts that checked out, and in the list below.
    expect(t.split(F.received.notTrue(F.received.limitsHeading)).length - 1).toBe(4);
    expect(t).toContain(F.received.limitsHeading);
    expect(t).toContain(RESUME.reader.limits[0]);
    expect(t).not.toMatch(/(?<!any )\bfacts? (?:is|are) true\b/i);
  });

  it("marks applications under one root next to each: a plain note under one name, a warning under two names", () => {
    const h = html.received!;
    // Each application, from its name to the next one's.
    const items = readable(h).split(`${A.received.claimed} `).slice(1);
    const of = (name: string) => items.filter((t) => t.startsWith(`${name} `));
    expect(of("sample-ana")).toHaveLength(2);
    for (const t of of("sample-ana")) {
      expect(t).toContain(F.received.sameName);
      expect(t).not.toContain("sample-ana sent facts");
      expect(t).not.toContain("this same root");
    }
    const [jon] = of("sample-jon-b");
    const [bo] = of("sample-bo-t");
    expect(jon).toContain(F.received.otherNames(["sample-bo-t"]));
    expect(bo).toContain(F.received.otherNames(["sample-jon-b"]));
    expect(jon).not.toContain(F.received.sameName);
    // The warning is drawn as one, with the warning border.
    expect((h.match(/border-warning[^>]*>(?:(?!<\/p>).)*sent facts under this same root/g) ?? []).length).toBe(2);
    // The failed one and the one with none get neither.
    for (const name of ["sample-lee-m", "sample-kim-r"]) for (const t of of(name)) expect(t).not.toMatch(/same root/);
  });

  it("names the applicant in each set of facts' heading", () => {
    const heads = [...html.received!.matchAll(/<h3[^>]*>(.*?)<\/h3>/g)].map((m) => readable(m[1]!).trim());
    for (const name of ["sample-ana", "sample-jon-b", "sample-lee-m", "sample-kim-r", "sample-bo-t"]) expect(heads, name).toContain(`${F.received.heading} ${name}`);
  });

  it("says plainly when the posting's key is not in this account", () => {
    expect(readable(html.receivedNoKey!)).toContain(A.received.notKept.title);
  });
});

describe("attaching credentials", () => {
  it("lists the credentials kept here, each with Attach, and says every one goes bound to this account", () => {
    const t = readable(html.form!);
    expect(t).toContain(C.legend);
    expect(t).toContain(C.hint(4));
    expect(t).toContain(C.bound);
    expect(t).toContain(C.count(0, 4));
    expect(t.split(C.attach).length - 1).toBe(5);
    for (const name of ["sample-valley-farms", "sample-harbor-cafe", "sample-north-clinic"]) expect(t).toContain(`${C.from} ${name}`);
    // Nothing is attached unless picked.
    expect(html.form).not.toMatch(/<input id="[^"]*-cred-[^"]*-attach"[^>]*checked/);
    expect(t).toContain(`${C.preview.row} ${C.preview.none}`);
  });

  it("with none kept, says how to get one and points to Your credentials", () => {
    const t = readable(html.credNone!);
    expect(t).toContain(C.none);
    expect(html.credNone).toMatch(/href="\/credentials\/?"[^>]*>Go to your credentials/);
    expect(html.credNone).not.toMatch(/-cred-[^"]*-attach/);
  });

  it("when the credentials do not read, says so and never that none is kept", () => {
    const t = readable(html.credDamaged!);
    expect(t).toContain(C.damaged);
    expect(t).not.toContain(C.none);
    expect(html.credDamaged).not.toMatch(/-cred-[^"]*-attach/);
  });

  it("shows the fields of each attached one, what it takes of the record, and the business's own check of the very credentials that go", () => {
    const h = html.credTwo!;
    const t = readable(h);
    expect(t).toContain(C.count(2, 4));
    expect(t).toContain(C.fieldsLegend);
    // The summary is left off unless ticked; the other filled fields are ticked.
    expect(h).toMatch(/<input id="[^"]*-place-1"[^>]*checked/);
    expect(h).not.toMatch(/<input id="[^"]*-place-6"[^>]*checked/);
    expect((t.match(/Takes [\d,]+ bytes of the record\./g) ?? []).length).toBe(2);
    expect(t).toMatch(/The credentials attached take [\d,]+ bytes of the record\./);
    expect(t).toContain(C.preview.count(2));
    expect(t).toContain(C.preview.heading);
    expect(t).toContain(C.preview.text);
    // Both checked against this account as the sender: issued to it, active and within any expiry.
    expect(t.split(HELD.check.okTitle).length - 1).toBe(2);
    expect(t).toContain("Issued to the account that sent it.");
    expect(t).toContain(C.preview.item(1, 2));
    expect(t).toContain(C.preview.item(2, 2));
    expect(t).not.toContain(HELD.check.setApartTitle);
    expect(h).not.toMatch(new RegExp(`<button[^>]*aria-disabled="true"[^>]*>${A.panel.send}</button>`));
    // Each report's headings sit one level under the section's h3.
    expect(h).toMatch(/<h4[^>]*>[^<]*sample-valley-farms[^<]*says:/);
    expect(h).not.toMatch(/<h3[^>]*>[^<]*says:/);
  });

  it("allows at most four: a fifth cannot be ticked, and the line under it says why", () => {
    const h = html.credFour!;
    const t = readable(h);
    expect(t).toContain(C.count(4, 4));
    expect(t).toContain(C.full(4));
    // The fifth stays reachable by keyboard, with its line as its description: aria-disabled, not disabled.
    const fifth = h.match(/<input id="[^"]*-cred-[^"]*-attach"[^>]*aria-disabled="true"[^>]*>/g) ?? [];
    expect(fifth).toHaveLength(1);
    expect(fifth[0]).not.toMatch(/\sdisabled=/);
    const fifthId = /id="([^"]+)"/.exec(fifth[0]!)![1]!;
    expect(fifth[0]).toContain(`aria-describedby="${fifthId}-hint"`);
    expect(h).toMatch(new RegExp(`id="${fifthId}-hint"[^>]*>${C.full(4)}<`));
    expect(t).toContain(C.ceiling(4));
  });

  it("refuses an application that does not fit before anything is sealed, with a line saying what to drop", () => {
    expect(overFacts.length).toBeGreaterThan(0);
    expect(overLeft).toBeLessThan(0);
    const h = html.credOver!;
    const t = readable(h);
    expect(t).toContain(A.panel.refusal.too_long);
    expect(t).toContain(C.drop.over(-overLeft));
    expect(t).toContain(C.drop.any);
    // The long credential is one of the things to leave off, named by its kind and issuer.
    expect(t).toMatch(new RegExp(`${C.drop.credential} Employment, from sample-valley-farms`));
    expect(h).toMatch(new RegExp(`<button[^>]*aria-disabled="true"[^>]*>${A.panel.send}</button>`));
  });

  it("refuses a credential with no field ticked, and offers no Send", () => {
    const t = readable(html.credEmpty!);
    expect(t).toContain(C.noFields);
    expect(t).toContain(C.refusal.credential_empty);
    expect(html.credEmpty).toMatch(new RegExp(`<button[^>]*aria-disabled="true"[^>]*>${A.panel.send}</button>`));
  });

  it("with the programs absent, says the check cannot read yet, over chain's own bindings on the real build", () => {
    for (const page of ["credAbsent", "credReal"]) {
      const t = readable(html[page]!);
      expect(t, page).toContain(HELD.check.unknownTitle.not_live);
      expect(t, page).not.toContain(HELD.check.okTitle);
    }
    // The real build offers no Send while the letters program is absent.
    expect(html.credReal).not.toMatch(new RegExp(`>${A.panel.send}</button>`));
  });
});

describe("credentials received", () => {
  const items = () => readable(html.received!).split(`${A.received.claimed} `).slice(1);
  const of = (name: string) => items().filter((t) => t.startsWith(`${name} `));

  it("names the applicant in each heading and checks each credential against the account that sent the application", () => {
    const heads = [...html.received!.matchAll(/<h3[^>]*>(.*?)<\/h3>/g)].map((m) => readable(m[1]!).trim());
    for (const name of ["sample-ana", "sample-jon-b", "sample-lee-m", "sample-kim-r", "sample-bo-t"]) expect(heads, name).toContain(`${C.received.heading} ${name}`);
    const first = of("sample-ana").find((t) => t.includes(C.received.text));
    expect(first).toContain(HELD.check.okTitle);
    expect(first).toContain("Issued to the account that sent it.");
    // The second, replaced by its issuer: never "Checked".
    expect(first).toContain(HELD.check.revokedTitle.replaced);
    expect(first).toMatch(/Replaced by its issuer at block [\d,]+: ask for the newer one\./);
  });

  it("sets apart one issued to another account, and one tied to none", () => {
    const [jon] = of("sample-jon-b");
    const [lee] = of("sample-lee-m");
    for (const t of [jon!, lee!]) {
      expect(t).toContain(C.received.setApartHeading);
      expect(t).toContain(C.received.setApartText);
      expect(t).toContain(HELD.check.setApartTitle);
      expect(t).not.toContain(HELD.check.okTitle);
    }
    expect(jon).toContain("Not tied to this sender.");
    expect(lee).toContain("Issued to another account, not the one that sent it.");
  });

  it("says a credential past its expiry is past it, and shows none when none came", () => {
    const [bo] = of("sample-bo-t");
    expect(bo).toContain(HELD.check.expiredTitle);
    expect(bo).toContain("Past the expiry its issuer wrote");
    expect(bo).toContain(HELD.check.okTitle);
    const [kim] = of("sample-kim-r");
    expect(kim).toContain(`${C.received.heading} sample-kim-r ${C.received.none}`);
  });

  it("shows one credential sent twice by another app once, and says the repeat is the same one", () => {
    const t = readable(html.receivedRepeat!);
    expect(t).toContain(C.received.repeatedHeading);
    expect(t).toContain(C.received.repeated(3, 3, 1));
    expect(t).toContain(C.preview.item(1, 3));
    expect(t).toContain(C.preview.item(2, 3));
    // Two reports, not three: the repeat has its line only.
    expect((html.receivedRepeat!.match(/>Credential \d of 3<\/p>/g) ?? []).length).toBe(2);
    expect(t.split(C.preview.item(3, 3)).length - 1).toBe(1);
  });

  it("with the programs absent, says nothing either way", () => {
    const t = readable(html.receivedAbsent!);
    expect(t).toContain(HELD.check.unknownTitle.not_live);
    expect(t).not.toContain(HELD.check.okTitle);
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

describe("the pages' links", () => {
  it("none carries a query or goes to a path the app has no page for", () => {
    expect(Object.keys(html).length).toBeGreaterThan(10);
    for (const [page, h] of Object.entries(html)) expect(linkProblems(h), page).toEqual([]);
    expect(Object.values(html).join("")).toMatch(/href="\/login\/?#back=%2Fjobs%2Fposting%2F%23poster%3D/);
  });
});

describe("coming back after logging in", () => {
  const p = samplePosting(SAMPLE_PICK.form);
  it("takes only a posting's page on this site, rebuilt from its checked parts", () => {
    expect(safeBack(postingHref(p.key))).toBe(postingHref(p.key));
    expect(safeBack(new URLSearchParams(new URL(logInFor(p.key, "/login/"), "https://x.invalid").hash.slice(1)).get("back"))).toBe(postingHref(p.key));
    expect(safeBack(`/jobs/posting#poster=${p.key.poster}&id=${p.key.id}`)).toBe(postingHref(p.key));
    expect(postingHref(p.key)).toMatch(/^\/jobs\/posting\/#poster=/);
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
      "https://elsewhere.example/jobs/posting/#poster=x&id=y",
      `//elsewhere.example/jobs/posting/#poster=${p.key.poster}&id=${p.key.id}`,
      `/jobs/posting/#poster=aleo1bad&id=${p.key.id}`,
      `/jobs/posting/#poster=${p.key.poster}&id=00`,
      `/jobs/yours/#poster=${p.key.poster}&id=${p.key.id}`,
      // The posting named in a query names nothing: only what is after "#" is read.
      `/jobs/posting?poster=${p.key.poster}&id=${p.key.id}`,
      `/jobs/posting/?poster=${p.key.poster}&id=${p.key.id}`,
      `/jobs/posting/?poster=${p.key.poster}#id=${p.key.id}`,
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
      for (const mark of ["SAMPLE-FIXTURE-APPLY", "Sample: harvest crew lead", "Sample: night porter", "sample-ana", "sample-jon-b", "sample-kim-r", "sample-bo-t", "Sample: I can start next Monday", "Sample Pine Builders", "Sample Company 24", "Sample: stair building", "Sample: Records clerk"]) expect(text.includes(mark), `${path}: ${mark}`).toBe(false);
    }
  });
});
