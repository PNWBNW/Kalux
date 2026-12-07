// The business's copies of a credential's seed, through core's own send path: after the opening
// is sent and the worker's `credential_kept` has arrived, nothing core wrote for the business
// still holds the seed.

import { toBase64Url } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import { parseVouched, vouchedAfterKept } from "./collections";
import { type Conversation, PAGE_MESSAGES, pageOut, parseConversation, parseStoredMessage, receiveHello, recordHelloSent, recordSent, setKeys, startWithHello } from "./conversation";
import { credentialIdText, validateCredentialFacts } from "./credential";
import { CREDENTIAL_SENT_NOTE, holderLock, prepareCredential, recordCredentialSent } from "./credential_id";
import { MIN_SEALED_SEED_BYTES, type Message, type MessageKind, makeMessage } from "./message";
import type { Name } from "./names";
import { BASE_POINT, localId, messageId } from "./test_support";

const run = (start: number, length: number) => Uint8Array.from({ length }, (_, i) => (start + i) & 0xff);
const SUBJECT = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const ISSUER = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z";

function unwrap<T>(r: { ok: true; value: T } | { ok: false; reason: unknown }): T {
  if (!r.ok) throw new Error(`expected ok, got ${String(r.reason)}`);
  return r.value;
}

let ids = 5000;
function msg(kind: MessageKind, body: unknown): Message {
  return unwrap(makeMessage(messageId(++ids), kind, body as never));
}
const hello = (name: string, accountKind: string) => msg("hello", { name, accountKind, publicKey: toBase64Url(BASE_POINT), line: "" });

/** The business's side of a conversation with the worker, connected and with its pair key. */
function connected(): Conversation {
  let c = unwrap(startWithHello(localId(), { name: "sam-rivera" as Name, address: null }));
  c = unwrap(recordHelloSent(c, hello("ridge-homes", "business"), 1));
  c = receiveHello(c, hello("sam-rivera", "person"), SUBJECT, 2).conversation;
  return unwrap(setKeys(c, { mySide: "low", pairKeyRef: localId() }));
}

/** A credential prepared for the worker, its `credential` message and the business's `vouched` list at "delivered". */
function vouch(conversation: Conversation) {
  const request = messageId(++ids);
  const lock = unwrap(holderLock(run(1, 32)));
  const facts = validateCredentialFacts({ kind: "skill", fields: { skill: "Slate roofing", level: "expert" } });
  if (!facts.ok) throw new Error("facts");
  const made = unwrap(prepareCredential({ issuer: ISSUER, issuerName: "ridge-homes", subject: SUBJECT, lock, facts: facts.value, seed: run(100, 32) }));
  const seed = toBase64Url(made.seed);
  const records = made.records.map((r) => toBase64Url(r));
  // The seed travels sealed to the worker's offer (app/src/credentials/seed_seal.ts); here only its length matters.
  const sealedSeed = toBase64Url(new Uint8Array(MIN_SEALED_SEED_BYTES + 60).fill(7));
  const delivery = msg("credential", { request, issuerName: "ridge-homes", sealedSeed, facts: records });
  const vouched = unwrap(
    parseVouched({
      v: 1,
      entries: [
        {
          ref: localId(),
          conversationId: conversation.id,
          request,
          issuer: ISSUER,
          issuerName: "ridge-homes",
          subject: SUBJECT,
          lock: toBase64Url(lock),
          holder: toBase64Url(made.holder),
          root: toBase64Url(made.root),
          id: credentialIdText(made.id),
          facts: records,
          seed,
          stage: "delivered",
          createdAt: 1,
        },
      ],
    }),
  );
  return { made, seed, records, delivery, vouched };
}

describe("the seed after the opening is sent and kept", () => {
  it("is in neither the business's conversation nor its vouched list", () => {
    let c = connected();
    const { made, seed, records, delivery, vouched } = vouch(c);
    c = unwrap(recordCredentialSent(c, delivery, c.nextOut, 3));
    const after = vouchedAfterKept(vouched, SUBJECT, credentialIdText(made.id));

    const conversationText = JSON.stringify(c);
    expect(conversationText).not.toContain(seed);
    // The records hold the words; without the seed they are no use for a presentation, and they
    // stay in `vouched` only, never in the conversation.
    for (const r of records) expect(conversationText).not.toContain(r);
    expect(JSON.stringify(after)).not.toContain(seed);
    expect(after.entries[0]?.stage).toBe("kept");
    // What was written reads back from the vault.
    expect(parseConversation(JSON.parse(conversationText)).ok).toBe(true);
    expect(parseVouched(JSON.parse(JSON.stringify(after))).ok).toBe(true);
  });

  it("keeps a note under the same message id and counter, so the message cannot be recorded twice and the next counter moves on", () => {
    const c = connected();
    const { delivery } = vouch(c);
    const counter = c.nextOut;
    const sent = unwrap(recordCredentialSent(c, delivery, counter, 3));
    expect(sent.nextOut).toBe(counter + 1);
    expect(sent.messages.length).toBe(c.messages.length + 1);
    expect(sent.messages[sent.messages.length - 1]).toEqual({
      message: { v: 1, id: delivery.id, kind: "note", body: { text: CREDENTIAL_SENT_NOTE } },
      mine: true,
      counter,
      at: 3,
    });
    expect(recordCredentialSent(sent, delivery, sent.nextOut, 4)).toEqual({ ok: false, reason: "duplicate_id" });
    expect(recordSent(sent, delivery, sent.nextOut, 4)).toEqual({ ok: false, reason: "duplicate_id" });
  });

  it("the page the note later moves to holds no seed either", () => {
    let c = connected();
    const { seed, delivery } = vouch(c);
    c = unwrap(recordCredentialSent(c, delivery, c.nextOut, 3));
    let at = 4;
    let paged: ReturnType<typeof pageOut> = null;
    while (paged === null) {
      const sent = recordSent(c, msg("text", { text: "On site at seven." }), c.nextOut, at++);
      if (sent.ok) c = sent.value;
      else {
        expect(sent.reason).toBe("needs_page_out");
        paged = pageOut(c);
      }
    }
    expect(paged.page.length).toBe(PAGE_MESSAGES);
    expect(paged.page.some((m) => m.message.id === delivery.id && m.message.kind === "note")).toBe(true);
    expect(JSON.stringify(paged.page)).not.toContain(seed);
    for (const m of paged.page) expect(parseStoredMessage(JSON.parse(JSON.stringify(m))).ok).toBe(true);
  });

  it("refuses any other kind, a message out of shape and a counter behind, and changes nothing", () => {
    const c = connected();
    const { delivery } = vouch(c);
    expect(recordCredentialSent(c, msg("text", { text: "Hello." }), c.nextOut, 3)).toEqual({ ok: false, reason: "not_a_credential" });
    expect(recordCredentialSent(c, { ...delivery, body: { ...delivery.body, sealedSeed: "short" } }, c.nextOut, 3)).toEqual({ ok: false, reason: "bad_body" });
    expect(recordCredentialSent(c, delivery, c.nextOut - 1, 3)).toEqual({ ok: false, reason: "bad_counter" });
    // Before the two accounts are connected there are no keys to send under.
    const fresh = unwrap(startWithHello(localId(), { name: "sam-rivera" as Name, address: null }));
    expect(recordCredentialSent(fresh, delivery, 0, 3).ok).toBe(false);
  });
});
