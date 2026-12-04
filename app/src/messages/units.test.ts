// The small parts: the hello letter's shape (and its refusal of a hello without ML-KEM), the outbox's reading, what a wallet result means for
// a letter, and the real wallet path while the letters program is not deployed.

import { describe, expect, it } from "vitest";
import { HELLO_BYTES, LETTER_BYTES, nameMappingKey } from "@kalux/chain";
import { makeMessage, messageIdFrom } from "@kalux/core";
import { answerOffer, fromHex, generateKeyPair, hybridOffer, offerTag, toBase64Url, utf8 } from "@kalux/crypto";
import { createFakeShield, readRecords, sendWrite } from "@kalux/wallet";
import { ADDRESS_A, ADDRESS_B, NAMES_LIVE, namesPath, scriptedExplorer } from "../account/test_support";
import { chainLookup } from "./names_lookup";
import { decodeHelloLetter, encodeHelloLetter } from "./hello_letter";
import { LETTERS, outcomeOf } from "./letters";
import { EMPTY_OUTBOX, nextCounter, parseOutbox, tidy, withEntry } from "./outbox";
import { lettersPort } from "./wallet_port";
import { name, randomBytes } from "./test_support";
import type { LocalId } from "@kalux/core";

const P256 = fromHex("036b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296") as Uint8Array;
const KEY = toBase64Url(P256);
const OFFER = hybridOffer(P256, new Uint8Array(64).fill(7));

function hello(line = "", key = KEY) {
  const id = messageIdFrom(randomBytes(16));
  if (!id.ok) throw new Error();
  const m = makeMessage(id.value, "hello", { name: name("ana-k"), accountKind: "person", publicKey: key, line });
  if (!m.ok) throw new Error(m.reason);
  return m.value;
}

/** An answer to OFFER from a fresh P-256 pair, and that pair's public key as a hello carries it. */
async function anAnswer() {
  const mine = await generateKeyPair("session");
  const made = await answerOffer({ mine, offer: OFFER, purpose: "conversation" });
  if (!made.ok) throw new Error(made.reason);
  return { answer: made.value.answer, key: toBase64Url(mine.publicKey) };
}

describe("the hello letter", () => {
  it("round trips an offer and an answer, starts with a brace, and its largest fits one hello record", async () => {
    const h = hello("Hi there");
    const e = encodeHelloLetter(name("ben-works"), h, { kind: "offer", bytes: OFFER });
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    expect(e.bytes[0]).toBe("{".charCodeAt(0));
    expect(decodeHelloLetter(e.bytes)).toEqual({ to: "ben-works", hello: h, half: { kind: "offer", bytes: OFFER } });
    const { answer, key } = await anAnswer();
    const a = hello("", key);
    const re = offerTag(OFFER);
    const ae = encodeHelloLetter(name("ben-works"), a, { kind: "answer", bytes: answer, re });
    expect(ae.ok && decodeHelloLetter(ae.bytes)).toEqual({ to: "ben-works", hello: a, half: { kind: "answer", bytes: answer, re } });
    // The answer names the offer it answers: "re", 22 base64url characters for 16 bytes, required.
    const raw = ae.ok ? (JSON.parse(new TextDecoder().decode(ae.bytes)) as Record<string, unknown>) : {};
    expect(raw.re).toBe(toBase64Url(re));
    const without = { ...raw };
    delete without.re;
    expect(decodeHelloLetter(utf8(JSON.stringify(without)))).toBeNull();
    for (const bad of ["", toBase64Url(re.subarray(0, 15)), toBase64Url(randomBytes(17)), `${toBase64Url(re).slice(0, 21)}B`, 7, null]) {
      expect(decodeHelloLetter(utf8(JSON.stringify({ ...raw, re: bad })))).toBeNull();
    }
    expect(decodeHelloLetter(utf8(JSON.stringify({ ...raw, offer: raw.answer })))).toBeNull();
    expect(encodeHelloLetter(name("ben-works"), a, { kind: "answer", bytes: answer, re: re.subarray(0, 15) }).ok).toBe(false);
    // The largest: the longest names and a line of characters JSON escapes.
    const id = messageIdFrom(randomBytes(16));
    if (!id.ok) throw new Error();
    const worst = makeMessage(id.value, "hello", { name: name("b".repeat(31)), accountKind: "business", publicKey: KEY, line: '"'.repeat(300) });
    if (!worst.ok) throw new Error(worst.reason);
    const w = encodeHelloLetter(name("a".repeat(31)), worst.value, { kind: "offer", bytes: OFFER });
    expect(w.ok && w.bytes.length).toBeLessThanOrEqual(HELLO_BYTES);
    expect(w.ok && w.bytes.length).toBeGreaterThan(LETTER_BYTES);
  });

  it("refuses a hello without its ML-KEM part: version 1, a P-256 key alone, or no half at all", () => {
    const h = hello();
    expect(encodeHelloLetter(name("ben-works"), h, { kind: "offer", bytes: OFFER.subarray(0, 34) }).ok).toBe(false);
    expect(encodeHelloLetter(name("ben-works"), h, { kind: "offer", bytes: P256 }).ok).toBe(false);
    for (const value of [
      { v: 1, to: "ben-works", hello: h },
      { v: 2, to: "ben-works", hello: h },
      { v: 2, to: "ben-works", hello: h, offer: toBase64Url(OFFER.subarray(0, 34)) },
      { v: 2, to: "ben-works", hello: h, offer: toBase64Url(P256) },
      { v: 1, to: "ben-works", hello: h, offer: toBase64Url(OFFER) },
    ]) {
      expect(decodeHelloLetter(utf8(JSON.stringify(value)))).toBeNull();
    }
  });

  it("refuses anything else", async () => {
    const h = hello();
    const offer = toBase64Url(OFFER);
    const good = JSON.stringify({ v: 2, to: "ben-works", hello: h, offer });
    const other = await anAnswer();
    const reserved = Uint8Array.from(OFFER);
    reserved[0] = 2;
    for (const text of [
      JSON.stringify({ v: 3, to: "ben-works", hello: h, offer }),
      JSON.stringify({ v: 2, to: "Ben Works", hello: h, offer }),
      JSON.stringify({ v: 2, to: "ben-works", hello: h, offer, extra: 1 }),
      JSON.stringify({ v: 2, to: "ben-works", hello: h, offer, answer: toBase64Url(other.answer) }),
      JSON.stringify({ v: 2, to: "ben-works", hello: { ...h, kind: "text" }, offer }),
      JSON.stringify({ v: 2, to: "ben-works", hello: { ...h, body: { ...h.body, publicKey: other.key } }, offer }),
      JSON.stringify({ v: 2, to: "ben-works", hello: h, answer: toBase64Url(other.answer) }),
      JSON.stringify({ v: 2, to: "ben-works", hello: h, offer: toBase64Url(reserved) }),
      JSON.stringify({ v: 2, to: "ben-works", hello: h, offer: offer + "AA" }),
      ` ${good}`,
      "[]",
      "",
    ]) {
      expect(decodeHelloLetter(utf8(text))).toBeNull();
    }
    expect(decodeHelloLetter(Uint8Array.of(0x01, 0x7b))).toBeNull();
    expect(decodeHelloLetter(Uint8Array.of(0x7b, 0xff, 0x7d))).toBeNull();
    expect(decodeHelloLetter(utf8(good))).not.toBeNull();
  });
});

describe("the outbox", () => {
  const conv = "0123456789abcdef0123456789abcdef" as LocalId;
  const entry = (id: string, counter: number, status: "waiting" | "failed" | "given_up" = "waiting") => ({
    id: id.repeat(32).slice(0, 32),
    conversationId: conv,
    kind: "message" as const,
    counter,
    message: { v: 1, id: id.repeat(32).slice(0, 32), kind: "text", body: { text: "x" } },
    to: "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px",
    lookupId: toBase64Url(new Uint8Array(32).fill(1)),
    sealed: "AQ",
    done: 0,
    status,
    problem: null,
    at: 1,
  });

  it("reads missing as empty and damaged as damaged", () => {
    expect(parseOutbox(undefined)).toEqual(EMPTY_OUTBOX);
    expect(parseOutbox({ v: 1, entries: [] })).toEqual(EMPTY_OUTBOX);
    expect(parseOutbox({ v: 2, entries: [] })).toBeNull();
    expect(parseOutbox({ v: 1, entries: [{ id: "x" }] })).toBeNull();
    expect(parseOutbox("outbox")).toBeNull();
  });

  it("never gives a counter an entry holds, given up or not, and tidies what the conversation has passed", () => {
    let box = withEntry(EMPTY_OUTBOX, entry("a", 0, "given_up") as never);
    box = withEntry(box, entry("b", 1, "failed") as never);
    expect(parseOutbox(box)).toEqual(box);
    expect(nextCounter(0, box, conv)).toBe(2);
    expect(nextCounter(5, box, conv)).toBe(5);
    expect(tidy(box, conv, 1).entries.map((e) => e.counter)).toEqual([1]);
  });
});

describe("what a wallet result means for a letter", () => {
  it("only accepted is on chain; a wallet error or a page that stopped waiting cannot be told", () => {
    expect(outcomeOf({ outcome: "accepted" } as never)).toEqual({ kind: "on_chain" });
    expect(outcomeOf({ outcome: "refused", reason: "not_in_table", programs: [] } as never)).toMatchObject({ kind: "not_sent", problem: "refused" });
    expect(outcomeOf({ outcome: "not_sent", reason: "declined" } as never)).toMatchObject({ kind: "not_sent", problem: "declined" });
    expect(outcomeOf({ outcome: "not_sent", reason: "program_not_allowed" } as never)).toMatchObject({ kind: "not_sent", problem: "not_allowed" });
    expect(outcomeOf({ outcome: "rejected" } as never)).toMatchObject({ kind: "not_sent", problem: "rejected" });
    expect(outcomeOf({ outcome: "failed", walletStatus: "Failed" } as never)).toMatchObject({ kind: "not_sent", problem: "wallet_failed" });
    expect(outcomeOf({ outcome: "wallet_error", message: "x" } as never)).toMatchObject({ kind: "maybe" });
    expect(outcomeOf({ outcome: "unknown", why: "cancelled" } as never)).toMatchObject({ kind: "maybe" });
  });

  it("through the real write path and fake Shield, while the letters program is absent: refused, Shield never asked", async () => {
    const fake = createFakeShield({ connect: ["approve"], execute: [{ value: { transactionId: "at1x" } }] });
    const { explorer } = scriptedExplorer();
    const port = lettersPort({ write: (r) => sendWrite({ port: fake, explorer }, r), records: () => readRecords(fake, explorer.network, LETTERS) });
    const read = await port.records();
    expect(read).toEqual({ ok: false, reason: "not_in_table" });
    const { sendInputs } = await import("@kalux/chain");
    const call = sendInputs("aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg", randomBytes(32), Uint8Array.of(1, 2, 3));
    if (!call.ok) throw new Error();
    const sent = await port.send(call.value);
    expect(sent).toMatchObject({ kind: "not_sent", problem: "refused", detail: "not_in_table" });
    expect(fake.calls.execute).toEqual([]);
    expect(fake.calls.records).toEqual([]);
  });
});

describe("looking a name up on the names program", () => {
  const key = (n: string) => {
    const k = nameMappingKey(n);
    if (!k.ok) throw new Error(k.reason);
    return k.value;
  };
  const info = (kind: number, field: number) => `{\n  kind: ${kind}u8,\n  field_of_work: ${field}u8,\n  registered_at: 20614010u32\n}`;

  it("owner and kind when both read; null when nobody holds it; unreadable when the program is absent", async () => {
    const { explorer } = scriptedExplorer({
      [namesPath("owner_of", key("ben-works"))]: ADDRESS_B,
      [namesPath("info", key("ben-works"))]: info(1, 4),
      [namesPath("owner_of", key("ana-k"))]: ADDRESS_A,
      [namesPath("info", key("ana-k"))]: info(2, 0),
    });
    const live = chainLookup({ explorer, table: NAMES_LIVE });
    expect(await live(name("ben-works"))).toEqual({ address: ADDRESS_B, kind: "business" });
    expect(await live(name("ana-k"))).toEqual({ address: ADDRESS_A, kind: "person" });
    expect(await live(name("nobody-here"))).toBeNull();
    const absent = chainLookup({ explorer });
    expect(await absent(name("ben-works"))).toBe("unreadable");
  });
});
