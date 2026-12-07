import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { scriptedExplorer } from "../../account/test_support";
import { PRIVATE_OPPORTUNITY_HELLO_LINE, privateLive, privateOpportunityText } from "../../opportunities/private";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import * as copy from "./private_copy";
import { CheckAndSend, PrivacyNote, PrivateBody, SentList, namesIn, pickedNames, sentBanner } from "./PrivatePages";
import { type PrivateModel, PrivateModelProvider, directoryLive } from "./private_model";
import { type PrivateSampleQuery, SAMPLE_PRIVATE_FORM, SAMPLE_PRIVATE_OPPORTUNITY, privateQueryOf, samplePrivateModel } from "./sample_private";

// "Send an opportunity privately" without a browser: every word in private_copy.ts, and the page (the
// form, the step that shows what will be sent with the businesses to pick, and what was sent
// privately) filled from the sample fixture, with the programs absent (as on the real build today)
// and present. Whether the sample reaches the real build is checked with the other opportunity
// fixtures in opportunities_pages.test.tsx.

const P = copy.PRIVATE;
const { explorer } = scriptedExplorer();
const realChain = { explorer };

const sample = (over: Partial<PrivateSampleQuery> = {}): PrivateModel => samplePrivateModel({ as: "business", absent: false, connected: true, empty: false, stage: "idle", ...over });
/** The model as the real build has it today: no program in the table, nothing kept, nothing sample about it. */
const real = (over: Partial<PrivateSampleQuery> = {}): PrivateModel => ({
  ...sample({ absent: true, empty: true, ...over }),
  sample: false,
  live: privateLive(realChain),
  directoryOpen: directoryLive(realChain),
  connected: false,
});

const render = (node: ReactNode, model: PrivateModel) => renderToStaticMarkup(<PrivateModelProvider value={model}>{node}</PrivateModelProvider>);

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
const noop = () => {};

beforeAll(() => {
  Object.assign(html, {
    form: render(<PrivateBody initial={SAMPLE_PRIVATE_FORM} />, sample()),
    check: render(<PrivateBody initial={SAMPLE_PRIVATE_FORM} initialChecked={SAMPLE_PRIVATE_OPPORTUNITY} />, sample()),
    checkNoWallet: render(<CheckAndSend model={sample({ connected: false })} opportunity={SAMPLE_PRIVATE_OPPORTUNITY} onEdit={noop} />, sample({ connected: false })),
    formAbsent: render(<PrivateBody />, real()),
    checkAbsent: render(<CheckAndSend model={real()} opportunity={SAMPLE_PRIVATE_OPPORTUNITY} onEdit={noop} />, real()),
    sent: render(<SentList model={sample()} />, sample()),
    sentEmpty: render(<SentList model={sample({ empty: true })} />, sample({ empty: true })),
    worker: render(<PrivateBody />, sample({ as: "worker" })),
    opening: render(<PrivateBody />, { ...sample(), me: null }),
    privacy: render(<PrivacyNote />, sample()),
  });
});

describe("the private opportunity page's words", () => {
  const words = copyStrings(copy);
  let everything = "";
  beforeAll(() => {
    everything = [...words, ...Object.values(html).flatMap((h) => [readable(h), ...spoken(h)])].join("\n").toLowerCase();
  });

  it("has words to check", () => {
    expect(words.length).toBeGreaterThan(60);
  });

  it("has no em dash and no word from fishing", () => {
    for (const text of words) expect(text.includes(EM_DASH), text).toBe(false);
    for (const [page, h] of Object.entries(html)) expect(h.includes(EM_DASH), page).toBe(false);
    for (const word of FISHING) expect(word.exec(everything)?.[0], String(word)).toBeUndefined();
  });

  it("claims no protection that is not built (rule K-04)", () => {
    for (const bad of ["end-to-end", "anonymous", "untraceable", "guarantee", "100%", "verified", "live now", "now live", "launched", "our server", "we store", "in the cloud", "nobody can see", "only you"]) {
      expect(everything.includes(bad), bad).toBe(false);
    }
    for (const m of everything.matchAll(/\b(is|are) live\b/g)) expect(everything.slice(Math.max(0, m.index - 60), m.index), m[0]).toMatch(/\b(when|once|until)\b/);
  });

  it("says plainly what is public, what is not, what Shield's proving service sees and that the hello is signed", () => {
    const t = readable(html.privacy!);
    expect(t).toContain("a call to the letters program each time");
    expect(t).toContain("The fee is private");
    expect(t).toContain("Nothing goes on the board, and the opportunities program is not used.");
    expect(t).toContain("Shield's proving service builds each proof");
    expect(t).toContain("the hello's line in plain");
    expect(t).toContain("each business holds proof of which account sent it");
    expect(P.how.items[0]).toContain("before Shield is asked");
  });
});

describe("the page", () => {
  it("with the programs absent, as on the real build: says so, sends nothing, and shows nothing as sample", () => {
    for (const page of ["formAbsent", "checkAbsent"]) expect(readable(html[page]!), page).not.toContain(copy.PRIVATE.sampleNote);
    expect(readable(html.formAbsent!)).toContain(P.notLive.title);
    const check = html.checkAbsent!;
    expect(check).toMatch(/<button[^>]*disabled=""[^>]*>Send privately<\/button>/);
    expect(readable(check)).toContain(P.send.notLive);
    expect(readable(check)).toContain(P.pick.directoryNotLive);
    expect(readable(check)).not.toContain(P.pick.load);
    expect(readable(html.formAbsent!)).toContain(P.sent.empty.title);
    expect(privateLive(realChain)).toBe(false);
    expect(directoryLive(realChain)).toBe(false);
  });

  it("the sample carries the Sample label", () => {
    for (const page of ["form", "check", "worker"]) expect(readable(html[page]!), page).toContain(P.sampleNote);
  });

  it("writes the opportunity first, then shows exactly what each business reads and the hello that goes first", () => {
    const form = readable(html.form!);
    expect(form).toContain(P.write.heading);
    expect(form).toContain(P.write.check);
    expect(form).not.toContain(P.send.button);
    const check = readable(html.check!);
    for (const line of privateOpportunityText(SAMPLE_PRIVATE_OPPORTUNITY).split("\n").filter(Boolean)) expect(check).toContain(line);
    expect(check).toContain(PRIVATE_OPPORTUNITY_HELLO_LINE);
    expect(check).toContain(P.preview.helloNote);
    for (const i of P.how.items) expect(check).toContain(i);
    expect(check).toContain(P.pick.load);
    expect(check).toContain(P.pick.count(0));
    expect(html.check).toMatch(/<button[^>]*>Send privately<\/button>/);
    expect(html.check).not.toMatch(/<button[^>]*disabled=""[^>]*>Send privately<\/button>/);
  });

  it("without Shield connected, offers no send", () => {
    expect(html.checkNoWallet).toMatch(/<button[^>]*disabled=""[^>]*>Send privately<\/button>/);
    expect(readable(html.checkNoWallet!)).toContain(P.send.noWallet);
  });

  it("lists each business's copy with where it is, its conversation and Give up where it may still be stopped", () => {
    const t = readable(html.sent!);
    expect(t).toContain(P.sent.to(4));
    for (const s of ["sent", "hello", "failed", "refused", "given_up"] as const) expect(t).toContain(P.sent.state[s]);
    expect(t).toContain(copy.copyProblemText("declined"));
    expect(t).toContain(copy.copyProblemText("not_a_business"));
    expect(t).toContain(P.sent.forward);
    // Give up on the copy waiting for a hello's answer and the one that failed, not on the sent, refused or given-up ones.
    expect(html.sent!.match(/>Give up<\/button>/g)).toHaveLength(2);
    expect(html.sent!.match(/>Open the conversation</g)).toHaveLength(4);
    expect(html.sent).toContain(`aria-label="${P.sent.threadWith("sample-pine-builders")}"`);
    expect(html.sent).toContain(`aria-label="${P.sent.giveUpOn("sample-birch-roofs")}"`);
    expect(readable(html.sentEmpty!)).toContain(P.sent.empty.title);
  });

  it("a person's account, and an account still opening, get no form", () => {
    expect(readable(html.worker!)).toContain(P.notBusiness.title);
    expect(readable(html.worker!)).not.toContain(P.write.heading);
    expect(readable(html.opening!)).toContain(P.noName.title);
  });

  it("reads the names one per line, and the screenshot query", () => {
    expect(namesIn("pine-builders\n\n  dune-supply \r\n")).toEqual(["pine-builders", "dune-supply"]);
    expect(privateQueryOf(new URLSearchParams("programs=absent&step=check&wallet=none")).q).toMatchObject({ absent: true, connected: false });
    expect(copy.privateRefusalText("nope")).toBe(P.refusal.unexpected);
    expect(copy.copyProblemText("nope")).toBe(P.sent.otherProblem);
  });

  it("counts the names as sendPrivately does: each as it is registered, once", () => {
    const ten = Array.from({ length: 10 }, (_, i) => `biz-${i}-name`);
    // "Acme" and "acme" are one name, so ten names and one of them again in other letters are ten.
    expect(pickedNames(["Acme", "acme", " ACME "].join("\n"))).toEqual(["acme"]);
    expect(pickedNames([...ten, "BIZ-0-NAME"].join("\n"))).toHaveLength(10);
    expect(pickedNames([...ten, "biz-10-name"].join("\n"))).toHaveLength(11);
    // A line that is not a name is counted as typed; sendPrivately refuses it as bad_name.
    expect(pickedNames("not a name!\npine-builders")).toEqual(["not a name!", "pine-builders"]);
  });

  it("says the opportunity is on its way only when a copy is", () => {
    expect(sentBanner(["hello", "refused"])).toMatchObject({ kind: "success", title: P.send.sent.title });
    expect(sentBanner(["sent"])).toMatchObject({ kind: "success", title: P.send.sent.title });
    expect(sentBanner(["refused", "refused"])).toMatchObject({ kind: "warning", title: P.send.noneCan.title });
    expect(sentBanner(["failed", "refused"])).toMatchObject({ kind: "info", title: P.send.notYet.title });
    expect(P.refusal.unexpected).not.toContain("Nothing more was sent");
    expect(copy.copyProblemText("name_moved")).toBe(P.sent.problem.name_moved);
  });

  it("says under the hello when a hello already waiting or sent goes in its place, and when none goes", () => {
    expect(P.preview.helloNote).toContain("no hello goes and the words go at once");
    expect(P.preview.helloNote).toContain("that one may go instead, with its own line");
  });
});
