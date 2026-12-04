import { MAX_MESSAGE_BYTES, open, seal, toBase64Url } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import {
  MAX_NOTE_BYTES,
  MAX_TERMS_BYTES,
  MAX_TEXT_BYTES,
  MESSAGE_KINDS,
  type Message,
  type MessageKind,
  makeMessage,
  messageBytes,
  parseMessage,
  postingOf,
} from "./message";
import { MAX_RESUME_FACTS, MAX_RESUME_TEXT_BYTES } from "./resume";
import { BASE_POINT, messageId, postingId } from "./test_support";

const pid = postingId(7);

/** One valid body for each kind. */
export const BODIES: { readonly [K in MessageKind]: unknown } = {
  text: { text: "Hello there." },
  application: { postingId: pid, name: "sam-rivera", note: "I can start Monday.", facts: [{ kind: "skill", fields: { name: "Framing" } }] },
  application_reply: { postingId: pid, reply: "seen", note: "" },
  interview: { postingId: pid, when: "Tuesday 10am", where: "The yard on 3rd St", note: "" },
  offer: { postingId: pid, terms: "$24 an hour, 40 hours." },
  accept: { postingId: pid, offerId: messageId(3), note: "" },
  decline: { postingId: pid, offerId: null, note: "Thank you." },
  withdraw: { postingId: pid, note: "" },
  hello: { name: "ridge-homes", accountKind: "business", publicKey: toBase64Url(BASE_POINT), line: "We saw your request." },
  note: { text: "The posting was closed." },
};

const wire = (kind: MessageKind, body: unknown = BODIES[kind], over: Record<string, unknown> = {}) => ({ v: 1, id: messageId(1), kind, body, ...over });

describe("parseMessage", () => {
  it.each(MESSAGE_KINDS.map((k) => [k]))("accepts a valid %s", (kind) => {
    const r = parseMessage(wire(kind));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toEqual(wire(kind));
  });

  it("copies what it accepts, sharing nothing with the input", () => {
    const raw = wire("text");
    const r = parseMessage(raw);
    (raw.body as { text: string }).text = "changed";
    expect(r.ok && (r.value.body as { text: string }).text).toBe("Hello there.");
  });

  it.each<[string, unknown, string]>([
    ["not an object", "hello", "malformed"],
    ["null", null, "malformed"],
    ["a list", [], "malformed"],
    ["no id", { v: 1, kind: "text", body: BODIES.text }, "malformed"],
    ["a bad id", wire("text", BODIES.text, { id: "xyz" }), "malformed"],
    ["an all-zero id", wire("text", BODIES.text, { id: "0".repeat(32) }), "malformed"],
    ["an extra outer field", wire("text", BODIES.text, { sentAt: 5 }), "malformed"],
    ["a body that is not an object", wire("text", "hi"), "malformed"],
    ["an unknown kind", wire("payment" as MessageKind, {}), "unknown_kind"],
    ["a kind on the prototype", wire("toString" as MessageKind, {}), "unknown_kind"],
    ["version 2", wire("text", BODIES.text, { v: 2 }), "unsupported_version"],
    ["version as text", wire("text", BODIES.text, { v: "1" }), "unsupported_version"],
    ["text too long", wire("text", { text: "a".repeat(MAX_TEXT_BYTES + 1) }), "bad_body"],
    ["empty text", wire("text", { text: "" }), "bad_body"],
    ["text not trimmed", wire("text", { text: " hi" }), "bad_body"],
    ["an extra body field", wire("text", { text: "hi", html: "<b>" }), "bad_body"],
    ["an application with a bad name", wire("application", { ...(BODIES.application as object), name: "Sam" }), "bad_body"],
    ["an application with a bad posting id", wire("application", { ...(BODIES.application as object), postingId: "1" }), "bad_body"],
    ["an application with a bad fact", wire("application", { ...(BODIES.application as object), facts: [{ kind: "skill", fields: {} }] }), "bad_body"],
    ["an application with too many facts", wire("application", { ...(BODIES.application as object), facts: Array(MAX_RESUME_FACTS + 1).fill({ kind: "skill", fields: { name: "x" } }) }), "bad_body"],
    ["an application with a sparse fact list", wire("application", { ...(BODIES.application as object), facts: [, { kind: "skill", fields: { name: "x" } }] }), "bad_body"],
    ["a reply outside its list", wire("application_reply", { postingId: pid, reply: "hired", note: "" }), "bad_body"],
    ["an interview with no time", wire("interview", { postingId: pid, when: "", where: "x", note: "" }), "bad_body"],
    ["an offer over its limit", wire("offer", { postingId: pid, terms: "a".repeat(MAX_TERMS_BYTES + 1) }), "bad_body"],
    ["a note over its limit", wire("decline", { postingId: pid, offerId: null, note: "a".repeat(MAX_NOTE_BYTES + 1) }), "bad_body"],
    ["an accept that names no offer", wire("accept", { postingId: pid, note: "" }), "bad_body"],
    ["an accept whose offer id is null", wire("accept", { postingId: pid, offerId: null, note: "" }), "bad_body"],
    ["an accept whose offer id is not an id", wire("accept", { postingId: pid, offerId: "o1", note: "" }), "bad_body"],
    ["a decline with no offer field", wire("decline", { postingId: pid, note: "" }), "bad_body"],
    ["a hello with a key that is not one", wire("hello", { ...(BODIES.hello as object), publicKey: toBase64Url(new Uint8Array(33)) }), "bad_body"],
    ["a hello from an unknown kind", wire("hello", { ...(BODIES.hello as object), accountKind: "customer" }), "bad_body"],
    ["a prototype key in a body", JSON.parse(`{"v":1,"id":"${messageId(1)}","kind":"text","body":{"text":"hi","__proto__":{"x":1}}}`), "bad_body"],
  ])("refuses %s", (_, raw, reason) => {
    expect(parseMessage(raw)).toEqual({ ok: false, reason });
  });

  it("never throws, whatever it is given", () => {
    const strange: unknown[] = [undefined, 0, Symbol("x"), () => 1, new Map(), Object.create(null), { v: 1n }, new Proxy({}, { get: () => { throw new Error("trap"); } })];
    for (const v of strange) expect(() => parseMessage(v)).not.toThrow();
  });
});

describe("makeMessage", () => {
  it("builds a message a reader accepts, or says why not", () => {
    const made = makeMessage(messageId(2), "offer", BODIES.offer as Message<"offer">["body"]);
    expect(made.ok).toBe(true);
    expect(makeMessage(messageId(2), "offer", { postingId: pid, terms: "" })).toEqual({ ok: false, reason: "bad_body" });
  });
});

describe("postingOf", () => {
  it("names the posting for the kinds that carry one", () => {
    for (const kind of MESSAGE_KINDS) {
      const r = parseMessage(wire(kind));
      if (!r.ok) throw new Error(kind);
      expect(postingOf(r.value)).toBe(["text", "hello", "note"].includes(kind) ? null : pid);
    }
  });
});

describe("sizes fit the envelope", () => {
  it("the largest message of every kind, written to be as long as JSON can make it, is under the envelope's limit", () => {
    // A quote or a backslash takes two bytes in JSON; every text is filled with them.
    const q = (bytes: number) => '"'.repeat(bytes);
    // 50 facts of 240 bytes of text each (120 + 113 + the 7 of the month): the resume's whole limit of 12,000 bytes.
    const fit = Array.from({ length: 50 }, () => ({ kind: "experience", fields: { role: q(120), employer: q(113), place: "", from: "2020-01", to: "", summary: "" } }));
    const largest: Record<MessageKind, unknown> = {
      text: { text: q(MAX_TEXT_BYTES) },
      application: { postingId: pid, name: "a".repeat(31), note: q(MAX_NOTE_BYTES), facts: fit },
      application_reply: { postingId: pid, reply: "closed", note: q(MAX_NOTE_BYTES) },
      interview: { postingId: pid, when: q(200), where: q(200), note: q(MAX_NOTE_BYTES) },
      offer: { postingId: pid, terms: q(MAX_TERMS_BYTES) },
      accept: { postingId: pid, offerId: messageId(3), note: q(MAX_NOTE_BYTES) },
      decline: { postingId: pid, offerId: messageId(3), note: q(MAX_NOTE_BYTES) },
      withdraw: { postingId: pid, note: q(MAX_NOTE_BYTES) },
      hello: { name: "a".repeat(31), accountKind: "business", publicKey: toBase64Url(BASE_POINT), line: q(300) },
      note: { text: q(500) },
    };
    expect(50 * 240).toBe(MAX_RESUME_TEXT_BYTES);
    for (const kind of MESSAGE_KINDS) {
      const raw = wire(kind, largest[kind]);
      const r = parseMessage(raw);
      expect(r.ok, kind).toBe(true);
      expect(messageBytes(raw), kind).toBeLessThan(MAX_MESSAGE_BYTES);
    }
  });

  it("a message seals and opens through the crypto package's envelope", async () => {
    const pairKey = new Uint8Array(32).fill(9);
    const raw = wire("application");
    const sealed = await seal(pairKey, { writer: "low", counter: 0 }, raw);
    const opened = await open(pairKey, { writer: "low", counter: 0 }, sealed.envelope);
    expect(opened.ok).toBe(true);
    if (opened.ok) expect(parseMessage(opened.value)).toEqual({ ok: true, value: raw });
  });
});
