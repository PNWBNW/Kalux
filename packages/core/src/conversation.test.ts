import { generateKeyPair, openApplication, sealApplication, sideOf, toBase64Url } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import { addApplicant, admitApplication, emptyApplicantList, MAX_APPLICANTS, oneTimeKeyText, parseApplicantList } from "./applicants";
import {
  type Conversation,
  type ConversationKeys,
  MAX_KEPT_MESSAGES,
  type Party,
  addNote,
  canSend,
  changeHello,
  markUnreadable,
  pageOut,
  parseConversation,
  receive,
  receiveHello,
  recordApplicationSent,
  recordHelloSent,
  recordSent,
  sendSlot,
  setKeys,
  slotsToRead,
  startApplication,
  startFromApplication,
  startWithHello,
} from "./conversation";
import { postingIdBytes } from "./ids";
import { type Message, type MessageKind, makeMessage } from "./message";
import type { Name } from "./names";
import { BASE_POINT, intBelow, localId, messageId, postingId, seeded } from "./test_support";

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
const hello = (name = "ridge-homes") => msg("hello", { name, accountKind: "business", publicKey: toBase64Url(BASE_POINT), line: "" });

function unwrap<T>(r: { ok: true; value: T } | { ok: false; reason: unknown }): T {
  if (!r.ok) throw new Error(`expected ok, got ${String(r.reason)}`);
  return r.value;
}

/** Two accounts that have said hello both ways and agreed the pair key. */
function connected(): Conversation {
  let c = startWithHello(localId(), ridge);
  c = unwrap(recordHelloSent(c, hello("sam-rivera"), 1));
  c = receiveHello(c, hello(), 2).conversation;
  return unwrap(setKeys(c, keys));
}

describe("the hello", () => {
  it("both hellos connect the two; then keys are set and slots open", () => {
    let c = startWithHello(localId(), ridge);
    expect(sendSlot(c)).toBeNull();
    expect(slotsToRead(c)).toEqual([]);
    expect(setKeys(c, keys)).toEqual({ ok: false, reason: "not_connected" });
    c = unwrap(recordHelloSent(c, hello("sam-rivera"), 1));
    expect(c.hello).toEqual({ status: "requested", by: "me" });
    const r = receiveHello(c, hello(), 2);
    expect(r.outcome).toEqual({ kind: "added" });
    expect(r.conversation.hello).toEqual({ status: "connected" });
    c = unwrap(setKeys(r.conversation, keys));
    expect(setKeys(c, keys)).toEqual({ ok: false, reason: "keys_already_set" });
    expect(sendSlot(c)).toEqual({ writer: "low", counter: 0 });
    expect(slotsToRead(c).slice(0, 2)).toEqual([
      { writer: "high", counter: 0 },
      { writer: "high", counter: 1 },
    ]);
  });

  it("takes the name from the first hello of an account found by address", () => {
    const c = startWithHello(localId(), { name: null, address: null });
    const r = receiveHello(c, hello("pine-cleaning"), 1);
    expect(r.conversation.them.name).toBe("pine-cleaning");
    expect(r.conversation.hello).toEqual({ status: "requested", by: "them" });
  });

  it.each<[string, (c: Conversation) => unknown, string]>([
    ["a hello from another name", () => hello("ridge-homez"), "not_expected"],
    ["something that is not a hello", () => text(), "not_expected"],
    ["something that is not a message", () => ({ v: 1 }), "malformed"],
  ])("drops %s", (_, make, reason) => {
    const c = startWithHello(localId(), ridge);
    const r = receiveHello(c, make(c), 1);
    expect(r).toEqual({ conversation: c, outcome: { kind: "dropped", reason } });
  });

  it("the same hello twice is a duplicate; a new hello once connected is refused", () => {
    const c0 = startWithHello(localId(), ridge);
    const h = hello();
    const r1 = receiveHello(c0, h, 1);
    expect(receiveHello(r1.conversation, h, 2).outcome).toEqual({ kind: "duplicate" });
    const c = connected();
    expect(receiveHello(c, hello(), 3)).toEqual({ conversation: c, outcome: { kind: "dropped", reason: "illegal_transition" } });
  });

  it("a blocked account's hellos and slots are dropped; unblocking goes back to strangers", () => {
    let c = unwrap(changeHello(connected(), "block"));
    expect(receiveHello(c, hello(), 1).outcome).toEqual({ kind: "dropped", reason: "blocked" });
    expect(slotsToRead(c)).toEqual([]);
    expect(receive(c, 0, text(), 1).outcome).toEqual({ kind: "dropped", reason: "blocked" });
    expect(canSend(c, text())).toEqual({ ok: false, reason: "blocked" });
    c = unwrap(changeHello(c, "unblock"));
    expect(c.hello).toEqual({ status: "stranger" });
  });

  it("an application conversation takes no hello", () => {
    const c = startApplication(localId(), pid, ridge);
    expect(receiveHello(c, hello(), 1).outcome).toEqual({ kind: "dropped", reason: "not_expected" });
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
    expect(canSend(c, msg("offer", { postingId: pid, terms: "x" }))).toEqual({ ok: false, reason: "not_expected" });
    expect(canSend(c, { v: 1 })).toEqual({ ok: false, reason: "malformed" });
    expect(canSend(startWithHello(localId(), ridge), text())).toEqual({ ok: false, reason: "no_keys" });
    expect(canSend({ ...c, nextOut: 0x1_0000_0000 }, text())).toEqual({ ok: false, reason: "counters_used_up" });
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
  });

  it.each<[string, unknown, string]>([
    ["not a message", { hello: "there" }, "malformed"],
    ["an unknown kind", { v: 1, id: messageId(5), kind: "payment", body: {} }, "unknown_kind"],
    ["a newer version", { v: 2, id: messageId(5), kind: "text", body: { text: "x" } }, "unsupported_version"],
    ["a bad body", { v: 1, id: messageId(5), kind: "text", body: { text: "" } }, "bad_body"],
    ["a hello in a slot", "hello", "hello_in_slot"],
    ["a note in a slot", "note", "local_only"],
    ["an application step with no application", "offer", "not_expected"],
  ])("drops %s, and uses up its slot", (_, raw, reason) => {
    const made = raw === "hello" ? hello() : raw === "note" ? msg("note", { text: "x" }) : raw === "offer" ? msg("offer", { postingId: pid, terms: "x" }) : raw;
    const c = connected();
    const r = receive(c, 0, made, 1);
    expect(r.outcome).toEqual({ kind: "dropped", reason });
    expect(r.conversation.incoming.nextIn).toBe(1);
    expect(r.conversation.messages).toEqual(c.messages);
    expect(receive(r.conversation, 0, text(), 2).outcome).toEqual({ kind: "duplicate" });
  });

  it("before the two are connected, slot messages are dropped", () => {
    let c = startWithHello(localId(), ridge);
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
  const applicationBody = (name = "sam-rivera") => ({ postingId: pid, name, note: "I can start Monday.", facts: [{ kind: "skill", fields: { name: "Framing" } }] });

  it("applies, is opened once, and runs through to an accepted offer", async () => {
    const hiring = await generateKeyPair("session");

    // The applicant.
    let applicant = startApplication(localId(), pid, ridge);
    expect(applicant.application?.state).toBe("drafted");
    const application = msg("application", applicationBody());
    const sealed = unwrap(await sealApplication({ postingId: postingIdBytes(pid), hiringPublicKey: hiring.publicKey, application: application as never }));
    const applicantKeys: ConversationKeys = { mySide: sideOf(sealed.oneTimePublicKey, hiring.publicKey), pairKeyRef: localId() };
    applicant = unwrap(recordApplicationSent(applicant, application, applicantKeys, 1));
    expect(applicant.application?.state).toBe("sent");

    // The business.
    const opened = unwrap(await openApplication({ postingId: postingIdBytes(pid), hiring, parcel: sealed.parcel }));
    expect(opened.pairKey).toEqual(sealed.pairKey);
    let list = emptyApplicantList(pid);
    expect(admitApplication(list, opened.oneTimePublicKey, "sam-rivera" as Name)).toEqual({ kind: "new" });
    const businessKeys: ConversationKeys = { mySide: sideOf(hiring.publicKey, opened.oneTimePublicKey), pairKeyRef: localId() };
    expect(businessKeys.mySide).not.toBe(applicantKeys.mySide);
    let business = unwrap(startFromApplication(localId(), opened.application, businessKeys, { name: null, address: null }, 2));
    expect(business.them.name).toBe("sam-rivera");
    expect(business.application).toEqual({ postingId: pid, role: "business", state: "sent" });
    list = unwrap(addApplicant(list, { oneTimeKey: oneTimeKeyText(opened.oneTimePublicKey) as string, conversationId: business.id, name: "sam-rivera" as Name }));

    // The same parcel handed in again is the same application.
    const again = unwrap(await openApplication({ postingId: postingIdBytes(pid), hiring, parcel: sealed.parcel }));
    expect(admitApplication(list, again.oneTimePublicKey, "sam-rivera" as Name)).toEqual({ kind: "duplicate", conversationId: business.id });

    // Back and forth, each side's message read in the other's slot.
    const exchange = (from: "applicant" | "business", m: Message) => {
      if (from === "business") {
        const counter = business.nextOut;
        business = unwrap(recordSent(business, m, counter, 10));
        const r = receive(applicant, counter, JSON.parse(JSON.stringify(m)), 11);
        expect(r.outcome).toEqual({ kind: "added" });
        applicant = r.conversation;
      } else {
        const counter = applicant.nextOut;
        applicant = unwrap(recordSent(applicant, m, counter, 10));
        const r = receive(business, counter, JSON.parse(JSON.stringify(m)), 11);
        expect(r.outcome).toEqual({ kind: "added" });
        business = r.conversation;
      }
      expect(applicant.application?.state).toBe(business.application?.state);
      return applicant.application?.state;
    };
    expect(exchange("business", msg("application_reply", { postingId: pid, reply: "seen", note: "" }))).toBe("seen");
    expect(exchange("applicant", text("Thank you."))).toBe("seen");
    expect(exchange("business", msg("interview", { postingId: pid, when: "Tuesday 10am", where: "The yard", note: "" }))).toBe("interview");
    expect(exchange("business", msg("offer", { postingId: pid, terms: "$24 an hour." }))).toBe("offered");
    expect(canSend(business, msg("accept", { postingId: pid, note: "" }))).toEqual({ ok: false, reason: "illegal_transition" });
    expect(exchange("applicant", msg("accept", { postingId: pid, note: "" }))).toBe("accepted");
    expect(canSend(applicant, msg("withdraw", { postingId: pid, note: "" }))).toEqual({ ok: false, reason: "illegal_transition" });
  });

  it("a step the other side may not take, or for another posting, is dropped", () => {
    const business = unwrap(
      startFromApplication(localId(), msg("application", applicationBody()), keys, { name: null, address: null }, 1),
    );
    expect(receive(business, 0, msg("offer", { postingId: pid, terms: "x" }), 2).outcome).toEqual({ kind: "dropped", reason: "illegal_transition" });
    expect(receive(business, 0, msg("withdraw", { postingId: otherPid, note: "" }), 2).outcome).toEqual({ kind: "dropped", reason: "wrong_posting" });
    const r = receive(business, 0, msg("withdraw", { postingId: pid, note: "" }), 2);
    expect(r.conversation.application?.state).toBe("withdrawn");
    expect(receive(r.conversation, 1, msg("accept", { postingId: pid, note: "" }), 3).outcome).toEqual({ kind: "dropped", reason: "illegal_transition" });
  });

  it("only an application starts a business's conversation, and only for its own posting is it recorded", () => {
    expect(startFromApplication(localId(), text(), keys, ridge, 1)).toEqual({ ok: false, reason: "not_an_application" });
    expect(startFromApplication(localId(), { v: 1 }, keys, ridge, 1)).toEqual({ ok: false, reason: "malformed" });
    const draft = startApplication(localId(), otherPid, ridge);
    expect(recordApplicationSent(draft, msg("application", applicationBody()), keys, 1)).toEqual({ ok: false, reason: "wrong_posting" });
    expect(recordApplicationSent(draft, text(), keys, 1)).toEqual({ ok: false, reason: "not_expected" });
    const sent = unwrap(recordApplicationSent(startApplication(localId(), pid, ridge), msg("application", applicationBody()), keys, 1));
    expect(recordApplicationSent(sent, msg("application", applicationBody()), keys, 2)).toEqual({ ok: false, reason: "illegal_transition" });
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
      { ...raw, keys: { mySide: "middle", pairKeyRef: raw.keys.pairKeyRef } },
      { ...raw, them: { name: "Ridge Homes", address: null } },
      { ...raw, them: { name: null, address: "aleo1short" } },
      { ...raw, link: "application", application: null },
      { ...raw, messages: [...raw.messages, raw.messages[0]] },
      { ...raw, messages: [{ ...raw.messages[0], at: -1 }] },
    ])
      expect(parseConversation(bad)).toEqual({ ok: false, reason: "damaged" });
  });

  it("pages out the oldest messages past the kept number", () => {
    let c = connected();
    expect(pageOut(c)).toBeNull();
    for (let i = 0; i < MAX_KEPT_MESSAGES + 5; i++) c = unwrap(recordSent(c, text(), i, i));
    const split = pageOut(c);
    expect(split?.conversation.messages).toHaveLength(MAX_KEPT_MESSAGES);
    expect(split?.page).toHaveLength(7);
    expect([...(split?.page ?? []), ...(split?.conversation.messages ?? [])]).toEqual(c.messages);
  });
});
