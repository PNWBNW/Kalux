// Slice H9, the interview message (docs/architecture/HANDOFF.md, part 6), over the messages' fake
// chain: the business proposes an interview in the conversation an application began, in one
// approval; the applicant reads the three texts as they were typed; every refusal is made before
// anything is sealed or asked, each beside a twin that is sent.

import { describe, expect, it } from "vitest";
import { MAX_INTERVIEW_LINE_BYTES, MAX_NOTE_BYTES, type LocalId, type Message } from "@kalux/core";
import { ADDRESS_A, ADDRESS_B } from "../account/test_support";
import type { LettersCall } from "@kalux/chain";
import { loadBook, refresh, sendMessage } from "../messages/service";
import { ADDRESS_C, fakeChain, namesTable } from "../messages/test_support";
import { type InterviewInput, interviewGoes, interviewOpen, interviewProblems, sendInterview } from "./interview";
import { apply, receiveApplications } from "./service";
import { keepPosting, party } from "./test_support";

const NAMES = namesTable({
  "ana-k": { address: ADDRESS_A, kind: "person" },
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
  "ivy-p": { address: ADDRESS_C, kind: "person" },
});

const WHERE = "https://meet.example/cedar?room=4 or 12 Main St, back door";
const INPUT: InterviewInput = { when: "Tuesday 14 January, 10:00", where: WHERE, note: "Bring your boots.\nAsk for Sam." };

/** Ana applies to Cedar's posting; Cedar reads it. Each side's conversation id, and Cedar's letter calls. */
async function setup() {
  const chain = fakeChain();
  const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
  const cedar = await party(chain, ADDRESS_B, "cedar-roofing", "business", NAMES);
  const posting = await keepPosting(cedar, "Roofer, full time");
  expect((await apply(ana.deps, posting, { note: "", facts: [] })).ok).toBe(true);
  await receiveApplications(cedar.deps);
  const cb = await loadBook(cedar.session);
  const ab = await loadBook(ana.session);
  if (!cb.ok || !ab.ok) throw new Error();
  const cedarId = [...cb.book.conversations.keys()][0] as LocalId;
  const anaId = [...ab.book.conversations.keys()][0] as LocalId;
  const sent = (cedar.deps.letters as unknown as { sent: LettersCall[] }).sent;
  return { chain, ana, cedar, cedarId, anaId, sent, posting };
}

const conversation = async (p: { session: Parameters<typeof loadBook>[0] }, id: LocalId) => {
  const b = await loadBook(p.session);
  if (!b.ok) throw new Error();
  return b.book.conversations.get(id)!;
};

describe("the interview message", () => {
  it("goes from the business in one approval; the applicant reads when, where and the note as typed, and the application moves to interview", async () => {
    const t = await setup();
    expect(interviewOpen(await conversation(t.cedar, t.cedarId))).toBe(true);
    // The applicant's side never offers one.
    expect(interviewOpen(await conversation(t.ana, t.anaId))).toBe(false);
    expect(interviewGoes(t.posting.postingId, INPUT)).toBe("letter");
    const before = t.sent.length;
    const r = await sendInterview(t.cedar.deps, t.cedarId, INPUT);
    expect(r).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.sent.length - before).toBe(1);
    // Sealed: none of the three texts is on chain in the clear.
    expect(t.chain.log.some((x) => x.text.includes("boots") || x.text.includes("meet.example"))).toBe(false);

    expect((await refresh({ ...t.ana.deps, refused: new Set() })).ok).toBe(true);
    const theirs = await conversation(t.ana, t.anaId);
    const m = theirs.messages.find((x) => x.message.kind === "interview")!;
    expect(m.mine).toBe(false);
    expect((m.message as Message<"interview">).body).toEqual({ postingId: t.posting.postingId, when: INPUT.when, where: WHERE, note: INPUT.note });
    expect(theirs.application?.state).toBe("interview");
    expect((await conversation(t.cedar, t.cedarId)).application?.state).toBe("interview");
    // A second proposal moves the time: still one approval.
    expect(interviewOpen(await conversation(t.cedar, t.cedarId))).toBe(true);
    expect(await sendInterview(t.cedar.deps, t.cedarId, { ...INPUT, when: "Wednesday 15 January, 09:00" })).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.sent.length - before).toBe(2);
  });

  it("each field is held to core's rule before anything is sealed: refused beside a twin that goes", async () => {
    const t = await setup();
    const line = (n: number) => "a".repeat(n);
    const cases: [string, InterviewInput, InterviewInput][] = [
      ["no time", { ...INPUT, when: "  " }, INPUT],
      ["no place", { ...INPUT, where: "" }, INPUT],
      ["a time of two lines", { ...INPUT, when: "Tuesday\n10:00" }, INPUT],
      ["a time too long", { ...INPUT, when: line(MAX_INTERVIEW_LINE_BYTES + 1) }, { ...INPUT, when: line(MAX_INTERVIEW_LINE_BYTES) }],
      ["a place too long", { ...INPUT, where: line(MAX_INTERVIEW_LINE_BYTES + 1) }, { ...INPUT, where: line(MAX_INTERVIEW_LINE_BYTES) }],
      ["a note too long", { ...INPUT, note: line(MAX_NOTE_BYTES + 1) }, { ...INPUT, note: "" }],
      ["a hidden direction mark", { ...INPUT, where: "12 Main‮St" }, INPUT],
    ];
    expect(MAX_INTERVIEW_LINE_BYTES).toBe(200);
    for (const [why, bad, good] of cases) {
      expect([why, interviewProblems(bad).length > 0]).toEqual([why, true]);
      const before = t.sent.length;
      expect([why, await sendInterview(t.cedar.deps, t.cedarId, bad)]).toEqual([why, { ok: false, reason: "bad_input" }]);
      expect(t.sent.length).toBe(before);
      expect([why, interviewProblems(good)]).toEqual([why, []]);
    }
    expect(interviewProblems({ ...INPUT, when: line(MAX_INTERVIEW_LINE_BYTES + 1) })).toEqual([{ field: "when", code: "too_long" }]);
    // The twins: the longest lines and an empty note are sent.
    expect(await sendInterview(t.cedar.deps, t.cedarId, { when: line(MAX_INTERVIEW_LINE_BYTES), where: line(MAX_INTERVIEW_LINE_BYTES), note: "" })).toMatchObject({ ok: true });
  });

  it("is refused on the applicant's side, after the application is closed, and in no conversation; sent while it is seen", async () => {
    const t = await setup();
    const before = t.sent.length;
    expect(await sendInterview(t.ana.deps, t.anaId, INPUT)).toEqual({ ok: false, reason: "not_open" });
    expect(await sendInterview(t.cedar.deps, "f".repeat(32) as LocalId, INPUT)).toEqual({ ok: false, reason: "no_conversation" });
    expect(t.sent.length).toBe(before);
    // Seen: an interview is still open.
    expect((await sendMessage(t.cedar.deps, t.cedarId, "application_reply", { postingId: t.posting.postingId, reply: "seen", note: "" })).ok).toBe(true);
    expect(interviewOpen(await conversation(t.cedar, t.cedarId))).toBe(true);
    // Closed: no interview.
    expect((await sendMessage(t.cedar.deps, t.cedarId, "application_reply", { postingId: t.posting.postingId, reply: "closed", note: "" })).ok).toBe(true);
    expect(interviewOpen(await conversation(t.cedar, t.cedarId))).toBe(false);
    const n = t.sent.length;
    expect(await sendInterview(t.cedar.deps, t.cedarId, INPUT)).toEqual({ ok: false, reason: "not_open" });
    expect(t.sent.length).toBe(n);
  });

  it("a long note may not fit one letter: the form is told so before it is sent", async () => {
    const t = await setup();
    expect(interviewGoes(t.posting.postingId, { ...INPUT, note: "n".repeat(MAX_NOTE_BYTES) })).toBe("maybe_page");
    expect(interviewGoes(t.posting.postingId, { when: "x".repeat(200), where: "y".repeat(200), note: "" })).toBe("letter");
  });

  it("a time and a place of 200 bytes each with a note of 350 go as one letter, one approval, as part 6 says (review of slice H9)", async () => {
    const t = await setup();
    const full = { when: "w".repeat(200), where: "p".repeat(200), note: "n".repeat(350) };
    expect(interviewGoes(t.posting.postingId, full)).toBe("letter");
    const before = t.sent.length;
    expect(await sendInterview(t.cedar.deps, t.cedarId, full)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.sent.length - before).toBe(1);
    // Twin past the bound: a note the undeflated estimate cannot fit is said before it is sent.
    expect(interviewGoes(t.posting.postingId, { ...full, note: "n".repeat(600) })).toBe("maybe_page");
  });
});
