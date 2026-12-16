// The job offer panel and page without a browser: every word in copy.ts against the voice rules,
// each side of the panel (a business sending, a customer checking and accepting) with the reviews
// program present and absent, the line for a refused acceptance, and the source: no route holds
// the sample, the pages name no program or product, and the exported site holds none of the sample.

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type Conversation, type LocalId, PARTNER_APPS, PRODUCT_NAME, type Terms, decodeTerms } from "@kalux/core";
import { termsFor } from "../../reviews/test_support";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import { ACCEPT_WINDOW_BLOCKS, type FoundOffer, NOTE_OFFER_ACCEPTED, NOTE_OFFER_SENT } from "../../reviews/service";
import { buildBook } from "../messages/sample";
import { CANNOT_ACCEPT, MONEY, OFFERS, OFFERS_PATHS, outcomeLine, stateLine } from "./copy";
import { EMPTY_FORM_STATE, EMPTY_FOUND, type OfferFormState, type OffersModel, OffersModelProvider, acceptLine, exportShown, offerLine } from "./model";
import { ExportView, type ExportViewProps } from "./ExportPanel";
import { OfferForm } from "./OfferForm";
import { AcceptForm, JobOfferPanel, OffersPage, sentState } from "./OfferPanel";
import { termsRows } from "./TermsView";

/** Words that say paying for the work happens somewhere, as a fact about today: "paying ... happens", "payment takes place", "paid in Hewn", "Hewn pays". The same as scripts/words.test.mjs. */
const PAYS_TODAY = /\bpa(?:y|ys|id|ying|yment)\b[^.;]*\b(?:happens|takes place|is done)\b|\b(?:happens|takes place|is done|paid|pays?|payment|payroll) (?:in|through|by) Hewn\b|\bHewn pays\b/i;

const book = buildBook();
const connected = [...book.conversations.values()].find((c) => c.hello.status === "connected") as Conversation;
const waiting = [...book.conversations.values()].find((c) => c.hello.status !== "connected" && c.hello.status !== "blocked") as Conversation;
const OTHER = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
/** Another account, as one an acceptor could type for the hand-off. */
const ADDRESS = "aleo1qnr4dkkvkgfqph0vzc3y6z2eu975wnpz2925ntjccd5cfqxtyu8s7pyjh9";

const nope = async () => ({ ok: false, line: "x" });
function model(over: Partial<OffersModel> = {}): OffersModel {
  return {
    sample: false,
    live: true,
    kind: "person",
    address: null,
    connected: true,
    otherWallet: false,
    stage: "idle",
    store: { jobs: { v: 2, offered: [], received: [] }, sends: { v: 1, offers: [], accepts: [], extends: [] } },
    problem: null,
    height: 2_000_000,
    found: EMPTY_FOUND,
    checking: false,
    twice: [],
    parties: [{ name: connected.them.name, account: connected.them.address, id: connected.id }],
    retry: nope,
    giveUp: nope,
    checkSent: nope,
    find: async () => {},
    accept: nope,
    giveUpAccept: nope,
    extend: nope,
    retryExtend: nope,
    giveUpExtend: nope,
    exportHandoff: async () => ({ ok: false, choices: null, line: "x" }),
    form: EMPTY_FORM_STATE,
    prepare: async () => {},
    send: nope,
    ...over,
  };
}

const render = (node: ReactNode, m: OffersModel) => renderToStaticMarkup(<OffersModelProvider value={m}>{node}</OffersModelProvider>);
const text = (html: string) => readable(html);
const acceptBy = 28_800 * 70;
const offer = (state: FoundOffer["state"], at: LocalId = connected.id, over: Partial<FoundOffer> = {}): FoundOffer => ({
  offerId: `7${state.length}`,
  conversationId: at,
  account: OTHER,
  acceptBy,
  about: "AA",
  state,
  kind: 1,
  partner: 0,
  terms: null,
  termsBytes: null,
  extended: false,
  copies: 1,
  record: null,
  slip: null,
  ...over,
});

function copyStrings(value: unknown): string[] {
  if (typeof value === "function") {
    const f = value as (...a: unknown[]) => unknown;
    // A countdown takes an Until, not a number.
    if (value === OFFERS.sent.deadline || value === OFFERS.accept.deadline) return [f({ measured: true, words: "about 5 days" }), f({ measured: false, words: "about 7 days of 28,800 blocks" })].filter((s): s is string => typeof s === "string");
    return [f(1), f(2), f(0)].filter((s): s is string => typeof s === "string");
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.values(value).flatMap(copyStrings);
  return strings(value);
}

describe("the words", () => {
  const all = copyStrings(OFFERS);
  it("follow the voice rules: no em dash, nothing from fishing, no program or product written out", () => {
    expect(all.length).toBeGreaterThan(60);
    for (const s of all) {
      expect(s.includes(EM_DASH), s).toBe(false);
      for (const f of FISHING) expect(f.test(s.toLowerCase()), `${s} ${f}`).toBe(false);
    }
    const dir = fileURLToPath(new URL("./", import.meta.url));
    for (const f of readdirSync(dir).filter((n) => /\.tsx?$/.test(n) && !n.includes(".test."))) {
      const source = readFileSync(join(dir, f), "utf-8");
      expect(/kalux_[a-z]+_v\d/.test(source), f).toBe(false);
      expect(/\bKalux\b/.test(source), f).toBe(false);
    }
  });

  it("carry the offer screen's warning, the money line and the refused acceptance's line exactly", () => {
    // The review window is 365 days of 28,800 blocks, about 265 days at the pace measured 2026-12-08, never "a year".
    expect(OFFERS.send.warning).toBe("Accepting this lets the account review you until 365 days of 28,800 blocks after the deadline, about 265 days at today's pace, whether or not the job goes ahead.");
    expect(OFFERS.money).toBe(MONEY);
    expect(MONEY).toBe(`Accepting gives each side a private hand-off record. ${PRODUCT_NAME} moves no money. The agreement and the payment are for a partner app to make from that record; taking a hand-off to Hewn is being built.`);
    expect(CANNOT_ACCEPT).toBe("This offer can no longer be accepted; do not start work");
    expect(OFFERS.find.none).toBe("No job offer yet. Ask for one before work starts; without it you cannot review this business.");
    expect(OFFERS.accept.text).toBe("Accept it before work starts: accepting is what lets you review the job later, and the business cannot take that back.");
  });

  it("never say paying for the work happens anywhere today, and say what the hand-off's part 10 allows (slice H10)", () => {
    // What slice H10 took out: each of these says it, so each must be caught.
    const before = [
      `${PRODUCT_NAME} never moves the money for a job. Once the offer is accepted, paying for the work happens in Hewn, not here.`,
      "You accepted this job offer. Paying for the work happens in Hewn, not here.",
      "You sent a job offer. It can be accepted for 14 days. Paying for the work happens in Hewn once it is accepted, not here.",
      "You accepted the job offer. Paying for the work happens in Hewn, not here.",
      "Once an offer is accepted, the payment happens in a partner app.",
      "Once an offer is accepted, the work is paid in Hewn.",
      "Payment for the work takes place in the partner app.",
    ];
    for (const s of before) expect(PAYS_TODAY.test(s), s).toBe(true);
    // Their twins, as the pages and notes say it now, are not.
    const now = [...all, NOTE_OFFER_SENT(14), NOTE_OFFER_SENT(1), NOTE_OFFER_ACCEPTED];
    for (const s of now) expect(PAYS_TODAY.test(s), s).toBe(false);
    expect(NOTE_OFFER_SENT(14)).toBe("You sent a job offer. It can be accepted for 14 days. Accepting gives each side a private hand-off record; this app moves no money.");
    expect(NOTE_OFFER_ACCEPTED).toBe("You accepted the job offer. Accepting gives each side a private hand-off record; this app moves no money.");
    for (const note of [NOTE_OFFER_SENT(14), NOTE_OFFER_ACCEPTED]) expect(note).not.toContain(PRODUCT_NAME);
    expect(OFFERS.accept.acceptedLine).toBe(`You accepted this job offer. Accepting gives each side a private hand-off record. ${PRODUCT_NAME} moves no money.`);
    // The partner side reads "being built" wherever a page names it.
    for (const s of [MONEY, OFFERS.form.partnerHint, OFFERS.accept.partnerBeingBuilt, OFFERS.export.beingBuilt("Hewn")]) expect(s).toMatch(/is being built/);
    // Part 10's sentences, exactly as written, where their slices built them.
    expect(OFFERS.page.privacy).toBe(
      "A job offer, its terms, its deadline and its acceptance are private. The chain shows which step was taken and when (an offer made, a deadline moved later, an acceptance, an acceptance of an offer whose deadline was moved) and, for an acceptance, the last block it may land in.",
    );
    expect(OFFERS.find.lead).toMatch(/ Accept appears only when the terms you were sent match the offer\.$/);
    expect(OFFERS.accept.what).toContain(
      "Shield's proving service sees both accounts, the account you name for the hand-off, the kind, the deadline, the terms hash, the partner and the hand-off value when it proves, and can tell which review is yours. It never sees the terms or the export code.",
    );
    const ahead = "Move credits to private ahead of time. Doing it just before you send points at what you send.";
    for (const list of [OFFERS.form.what, OFFERS.accept.what, OFFERS.extend.lines]) expect(list).toContain(ahead);
    expect(OFFERS.form.final).toBe(`Once sent, an offer cannot be withdrawn or shortened on chain. You can move its deadline later. This app stops showing Accept while your business does not hold its name, or while the partner app the offer names is not on ${PRODUCT_NAME}'s list.`);
    // What part 10 says the pages may not say.
    for (const s of all) {
      expect(s, s).not.toMatch(/endorse|checked by|vouch(es)? for the partner/i);
      expect(s, s).not.toMatch(/sees only one record|only (?:this|one) record/i);
      expect(s, s).not.toMatch(/cannot be guessed/i);
      expect(s, s).not.toMatch(/hides? (?:this|your) [^.]*account|cannot be closed/i);
    }
  });

  it("never say a partner app takes a hand-off today: a line that has an account take one to the partner app says it is being built (slice H10)", () => {
    // A line that says what happens in the partner app, as the acceptor's export panel does when another account holds the hand-off.
    const TAKES = /\btakes it to the partner app\b|\bin the partner app\b|\bpartner app (?:takes|reads)\b/i;
    const live = (s: string) => TAKES.test(s) && !/is being built/.test(s);
    // What H9 drew, and its twin as the page says it now.
    expect(live("You named another account for the hand-off. That account takes it to the partner app, where the business gives it the terms; nothing is exported here.")).toBe(true);
    expect(live(OFFERS.export.otherOnward)).toBe(false);
    expect(TAKES.test(OFFERS.export.otherOnward)).toBe(true);
    expect(OFFERS.export.otherOnward).toBe(
      "You named another account for the hand-off. That account holds it, not this one, and the business would give it the terms in the partner app; nothing is exported here. Taking a hand-off to a partner app is being built.",
    );
    for (const s of all) expect(live(s), s).toBe(false);
  });

  it("a refused acceptance says not to start work; a refused offer does not", () => {
    expect(outcomeLine("rejected", "accept")).toBe(CANNOT_ACCEPT);
    expect(acceptLine({ ok: true, offerId: "1", outcome: { kind: "not_sent", problem: "rejected", detail: "rejected" } })).toEqual({ ok: false, line: CANNOT_ACCEPT });
    expect(acceptLine({ ok: false, reason: "past_accept_by" })).toEqual({ ok: false, line: CANNOT_ACCEPT });
    expect(stateLine("past_accept_by")).toBe(CANNOT_ACCEPT);
    expect(offerLine({ ok: true, ref: connected.id, stage: "offer", outcome: { kind: "not_sent", problem: "rejected", detail: "rejected" } }).line).not.toBe(CANNOT_ACCEPT);
    // An offer whose words did not go says so first: the offer itself was never asked for.
    expect(offerLine({ ok: true, ref: connected.id, stage: "message", outcome: { kind: "not_sent", problem: "declined", detail: "declined" } }).line).toBe(`${OFFERS.outcome.wordsFirst} ${OFFERS.outcome.declined}`);
    expect(offerLine({ ok: true, ref: connected.id, stage: "offer", outcome: { kind: "not_sent", problem: "declined", detail: "declined" } }).line).toBe(OFFERS.outcome.declined);
    expect(acceptLine({ ok: true, offerId: "1", outcome: { kind: "not_sent", problem: "declined", detail: "declined" } }).line).toBe(OFFERS.outcome.declined);
  });
});

describe("the panel, a business", () => {
  it("a connected conversation: Make an offer, and the form stays closed until it is opened", () => {
    const html = render(<JobOfferPanel conversation={connected} />, model({ kind: "business" }));
    const t = text(html);
    expect(t).toContain(OFFERS.form.open);
    expect(t).not.toContain(OFFERS.form.earlier);
    expect(html).not.toContain("<form");
    expect(html).toMatch(new RegExp(`href="${OFFERS_PATHS.home.replace(/\/$/, "")}/?"`));
  });

  it("with an earlier offer here, says a new offer does not cancel it", () => {
    const base = { conversationId: connected.id, customer: OTHER, nonce: "AQ", about: "AQ", days: 14, acceptBy, job: null, accepted: false, at: 1, ref: "0".repeat(31) + "1" };
    const t = text(render(<JobOfferPanel conversation={connected} />, model({ kind: "business", store: { jobs: { v: 2, offered: [base] as never[], received: [] }, sends: { v: 1, offers: [], accepts: [], extends: [] } } })));
    expect(t).toContain(OFFERS.form.earlier);
    expect(OFFERS.form.earlier).toBe("A new offer does not cancel an earlier one. The earlier offer can still be accepted until its deadline, and a changed app on the other side could accept both.");
    expect(t).toContain(OFFERS.form.open);
  });

  it("the customer's side of the same conversation finds and checks offers, and makes none", () => {
    const t = text(render(<JobOfferPanel conversation={connected} />, model({ kind: "person" })));
    expect(t).not.toContain(OFFERS.form.open);
    expect(t).toContain(OFFERS.find.button);
  });

  it("with the program absent: being built, and Make an offer still opens the form, which stops before Shield", () => {
    const html = render(<JobOfferPanel conversation={connected} />, model({ kind: "business", live: false }));
    expect(text(html)).toContain(OFFERS.beingBuilt);
    expect(text(html)).toContain(OFFERS.form.open);
  });

  it("in a conversation not connected yet: no offer can be made", () => {
    const html = render(<JobOfferPanel conversation={waiting} />, model({ kind: "business" }));
    expect(text(html)).toContain(OFFERS.panel.notConnected);
    expect(text(html)).not.toContain(OFFERS.form.open);
    expect(html).not.toContain("<form");
  });

  it("shows its offers here with their states, and Try again only where a try failed", () => {
    const base = { conversationId: connected.id, customer: OTHER, nonce: "AQ", about: "AQ", days: 14 as const, acceptBy, job: null, accepted: false, at: 1 };
    const offered = [
      { ...base, ref: "0".repeat(31) + "1", job: "5", accepted: true },
      { ...base, ref: "0".repeat(31) + "2" },
      { ...base, ref: "0".repeat(31) + "3" },
    ] as never[];
    const sends = [{ ref: "0".repeat(31) + "3", status: "failed", problem: "declined", mayHaveLanded: false, lastTry: null, txIds: [] }] as never[];
    const html = render(<JobOfferPanel conversation={connected} />, model({ kind: "business", store: { jobs: { v: 2, offered, received: [] }, sends: { v: 1, offers: sends, accepts: [], extends: [] } } }));
    const t = text(html);
    for (const s of [OFFERS.sent.states.accepted, OFFERS.sent.states.sent, OFFERS.sent.states.failed, OFFERS.outcome.declined, OFFERS.sent.retry, OFFERS.sent.check]) expect(t).toContain(s);
    expect(t.split(OFFERS.sent.retry).length - 1).toBe(1);
    expect(sentState(offered[0]!, null)).toBe("accepted");
    expect(sentState(offered[1]!, { status: "failed", mayHaveLanded: true } as never)).toBe("uncertain");
  });
});

describe("the offer form (H7)", () => {
  const listed = (status: "active" | "retired" | "never_added"): OfferFormState => ({ reading: false, partners: PARTNER_APPS.map((p) => ({ ...p, status })), theirKind: "person", line: null });
  const form = (m: OffersModel, earlier = false) => render(<OfferForm conversation={connected} model={m} earlier={earlier} onSent={() => {}} onClose={() => {}} />, m);
  /** Whether the form's send button carries the disabled attribute (its class names a disabled: style either way). */
  const submit = (html: string) => (/\sdisabled=""/.test(html.match(/<button[^>]*type="submit"[^>]*>/)?.[0] ?? "") ? "disabled" : "enabled");

  it("a person's account: a job or customer work, the job's fields, the days, the partners active on chain and No partner app, then send", () => {
    const html = form(model({ kind: "business", form: listed("active") }));
    const t = text(html);
    for (const w of [OFFERS.form.kinds[1].label, OFFERS.form.kinds[2].label, OFFERS.form.employmentType, OFFERS.form.rate, OFFERS.form.startDate, OFFERS.form.hoursLegend, OFFERS.form.workDaysLegend, OFFERS.form.letter, OFFERS.form.daysLabel, OFFERS.form.noPartner, ...PARTNER_APPS.map((p) => p.name), OFFERS.send.warning, OFFERS.form.approvals, OFFERS.form.money, OFFERS.form.final, ...OFFERS.form.what]) expect(t).toContain(w);
    expect(t).not.toContain(OFFERS.form.kinds[3].label);
    expect(html).toContain('value="14"');
    expect(submit(html)).toBe("enabled");
    expect(t).not.toContain(OFFERS.form.earlier);
  });

  it("a partner retired or never added is not offered; No partner app always is", () => {
    for (const status of ["retired", "never_added"] as const) {
      const t = text(form(model({ kind: "business", form: listed(status) })));
      for (const p of PARTNER_APPS) expect(t).not.toContain(p.name);
      expect(t).toContain(OFFERS.form.noPartner);
    }
  });

  it("a business's account: business to business only, with its fields", () => {
    const t = text(form(model({ kind: "business", form: { ...listed("active"), theirKind: "business" } })));
    for (const w of [OFFERS.form.kindBusiness, OFFERS.form.relationship, OFFERS.form.provider, OFFERS.form.scope, OFFERS.form.netDays]) expect(t).toContain(w);
    expect(t).not.toContain(OFFERS.form.employmentType);
  });

  it("says a new offer does not cancel an earlier one when there is one", () => {
    expect(text(form(model({ kind: "business", form: listed("active") }), true))).toContain(OFFERS.form.earlier);
  });

  it("cannot send while the programs are absent, while the list is unread, or while Shield is not connected; each beside the form that can", () => {
    const off: [string, Partial<OffersModel>][] = [
      ["programs absent", { live: false, form: { ...EMPTY_FORM_STATE, line: OFFERS.form.partnersNotLive } }],
      ["list being read", { form: { ...EMPTY_FORM_STATE, reading: true } }],
      ["list not read", { form: { ...EMPTY_FORM_STATE, line: OFFERS.form.partnersUnread } }],
      ["Shield not connected", { connected: false, form: listed("active") }],
    ];
    for (const [why, over] of off) expect([why, submit(form(model({ kind: "business", ...over })))]).toEqual([why, "disabled"]);
    expect(text(form(model({ kind: "business", live: false, form: { ...EMPTY_FORM_STATE, line: OFFERS.form.partnersNotLive } })))).toContain(OFFERS.notLiveSend);
    expect(submit(form(model({ kind: "business", form: listed("active") })))).toBe("enabled");
  });
});

describe("the time to accept (C1)", () => {
  it("ends 1,200 blocks before the deadline, about 45 minutes at the measured pace, and the pages say so", () => {
    expect(ACCEPT_WINDOW_BLOCKS).toBe(1_200);
    expect(OFFERS.accept.what).toContain("You can accept until about 45 minutes (1,200 blocks) before the deadline. After that this app does not send an acceptance.");
    expect(OFFERS.accept.what).toContain("Public: the last block your acceptance can be added in, about 45 minutes (1,200 blocks) from now. Never the offer's deadline, not your account, not the business.");
    expect(OFFERS.form.daysHint).toMatch(/accepted until about 45 minutes \(1,200 blocks\) before it\. /);
    expect(OFFERS.sent.closing).toBe("About 45 minutes (1,200 blocks) or less to the deadline. An acceptance already sent can still arrive until then.");
    // Never "about an hour": at the measured pace 1,200 blocks is 43.6 minutes, said as about 45 (rounded to 5 minutes).
    for (const line of [...OFFERS.accept.what, OFFERS.form.daysHint, OFFERS.sent.closing]) expect(line).not.toMatch(/an hour/);
  });

  it("a business's sent offer in its last stretch: an acceptance can still arrive, so the deadline is not called passed", () => {
    const base = { conversationId: connected.id, customer: OTHER, nonce: "AQ", about: "AQ", days: 14 as const, acceptBy, job: null, accepted: false, at: 1, ref: "0".repeat(31) + "2" };
    const at = (height: number) => text(render(<JobOfferPanel conversation={connected} />, model({ kind: "business", height, store: { jobs: { v: 2, offered: [base] as never[], received: [] }, sends: { v: 1, offers: [], accepts: [], extends: [] } } })));
    for (const h of [acceptBy - 500, acceptBy - ACCEPT_WINDOW_BLOCKS, acceptBy]) {
      expect(at(h)).toContain(OFFERS.sent.closing);
      expect(at(h)).not.toContain(OFFERS.sent.deadlinePassed);
      expect(at(h)).not.toContain("left to accept");
    }
    expect(at(acceptBy + 1)).toContain(OFFERS.sent.deadlinePassed);
    expect(at(acceptBy + 1)).not.toContain(OFFERS.sent.closing);
    // Before the last stretch the row counts the time left to accept here (until ACCEPT_WINDOW_BLOCKS before the deadline).
    expect(at(acceptBy - 1_300)).toContain("left to accept");
    expect(at(acceptBy - 1_300)).not.toContain(OFFERS.sent.closing);
    expect(at(acceptBy - 2 * 28_800)).toContain("left to accept");
  });
});

describe("the panel, a customer", () => {
  it("with no offer: says to ask for one, and offers to check", () => {
    const t = text(render(<JobOfferPanel conversation={connected} />, model()));
    expect(t).toContain(OFFERS.find.none);
    expect(t).toContain(OFFERS.find.lead);
    expect(t).not.toContain(MONEY);
    expect(t).toContain(OFFERS.find.button);
  });

  it("an open offer: the acceptance text, what is sent, Accept", () => {
    const html = render(<JobOfferPanel conversation={connected} />, model({ found: { ...EMPTY_FOUND, offers: [offer("open")] } }));
    const t = text(html);
    expect(t).toContain(OFFERS.accept.text);
    expect(t).toContain(OFFERS.accept.button);
    expect(t).toContain(MONEY);
    for (const w of OFFERS.accept.what) expect(t).toContain(w);
    expect(t).not.toContain(OFFERS.find.none);
  });

  it("an open offer whose last acceptance was declined in Shield: why, under the row, and Accept again; never 'on its way'", () => {
    const o = offer("open");
    const kept = { offerId: o.offerId, conversationId: connected.id, from: OTHER, about: "AA", acceptBy, status: "failed" as const, problem: "declined" as const, mayHaveLanded: false, lastTry: null, landBy: 2_001_200, txIds: [], copy: "1group", slip: null, onward: connected.them.address ?? OTHER, kind: 1 as const, partner: 0, terms: "AQ" };
    const t = text(render(<JobOfferPanel conversation={connected} />, model({ found: { ...EMPTY_FOUND, offers: [o] }, store: { jobs: { v: 2, offered: [], received: [] }, sends: { v: 1, offers: [], accepts: [kept], extends: [] } } })));
    expect(t).toContain(OFFERS.outcome.declined);
    expect(t).toContain(OFFERS.accept.button);
    expect(t).not.toContain(OFFERS.accept.lines.accepting);
  });

  it("an offer in its last stretch (1,200 blocks), which this app no longer accepts, is not called past its deadline", () => {
    const t = text(render(<JobOfferPanel conversation={connected} />, model({ height: acceptBy - 500, found: { ...EMPTY_FOUND, offers: [offer("past_accept_by")] } })));
    expect(t).toContain(OFFERS.accept.states.past_accept_by);
    expect(t).toContain(CANNOT_ACCEPT);
    expect(t.toLowerCase()).not.toContain("deadline passed");
    expect(t).not.toContain(OFFERS.accept.button);
  });

  it.each(["past_accept_by", "not_this_business", "person_account", "bad_offer", "second_copy", "unknown_kind", "kind_mismatch", "partner_gone", "partner_unlisted", "partner_unknown", "no_terms", "accepting", "unchecked"] as const)("a %s offer: its own words, with no Accept", (state) => {
    const t = text(render(<JobOfferPanel conversation={connected} />, model({ found: { ...EMPTY_FOUND, offers: [offer(state)] } })));
    expect(t).toContain(OFFERS.accept.lines[state]);
    expect(t).not.toContain(OFFERS.accept.button);
  });

  it("offers of another conversation are not shown here; an accepted job is", () => {
    const other = (Object.keys(Object.fromEntries(book.conversations)).find((k) => k !== connected.id) ?? "") as LocalId;
    const received = [{ job: "9", conversationId: connected.id, business: OTHER, about: "AA", acceptBy, stage: "accepted" as const, kind: null, partner: null, terms: null, slip: null, onward: null, handoff: null, at: 1 }];
    const t = text(render(<JobOfferPanel conversation={connected} />, model({ found: { ...EMPTY_FOUND, offers: [offer("open", other)] }, store: { jobs: { v: 2, offered: [], received }, sends: { v: 1, offers: [], accepts: [], extends: [] } } })));
    expect(t).not.toContain(OFFERS.accept.button);
    expect(t).toContain(OFFERS.accept.acceptedLine);
  });
});

describe("the page", () => {
  it("a customer: received offers with links to their conversations; a business: offers sent", () => {
    const html = render(<OffersPage />, model({ found: { ...EMPTY_FOUND, offers: [offer("open")], ignored: 2 } }));
    const t = text(html);
    expect(t).toContain(OFFERS.page.receivedTitle);
    expect(t).toContain(OFFERS.find.ignored(2));
    expect(html).toMatch(new RegExp(`href="/messages/thread/?#id=${connected.id}"`));
    expect(spoken(html).every((s) => !s.includes(EM_DASH))).toBe(true);
    for (const w of [OFFERS.page.lead, OFFERS.page.privacy, MONEY]) expect(t).toContain(w);
    const biz = text(render(<OffersPage />, model({ kind: "business" })));
    for (const w of [OFFERS.page.privacy, MONEY]) expect(biz).toContain(w);
    expect(biz).toContain(OFFERS.page.sentTitle);
    expect(biz).toContain(OFFERS.page.noneSent);
  });

  it("is a route of the app, and nav is left to its own slice", () => {
    const appRoot = fileURLToPath(new URL("../../", import.meta.url));
    expect(existsSync(join(appRoot, "app/(app)/offers/page.tsx"))).toBe(true);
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

  it("no file of the app imports it but its own test", () => {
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
    expect(exported.some((p) => p.includes(join("offers", "index.html")) || p.endsWith(join("offers.html")))).toBe(true);
    for (const path of exported) {
      const t = readFileSync(path, "utf8");
      for (const mark of ["SAMPLE-FIXTURE-OFFERS", "Sample: nothing was sent."]) expect(t.includes(mark), `${path}: ${mark}`).toBe(false);
    }
  });
});

describe("receiving (H8)", () => {
  const read = (kind: 1 | 2 | 3, seed = 1): Terms => {
    const r = decodeTerms(termsFor(kind, seed));
    if (!r.ok) throw new Error(r.reason);
    return r.value;
  };
  const open = (over: Partial<FoundOffer> = {}) => offer("open", connected.id, { terms: read(1), partner: 1, ...over });
  const panel = (m: OffersModel, c: Conversation = connected) => render(<JobOfferPanel conversation={c} />, m);

  it("every failed check has words of its own, and the second copy's and the partner's read exactly as part 5 and part 9 write them", () => {
    const lines = Object.values(OFFERS.accept.lines);
    expect(new Set(lines).size).toBe(lines.length);
    expect(OFFERS.accept.lines.second_copy).toBe("A second copy of an offer you already accepted. Nothing new was accepted. For a new job, ask the business for a new offer.");
    expect(OFFERS.accept.lines.partner_gone).toBe(`The partner app this offer names is no longer on ${PRODUCT_NAME}'s list. Ask for a new offer.`);
    expect(OFFERS.accept.lines.partner_unlisted).toBe(`This offer names a partner app that is not on ${PRODUCT_NAME}'s list.`);
    expect(OFFERS.accept.lines.partner_unknown).toBe(`This offer names a partner app this version of ${PRODUCT_NAME} does not know.`);
    expect(OFFERS.accept.wordsOnly).toBe("The words of an offer arrived; the offer itself has not");
    expect(OFFERS.sent.twice).toBe("This offer reached the chain twice. One acceptance is enough; a changed app on the other side could accept both.");
    expect(OFFERS.accept.onward.confirm).toBe("This cannot be changed. If the address is wrong the hand-off is lost; only a new offer replaces it.");
    expect(OFFERS.sent.otherOnward(OTHER)).toBe(`The other side named another account for the partner app: ${OTHER}. ${PRODUCT_NAME} cannot tell whose it is. Confirm it in the conversation before you sign anything there.`);
  });

  it("an open offer: the kind in words, every term, the line that the form's fields govern, the letter, the deadline, the partner, the onward choice and Accept", () => {
    const t = text(panel(model({ found: { ...EMPTY_FOUND, offers: [open()] } })));
    for (const w of [OFFERS.accept.kinds[1], OFFERS.accept.termsTitle, OFFERS.accept.governs, "Welcome to the crew.", OFFERS.accept.deadlineTitle, PARTNER_APPS[0]!.name, PARTNER_APPS[0]!.line, OFFERS.accept.partnerBeingBuilt, OFFERS.accept.onward.legend, OFFERS.accept.onward.mineLine, OFFERS.accept.onward.otherLine, OFFERS.accept.button])
      expect(t).toContain(w);
    for (const [label, words] of termsRows(read(1))) {
      expect(t).toContain(label);
      expect(t).toContain(words);
    }
    expect(t).not.toContain(OFFERS.accept.noPartner);
    expect(t).not.toContain(OFFERS.accept.extended);
  });

  it("an open offer with no partner app does not ask for the onward account; one extended says the deadline moved", () => {
    const t = text(panel(model({ found: { ...EMPTY_FOUND, offers: [open({ partner: 0, extended: true })] } })));
    expect(t).toContain(OFFERS.accept.noPartner);
    expect(t).toContain(OFFERS.accept.extended);
    expect(t).not.toContain(OFFERS.accept.onward.legend);
    expect(t).toContain(OFFERS.accept.button);
  });

  it("customer work and business to business are named as such above their terms", () => {
    expect(text(panel(model({ found: { ...EMPTY_FOUND, offers: [open({ kind: 2, terms: read(2) })] } })))).toContain(OFFERS.accept.kinds[2]);
    expect(text(panel(model({ found: { ...EMPTY_FOUND, offers: [open({ kind: 3, terms: read(3) })] } })))).toContain(OFFERS.accept.kinds[3]);
  });

  it("a typed onward address is shown again in full before signing, with the warning; this account's choice goes straight to Accept", () => {
    const m = model();
    const o = open();
    const confirm = text(render(<AcceptForm offer={o} model={m} onDone={() => {}} start={{ choice: "other", typed: ADDRESS, confirming: ADDRESS }} />, m));
    for (const w of [OFFERS.accept.onward.confirmTitle, ADDRESS, OFFERS.accept.onward.confirm, OFFERS.accept.onward.confirmButton, OFFERS.accept.onward.change]) expect(confirm).toContain(w);
    expect(confirm).not.toContain(OFFERS.accept.button);
    const typing = text(render(<AcceptForm offer={o} model={m} onDone={() => {}} start={{ choice: "other", typed: ADDRESS, confirming: null }} />, m));
    expect(typing).toContain(OFFERS.accept.onward.address);
    expect(typing).toContain(OFFERS.accept.button);
    expect(typing).not.toContain(OFFERS.accept.onward.confirm);
  });

  it("words without an offer: shown with no terms and no Accept", () => {
    const t = text(panel(model({ found: { ...EMPTY_FOUND, offers: [], words: [{ conversationId: connected.id, messageId: "m1" }] } })));
    expect(t).toContain(OFFERS.accept.wordsOnly);
    expect(t).not.toContain(OFFERS.accept.button);
    expect(t).not.toContain(OFFERS.accept.termsTitle);
  });

  it("a business in a conversation with another business sees the offers made to it too; with a person, it does not", () => {
    const as = (kind: "business" | "person") =>
      ({ ...connected, messages: connected.messages.map((m) => (m.message.kind === "hello" && !m.mine ? { ...m, message: { ...m.message, body: { ...(m.message.body as object), accountKind: kind } } } : m)) }) as Conversation;
    const asBusiness = model({ kind: "business", found: { ...EMPTY_FOUND, offers: [open({ kind: 3, terms: read(3) })] } });
    const t = text(panel(asBusiness, as("business")));
    expect(t).toContain(OFFERS.page.receivedBusinessTitle);
    expect(t).toContain(OFFERS.accept.kinds[3]);
    expect(text(panel(asBusiness, as("person")))).not.toContain(OFFERS.page.receivedBusinessTitle);
  });

  describe("the business's offers", () => {
    const base = { conversationId: connected.id, customer: OTHER, nonce: "AQ", about: "AQ", kind: 1, partner: 1, terms: "AQ", days: 14 as const, acceptBy, earlier: [], offerId: "5", job: null, accepted: false, onward: null, handoff: null, at: 1, ref: ("0".repeat(31) + "7") as LocalId };
    const biz = (offered: unknown[], over: Partial<OffersModel> = {}, extend: unknown[] = []) =>
      text(panel(model({ kind: "business", store: { jobs: { v: 2, offered: offered as never[], received: [] }, sends: { v: 1, offers: [], accepts: [], extends: extend as never[] } }, ...over })));

    it("on chain and not accepted: Extend; accepted: no Extend", () => {
      expect(biz([base])).toContain(OFFERS.extend.open);
      expect(biz([{ ...base, accepted: true, job: "9", onward: OTHER, handoff: "1" }])).not.toContain(OFFERS.extend.open);
    });

    it("reached the chain twice: the warning; once: none", () => {
      expect(biz([base], { twice: [base.ref] })).toContain(OFFERS.sent.twice);
      expect(biz([base])).not.toContain(OFFERS.sent.twice);
    });

    it("accepted with another onward account: the notice with that account; with the account the offer went to: none", () => {
      expect(biz([{ ...base, accepted: true, job: "9", onward: ADDRESS, handoff: "1" }])).toContain(OFFERS.sent.otherOnward(ADDRESS));
      expect(biz([{ ...base, accepted: true, job: "9", onward: OTHER, handoff: "1" }])).not.toContain(OFFERS.sent.otherOnward(OTHER));
    });

    it("an extension that did not go: why, Try again and Forget, and no second Extend", () => {
      const t = biz([base], {}, [{ ref: base.ref, acceptBy: acceptBy + 28_800, status: "failed", problem: "declined", mayHaveLanded: false, lastTry: null, txIds: [] }]);
      for (const w of [OFFERS.extend.states.failed, OFFERS.outcome.declined, OFFERS.extend.retry, OFFERS.extend.giveUp]) expect(t).toContain(w);
      expect(t).not.toContain(OFFERS.extend.button);
    });
  });
});

describe("the onward account typed in the accept form (the review of slice H8)", () => {
  it("a typo, the zero address and the business's own account are each refused with their own words before the confirm step; a good address goes on to it", async () => {
    const { onwardProblem } = await import("./OfferPanel");
    const { ZERO_ADDRESS } = await import("@kalux/chain");
    const last = ADDRESS.at(-1)!;
    const typo = ADDRESS.slice(0, -1) + (last === "q" ? "p" : "q");
    expect(onwardProblem(typo, OTHER)).toBe(OFFERS.accept.onward.bad);
    expect(onwardProblem("aleo1", OTHER)).toBe(OFFERS.accept.onward.bad);
    expect(onwardProblem(ZERO_ADDRESS, OTHER)).toBe(OFFERS.accept.onward.zero);
    expect(onwardProblem(OTHER, OTHER)).toBe(OFFERS.accept.onward.business);
    expect(onwardProblem(ADDRESS, OTHER)).toBeNull();
    const words = [OFFERS.accept.onward.bad, OFFERS.accept.onward.zero, OFFERS.accept.onward.business];
    expect(new Set(words).size).toBe(3);
  });
});

describe("the export (H9)", () => {
  const base = { conversationId: connected.id, customer: OTHER, nonce: "AQ", about: "AQ", kind: 1, partner: 1, terms: "AQ", days: 14 as const, acceptBy, earlier: [], offerId: "5", job: "9", accepted: true, onward: OTHER, handoff: "1", at: 1, ref: ("0".repeat(31) + "8") as LocalId };
  const biz = (offered: unknown[]) =>
    text(render(<JobOfferPanel conversation={connected} />, model({ kind: "business", store: { jobs: { v: 2, offered: offered as never[], received: [] }, sends: { v: 1, offers: [], accepts: [], extends: [] } } })));
  const received = (over: object) => [{ job: "9", conversationId: connected.id, business: OTHER, about: "AA", acceptBy, stage: "accepted" as const, kind: 1, partner: 1, terms: null, slip: null, onward: null, handoff: "1", at: 1, ...over }];
  const customer = (over: object, address: string | null = ADDRESS) =>
    text(render(<JobOfferPanel conversation={connected} />, model({ address, store: { jobs: { v: 2, offered: [], received: received(over) as never[] }, sends: { v: 1, offers: [], accepts: [], extends: [] } } })));
  const view = (props: Partial<ExportViewProps>) =>
    renderToStaticMarkup(<ExportView partner={1} customer={OTHER} shown={null} busy={false} disabled={false} onExport={() => {}} onClose={() => {}} {...props} />);

  it("the business: Export once the offer is accepted and names a partner app; not before, and only words when it names none", () => {
    const t = biz([base]);
    expect(t).toContain(OFFERS.export.button);
    expect(t).toContain(OFFERS.export.lead(PARTNER_APPS[0]!.name));
    expect(t).toContain(OFFERS.export.beingBuilt(PARTNER_APPS[0]!.name));
    expect(biz([{ ...base, accepted: false, job: null, onward: null, handoff: null }])).not.toContain(OFFERS.export.button);
    const none = biz([{ ...base, partner: 0 }]);
    expect(none).not.toContain(OFFERS.export.button);
    expect(none).toContain(OFFERS.export.noPartner);
  });

  it("the acceptor: Export when the hand-off went to this account; words, not Export, when it went to another or the offer names no partner app", () => {
    expect(customer({})).toContain(OFFERS.export.button);
    expect(customer({ onward: ADDRESS })).toContain(OFFERS.export.button);
    const other = customer({ onward: OTHER });
    expect(other).not.toContain(OFFERS.export.button);
    expect(other).toContain(OFFERS.export.otherOnward);
    const none = customer({ partner: 0 });
    expect(none).not.toContain(OFFERS.export.button);
    expect(none).toContain(OFFERS.export.noPartner);
    // A job kept from its ticket alone knows neither: Export is offered, and the records say the rest.
    expect(customer({ kind: null, partner: null, handoff: null })).toContain(OFFERS.export.button);
  });

  it("two JobAccepted with one offer id: the warning, word for word, before anything is sealed, and a choice of each hand-off", () => {
    const html = view({ shown: { ok: false, choices: [{ handoff: "1", onward: OTHER }, { handoff: "2", onward: ADDRESS }], line: null } });
    const t = text(html);
    expect(t).toContain("This offer was sent twice and accepted twice. One agreement is enough; a second is your choice.");
    expect(OFFERS.export.twice).toBe("This offer was sent twice and accepted twice. One agreement is enough; a second is your choice.");
    expect(t).toContain(OFFERS.export.choiceMine(1));
    expect(t).toContain(OFFERS.export.choiceOther(2, ADDRESS));
    expect(t.split(OFFERS.export.exportThis).length - 1).toBe(2);
    expect(t).not.toContain(OFFERS.export.codeTitle);
    // Its twin, one hand-off: no warning, and the plain Export.
    const one = text(view({}));
    expect(one).not.toContain(OFFERS.export.twice);
    expect(one).toContain(OFFERS.export.button);
  });

  it("an export made: the code once, grouped; the file to save and its text; the partner named in words, never linked; a refusal in its own words", async () => {
    const { sealHandoffExport, handoffExportText, showHandoffCode } = await import("@kalux/crypto");
    const words = new Uint8Array(termsFor(1));
    const { file, code } = await sealHandoffExport(123n, words);
    const made = { ok: true as const, file, text: handoffExportText(file), code, partner: 1, twice: false };
    const html = view({ shown: made });
    const t = text(html);
    expect(t).toContain(showHandoffCode(code));
    expect(showHandoffCode(code)).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    for (const w of [OFFERS.export.codeOnce, OFFERS.export.save, OFFERS.export.copy, OFFERS.export.keepApart, OFFERS.export.lost, OFFERS.export.close, OFFERS.export.beingBuilt(PARTNER_APPS[0]!.name)]) expect(t).toContain(w);
    expect(html).toContain(made.text);
    expect(html.includes("<a")).toBe(false);
    expect(t).not.toContain(OFFERS.export.twice);
    // The same, made from an offer accepted twice: the warning stays with the code.
    expect(text(view({ shown: { ...made, twice: true } }))).toContain(OFFERS.export.twice);
    // A refusal: its words, and no code.
    const refused = text(view({ shown: { ok: false, choices: null, line: OFFERS.export.refusal.no_words } }));
    expect(refused).toContain(OFFERS.export.refusal.no_words);
    expect(refused).not.toContain(OFFERS.export.codeTitle);
  }, 30_000);

  it("every refusal of the service has words of its own", () => {
    const lines = Object.values(OFFERS.export.refusal);
    expect(new Set(lines).size).toBe(lines.length);
    expect(exportShown({ ok: false, reason: "no_record" })).toEqual({ ok: false, choices: null, line: OFFERS.export.refusal.no_record });
    expect(exportShown({ ok: false, reason: "accepted_twice", choices: [{ handoff: "1", onward: null }] })).toEqual({ ok: false, choices: [{ handoff: "1", onward: null }], line: null });
  });
});
