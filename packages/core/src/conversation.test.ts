import { generateKeyPair, hybridOffer, newKemSeed, openApplication, sealApplication, sideOf, toBase64Url } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import { addApplicant, admitAndStart, admitApplication, emptyApplicantList, MAX_APPLICANTS, oneTimeKeyText, parseApplicantList } from "./applicants";
import { conversationCollection, conversationPageCollection, readCollection } from "./collections";
import {
  type Conversation,
  type ConversationKeys,
  MAX_CONVERSATION_MESSAGES,
  MAX_KEPT_MESSAGES,
  PAGE_MESSAGES,
  type Party,
  addNote,
  canSend,
  changeHello,
  markUnreadable,
  pageOut,
  parseConversation,
  receive,
  receiveHello,
  recordAcceptance,
  recordApplicationSent,
  recordHelloSent,
  recordSent,
  sendSlot,
  setKeys,
  slotsToRead,
  startApplication,
  startFromApplication,
  startWithHello,
  theirHello,
} from "./conversation";
import { type MessageId, type PostingId, postingIdBytes } from "./ids";
import { ACCEPTANCE_RECORDS } from "./application_flow";
import { type Message, type MessageKind, makeMessage, offerBody } from "./message";
import type { Name } from "./names";
import { BASE_POINT, intBelow, localId, messageId, pick, postingId, publicKey, sampleTerms, seeded, termsBytes } from "./test_support";

const RIDGE_ADDRESS = `aleo1${"q".repeat(58)}`;
const OTHER_ADDRESS = `aleo1${"p".repeat(58)}`;
const ridge: Party = { name: "ridge-homes" as Name, address: null };
const keys: ConversationKeys = { mySide: "low", pairKeyRef: localId(9001) };
const pid = postingId(3);
const otherPid = postingId(4);

let ids = 1000;
function msg(kind: MessageKind, body: unknown): Message {
  const made = makeMessage(messageId(++ids), kind, body as never);
  if (!made.ok) throw new Error(`test message ${kind}: ${made.reason}`);
  return made.value;
}
const text = (t = "Hello.") => msg("text", { text: t });
const hello = (name = "ridge-homes", key: Uint8Array = BASE_POINT) => msg("hello", { name, accountKind: "business", publicKey: toBase64Url(key), line: "" });
/** An offer message whose terms carry this letter, for the posting `p` (null: outside a posting). */
function offer(letter = "$24 an hour.", p: PostingId | null = pid): Message {
  const body = offerBody(p, termsBytes(sampleTerms(1, letter)));
  if (!body.ok) throw new Error(`test offer: ${body.reason}`);
  return msg("offer", body.value);
}
const decline = (offerId: MessageId | null, p: PostingId = pid) => msg("decline", { postingId: p, offerId, note: "" });
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function unwrap<T>(r: { ok: true; value: T } | { ok: false; reason: unknown }): T {
  if (!r.ok) throw new Error(`expected ok, got ${String(r.reason)}`);
  return r.value;
}

const start = (them: Party = ridge) => unwrap(startWithHello(localId(), them));

/** Two accounts that have said hello both ways and agreed the pair key. */
function connected(): Conversation {
  let c = start();
  c = unwrap(recordHelloSent(c, hello("sam-rivera"), 1));
  c = receiveHello(c, hello(), RIDGE_ADDRESS, 2).conversation;
  return unwrap(setKeys(c, keys));
}

/** Whatever a reducer gave back reads back from the vault as itself. */
function expectKept(c: Conversation): void {
  const read = readCollection(conversationCollection(c.id), json(c));
  expect(read.ok ? read.value.value : read.reason).toEqual(c);
}

const applicationBody = (name = "sam-rivera", p: PostingId = pid) => ({ postingId: p, name, note: "I can start Monday.", disclosure: null });

/** Both sides of an application, already sent and opened, with each side's message read in the other's slot. */
function bothSides() {
  let applicant = unwrap(recordApplicationSent(unwrap(startApplication(localId(), pid, ridge)), msg("application", applicationBody()), { mySide: "low", pairKeyRef: localId() }, 1));
  let business = unwrap(
    startFromApplication({ id: localId(), application: applicant.messages[0]?.message, openedFor: pid, keys: { mySide: "high", pairKeyRef: localId() }, them: { name: null, address: null }, at: 1 }),
  );
  const sides = {
    get applicant() {
      return applicant;
    },
    get business() {
      return business;
    },
    /** Records `m` as sent by `from` and returns the copy in flight with its counter. */
    send(from: "applicant" | "business", m: Message): { counter: number; raw: unknown } {
      if (from === "business") {
        const counter = business.nextOut;
        business = unwrap(recordSent(business, m, counter, 10));
        return { counter, raw: json(m) };
      }
      const counter = applicant.nextOut;
      applicant = unwrap(recordSent(applicant, m, counter, 10));
      return { counter, raw: json(m) };
    },
    /** Delivers what `send` gave to the other side and returns the outcome. */
    deliver(to: "applicant" | "business", flight: { counter: number; raw: unknown }) {
      const r = receive(to === "applicant" ? applicant : business, flight.counter, flight.raw, 11);
      if (to === "applicant") applicant = r.conversation;
      else business = r.conversation;
      return r.outcome;
    },
    exchange(from: "applicant" | "business", m: Message) {
      return sides.deliver(from === "applicant" ? "business" : "applicant", sides.send(from, m));
    },
    /** `on` reads its own record of the acceptance on chain: the applicant its ticket, the business JobAccepted. */
    readAcceptance(on: "applicant" | "business") {
      if (on === "applicant") applicant = unwrap(recordAcceptance(applicant, ACCEPTANCE_RECORDS.applicant));
      else business = unwrap(recordAcceptance(business, ACCEPTANCE_RECORDS.business));
      return (on === "applicant" ? applicant : business).application?.state;
    },
  };
  return sides;
}

describe("starting", () => {
  it("checks the id, the party and the posting it is given", () => {
    expect(startWithHello("x" as never, ridge)).toEqual({ ok: false, reason: "bad_value" });
    expect(startWithHello(localId(), { name: "Ridge" as Name, address: null })).toEqual({ ok: false, reason: "bad_value" });
    expect(startWithHello(localId(), { name: null, address: "aleo1x" })).toEqual({ ok: false, reason: "bad_value" });
    expect(startWithHello(localId(), { name: null, address: null, extra: 1 } as Party)).toEqual({ ok: false, reason: "bad_value" });
    expect(startApplication(localId(), "1" as PostingId, ridge)).toEqual({ ok: false, reason: "bad_value" });
    expectKept(start({ name: null, address: RIDGE_ADDRESS }));
    expectKept(unwrap(startApplication(localId(), pid, ridge)));
  });
});

describe("the hello", () => {
  it("both hellos connect the two; then keys are set and slots open", () => {
    let c = start();
    expect(sendSlot(c)).toBeNull();
    expect(slotsToRead(c)).toEqual([]);
    expect(setKeys(c, keys)).toEqual({ ok: false, reason: "not_connected" });
    c = unwrap(recordHelloSent(c, hello("sam-rivera"), 1));
    expect(c.hello).toEqual({ status: "requested", by: "me" });
    const r = receiveHello(c, hello(), RIDGE_ADDRESS, 2);
    expect(r.outcome).toEqual({ kind: "added" });
    expect(r.conversation.hello).toEqual({ status: "connected" });
    expect(r.conversation.them).toEqual({ name: "ridge-homes", address: RIDGE_ADDRESS });
    expect(setKeys(r.conversation, { mySide: "middle", pairKeyRef: localId() } as never)).toEqual({ ok: false, reason: "bad_value" });
    c = unwrap(setKeys(r.conversation, keys));
    expect(setKeys(c, keys)).toEqual({ ok: false, reason: "keys_already_set" });
    expect(sendSlot(c)).toEqual({ writer: "low", counter: 0 });
    expect(slotsToRead(c).slice(0, 2)).toEqual([
      { writer: "high", counter: 0 },
      { writer: "high", counter: 1 },
    ]);
  });

  it("takes the name from the first hello of an account found by address", () => {
    const c = start({ name: null, address: RIDGE_ADDRESS });
    const r = receiveHello(c, hello("pine-cleaning"), RIDGE_ADDRESS, 1);
    expect(r.conversation.them).toEqual({ name: "pine-cleaning", address: RIDGE_ADDRESS });
    expect(r.conversation.hello).toEqual({ status: "requested", by: "them" });
  });

  it.each<[string, () => unknown, string, string]>([
    ["a hello under another name", () => hello("ridge-homez"), RIDGE_ADDRESS, "not_expected"],
    ["something that is not a hello", () => text(), RIDGE_ADDRESS, "not_expected"],
    ["something that is not a message", () => ({ v: 1 }), RIDGE_ADDRESS, "malformed"],
    ["a hello from a sender that is not an address", () => hello(), "aleo1short", "wrong_sender"],
  ])("drops %s", (_, make, from, reason) => {
    const c = start();
    const r = receiveHello(c, make(), from, 1);
    expect(r).toEqual({ conversation: c, outcome: { kind: "dropped", reason } });
  });

  it("drops a hello sent from another address than the one the conversation is with", () => {
    const c = start({ name: "ridge-homes" as Name, address: RIDGE_ADDRESS });
    expect(receiveHello(c, hello(), OTHER_ADDRESS, 1)).toEqual({ conversation: c, outcome: { kind: "dropped", reason: "wrong_sender" } });
    // Once the first hello has given the address, a hello from elsewhere under the same name is refused.
    const first = receiveHello(start(), hello(), RIDGE_ADDRESS, 1).conversation;
    expect(first.them.address).toBe(RIDGE_ADDRESS);
    expect(receiveHello(first, hello(), OTHER_ADDRESS, 2).outcome).toEqual({ kind: "dropped", reason: "wrong_sender" });
  });

  it("drops a hello that gives a reserved name", () => {
    const c = start({ name: null, address: null });
    for (const name of ["kalux", "kalux-support", "site-admin"])
      expect(receiveHello(c, hello(name), RIDGE_ADDRESS, 1).outcome).toEqual({ kind: "dropped", reason: "reserved_name" });
  });

  it("while their first hello waits, the same key again is a duplicate and another key is refused", async () => {
    const c = receiveHello(start(), hello(), RIDGE_ADDRESS, 1).conversation;
    expect(c.hello).toEqual({ status: "requested", by: "them" });
    expect(receiveHello(c, hello(), RIDGE_ADDRESS, 2)).toEqual({ conversation: c, outcome: { kind: "duplicate" } });
    const other = hello("ridge-homes", await publicKey());
    expect(receiveHello(c, other, RIDGE_ADDRESS, 2)).toEqual({ conversation: c, outcome: { kind: "dropped", reason: "key_changed" } });
    expect(c.messages.filter((m) => m.message.kind === "hello")).toHaveLength(1);
    expect(theirHello(c)?.body.publicKey).toBe(toBase64Url(BASE_POINT));
    // Declined, the two are strangers again and a new hello starts afresh.
    const declined = unwrap(changeHello(c, "decline"));
    const again = receiveHello(declined, other, RIDGE_ADDRESS, 3);
    expect(again.outcome).toEqual({ kind: "added" });
    expect(theirHello(again.conversation)?.id).toBe(other.id);
  });

  it("the same hello twice is a duplicate; a new hello once connected is refused", () => {
    const h = hello();
    const r1 = receiveHello(start(), h, RIDGE_ADDRESS, 1);
    expect(receiveHello(r1.conversation, h, RIDGE_ADDRESS, 2).outcome).toEqual({ kind: "duplicate" });
    const c = connected();
    expect(receiveHello(c, hello(), RIDGE_ADDRESS, 3)).toEqual({ conversation: c, outcome: { kind: "dropped", reason: "illegal_transition" } });
  });

  it("a blocked account's hellos and slots are dropped", () => {
    const c = unwrap(changeHello(connected(), "block"));
    expect(receiveHello(c, hello(), RIDGE_ADDRESS, 1).outcome).toEqual({ kind: "dropped", reason: "blocked" });
    expect(slotsToRead(c)).toEqual([]);
    expect(receive(c, 0, text(), 1).outcome).toEqual({ kind: "dropped", reason: "blocked" });
    expect(canSend(c, text())).toEqual({ ok: false, reason: "blocked" });
    expectKept(c);
  });

  it("unblocking a connected account goes back to connected: its messages arrive and a new key is still refused", async () => {
    const before = connected();
    let c = unwrap(changeHello(unwrap(changeHello(before, "block")), "unblock"));
    expect(c.hello).toEqual({ status: "connected" });
    expect(slotsToRead(c)).toEqual(slotsToRead(before));
    const r = receive(c, 0, text(), 5);
    expect(r.outcome).toEqual({ kind: "added" });
    c = r.conversation;
    expect(receiveHello(c, hello("ridge-homes", await publicKey()), RIDGE_ADDRESS, 6).outcome).toEqual({ kind: "dropped", reason: "illegal_transition" });
    expectKept(c);
  });

  it("unblocking goes back to the state the block was made from", () => {
    const asked = unwrap(recordHelloSent(start(), hello("sam-rivera"), 1));
    expect(unwrap(changeHello(unwrap(changeHello(asked, "block")), "unblock")).hello).toEqual({ status: "requested", by: "me" });
    expect(unwrap(changeHello(unwrap(changeHello(start(), "block")), "unblock")).hello).toEqual({ status: "stranger" });
  });

  it("an application conversation, blocked and unblocked, is still connected and still reads its slots", () => {
    const sides = bothSides();
    let business = unwrap(changeHello(unwrap(changeHello(sides.business, "block")), "unblock"));
    expect(business.hello).toEqual({ status: "connected" });
    const r = receive(business, 0, text("Still here."), 3);
    expect(r.outcome).toEqual({ kind: "added" });
    business = r.conversation;
    expectKept(business);
  });

  it("an application conversation takes no hello", () => {
    const c = unwrap(startApplication(localId(), pid, ridge));
    expect(receiveHello(c, hello(), RIDGE_ADDRESS, 1).outcome).toEqual({ kind: "dropped", reason: "not_expected" });
    expect(recordHelloSent(c, hello("sam-rivera"), 1)).toEqual({ ok: false, reason: "not_expected" });
  });
});

describe("sending", () => {
  it("records counters, and moves past a slot another device used", () => {
    let c = connected();
    expect(recordSent(c, text(), -1, 1)).toEqual({ ok: false, reason: "bad_counter" });
    c = unwrap(recordSent(c, text(), 0, 1));
    expect(c.nextOut).toBe(1);
    expect(recordSent(c, text(), 0, 2)).toEqual({ ok: false, reason: "bad_counter" });
    c = unwrap(recordSent(c, text(), 5, 3));
    expect(c.nextOut).toBe(6);
    expect(sendSlot(c)).toEqual({ writer: "low", counter: 6 });
    expect(c.messages.map((m) => [m.mine, m.counter])).toEqual([
      [true, null],
      [false, null],
      [true, 0],
      [true, 5],
    ]);
  });

  it("refuses what may not travel", () => {
    const c = connected();
    expect(canSend(c, hello())).toEqual({ ok: false, reason: "hello_in_slot" });
    expect(canSend(c, msg("note", { text: "x" }))).toEqual({ ok: false, reason: "local_only" });
    expect(canSend(c, offer())).toEqual({ ok: false, reason: "not_expected" });
    // An offer outside a posting is the one a conversation begun with a hello carries.
    expect(canSend(c, offer("$24 an hour.", null)).ok).toBe(true);
    expect(canSend(c, { v: 1 })).toEqual({ ok: false, reason: "malformed" });
    expect(canSend(start(), text())).toEqual({ ok: false, reason: "no_keys" });
    expect(canSend({ ...c, nextOut: 0x1_0000_0000 }, text())).toEqual({ ok: false, reason: "counters_used_up" });
  });

  it("refuses a message id the conversation already holds, and a time that is not one", () => {
    const m = text();
    const c = unwrap(recordSent(connected(), m, 0, 1));
    expect(canSend(c, m)).toEqual({ ok: false, reason: "duplicate_id" });
    expect(recordSent(c, m, 1, 2)).toEqual({ ok: false, reason: "duplicate_id" });
    const note = msg("note", { text: "x" });
    const noted = unwrap(addNote(c, note, 3));
    expect(addNote(noted, note, 4)).toEqual({ ok: false, reason: "duplicate_id" });
    const mine = hello("sam-rivera");
    const asked = unwrap(recordHelloSent(start(), mine, 1));
    expect(recordHelloSent(unwrap(changeHello(asked, "block")), mine, 2)).toEqual({ ok: false, reason: "duplicate_id" });
    for (const at of [1.5, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      expect(recordSent(c, text(), 1, at)).toEqual({ ok: false, reason: "bad_value" });
      expect(addNote(c, msg("note", { text: "x" }), at)).toEqual({ ok: false, reason: "bad_value" });
      expect(recordHelloSent(start(), hello("sam-rivera"), at)).toEqual({ ok: false, reason: "bad_value" });
    }
    expectKept(noted);
  });

  it("a note is kept for this account only", () => {
    const c = unwrap(addNote(connected(), msg("note", { text: "The posting was closed." }), 9));
    expect(c.messages.at(-1)?.counter).toBeNull();
    expect(addNote(c, text(), 9)).toEqual({ ok: false, reason: "not_a_note" });
  });
});

describe("receiving", () => {
  it("in order", () => {
    let c = connected();
    for (let i = 0; i < 5; i++) {
      const r = receive(c, i, text(`Message ${i}.`), 10 + i);
      expect(r.outcome).toEqual({ kind: "added" });
      c = r.conversation;
    }
    expect(c.incoming).toEqual({ nextIn: 5, gaps: [] });
    expect(c.messages.filter((m) => !m.mine).map((m) => m.counter)).toEqual([null, 0, 1, 2, 3, 4]);
  });

  it("a slot read twice is a duplicate and changes nothing", () => {
    const c = receive(connected(), 0, text(), 1).conversation;
    expect(receive(c, 0, text(), 2)).toEqual({ conversation: c, outcome: { kind: "duplicate" } });
  });

  it("a message id already held, in a new slot, is a duplicate and uses up the slot", () => {
    const m = text();
    const c = receive(connected(), 0, m, 1).conversation;
    const r = receive(c, 1, m, 2);
    expect(r.outcome).toEqual({ kind: "duplicate" });
    expect(r.conversation.incoming.nextIn).toBe(2);
    expect(r.conversation.messages).toHaveLength(c.messages.length);
  });

  it("a gap inside the window is read later", () => {
    let c = connected();
    c = receive(c, 0, text(), 1).conversation;
    c = receive(c, 3, text(), 2).conversation;
    expect(c.incoming).toEqual({ nextIn: 4, gaps: [1, 2] });
    expect(slotsToRead(c).slice(0, 3).map((s) => s.counter)).toEqual([1, 2, 4]);
    const r = receive(c, 2, text(), 3);
    expect(r.outcome).toEqual({ kind: "added" });
    expect(r.conversation.incoming).toEqual({ nextIn: 4, gaps: [1] });
  });

  it("a slot beyond the window waits; a bad counter is ignored", () => {
    const c = connected();
    expect(receive(c, 8, text(), 1)).toEqual({ conversation: c, outcome: { kind: "not_yet" } });
    expect(receive(c, 7, text(), 1).outcome).toEqual({ kind: "added" });
    for (const bad of [-1, 0.5, Number.NaN, 2 ** 32]) expect(receive(c, bad, text(), 1)).toEqual({ conversation: c, outcome: { kind: "bad_counter" } });
    for (const at of [-1, 1.5, Number.NaN, 2 ** 53]) expect(receive(c, 0, text(), at)).toEqual({ conversation: c, outcome: { kind: "bad_time" } });
  });

  it.each<[string, unknown, string]>([
    ["not a message", { hello: "there" }, "malformed"],
    ["an unknown kind", { v: 1, id: messageId(5), kind: "payment", body: {} }, "unknown_kind"],
    ["a newer version", { v: 2, id: messageId(5), kind: "text", body: { text: "x" } }, "unsupported_version"],
    ["a bad body", { v: 1, id: messageId(5), kind: "text", body: { text: "" } }, "bad_body"],
    ["a hello in a slot", "hello", "hello_in_slot"],
    ["a note in a slot", "note", "local_only"],
    ["an application step with no application (an offer naming a posting)", "offer", "not_expected"],
    ["a response to an opportunity, which only opens a conversation", "response", "not_expected"],
    ["a message id already held, as a dropped one", "held", "duplicate"],
  ])("drops %s, and uses up its slot", (_, raw, reason) => {
    const c = connected();
    const made = raw === "hello" ? hello() : raw === "note" ? msg("note", { text: "x" }) : raw === "offer" ? offer() : raw === "held" ? c.messages[0]?.message : raw === "response" ? msg("opportunity_response", { poster: OTHER_ADDRESS, opportunityId: pid, name: "ridge-homes", note: "x", listing: null }) : raw;
    const r = receive(c, 0, made, 1);
    expect(r.outcome).toEqual(reason === "duplicate" ? { kind: "duplicate" } : { kind: "dropped", reason });
    expect(r.conversation.incoming.nextIn).toBe(1);
    expect(r.conversation.messages).toEqual(c.messages);
    expect(receive(r.conversation, 0, text(), 2).outcome).toEqual({ kind: "duplicate" });
  });

  it("before the two are connected, slot messages are dropped", () => {
    let c = start(ridge);
    c = { ...c, keys };
    expect(receive(c, 0, text(), 1).outcome).toEqual({ kind: "dropped", reason: "not_connected" });
  });

  it("an envelope that would not open uses up its slot", () => {
    const c = connected();
    const r = markUnreadable(c, 0);
    expect(r.outcome).toEqual({ kind: "dropped", reason: "unreadable" });
    expect(markUnreadable(r.conversation, 0).outcome).toEqual({ kind: "duplicate" });
    expect(markUnreadable(c, 99).outcome).toEqual({ kind: "not_yet" });
    expect(markUnreadable(c, -3).outcome).toEqual({ kind: "bad_counter" });
  });

  it("never throws, whatever is in a slot (seeded)", () => {
    const rand = seeded(7);
    const junk = [undefined, null, 5, "x", [], {}, { v: 1, id: 3 }, Object.create(null), { v: 1, id: messageId(1), kind: "text", body: { text: 5 } }];
    let c = connected();
    for (let i = 0; i < 300; i++) {
      const counter = intBelow(rand, 40) - 2;
      const raw = rand() < 0.5 ? text() : junk[intBelow(rand, junk.length)];
      expect(() => (c = receive(c, counter, raw, i).conversation)).not.toThrow();
      expect(unwrap(parseConversation(JSON.parse(JSON.stringify(c))))).toEqual(c);
    }
  });

  it("random order with repeats: each message is kept once, and every one arrives (seeded)", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const rand = seeded(seed);
      const sent = Array.from({ length: 30 }, (_, i) => text(`Number ${i}.`));
      let c = connected();
      const before = c.messages.length;
      // Deliveries: every slot at least once, some twice, shuffled within a small reach.
      const order = sent.flatMap((_, i) => (rand() < 0.3 ? [i, i] : [i]));
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.max(0, i - intBelow(rand, 5));
        [order[i], order[j]] = [order[j] as number, order[i] as number];
      }
      let pending = [...order];
      for (let round = 0; round < 10 && pending.length > 0; round++) {
        const later: number[] = [];
        for (const counter of pending) {
          const r = receive(c, counter, sent[counter], counter);
          if (r.outcome.kind === "not_yet") later.push(counter);
          else expect(["added", "duplicate"]).toContain(r.outcome.kind);
          c = r.conversation;
        }
        pending = later;
      }
      expect(pending).toEqual([]);
      const got = c.messages.slice(before).map((m) => m.message.id);
      expect(new Set(got).size).toBe(got.length);
      expect(got.sort()).toEqual(sent.map((m) => m.id).sort());
      expect(c.incoming).toEqual({ nextIn: 30, gaps: [] });
    }
  });
});

describe("an application, end to end with the crypto package's exchange", () => {
  it("applies, is opened once, and runs through to an accepted offer", async () => {
    const hiring = await generateKeyPair("session");
    const kemSeed = newKemSeed();
    const hiringKey = hybridOffer(hiring.publicKey, kemSeed);

    // The applicant.
    let applicant = unwrap(startApplication(localId(), pid, ridge));
    expect(applicant.application?.state).toBe("drafted");
    const application = msg("application", applicationBody());
    const sealed = unwrap(await sealApplication({ postingId: postingIdBytes(pid), hiringKey, application: application as never }));
    const applicantKeys: ConversationKeys = { mySide: sideOf(sealed.oneTimePublicKey, hiring.publicKey), pairKeyRef: localId() };
    applicant = unwrap(recordApplicationSent(applicant, application, applicantKeys, 1));
    expect(applicant.application?.state).toBe("sent");

    // The business: admitted against the list and started in one call.
    const opened = unwrap(await openApplication({ postingId: postingIdBytes(pid), hiring, kemSeed, parcel: sealed.parcel }));
    expect(opened.pairKey).toEqual(sealed.pairKey);
    const businessKeys: ConversationKeys = { mySide: sideOf(hiring.publicKey, opened.oneTimePublicKey), pairKeyRef: localId() };
    expect(businessKeys.mySide).not.toBe(applicantKeys.mySide);
    const startArgs = { id: localId(), openedFor: pid, keys: businessKeys, them: { name: null, address: null }, at: 2 };
    const admitted = unwrap(admitAndStart(emptyApplicantList(pid), opened, startArgs));
    let business = admitted.conversation;
    expect(admitted.repeatOf).toBeNull();
    expect(business.them.name).toBe("sam-rivera");
    expect(business.application).toEqual({ postingId: pid, role: "business", state: "sent", lastOfferId: null });
    expect(admitted.list.applicants).toEqual([{ oneTimeKey: oneTimeKeyText(opened.oneTimePublicKey), conversationId: business.id, name: "sam-rivera" }]);

    // The same parcel handed in again is the same application.
    const again = unwrap(await openApplication({ postingId: postingIdBytes(pid), hiring, kemSeed, parcel: sealed.parcel }));
    expect(admitAndStart(admitted.list, again, { ...startArgs, id: localId() })).toEqual({ ok: false, reason: { kind: "duplicate", conversationId: business.id } });

    // Back and forth, each side's message read in the other's slot.
    const exchange = (from: "applicant" | "business", m: Message) => {
      if (from === "business") {
        const counter = business.nextOut;
        business = unwrap(recordSent(business, m, counter, 10));
        const r = receive(applicant, counter, json(m), 11);
        expect(r.outcome).toEqual({ kind: "added" });
        applicant = r.conversation;
      } else {
        const counter = applicant.nextOut;
        applicant = unwrap(recordSent(applicant, m, counter, 10));
        const r = receive(business, counter, json(m), 11);
        expect(r.outcome).toEqual({ kind: "added" });
        business = r.conversation;
      }
      expect(applicant.application).toEqual({ ...business.application, role: "applicant" });
      return applicant.application?.state;
    };
    expect(exchange("business", msg("application_reply", { postingId: pid, reply: "seen", note: "" }))).toBe("seen");
    expect(exchange("applicant", text("Thank you."))).toBe("seen");
    expect(exchange("business", msg("interview", { postingId: pid, when: "Tuesday 10am", where: "The yard", note: "" }))).toBe("interview");
    const o = offer();
    expect(exchange("business", o)).toBe("offered");
    expect(applicant.application?.lastOfferId).toBe(o.id);
    // No message accepts. Each side reads its own record of the acceptance on chain.
    expect(canSend(applicant, { v: 1, id: messageId(++ids), kind: "accept", body: { postingId: pid, offerId: o.id, note: "" } })).toEqual({ ok: false, reason: "unknown_kind" });
    expect(recordAcceptance(applicant, "JobAccepted")).toEqual({ ok: false, reason: "wrong_record" });
    expect(recordAcceptance(business, "ReviewTicket")).toEqual({ ok: false, reason: "wrong_record" });
    applicant = unwrap(recordAcceptance(applicant, "ReviewTicket"));
    business = unwrap(recordAcceptance(business, "JobAccepted"));
    expect(applicant.application?.state).toBe("accepted");
    expect(business.application?.state).toBe("accepted");
    expect(canSend(applicant, msg("withdraw", { postingId: pid, note: "" }))).toEqual({ ok: false, reason: "illegal_transition" });
    expectKept(applicant);
    expectKept(business);
  });

  it("an application sealed to one posting but naming another is refused", async () => {
    const hiring = await generateKeyPair("session");
    const kemSeed = newKemSeed();
    const hiringKey = hybridOffer(hiring.publicKey, kemSeed);
    const lying = msg("application", applicationBody("sam-rivera", otherPid));
    const sealed = unwrap(await sealApplication({ postingId: postingIdBytes(pid), hiringKey, application: lying as never }));
    const opened = unwrap(await openApplication({ postingId: postingIdBytes(pid), hiring, kemSeed, parcel: sealed.parcel }));
    const args = { id: localId(), application: opened.application, openedFor: pid, keys, them: { name: null, address: null }, at: 1 };
    expect(startFromApplication(args)).toEqual({ ok: false, reason: "wrong_posting" });
    expect(admitAndStart(emptyApplicantList(pid), opened, args)).toEqual({ ok: false, reason: { kind: "refused", reason: "wrong_posting" } });
    expect(admitAndStart(emptyApplicantList(otherPid), opened, args)).toEqual({ ok: false, reason: { kind: "wrong_list" } });
  });

  it("refuses an application whose name is not the one given, or is reserved", () => {
    const args = (application: Message, them: Party) => ({ id: localId(), application, openedFor: pid, keys, them, at: 1 });
    expect(startFromApplication(args(msg("application", applicationBody("kalux")), { name: null, address: null }))).toEqual({ ok: false, reason: "reserved_name" });
    expect(startFromApplication(args(msg("application", applicationBody("kalux-hiring")), { name: null, address: null }))).toEqual({ ok: false, reason: "reserved_name" });
    expect(startFromApplication(args(msg("application", applicationBody()), { name: "lee-ortiz" as Name, address: null }))).toEqual({ ok: false, reason: "name_mismatch" });
    const kept = unwrap(startFromApplication(args(msg("application", applicationBody()), { name: "sam-rivera" as Name, address: RIDGE_ADDRESS })));
    expect(kept.them).toEqual({ name: "sam-rivera", address: RIDGE_ADDRESS });
    expect(startFromApplication({ ...args(msg("application", applicationBody()), ridge), at: -1 })).toEqual({ ok: false, reason: "bad_value" });
    expect(startFromApplication({ ...args(msg("application", applicationBody()), ridge), keys: { mySide: "low" } as never })).toEqual({ ok: false, reason: "bad_value" });
  });

  it("a step the other side may not take, or for another posting, is dropped", () => {
    const business = bothSides().business;
    expect(receive(business, 0, offer(), 2).outcome).toEqual({ kind: "dropped", reason: "illegal_transition" });
    expect(receive(business, 0, msg("withdraw", { postingId: otherPid, note: "" }), 2).outcome).toEqual({ kind: "dropped", reason: "wrong_posting" });
    expect(receive(business, 0, msg("application", applicationBody()), 2).outcome).toEqual({ kind: "dropped", reason: "illegal_transition" });
    const r = receive(business, 0, msg("withdraw", { postingId: pid, note: "" }), 2);
    expect(r.conversation.application?.state).toBe("withdrawn");
  });

  it("only an application starts a business's conversation, and only for its own posting is it recorded", () => {
    const args = { id: localId(), openedFor: pid, keys, them: ridge, at: 1 };
    expect(startFromApplication({ ...args, application: text() })).toEqual({ ok: false, reason: "not_an_application" });
    expect(startFromApplication({ ...args, application: { v: 1 } })).toEqual({ ok: false, reason: "malformed" });
    const draft = unwrap(startApplication(localId(), otherPid, ridge));
    expect(recordApplicationSent(draft, msg("application", applicationBody()), keys, 1)).toEqual({ ok: false, reason: "wrong_posting" });
    expect(recordApplicationSent(draft, text(), keys, 1)).toEqual({ ok: false, reason: "not_expected" });
    const fresh = unwrap(startApplication(localId(), pid, ridge));
    expect(recordApplicationSent(fresh, msg("application", applicationBody()), keys, 1.5)).toEqual({ ok: false, reason: "bad_value" });
    expect(recordApplicationSent(fresh, msg("application", applicationBody()), { mySide: "low", pairKeyRef: "x" } as never, 1)).toEqual({ ok: false, reason: "bad_value" });
    const sent = unwrap(recordApplicationSent(fresh, msg("application", applicationBody()), keys, 1));
    expect(recordApplicationSent(sent, msg("application", applicationBody()), keys, 2)).toEqual({ ok: false, reason: "illegal_transition" });
  });
});

describe("offers and crossing steps", () => {
  /** Both sides at "offered" on the offer `o1`. */
  function offered() {
    const sides = bothSides();
    const o1 = offer("$20 an hour.");
    expect(sides.exchange("business", o1)).toEqual({ kind: "added" });
    return { sides, o1 };
  }

  it("an applicant's decline names the offer it turns down; any other decline names none", () => {
    const { sides, o1 } = offered();
    expect(canSend(sides.applicant, decline(null))).toEqual({ ok: false, reason: "stale_offer" });
    expect(canSend(sides.applicant, decline(messageId(5)))).toEqual({ ok: false, reason: "stale_offer" });
    expect(canSend(sides.applicant, decline(o1.id)).ok).toBe(true);
    expect(canSend(sides.business, decline(o1.id))).toEqual({ ok: false, reason: "stale_offer" });
    expect(canSend(sides.business, decline(null)).ok).toBe(true);
    // Before any offer, a decline names none.
    const early = bothSides();
    early.exchange("business", msg("interview", { postingId: pid, when: "Monday", where: "Here", note: "" }));
    expect(canSend(early.applicant, decline(messageId(5)))).toEqual({ ok: false, reason: "stale_offer" });
    expect(early.exchange("applicant", decline(null))).toEqual({ kind: "added" });
    expect(early.business.application?.state).toBe("declined");
  });

  it("a newer offer replaces the older one, both sides track it, and the acceptance is read from the chain", () => {
    const { sides } = offered();
    const o2 = offer("$22 an hour.");
    expect(sides.exchange("business", o2)).toEqual({ kind: "added" });
    expect(sides.business.application?.lastOfferId).toBe(o2.id);
    expect(sides.applicant.application?.lastOfferId).toBe(o2.id);
    expect(sides.readAcceptance("applicant")).toBe("accepted");
    expect(sides.business.application?.state).toBe("offered");
    expect(sides.readAcceptance("business")).toBe("accepted");
    // Read again, it changes nothing.
    expect(sides.readAcceptance("business")).toBe("accepted");
    expectKept(sides.business);
    expectKept(sides.applicant);
  });

  it("an offer in an application's conversation names its posting; one outside a posting is refused there, and its twin is taken", () => {
    const sides = bothSides();
    expect(canSend(sides.business, offer("$20 an hour.", null))).toEqual({ ok: false, reason: "wrong_posting" });
    expect(canSend(sides.business, offer("$20 an hour.", otherPid))).toEqual({ ok: false, reason: "wrong_posting" });
    expect(canSend(sides.business, offer("$20 an hour.", pid)).ok).toBe(true);
    expect(receive(sides.applicant, 0, json(offer("$20 an hour.", null)), 2).outcome).toEqual({ kind: "dropped", reason: "wrong_posting" });
  });

  it("an offer outside a posting is kept in a conversation begun with a hello, and moves nothing", () => {
    const c = connected();
    const o = offer("Two coats, paint included.", null);
    const r = receive(c, 0, json(o), 3);
    expect(r.outcome).toEqual({ kind: "added" });
    expect(r.conversation.application).toBeNull();
    expect(r.conversation.messages.at(-1)?.message).toEqual(o);
    expect(recordAcceptance(r.conversation, "ReviewTicket")).toEqual({ ok: false, reason: "not_expected" });
    expectKept(r.conversation);
  });

  it.each(["close first", "acceptance first"])("a close that crosses the acceptance on chain is kept as a conflict, and the chain wins on both sides (%s)", (order) => {
    const { sides } = offered();
    const close = sides.send("business", msg("application_reply", { postingId: pid, reply: "closed", note: "" }));
    expect(sides.business.application?.state).toBe("closed");
    if (order === "close first") expect(sides.deliver("applicant", close)).toEqual({ kind: "added" });
    expect(sides.readAcceptance("applicant")).toBe("accepted");
    if (order === "acceptance first") {
      expect(sides.deliver("applicant", close)).toEqual({ kind: "conflict", reason: "crossed" });
      expect(sides.applicant.messages.at(-1)?.conflict).toBe("crossed");
    }
    // The business closed it, and then read JobAccepted: the offer could not be withdrawn, so it was accepted.
    expect(sides.readAcceptance("business")).toBe("accepted");
    expect(sides.applicant.application?.state).toBe("accepted");
    expectKept(sides.business);
    expectKept(sides.applicant);
  });

  it("a draft is never accepted, and a record of the other side's is refused", () => {
    const draft = unwrap(startApplication(localId(), pid, ridge));
    expect(recordAcceptance(draft, "ReviewTicket")).toEqual({ ok: false, reason: "illegal_transition" });
    const { sides } = offered();
    expect(recordAcceptance(sides.applicant, "JobAccepted")).toEqual({ ok: false, reason: "wrong_record" });
    expect(recordAcceptance(sides.applicant, "ReviewTicket").ok).toBe(true);
  });

  it("a decline of an older offer is still a decline", () => {
    const { sides, o1 } = offered();
    const no = sides.send("applicant", decline(o1.id));
    sides.send("business", offer("$30 an hour."));
    expect(sides.deliver("business", no)).toEqual({ kind: "added" });
    expect(sides.business.application?.state).toBe("declined");
  });

  it("a step its sender's role never takes is dropped, not kept as a conflict", () => {
    const { sides } = offered();
    expect(receive(sides.business, 1, offer(), 2).outcome).toEqual({ kind: "dropped", reason: "illegal_transition" });
    expect(receive(sides.applicant, 1, msg("withdraw", { postingId: pid, note: "" }), 2).outcome).toEqual({ kind: "dropped", reason: "illegal_transition" });
  });

  it("a stored conflict reads back only as a crossing: an accept's stale offer is no longer one", () => {
    const { sides } = offered();
    const kept = json(sides.applicant);
    const last = kept.messages.at(-1) as unknown as Record<string, unknown>;
    last.conflict = "crossed";
    expect(parseConversation(kept).ok).toBe(true);
    last.conflict = "stale_offer";
    expect(parseConversation(kept)).toEqual({ ok: false, reason: "damaged" });
  });
});

describe("the duplicate-application rule", () => {
  const key = async () => (await generateKeyPair("session")).publicKey;

  it("the same one-time key is the same application; the same name with a new key is a repeat", async () => {
    const k1 = await key();
    const k2 = await key();
    const k3 = await key();
    const c1 = localId();
    let list = unwrap(addApplicant(emptyApplicantList(pid), { oneTimeKey: oneTimeKeyText(k1) as string, conversationId: c1, name: "sam-rivera" as Name }));
    expect(admitApplication(list, k1, "sam-rivera" as Name)).toEqual({ kind: "duplicate", conversationId: c1 });
    expect(admitApplication(list, k1, "lee-ortiz" as Name)).toEqual({ kind: "duplicate", conversationId: c1 });
    expect(admitApplication(list, k2, "sam-rivera" as Name)).toEqual({ kind: "repeat", conversationId: c1 });
    expect(admitApplication(list, k3, "lee-ortiz" as Name)).toEqual({ kind: "new" });
    expect(admitApplication(list, new Uint8Array(33), "lee-ortiz" as Name)).toEqual({ kind: "bad_key" });
    // admitAndStart reports the repeat and adds it beside the first.
    const repeat = unwrap(admitAndStart(list, { application: msg("application", applicationBody()), oneTimePublicKey: k2 }, { id: localId(), openedFor: pid, keys, them: { name: null, address: null }, at: 1 }));
    expect(repeat.repeatOf).toBe(c1);
    expect(repeat.list.applicants).toHaveLength(2);
    list = unwrap(addApplicant(list, { oneTimeKey: oneTimeKeyText(k2) as string, conversationId: localId(), name: "sam-rivera" as Name }));
    expect(addApplicant(list, { oneTimeKey: oneTimeKeyText(k1) as string, conversationId: localId(), name: "lee-ortiz" as Name })).toEqual({ ok: false, reason: "duplicate" });
    expect(addApplicant(list, { oneTimeKey: oneTimeKeyText(k3) as string, conversationId: c1, name: "lee-ortiz" as Name })).toEqual({ ok: false, reason: "duplicate" });
    expect(addApplicant(list, { oneTimeKey: "abc", conversationId: localId(), name: "lee-ortiz" as Name })).toEqual({ ok: false, reason: "bad_value" });
    expect(unwrap(parseApplicantList(JSON.parse(JSON.stringify(list))))).toEqual(list);
  });

  it("a full list takes no one new", () => {
    const k = oneTimeKeyText(BASE_POINT) as string;
    const full = { v: 1 as const, postingId: pid, applicants: Array.from({ length: MAX_APPLICANTS }, (_, i) => ({ oneTimeKey: `${k}${i}`, conversationId: localId(), name: "sam-rivera" as Name })) };
    expect(admitApplication(full, Uint8Array.from([2, ...BASE_POINT.subarray(1)]), "lee-ortiz" as Name)).toEqual({ kind: "full" });
  });

  it("reads back only a list it could have made", async () => {
    const k = oneTimeKeyText(await key()) as string;
    const good = { v: 1, postingId: pid, applicants: [{ oneTimeKey: k, conversationId: localId(), name: "sam-rivera" }] };
    expect(parseApplicantList(good).ok).toBe(true);
    for (const bad of [
      null,
      { ...good, v: 2 },
      { ...good, extra: 1 },
      { ...good, applicants: [...good.applicants, ...good.applicants] },
      { ...good, applicants: [{ ...good.applicants[0], name: "Sam" }] },
      { ...good, applicants: [{ ...good.applicants[0], more: 1 }] },
    ])
      expect(parseApplicantList(bad)).toEqual({ ok: false, reason: "damaged" });
  });
});

describe("keeping a conversation", () => {
  it("round-trips through JSON, and refuses anything else", () => {
    let c = connected();
    c = receive(c, 2, text(), 5).conversation;
    expect(unwrap(parseConversation(JSON.parse(JSON.stringify(c))))).toEqual(c);
    const raw = JSON.parse(JSON.stringify(c));
    for (const bad of [
      { ...raw, v: 2 },
      { ...raw, extra: true },
      { ...raw, id: "x" },
      { ...raw, link: "chat" },
      { ...raw, nextOut: -1 },
      { ...raw, incoming: { nextIn: 1, gaps: [4] } },
      { ...raw, hello: { status: "friends" } },
      { ...raw, hello: { status: "blocked" } },
      { ...raw, hello: { status: "blocked", was: { status: "blocked", was: { status: "connected" } } } },
      { ...raw, keys: { mySide: "middle", pairKeyRef: raw.keys.pairKeyRef } },
      { ...raw, them: { name: "Ridge Homes", address: null } },
      { ...raw, them: { name: null, address: "aleo1short" } },
      { ...raw, link: "application", application: null },
      { ...raw, messages: [...raw.messages, raw.messages[0]] },
      { ...raw, messages: [{ ...raw.messages[0], at: -1 }] },
      { ...raw, messages: [{ ...raw.messages[1], conflict: "maybe" }] },
      { ...raw, messages: [{ ...raw.messages[0], conflict: "crossed" }] },
    ])
      expect(parseConversation(bad)).toEqual({ ok: false, reason: "damaged" });
  });

  it("holds at most a full collection; pageOut moves exactly one page of the oldest", () => {
    let c = connected();
    expect(pageOut(c)).toBeNull();
    for (let i = c.messages.length; i < MAX_CONVERSATION_MESSAGES; i++) c = unwrap(recordSent(c, text(), c.nextOut, i));
    expect(c.messages).toHaveLength(MAX_CONVERSATION_MESSAGES);
    expectKept(c);
    // Full: nothing more is added, and the slots wait.
    expect(recordSent(c, text(), c.nextOut, 1)).toEqual({ ok: false, reason: "needs_page_out" });
    expect(canSend(c, text())).toEqual({ ok: false, reason: "needs_page_out" });
    expect(addNote(c, msg("note", { text: "x" }), 1)).toEqual({ ok: false, reason: "needs_page_out" });
    expect(receive(c, 0, text(), 1)).toEqual({ conversation: c, outcome: { kind: "needs_page_out" } });
    expect(slotsToRead(c)).toEqual([]);
    const split = pageOut(c);
    expect(split?.page).toHaveLength(PAGE_MESSAGES);
    expect(split?.conversation.messages).toHaveLength(MAX_KEPT_MESSAGES);
    expect([...(split?.page ?? []), ...(split?.conversation.messages ?? [])]).toEqual(c.messages);
    expect(pageOut(split?.conversation as Conversation)).toBeNull();
  });

  it("receiving and paging out a thousand times gives pages of one size, and every value reads back", () => {
    let c = connected();
    const pages: number[] = [];
    let page = 0;
    for (let i = 0; i < 1_000; i++) {
      const r = receive(c, c.incoming.nextIn, text(`Message ${i}.`), i);
      expect(r.outcome).toEqual({ kind: "added" });
      c = r.conversation;
      const split = pageOut(c);
      if (split) {
        pages.push(split.page.length);
        const read = readCollection(conversationPageCollection(c.id, page), { v: 1, conversationId: c.id, page, messages: json(split.page) });
        expect(read.ok).toBe(true);
        page++;
        c = split.conversation;
      }
      expect(c.messages.length).toBeLessThan(MAX_CONVERSATION_MESSAGES);
    }
    expect(pages).toEqual([PAGE_MESSAGES, PAGE_MESSAGES, PAGE_MESSAGES, PAGE_MESSAGES]);
    expectKept(c);
  });
});

describe("whatever the reducers give back reads back (seeded)", () => {
  const steps = ["send", "send_skip", "note", "receive", "receive_junk", "receive_held", "unreadable", "block", "unblock", "page", "bad_time", "flow_in", "flow_out", "acceptance"] as const;
  const flowKinds = ["application_reply", "interview", "offer", "decline", "withdraw"] as const;

  function flowMessage(rand: () => number, c: Conversation): Message {
    const kind = pick(rand, flowKinds);
    const last = c.application?.lastOfferId ?? messageId(++ids);
    switch (kind) {
      case "application_reply":
        return msg(kind, { postingId: pid, reply: pick(rand, ["seen", "closed"]), note: "" });
      case "interview":
        return msg(kind, { postingId: pid, when: "Monday", where: "Here", note: "" });
      case "offer":
        return offer();
      case "decline":
        return decline(rand() < 0.5 ? null : last);
      default:
        return msg(kind, { postingId: pid, note: "" });
    }
  }

  it.each([1, 2, 3, 4, 5, 6, 7, 8])("seed %i", (seed) => {
    const rand = seeded(seed);
    let c = seed % 2 === 0 ? connected() : bothSides()[seed % 4 === 1 ? "business" : "applicant"];
    for (let i = 0; i < 400; i++) {
      const at = i;
      const step = pick(rand, steps);
      switch (step) {
        case "send": {
          const r = recordSent(c, text(), c.nextOut, at);
          if (r.ok) c = r.value;
          break;
        }
        case "send_skip": {
          const r = recordSent(c, c.messages.length > 0 && rand() < 0.3 ? (c.messages[0]?.message as Message) : text(), c.nextOut + intBelow(rand, 3), at);
          if (r.ok) c = r.value;
          break;
        }
        case "note": {
          const r = addNote(c, msg("note", { text: "A note." }), rand() < 0.1 ? 0.5 : at);
          if (r.ok) c = r.value;
          break;
        }
        case "receive":
          c = receive(c, c.incoming.nextIn + intBelow(rand, 10) - 2, text(), at).conversation;
          break;
        case "receive_junk":
          c = receive(c, c.incoming.nextIn, pick(rand, [null, {}, { v: 1 }, hello(), msg("note", { text: "x" })]), at).conversation;
          break;
        case "receive_held":
          if (c.messages.length > 0) c = receive(c, c.incoming.nextIn, json(pick(rand, c.messages).message), at).conversation;
          break;
        case "unreadable":
          c = markUnreadable(c, c.incoming.nextIn + intBelow(rand, 3)).conversation;
          break;
        case "block":
        case "unblock": {
          const r = changeHello(c, step);
          if (r.ok) c = r.value;
          break;
        }
        case "page": {
          const split = pageOut(c);
          if (split) c = split.conversation;
          break;
        }
        case "bad_time":
          c = receive(c, c.incoming.nextIn, text(), -1).conversation;
          break;
        case "flow_in":
          if (c.application) c = receive(c, c.incoming.nextIn, flowMessage(rand, c), at).conversation;
          break;
        case "acceptance": {
          const r = recordAcceptance(c, pick(rand, ["ReviewTicket", "JobAccepted"] as const));
          if (r.ok) c = r.value;
          break;
        }
        case "flow_out": {
          if (!c.application) break;
          const r = recordSent(c, flowMessage(rand, c), c.nextOut, at);
          if (r.ok) c = r.value;
          break;
        }
      }
      expectKept(c);
    }
  });
});
