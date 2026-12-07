import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { LETTERS_PROGRAM, NAMES_PROGRAM, OPPORTUNITIES_PROGRAM, type ChainContext, buildProgramTable, helloInputs } from "@kalux/chain";
import { type MessageId, type OpportunityId, makeMessage, opportunityIdBytes, validateOpportunity } from "@kalux/core";
import { opportunityLookupId, sealResponse } from "@kalux/crypto";
import { readOpportunity } from "@kalux/chain";
import { ADDRESS_A, ADDRESS_B, scriptedExplorer } from "../../account/test_support";
import { forgetNameChecks } from "../../account/chain_names";
import { party } from "../../apply/test_support";
import { ADDRESS_C, fakeChain, randomBytes, recordText } from "../../messages/test_support";
import { type ReceivedData, loadReceived, receiveLive, receiveResponses } from "../../opportunities/received";
import { respond, toRespond } from "../../opportunities/respond";
import { chainId, postOpportunity } from "../../opportunities/service";
import { fakeOpportunities } from "../../opportunities/test_support";
import { linkProblems } from "../address/test_support";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import { threadHref } from "../messages/copy";
import { ReceivedBody } from "./ReceivedPages";
import * as copy from "./received_copy";
import { type ReceivedModel, ReceivedModelProvider } from "./received_model";
import { type ReceivedSampleQuery, SAMPLE_RECEIVED, sampleReceivedModel } from "./sample_received";

// "Responses received" without a browser: every word in received_copy.ts, the page filled from the
// sample fixture (all responses, one opportunity's, empty, programs absent as on the real build
// today, Shield not connected, a person's account, each state of the check line), and the page
// filled from what the logic kept after reading real parcels over chain's bindings (a scripted
// explorer for the names and opportunities programs, the fake letters chain for Shield's records).

const R = copy.RECEIVED;
const { explorer } = scriptedExplorer();
const realChain = { explorer };

const render = (node: ReactNode, model: ReceivedModel) => renderToStaticMarkup(<ReceivedModelProvider value={model}>{node}</ReceivedModelProvider>);
const sample = (over: Partial<ReceivedSampleQuery> = {}) => sampleReceivedModel({ as: "business", absent: false, ...over });
/** The model as the real build has it today: no program in the table, nothing kept, nothing sample about it. */
const real = (): ReceivedModel => ({ ...sample({ absent: true, empty: true }), sample: false, live: receiveLive(realChain), connected: false });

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

beforeAll(() => {
  Object.assign(html, {
    all: render(<ReceivedBody />, sample()),
    one: render(<ReceivedBody initial={SAMPLE_RECEIVED.reroof} />, sample()),
    gutters: render(<ReceivedBody initial={SAMPLE_RECEIVED.gutters} />, sample()),
    empty: render(<ReceivedBody />, sample({ empty: true })),
    emptyOne: render(<ReceivedBody initial={SAMPLE_RECEIVED.reroof} />, sample({ empty: true })),
    noWallet: render(<ReceivedBody />, sample({ connected: false })),
    absent: render(<ReceivedBody />, real()),
    worker: render(<ReceivedBody />, sample({ as: "worker" })),
    noName: render(<ReceivedBody />, { ...sample(), me: null }),
    busy: render(<ReceivedBody />, sample({ check: "busy" })),
    report: render(<ReceivedBody />, sample({ check: "report" })),
    failed: render(<ReceivedBody />, sample({ check: "failed" })),
  });
});

describe("responses received: words", () => {
  const words = copyStrings(copy.RECEIVED);
  let everything = "";
  beforeAll(() => {
    everything = [...words, ...Object.values(html).flatMap((h) => [readable(h), ...spoken(h)])].join("\n").toLowerCase();
  });

  it("has words to check", () => {
    expect(words.length).toBeGreaterThan(50);
  });

  it("has no em dash and no word from fishing", () => {
    for (const text of words) expect(text.includes(EM_DASH), text).toBe(false);
    for (const [page, h] of Object.entries(html)) expect(h.includes(EM_DASH), page).toBe(false);
    for (const word of FISHING) expect(word.exec(everything)?.[0], String(word)).toBeUndefined();
  });

  it("claims no protection that is not built (rule K-04), and never says verified or confirmed", () => {
    for (const bad of ["end-to-end", "anonymous", "untraceable", "guarantee", "100%", "verified", "confirmed", "trusted", "genuine", "authentic", "live now", "now live", "launched", "our server", "we store", "in the cloud", "nobody can see", "nobody else"]) {
      expect(everything.includes(bad), bad).toBe(false);
    }
    for (const m of everything.matchAll(/\b(is|are) live\b/g)) expect(everything.slice(Math.max(0, m.index - 60), m.index), m[0]).toMatch(/\b(when|once|until)\b/);
  });

  it("every page carries the free and unchecked line, word for word", () => {
    expect(R.free).toBe("A business name is free and unchecked. It shows the account registered as a business, not that a business stands behind it. One owner can hold many accounts.");
    for (const page of ["all", "one", "gutters", "empty", "emptyOne", "noWallet", "absent", "busy", "report", "failed"]) expect(readable(html[page]!), page).toContain(R.free);
  });

  it("names every set-aside reason in words", () => {
    for (const [reason, words] of Object.entries(R.setAside.reasons)) {
      expect(words(1), reason).toMatch(/^1 /);
      expect(words(3), reason).toMatch(/^3 /);
    }
  });
});

describe("responses received: the page", () => {
  it("every response, newest first, from its name, with what the chain showed and its link to the conversation", () => {
    const t = readable(html.all!);
    expect(t).toContain(R.heading);
    expect(t).toContain("Sample");
    const order = ["sample-alder-electric", "Sample note. One more thing", "sample-aspen-roof-co", "sample-birch-plumbing", "A crew of four"].map((s) => t.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(t).toContain(R.row.nameAt(5_119_880));
    expect(t).toContain(R.forOpportunity("Sample: gutter supply for a row of six houses"));
    expect(t).toContain(R.row.noNote);
    expect(t).toContain(R.row.listing);
    expect(t).toContain(R.row.unread(2));
    expect(html.all).toContain(`aria-label="${R.row.openFor("sample-pine-builders")}"`);
    expect(html.all!.split(`>${R.row.open}<`).length - 1).toBe(5);
  });

  it("marks a second response, one from outside the field, and one sent under a name since given up, never as forged", () => {
    const t = readable(html.all!);
    expect(t.split(R.marks.repeat).length - 1).toBe(1);
    expect(t).toContain(R.marks.repeatLine);
    expect(t.split(R.marks.outside).length - 1).toBe(1);
    expect(t).toContain(R.marks.outsideLine);
    expect(t).toContain(R.marks.givenUp);
    expect(t).toContain("Sent under a name this account has since given up.");
    expect(t).toContain(R.row.givenUpAt(5_119_960));
    expect(html.all!.split('data-response="given_up"').length - 1).toBe(1);
    // The opportunity open to any field marks nothing outside it.
    expect(readable(html.gutters!)).not.toContain(R.marks.outside);
  });

  it("counts what was set aside, by reason, and only the opportunity's on its own page", () => {
    const t = readable(html.all!);
    expect(t).toContain(R.setAside.heading);
    expect(t).toContain(R.setAside.reasons.forged(2));
    expect(t).toContain(R.setAside.reasons.person_name(1));
    expect(t).toContain(R.setAside.reasons.junk(3));
    expect(t).toContain(R.setAside.reasons.other_opportunity(1));
    expect(t).toContain(R.setAside.reasons.duplicate(1));
    expect(t).toContain(R.setAside.reasons.refused_name(1));
    expect(t).not.toContain(R.setAside.reasons.own_name(1).slice(1));
    const one = readable(html.one!);
    expect(one).toContain(R.which);
    expect(one).toContain(R.everyOpportunity);
    expect(one).toContain("Sample: tear-off and reroof, 2,400 square feet");
    expect(one).toContain(R.setAside.reasons.forged(2));
    expect(one).not.toContain(R.setAside.reasons.junk(3));
    expect(one).not.toContain("sample-alder-electric");
    expect(readable(html.gutters!)).toContain(R.setAside.reasons.other_opportunity(1));
  });

  it("says what is kept, and where", () => {
    const t = readable(html.all!);
    expect(t).toContain(R.kept.heading);
    for (const item of R.kept.items) expect(t).toContain(item);
  });

  it("says that checking asks the public explorer, and never that nothing is sent", () => {
    expect(R.kept.items.some((i) => i.toLowerCase().includes("sent anywhere"))).toBe(false);
    for (const [page, h] of Object.entries(html)) expect(readable(h).toLowerCase().includes("sent anywhere"), page).toBe(false);
    expect(R.kept.items.some((i) => i.includes("public Aleo explorer") && i.includes("operator"))).toBe(true);
  });

  it("states the limit of the last release: a real response can be counted as forged", () => {
    const limit = R.kept.items.find((i) => i.includes("only the last time a name was given up"));
    expect(limit).toBeDefined();
    expect(limit).toContain("counted as forged");
    expect(readable(html.all!)).toContain(limit!);
  });

  it("the check line: checking, a report, a failed read", () => {
    expect(readable(html.busy!)).toContain(R.checking);
    expect(readable(html.report!)).toContain(`${R.report.added(2)} ${R.report.setAside(2)} ${R.report.deferred(1)}`);
    expect(readable(html.failed!)).toContain(R.failed);
  });

  it("with the programs absent, as on the real build: says so, offers no check, shows nothing as sample", () => {
    const t = readable(html.absent!);
    expect(t).toContain(R.notLive.title);
    expect(t).toContain(R.notLive.line);
    expect(t).toContain("Being built");
    expect(t).not.toContain(R.check);
    expect(t).not.toContain("Sample");
    expect(t).not.toContain(R.empty.title);
  });

  it("with Shield not connected: says so, and the check button is off", () => {
    const t = readable(html.noWallet!);
    expect(t).toContain(R.noWallet.title);
    expect(html.noWallet).toMatch(new RegExp(`<button[^>]*disabled[^>]*>${R.check}</button>`));
  });

  it("empty, a person's account and an account with no name each say so", () => {
    expect(readable(html.empty!)).toContain(R.empty.title);
    expect(readable(html.emptyOne!)).toContain(R.emptyOne.title);
    expect(readable(html.worker!)).toContain(R.notBusiness.title);
    expect(readable(html.noName!)).toContain(R.noName.title);
  });

  it("no link on these pages carries a query or goes to a path the app has no page for", () => {
    for (const [page, h] of Object.entries(html)) expect(linkProblems(h), page).toEqual([]);
  });
});

// ---- The page over the logic, on chain's bindings --------------------------------------------------

const TABLE = buildProgramTable("testnet", {
  [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [OPPORTUNITIES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [LETTERS_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
});
const ADDRESS_D = "aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6";

describe("responses received: the page over what the logic kept", () => {
  let data: ReceivedData;
  let page = "";
  let model: ReceivedModel;
  let id: OpportunityId;

  beforeAll(async () => {
    forgetNameChecks();
    const opp = fakeOpportunities({
      "ana-k": { address: ADDRESS_A, kind: "person" },
      "cedar-roofing": { address: ADDRESS_B, kind: "business" },
      "pine-builders": { address: ADDRESS_C, kind: "business" },
      "birch-plumbing": { address: ADDRESS_D, kind: "business" },
    });
    const letters = fakeChain();
    const chain: ChainContext = { explorer: opp.chain.explorer, table: TABLE };
    const cedar = await party(letters, ADDRESS_B, "cedar-roofing", "business", opp.lookup);
    const pine = await party(letters, ADDRESS_C, "pine-builders", "business", opp.lookup);
    const checked = validateOpportunity({
      title: "Cedar shake tear-offs to subcontract",
      area: "Bend, Oregon",
      description: "Three houses this spring.",
      fieldOfWork: "roofing",
      kind: "subcontracting",
      direction: "offering",
      place: "on-site",
      valueType: "whole-job",
      currency: "usd",
      valueMin: 400000,
      valueMax: 650000,
    });
    if (!checked.ok) throw new Error("opportunity");
    const posted = await postOpportunity({ session: cedar.session, me: cedar.deps.me, chain: opp.chain, port: opp.port(ADDRESS_B), lookup: opp.lookup, now: cedar.deps.now, random: cedar.deps.random }, checked.value, 21);
    if (!posted.ok) throw new Error(posted.reason);
    id = posted.opportunityId;
    const read = await readOpportunity(chain, ADDRESS_B, chainId(id));
    if (!read.ok || !read.value) throw new Error("not on chain");
    const o = toRespond(read.value, id, "Cedar shake tear-offs to subcontract");
    // A real response from pine-builders, sent the way this app sends it.
    const sent = await respond({ session: pine.session, me: pine.deps.me, chain, letters: letters.port(ADDRESS_C), now: pine.deps.now, random: randomBytes, privateFee: async () => "unknown" }, o, { note: "Two crews in Bend, free in May.", listing: null });
    if (!sent.ok) throw new Error(sent.reason);
    // A forged one: birch-plumbing's account sends under pine-builders' name.
    const message = makeMessage(Array.from(randomBytes(16), (b) => b.toString(16).padStart(2, "0")).join("") as MessageId, "opportunity_response", { poster: ADDRESS_B, opportunityId: id, name: "pine-builders", note: "Forged.", listing: null } as never);
    if (!message.ok) throw new Error("message");
    const sealed = await sealResponse({ poster: ADDRESS_B, opportunityId: opportunityIdBytes(id), responseKey: o.responseOffer, response: message.value as unknown as Record<string, unknown> });
    if (!sealed.ok) throw new Error("seal");
    const call = helloInputs(ADDRESS_B, opportunityLookupId(ADDRESS_B), sealed.value.parcel);
    if (!call.ok) throw new Error(call.reason);
    letters.plant(ADDRESS_B, recordText(call.value.inputs, ADDRESS_B, ADDRESS_D));
    const done = await receiveResponses({ session: cedar.session, me: cedar.deps.me, chain, letters: letters.port(ADDRESS_B), now: cedar.deps.now, random: randomBytes });
    if (!done.ok) throw new Error(done.reason);
    const kept = await loadReceived(cedar.session);
    if (!kept.ok) throw new Error(kept.reason);
    data = kept.store;
    model = { sample: false, me: cedar.deps.me, data, problem: null, live: receiveLive(chain), connected: true, otherWallet: false, check: { busy: false, report: done.report, failed: false }, checkNow: async () => {} };
    page = render(<ReceivedBody initial={id} />, model);
  }, 60_000);

  it("shows the real response, not the forged one, and counts the forged one as set aside", () => {
    const t = readable(page);
    expect(model.live).toBe(true);
    expect(t).toContain("pine-builders");
    expect(t).toContain("Two crews in Bend, free in May.");
    expect(t).not.toContain("Forged.");
    expect(t).toContain(R.setAside.reasons.forged(1));
    expect(t).toContain(`${R.report.added(1)} ${R.report.setAside(1)}`);
    expect(t).toContain(R.free);
    expect(t).not.toContain("Sample");
  });

  it("links to the conversation the response made, which is in the vault", () => {
    const conversationId = data.opportunities.received[0]!.conversationId;
    expect(data.book.conversations.has(conversationId)).toBe(true);
    // Next's link drops the path's last slash when rendered without a browser.
    expect(page).toContain(`href="${threadHref(conversationId).replace("/#", "#")}"`);
    expect(linkProblems(page)).toEqual([]);
  });

  it("the real table has none of the programs, so the real build reads no response", () => {
    expect(receiveLive(realChain)).toBe(false);
  });
});
