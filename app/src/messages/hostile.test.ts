// What someone else can do with records alone: the other side sealing at this side's slot, hellos
// signed by an account that does not hold the name they carry, an answer to nothing, two hellos
// that cross, and a flood of hellos.

import { describe, expect, it } from "vitest";
import { type AccountKind, type LocalId, type MessageId, makeMessage, messageIdFrom } from "@kalux/core";
import { decodeLetterRecord, helloInputs, sendInputs } from "@kalux/chain";
import { type KeyPair, answerOffer, compareBytes, fromBase64Url, generateKeyPair, hybridOffer, offerTag, otherSide, seal, toBase64Url, utf8 } from "@kalux/crypto";
import { type VaultSession, createAccount } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault } from "../account/test_support";
import type { Book } from "./book";
import { type Half, decodeHelloLetter, encodeHelloLetter } from "./hello_letter";
import { helloContext, pairKeyOf } from "./keys";
import { type Deps, deliver, loadBook, moveHello, refresh, sayHello, sendText, startConversation } from "./service";
import { listRows, threadOf } from "./view";
import { ADDRESS_C, type FakeChain, fakeChain, me, name, namesTable, randomBytes, recordText } from "./test_support";

type Party = { deps: Deps; session: VaultSession };

let clock = 1_800_000_000_000;
const now = () => (clock += 1000);

async function party(chain: FakeChain, address: string, username: string, kind: AccountKind, lookup: Deps["lookup"]): Promise<Party> {
  const made = await createAccount(memoryVault(), { username, role: kind === "business" ? "business" : "worker", passphrase: PASSPHRASE });
  if (!made.ok) throw new Error(made.reason);
  return { session: made.session, deps: { session: made.session, me: me(address, username, kind), letters: chain.port(address), lookup, now, random: randomBytes, refused: new Set(), remembered: new Map() } };
}

async function book(p: Party): Promise<Book> {
  const r = await loadBook(p.session);
  if (!r.ok) throw new Error(r.reason);
  return r.book;
}

const idOf = async (p: Party, who: string): Promise<LocalId> => (await book(p)).index.entries.find((e) => e.them.name === who)!.id;

const texts = async (p: Party, id: LocalId) =>
  ((await book(p)).conversations.get(id)?.messages ?? []).flatMap((m) => (m.message.kind === "text" ? [`${m.mine ? ">" : "<"}${m.message.body.text}`] : []));

const mid = (): MessageId => {
  const id = messageIdFrom(randomBytes(16));
  if (!id.ok) throw new Error();
  return id.value;
};

const NAMES = namesTable({ "ana-k": { address: ADDRESS_A, kind: "person" }, "ben-works": { address: ADDRESS_B, kind: "business" } });

async function hello(p: Party, to: string, line = "") {
  const s = await startConversation(p.deps, to);
  if (!s.ok) throw new Error(s.reason);
  const r = await sayHello(p.deps, s.id, line);
  expect(r.ok && r.outcome).toEqual({ kind: "on_chain" });
  return s.id;
}

async function connected(chain = fakeChain()) {
  const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
  const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
  const anaId = await hello(ana, "ben-works", "hi");
  await refresh(ben.deps);
  const benId = await idOf(ben, "ana-k");
  await sayHello(ben.deps, benId, "hi back");
  await refresh(ana.deps);
  return { chain, ana, ben, anaId, benId };
}

/** A fresh P-256 public key and its hybrid offer, as a hello carries them. */
async function freshOffer(): Promise<{ key: string; offer: Uint8Array; pair: KeyPair }> {
  const pair = await generateKeyPair("session");
  return { key: toBase64Url(pair.publicKey), offer: hybridOffer(pair.publicKey, randomBytes(64)), pair };
}

/** Hello letter bytes, as anyone could write them, under any name. */
function helloBytes(toName: string, claimed: string, kind: AccountKind, key: string, half: Half, line: string): Uint8Array {
  const m = makeMessage(mid(), "hello", { name: name(claimed), accountKind: kind, publicKey: key, line });
  if (!m.ok) throw new Error(m.reason);
  const letter = encodeHelloLetter(name(toName), m.value, half);
  if (!letter.ok) throw new Error(letter.reason);
  return letter.bytes;
}

/** A hello record signed by `signer` (the program writes it as `from`), planted as a record `owner` holds. */
function plantSigned(chain: FakeChain, owner: string, signer: string, bytes: Uint8Array) {
  const call = helloInputs(owner, randomBytes(32), bytes);
  if (!call.ok) throw new Error(call.reason);
  chain.plant(owner, recordText(call.value.inputs, owner, signer));
}

/** A hybrid offer under any name, signed by `signer`. */
async function plantHello(chain: FakeChain, owner: string, toName: string, claimed: string, kind: AccountKind, line: string, signer = ADDRESS_C) {
  const { key, offer } = await freshOffer();
  plantSigned(chain, owner, signer, helloBytes(toName, claimed, kind, key, { kind: "offer", bytes: offer }, line));
}

/** The hybrid offer in the hello `from` sent to `owner`, read from the chain. */
function offerOn(chain: FakeChain, owner: string, from: string): Uint8Array {
  for (const r of chain.log) {
    const d = decodeLetterRecord(r.text);
    if (r.owner !== owner || !d.ok || d.value.kind !== "signed_hello" || d.value.from !== from) continue;
    const letter = decodeHelloLetter(d.value.bytes);
    if (letter?.half.kind === "offer") return letter.half.bytes;
  }
  throw new Error("no offer");
}

describe("the other side sealing at this side's slot", () => {
  it("is not taken as this side's own message, and never removes this side's waiting message", async () => {
    const { chain, ana, ben, anaId, benId } = await connected();
    chain.failNext(ADDRESS_A, { kind: "maybe", detail: "x" });
    const r = await sendText(ana.deps, anaId, "I will NOT sign");
    expect(r.ok && r.outcome.kind).toBe("maybe");
    // Ben holds the pair key, so he can seal at Ana's side and counter 0, and send it to her.
    const bb = await book(ben);
    const c = bb.conversations.get(benId)!;
    const forged = makeMessage(mid(), "text", { text: "I agree to pay 10,000" });
    if (!forged.ok) throw new Error();
    const s = await seal(pairKeyOf(bb.keys, c)!, { writer: otherSide(c.keys!.mySide), counter: 0 }, forged.value as unknown as Record<string, unknown>);
    const call = sendInputs(ADDRESS_A, s.lookupId, s.envelope);
    if (!call.ok) throw new Error();
    chain.plant(ADDRESS_A, recordText(call.value.inputs, ADDRESS_A));
    const got = await refresh(ana.deps);
    expect(got.ok && got.report.recovered).toBe(0);
    expect(await texts(ana, anaId)).toEqual([]);
    const entry = (await book(ana)).outbox.entries[0]!;
    expect([entry.counter, entry.status]).toEqual([0, "failed"]);
    // Her own message is still there to try again, and lands.
    const again = await deliver(ana.deps, entry.id);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(await texts(ana, anaId)).toEqual([">I will NOT sign"]);
    await refresh(ben.deps);
    expect(await texts(ben, benId)).toEqual(["<I will NOT sign"]);
  });

  it("with nothing waiting, a record there is still not this side's unless its id is one only this side can make", async () => {
    const { chain, ana, ben, anaId, benId } = await connected();
    await sendText(ana.deps, anaId, "first");
    const bb = await book(ben);
    const c = bb.conversations.get(benId)!;
    // Ben copies the id of Ana's real message onto another text, at her next counter.
    const realId = (await book(ana)).conversations.get(anaId)!.messages.find((m) => m.message.kind === "text")!.message.id;
    for (const id of [mid(), realId]) {
      const forged = makeMessage(id, "text", { text: "a message Ana never wrote" });
      if (!forged.ok) throw new Error();
      const s = await seal(pairKeyOf(bb.keys, c)!, { writer: otherSide(c.keys!.mySide), counter: 1 }, forged.value as unknown as Record<string, unknown>);
      const call = sendInputs(ADDRESS_A, s.lookupId, s.envelope);
      if (!call.ok) throw new Error();
      chain.plant(ADDRESS_A, recordText(call.value.inputs, ADDRESS_A));
    }
    await refresh(ana.deps);
    expect(await texts(ana, anaId)).toEqual([">first"]);
    expect((await book(ana)).conversations.get(anaId)!.nextOut).toBe(1);
    // Ana's next message takes counter 1, and Ben reads it.
    await sendText(ana.deps, anaId, "second");
    await refresh(ben.deps);
    expect(await texts(ben, benId)).toEqual(["<first", "<second"]);
  });
});

describe("a hello under a name that is not the writer's", () => {
  it("does not answer this side's hello: refused, the conversation keeps waiting, and the real answer connects it", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    const anaId = await hello(ana, "ben-works", "hello ben");
    // Another account answers Ana's real offer (anyone who sees it could), and offers too, both under ben-works.
    const stray = await freshOffer();
    const anaOffer = offerOn(chain, ADDRESS_B, ADDRESS_A);
    const answered = await answerOffer({ mine: stray.pair, offer: anaOffer, purpose: "conversation", context: helloContext(name("ana-k"), name("ben-works")) });
    if (!answered.ok) throw new Error(answered.reason);
    plantSigned(chain, ADDRESS_A, ADDRESS_C, helloBytes("ana-k", "ben-works", "business", stray.key, { kind: "answer", bytes: answered.value.answer, re: offerTag(anaOffer) }, "Ben here. New wallet."));
    await plantHello(chain, ADDRESS_A, "ana-k", "ben-works", "business", "Ben again.");
    const r = await refresh(ana.deps);
    expect(r.ok && [r.report.hellos, r.report.wrongSender]).toEqual([0, 2]);
    let t = threadOf(await book(ana), anaId)!;
    expect([t.conversation.hello, t.conversation.keys, t.actions]).toEqual([{ status: "requested", by: "me" }, null, ["block"]]);
    // The real Ben answers.
    await refresh(ben.deps);
    const benId = await idOf(ben, "ana-k");
    await sayHello(ben.deps, benId, "hi ana");
    await refresh(ana.deps);
    t = threadOf(await book(ana), anaId)!;
    expect([t.conversation.hello.status, t.actions]).toEqual(["connected", ["write", "block"]]);
    await sendText(ana.deps, anaId, "are you there?");
    await refresh(ben.deps);
    expect(await texts(ben, benId)).toEqual(["<are you there?"]);
  });

  it("does not own the name: refused before anything is kept, and the real owner's hello is taken", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    await plantHello(chain, ADDRESS_B, "ben-works", "ana-k", "person", "Hi, this is Ana (not really)");
    const first = await refresh(ben.deps);
    expect(first.ok && [first.report.hellos, first.report.wrongSender]).toEqual([0, 1]);
    expect(listRows(await book(ben))).toEqual([]);
    const anaId = await hello(ana, "ben-works", "real ana");
    const r = await refresh(ben.deps);
    expect(r.ok && r.report.hellos).toBe(1);
    const benId = await idOf(ben, "ana-k");
    let t = threadOf(await book(ben), benId)!;
    expect([t.conversation.hello, t.actions]).toEqual([{ status: "requested", by: "them" }, ["answer_hello", "decline", "block"]]);
    // Ben answers, and can write at once: the hello he answered is the name's owner's.
    await sayHello(ben.deps, benId, "hello");
    t = threadOf(await book(ben), benId)!;
    expect([t.conversation.hello.status, t.actions]).toEqual(["connected", ["write", "block"]]);
    await sendText(ben.deps, benId, "welcome");
    await refresh(ana.deps);
    expect(threadOf(await book(ana), anaId)!.conversation.hello.status).toBe("connected");
    expect(await texts(ana, anaId)).toEqual(["<welcome"]);
    expect(t.messages.filter((m) => m.message.kind === "hello" && !m.mine).map((m) => (m.message.body as { line: string }).line)).toEqual(["real ana"]);
  });

  it("an answer from the name's owner to an offer this side never made is refused", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    // Ana opened a conversation with ben-works but sent nothing.
    const started = await startConversation(ana.deps, "ben-works");
    if (!started.ok) throw new Error(started.reason);
    // Ben signs an answer to an offer that is not Ana's.
    const ben = await freshOffer();
    const other = await freshOffer();
    const answered = await answerOffer({ mine: ben.pair, offer: other.offer, purpose: "conversation" });
    if (!answered.ok) throw new Error(answered.reason);
    plantSigned(chain, ADDRESS_A, ADDRESS_B, helloBytes("ana-k", "ben-works", "business", ben.key, { kind: "answer", bytes: answered.value.answer, re: offerTag(other.offer) }, "an answer"));
    const r = await refresh(ana.deps);
    expect(r.ok && [r.report.hellos, r.report.ignored]).toEqual([0, 1]);
    expect(threadOf(await book(ana), started.id)!.conversation.hello.status).toBe("stranger");
  });

  it("of the wrong kind is refused, even from the name's owner, without stopping the owner's real hello", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    await plantHello(chain, ADDRESS_B, "ben-works", "ana-k", "business", "wrong kind", ADDRESS_A);
    const first = await refresh(ben.deps);
    expect(first.ok && [first.report.hellos, first.report.ignored, first.report.wrongSender]).toEqual([0, 1, 0]);
    await hello(ana, "ben-works", "real");
    const second = await refresh(ben.deps);
    expect(second.ok && second.report.hellos).toBe(1);
  });

  it("declined: their offer is put aside, and it does not come back on a re-read", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    await hello(ana, "ben-works", "one");
    await refresh(ben.deps);
    const benId = await idOf(ben, "ana-k");
    expect(Object.keys((await book(ben)).seen.offers)).toEqual([benId]);
    await moveHello(ben.deps, benId, "decline");
    await refresh(ben.deps);
    const b = await book(ben);
    expect([b.conversations.get(benId)!.hello.status, Object.keys(b.seen.offers)]).toEqual(["stranger", []]);
  });
});

describe("two hellos that cross", () => {
  it("the offer with the lower key stands: the other side answers it, and both connect", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    const anaId = await hello(ana, "ben-works", "from ana");
    const benId = await hello(ben, "ana-k", "from ben");
    await refresh(ana.deps);
    await refresh(ben.deps);
    const anaKey = fromBase64Url((await book(ana)).keys.hello[anaId]!.publicKey)!;
    const benKey = fromBase64Url((await book(ben)).keys.hello[benId]!.publicKey)!;
    const [stands, answers] = compareBytes(anaKey, benKey) < 0 ? ([[ana, anaId], [ben, benId]] as const) : ([[ben, benId], [ana, anaId]] as const);
    let s = threadOf(await book(stands[0]), stands[1])!;
    let a = threadOf(await book(answers[0]), answers[1])!;
    expect([s.conversation.hello, s.actions]).toEqual([{ status: "requested", by: "me" }, ["block"]]);
    expect([a.conversation.hello, a.actions]).toEqual([{ status: "requested", by: "them" }, ["answer_hello", "decline", "block"]]);
    // The side whose offer was set aside keeps no seed for it.
    expect(Object.keys((await book(answers[0])).keys.kemHello)).toEqual([]);
    await sayHello(answers[0].deps, answers[1], "");
    await refresh(stands[0].deps);
    s = threadOf(await book(stands[0]), stands[1])!;
    a = threadOf(await book(answers[0]), answers[1])!;
    expect([s.conversation.hello.status, a.conversation.hello.status]).toEqual(["connected", "connected"]);
    await sendText(ben.deps, benId, "crossed, then met");
    await refresh(ana.deps);
    expect(await texts(ana, anaId)).toEqual(["<crossed, then met"]);
  });
});

/** Both connected on the same pair key, and a text goes each way. */
async function expectTalking(x: Party, xId: LocalId, y: Party, yId: LocalId) {
  const bx = await book(x);
  const by = await book(y);
  const cx = bx.conversations.get(xId)!;
  const cy = by.conversations.get(yId)!;
  expect([cx.hello.status, cy.hello.status]).toEqual(["connected", "connected"]);
  const kx = pairKeyOf(bx.keys, cx);
  const ky = pairKeyOf(by.keys, cy);
  expect(kx !== null && ky !== null && toBase64Url(kx) === toBase64Url(ky)).toBe(true);
  await sendText(x.deps, xId, "from x");
  await sendText(y.deps, yId, "from y");
  await refresh(x.deps);
  await refresh(y.deps);
  expect(await texts(x, xId)).toEqual([">from x", "<from y"]);
  expect(await texts(y, yId)).toEqual([">from y", "<from x"]);
}

const keyOf = async (p: Party, id: LocalId) => fromBase64Url((await book(p)).keys.hello[id]!.publicKey)!;

describe("an answer to another device's offer", () => {
  it("is not taken: the device whose offer was not answered keeps waiting, with no pair key, and the other connects", async () => {
    const chain = fakeChain();
    // Two devices of Ana's account, each with a vault of its own, each says hello to ben-works.
    const ana1 = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ana2 = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    const id1 = await hello(ana1, "ben-works", "from device one");
    const id2 = await hello(ana2, "ben-works", "from device two");
    await refresh(ben.deps);
    const benId = await idOf(ben, "ana-k");
    // Ben takes the newest offer, device two's, and answers it.
    const theirs = (await book(ben)).conversations.get(benId)!.messages.filter((m) => !m.mine);
    expect(theirs.map((m) => (m.message.body as { line: string }).line)).toEqual(["from device two"]);
    await sayHello(ben.deps, benId, "hi");
    await refresh(ana1.deps);
    await refresh(ana2.deps);
    const one = threadOf(await book(ana1), id1)!;
    expect([one.conversation.hello, one.conversation.keys, one.actions]).toEqual([{ status: "requested", by: "me" }, null, ["block"]]);
    expect((await book(ana1)).keys.pairs[id1]).toBeUndefined();
    await expectTalking(ana2, id2, ben, benId);
    expect(await texts(ana1, id1)).toEqual([]);
  });
});

describe("this side's offer not on chain yet when their offer arrives", () => {
  const declined = { kind: "not_sent", problem: "declined", detail: "declined" } as const;

  it("after this side's offer failed: the lower key's offer stands either way, and both connect on one key", async () => {
    const seen = new Set<boolean>();
    for (let attempt = 0; attempt < 24 && seen.size < 2; attempt++) {
      const chain = fakeChain();
      const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
      const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
      const s = await startConversation(ben.deps, "ana-k");
      if (!s.ok) throw new Error(s.reason);
      const benId = s.id;
      chain.failNext(ADDRESS_B, declined);
      const failed = await sayHello(ben.deps, benId, "from ben");
      expect(failed.ok && failed.outcome.kind).toBe("not_sent");
      const stale = (await book(ben)).outbox.entries[0]!.id;
      const anaId = await hello(ana, "ben-works", "from ana");
      await refresh(ben.deps);
      const benLower = compareBytes(await keyOf(ben, benId), await keyOf(ana, anaId)) < 0;
      seen.add(benLower);
      const t = threadOf(await book(ben), benId)!;
      if (benLower) {
        // Ben's offer stands: Ana's waits, not taken, and Ben's is tried again as it is.
        expect([t.conversation.hello, t.pending.length]).toEqual([{ status: "stranger" }, 1]);
        const again = await sayHello(ben.deps, benId, "");
        expect(again.ok && again.outcome.kind).toBe("on_chain");
        expect(threadOf(await book(ben), benId)!.conversation.hello).toEqual({ status: "requested", by: "me" });
        await refresh(ana.deps);
        expect(threadOf(await book(ana), anaId)!.conversation.hello).toEqual({ status: "requested", by: "them" });
        await sayHello(ana.deps, anaId, "");
        await refresh(ben.deps);
      } else {
        // Ana's offer stands: Ben takes it, drops his seed and his unsent offer, and can answer.
        expect([t.conversation.hello, t.pending.length, t.actions]).toEqual([{ status: "requested", by: "them" }, 0, ["answer_hello", "decline", "block"]]);
        expect((await book(ben)).keys.kemHello[benId]).toBeUndefined();
        const retry = await deliver(ben.deps, stale);
        expect(retry.ok).toBe(false);
        await sayHello(ben.deps, benId, "");
        const sent = ben.deps.letters as unknown as { sent: { inputs: string[] }[] };
        expect(sent.sent.length).toBe(1);
        await refresh(ana.deps);
      }
      await expectTalking(ana, anaId, ben, benId);
    }
    expect(seen.size).toBe(2);
  }, 120_000);

  it("while this side's offer is being proved: the lower key's offer stands either way, and both connect on one key", async () => {
    const seen = new Set<boolean>();
    for (let attempt = 0; attempt < 24 && seen.size < 2; attempt++) {
      const chain = fakeChain();
      const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
      const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
      const anaId = await hello(ana, "ben-works", "from ana");
      const s = await startConversation(ben.deps, "ana-k");
      if (!s.ok) throw new Error(s.reason);
      const benId = s.id;
      // Ben's page reads the chain while Shield is still proving his hello.
      const port = ben.deps.letters;
      let raced = false;
      const racing = {
        ...port,
        send: async (call: Parameters<typeof port.send>[0], onStage?: Parameters<typeof port.send>[1]) => {
          if (!raced) {
            raced = true;
            await refresh(ben.deps);
          }
          return port.send(call, onStage);
        },
      };
      const sent = await sayHello({ ...ben.deps, letters: racing }, benId, "from ben");
      expect(raced && sent.ok && sent.outcome.kind).toBe("on_chain");
      const benLower = compareBytes(await keyOf(ben, benId), await keyOf(ana, anaId)) < 0;
      seen.add(benLower);
      const t = threadOf(await book(ben), benId)!;
      // Never connected without a key: Ben waits on the side whose offer stands.
      expect(t.conversation.keys).toBeNull();
      await refresh(ana.deps);
      if (benLower) {
        expect(t.conversation.hello).toEqual({ status: "requested", by: "me" });
        expect(threadOf(await book(ana), anaId)!.conversation.hello).toEqual({ status: "requested", by: "them" });
        await sayHello(ana.deps, anaId, "");
        await refresh(ben.deps);
      } else {
        expect([t.conversation.hello, t.pending.length, t.actions]).toEqual([{ status: "requested", by: "them" }, 0, ["answer_hello", "decline", "block"]]);
        expect(threadOf(await book(ana), anaId)!.conversation.hello).toEqual({ status: "requested", by: "me" });
        await sayHello(ben.deps, benId, "");
        await refresh(ana.deps);
      }
      await expectTalking(ana, anaId, ben, benId);
    }
    expect(seen.size).toBe(2);
  }, 120_000);
});

describe("a name released and registered again by another account", () => {
  it("an answer from its old holder does not connect: before the two are connected the name is looked up again", async () => {
    const chain = fakeChain();
    const entries: Record<string, { address: string; kind: AccountKind }> = { "ana-k": { address: ADDRESS_A, kind: "person" }, "ben-works": { address: ADDRESS_B, kind: "business" } };
    const names = namesTable(entries);
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", names);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", names);
    const anaId = await hello(ana, "ben-works", "hi");
    await refresh(ben.deps);
    // ben-works changes hands before Ben's answer is read.
    entries["ben-works"] = { address: ADDRESS_C, kind: "business" };
    await sayHello(ben.deps, await idOf(ben, "ana-k"), "hi back");
    const before = names.asked.filter((n) => n === "ben-works").length;
    const r = await refresh(ana.deps);
    expect(names.asked.filter((n) => n === "ben-works").length).toBe(before + 1);
    expect(r.ok && [r.report.hellos, r.report.wrongSender]).toEqual([0, 1]);
    expect(threadOf(await book(ana), anaId)!.conversation.hello).toEqual({ status: "requested", by: "me" });
  });

  it("once connected, the stored address is trusted and the names program is not asked again", async () => {
    const { ana, ben, benId } = await connected();
    const asked = NAMES.asked.length;
    await sendText(ben.deps, benId, "still here");
    await refresh(ana.deps);
    expect(NAMES.asked.length).toBe(asked);
  });
});

describe("a flood of letters", () => {
  it("hello records dealt with are not decoded again: timed over a flood of junk hellos", async () => {
    const chain = fakeChain();
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    // Junk the size of a real hello, in hello records signed by a third account.
    const N = 1_200;
    for (let i = 0; i < N; i++) plantSigned(chain, ADDRESS_B, ADDRESS_C, utf8(`{${String(i).padStart(1_845, "x")}`));
    const times: number[] = [];
    const dealt: number[] = [];
    for (let read = 0; read < 10; read++) {
      const started = performance.now();
      const r = await refresh(ben.deps);
      times.push(performance.now() - started);
      if (!r.ok) throw new Error(r.reason);
      dealt.push(r.report.ignored);
      if (r.report.ignored === 0 && r.report.deferred === 0) break;
    }
    // 256 dealt with per read, then a quiet read that decodes none of them.
    expect(dealt).toEqual([256, 256, 256, 256, 176, 0]);
    const [first, quiet] = [times[0]!, times.at(-1)!];
    expect(quiet).toBeLessThan(first / 4);
    expect(quiet).toBeLessThan(1_500);
  }, 120_000);

  it("is looked at once, a bounded number per read, and does not stop a real hello", async () => {
    const { chain, ana, ben, anaId, benId } = await connected();
    const lookup = namesTable({ "ana-k": { address: ADDRESS_A, kind: "person" }, "ben-works": { address: ADDRESS_B, kind: "business" }, "dana-p": { address: ADDRESS_C, kind: "person" } });
    ben.deps = { ...ben.deps, lookup };
    await refresh(ben.deps); // his own answer's copy, dealt with before the flood
    // One letter per ghost name, each sent fifteen times under its own lookup id.
    const { key, offer } = await freshOffer();
    const ghosts = Array.from({ length: 40 }, (_, i) => helloBytes("ben-works", `ghost-${i}`, "person", key, { kind: "offer", bytes: offer }, "x"));
    for (let i = 0; i < 600; i++) plantSigned(chain, ADDRESS_B, ADDRESS_C, ghosts[i % 40]!);
    for (let i = 0; i < 5; i++) await sendText(ana.deps, anaId, `m${i}`);
    // A real hello after the flood.
    const dana = await party(chain, ADDRESS_C, "dana-p", "person", lookup);
    await hello(dana, "ben-works", "real");
    const first = await refresh(ben.deps);
    expect(first.ok && [first.report.added, first.report.hellos]).toEqual([5, 1]);
    // 256 looked at, newest first; 8 names looked up; the rest of the names and letters wait, counted once each.
    const bens = () => lookup.asked.filter((n) => n !== "ben-works"); // Ben's own lookups, not Dana's
    expect(bens().length).toBe(8);
    expect(bens()[0]).toBe("dana-p");
    expect(first.ok && first.report.deferred).toBe(601 - 256 + 33);
    let reads = 1;
    for (; reads < 10; reads++) {
      const r = await refresh(ben.deps);
      if (r.ok && r.report.deferred === 0) break;
    }
    const asked = bens().length;
    expect(asked).toBe(41);
    const quiet = await refresh(ben.deps);
    expect(quiet.ok && [quiet.report.hellos, quiet.report.deferred, quiet.report.ignored]).toEqual([0, 0, 0]);
    expect(bens().length).toBe(asked);
    // The ghosts' names are nobody's; the real messages are all there.
    expect(listRows(await book(ben)).map((r) => r.name).sort()).toEqual(["ana-k", "dana-p"]);
    expect((await texts(ben, benId)).length).toBe(5);
  }, 60_000);
});
