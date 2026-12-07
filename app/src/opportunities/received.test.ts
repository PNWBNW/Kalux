// Responses received, over the fake opportunities and names programs (chain's readers over a
// scripted explorer) and the fake letters chain: a response becomes a connected conversation on both
// sides; forged senders, people's names, the poster's own name, junk, job applications and another
// opportunity's parcel are set aside; a second response and one from another field are kept and
// marked; a name given up after responding reads as given up, not forged; the verdict is kept in the
// vault, survives a lock and travels to a second device in the saved account file; responses sealed
// to a key an edit replaced still open. Nothing is sent by reading.

import { describe, expect, it } from "vitest";
import { LETTERS_PROGRAM, NAMES_PROGRAM, OPPORTUNITIES_PROGRAM, type ChainContext, buildProgramTable, helloInputs, isAddress, nameMappingKey, readOpportunity } from "@kalux/chain";
import { FIELDS_OF_WORK, type Message, type MessageId, type Name, type Opportunity, type OpportunityId, makeMessage, opportunityIdBytes, readCollection, validateOpportunity } from "@kalux/core";
import { generateKeyPair, hybridOffer, newKemSeed, opportunityLookupId, sealApplication, sealResponse } from "@kalux/crypto";
import { MemoryStore, exportAccount, importAccount, unlockAccount, vaultContext } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE } from "../account/test_support";
import { forgetNameChecks } from "../account/chain_names";
import { party } from "../apply/test_support";
import { ADDRESS_C, fakeChain, randomBytes, recordText } from "../messages/test_support";
import { loadBook, refresh, sendText } from "../messages/service";
import { type OpportunityDeps, chainId, editOpportunity, postOpportunity } from "./service";
import { type RespondDeps, respond, toRespond } from "./respond";
import {
  EMPTY_RECEIVED,
  MAX_SENDERS_PER_READ,
  RECEIVED_COLLECTION,
  type ReceiveDeps,
  checkSender,
  loadReceived,
  newKnown,
  outsideField,
  parseReceived,
  receiveLive,
  receiveResponses,
  responseRows,
  setAsideCounts,
  startSentConversations,
} from "./received";
import { ROOFING, fakeOpportunities, idOf } from "./test_support";

const ADDRESS_D = "aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6";
const ADDRESS_E = "aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e";
const PLUMBING = FIELDS_OF_WORK.codeOf("plumbing");

const NAMES = {
  "ana-k": { address: ADDRESS_A, kind: "person" },
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
  "pine-builders": { address: ADDRESS_C, kind: "business" },
  "birch-plumbing": { address: ADDRESS_D, kind: "business", field: PLUMBING },
} as const;

/** The names, opportunities and letters programs, made up: nothing here is ever signed. */
const TABLE = buildProgramTable("testnet", {
  [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [OPPORTUNITIES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [LETTERS_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
});

function opportunity(over: Record<string, unknown> = {}): Opportunity {
  const checked = validateOpportunity({
    title: "Cedar shake tear-offs to subcontract",
    area: "Bend, Oregon",
    description: "Three houses this spring.",
    fieldOfWork: "roofing",
    kind: "subcontracting",
    direction: "offering",
    place: "on-site",
    valueType: "whole-job",
    currency: "usd",
    valueMin: 400000,
    valueMax: 650000,
    ...over,
  });
  if (!checked.ok) throw new Error(JSON.stringify(checked));
  return checked.value;
}

async function setup() {
  forgetNameChecks();
  const opp = fakeOpportunities({ ...NAMES });
  const letters = fakeChain();
  const chain: ChainContext = { explorer: opp.chain.explorer, table: TABLE };
  const cedar = await party(letters, ADDRESS_B, "cedar-roofing", "business", opp.lookup);
  const pine = await party(letters, ADDRESS_C, "pine-builders", "business", opp.lookup);
  const birch = await party(letters, ADDRESS_D, "birch-plumbing", "business", opp.lookup);
  const posterDeps: OpportunityDeps = { session: cedar.session, me: cedar.deps.me, chain: opp.chain, port: opp.port(ADDRESS_B), lookup: opp.lookup, now: cedar.deps.now, random: cedar.deps.random };
  const posted = await postOpportunity(posterDeps, opportunity(), 21);
  if (!posted.ok) throw new Error(posted.reason);
  const id = posted.opportunityId;
  const respondDeps = (p: typeof pine): RespondDeps => ({ session: p.session, me: p.deps.me, chain, letters: letters.port(p.deps.me.address), now: p.deps.now, random: randomBytes, privateFee: async () => "unknown" });
  const receiveDeps = (p: typeof cedar, session = p.session): ReceiveDeps => ({ session, me: p.deps.me, chain, letters: letters.port(p.deps.me.address), now: p.deps.now, random: randomBytes });
  const shown = async (oid: OpportunityId = id) => {
    const r = await readOpportunity(chain, ADDRESS_B, chainId(oid));
    if (!r.ok || !r.value) throw new Error("not on chain");
    return toRespond(r.value, oid, "Cedar shake tear-offs to subcontract");
  };
  /** A response sealed to the opportunity's key now, sent from `from` under the poster's lookup id, as any app could. */
  const plant = async (body: Record<string, unknown>, from: string, oid: OpportunityId = id) => {
    const o = await shown(oid);
    const message = makeMessage(randomId(), "opportunity_response", { poster: ADDRESS_B, opportunityId: oid, note: "", listing: null, ...body } as never);
    if (!message.ok) throw new Error(message.reason);
    const sealed = await sealResponse({ poster: ADDRESS_B, opportunityId: opportunityIdBytes(oid), responseKey: o.responseOffer, response: message.value as unknown as Record<string, unknown> });
    if (!sealed.ok) throw new Error("seal");
    plantBytes(sealed.value.parcel, from);
  };
  const plantBytes = (parcel: Uint8Array, from: string) => {
    const call = helloInputs(ADDRESS_B, opportunityLookupId(ADDRESS_B), parcel);
    if (!call.ok) throw new Error(call.reason);
    letters.plant(ADDRESS_B, recordText(call.value.inputs, ADDRESS_B, from));
  };
  return { opp, letters, chain, cedar, pine, birch, posterDeps, id, respondDeps, receiveDeps, shown, plant, plantBytes };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const randomId = (): MessageId => {
  const hex = Array.from(randomBytes(16), (b) => b.toString(16).padStart(2, "0")).join("");
  return hex as MessageId;
};

async function data(session: ReceiveDeps["session"]) {
  const r = await loadReceived(session);
  if (!r.ok) throw new Error(r.reason);
  return r.store;
}

async function received(s: Setup, deps = s.receiveDeps(s.cedar), known = newKnown()) {
  const r = await receiveResponses(deps, known);
  if (!r.ok) throw new Error(r.reason);
  return r.report;
}

const NOTE = { note: "Two crews in Bend, free in May.", listing: null };

describe("a response becomes a connected conversation", () => {
  it("on the poster's side: admitted once, with the name, the account and the height it was checked at", async () => {
    const s = await setup();
    expect(isAddress(ADDRESS_D) && isAddress(ADDRESS_E)).toBe(true);
    const sent = await respond(s.respondDeps(s.pine), await s.shown(), NOTE);
    expect(sent.ok && sent.outcome).toEqual({ kind: "on_chain" });
    const before = s.letters.log.length;

    const report = await received(s);
    expect(report).toMatchObject({ added: 1, repeats: 0, outsideField: 0, givenUp: 0, deferred: 0 });
    // Reading sends nothing.
    expect(s.letters.log.length).toBe(before);

    const d = await data(s.cedar.session);
    expect(d.opportunities.received).toHaveLength(1);
    const r = d.opportunities.received[0]!;
    expect(r).toMatchObject({ opportunityId: s.id, from: ADDRESS_C, name: "pine-builders", checkedAt: s.opp.height });
    const c = d.book.conversations.get(r.conversationId)!;
    expect(c.hello.status).toBe("connected");
    expect(c.them).toEqual({ name: "pine-builders", address: ADDRESS_C });
    expect(c.messages).toHaveLength(1);
    expect(c.messages[0]!.mine).toBe(false);
    expect(c.messages[0]!.message.kind).toBe("opportunity_response");
    expect(d.book.keys.pairs[r.conversationId]).toBeDefined();
    expect(d.received.entries[0]).toMatchObject({ standing: "held", field: ROOFING, opportunityField: ROOFING, repeatOf: null });

    const rows = responseRows(d, s.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "pine-builders", from: ADDRESS_C, note: NOTE.note, standing: "held", repeat: false, outside: false, title: "Cedar shake tear-offs to subcontract" });
    // A core record with no stored verdict beside it makes no row: nothing would back its chain sentence.
    expect(responseRows({ ...d, received: { ...d.received, entries: [] } }, s.id)).toEqual([]);

    // A second read keeps the stored verdict and adds nothing, in this page or after a reload.
    expect(await received(s)).toMatchObject({ added: 0, kept: 1 });
    expect((await data(s.cedar.session)).opportunities.received).toHaveLength(1);
  });

  it("on both sides: the responder's conversation is made from what it kept, and the two can write to each other", async () => {
    const s = await setup();
    await respond(s.respondDeps(s.pine), await s.shown(), NOTE);
    await received(s);
    const started = await startSentConversations({ session: s.pine.session });
    expect(started).toEqual({ ok: true, started: 1 });
    expect(await startSentConversations({ session: s.pine.session })).toEqual({ ok: true, started: 0 });

    const pineBook = await loadBook(s.pine.session);
    if (!pineBook.ok) throw new Error(pineBook.reason);
    const mine = [...pineBook.book.conversations.values()][0]!;
    expect(mine.them).toEqual({ name: "cedar-roofing", address: ADDRESS_B });
    expect(mine.messages[0]!.mine).toBe(true);

    const cedarData = await data(s.cedar.session);
    const theirs = cedarData.opportunities.received[0]!.conversationId;
    expect(cedarData.book.keys.pairs[theirs]).toBe(pineBook.book.keys.pairs[mine.id]);

    const written = await sendText(s.cedar.deps, theirs, "Thanks. Can you start on the 12th?");
    expect(written.ok).toBe(true);
    const read = await refresh(s.pine.deps);
    expect(read.ok && read.report.added).toBe(1);
    const after = await loadBook(s.pine.session);
    if (!after.ok) throw new Error(after.reason);
    const last = after.book.conversations.get(mine.id)!.messages.at(-1)!;
    expect(last.mine).toBe(false);
    expect(last.message.kind === "text" && last.message.body.text).toBe("Thanks. Can you start on the 12th?");

    const back = await sendText(s.pine.deps, mine.id, "Yes, the 12th works.");
    expect(back.ok).toBe(true);
    expect((await refresh(s.cedar.deps)).ok).toBe(true);
    const cedarAfter = await loadBook(s.cedar.session);
    if (!cedarAfter.ok) throw new Error(cedarAfter.reason);
    const reply = cedarAfter.book.conversations.get(theirs)!.messages.at(-1)!;
    expect(reply.message.kind === "text" && reply.message.body.text).toBe("Yes, the 12th works.");
  });

  it("the poster's read also makes the poster's own sent responses into conversations (a business both posts and responds)", async () => {
    const s = await setup();
    // Pine posts too, and cedar responds to it.
    const pineOpp: OpportunityDeps = { ...s.posterDeps, session: s.pine.session, me: s.pine.deps.me, port: s.opp.port(ADDRESS_C) };
    const pinePost = await postOpportunity(pineOpp, opportunity({ title: "Scaffold to lend" }), 10);
    if (!pinePost.ok) throw new Error(pinePost.reason);
    const r = await readOpportunity(s.chain, ADDRESS_C, chainId(pinePost.opportunityId));
    if (!r.ok || !r.value) throw new Error("chain");
    expect((await respond(s.respondDeps(s.cedar), toRespond(r.value, pinePost.opportunityId, "Scaffold to lend"), NOTE)).ok).toBe(true);
    expect(await received(s)).toMatchObject({ started: 1, added: 0 });
  });
});

describe("set aside", () => {
  it("a forged sender, a person's name, the poster's own name, junk, a job application and another opportunity's parcel", async () => {
    const s = await setup();
    const second = await postOpportunity(s.posterDeps, opportunity({ title: "Second one" }), 10);
    if (!second.ok) throw new Error(second.reason);

    await s.plant({ name: "pine-builders" }, ADDRESS_A); // signed by ana's account under pine's name: forged
    await s.plant({ name: "ana-k" }, ADDRESS_A); // a person's name, held by its signer
    await s.plant({ name: "cedar-roofing" }, ADDRESS_E); // the poster's own name
    s.plantBytes(randomBytes(1_400), ADDRESS_E); // junk
    // A job application sealed to a hiring key, sent under the poster's lookup id: it never opens as a response.
    const pair = await generateKeyPair("storable");
    const app = await sealApplication({ postingId: opportunityIdBytes(s.id), hiringKey: hybridOffer(pair.publicKey, newKemSeed()), application: { v: 1, kind: "application" } });
    if (!app.ok) throw new Error("app");
    s.plantBytes(app.value.parcel, ADDRESS_C);
    // Sealed to the first opportunity's key, naming the second.
    {
      const o = await s.shown();
      const message = makeMessage(randomId(), "opportunity_response", { poster: ADDRESS_B, opportunityId: second.opportunityId, name: "pine-builders" as Name, note: "", listing: null });
      if (!message.ok) throw new Error("msg");
      const sealed = await sealResponse({ poster: ADDRESS_B, opportunityId: opportunityIdBytes(s.id), responseKey: o.responseOffer, response: message.value as unknown as Record<string, unknown> });
      if (!sealed.ok) throw new Error("seal");
      s.plantBytes(sealed.value.parcel, ADDRESS_C);
    }

    const report = await received(s);
    expect(report.added).toBe(0);
    expect(report.setAside).toMatchObject({ forged: 1, person_name: 1, own_name: 1, junk: 2, other_opportunity: 1 });
    const d = await data(s.cedar.session);
    expect(d.opportunities.received).toEqual([]);
    expect(d.book.index.entries).toEqual([]);
    expect(d.received.setAside).toHaveLength(6);
    expect(setAsideCounts(d, s.id)).toMatchObject({ forged: 1, person_name: 1, own_name: 1, other_opportunity: 1, junk: 0 });
    expect(setAsideCounts(d)).toMatchObject({ junk: 2 });

    // Set aside for good: a reload does not open them again, and a real response still comes in.
    await respond(s.respondDeps(s.pine), await s.shown(), NOTE);
    const again = await received(s);
    expect(again).toMatchObject({ added: 1, kept: 6 });
  });

  it("a name this app keeps back, unless the admin kept it for exactly that account", async () => {
    const s = await setup();
    s.opp.names.set("kalux-team", { address: ADDRESS_E, kind: "business" });
    await s.plant({ name: "kalux-team" }, ADDRESS_E);
    expect((await received(s)).setAside.refused_name).toBe(1);

    const t = await setup();
    t.opp.names.set("kalux-team", { address: ADDRESS_E, kind: "business" });
    t.opp.keptFor.set("kalux-team", ADDRESS_E);
    await t.plant({ name: "kalux-team" }, ADDRESS_E);
    expect(await received(t)).toMatchObject({ added: 1 });
  });

  it("a kept-back name whose reserved_for or owner_of read fails waits for the next check, not set aside", async () => {
    const key = nameMappingKey("kalux-team");
    if (!key.ok) throw new Error("key");
    for (const mapping of ["reserved_for", "owner_of"]) {
      const s = await setup();
      s.opp.names.set("kalux-team", { address: ADDRESS_E, kind: "business" });
      s.opp.keptFor.set("kalux-team", ADDRESS_E);
      await s.plant({ name: "kalux-team" }, ADDRESS_E);
      const path = `program/${idOf(NAMES_PROGRAM)}/mapping/${mapping}/${key.value}`;
      s.opp.failing.add(path);
      const first = await received(s);
      expect(first).toMatchObject({ added: 0, deferred: 1 });
      expect(first.setAside.refused_name).toBe(0);
      expect((await data(s.cedar.session)).received).toEqual(EMPTY_RECEIVED);
      s.opp.failing.delete(path);
      expect(await received(s)).toMatchObject({ added: 1 });
    }
  });

  it("a sender that is not an address, checked with chain's isAddress", async () => {
    const s = await setup();
    const bad = `${ADDRESS_C.slice(0, -1)}${ADDRESS_C.endsWith("q") ? "p" : "q"}`;
    expect(await checkSender(s.chain, s.cedar.deps.me, "pine-builders" as Name, bad, 10)).toEqual({ kind: "set_aside", reason: "bad_sender" });
    expect(await checkSender(s.chain, s.cedar.deps.me, "pine-builders" as Name, ADDRESS_C, 10)).toEqual({ kind: "admit", standing: "held", field: ROOFING, checkedAt: 10 });
  });

  it("the same record handed in again is one response, not a second", async () => {
    const s = await setup();
    await respond(s.respondDeps(s.pine), await s.shown(), NOTE);
    await received(s);
    // The very same record bytes from the same signer are one parcel: its stored verdict stands.
    const hello = s.letters.log.find((r) => r.owner === ADDRESS_B)!;
    s.letters.plant(ADDRESS_B, hello.text);
    expect(await received(s)).toMatchObject({ added: 0 });
    expect((await data(s.cedar.session)).opportunities.received).toHaveLength(1);
  });
});

describe("marked", () => {
  it("a second response from one sender is kept beside the first and marked", async () => {
    const s = await setup();
    await respond(s.respondDeps(s.pine), await s.shown(), NOTE);
    // The same account responds again, from another app or device.
    await s.plant({ name: "pine-builders", note: "And a third crew in June." }, ADDRESS_C);
    const report = await received(s);
    expect(report).toMatchObject({ added: 2, repeats: 1 });
    const rows = responseRows(await data(s.cedar.session), s.id);
    expect(rows.map((r) => r.repeat).sort()).toEqual([false, true]);
  });

  it("a response from a business in another field is kept and marked outside the field", async () => {
    const s = await setup();
    await respond(s.respondDeps(s.birch), await s.shown(), NOTE);
    expect(await received(s)).toMatchObject({ added: 1, outsideField: 1 });
    const row = responseRows(await data(s.cedar.session), s.id)[0]!;
    expect(row).toMatchObject({ name: "birch-plumbing", outside: true });
  });

  it("an opportunity open to any field marks nobody outside it; the rule itself", () => {
    expect(outsideField({ field: PLUMBING, opportunityField: 0 })).toBe(false);
    expect(outsideField({ field: PLUMBING, opportunityField: ROOFING })).toBe(true);
    expect(outsideField({ field: ROOFING, opportunityField: ROOFING })).toBe(false);
    expect(outsideField({ field: null, opportunityField: ROOFING })).toBeNull();
    expect(outsideField({ field: ROOFING, opportunityField: null })).toBeNull();
  });
});

describe("a name given up after responding (the design's O-14)", () => {
  it("is read as given up, not forged, on a second device without the stored verdict; with it, the verdict stands", async () => {
    const s = await setup();
    // A saved account file of the poster from before any response: keys, no verdicts.
    const early = await exportAccount(s.cedar.ctx, s.cedar.session);
    await respond(s.respondDeps(s.pine), await s.shown(), NOTE);
    // Device one reads it while the name is held.
    expect(await received(s)).toMatchObject({ added: 1 });
    const late = await exportAccount(s.cedar.ctx, s.cedar.session);

    // Then the responder gives the name up.
    s.opp.height += 50;
    s.opp.release("pine-builders");

    // Device one, after a reload: the stored verdict, unchanged.
    expect(await received(s)).toMatchObject({ added: 0, kept: 1 });
    expect((await data(s.cedar.session)).received.entries[0]!.standing).toBe("held");

    // Device two, from the early file: decides now, from the chain's last release.
    const two = vaultContext({ store: new MemoryStore() });
    const opened = await importAccount(two, { file: early, username: s.cedar.username, role: "business", passphrase: PASSPHRASE });
    if (!opened.ok) throw new Error(opened.reason);
    const report = await received(s, s.receiveDeps(s.cedar, opened.session));
    expect(report).toMatchObject({ added: 1, givenUp: 1 });
    expect(report.setAside.forged).toBe(0);
    const d2 = await data(opened.session);
    expect(d2.received.entries[0]).toMatchObject({ standing: "given_up", field: null });
    expect(d2.opportunities.received[0]!.checkedAt).toBe(s.opp.height);
    expect(responseRows(d2, s.id)[0]).toMatchObject({ standing: "given_up", outside: null });

    // Device three, from the file saved after the read: the verdict travels with it.
    const three = vaultContext({ store: new MemoryStore() });
    const copied = await importAccount(three, { file: late, username: s.cedar.username, role: "business", passphrase: PASSPHRASE });
    if (!copied.ok) throw new Error(copied.reason);
    expect(await received(s, s.receiveDeps(s.cedar, copied.session))).toMatchObject({ added: 0, kept: 1 });
    expect((await data(copied.session)).received.entries[0]!.standing).toBe("held");
  });

  it("a name released and registered again by another account: a response from the first holder still reads as given up", async () => {
    const s = await setup();
    const early = await exportAccount(s.cedar.ctx, s.cedar.session);
    await respond(s.respondDeps(s.pine), await s.shown(), NOTE);
    s.opp.release("pine-builders");
    s.opp.names.set("pine-builders", { address: ADDRESS_E, kind: "business" });
    const two = vaultContext({ store: new MemoryStore() });
    const opened = await importAccount(two, { file: early, username: s.cedar.username, role: "business", passphrase: PASSPHRASE });
    if (!opened.ok) throw new Error(opened.reason);
    expect(await received(s, s.receiveDeps(s.cedar, opened.session))).toMatchObject({ added: 1, givenUp: 1 });
  });

  it("a sender that never held the name reads as forged, even when the name was released by someone else", async () => {
    const s = await setup();
    s.opp.release("pine-builders");
    await s.plant({ name: "pine-builders" }, ADDRESS_E);
    expect((await received(s)).setAside.forged).toBe(1);
  });
});

describe("the response key", () => {
  it("a response sealed to a key an edit replaced still opens, beside one sealed to the new key", async () => {
    const s = await setup();
    await respond(s.respondDeps(s.pine), await s.shown(), NOTE);
    const edited = await editOpportunity(s.posterDeps, s.id, opportunity({ title: "Cedar shake tear-offs, new key" }), 21, { newKey: true });
    expect(edited.ok).toBe(true);
    await respond(s.respondDeps(s.birch), await s.shown(), NOTE);
    const report = await received(s);
    expect(report).toMatchObject({ added: 2, deferred: 0 });
    expect(report.setAside.junk).toBe(0);
  });

  it("with no response key on this device, nothing is decided: the parcels wait", async () => {
    const s = await setup();
    await respond(s.respondDeps(s.pine), await s.shown(), NOTE);
    // Another business account that posted nothing reads the same records under its own lookup id: none.
    expect(await received(s, s.receiveDeps(s.birch))).toMatchObject({ added: 0, noKeys: true, deferred: 0 });
  });
});

describe("reading", () => {
  it("defers when the names program cannot be read, and decides on the next read", async () => {
    const s = await setup();
    await respond(s.respondDeps(s.pine), await s.shown(), NOTE);
    const key = nameMappingKey("pine-builders");
    if (!key.ok) throw new Error("key");
    const ownerPath = `program/${idOf(NAMES_PROGRAM)}/mapping/owner_of/${key.value}`;
    s.opp.failing.add(ownerPath);
    expect(await received(s)).toMatchObject({ added: 0, deferred: 1 });
    expect((await data(s.cedar.session)).received).toEqual(EMPTY_RECEIVED);
    s.opp.failing.delete(ownerPath);
    expect(await received(s)).toMatchObject({ added: 1 });
  });

  it("reads at most MAX_SENDERS_PER_READ senders at once; the rest wait for the next read", async () => {
    const s = await setup();
    for (let i = 0; i < MAX_SENDERS_PER_READ + 2; i++) await s.plant({ name: `pine-builders` }, i % 2 === 0 ? ADDRESS_C : ADDRESS_D);
    // Two senders only: every parcel is read in one go.
    expect((await received(s)).deferred).toBe(0);
    const t = await setup();
    const names = Array.from({ length: MAX_SENDERS_PER_READ + 2 }, (_, i) => `firm-${String.fromCharCode(97 + i)}`);
    for (const n of names) t.opp.names.set(n, { address: ADDRESS_E, kind: "business" });
    for (const n of names) await t.plant({ name: n }, ADDRESS_E);
    const first = await received(t);
    expect(first.added).toBe(MAX_SENDERS_PER_READ);
    expect(first.deferred).toBe(2);
    expect(await received(t)).toMatchObject({ added: 2, deferred: 0 });
  });

  it("a person's account reads nothing; the programs absent from the table refuse before reading", async () => {
    const s = await setup();
    const ana = await party(s.letters, ADDRESS_A, "ana-k", "person", s.opp.lookup);
    expect(await receiveResponses({ ...s.receiveDeps(s.cedar), session: ana.session, me: ana.deps.me })).toEqual({ ok: true, report: expect.objectContaining({ added: 0 }) });
    const absent: ChainContext = { ...s.chain, table: buildProgramTable("testnet", { [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) }, [OPPORTUNITIES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) } }) };
    expect(receiveLive(absent)).toBe(false);
    expect(receiveLive(s.chain)).toBe(true);
    expect(await receiveResponses({ ...s.receiveDeps(s.cedar), chain: absent })).toEqual({ ok: false, reason: "not_live" });
  });
});

describe("kept in the vault", () => {
  it("the verdicts, the conversations and the response keys survive a lock and reopen", async () => {
    const s = await setup();
    await respond(s.respondDeps(s.pine), await s.shown(), NOTE);
    await s.plant({ name: "pine-builders" }, ADDRESS_A);
    await received(s);
    const before = await data(s.cedar.session);
    s.cedar.session.lock();
    const back = await unlockAccount(s.cedar.ctx, { username: s.cedar.username, role: "business", passphrase: PASSPHRASE });
    if (!back.ok) throw new Error(back.reason);
    const after = await data(back.session);
    expect(after.received).toEqual(before.received);
    expect(after.opportunities.received).toEqual(before.opportunities.received);
    expect([...after.book.conversations.keys()]).toEqual([...before.book.conversations.keys()]);
    expect(after.book.keys.opportunity[s.id]).toHaveLength(1);
    // Nothing more to decide after the reopen.
    expect(await received(s, s.receiveDeps(s.cedar, back.session))).toMatchObject({ added: 0, kept: 2 });
  });

  it("the collection reads back strictly", () => {
    expect(parseReceived(undefined)).toEqual(EMPTY_RECEIVED);
    expect(parseReceived({ v: 1, entries: [], setAside: [] })).toEqual(EMPTY_RECEIVED);
    expect(parseReceived({ v: 2, entries: [], setAside: [] })).toBeNull();
    expect(parseReceived({ v: 1, entries: [], setAside: [], extra: 1 })).toBeNull();
    expect(parseReceived({ v: 1, entries: [], setAside: [{ key: "a".repeat(64), reason: "maybe", opportunityId: null, at: 1 }] })).toBeNull();
    const s = { key: "a".repeat(64), reason: "junk", opportunityId: null, at: 1 };
    expect(parseReceived({ v: 1, entries: [], setAside: [s] })).toEqual({ v: 1, entries: [], setAside: [s] });
    // One parcel decided twice is damage.
    expect(parseReceived({ v: 1, entries: [], setAside: [s, s] })).toBeNull();
    expect(RECEIVED_COLLECTION).toBe("opportunity_received");
  });

  it("the collection is written in the vault alongside core's, and core's reads its record back", async () => {
    const s = await setup();
    await respond(s.respondDeps(s.pine), await s.shown(), NOTE);
    await received(s);
    await s.cedar.session.transaction(async (tx) => {
      expect(parseReceived(await tx.read(RECEIVED_COLLECTION))?.entries).toHaveLength(1);
      const core = readCollection("opportunities", await tx.read("opportunities"));
      expect(core.ok && core.value.kind === "opportunities" && core.value.value.received).toHaveLength(1);
    });
  });
});

describe("words", () => {
  it("a response's message is the one core checks: an opportunity_response naming the poster", () => {
    const m = makeMessage(randomId(), "opportunity_response", { poster: ADDRESS_B, opportunityId: "1".repeat(62), name: "pine-builders", note: "", listing: null } as never);
    expect(m.ok && (m.value as Message).kind).toBe("opportunity_response");
  });
});
