// Slice H9, the interview message on the conversation page, without a browser: the business's form
// in a conversation an application began (and nowhere else), the message as either side sees it,
// `where` drawn as text to copy and never as a link whatever it holds, the form's words for each
// refusal, and the words against the voice rules. The send itself, one approval, is tested over
// the scripted chain in app/src/apply/interview.test.ts.

import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { type Conversation, type Message, PRODUCT_NAME, makeMessage, receive } from "@kalux/core";
import { EMPTY_BOOK, type Book, putConversation } from "../../messages/book";
import { EM_DASH, FISHING, readable, strings } from "../copy_rules";
import { ThreadView } from "../messages/MessagesPages";
import { type MessagesModel, MessagesModelProvider } from "../messages/model";
import { buildBook } from "../messages/sample";
import { APPLY } from "./copy";
import { InterviewShown, interviewLine } from "./Interview";

vi.mock("../address/useAddress", async () => ({ useAddress: (await import("../address/test_support")).useGivenAddress }));

const I = APPLY.interview;
const no = async () => ({ ok: false as const, reason: "test" });

function model(book: Book, over: Partial<MessagesModel> = {}): MessagesModel {
  return {
    sample: false,
    book,
    problem: null,
    lettersOpen: true,
    namesOpen: true,
    connected: true,
    otherWallet: false,
    stage: "idle",
    check: { busy: false, report: null, failed: false },
    start: no,
    sayHello: no,
    interview: no,
    send: no,
    retry: no,
    giveUp: no,
    move: no,
    markRead: async () => {},
    checkLetters: async () => {},
    go: () => {},
    ...over,
  };
}

const render = (node: ReactNode, m: MessagesModel) => renderToStaticMarkup(<MessagesModelProvider value={m}>{node}</MessagesModelProvider>);

/** The conversation an application began in the sample, on one side. */
function applicationOf(book: Book, role: "business" | "applicant"): Conversation {
  const c = [...book.conversations.values()].find((x) => x.application?.role === role);
  if (!c) throw new Error(`no ${role} conversation in the sample`);
  return c;
}

/** Every link in the markup: an <a> element, or anything with an href. */
const links = (html: string) => html.match(/<a\b[^>]*>|\shref="[^"]*"/g) ?? [];
/** The links whose markup or text holds `value`. */
function linksHolding(html: string, value: string): string[] {
  const anchors = html.match(/<a\b[^>]*>[\s\S]*?<\/a>/g) ?? [];
  return [...anchors.filter((a) => a.includes(value)), ...links(html).filter((l) => l.includes(value))];
}

const business = buildBook("business");
const applicant = buildBook("applicant");
const bizC = applicationOf(business, "business");
const appC = applicationOf(applicant, "applicant");
const where = (c: Conversation) => (c.messages.find((m) => m.message.kind === "interview")?.message as Message<"interview">).body.where;

describe("the interview form", () => {
  it("the business, in a conversation an application began: the form with part 10's sentence, the fields, and one approval", () => {
    const t = readable(render(<ThreadView id={bizC.id} />, model(business)));
    expect(t).toContain(I.title);
    expect(t).toContain(`${PRODUCT_NAME} hosts no interview: it sends your time and place to the other side, sealed.`);
    for (const w of [I.when, I.where, I.note, I.whereHint, I.oneApproval, I.send]) expect(t).toContain(w);
    expect(t).not.toContain(I.pages);
  });

  it("not on the applicant's side, nor in a conversation that began with a hello; and closed once the application is", () => {
    expect(readable(render(<ThreadView id={appC.id} />, model(applicant)))).not.toContain(I.title);
    const hello = [...business.conversations.values()].find((c) => c.hello.status === "connected" && c.link === "hello") as Conversation;
    expect(readable(render(<ThreadView id={hello.id} />, model(business)))).not.toContain(I.title);
    const closed = putConversation(business, { ...bizC, application: { ...bizC.application!, state: "closed" } }, 0, 1);
    expect(readable(render(<ThreadView id={bizC.id} />, model(closed)))).not.toContain(I.title);
    // Its twin: seen is still open.
    const seen = putConversation(business, { ...bizC, application: { ...bizC.application!, state: "seen" } }, 0, 1);
    expect(readable(render(<ThreadView id={bizC.id} />, model(seen)))).toContain(I.title);
  });

  it("while the letters program is absent or Shield is not connected: says so, and the fields and Send are disabled; with both, they are not", () => {
    const sendOff = /<button[^>]*disabled=""[^>]*>Send the interview<\/button>/;
    const sendOn = /<button[^>]*>Send the interview<\/button>/;
    const html = render(<ThreadView id={bizC.id} />, model(business, { lettersOpen: false }));
    expect(readable(html)).toContain(I.refusal.closed);
    expect(html).toMatch(sendOff);
    expect(html).toMatch(/<input id="[^"]*-where"[^>]*disabled=""/);
    expect(render(<ThreadView id={bizC.id} />, model(business, { connected: false }))).toMatch(sendOff);
    const open = render(<ThreadView id={bizC.id} />, model(business));
    expect(open).toMatch(sendOn);
    expect(open).not.toMatch(sendOff);
    expect(readable(open)).not.toContain(I.refusal.closed);
  });

  it("each refusal of the send has its own words; a send whose state shows in the conversation adds none", () => {
    for (const reason of ["no_conversation", "not_open", "bad_input", "damaged", "closed"] as const) expect(interviewLine({ ok: false, reason })).toBe(I.refusal[reason]);
    expect(interviewLine({ ok: false, reason: "declined", shown: true })).toBeNull();
    expect(interviewLine({ ok: true })).toBeNull();
    expect(interviewLine({ ok: false, reason: "unexpected" })).toBe("That did not work. Nothing was changed.");
    const lines = Object.values(I.refusal);
    expect(new Set(lines).size).toBe(lines.length);
  });
});

describe("the interview message in the conversation", () => {
  it("the business sees the one it sent; the applicant the one it received: when, where and the note", () => {
    for (const [book, c] of [
      [business, bizC],
      [applicant, appC],
    ] as const) {
      const t = readable(render(<ThreadView id={c.id} />, model(book)));
      const body = (c.messages.find((m) => m.message.kind === "interview")?.message as Message<"interview">).body;
      for (const w of [I.shown.title, I.shown.when, I.shown.where, body.when, body.where, body.note, I.shown.copy, I.shown.asText]) expect(t).toContain(w);
      // The application above it is not this slice's; the interview is never the unknown kind.
      expect(t.split("A message this page cannot show yet.").length - 1).toBe(c.messages.filter((m) => m.message.kind === "application").length);
    }
  });

  it("`where` is never a link, whatever it holds: a web address, a mail address, a phone number, markup", () => {
    expect(where(appC)).toMatch(/https:\/\//);
    for (const [book, c] of [
      [business, bizC],
      [applicant, appC],
    ] as const) {
      const html = render(<ThreadView id={c.id} />, model(book));
      expect(linksHolding(html, where(c))).toEqual([]);
      expect(linksHolding(html, "meet.example")).toEqual([]);
    }
    for (const value of ["https://meet.example/room?x=1&y=2", "mailto:hire@example.com", "tel:+15550100", "javascript:alert(1)", "<a href=\"https://example.com\">here</a>", "www.example.com", "+1 555 0100"]) {
      const html = renderToStaticMarkup(<InterviewShown body={{ postingId: bizC.application!.postingId, when: "Thursday", where: value, note: "" }} />);
      expect(links(html), value).toEqual([]);
      expect(readable(html)).toContain(value);
    }
    // The check finds a link when there is one: its twin, the same text drawn as a link.
    const asLink = renderToStaticMarkup(<a href="https://meet.example/room">https://meet.example/room</a>);
    expect(linksHolding(asLink, "meet.example").length).toBeGreaterThan(0);
  });

  it("an interview received in a conversation the sample did not make is read the same way", () => {
    const m = makeMessage("9".repeat(32) as never, "interview", { postingId: appC.application!.postingId, when: "Friday 9:00", where: "https://example.org/x", note: "" });
    if (!m.ok) throw new Error();
    const r = receive(appC, 1, m.value, 2);
    expect(r.outcome.kind).toBe("added");
    const book = putConversation(EMPTY_BOOK, r.conversation, 0, 3);
    const html = render(<ThreadView id={appC.id} />, model(book));
    expect(readable(html)).toContain("Friday 9:00");
    expect(linksHolding(html, "example.org")).toEqual([]);
  });
});

describe("the words", () => {
  it("follow the voice rules, and say part 10's sentence exactly", () => {
    const all = [...strings(I), I.count(12, 200), I.pending("Thursday")];
    expect(all.length).toBeGreaterThan(25);
    for (const s of all) {
      expect(s.includes(EM_DASH), s).toBe(false);
      for (const f of FISHING) expect(f.test(s.toLowerCase()), `${s} ${f}`).toBe(false);
    }
    expect(I.lead).toBe(`${PRODUCT_NAME} hosts no interview: it sends your time and place to the other side, sealed.`);
  });
});
