// What someone else can do with records alone: the other side sealing at this side's slot, hellos
// written under a name that is not the writer's, two hellos that cross, and a flood of letters.

import { describe, expect, it } from "vitest";
import { type AccountKind, type LocalId, type MessageId, makeMessage, messageIdFrom } from "@kalux/core";
import { sendInputs } from "@kalux/chain";
import { otherSide, seal } from "@kalux/crypto";
import { type VaultSession, createAccount } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault } from "../account/test_support";
import type { Book } from "./book";
import { answerTag, encodeHelloLetter } from "./hello_letter";
import { pairKeyOf } from "./keys";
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

/** A P-256 public key nobody in the test holds the private half of. */
async function strayKey(): Promise<string> {
  const x = await party(fakeChain(), ADDRESS_C, "cal-x", "person", namesTable({ "ben-works": { address: ADDRESS_B, kind: "business" } }));
  const s = await startConversation(x.deps, "ben-works");
  if (!s.ok) throw new Error();
  await sayHello(x.deps, s.id, "");
  return (await book(x)).keys.hello[s.id]!.publicKey;
}

/** A hello letter written by anyone, under any name, planted as a record `owner` holds. */
function plantHello(chain: FakeChain, owner: string, toName: string, claimed: string, kind: AccountKind, publicKey: string, line: string, re: string[] = []) {
  const m = makeMessage(mid(), "hello", { name: name(claimed), accountKind: kind, publicKey, line });
  if (!m.ok) throw new Error(m.reason);
  const letter = encodeHelloLetter(name(toName), m.value, re);
  if (!letter.ok) throw new Error(letter.reason);
  const call = sendInputs(owner, randomBytes(32), letter.bytes);
  if (!call.ok) throw new Error(call.reason);
  chain.plant(owner, recordText(call.value.inputs, owner));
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
  it("does not answer this side's hello: the conversation keeps waiting, and the real answer connects it", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    const anaId = await hello(ana, "ben-works", "hello ben");
    const key = await strayKey();
    plantHello(chain, ADDRESS_A, "ana-k", "ben-works", "business", key, "Ben here. New wallet.");
    // One that names a hello, but not Ana's.
    const tag = await answerTag(key);
    plantHello(chain, ADDRESS_A, "ana-k", "ben-works", "business", key, "Ben again.", [tag!]);
    await refresh(ana.deps);
    let t = threadOf(await book(ana), anaId)!;
    expect(t.conversation.hello).toEqual({ status: "requested", by: "me" });
    expect([t.confirmed, t.conversation.keys, t.others.length]).toEqual([false, null, 1]);
    expect(t.actions).not.toContain("write");
    // The real Ben answers.
    await refresh(ben.deps);
    const benId = await idOf(ben, "ana-k");
    await sayHello(ben.deps, benId, "hi ana");
    await refresh(ana.deps);
    t = threadOf(await book(ana), anaId)!;
    expect([t.conversation.hello.status, t.confirmed, t.others.length]).toEqual(["connected", true, 0]);
    await sendText(ana.deps, anaId, "are you there?");
    await refresh(ben.deps);
    expect(await texts(ben, benId)).toEqual(["<are you there?"]);
  });

  it("does not own the name: the real owner's later hello is kept beside it, and the answer reaches them", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    plantHello(chain, ADDRESS_B, "ben-works", "ana-k", "person", await strayKey(), "Hi, this is Ana (not really)");
    await refresh(ben.deps);
    const anaId = await hello(ana, "ben-works", "real ana");
    const r = await refresh(ben.deps);
    expect(r.ok && r.report.hellos).toBe(1);
    const benId = await idOf(ben, "ana-k");
    let t = threadOf(await book(ben), benId)!;
    expect([t.conversation.hello, t.confirmed, t.others.length]).toEqual([{ status: "requested", by: "them" }, false, 1]);
    expect(listRows(await book(ben))[0]!.confirmed).toBe(false);
    // Ben answers both. He cannot write until the one who holds ana-k writes back.
    await sayHello(ben.deps, benId, "hello");
    t = threadOf(await book(ben), benId)!;
    expect([t.conversation.hello.status, t.confirmed, t.actions]).toEqual(["connected", false, ["block"]]);
    const refused = await sendText(ben.deps, benId, "too soon");
    expect(refused).toEqual({ ok: false, reason: "not_confirmed" });
    // The real Ana finds her key in the answer and connects; her first message settles it.
    await refresh(ana.deps);
    const a = threadOf(await book(ana), anaId)!;
    expect([a.conversation.hello.status, a.confirmed]).toEqual(["connected", true]);
    await sendText(ana.deps, anaId, "it is me");
    await refresh(ben.deps);
    t = threadOf(await book(ben), benId)!;
    expect([t.confirmed, t.others.length]).toEqual([true, 0]);
    expect(t.messages.filter((m) => m.message.kind === "hello" && !m.mine).map((m) => (m.message.body as { line: string }).line)).toEqual(["real ana"]);
    expect(await texts(ben, benId)).toEqual(["<it is me"]);
    await sendText(ben.deps, benId, "welcome");
    await refresh(ana.deps);
    expect(await texts(ana, anaId)).toEqual([">it is me", "<welcome"]);
  });

  it("answered alone: the real owner answers back, and the conversation moves to their key", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    plantHello(chain, ADDRESS_B, "ben-works", "ana-k", "person", await strayKey(), "pay me");
    await refresh(ben.deps);
    const benId = await idOf(ben, "ana-k");
    await sayHello(ben.deps, benId, "who is this?");
    // Ana never said hello: Ben's answer reaches her as a hello of his.
    await refresh(ana.deps);
    const anaId = await idOf(ana, "ben-works");
    expect(threadOf(await book(ana), anaId)!.conversation.hello).toEqual({ status: "requested", by: "them" });
    await sayHello(ana.deps, anaId, "I did not write to you");
    await refresh(ben.deps);
    const t = threadOf(await book(ben), benId)!;
    expect([t.conversation.hello.status, t.confirmed]).toEqual(["connected", true]);
    expect(t.messages.filter((m) => !m.mine).map((m) => (m.message.body as { line: string }).line)).toEqual(["I did not write to you"]);
    await sendText(ben.deps, benId, "sorry, that was not you");
    await refresh(ana.deps);
    expect(await texts(ana, anaId)).toEqual(["<sorry, that was not you"]);
  });

  it("of the wrong kind is refused without stopping the name's owner", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    plantHello(chain, ADDRESS_B, "ben-works", "ana-k", "business", await strayKey(), "wrong kind");
    const first = await refresh(ben.deps);
    expect(first.ok && [first.report.hellos, first.report.ignored]).toEqual([0, 1]);
    await hello(ana, "ben-works", "real");
    const second = await refresh(ben.deps);
    expect(second.ok && second.report.hellos).toBe(1);
  });

  it("declined with the others under the name: none comes back on a re-read", async () => {
    const chain = fakeChain();
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    plantHello(chain, ADDRESS_B, "ben-works", "ana-k", "person", await strayKey(), "one");
    plantHello(chain, ADDRESS_B, "ben-works", "ana-k", "person", await strayKey(), "two");
    await refresh(ben.deps);
    const benId = await idOf(ben, "ana-k");
    expect(threadOf(await book(ben), benId)!.others.length).toBe(1);
    await moveHello(ben.deps, benId, "decline");
    await refresh(ben.deps);
    const t = threadOf(await book(ben), benId)!;
    expect([t.conversation.hello.status, t.others.length]).toEqual(["stranger", 0]);
  });
});

describe("two hellos that cross", () => {
  it("each waits for an answer; one answers, the other connects on the first message", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    const anaId = await hello(ana, "ben-works", "from ana");
    const benId = await hello(ben, "ana-k", "from ben");
    await refresh(ana.deps);
    await refresh(ben.deps);
    for (const [p, id] of [[ana, anaId], [ben, benId]] as const) {
      const t = threadOf(await book(p), id)!;
      expect([t.conversation.hello, t.others.length, t.actions]).toEqual([{ status: "requested", by: "me" }, 1, ["answer_hello", "block"]]);
    }
    await sayHello(ana.deps, anaId, "");
    await refresh(ben.deps);
    expect(threadOf(await book(ben), benId)!.confirmed).toBe(true);
    await sendText(ben.deps, benId, "crossed, then met");
    await refresh(ana.deps);
    const t = threadOf(await book(ana), anaId)!;
    expect([t.conversation.hello.status, t.confirmed]).toEqual(["connected", true]);
    expect(await texts(ana, anaId)).toEqual(["<crossed, then met"]);
  });
});

describe("a flood of letters", () => {
  it("is looked at once, a bounded number per read, and does not stop a real hello", async () => {
    const { chain, ana, ben, anaId, benId } = await connected();
    const key = await strayKey();
    const lookup = namesTable({ "ana-k": { address: ADDRESS_A, kind: "person" }, "ben-works": { address: ADDRESS_B, kind: "business" }, "dana-p": { address: ADDRESS_C, kind: "person" } });
    ben.deps = { ...ben.deps, lookup };
    await refresh(ben.deps); // his own answer's copy, dealt with before the flood
    for (let i = 0; i < 600; i++) plantHello(chain, ADDRESS_B, "ben-works", `ghost-${i % 40}`, "person", key, "x");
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
