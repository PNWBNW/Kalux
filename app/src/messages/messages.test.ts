// Two accounts talking through a fake chain: the hello, messages in order and out of order, a
// duplicate, a gap beyond the window, junk, a paged message, a lock and a second device.

import { describe, expect, it } from "vitest";
import { type AccountKind, type LocalId, MAX_TEXT_BYTES, type MessageId, makeMessage, messageIdFrom } from "@kalux/core";
import { HELLO_BYTES, decodeLetterRecord, helloInputs, messageCalls, sendInputs } from "@kalux/chain";
import { HYBRID_ANSWER_BYTES, HYBRID_OFFER_BYTES, generateKeyPair, hybridOffer, pack, seal, toBase64Url, utf8 } from "@kalux/crypto";
import { type VaultContext, type VaultSession, createAccount, exportAccount, importAccount, unlockAccount, vaultContext, MemoryStore } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault } from "../account/test_support";
import { pairKeyOf } from "./keys";
import { decodeHelloLetter, encodeHelloLetter } from "./hello_letter";
import { type Deps, deliver, giveUp, loadBook, moveHello, refresh, sayHello, sendText, startConversation, markRead } from "./service";
import { type Book } from "./book";
import { countText, largestSealedSize } from "./composer";
import { listRows, threadOf } from "./view";
import { ADDRESS_C, type FakeChain, fakeChain, me, name, namesTable, randomBytes, recordText } from "./test_support";

type Party = { deps: Deps; ctx: VaultContext; session: VaultSession; username: string; role: "worker" | "business" };

let clockNow = 1_800_000_000_000;
const now = () => (clockNow += 1000);

async function party(chain: FakeChain, address: string, username: string, kind: AccountKind, lookup: Deps["lookup"], ctx = memoryVault()): Promise<Party> {
  const role = kind === "business" ? "business" : "worker";
  const made = await createAccount(ctx, { username, role, passphrase: PASSPHRASE });
  if (!made.ok) throw new Error(made.reason);
  return { ctx, session: made.session, username, role, deps: { session: made.session, me: me(address, username, kind), letters: chain.port(address), lookup, now, random: randomBytes, refused: new Set() } };
}

async function book(p: Party | Deps): Promise<Book> {
  const read = await loadBook("deps" in p ? p.deps.session : p.session);
  if (!read.ok) throw new Error(read.reason);
  return read.book;
}

async function only(p: Party): Promise<LocalId> {
  const b = await book(p);
  expect(b.index.entries.length).toBe(1);
  return b.index.entries[0]!.id;
}

async function texts(p: Party, id?: LocalId): Promise<string[]> {
  const b = await book(p);
  const c = b.conversations.get(id ?? (await only(p)));
  return (c?.messages ?? []).flatMap((m) => (m.message.kind === "text" ? [`${m.mine ? ">" : "<"}${m.message.body.text}`] : []));
}

const NAMES = namesTable({ "ana-k": { address: ADDRESS_A, kind: "person" }, "ben-works": { address: ADDRESS_B, kind: "business" } });

/** Ana says hello to Ben's business; Ben answers. Both connected. */
async function connected(chain = fakeChain()) {
  const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
  const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
  const started = await startConversation(ana.deps, "Ben-Works ");
  if (!started.ok) throw new Error(started.reason);
  const hi = await sayHello(ana.deps, started.id, "Hello from Ana");
  expect(hi.ok && hi.outcome).toEqual({ kind: "on_chain" });
  const got = await refresh(ben.deps);
  expect(got.ok && got.report.hellos).toBe(1);
  const benId = await only(ben);
  const answer = await sayHello(ben.deps, benId, "Hi Ana");
  expect(answer.ok && answer.outcome).toEqual({ kind: "on_chain" });
  const back = await refresh(ana.deps);
  expect(back.ok && back.report.hellos).toBe(1);
  const a = (await book(ana)).conversations.get(started.id)!;
  const b = (await book(ben)).conversations.get(benId)!;
  expect([a.hello.status, b.hello.status]).toEqual(["connected", "connected"]);
  expect(a.keys && b.keys && a.keys.mySide !== b.keys.mySide).toBe(true);
  return { chain, ana, ben, anaId: started.id, benId };
}

const mid = (): MessageId => {
  const id = messageIdFrom(randomBytes(16));
  if (!id.ok) throw new Error();
  return id.value;
};

const send = async (p: Party, id: LocalId, text: string) => {
  const r = await sendText(p.deps, id, text);
  if (!r.ok) throw new Error(r.reason);
  expect(r.outcome).toEqual({ kind: "on_chain" });
};

/** The records owned by `address`, as the chain keeps them, in order. */
const owned = (chain: FakeChain, address: string) => chain.log.filter((r) => r.owner === address);

/**
 * A hello record as the letters program makes it: signed by `signer` (the program writes it as
 * `from`), owned by `owner`, saying it is from `claimed`. `bytes` replaces the letter's bytes.
 */
async function signedHello(signer: string, owner: string, to: string, claimed: string, kind: AccountKind, bytes?: Uint8Array): Promise<string> {
  const pair = await generateKeyPair("session");
  const h = makeMessage(mid(), "hello", { name: name(claimed), accountKind: kind, publicKey: toBase64Url(pair.publicKey), line: "it is me" });
  if (!h.ok) throw new Error(h.reason);
  const letter = encodeHelloLetter(name(to), h.value, { kind: "offer", bytes: hybridOffer(pair.publicKey, randomBytes(64)) });
  if (!letter.ok) throw new Error(letter.reason);
  const call = helloInputs(owner, randomBytes(32), bytes ?? letter.bytes);
  if (!call.ok) throw new Error(call.reason);
  return recordText(call.value.inputs, owner, signer);
}

describe("the hello", () => {
  it("connects two accounts, each with a key of its own for this conversation, and both agree the pair key", async () => {
    const { ana, ben, anaId, benId } = await connected();
    const ka = pairKeyOf((await book(ana)).keys, (await book(ana)).conversations.get(anaId)!);
    const kb = pairKeyOf((await book(ben)).keys, (await book(ben)).conversations.get(benId)!);
    expect(ka && kb && toBase64Url(ka) === toBase64Url(kb)).toBe(true);
    // Ben's list shows Ana, with her hello as the last message and one unread.
    const rows = listRows(await book(ben));
    expect(rows.map((r) => [r.name, r.hello])).toEqual([["ana-k", "connected"]]);
  });

  it("is hybrid and signed: Ana's offer and Ben's answer each name their signer, and carry P-256 with ML-KEM-768", async () => {
    const { chain, ana, ben, anaId, benId } = await connected();
    const hellos = chain.log.flatMap((r) => {
      const d = decodeLetterRecord(r.text);
      return d.ok && d.value.kind === "signed_hello" ? [{ owner: r.owner, from: d.value.from, letter: decodeHelloLetter(d.value.bytes) }] : [];
    });
    // Each hello gives the recipient a record and the signer a copy; both name the signer.
    expect(hellos.map((h) => [h.owner, h.from, h.letter?.half.kind, h.letter?.half.bytes.length])).toEqual([
      [ADDRESS_B, ADDRESS_A, "offer", HYBRID_OFFER_BYTES],
      [ADDRESS_A, ADDRESS_A, "offer", HYBRID_OFFER_BYTES],
      [ADDRESS_A, ADDRESS_B, "answer", HYBRID_ANSWER_BYTES],
      [ADDRESS_B, ADDRESS_B, "answer", HYBRID_ANSWER_BYTES],
    ]);
    // Each hello went through the signed hello function, in one call that fits one hello record.
    for (const t of chain.log.map((r) => decodeLetterRecord(r.text))) expect(t.ok && t.value.bytes.length).toBeLessThanOrEqual(HELLO_BYTES);
    // Once connected, neither side keeps an ML-KEM seed or a half.
    for (const [p, id] of [[ana, anaId], [ben, benId]] as const) {
      const b = await book(p);
      expect([Object.keys(b.keys.kemHello), Object.keys(b.seen.offers), Object.keys(b.seen.answers)]).toEqual([[], [], []]);
      expect(b.conversations.get(id)?.keys).not.toBeNull();
    }
    // Both write at once: the side that answered does not wait for a first message.
    await send(ben, benId, "first from Ben");
    await send(ana, anaId, "first from Ana");
    await refresh(ana.deps);
    await refresh(ben.deps);
    expect(await texts(ana, anaId)).toEqual([">first from Ana", "<first from Ben"]);
    expect(await texts(ben, benId)).toEqual([">first from Ben", "<first from Ana"]);
  });

  it("refuses a downgraded hello: a version 1 hello, or an offer with no ML-KEM part, even from the name's owner", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    const pair = await generateKeyPair("session");
    const h = makeMessage(mid(), "hello", { name: name("ana-k"), accountKind: "person", publicKey: toBase64Url(pair.publicKey), line: "" });
    if (!h.ok) throw new Error();
    const v1 = utf8(JSON.stringify({ v: 1, to: "ben-works", hello: h.value }));
    const p256Only = utf8(JSON.stringify({ v: 2, to: "ben-works", hello: h.value, offer: toBase64Url(Uint8Array.of(1, ...pair.publicKey)) }));
    for (const bytes of [v1, p256Only]) chain.plant(ADDRESS_B, await signedHello(ADDRESS_A, ADDRESS_B, "ben-works", "ana-k", "person", bytes));
    // The same version 1 hello as an ordinary letter, which names no sender.
    const plain = sendInputs(ADDRESS_B, randomBytes(32), v1);
    if (!plain.ok) throw new Error();
    chain.plant(ADDRESS_B, recordText(plain.value.inputs, ADDRESS_B));
    const r = await refresh(ben.deps);
    expect(r.ok && [r.report.hellos, r.report.ignored]).toEqual([0, 3]);
    expect((await book(ben)).index.entries).toEqual([]);
    // Ana's own hybrid hello still gets through.
    const s = await startConversation(ana.deps, "ben-works");
    if (!s.ok) throw new Error();
    await sayHello(ana.deps, s.id, "");
    const again = await refresh(ben.deps);
    expect(again.ok && again.report.hellos).toBe(1);
  });

  it("refuses names that cannot be written to", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    expect(await startConversation(ana.deps, "ana-k")).toEqual({ ok: false, reason: "own_name" });
    expect(await startConversation(ana.deps, "no such name!")).toEqual({ ok: false, reason: "bad_name" });
    expect(await startConversation(ana.deps, "nobody-here")).toEqual({ ok: false, reason: "not_found" });
    const twice = [await startConversation(ana.deps, "ben-works"), await startConversation(ana.deps, "ben-works")];
    expect(twice.map((t) => t.ok && t.existing)).toEqual([false, true]);
    expect(chain.log.length).toBe(0);
  });

  it("decline puts the hello aside; reading again does not bring it back", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    const s = await startConversation(ana.deps, "ben-works");
    if (!s.ok) throw new Error();
    await sayHello(ana.deps, s.id, "");
    await refresh(ben.deps);
    const id = await only(ben);
    expect(threadOf(await book(ben), id)?.actions).toEqual(["answer_hello", "decline", "block"]);
    expect(await moveHello(ben.deps, id, "decline")).toEqual({ ok: true });
    await refresh(ben.deps);
    expect((await book(ben)).conversations.get(id)?.hello.status).toBe("stranger");
    // Nothing went on chain from Ben.
    expect(chain.log.filter((r) => r.from === ADDRESS_B)).toEqual([]);
  });

  it("block stops hellos and messages; unblock goes back to where it was", async () => {
    const { ana, ben, anaId, benId } = await connected();
    await moveHello(ben.deps, benId, "block");
    expect(threadOf(await book(ben), benId)?.actions).toEqual(["unblock"]);
    await send(ana, anaId, "are you there?");
    const r = await refresh(ben.deps);
    expect(r.ok && r.report.added).toBe(0);
    expect(await texts(ben, benId)).toEqual([]);
    const refused = await sendText(ben.deps, benId, "hello?");
    expect(refused.ok).toBe(false);
    await moveHello(ben.deps, benId, "unblock");
    expect((await book(ben)).conversations.get(benId)?.hello.status).toBe("connected");
    // Her message, held while he blocked her, comes now.
    await refresh(ben.deps);
    expect(await texts(ben, benId)).toEqual(["<are you there?"]);
    await send(ben, benId, "back now");
    await refresh(ana.deps);
    expect(await texts(ana, anaId)).toEqual([">are you there?", "<back now"]);
  });

  it("a blocked stranger's hellos are swallowed", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    const s = await startConversation(ana.deps, "ben-works");
    if (!s.ok) throw new Error();
    await sayHello(ana.deps, s.id, "first");
    await refresh(ben.deps);
    const id = await only(ben);
    await moveHello(ben.deps, id, "block");
    // Ana gives up the old conversation's key by starting over on another device: a second hello.
    chain.plant(ADDRESS_B, owned(chain, ADDRESS_B)[0]!.text);
    const again = await refresh(ben.deps);
    expect(again.ok && again.report.hellos).toBe(0);
    expect((await book(ben)).conversations.get(id)?.hello.status).toBe("blocked");
  });

  it("a hello claiming a name its signer does not hold is refused, and the name's owner still gets through", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    // The account at ADDRESS_C signs a hybrid hello saying it is from ana-k.
    chain.plant(ADDRESS_B, await signedHello(ADDRESS_C, ADDRESS_B, "ben-works", "ana-k", "person"));
    const r = await refresh(ben.deps);
    expect(r.ok && [r.report.hellos, r.report.ignored, r.report.wrongSender]).toEqual([0, 1, 1]);
    expect((await book(ben)).index.entries).toEqual([]);
    // Not looked up again, and the name is not refused: Ana's own hello is taken.
    const s = await startConversation(ana.deps, "ben-works");
    if (!s.ok) throw new Error();
    await sayHello(ana.deps, s.id, "the real one");
    const again = await refresh(ben.deps);
    expect(again.ok && again.report.hellos).toBe(1);
    const id = await only(ben);
    expect((await book(ben)).conversations.get(id)?.them).toEqual({ name: "ana-k", address: ADDRESS_A });
    // Once a conversation with the name exists, a hello signed by another account under it is refused too.
    chain.plant(ADDRESS_B, await signedHello(ADDRESS_C, ADDRESS_B, "ben-works", "ana-k", "person"));
    const third = await refresh(ben.deps);
    expect(third.ok && [third.report.hellos, third.report.wrongSender]).toEqual([0, 1]);
    expect(threadOf(await book(ben), id)?.messages.map((m) => m.message.kind === "hello" && m.message.body.line)).toEqual(["the real one"]);
  });

  it("a hello from a name nobody holds, or of the wrong kind, is ignored and not looked up again", async () => {
    const chain = fakeChain();
    const lookup = namesTable({ "ben-works": { address: ADDRESS_B, kind: "business" }, "ana-k": { address: ADDRESS_A, kind: "person" } });
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", lookup);
    const x = await party(chain, ADDRESS_C, "ghost-name", "person", namesTable({ "ben-works": { address: ADDRESS_B, kind: "business" } }));
    const s = await startConversation(x.deps, "ben-works");
    if (!s.ok) throw new Error();
    await sayHello(x.deps, s.id, "");
    const wrongKind = await party(chain, ADDRESS_A, "ana-k", "business", NAMES);
    const s2 = await startConversation(wrongKind.deps, "ben-works");
    if (!s2.ok) throw new Error();
    await sayHello(wrongKind.deps, s2.id, "");
    const first = await refresh(ben.deps);
    expect(first.ok && [first.report.hellos, first.report.ignored]).toEqual([0, 2]);
    const asked = lookup.asked.length;
    await refresh(ben.deps);
    expect(lookup.asked.length).toBe(asked);
    expect((await book(ben)).index.entries).toEqual([]);
  });
});

describe("messages", () => {
  it("in order, both ways, with unread counts", async () => {
    const { ana, ben, anaId, benId } = await connected();
    await send(ana, anaId, "one");
    await send(ana, anaId, "two");
    await send(ana, anaId, "three");
    const r = await refresh(ben.deps);
    expect(r.ok && r.report.added).toBe(3);
    expect(await texts(ben, benId)).toEqual(["<one", "<two", "<three"]);
    expect(listRows(await book(ben))[0]?.unread).toBe(4); // the hello and three messages
    await markRead(ben.deps, benId);
    expect(listRows(await book(ben))[0]?.unread).toBe(0);
    await send(ben, benId, "got them");
    await refresh(ana.deps);
    expect(await texts(ana, anaId)).toEqual([">one", ">two", ">three", "<got them"]);
  });

  it("out of order inside the window", async () => {
    const { chain, ana, ben, anaId, benId } = await connected();
    chain.holding = true;
    await send(ana, anaId, "first");
    chain.holding = false;
    await send(ana, anaId, "second");
    await send(ana, anaId, "third");
    const r1 = await refresh(ben.deps);
    expect(r1.ok && r1.report.added).toBe(2);
    expect(await texts(ben, benId)).toEqual(["<second", "<third"]);
    chain.showAll();
    const r2 = await refresh(ben.deps);
    expect(r2.ok && r2.report.added).toBe(1);
    expect((await texts(ben, benId)).sort()).toEqual(["<first", "<second", "<third"]);
  });

  it("a duplicate record is kept once", async () => {
    const { chain, ana, ben, anaId, benId } = await connected();
    await send(ana, anaId, "only once");
    const rec = owned(chain, ADDRESS_B).at(-1)!;
    chain.plant(ADDRESS_B, rec.text);
    const r = await refresh(ben.deps);
    expect(r.ok && r.report.added).toBe(1);
    const again = await refresh(ben.deps);
    expect(again.ok && again.report.added).toBe(0);
    expect(await texts(ben, benId)).toEqual(["<only once"]);
  });

  it("a gap beyond the window waits until the messages before it arrive", async () => {
    const { chain, ana, ben, anaId, benId } = await connected();
    chain.holding = true;
    for (let i = 0; i < 10; i++) await send(ana, anaId, `m${i}`);
    const mine = owned(chain, ADDRESS_B).filter((r) => r.from === ADDRESS_A && !r.shown);
    expect(mine.length).toBe(10);
    mine[9]!.shown = true; // counter 9: beyond 0..7
    const r1 = await refresh(ben.deps);
    expect(r1.ok && r1.report.added).toBe(0);
    mine[0]!.shown = true; // counter 0 arrives; the window is now 1..8, and 9 still waits
    const r2 = await refresh(ben.deps);
    expect(r2.ok && r2.report.added).toBe(1);
    chain.showAll();
    const r3 = await refresh(ben.deps);
    expect(r3.ok && r3.report.added).toBe(9);
    expect((await texts(ben, benId)).length).toBe(10);
  });

  it("junk records are dropped without a lookup, a fee or a change", async () => {
    const { chain, ana, ben, anaId, benId } = await connected();
    const before = await book(ben);
    const asked = NAMES.asked.length;
    const junk = sendInputs(ADDRESS_B, randomBytes(32), randomBytes(500));
    if (!junk.ok) throw new Error();
    chain.plant(ADDRESS_B, recordText(junk.value.inputs, ADDRESS_B));
    chain.plant(ADDRESS_B, "{ not: a record }");
    chain.plant(ADDRESS_B, recordText(junk.value.inputs, ADDRESS_A)); // owned by someone else
    // A hello signed by Ana that says it is to someone else.
    chain.plant(ADDRESS_B, await signedHello(ADDRESS_A, ADDRESS_B, "someone-else", "ana-k", "person"));
    const r = await refresh(ben.deps);
    expect(r.ok && [r.report.added, r.report.hellos, r.report.dropped]).toEqual([0, 0, 0]);
    expect(r.ok && r.report.ignored).toBeGreaterThanOrEqual(3);
    expect(NAMES.asked.length).toBe(asked);
    const after = await book(ben);
    expect(after.conversations.get(benId)).toEqual(before.conversations.get(benId));
    expect(chain.log.filter((x) => x.from === ADDRESS_B).length).toBe(2); // only Ben's hello and its copy
  });

  it("a long message goes as a page, with no copy for the sender, and is read on the other side", async () => {
    const { chain, ana, ben, anaId, benId } = await connected();
    // Random letters do not deflate much, so this cannot fit a letter.
    const long = toBase64Url(randomBytes(2_000));
    expect(countText(long).goes).toBe("maybe_page");
    const before = chain.log.length;
    await send(ana, anaId, long);
    const made = chain.log.slice(before);
    expect(made.map((r) => [r.owner, r.page])).toEqual([[ADDRESS_B, true]]);
    const r = await refresh(ben.deps);
    expect(r.ok && r.report.added).toBe(1);
    expect(await texts(ben, benId)).toEqual([`<${long}`]);
  });

  it("joins a message of several pages, in any order, and waits for a missing one", async () => {
    const { chain, ana, ben, anaId, benId } = await connected();
    // Sealed at Ana's next slot: a message larger than any text, cut into pages by chain's builder.
    const b = await book(ana);
    const c = b.conversations.get(anaId)!;
    const key = pairKeyOf(b.keys, c)!;
    const big = { v: 1, id: "0".repeat(32), kind: "text", body: { text: toBase64Url(randomBytes(20_000)) } };
    const sealed = await seal(key, { writer: c.keys!.mySide, counter: c.nextOut }, big);
    const calls = messageCalls(ADDRESS_B, sealed.lookupId, sealed.envelope);
    if (!calls.ok) throw new Error(calls.reason);
    expect(calls.value.length).toBe(3);
    const port = chain.port(ADDRESS_A);
    chain.holding = true;
    for (const call of [...calls.value].reverse()) await port.send(call);
    chain.holding = false;
    const pages = owned(chain, ADDRESS_B).filter((r) => r.page);
    pages[0]!.shown = true;
    pages[2]!.shown = true;
    const r1 = await refresh(ben.deps);
    expect(r1.ok && [r1.report.incomplete, r1.report.dropped]).toEqual([1, 0]);
    chain.showAll();
    const r2 = await refresh(ben.deps);
    // Joined and opened under the pair key; core refuses a text past its limit, and the slot is used up.
    expect(r2.ok && [r2.report.incomplete, r2.report.dropped, r2.report.added]).toEqual([0, 1, 0]);
    expect(await texts(ben, benId)).toEqual([]);
  });

  it("a failed send keeps its sealed bytes; trying again sends the same letter", async () => {
    const { chain, ana, ben, anaId, benId } = await connected();
    chain.failNext(ADDRESS_A, { kind: "not_sent", problem: "declined", detail: "declined" });
    const r = await sendText(ana.deps, anaId, "try me");
    expect(r.ok && r.outcome.kind).toBe("not_sent");
    const b = await book(ana);
    const entry = b.outbox.entries[0]!;
    expect([entry.status, entry.problem, entry.counter]).toEqual(["failed", "declined", 0]);
    expect(await texts(ana, anaId)).toEqual([]);
    expect(threadOf(b, anaId)?.pending.map((e) => e.status)).toEqual(["failed"]);
    const again = await deliver(ana.deps, entry.id);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect((await book(ana)).outbox.entries).toEqual([]);
    expect(await texts(ana, anaId)).toEqual([">try me"]);
    await refresh(ben.deps);
    expect(await texts(ben, benId)).toEqual(["<try me"]);
  });

  it("an answer that cannot be told keeps the counter when given up, so the next message does not reuse it", async () => {
    const { chain, ana, ben, anaId, benId } = await connected();
    chain.failNext(ADDRESS_A, { kind: "maybe", detail: "wallet_error" });
    await sendText(ana.deps, anaId, "lost?");
    const entry = (await book(ana)).outbox.entries[0]!;
    expect(entry.problem).toBe("uncertain");
    await giveUp(ana.deps, entry.id);
    expect((await book(ana)).outbox.entries.map((e) => e.status)).toEqual(["given_up"]);
    await send(ana, anaId, "next");
    const c = (await book(ana)).conversations.get(anaId)!;
    expect(c.messages.filter((m) => m.message.kind === "text").map((m) => m.counter)).toEqual([1]);
    await refresh(ben.deps);
    expect(await texts(ben, benId)).toEqual(["<next"]);
  });
});

describe("keeping and recovering", () => {
  it("survives a lock: reopened with the passphrase, the conversation and its keys are there", async () => {
    const { ana, ben, anaId, benId } = await connected();
    await send(ana, anaId, "before the lock");
    await refresh(ben.deps);
    ana.session.lock();
    await expect(loadBook(ana.session)).rejects.toThrow();
    const back = await unlockAccount(ana.ctx, { username: ana.username, role: ana.role, passphrase: PASSPHRASE });
    if (!back.ok) throw new Error(back.reason);
    const deps: Deps = { ...ana.deps, session: back.session };
    expect(await texts({ ...ana, session: back.session, deps }, anaId)).toEqual([">before the lock"]);
    await send({ ...ana, session: back.session, deps }, anaId, "after the lock");
    await refresh(ben.deps);
    expect(await texts(ben, benId)).toEqual(["<before the lock", "<after the lock"]);
  });

  it("a second device with only the saved-account file and the chain", async () => {
    const { chain, ana, ben, anaId, benId } = await connected();
    await send(ana, anaId, "saved in the file");
    const file = await exportAccount(ana.ctx, ana.session);
    // After the file was saved: Ana writes twice more, Ben answers.
    await send(ana, anaId, "after the file 1");
    await send(ana, anaId, "after the file 2");
    await refresh(ben.deps);
    await send(ben, benId, "Ben's answer");

    const other = vaultContext({ store: new MemoryStore() });
    const opened = await importAccount(other, { file, username: ana.username, role: ana.role, passphrase: PASSPHRASE });
    if (!opened.ok) throw new Error(opened.reason);
    const deps: Deps = { ...ana.deps, session: opened.session, letters: chain.port(ADDRESS_A) };
    const second: Party = { ...ana, ctx: other, session: opened.session, deps };
    expect(await texts(second, anaId)).toEqual([">saved in the file"]);
    const r = await refresh(deps);
    expect(r.ok && [r.report.recovered, r.report.added]).toEqual([2, 1]);
    expect(await texts(second, anaId)).toEqual([">saved in the file", ">after the file 1", ">after the file 2", "<Ben's answer"]);
    // The second device's next message takes the next counter, so Ben reads it.
    await send(second, anaId, "from the second device");
    await refresh(ben.deps);
    expect((await texts(ben, benId)).at(-1)).toBe("<from the second device");
  });

  it("a second device recovers a hello sent after the file only when the file holds its key", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    const s = await startConversation(ana.deps, "ben-works");
    if (!s.ok) throw new Error();
    // The key is made when the hello is first queued; a hello that fails still leaves it.
    chain.failNext(ADDRESS_A, { kind: "not_sent", problem: "declined", detail: "declined" });
    await sayHello(ana.deps, s.id, "");
    const file = await exportAccount(ana.ctx, ana.session);
    const entry = (await book(ana)).outbox.entries[0]!;
    await deliver(ana.deps, entry.id);
    await refresh(ben.deps);
    await sayHello(ben.deps, await only(ben), "");
    const other = vaultContext({ store: new MemoryStore() });
    const opened = await importAccount(other, { file, username: ana.username, role: ana.role, passphrase: PASSPHRASE });
    if (!opened.ok) throw new Error(opened.reason);
    const deps: Deps = { ...ana.deps, session: opened.session };
    const r = await refresh(deps);
    expect(r.ok && r.report.recovered).toBe(1);
    expect((await book(deps)).conversations.get(s.id)?.hello.status).toBe("connected");
  });
});

describe("the side that answered, on a second device", () => {
  it("connects from its own answer's copy, with the pair key the file holds, and reads what follows", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    const s = await startConversation(ana.deps, "ben-works");
    if (!s.ok) throw new Error();
    await sayHello(ana.deps, s.id, "hi");
    await refresh(ben.deps);
    const benId = await only(ben);
    // Ben's answer is made, and its pair key kept, when it is first queued: a declined send leaves both.
    chain.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    await sayHello(ben.deps, benId, "hello");
    const kept = await book(ben);
    expect([kept.keys.pairs[benId] !== undefined, Object.keys(kept.seen.answers)]).toEqual([true, [benId]]);
    const file = await exportAccount(ben.ctx, ben.session);
    // Trying again sends the same answer.
    const entry = kept.outbox.entries[0]!;
    await deliver(ben.deps, entry.id);
    await refresh(ana.deps);
    await send(ana, s.id, "for both of Ben's devices");
    const other = vaultContext({ store: new MemoryStore() });
    const opened = await importAccount(other, { file, username: ben.username, role: ben.role, passphrase: PASSPHRASE });
    if (!opened.ok) throw new Error(opened.reason);
    const deps: Deps = { ...ben.deps, session: opened.session };
    const r = await refresh(deps);
    expect(r.ok && [r.report.recovered, r.report.added]).toEqual([1, 1]);
    const second: Party = { ...ben, ctx: other, session: opened.session, deps };
    expect(await texts(second, benId)).toEqual(["<for both of Ben's devices"]);
  });
});

describe("the side that answered, on a second device opened from a file saved before it answered", () => {
  it("makes the same answer again from the key pair and their offer in the file, takes the pair key, and reads and writes", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const ben = await party(chain, ADDRESS_B, "ben-works", "business", NAMES);
    const s = await startConversation(ana.deps, "ben-works");
    if (!s.ok) throw new Error();
    await sayHello(ana.deps, s.id, "hi");
    await refresh(ben.deps);
    const benId = await only(ben);
    // Saved while Ana's hello waits: the file has her offer and Ben's key pair for the conversation
    // (made when her hello was taken), and no pair key.
    const saved = await book(ben);
    expect([saved.keys.hello[benId] !== undefined, saved.keys.pairs[benId], Object.keys(saved.seen.offers)]).toEqual([true, undefined, [benId]]);
    const file = await exportAccount(ben.ctx, ben.session);
    await sayHello(ben.deps, benId, "hello");
    await refresh(ana.deps);
    await send(ana, s.id, "for both of Ben's devices");
    const other = vaultContext({ store: new MemoryStore() });
    const opened = await importAccount(other, { file, username: ben.username, role: ben.role, passphrase: PASSPHRASE });
    if (!opened.ok) throw new Error(opened.reason);
    const deps: Deps = { ...ben.deps, session: opened.session };
    const second: Party = { ...ben, ctx: other, session: opened.session, deps };
    const r = await refresh(deps);
    expect(r.ok && [r.report.recovered, r.report.added]).toEqual([1, 1]);
    const ka = pairKeyOf((await book(ana)).keys, (await book(ana)).conversations.get(s.id)!);
    const kb = pairKeyOf((await book(second)).keys, (await book(second)).conversations.get(benId)!);
    expect(ka && kb && toBase64Url(ka) === toBase64Url(kb)).toBe(true);
    expect(threadOf(await book(second), benId)!.actions).toEqual(["write", "block"]);
    expect(await texts(second, benId)).toEqual(["<for both of Ben's devices"]);
    await send(second, benId, "from Ben's second device");
    await refresh(ana.deps);
    expect((await texts(ana, s.id)).at(-1)).toBe("<from Ben's second device");
  });
});

describe("the composer's count", () => {
  it("counts UTF-8 bytes of the text as it will be kept, at the boundary", () => {
    expect(countText("a".repeat(MAX_TEXT_BYTES))).toMatchObject({ bytes: MAX_TEXT_BYTES, left: 0, over: false });
    expect(countText("a".repeat(MAX_TEXT_BYTES + 1))).toMatchObject({ left: -1, over: true });
    expect(countText(`${"a".repeat(MAX_TEXT_BYTES - 1)}é`)).toMatchObject({ bytes: MAX_TEXT_BYTES + 1, over: true });
    expect(countText(`${"a".repeat(MAX_TEXT_BYTES - 2)}é`)).toMatchObject({ bytes: MAX_TEXT_BYTES, over: false });
    expect(countText(`  ${"a".repeat(MAX_TEXT_BYTES)}  \r\n`)).toMatchObject({ bytes: MAX_TEXT_BYTES, over: false });
    expect(countText(" \n ")).toMatchObject({ bytes: 0, empty: true });
  });

  it("the boundary is the one sending keeps", async () => {
    const { ana, anaId } = await connected();
    const over = await sendText(ana.deps, anaId, "a".repeat(MAX_TEXT_BYTES + 1));
    expect(over.ok).toBe(false);
    const empty = await sendText(ana.deps, anaId, "   ");
    expect(empty.ok).toBe(false);
    const at = await sendText(ana.deps, anaId, "a".repeat(MAX_TEXT_BYTES));
    expect(at.ok).toBe(true);
  });

  it("says letter only when even the undeflated envelope fits one", async () => {
    for (const text of ["hi", "x".repeat(900), "é".repeat(470), "line\n".repeat(150)]) {
      const json = utf8(JSON.stringify({ v: 1, id: "0".repeat(32), kind: "text", body: { text } }));
      const packed = await pack(json);
      expect(largestSealedSize(text)).toBeGreaterThanOrEqual(29 + packed.length);
      expect(largestSealedSize(text)).toBe(29 + 1 + json.length);
    }
    expect(countText("short").goes).toBe("letter");
  });
});
