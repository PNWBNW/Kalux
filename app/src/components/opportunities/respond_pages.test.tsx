import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { scriptedExplorer } from "../../account/test_support";
import { ALL, boardLive } from "../../opportunities/board";
import { respondLive } from "../../opportunities/respond";
import { linkProblems } from "../address/test_support";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import { Board, RespondArea, SentBody, whichKey, whichOf } from "./BoardPages";
import type { Row } from "./model";
import * as copy from "./respond_copy";
import { type RespondModel, RespondModelProvider } from "./respond_model";
import { type BoardSampleQuery, SAMPLE_BOARD, sampleRespondModel } from "./sample_responses";

// The board, an opportunity opened on it with Respond, and "Your responses" without a browser:
// every word in respond_copy.ts, and each part filled from the sample fixture, with the programs
// absent (as on the real build today), the letters program alone absent, Shield not connected, and
// all present.

const R = copy.RESPOND;
const { explorer } = scriptedExplorer();
const realChain = { explorer };

const render = (node: ReactNode, model: RespondModel) => renderToStaticMarkup(<RespondModelProvider value={model}>{node}</RespondModelProvider>);
const sample = (over: Partial<BoardSampleQuery> = {}) => sampleRespondModel({ as: "business", absent: false, stage: "idle", ...over });
/** The model as the real build has it today: no program in the table, nothing sample about it. */
const real = (): RespondModel => ({ ...sample({ absent: true, empty: true }), sample: false, live: boardLive(realChain), canRespond: respondLive(realChain), connected: false });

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
  const open = SAMPLE_BOARD.open.row;
  const onItsWay = SAMPLE_BOARD.onItsWay.row;
  const responded = SAMPLE_BOARD.responded.row;
  const closed = SAMPLE_BOARD.closed.row;
  const area = (model: RespondModel, row: Row, id = SAMPLE_BOARD.open.id) => render(<RespondArea model={model} row={row} id={id} />, model);
  const lettersAbsent = sample({ lettersAbsent: true });
  const noWallet = sample({ connected: false });
  const worker = sample({ as: "worker" });
  const own = { ...business, me: { ...business.me!, address: SAMPLE_BOARD.open.row.chain.key.poster } };
  Object.assign(html, {
    board: render(<Board />, business),
    boardEmpty: render(<Board />, sample({ empty: true })),
    boardAbsent: render(<Board />, real()),
    form: area(business, open),
    formLettersAbsent: area(lettersAbsent, open),
    formNoWallet: area(noWallet, open),
    formAbsent: area(real(), open),
    formWorker: area(worker, open),
    formOwn: area(own, open),
    formOnItsWay: area(business, onItsWay, SAMPLE_BOARD.onItsWay.id),
    formResponded: area(business, responded, SAMPLE_BOARD.responded.id),
    formClosed: area(business, closed, SAMPLE_BOARD.closed.id),
    formNoName: area({ ...business, me: null }, open),
    opened: render(<Board initialOpen={SAMPLE_BOARD.open} />, business),
    openedClosed: render(<Board initialOpen={SAMPLE_BOARD.closed} />, business),
    sent: render(<SentBody />, business),
    sentEmpty: render(<SentBody />, sample({ empty: true })),
    sentWorker: render(<SentBody />, worker),
    sentAbsent: render(<SentBody />, real()),
  });
}, 60_000);

describe("the board and responding: words", () => {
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

  it("claims no protection that is not built (rule K-04), and never says verified or confirmed", () => {
    for (const bad of ["end-to-end", "anonymous", "untraceable", "guarantee", "100%", "verified", "confirmed", "live now", "now live", "launched", "our server", "we store", "in the cloud", "nobody can see", "nobody else", "respond now"]) {
      expect(everything.includes(bad), bad).toBe(false);
    }
    for (const m of everything.matchAll(/\b(is|are) live\b/g)) expect(everything.slice(Math.max(0, m.index - 60), m.index), m[0]).toMatch(/\b(when|once|until)\b/);
  });

  it("before signing, says what is public, that a response is signed and cannot be denied, what Shield's proving service learns, and that the fee is private", () => {
    const before = R.before.items.join(" ");
    expect(before).toContain("its business name and the account that posted it are public");
    expect(before).toContain("cannot be denied");
    expect(before).toContain("Shield's proving service sees which account sends it");
    expect(before).toContain("The fee is paid from a private record");
    expect(R.fee.text).toContain("never falls back to one");
    expect(R.fee.none).toContain("Move some credits into a private record in Shield");
    expect(R.refusal.no_private_fee).toContain("Move some credits into a private record in Shield");
    expect(R.respond.closed.title).toBe("Respond opens when the programs are live");
    expect(R.limits.items.join(" ")).toContain("Responding once is this app's own rule");
  });
});

describe("the pages", () => {
  it("the board: newest first, each card's title a button that opens it in place, the closed one counted and left out, the hidden name counted, a gap marked, Show older ones", () => {
    const t = readable(html.board!);
    expect(t).toContain(R.board.heading);
    expect(t).toContain(R.board.all);
    expect(t).toContain(R.board.anyOnly);
    const order = ["Sample: framing crew for two houses", "Sample: referrals for panel upgrades", "Sample: cedar shakes, forty squares in stock"].map((x) => t.indexOf(x));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(t).not.toContain("Sample: partner wanted for a school roof");
    expect(t).not.toContain("Sample: scaffolding to lend");
    expect(t).toContain(R.board.ended(1));
    expect(t).toContain(R.board.hiddenByName(1));
    expect(t).toContain(R.board.showHidden);
    expect(t).toContain(R.board.gap);
    expect(t).toContain(R.board.readCount(6, 11));
    expect(t).toContain(R.board.more);
    expect(t).toContain(R.board.hideList);
    expect(html.board).toContain(`<button type="button" id="open-${SAMPLE_BOARD.open.key.replace(":", "-")}"`);
    expect(html.board).not.toMatch(/href="\/opportunities\/opportunity/);
    expect(readable(html.boardEmpty!)).toContain(R.board.empty.title);
  });

  it("clamps a long title inside its button, so nothing around the button cuts its focus ring", () => {
    const titles = [...(html.board ?? "").matchAll(/<h[23] dir="auto" class="([^"]*)"><button type="button" id="open-[^"]*"[^>]*><span class="([^"]*)">/g)];
    expect(titles.length).toBeGreaterThan(0);
    for (const [, heading, span] of titles) {
      expect(heading).not.toMatch(/line-clamp|overflow-hidden|truncate/);
      expect(span).toContain("line-clamp-2");
    }
    expect(html.board).not.toMatch(/<h[23][^>]*class="[^"]*(?:line-clamp|overflow-hidden|truncate)[^"]*"><button/);
  });

  it("with the programs absent, as on the real build: says so, reads nothing, offers no send, and shows nothing as sample", () => {
    for (const page of ["boardAbsent", "formAbsent", "sentAbsent"]) {
      const t = readable(html[page]!);
      expect(t, page).not.toContain(copy.RESPOND.sampleNote);
      expect(t, page).not.toContain(R.respond.send);
    }
    expect(readable(html.boardAbsent!)).toContain(R.board.notLive.title);
    expect(readable(html.formAbsent!)).toContain(R.respond.closed.title);
  });

  it("Respond: the note, what will be sent, before you send, the private fee, the limits, and one Send", () => {
    const t = readable(html.form!);
    for (const words of [R.respond.heading, R.respond.noteLabel, R.respond.previewTitle, R.respond.previewTo, R.respond.previewAccount, R.respond.previewOpportunity, R.respond.previewName, R.respond.previewNoNote, R.respond.oneHello, R.before.heading, R.fee.heading, R.fee.text, R.fee.unknown, R.limits.heading, R.respond.once, R.respond.send]) {
      expect(t, words).toContain(words);
    }
    for (const item of [...R.before.items, ...R.limits.items]) expect(t, item).toContain(item);
    expect(t).toContain("sample-cedar-roofing");
    expect(t).toContain(SAMPLE_BOARD.open.row.chain.key.poster);
    expect(html.form).toContain("<textarea");
    expect(t.split(R.respond.send).length - 1).toBe(1);
  });

  it("Respond with the letters program absent or Shield not connected: what would be sent, and no Send", () => {
    const absent = readable(html.formLettersAbsent!);
    expect(absent).toContain(R.respond.closed.title);
    expect(absent).toContain(R.respond.previewTitle);
    expect(absent).not.toContain(R.respond.send);
    const none = readable(html.formNoWallet!);
    expect(none).toContain(R.respond.noWallet.title);
    expect(none).not.toContain(R.respond.send);
  });

  it("no Respond form for a person's account, the business's own opportunity, one responded to or on its way, or one not open", () => {
    expect(readable(html.formWorker!)).toContain(R.respond.notBusiness.title);
    expect(readable(html.formOwn!)).toContain(R.respond.own);
    expect(readable(html.formOnItsWay!)).toContain(R.respond.onItsWay);
    expect(readable(html.formResponded!)).toContain(R.respond.responded);
    expect(readable(html.formClosed!)).toContain(R.respond.notOpen);
    expect(readable(html.formNoName!)).toContain(R.respond.noName.title);
    for (const page of ["formWorker", "formOwn", "formOnItsWay", "formResponded", "formClosed", "formNoName"]) {
      expect(html[page], page).not.toContain("<textarea");
      expect(readable(html[page]!), page).not.toContain(R.respond.send);
    }
  });

  it("an opportunity opened on the board: Back, the card with its status, About it, and Respond, in place of the list", () => {
    const t = readable(html.opened!);
    expect(t).toContain(R.one.back);
    expect(t).toContain(R.one.about);
    expect(t).toContain("Sample opportunity. Two houses in March.");
    expect(t).toContain(R.respond.heading);
    expect(t).toContain(R.respond.send);
    expect(t).not.toContain(R.board.heading);
    expect(t).not.toContain("Sample: referrals for panel upgrades");
    const closed = readable(html.openedClosed!);
    expect(closed).toContain("Sample: scaffolding to lend");
    expect(closed).toContain(R.respond.notOpen);
    expect(closed).not.toContain(R.respond.send);
  });

  it("your responses: the ones on their way with Try again and Give up, the given-up one marked, and the ones sent with their notes", () => {
    const t = readable(html.sent!);
    expect(t).toContain(R.sent.heading);
    expect(t).toContain(R.sent.pendingHeading);
    expect(t).toContain(`${R.stage.failed}. ${R.stage.problem.declined}`);
    expect(t).toContain(R.stage.retry);
    expect(t).toContain(R.stage.discard);
    expect(t).toContain(R.stage.discardNote);
    expect(t).toContain(R.stage.givenUp);
    expect(t).toContain(R.stage.givenUpLine);
    expect(t).toContain(R.sent.sentHeading);
    expect(t).toContain("We run two crews in Bend");
    expect(t).toContain(R.sent.answers);
    expect(readable(html.sentEmpty!)).toContain(R.sent.empty.title);
    expect(readable(html.sentWorker!)).toContain(R.sent.notBusiness.title);
  });

  it("no link on any of these pages carries a query or goes to a path the app has no page for", () => {
    expect(Object.keys(html).length).toBeGreaterThan(15);
    for (const [page, h] of Object.entries(html)) expect(linkProblems(h), page).toEqual([]);
  });
});

describe("choices", () => {
  it("the board's select names every field's view and back", () => {
    expect(whichKey(ALL)).toBe("all");
    expect(whichOf("all")).toEqual(ALL);
    expect(whichOf("roofing")).toEqual({ kind: "field", field: 6 });
    expect(whichKey(whichOf("none"))).toBe("none");
    expect(whichOf("not-a-field")).toEqual(ALL);
  });

  it("the real table has no opportunities or letters program, so the real build reads no board and sends no response", () => {
    expect(boardLive(realChain)).toBe(false);
    expect(respondLive(realChain)).toBe(false);
  });
});
