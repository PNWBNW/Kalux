import { HYBRID_OFFER_BYTES, MAX_MESSAGE_BYTES, encodeRecord, open, seal, toBase64Url } from "@kalux/crypto";
import { CREDENTIAL_SUMMARY_BYTES, credentialRecords } from "./credential";
import { describe, expect, it } from "vitest";
import {
  MAX_APPLICATION_CREDENTIALS,
  MAX_NOTE_BYTES,
  MAX_SEALED_SEED_BYTES,
  MAX_TERMS_BYTES,
  MAX_TEXT_BYTES,
  MESSAGE_KINDS,
  MIN_SEALED_SEED_BYTES,
  type Message,
  type MessageKind,
  makeMessage,
  messageBytes,
  parseMessage,
  postingOf,
  respondsTo,
} from "./message";
import { ADDRESS } from "./conversation";
import { validateResume } from "./resume";
import { checkResumeDisclosure, discloseResume, newResumeCommitment } from "./resume_disclosure";
import { BASE_POINT, messageId, postingId } from "./test_support";

const pid = postingId(7);
/** An account's address text, in shape. */
const POSTER = `aleo1${"q".repeat(58)}`;

/** A disclosure of one fact from a one-fact resume, as the JSON object an application carries. */
function oneFactDisclosure(): Record<string, unknown> {
  const resume = validateResume({ facts: [{ kind: "skill", fields: { name: "Framing" } }] });
  if (!resume.ok) throw new Error("resume");
  let i = 0;
  const shown = discloseResume(resume.value, newResumeCommitment(1, (n) => Uint8Array.from({ length: n }, () => (i += 7) & 0xff)), [0]);
  if (!shown.ok) throw new Error("disclosure");
  return JSON.parse(JSON.stringify(shown.value)) as Record<string, unknown>;
}
const DISCLOSURE = oneFactDisclosure();

/** The 8 records of a small credential, and of the longest one, as a `credential` message carries them. */
const recordsText = (summary: string) =>
  credentialRecords({ kind: "employment", expires: "", fields: { role: "Site lead", from: "2024-03", to: "", place: "", hours: "full-time", summary } }).map((r) =>
    toBase64Url(encodeRecord(r)),
  );
const FACTS = recordsText("");
const LONGEST_FACTS = recordsText("\u00e9".repeat(CREDENTIAL_SUMMARY_BYTES / 2));
/** 32 bytes as text: a lock in a `vouch_request`. */
const BYTES_32 = toBase64Url(new Uint8Array(32).fill(4));
/** A hybrid offer's length of bytes, as a `vouch_request` carries it (only its length is checked here). */
const OFFER = toBase64Url(new Uint8Array(HYBRID_OFFER_BYTES).fill(5));
/** A sealed seed of the shortest and the longest lengths a `credential` takes. */
const SEALED = toBase64Url(new Uint8Array(MIN_SEALED_SEED_BYTES + 60).fill(6));
const SEALED_LONGEST = toBase64Url(new Uint8Array(MAX_SEALED_SEED_BYTES).fill(6));

/** One valid body for each kind. */
export const BODIES: { readonly [K in MessageKind]: unknown } = {
  text: { text: "Hello there." },
  application: { postingId: pid, name: "sam-rivera", note: "I can start Monday.", disclosure: DISCLOSURE },
  application_reply: { postingId: pid, reply: "seen", note: "" },
  interview: { postingId: pid, when: "Tuesday 10am", where: "The yard on 3rd St", note: "" },
  offer: { postingId: pid, terms: "$24 an hour, 40 hours." },
  accept: { postingId: pid, offerId: messageId(3), note: "" },
  decline: { postingId: pid, offerId: null, note: "Thank you." },
  withdraw: { postingId: pid, note: "" },
  hello: { name: "ridge-homes", accountKind: "business", publicKey: toBase64Url(BASE_POINT), line: "We saw your request." },
  note: { text: "The posting was closed." },
  vouch_request: { kind: "employment", lock: BYTES_32, note: "Could you vouch for my two years on site?", offer: OFFER },
  credential: { request: messageId(5), issuerName: "ridge-homes", sealedSeed: SEALED, facts: FACTS },
  credential_kept: { id: "123456789" },
  opportunity_response: { poster: POSTER, opportunityId: pid, name: "ridge-homes", note: "We can frame the second floor in March.", listing: "12345" },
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
    ["an application with no disclosure field", wire("application", { postingId: pid, name: "sam-rivera", note: "" }), "bad_body"],
    ["an application with plain facts in place of a disclosure", wire("application", { postingId: pid, name: "sam-rivera", note: "", facts: [] }), "bad_body"],
    ["an application with plain facts beside its disclosure", wire("application", { ...(BODIES.application as object), facts: [] }), "bad_body"],
    ["an application whose disclosure is a list", wire("application", { ...(BODIES.application as object), disclosure: [DISCLOSURE] }), "bad_body"],
    ["an application whose disclosure is text", wire("application", { ...(BODIES.application as object), disclosure: JSON.stringify(DISCLOSURE) }), "bad_body"],
    ["an application whose disclosure is a number", wire("application", { ...(BODIES.application as object), disclosure: 1 }), "bad_body"],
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

describe("an application's disclosure", () => {
  it("may be null: an application with no resume facts", () => {
    const raw = wire("application", { postingId: pid, name: "sam-rivera", note: "", disclosure: null });
    expect(parseMessage(raw)).toEqual({ ok: true, value: raw });
  });

  it("is read as it came, so the reader's check can refuse it and the rest of the application is still read", () => {
    const d = DISCLOSURE as { facts: { salt: string }[] };
    const changed = { ...d, facts: d.facts.map((f) => ({ ...f, salt: `A${f.salt.slice(1)}` === f.salt ? `B${f.salt.slice(1)}` : `A${f.salt.slice(1)}` })) };
    for (const disclosure of [changed, { format: "something else" }, {}]) {
      const r = parseMessage(wire("application", { ...(BODIES.application as object), disclosure }));
      expect(r.ok).toBe(true);
      if (r.ok && r.value.kind === "application") {
        expect(r.value.body.note).toBe("I can start Monday.");
        expect(checkResumeDisclosure(r.value.body.disclosure).ok).toBe(false);
      }
    }
    const good = parseMessage(wire("application"));
    expect(good.ok && good.value.kind === "application" && checkResumeDisclosure(good.value.body.disclosure).ok).toBe(true);
  });

  it("counts toward the message's size: one past the envelope's limit is refused as too large", () => {
    const big = { pad: "a".repeat(MAX_MESSAGE_BYTES) };
    expect(parseMessage(wire("application", { ...(BODIES.application as object), disclosure: big }))).toEqual({ ok: false, reason: "too_large" });
  });
});

describe("an application's credentials", () => {
  const P = { format: "kalux-credential-shown", v: 1 };
  const withCreds = (credentials: unknown) => wire("application", { ...(BODIES.application as object), credentials });

  it("are absent when none are attached, and an application without them reads as before", () => {
    const r = parseMessage(wire("application"));
    expect(r.ok && r.value.kind === "application" && r.value.body.credentials).toBe(undefined);
  });

  it("are 1 to 4 JSON objects, read as they came: the reader's check judges each", () => {
    for (let n = 1; n <= MAX_APPLICATION_CREDENTIALS; n++) {
      const raw = withCreds(Array.from({ length: n }, (_, i) => ({ ...P, i })));
      expect(parseMessage(raw), String(n)).toEqual({ ok: true, value: raw });
    }
    // Something that is not a presentation still reads: the business's check refuses it alone.
    expect(parseMessage(withCreds([{ format: "something else" }])).ok).toBe(true);
  });

  it("refuse a fifth, an empty list, and anything but a list of objects", () => {
    expect(MAX_APPLICATION_CREDENTIALS).toBe(4);
    const cases: [string, unknown][] = [
      ["five", Array.from({ length: 5 }, () => P)],
      ["an empty list", []],
      ["null", null],
      ["one object, not in a list", P],
      ["text", [JSON.stringify(P)]],
      ["a list inside the list", [[P]]],
      ["null inside the list", [P, null]],
      ["a gap", (() => { const a: unknown[] = []; a[1] = P; return a; })()],
    ];
    for (const [what, credentials] of cases) expect(parseMessage(withCreds(credentials)), what).toEqual({ ok: false, reason: "bad_body" });
  });

  it("count toward the message's size", () => {
    expect(parseMessage(withCreds([{ pad: "a".repeat(MAX_MESSAGE_BYTES) }]))).toEqual({ ok: false, reason: "too_large" });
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
      expect(postingOf(r.value)).toBe(["text", "hello", "note", "vouch_request", "credential", "credential_kept", "opportunity_response"].includes(kind) ? null : pid);
    }
  });
});

describe("sizes fit the envelope", () => {
  it("the largest message of every kind, written to be as long as JSON can make it, is under the envelope's limit", () => {
    // A quote or a backslash takes two bytes in JSON; every text is filled with them.
    const q = (bytes: number) => '"'.repeat(bytes);
    const largest: Record<MessageKind, unknown> = {
      text: { text: q(MAX_TEXT_BYTES) },
      // The disclosure has no limit of its own: the envelope's limit is its limit (tested above).
      application: { postingId: pid, name: "a".repeat(31), note: q(MAX_NOTE_BYTES), disclosure: DISCLOSURE },
      application_reply: { postingId: pid, reply: "closed", note: q(MAX_NOTE_BYTES) },
      interview: { postingId: pid, when: q(200), where: q(200), note: q(MAX_NOTE_BYTES) },
      offer: { postingId: pid, terms: q(MAX_TERMS_BYTES) },
      accept: { postingId: pid, offerId: messageId(3), note: q(MAX_NOTE_BYTES) },
      decline: { postingId: pid, offerId: messageId(3), note: q(MAX_NOTE_BYTES) },
      withdraw: { postingId: pid, note: q(MAX_NOTE_BYTES) },
      hello: { name: "a".repeat(31), accountKind: "business", publicKey: toBase64Url(BASE_POINT), line: q(300) },
      note: { text: q(500) },
      vouch_request: { kind: "employment", lock: BYTES_32, note: q(MAX_NOTE_BYTES), offer: OFFER },
      credential: { request: messageId(5), issuerName: "a".repeat(31), sealedSeed: SEALED_LONGEST, facts: LONGEST_FACTS },
      credential_kept: { id: ((1n << 248n) - 1n).toString() },
      opportunity_response: { poster: POSTER, opportunityId: pid, name: "a".repeat(31), note: q(MAX_NOTE_BYTES), listing: ((1n << 248n) - 1n).toString() },
    };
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

describe("the credential kinds", () => {
  it.each([
    ["a vouch_request of no kind", wire("vouch_request", { ...(BODIES.vouch_request as object), kind: "reference" })],
    ["a vouch_request whose lock is 31 bytes", wire("vouch_request", { ...(BODIES.vouch_request as object), lock: toBase64Url(new Uint8Array(31)) })],
    ["a vouch_request carrying a secret too", wire("vouch_request", { ...(BODIES.vouch_request as object), secret: BYTES_32 })],
    ["a vouch_request carrying a holder commitment of the asker's choosing", wire("vouch_request", { ...(BODIES.vouch_request as object), holder: BYTES_32 })],
    ["a vouch_request naming an account", wire("vouch_request", { ...(BODIES.vouch_request as object), subject: "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px" })],
    ["a vouch_request with a holder commitment in the lock's place", wire("vouch_request", { kind: "employment", holder: BYTES_32, note: "", offer: OFFER })],
    ["a vouch_request with no offer", wire("vouch_request", { kind: "employment", lock: BYTES_32, note: "" })],
    ["a vouch_request whose offer is a byte short", wire("vouch_request", { ...(BODIES.vouch_request as object), offer: toBase64Url(new Uint8Array(HYBRID_OFFER_BYTES - 1)) })],
    ["a credential carrying the seed in the clear", wire("credential", { request: messageId(5), issuerName: "ridge-homes", seed: BYTES_32, facts: FACTS })],
    ["a credential carrying the seed in the clear beside the sealed one", wire("credential", { ...(BODIES.credential as object), seed: BYTES_32 })],
    ["a credential whose sealed seed is a byte short", wire("credential", { ...(BODIES.credential as object), sealedSeed: toBase64Url(new Uint8Array(MIN_SEALED_SEED_BYTES - 1)) })],
    ["a credential whose sealed seed is a byte long", wire("credential", { ...(BODIES.credential as object), sealedSeed: toBase64Url(new Uint8Array(MAX_SEALED_SEED_BYTES + 1)) })],
    ["a credential with 7 records", wire("credential", { ...(BODIES.credential as object), facts: FACTS.slice(0, 7) })],
    ["a credential with 9 records", wire("credential", { ...(BODIES.credential as object), facts: [...FACTS, FACTS[0]] })],
    ["a credential with a hole among its records", wire("credential", { ...(BODIES.credential as object), facts: Object.assign(new Array(8), FACTS.slice(0, 7)) })],
    ["a credential whose record is not base64url", wire("credential", { ...(BODIES.credential as object), facts: [...FACTS.slice(0, 7), "!!"] })],
    ["a credential under a name that is not valid", wire("credential", { ...(BODIES.credential as object), issuerName: "Ridge Homes" })],
    ["a credential naming no request", wire("credential", { ...(BODIES.credential as object), request: "x" })],
    ["a credential_kept with id 0", wire("credential_kept", { id: "0" })],
    ["a credential_kept with a leading zero", wire("credential_kept", { id: "0123" })],
    ["a credential_kept with an id of 2^248", wire("credential_kept", { id: (1n << 248n).toString() })],
    ["a credential_kept with a number, not text", wire("credential_kept", { id: 123 })],
  ])("refuses %s", (_, raw) => {
    expect(parseMessage(raw)).toEqual({ ok: false, reason: "bad_body" });
  });
});

describe("a response to an opportunity", () => {
  const body = BODIES.opportunity_response as Record<string, unknown>;

  it("takes a note left empty and no listing", () => {
    expect(parseMessage(wire("opportunity_response", { ...body, note: "", listing: null })).ok).toBe(true);
  });

  it.each([
    ["no poster", { ...body, poster: undefined }],
    ["a poster that is not an address's text", { ...body, poster: "ridge-homes" }],
    ["a poster in capitals", { ...body, poster: POSTER.toUpperCase() }],
    ["a poster one character short", { ...body, poster: POSTER.slice(0, -1) }],
    ["an opportunity id of 30 bytes", { ...body, opportunityId: "07".repeat(30) }],
    ["an opportunity id of zeros", { ...body, opportunityId: "00".repeat(31) }],
    ["a name that is not valid", { ...body, name: "Ridge Homes" }],
    ["a note past 2,000 bytes", { ...body, note: "a".repeat(MAX_NOTE_BYTES + 1) }],
    ["a listing id of 0", { ...body, listing: "0" }],
    ["a listing id with a leading zero", { ...body, listing: "012" }],
    ["a listing id of 2^248", { ...body, listing: (1n << 248n).toString() }],
    ["a listing id as a number", { ...body, listing: 12 }],
    ["a listing given as a key with its poster", { ...body, listing: { poster: POSTER, id: "12" } }],
    ["a member of its own", { ...body, account: POSTER }],
    ["no listing member at all", { poster: POSTER, opportunityId: pid, name: "ridge-homes", note: "" }],
  ])("refuses %s", (_, b) => {
    expect(parseMessage(wire("opportunity_response", b))).toEqual({ ok: false, reason: "bad_body" });
  });

  it("checks its poster with the same shape a conversation checks an address with", () => {
    expect(ADDRESS.source).toBe("^aleo1[02-9ac-hj-np-z]{58}$");
    for (const poster of [POSTER, `aleo1${"b".repeat(58)}`, `aleo1${"1".repeat(58)}`, `aleo1${"0".repeat(58)}`])
      expect(parseMessage(wire("opportunity_response", { ...body, poster })).ok, poster).toBe(ADDRESS.test(poster));
  });

  it("respondsTo: only the poster and the id it names", () => {
    const r = parseMessage(wire("opportunity_response"));
    if (!r.ok) throw new Error("refused");
    expect(respondsTo(r.value, POSTER, pid)).toBe(true);
    expect(respondsTo(r.value, `aleo1${"p".repeat(58)}`, pid)).toBe(false);
    expect(respondsTo(r.value, POSTER, postingId(8))).toBe(false);
    const application = parseMessage(wire("application"));
    expect(application.ok && respondsTo(application.value, POSTER, pid)).toBe(false);
  });
});
