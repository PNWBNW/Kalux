// The small parts: the hello letter's shape, the outbox's reading, what a wallet result means for
// a letter, and the real wallet path while the letters program is not deployed.

import { describe, expect, it } from "vitest";
import { LETTER_BYTES, nameMappingKey } from "@kalux/chain";
import { makeMessage, messageIdFrom } from "@kalux/core";
import { toBase64Url, utf8 } from "@kalux/crypto";
import { createFakeShield, readRecords, sendWrite } from "@kalux/wallet";
import { ADDRESS_A, ADDRESS_B, NAMES_LIVE, namesPath, scriptedExplorer } from "../account/test_support";
import { chainLookup } from "./names_lookup";
import { MAX_ANSWERED, answerTag, decodeHelloLetter, encodeHelloLetter } from "./hello_letter";
import { LETTERS, outcomeOf } from "./letters";
import { EMPTY_OUTBOX, nextCounter, parseOutbox, tidy, withEntry } from "./outbox";
import { lettersPort } from "./wallet_port";
import { name, randomBytes } from "./test_support";
import type { LocalId } from "@kalux/core";

const KEY = "A2vGy0xMYDkTBdwmZQ0P-Z2GZW27GR6pJFybHcd1ufx_";

function hello(line = "") {
  const id = messageIdFrom(randomBytes(16));
  if (!id.ok) throw new Error();
  const m = makeMessage(id.value, "hello", { name: name("ana-k"), accountKind: "person", publicKey: KEY, line });
  if (!m.ok) throw new Error(m.reason);
  return m.value;
}

describe("the hello letter", () => {
  it("round trips, and starts with a brace so it is never taken for an envelope", () => {
    const h = hello("Hi there");
    const e = encodeHelloLetter(name("ben-works"), h);
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    expect(e.bytes[0]).toBe("{".charCodeAt(0));
    expect(e.bytes.length).toBeLessThanOrEqual(LETTER_BYTES);
    expect(decodeHelloLetter(e.bytes)).toEqual({ to: "ben-works", hello: h, re: [] });
  });

  it("refuses anything else", () => {
    const h = hello();
    const good = JSON.stringify({ v: 1, to: "ben-works", hello: h });
    for (const text of [
      JSON.stringify({ v: 2, to: "ben-works", hello: h }),
      JSON.stringify({ v: 1, to: "Ben Works", hello: h }),
      JSON.stringify({ v: 1, to: "ben-works", hello: h, extra: 1 }),
      JSON.stringify({ v: 1, to: "ben-works", hello: { ...h, kind: "text" } }),
      JSON.stringify({ v: 1, to: "ben-works", hello: { ...h, body: { ...h.body, publicKey: "AAAA" } } }),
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

describe("an answer's tags", () => {
  it("round trip, and the largest hello with four tags still fits one letter", async () => {
    const tags = await Promise.all([KEY, "A".repeat(44), "B".repeat(44), "C".repeat(44)].map((k) => answerTag(k)));
    expect(tags.every((t) => t !== null && t.length === 22)).toBe(true);
    expect(await answerTag(KEY)).toBe(tags[0]);
    const id = messageIdFrom(randomBytes(16));
    if (!id.ok) throw new Error();
    const worst = makeMessage(id.value, "hello", { name: name("b".repeat(31)), accountKind: "business", publicKey: KEY, line: '"'.repeat(300) });
    if (!worst.ok) throw new Error(worst.reason);
    const e = encodeHelloLetter(name("a".repeat(31)), worst.value, tags as string[]);
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    expect(e.bytes.length).toBeLessThanOrEqual(LETTER_BYTES);
    expect(decodeHelloLetter(e.bytes)?.re).toEqual(tags);
  });

  it("refuses an answer that names more than four, repeats one, or names something that is not a tag", async () => {
    const tag = (await answerTag(KEY))!;
    const h = hello();
    expect(encodeHelloLetter(name("ben-works"), h, [tag, tag]).ok).toBe(false);
    expect(encodeHelloLetter(name("ben-works"), h, ["AAAA"]).ok).toBe(false);
    const five = await Promise.all(["A", "B", "C", "D", "E"].map((c) => answerTag(c.repeat(44))));
    expect(five.length).toBeGreaterThan(MAX_ANSWERED);
    expect(encodeHelloLetter(name("ben-works"), h, five as string[]).ok).toBe(false);
    for (const re of [[], [tag, tag], ["AAAA"], five, "x", [1]]) {
      expect(decodeHelloLetter(utf8(JSON.stringify({ v: 1, to: "ben-works", hello: h, re })))).toBeNull();
    }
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
