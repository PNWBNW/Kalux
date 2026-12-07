import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { type Conversation, type MessageId, makeMessage } from "@kalux/core";
import { HYBRID_OFFER_BYTES, toBase64Url } from "@kalux/crypto";
import { scriptedExplorer } from "../../account/test_support";
import { type Arrival, type Room, WAIT_MS, credentialsOpen } from "../../credentials/service";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import { at, linkProblems } from "../address/test_support";
import { PanelView, VouchView, VouchedView, vouchTarget } from "./CredentialsPages";
import { VouchFromAddress } from "./CredentialsRoute";
import * as copy from "./copy";
import { type CredentialsModel, CredentialsModelProvider } from "./model";
import { SAMPLE_BUSINESS_CONVERSATION, SAMPLE_REQUEST, type SampleQuery, sampleConversations, sampleModel, sampleRoom, sampleRows } from "./sample";

// The credentials pages without a browser: every word in copy.ts, and each state of the panel in a
// conversation (a worker's and a business's), the vouching page with its review, and "Credentials
// you vouched", filled from the sample fixture, with the programs absent (as on the real build
// today) and present. Then the source: the sample never reaches the real build.

vi.mock("../address/useAddress", async () => ({ useAddress: (await import("../address/test_support")).useGivenAddress }));

const C = copy.CREDENTIALS;
const { explorer } = scriptedExplorer();
const realChain = { explorer };

const render = (node: ReactNode, model: CredentialsModel) => renderToStaticMarkup(<CredentialsModelProvider value={model}>{node}</CredentialsModelProvider>);
const sample = (over: Partial<SampleQuery> = {}) => sampleModel({ as: "person", absent: false, stage: "idle", ...over });
/** The model as the real build has it today: no program in the table, nothing sample about it. */
const real = (over: Partial<SampleQuery> = {}): CredentialsModel => ({ ...sample({ absent: true, ...over }), sample: false, open: credentialsOpen(realChain), connected: false });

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
let arrivalOf: () => Arrival;
let room: Room;

beforeAll(async () => {
  const worker = sampleConversations.worker();
  const business = sampleConversations.business();
  const person = sample();
  const biz = sample({ as: "business" });
  room = await sampleRoom({ as: "business", absent: false, stage: "idle" });
  const arrivals = await person.arrivals(worker.id);
  if (!arrivals.ok) throw new Error();
  const first = arrivals.arrivals[0]!;
  arrivalOf = () => first;
  const held = person.store!.held.entries;
  const ready = { askRefusal: null, held, arrivals: arrivals.arrivals, vouched: [] };
  const target = { id: SAMPLE_BUSINESS_CONVERSATION, request: SAMPLE_REQUEST, replaces: null };
  const values = { expires: "", fields: { role: "Weekend crew lead", from: "2025-03", to: "", place: "", hours: "part-time", summary: "" } };
  const rows = sampleRows();
  Object.assign(html, {
    personPanel: render(<PanelView conversation={worker} model={person} data={ready} />, person),
    personWaiting: render(<PanelView conversation={worker} model={person} data={{ ...ready, arrivals: arrivals.arrivals.map((a) => ({ ...a, state: "waiting" as const })) }} />, person),
    personSetAside: render(<PanelView conversation={worker} model={person} data={{ ...ready, arrivals: arrivals.arrivals.map((a) => ({ ...a, state: "other_name" as const })) }} />, person),
    personKept: render(<PanelView conversation={worker} model={person} data={{ ...ready, arrivals: arrivals.arrivals.map((a) => ({ ...a, state: "kept" as const })) }} />, person),
    personNotBusiness: render(<PanelView conversation={worker} model={person} data={{ ...ready, askRefusal: "not_a_business" }} />, person),
    personAbsent: render(<PanelView conversation={worker} model={real()} data={{ askRefusal: "not_live", held: [], arrivals: [], vouched: [] }} />, real()),
    businessPanel: render(<PanelView conversation={business} model={biz} data={{ askRefusal: null, held: [], arrivals: [], vouched: biz.store!.vouched.entries }} />, biz),
    businessAbsent: render(<PanelView conversation={business} model={real({ as: "business" })} data={{ askRefusal: null, held: [], arrivals: [], vouched: [] }} />, real({ as: "business" })),
    vouchForm: render(<VouchView target={target} room={room} model={biz} />, biz),
    vouchReview: render(<VouchView target={target} room={room} model={biz} start="review" values={values} />, biz),
    vouchReplacing: render(<VouchView target={{ ...target, replaces: business.id }} room={room.ok ? { ...room, prefill: { kind: "employment", expires: "", fields: values.fields } } : room} model={biz} />, biz),
    vouchAbsent: render(<VouchView target={target} room={{ ok: false, reason: "not_live" }} model={real({ as: "business" })} />, real({ as: "business" })),
    vouchNoRequest: render(<VouchView target={target} room={{ ok: false, reason: "no_request" }} model={biz} />, biz),
    vouchBusinessSubject: render(<VouchView target={target} room={{ ok: false, reason: "subject_is_business" }} model={biz} />, biz),
    vouchReading: render(<VouchView target={target} room={null} model={biz} />, biz),
    vouched: render(<VouchedView rows={rows} failure={null} model={biz} />, biz),
    vouchedEmpty: render(<VouchedView rows={[]} failure={null} model={biz} />, biz),
    vouchedAbsent: render(<VouchedView rows={rows.map((r) => ({ ...r, chain: { state: "not_live" as const } }))} failure={null} model={real({ as: "business" })} />, real({ as: "business" })),
    vouchedWithdrawing: render(<VouchedView rows={rows} failure={null} model={biz} confirming={{ ref: rows[2]!.entry.ref, why: "withdrawn" }} />, biz),
    vouchedReplacing: render(<VouchedView rows={rows} failure={null} model={biz} confirming={{ ref: rows[2]!.entry.ref, why: "replaced" }} />, biz),
    vouchedDamaged: render(<VouchedView rows={null} failure="damaged" model={biz} />, biz),
  });
}, 60_000);

describe("the credentials pages' words", () => {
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
    for (const bad of ["end-to-end", "anonymous", "untraceable", "guarantee", "100%", "verified", "live now", "now live", "launched", "our server", "we store", "in the cloud", "only you", "nobody can", "nobody else"]) {
      expect(everything.includes(bad), bad).toBe(false);
    }
    for (const m of everything.matchAll(/\b(is|are) live\b/g)) expect(everything.slice(Math.max(0, m.index - 60), m.index), m[0]).toMatch(/\bwhen\b/);
  });

  it("says before signing what becomes public and what the business stands behind", () => {
    const t = readable(html.vouchReview!);
    expect(t).toContain(
      "Your account and your name's key, and the block, show that you vouched for someone. Nothing shows whom or what. Someone who knows who worked for you, and when, may guess whom from the block.",
    );
    expect(t).toContain(C.vouch.standBehind);
    expect(t).toContain(C.vouch.approvals);
    expect(t).toContain("Weekend crew lead");
    expect(t).toContain(C.vouch.sign);
  });

  it("every link is a page of the app with its identifiers after #", () => {
    for (const [page, h] of Object.entries(html)) expect(linkProblems(h), page).toEqual([]);
  });

  it("shows a credential message in its conversation by what it is", () => {
    const req = makeMessage(("0".repeat(31) + "1") as MessageId, "vouch_request", { kind: "skill", lock: "c2FtcGxlLWxvY2stbm90LWEtcmVhbC1vbmUtLS0tLS0", note: "Slate work", offer: toBase64Url(new Uint8Array(HYBRID_OFFER_BYTES)) });
    if (!req.ok) throw new Error(req.reason);
    expect(copy.credentialMessageText(req.value)).toBe(`${C.messages.vouch_request("Skill")}\nSlate work`);
    expect(copy.credentialMessageText({ kind: "credential", body: {} } as never)).toBe(C.messages.credential);
    expect(copy.credentialMessageText({ kind: "credential_kept", body: {} } as never)).toBe(C.messages.credential_kept);
    expect(copy.credentialMessageText({ kind: "text", body: { text: "hi" } } as never)).toBeNull();
  });
});

describe("in a conversation", () => {
  it("lets a worker keep a credential that was checked, and shows each ask waiting", () => {
    const t = readable(html.personPanel!);
    expect(t).toContain(C.sample);
    expect(t).toContain(C.panel.person.arrived("Employment"));
    expect(t).toContain("Roofer");
    expect(t).toContain(C.panel.person.states.ready);
    expect(t).toContain(C.panel.person.keep);
    expect(t).toContain(C.panel.person.keepNote);
    expect(t).toContain(C.panel.person.asked("Skill"));
    expect(t).toContain(C.panel.person.ask);
    expect(t).toContain(C.panel.person.askNote);
  });

  it("offers no keep while the network does not show it, and sets aside one that does not check", () => {
    expect(readable(html.personWaiting!)).toContain(C.panel.person.states.waiting);
    expect(readable(html.personWaiting!)).not.toContain(C.panel.person.keeping);
    expect(html.personWaiting!).not.toContain(`>${C.panel.person.keep}<`);
    expect(readable(html.personSetAside!)).toContain(C.panel.person.states.other_name);
    expect(html.personSetAside!).not.toContain(`>${C.panel.person.keep}<`);
    expect(readable(html.personKept!)).toContain(C.panel.person.keptLine);
  });

  it("does not offer asking a business the network does not show as one", () => {
    const t = readable(html.personNotBusiness!);
    expect(t).toContain(C.panel.person.refusals.not_a_business);
    expect(html.personNotBusiness!).not.toContain(`aria-label="${C.panel.person.form}"`);
  });

  it("lets a business vouch only in answer to a request, then send it", () => {
    const h = html.businessPanel!;
    const t = readable(h);
    expect(t).toContain(C.panel.business.request("Employment"));
    expect(t).toContain("Weekend crew lead, spring and summer 2025.");
    expect(t).toContain(C.panel.business.request("Contract work"));
    expect(t).toContain(C.panel.business.stage.none);
    expect(t).toContain(C.panel.business.stage.issued);
    // The link as the router writes it: the page's path, then its identifiers after "#".
    expect(h).toContain(`href="/credentials/vouch#id=${SAMPLE_BUSINESS_CONVERSATION}&amp;request=${SAMPLE_REQUEST}"`);
    expect(t).toContain(C.panel.business.deliver);
  });

  it("says what opens when the programs are live, and offers nothing to sign", () => {
    for (const page of ["personAbsent", "businessAbsent"]) {
      const h = html[page]!;
      expect(readable(h)).toContain(C.beingBuilt);
      expect(readable(h)).not.toContain(C.sample);
      expect(h).not.toMatch(/<a [^>]*href="\/credentials\/vouch\//);
    }
    // The ask form is there to see, with nothing to press.
    expect(html.personAbsent!).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
    expect(html.businessAbsent!).toMatch(/<button[^>]*disabled=""[^>]*>Vouch for them/);
  });

  it("is not shown in a conversation that is not connected", () => {
    const c = sampleConversations.worker();
    const notYet = { ...c, hello: { status: "requested", by: "me" } } as unknown as Conversation;
    expect(render(<PanelView conversation={notYet} model={sample()} data={{ askRefusal: null, held: [], arrivals: [], vouched: [] }} />, sample())).toBe("");
  });
});

describe("vouching", () => {
  it("shows the form for the kind asked for, with their note", () => {
    const t = readable(html.vouchForm!);
    expect(t).toContain(C.vouch.lead("maya-r", "Employment"));
    expect(t).toContain("Weekend crew lead, spring and summer 2025.");
    for (const label of ["Role", "From", "To (optional)", "Place (optional)", "Hours (optional)", "Summary (optional)", C.vouch.expires]) expect(t).toContain(label);
    expect(t).toContain(C.vouch.review);
    expect(t).not.toContain(C.vouch.sign);
  });

  it("starts a replacement from the words it replaces", () => {
    expect(readable(html.vouchReplacing!)).toContain(C.vouch.replacing);
    expect(html.vouchReplacing!).toContain('value="Weekend crew lead"');
  });

  it("refuses before anything is signed, in the page's own words", () => {
    expect(readable(html.vouchAbsent!)).toContain(C.vouch.refusals.not_live);
    expect(readable(html.vouchAbsent!)).toContain(C.notLive.title);
    expect(readable(html.vouchNoRequest!)).toContain(C.vouch.refusals.no_request);
    expect(readable(html.vouchBusinessSubject!)).toContain(C.vouch.refusals.subject_is_business);
    for (const page of ["vouchAbsent", "vouchNoRequest", "vouchBusinessSubject", "vouchReading"]) expect(readable(html[page]!)).not.toContain(C.vouch.sign);
    expect(readable(html.vouchReading!)).toContain(C.reading);
  });

  it("opens what the fragment names, and nothing from a query", () => {
    const href = copy.vouchHref(SAMPLE_BUSINESS_CONVERSATION, SAMPLE_REQUEST);
    expect(href.startsWith("/credentials/vouch/#")).toBe(true);
    const named = at(href, () => vouchTarget((k) => new URLSearchParams(href.split("#")[1]).get(k)));
    expect(named).toEqual({ id: SAMPLE_BUSINESS_CONVERSATION, request: SAMPLE_REQUEST, replaces: null });
    expect(vouchTarget(() => null)).toBeNull();
    expect(vouchTarget((k) => (k === "id" ? SAMPLE_BUSINESS_CONVERSATION : k === "request" ? "not an id!" : null))).toBeNull();
    // A page given its identifiers in a query reads nothing: the refusal shows, from no read.
    const fromQuery = readable(at(`/credentials/vouch/?id=${SAMPLE_BUSINESS_CONVERSATION}&request=${SAMPLE_REQUEST}`, () => render(<VouchFromAddress />, sample({ as: "business" }))));
    expect(fromQuery).toContain(C.vouch.refusals.no_request);
  });
});

describe("credentials you vouched", () => {
  it("shows each credential with its status read from the network and what can be done with it", () => {
    const t = readable(html.vouched!);
    for (const s of ["active", "replaced", "withdrawn", "not_on_chain"] as const) expect(t).toContain(C.vouched.status[s]);
    expect(t).toContain(C.vouched.for("maya-r"));
    expect(t).toContain(C.vouched.issuedAt(9_120_400));
    expect(t).toContain(C.vouched.changedAt(9_110_000));
    expect(t).toContain(C.vouched.send.failed);
    expect(t).toContain(C.vouched.tryAgain);
    expect(t).toContain(C.vouched.tryAgainNote);
    expect(t).toContain(C.vouched.giveUp);
    expect(t).toContain(C.vouched.deliver);
    expect(t).toContain(C.vouched.replace);
    expect(t).toContain(C.vouched.withdraw);
    expect(t).toContain(C.vouched.writeNew);
    expect(t).toContain(C.vouched.clear);
    expect(t).toContain(C.vouched.stage.kept);
  });

  it("asks before marking one replaced or withdrawn, and says what shows", () => {
    const w = readable(html.vouchedWithdrawing!);
    expect(w).toContain(C.vouched.revoke.withdrawn.title);
    expect(w).toContain(C.vouched.revoke.withdrawn.yes);
    expect(w).toContain(C.vouched.revoke.approval);
    expect(w).toContain(C.vouched.revoke.no);
    const r = readable(html.vouchedReplacing!);
    expect(r).toContain(C.vouched.revoke.replaced.title);
    expect(r).toContain(C.vouched.revoke.replaced.text);
  });

  it("on the real build says it is being built, with nothing to sign", () => {
    const h = html.vouchedAbsent!;
    const t = readable(h);
    expect(t).toContain(C.notLive.title);
    expect(t).toContain(C.vouched.status.not_live);
    expect(t).not.toContain(C.sample);
    for (const label of [C.vouched.tryAgain, C.vouched.deliver]) {
      const m = new RegExp(`<button[^>]*>${label}</button>`).exec(h);
      if (m) expect(m[0]).toContain('disabled=""');
    }
    expect(t).not.toContain(C.vouched.replace);
    expect(readable(html.vouchedEmpty!)).toContain(C.vouched.empty);
    expect(readable(html.vouchedDamaged!)).toContain(C.damaged);
  });
});

describe("what the review found", () => {
  const offers = (h: string) => {
    const t = readable(h);
    return { tryAgain: t.includes(C.vouched.tryAgain), giveUp: t.includes(C.vouched.giveUp) };
  };

  it("offers trying again and giving up for every saved credential, unless Shield was just asked", () => {
    const biz = sample({ as: "business" });
    const saved = sampleRows().find((r) => r.entry.stage === "saved")!;
    const send = saved.send!;
    const view = (row: typeof saved) => render(<VouchedView rows={[row]} failure={null} model={biz} />, biz);
    // No send followed (an uncertain try given up), and one kept but never handed to Shield.
    expect(offers(view({ ...saved, send: null }))).toEqual({ tryAgain: true, giveUp: true });
    expect(offers(view({ ...saved, send: { ...send, status: "waiting", problem: null } }))).toEqual({ tryAgain: true, giveUp: true });
    expect(offers(view({ ...saved, send: { ...send, status: "failed", problem: "uncertain" } }))).toEqual({ tryAgain: true, giveUp: true });
    // Shield asked a moment ago: nothing to press until its end is known or the wait is over.
    expect(offers(view({ ...saved, send: { ...send, status: "asking", problem: null, at: Date.now() } }))).toEqual({ tryAgain: false, giveUp: false });
    expect(offers(view({ ...saved, send: { ...send, status: "asking", problem: null, at: Date.now() - WAIT_MS } }))).toEqual({ tryAgain: true, giveUp: true });
    // Nothing to send for one the network holds.
    const issued = sampleRows().find((r) => r.entry.stage === "issued")!;
    expect(offers(view(issued))).toEqual({ tryAgain: false, giveUp: false });
  });

  it("sets aside a credential the business replaced or withdrew, with nothing to keep", () => {
    const person = sample();
    const worker = sampleConversations.worker();
    for (const state of ["replaced", "withdrawn", "kept_other"] as const) {
      const h = render(<PanelView conversation={worker} model={person} data={{ askRefusal: null, held: [], arrivals: [{ ...arrivalOf(), state }], vouched: [] }} />, person);
      expect(readable(h)).toContain(C.panel.person.states[state]);
      expect(readable(h)).not.toContain(C.panel.person.keep);
    }
  });

  it("offers telling the business again only for a kept one nobody was told about", () => {
    const person = sample();
    const worker = sampleConversations.worker();
    const panel = (told: boolean) => readable(render(<PanelView conversation={worker} model={person} data={{ askRefusal: null, held: [], arrivals: [{ ...arrivalOf(), state: "kept", told }], vouched: [] }} />, person));
    expect(panel(false)).toContain(C.panel.person.tellKept);
    expect(panel(false)).toContain(C.panel.person.tellKeptNote);
    expect(panel(true)).not.toContain(C.panel.person.tellKept);
    expect(panel(true)).toContain(C.panel.person.keptLine);
  });

  it("says what is true of the part that opens a credential: sealed to the person's own key, so the business cannot open it once its list lets go", () => {
    const all = copyStrings(copy).join("\n").toLowerCase();
    expect(all).not.toContain("deleted from this account");
    expect(all).not.toContain("the business deletes");
    expect(all).not.toContain("sealed copy");
    expect(C.panel.business.stage.kept).toContain("sealed to a key their account alone holds");
    expect(C.panel.person.keepNote).toContain("sealed to a key your account alone holds");
    expect(C.privacy.items.join(" ")).toContain("nothing the business's account keeps opens it");
  });
});

describe("the sample never ships", () => {
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));

  it("no file of the app imports the sample fixture", () => {
    const importers = walk(src)
      .filter((p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(join("credentials", "sample.tsx")) && !/\.test\.tsx?$/.test(p))
      .filter((p) => /["'][^"']*credentials\/sample["']/.test(readFileSync(p, "utf-8")) || (p.includes(join("components", "credentials")) && /["']\.\/sample["']/.test(readFileSync(p, "utf-8"))));
    expect(importers).toEqual([]);
  });

  it("no page of the real build holds the sample's marks, when it has been built", () => {
    const out = fileURLToPath(new URL("../../../out/", import.meta.url));
    let files: string[] = [];
    try {
      files = walk(out).filter((p) => /\.(html|js|txt)$/.test(p));
    } catch {
      return; // not built in this run
    }
    for (const path of files) {
      const text = readFileSync(path, "utf-8");
      for (const mark of ["SAMPLE-FIXTURE-CREDENTIALS", "Weekend crew lead, spring and summer 2025.", "Tear-offs and new roofs on houses"]) expect(text.includes(mark), `${path}: ${mark}`).toBe(false);
    }
  });
});
