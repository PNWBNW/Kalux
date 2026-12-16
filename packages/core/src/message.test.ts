import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HYBRID_OFFER_BYTES, MAX_MESSAGE_BYTES, encodeRecord, fromBase64Url, fromHex, open, seal, toBase64Url } from "@kalux/crypto";
import { CREDENTIAL_SUMMARY_BYTES, credentialRecords } from "./credential";
import { describe, expect, it } from "vitest";
import {
  MAX_APPLICATION_CREDENTIALS,
  MAX_NOTE_BYTES,
  MAX_OFFER_FIELDS_CHARS,
  MAX_OFFER_LETTER_BYTES,
  MAX_SEALED_SEED_BYTES,
  MAX_TEXT_BYTES,
  MESSAGE_KINDS,
  MIN_SEALED_SEED_BYTES,
  type Message,
  type MessageKind,
  makeMessage,
  messageBytes,
  offerBody,
  offerTerms,
  parseMessage,
  postingOf,
  respondsTo,
} from "./message";
import { ADDRESS } from "./conversation";
import { validateResume } from "./resume";
import { checkResumeDisclosure, discloseResume, newResumeCommitment } from "./resume_disclosure";
import { type Terms, TERMS_FIELDS_MAX_BYTES, TERMS_TITLE, isTermsText, termsHash } from "./terms";
import { BASE_POINT, messageId, postingId, sampleTerms, seeded, termsBytes } from "./test_support";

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

/** The body of an offer message for these terms bytes; throws on bytes a reader refuses. */
function offerOf(terms: Uint8Array, posting: typeof pid | null = pid): Message<"offer">["body"] {
  const b = offerBody(posting, terms);
  if (!b.ok) throw new Error(`test offer: ${b.reason}`);
  return b.value;
}
/** The longest fields there are (kind 3, its title and scope at their most), with a letter of the caller's. */
const longest = (letter: string, title = "T".repeat(120), scope = "S".repeat(4000)): Terms => ({ ...(sampleTerms(3) as Extract<Terms, { kind: 3 }>), title, scope, letter });

/** One valid body for each kind. */
export const BODIES: { readonly [K in MessageKind]: unknown } = {
  text: { text: "Hello there." },
  application: { postingId: pid, name: "sam-rivera", note: "I can start Monday.", disclosure: DISCLOSURE },
  application_reply: { postingId: pid, reply: "seen", note: "" },
  interview: { postingId: pid, when: "Tuesday 10am", where: "The yard on 3rd St", note: "" },
  offer: offerOf(termsBytes(sampleTerms(1, "Welcome to the crew.\nBring your own hand tools."))),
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
    ["an offer in the shape it had before", wire("offer", { postingId: pid, terms: "$24 an hour." }), "bad_body"],
    ["a note over its limit", wire("decline", { postingId: pid, offerId: null, note: "a".repeat(MAX_NOTE_BYTES + 1) }), "bad_body"],
    ["an accept, which is no longer a kind", wire("accept" as MessageKind, { postingId: pid, offerId: messageId(3), note: "" }), "unknown_kind"],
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
    expect(makeMessage(messageId(2), "offer", { ...(BODIES.offer as Message<"offer">["body"]), fields: "" })).toEqual({ ok: false, reason: "bad_body" });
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
      offer: offerOf(termsBytes(longest(q(MAX_OFFER_LETTER_BYTES)))),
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

describe("an offer message (docs/architecture/HANDOFF.md, part 5)", () => {
  const LETTERS = ["", "Welcome to the crew.\nBring your own hand tools.", "Café \u{1F6E0}\u{FE0F} 你好", "x".repeat(MAX_OFFER_LETTER_BYTES), "é".repeat(MAX_OFFER_LETTER_BYTES / 2)];

  it("round-trips to the same terms bytes, through JSON as it travels, for each kind and letter", () => {
    for (const kind of [1, 2, 3] as const)
      for (const letter of LETTERS)
        for (const posting of [pid, null]) {
          const bytes = termsBytes(sampleTerms(kind, letter));
          const made = makeMessage(messageId(4), "offer", offerOf(bytes, posting));
          expect(made.ok, `${kind} ${letter.length}`).toBe(true);
          if (!made.ok) continue;
          expect(made.value.body.letter).toBe(letter);
          const read = parseMessage(JSON.parse(JSON.stringify(made.value)));
          expect(read.ok).toBe(true);
          if (!read.ok || read.value.kind !== "offer") continue;
          const back = offerTerms(read.value);
          expect(back.ok).toBe(true);
          if (!back.ok) continue;
          expect(back.value.bytes).toEqual(bytes);
          expect(termsHash(back.value.bytes)).toBe(termsHash(bytes));
          expect(back.value.terms.kind).toBe(kind);
          expect(postingOf(read.value)).toBe(posting);
        }
  });

  it("carries the fields as unpadded base64url and the letter as text: fields ‖ u16(letter bytes) ‖ utf8(letter)", () => {
    const bytes = termsBytes(sampleTerms(1, "été"));
    const body = offerOf(bytes);
    const fields = fromBase64Url(body.fields) as Uint8Array;
    expect(body.fields).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(body.letter).toBe("été");
    expect([...fields, 0, 5, 0xc3, 0xa9, 0x74, 0xc3, 0xa9]).toEqual([...bytes]);
  });

  it("the longest fields take exactly the limit of characters, 5,574, and the longest offer fits the envelope", () => {
    expect(TERMS_FIELDS_MAX_BYTES).toBe(4_180);
    expect(MAX_OFFER_FIELDS_CHARS).toBe(5_574);
    expect(MAX_OFFER_LETTER_BYTES).toBe(16_000);
    const body = offerOf(termsBytes(longest('"'.repeat(MAX_OFFER_LETTER_BYTES))));
    expect(body.fields).toHaveLength(MAX_OFFER_FIELDS_CHARS);
    const raw = wire("offer", body);
    expect(parseMessage(raw).ok).toBe(true);
    expect(messageBytes(raw)).toBeLessThan(MAX_MESSAGE_BYTES);
  });

  it("a postingId may be null; anything else must be a posting id", () => {
    const body = BODIES.offer as Message<"offer">["body"];
    expect(parseMessage(wire("offer", { ...body, postingId: null })).ok).toBe(true);
    for (const postingId of ["1", 7, undefined, {}]) expect(parseMessage(wire("offer", { ...body, postingId })), String(postingId)).toEqual({ ok: false, reason: "bad_body" });
  });

  // Each must-fail case beside a twin that differs only in the faulty input and is read.
  const good = termsBytes(sampleTerms(2, "Thank you."));
  const body = offerOf(good);
  const fields = fromBase64Url(body.fields) as Uint8Array;
  const withFields = (f: Uint8Array | string, letter = body.letter) => wire("offer", { postingId: pid, fields: typeof f === "string" ? f : toBase64Url(f), letter });
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  /** The same text with the lowest bit of its last character set: a spare bit, when the length leaves some. */
  const bumpLast = (text: string) => text.slice(0, -1) + B64.charAt(B64.indexOf(text.charAt(text.length - 1)) | 1);
  /** The fields' length leaves spare bits in the last character, which a canonical text keeps at zero. */
  const remainder = fields.length % 3;
  // The splice: letter X ‖ u16(|Y|) ‖ Y read as one letter, and sent as fields ‖ u16 ‖ X with Y as the letter.
  const Y = "A".repeat(0x2041); // u16(0x2041) is the text " A"
  const spliced = termsBytes(sampleTerms(2, `Hi A${Y}`));
  const splicedBody = offerOf(spliced);
  const splicedFields = spliced.slice(0, (fromBase64Url(splicedBody.fields) as Uint8Array).length + 4);
  /** Kind 3's fields are 139 bytes: their text ends in two characters, the last with four spare bits. */
  const fields3 = offerOf(termsBytes(sampleTerms(3, ""))).fields;
  /** Fields whose text holds a - or a _, for the standard-alphabet case: the salt is changed until one appears. */
  const dashed = (() => {
    for (let n = 0; n < 256; n++) {
      const f = Uint8Array.from(fields, (b, i) => (i === 2 ? n : b));
      const text = toBase64Url(f);
      if (/[-_]/.test(text)) return { text };
    }
    throw new Error("no fields with - or _");
  })();
  it.each<[string, unknown, unknown]>([
    ["fields with padding", withFields(`${body.fields}${"=".repeat((4 - (body.fields.length % 4)) % 4 || 4)}`), withFields(body.fields)],
    ["fields whose spare bits are not zero", withFields(bumpLast(body.fields)), withFields(body.fields)],
    ["fields in standard base64 (+ and / for - and _, the same bytes)", withFields(dashed.text.replace(/-/g, "+").replace(/_/g, "/")), withFields(dashed.text)],
    ["fields of kind 3 whose spare bits are not zero (two characters at the end)", withFields(bumpLast(fields3), ""), withFields(fields3, "")],
    ["fields that are the whole terms, letter and all, with an empty letter", withFields(good, ""), withFields(fields, body.letter)],
    ["fields that end with the letter's length", withFields(Uint8Array.from([...fields, 0, 10]), body.letter), withFields(fields, body.letter)],
    ["no fields", wire("offer", { postingId: pid, letter: body.letter }), wire("offer", body)],
    ["fields past the limit of characters (no fields that read are that long)", withFields("A".repeat(MAX_OFFER_FIELDS_CHARS + 1)), withFields(body.fields)],
    ["fields a reader refuses (kind 4)", withFields(Uint8Array.from(fields, (b, i) => (i === 1 ? 4 : b))), withFields(fields)],
    ["fields cut one byte short", withFields(fields.slice(0, -1)), withFields(fields)],
    ["fields carrying the start of the letter", wire("offer", { postingId: pid, fields: toBase64Url(splicedFields), letter: Y }), wire("offer", splicedBody)],
    ["a letter one byte over 16,000", withFields(fields, "x".repeat(MAX_OFFER_LETTER_BYTES + 1)), withFields(fields, "x".repeat(MAX_OFFER_LETTER_BYTES))],
    ["a letter of 8,001 two-byte letters", withFields(fields, "é".repeat(8_001)), withFields(fields, "é".repeat(8_000))],
    ["a letter with half of a surrogate pair", withFields(fields, "Hi \ud83d there"), withFields(fields, "Hi 🛠 there")],
    ["a letter with a zero-width space", withFields(fields, "Hi​there"), withFields(fields, "Hi there")],
    ["a letter that starts with a space", withFields(fields, " Hi"), withFields(fields, "Hi")],
    ["a letter that ends with a line break", withFields(fields, "Hi\n"), withFields(fields, "Hi\nthere")],
    ["a letter with a flag made of tag characters", withFields(fields, "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}"), withFields(fields, "\u{1F3F4}")],
    ["a letter that is not text", withFields(fields, 5 as never), withFields(fields, "5")],
    ["an extra field", wire("offer", { ...body, terms: "x" }), wire("offer", body)],
    ["no letter", wire("offer", { postingId: pid, fields: body.fields }), wire("offer", body)],
  ])("refuses %s, and reads its twin", (_, bad, twin) => {
    expect(parseMessage(bad)).toEqual({ ok: false, reason: "bad_body" });
    expect(parseMessage(twin).ok).toBe(true);
  });

  it("refuses an offer of another version, and reads its twin of version 1", () => {
    for (const v of [0, 2, "1"]) expect(parseMessage(wire("offer", body, { v })), String(v)).toEqual({ ok: false, reason: "unsupported_version" });
    expect(parseMessage(wire("offer", body, { v: 1 })).ok).toBe(true);
  });

  it("the sample's fields leave spare bits in their last character, so the spare-bit cases above test them", () => {
    expect(remainder).toBe(2);
    expect((fromBase64Url(fields3) as Uint8Array).length % 3).toBe(1);
    expect(fromBase64Url(bumpLast(body.fields))).toBeNull();
  });

  it("the splice above makes the very same bytes, which is why it is refused and not read twice", () => {
    const f = fromBase64Url(toBase64Url(splicedFields)) as Uint8Array;
    const rebuilt = Uint8Array.from([...f, Y.length >> 8, Y.length & 0xff, ...new TextEncoder().encode(Y)]);
    expect(rebuilt).toEqual(spliced);
  });

  it("reads the letter by the format rule alone, not core's writing rule", () => {
    // Core's text rule wants form C; the format rule tests no normalisation, so a partner reads this and so does Kalux.
    const decomposed = "Café and crème.";
    expect(parseMessage(withFields(fields, decomposed)).ok).toBe(true);
    const made = makeMessage(messageId(5), "offer", offerOf(termsBytes(sampleTerms(1, decomposed))));
    expect(made.ok).toBe(true);
  });

  it("offerBody refuses bytes a reader refuses, with the reader's reason, and a posting id that is not one", () => {
    expect(offerBody(pid, Uint8Array.from([...good, 0]))).toEqual({ ok: false, reason: "trailing_bytes" });
    expect(offerBody(pid, good.slice(0, -1))).toEqual({ ok: false, reason: "ends_early" });
    expect(offerBody("1" as never, good)).toEqual({ ok: false, reason: "bad_posting" });
    expect(offerBody(pid, good).ok).toBe(true);
  });

  it("offerTerms gives nothing for what is not an offer message", () => {
    const text = parseMessage(wire("text"));
    if (!text.ok) throw new Error("text");
    expect(offerTerms(text.value as never)).toEqual({ ok: false, reason: "bad_body" });
    expect(offerTerms({ v: 1, id: messageId(1), kind: "offer", body: { postingId: pid, fields: "", letter: "" } } as never)).toEqual({ ok: false, reason: "bad_body" });
    expect(offerTerms(null as never)).toEqual({ ok: false, reason: "bad_body" });
  });

  it("an accept message no longer parses, though a decline with the same body does", () => {
    const answer = { postingId: pid, offerId: messageId(3), note: "" };
    expect(MESSAGE_KINDS).not.toContain("accept");
    expect(parseMessage(wire("accept" as MessageKind, answer))).toEqual({ ok: false, reason: "unknown_kind" });
    expect(parseMessage(wire("decline", answer)).ok).toBe(true);
  });

  describe("written by hand from parts 4 and 5, not with offerBody", () => {
    type Vector = { fields: string; bytes: string; hash: string };
    const fixture = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "terms.vectors.json"), "utf8")) as { terms: Vector[]; must_read: { bytes: string; hash: string }[] };
    const hexBytes = (h: string) => fromHex(h) as Uint8Array;
    const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    /** RFC 4648 base64url without padding, written out here. */
    function b64url(b: Uint8Array): string {
      let out = "";
      for (let i = 0; i < b.length; i += 3) {
        const n = ((b[i] as number) << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
        const chars = [18, 12, 6, 0].map((s) => ALPHABET.charAt((n >> s) & 63));
        out += chars.slice(0, Math.min(4, b.length - i + 1)).join("");
      }
      return out;
    }
    /** UTF-8 to text, written out here (the letters below are well-formed). */
    const textOf = (b: Uint8Array) => new TextDecoder("utf-8", { fatal: true }).decode(b);
    /** The body part 5 gives: the fields, and the letter read from the u16 after them. */
    function handBody(bytes: Uint8Array, fieldsLength: number, posting: typeof pid | null = pid) {
      const length = ((bytes[fieldsLength] as number) << 8) | (bytes[fieldsLength + 1] as number);
      expect(fieldsLength + 2 + length).toBe(bytes.length);
      return { postingId: posting, fields: b64url(bytes.slice(0, fieldsLength)), letter: textOf(bytes.slice(fieldsLength + 2)) };
    }
    const readBack = (raw: unknown) => {
      const r = parseMessage(raw);
      if (!r.ok || r.value.kind !== "offer") throw new Error(r.ok ? r.value.kind : r.reason);
      const t = offerTerms(r.value);
      if (!t.ok) throw new Error(t.reason);
      return t.value;
    };

    it("the three vectors: the message reads to the vector's bytes and hash", () => {
      expect(fixture.terms).toHaveLength(3);
      for (const v of fixture.terms) {
        const bytes = hexBytes(v.bytes);
        for (const posting of [pid, null]) {
          const back = readBack(JSON.parse(JSON.stringify(wire("offer", handBody(bytes, v.fields.length / 2, posting)))));
          expect(back.bytes).toEqual(bytes);
          expect(termsHash(back.bytes).toString()).toBe(v.hash);
        }
      }
    });

    it("each kind with no letter and with the longest letter: the bytes rebuild as fields ‖ u16 ‖ letter", () => {
      for (const v of fixture.terms) {
        const fields = hexBytes(v.fields);
        for (const letter of ["", "x".repeat(MAX_OFFER_LETTER_BYTES), "é".repeat(MAX_OFFER_LETTER_BYTES / 2), `${"€".repeat(5_333)}x`]) {
          const utf8 = new TextEncoder().encode(letter);
          const bytes = Uint8Array.from([...fields, utf8.length >> 8, utf8.length & 0xff, ...utf8]);
          const back = readBack(wire("offer", { postingId: pid, fields: b64url(fields), letter }));
          expect(back.bytes).toEqual(bytes);
          expect(back.terms.letter).toBe(letter);
        }
      }
    });

    it("both must-read cases are read, to their hash", () => {
      expect(fixture.must_read).toHaveLength(2);
      for (const m of fixture.must_read) {
        const bytes = hexBytes(m.bytes);
        // Kind 1's fields end with work_days, kind 2's with warranty_days: find where the letter's length sits.
        const fieldsLength = [...Array(bytes.length - 1).keys()].reverse().find((i) => i >= 34 && ((bytes[i] as number) << 8 | (bytes[i + 1] as number)) === bytes.length - i - 2) as number;
        const back = readBack(wire("offer", handBody(bytes, fieldsLength)));
        expect(back.bytes).toEqual(bytes);
        expect(termsHash(back.bytes).toString()).toBe(m.hash);
      }
    });
  });

  describe("as it travels (measured)", () => {
    const PAGE_BYTES = 7_936; // one page of kalux_letters_v1 (chain's PAGE_BYTES)
    const SHORT_LETTER_PACKED = 963; // what one `send` carries once the envelope's 29 bytes are added
    const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i).filter((c) => isTermsText(String.fromCodePoint(c), TERMS_TITLE));
    const ascii = range(0x21, 0x7e);
    const POOLS: Record<string, number[]> = {
      "printable ASCII": ascii,
      "ASCII with quotes and backslashes": [...ascii, ...Array<number>(10).fill(0x22), ...Array<number>(10).fill(0x5c)],
      "two-byte letters": range(0x100, 0x7ff),
      "two-byte letters with quotes": [...range(0x100, 0x7ff), ...Array<number>(300).fill(0x22), ...Array<number>(300).fill(0x5c)],
      "CJK": range(0x4e00, 0x9fff),
      "quotes alone": [0x22, 0x5c],
    };
    /** Random text of exactly `bytes` bytes from the pool, made up with ASCII at the end. */
    function text(rand: () => number, bytes: number, pool: number[]): string {
      let s = "";
      let n = 0;
      for (;;) {
        const c = pool[Math.floor(rand() * pool.length)] as number;
        const len = c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
        if (n + len > bytes) break;
        s += String.fromCodePoint(c);
        n += len;
      }
      return s + "x".repeat(bytes - n);
    }
    const sealedLength = async (body: Message<"offer">["body"]) => (await seal(new Uint8Array(32).fill(9), { writer: "low", counter: 0 }, wire("offer", body))).envelope.length;

    it("the largest terms, of random text, need three pages and no more", async () => {
      let worst = 0;
      for (const [name, pool] of Object.entries(POOLS))
        for (let seed = 1; seed <= 3; seed++) {
          const rand = seeded(seed);
          const salt = Uint8Array.from({ length: 32 }, () => Math.floor(rand() * 256));
          const bytes = termsBytes({ ...longest(text(rand, MAX_OFFER_LETTER_BYTES, pool), text(rand, 120, pool), text(rand, 4_000, pool)), salt });
          expect(bytes.length, name).toBe(20_182);
          const n = await sealedLength(offerOf(bytes));
          expect(n, name).toBeLessThanOrEqual(3 * PAGE_BYTES);
          worst = Math.max(worst, n);
        }
      // Measured on slice H4: the worst of these sealed to 19,464 bytes with a random salt (19,481 with the
      // sample's salt of one repeated byte and other draws); part 5 of the hand-off says at most 19,481.
      expect(worst).toBeGreaterThan(2 * PAGE_BYTES);
      expect(worst).toBeLessThanOrEqual(19_481);
    });

    it("a short offer of each kind, with a random salt and no letter, goes in one send: at most 250 bytes packed", async () => {
      // The salt is random in a real offer and does not deflate; a salt of one repeated byte would understate the size.
      const rand = seeded(11);
      let worst = 0;
      for (const kind of [1, 2, 3] as const)
        for (let i = 0; i < 20; i++)
          for (const posting of [pid, null]) {
            const salt = Uint8Array.from({ length: 32 }, () => Math.floor(rand() * 256));
            worst = Math.max(worst, (await sealedLength(offerOf(termsBytes(sampleTerms(kind, "", salt)), posting))) - 29);
          }
      // Measured on slice H4: 248 bytes at most (kind 3), far under one send's 963.
      expect(worst).toBeLessThanOrEqual(250);
      expect(worst).toBeLessThanOrEqual(SHORT_LETTER_PACKED);
    });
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
