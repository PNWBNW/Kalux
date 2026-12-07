// Applying to a job through the messages' fake chain, and once through the wallet's real write
// path with fake Shield: an application reaching the business sealed, the applicant's sent state,
// a second application refused before anything is sealed, a duplicate record dropped, an
// application whose signer does not hold its name refused, and a second one from the name's
// account kept and marked on the business's side, closed and expired postings refused (also when
// they close while the page is open), junk ignored, names nobody holds dealt with once, the
// business replying, lock and reopen, giving up, two tabs.

import { describe, expect, it } from "vitest";
import { type LocalId, type ResumeFact, applicantsCollection, makeMessage, messageIdFrom, readCollection } from "@kalux/core";
import { applicationLookupId, sealApplication } from "@kalux/crypto";
import { decodeLetterRecord, helloInputs, sendInputs } from "@kalux/chain";
import { createFakeShield, readRecords, sendWrite } from "@kalux/wallet";
import { unlockAccount } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, scriptedExplorer } from "../account/test_support";
import { refresh, sendText } from "../messages/service";
import { LETTERS } from "../messages/letters";
import { lettersPort } from "../messages/wallet_port";
import { ADDRESS_C, fakeChain, namesTable, randomBytes, recordText } from "../messages/test_support";
import { parseApplying } from "./applying";
import { type HoldLock, apply, appliedTo, deliverApplication, draftApplication, giveUpApplication, isMlKem1024Offer, loadApplications, newKnown, receiveApplications } from "./service";
import { keepPosting, newPostingId, party } from "./test_support";
import { myApplicationRows, receivedOn } from "./view";
import { postingIdBytes } from "@kalux/core";
import { editResume, loadResume } from "../resume/service";

const NAMES = namesTable({
  "ana-k": { address: ADDRESS_A, kind: "person" },
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
  "ivy-p": { address: ADDRESS_C, kind: "person" },
  "oak-builders": { address: ADDRESS_C, kind: "business" },
});

const SKILL: ResumeFact = { kind: "skill", fields: { name: "Roof repair" } } as ResumeFact;

/** Keeps these facts as the account's resume, through the resume service. */
async function keepResume(who: { session: Parameters<typeof loadApplications>[0] }, facts: readonly ResumeFact[]) {
  for (const fact of facts) {
    const now = await loadResume(who.session);
    if (!now.ok) throw new Error(now.reason);
    const r = await editResume({ session: who.session, random: randomBytes }, now.kept.facts, { kind: "add", fact });
    if (!r.ok) throw new Error(r.reason);
  }
}

async function setup() {
  const chain = fakeChain();
  const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
  const cedar = await party(chain, ADDRESS_B, "cedar-roofing", "business", NAMES);
  const posting = await keepPosting(cedar, "Roofer, full time");
  return { chain, ana, cedar, posting };
}

async function store(session: Parameters<typeof loadApplications>[0]) {
  const read = await loadApplications(session);
  if (!read.ok) throw new Error(read.reason);
  return read.store;
}

async function listOf(cedar: Awaited<ReturnType<typeof setup>>["cedar"]) {
  return cedar.session.transaction(async (tx) => {
    const raw = await tx.read("postings");
    const postings = readCollection("postings", raw);
    if (!postings.ok || postings.value.kind !== "postings") throw new Error("postings");
    const ref = postings.value.value.entries[0]!.ref;
    const r = readCollection(applicantsCollection(ref), await tx.read(applicantsCollection(ref)));
    if (!r.ok || r.value.kind !== "applicants") throw new Error("list");
    return r.value.value;
  });
}

describe("an application", () => {
  it("reaches the business sealed, and the applicant sees it as sent only once it is on chain", async () => {
    const { chain, ana, cedar, posting } = await setup();
    const stages: string[] = [];
    await keepResume(ana, [SKILL]);
    const sent = await apply(ana.deps, posting, { note: "I have five years on roofs.", facts: [SKILL] }, (s) => stages.push(s));
    expect(sent.ok && sent.outcome).toEqual({ kind: "on_chain" });
    expect(stages).toEqual(["checking", "asking", "sent"]);

    // On chain, one signed hello record to the business under the posting's application lookup id,
    // naming Ana's account as its sender; its bytes are sealed (the hybrid answer, then the envelope).
    expect(chain.log.filter((r) => r.owner === ADDRESS_B)).toHaveLength(1);
    const text = chain.log.find((r) => r.owner === ADDRESS_B)!.text;
    expect(text).not.toContain("five years");
    const record = decodeLetterRecord(text);
    expect(record.ok && record.value.kind === "signed_hello" && [record.value.from, record.value.bytes[0]]).toEqual([ADDRESS_A, 1]);

    const mine = await store(ana.session);
    const rows = myApplicationRows(mine.book, mine.applications, mine.applying);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "sent", business: "cedar-roofing", poster: ADDRESS_B, title: "Roofer, full time", state: "sent" });
    expect(mine.applying.entries).toHaveLength(0);

    const got = await receiveApplications(cedar.deps);
    expect(got.ok && got.report).toMatchObject({ added: 1, duplicates: 0, repeats: 0, ignored: 0 });
    const list = await listOf(cedar);
    expect(list.applicants.map((a) => a.name)).toEqual(["ana-k"]);
    const theirs = await store(cedar.session);
    const received = receivedOn(theirs.book, list);
    expect(received[0]).toMatchObject({ name: "ana-k", note: "I have five years on roofs.", state: "sent", unread: 1 });
    const attached = received[0]!.attached;
    expect(attached?.ok && attached.value.shown.map((f) => f.fact)).toEqual([SKILL]);
    // The business knows the applicant's address from the names program, and holds the pair key.
    const c = theirs.book.conversations.get(received[0]!.conversationId)!;
    expect(c.them).toEqual({ name: "ana-k", address: ADDRESS_A });
    expect(theirs.book.keys.pairs[c.id]).toBeDefined();
  });

  it("starts a conversation in messages: the applicant can write in it, and the business reads it and replies", async () => {
    const { ana, cedar, posting } = await setup();
    await apply(ana.deps, posting, { note: "", facts: [] });
    await receiveApplications(cedar.deps);
    const list = await listOf(cedar);
    const id = list.applicants[0]!.conversationId;
    const mine = await store(ana.session);
    const myId = [...mine.book.conversations.keys()][0]!;
    const more = await sendText({ ...ana.deps, refused: new Set() }, myId, "I can start Monday.");
    expect(more.ok && more.outcome).toEqual({ kind: "on_chain" });
    const back = await refresh({ ...cedar.deps, refused: new Set() });
    expect(back.ok && back.report.added).toBe(1);
    const theirs = await store(cedar.session);
    expect(theirs.book.conversations.get(id)!.messages.map((m) => m.message.kind)).toEqual(["application", "text"]);
    const reply = await sendText({ ...cedar.deps, refused: new Set() }, id, "Thanks. Can you start Monday?");
    expect(reply.ok && reply.outcome).toEqual({ kind: "on_chain" });
    const read = await refresh({ ...ana.deps, refused: new Set() });
    expect(read.ok && read.report.added).toBe(1);
    const ours = (await store(ana.session)).book.conversations.get(myId)!;
    expect(ours.messages.map((m) => (m.message.kind === "text" ? `${m.mine ? ">" : "<"}${m.message.body.text}` : m.message.kind))).toEqual([
      "application",
      ">I can start Monday.",
      "<Thanks. Can you start Monday?",
    ]);
  });

  it("is refused a second time before anything is sealed or asked", async () => {
    const { chain, ana, posting } = await setup();
    await apply(ana.deps, posting, { note: "First", facts: [] });
    const before = chain.log.length;
    const again = await apply(ana.deps, posting, { note: "Second", facts: [] });
    expect(again).toEqual({ ok: false, reason: "already_applied" });
    expect(chain.log.length).toBe(before);
    const mine = await store(ana.session);
    expect(appliedTo(mine, posting.postingId)).toBe(true);
    expect(mine.applications.markers).toHaveLength(1);
  });

  it("is refused while one to the same posting is still on its way", async () => {
    const { chain, ana, posting } = await setup();
    chain.failNext(ADDRESS_A, { kind: "maybe", detail: "timeout" });
    const first = await apply(ana.deps, posting, { note: "", facts: [] });
    expect(first.ok && first.outcome.kind).toBe("maybe");
    expect(await apply(ana.deps, posting, { note: "", facts: [] })).toEqual({ ok: false, reason: "already_applied" });
    const s = await store(ana.session);
    const rows = myApplicationRows(s.book, s.applications, s.applying);
    expect(rows[0]).toMatchObject({ kind: "pending", status: "failed", problem: "uncertain" });
  });

  it("to a closed, expired or removed posting, or one whose name changed hands, is refused and nothing is kept", async () => {
    const { chain, ana, posting } = await setup();
    for (const status of ["closed", "expired", "removed"] as const) {
      expect(await apply(ana.deps, { ...posting, status }, { note: "", facts: [] })).toEqual({ ok: false, reason: status });
    }
    expect(await apply(ana.deps, { ...posting, businessName: "not_held" }, { note: "", facts: [] })).toEqual({ ok: false, reason: "name_not_held" });
    expect(await apply(ana.deps, { ...posting, businessName: "unchecked" }, { note: "", facts: [] })).toEqual({ ok: false, reason: "name_unchecked" });
    expect(chain.log).toHaveLength(0);
    const mine = await store(ana.session);
    expect(mine.applications.markers).toEqual([]);
    expect(mine.applying.entries).toEqual([]);
  });

  it("is refused from a business account, to the account's own posting, and when the note is too long", async () => {
    const { ana, cedar, posting } = await setup();
    expect(draftApplication(cedar.deps.me, posting, { note: "", disclosure: null })).toEqual({ ok: false, reason: "not_a_worker" });
    expect(draftApplication(ana.deps.me, { ...posting, poster: ADDRESS_A }, { note: "", disclosure: null })).toEqual({ ok: false, reason: "own_posting" });
    expect(draftApplication(ana.deps.me, posting, { note: "x".repeat(2_001), disclosure: null }).ok).toBe(false);
    const small = draftApplication(ana.deps.me, posting, { note: "Short", disclosure: null });
    expect(small.ok && small.draft.calls).toBe(1);
    const long = draftApplication(ana.deps.me, posting, { note: "é".repeat(1_000), disclosure: null });
    expect(long.ok && long.draft.calls).toBe(1);
    expect(long.ok && long.draft.largest).toBeGreaterThan(992);
  });
});

describe("the business's side", () => {
  it("drops a duplicate letter: the same application read again, or sent again after an unknown answer", async () => {
    const { chain, ana, cedar, posting } = await setup();
    chain.holding = true;
    chain.failNext(ADDRESS_A, { kind: "maybe", detail: "timeout" });
    await apply(ana.deps, posting, { note: "", facts: [] });
    // Try again sends the same bytes; the letter lands.
    const entry = (await store(ana.session)).applying.entries[0]!;
    const again = await deliverApplication(ana.deps, entry.conversationId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    chain.showAll();
    // A copy of the same letter, as if the first try had landed too.
    const original = chain.log.find((r) => r.owner === ADDRESS_B)!;
    chain.plant(ADDRESS_B, original.text);
    const first = await receiveApplications(cedar.deps);
    expect(first.ok && first.report.added).toBe(1);
    // A later page reads the same letter again: on the list already.
    const later = await receiveApplications(cedar.deps, newKnown());
    expect(later.ok && later.report).toMatchObject({ added: 0, duplicates: 1 });
    expect((await listOf(cedar)).applicants).toHaveLength(1);
  });

  it("refuses an application signed by an account that does not hold its name, and keeps a second one from the name's account, marked", async () => {
    const { chain, ana, cedar, posting } = await setup();
    // Another account (ivy's) applies first under ana-k's name: the record names ivy's account.
    const forger = await party(chain, ADDRESS_C, "ana-k", "person", NAMES);
    const first = await apply(forger.deps, posting, { note: "From somewhere else", facts: [] });
    expect(first.ok && first.outcome).toEqual({ kind: "on_chain" });
    const one = await receiveApplications(cedar.deps);
    expect(one.ok && one.report).toMatchObject({ added: 0, forged: 1 });
    expect((await store(cedar.session)).book.conversations.size).toBe(0);
    // The real ana-k applies, then again from another device that does not know of the first.
    await apply(ana.deps, posting, { note: "From my phone", facts: [] });
    const other = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    await apply(other.deps, posting, { note: "From my laptop", facts: [] });
    // A page that remembers nothing refuses the forged one again.
    const two = await receiveApplications(cedar.deps);
    expect(two.ok && two.report).toMatchObject({ added: 2, repeats: 1, forged: 1 });
    const list = await listOf(cedar);
    expect(list.applicants.map((a) => a.name)).toEqual(["ana-k", "ana-k"]);
    const rows = receivedOn((await store(cedar.session)).book, list);
    expect(rows.map((r) => r.note).sort()).toEqual(["From my laptop", "From my phone"]);
    expect(rows.filter((r) => r.second)).toHaveLength(1);
    // A later page: the two on the list are duplicates, the forged one refused again, nothing added.
    const later = await receiveApplications(cedar.deps, newKnown());
    expect(later.ok && later.report).toMatchObject({ added: 0, forged: 1, duplicates: 2 });
  });

  it("is from the name's account once taken: the business replies, and a forger's later letters reach nothing", async () => {
    const { chain, ana, cedar, posting } = await setup();
    const forger = await party(chain, ADDRESS_C, "ana-k", "person", NAMES);
    await apply(forger.deps, posting, { note: "I am Ana", facts: [] });
    await apply(ana.deps, posting, { note: "It is me", facts: [] });
    const got = await receiveApplications(cedar.deps);
    expect(got.ok && got.report).toMatchObject({ added: 1, forged: 1 });
    // The forger holds a pair key with the business's hiring key, but the business kept no conversation for it.
    const fs = await store(forger.session);
    const theirId = [...fs.book.conversations.keys()][0]!;
    const follow = await sendText({ ...forger.deps, refused: new Set() }, theirId, "Send the offer to another account");
    expect(follow.ok && follow.outcome).toEqual({ kind: "on_chain" });
    const back = await refresh({ ...cedar.deps, refused: new Set() });
    expect(back.ok && back.report.added).toBe(0);
    const cs = await store(cedar.session);
    const c = [...cs.book.conversations.values()][0]!;
    expect([c.them, c.messages.map((m) => m.message.kind)]).toEqual([{ name: "ana-k", address: ADDRESS_A }, ["application"]]);
    const reply = await sendText({ ...cedar.deps, refused: new Set() }, c.id, "Thanks");
    expect(reply.ok && reply.outcome).toEqual({ kind: "on_chain" });
    // The reply goes to Ana's account.
    expect(chain.log.filter((r) => r.from === ADDRESS_B).map((r) => r.owner)).toContain(ADDRESS_A);
    expect(chain.log.filter((r) => r.from === ADDRESS_B && r.owner === ADDRESS_C)).toEqual([]);
  });

  it("ignores junk under the posting's lookup id, a letter sealed for another posting, and names it cannot take", async () => {
    const { chain, ana, cedar, posting } = await setup();
    const lid = applicationLookupId(postingIdBytes(posting.postingId));
    // An ordinary letter under the lookup id names no sender, so it is not even opened.
    const junk = sendInputs(ADDRESS_B, lid, randomBytes(300));
    if (!junk.ok) throw new Error();
    chain.plant(ADDRESS_B, recordText(junk.value.inputs, ADDRESS_B));
    // A signed hello record of junk under the lookup id.
    const signedJunk = helloInputs(ADDRESS_B, lid, randomBytes(1_500));
    if (!signedJunk.ok) throw new Error();
    chain.plant(ADDRESS_B, recordText(signedJunk.value.inputs, ADDRESS_B, ADDRESS_A));
    // Sealed to this posting's key, but naming another posting.
    const id = messageIdFrom(randomBytes(16));
    if (!id.ok) throw new Error();
    const wrong = makeMessage(id.value, "application", { postingId: newPostingId(), name: "ana-k" as never, note: "", disclosure: null });
    if (!wrong.ok) throw new Error();
    const sealed = await sealApplication({ postingId: postingIdBytes(posting.postingId), hiringKey: posting.hiringOffer, application: wrong.value as never });
    if (!sealed.ok) throw new Error();
    const w = helloInputs(ADDRESS_B, sealed.value.lookupId, sealed.value.parcel);
    if (!w.ok) throw new Error();
    chain.plant(ADDRESS_B, recordText(w.value.inputs, ADDRESS_B, ADDRESS_A));
    // Under the name of a business, and under a name nobody holds.
    const asBusiness = await party(chain, ADDRESS_C, "oak-builders", "person", NAMES);
    await apply(asBusiness.deps, posting, { note: "", facts: [] });
    const asNobody = await party(chain, ADDRESS_C, "nobody-here", "person", NAMES);
    await apply(asNobody.deps, posting, { note: "", facts: [] });
    // Junk elsewhere: not even looked at.
    chain.plant(ADDRESS_B, "not a record");

    const got = await receiveApplications(cedar.deps);
    expect(got.ok && got.report).toMatchObject({ added: 0, ignored: 2, refusedNames: 2 });
    // And the real one still gets in.
    await apply(ana.deps, posting, { note: "", facts: [] });
    const after = await receiveApplications(cedar.deps);
    expect(after.ok && after.report.added).toBe(1);
  });

  it("refuses an applicant whose name reads like a business's, though the names program let it be registered", async () => {
    // The names program holds only the exact forms on its reserved list, so a direct call can
    // register these. Each is held by the account that sends the application, so only the name's
    // own refusal keeps it out.
    const impostors = ["walmart-jobs", "walmart-hr", "amazon-hiring", "target-careers"];
    const table = namesTable({
      "ana-k": { address: ADDRESS_A, kind: "person" },
      "cedar-roofing": { address: ADDRESS_B, kind: "business" },
      ...Object.fromEntries(impostors.map((n) => [n, { address: ADDRESS_C, kind: "person" as const }])),
    });
    const chain = fakeChain();
    const cedar = await party(chain, ADDRESS_B, "cedar-roofing", "business", table);
    const posting = await keepPosting(cedar, "Roofer, full time");
    for (const n of impostors) {
      const who = await party(chain, ADDRESS_C, n, "person", table);
      await apply(who.deps, posting, { note: "", facts: [] });
    }
    const got = await receiveApplications(cedar.deps);
    expect(got.ok && got.report).toMatchObject({ added: 0, refusedNames: impostors.length });
    // A plain name from the same account still gets in.
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", table);
    await apply(ana.deps, posting, { note: "", facts: [] });
    const after = await receiveApplications(cedar.deps);
    expect(after.ok && after.report.added).toBe(1);
  });

  it("does nothing for a posting whose hiring key, or its ML-KEM seed, is not on this device", async () => {
    for (const drop of ["hiring", "kemHiring"] as const) {
      const { ana, cedar, posting } = await setup();
      await apply(ana.deps, posting, { note: "", facts: [] });
      await cedar.session.transaction(async (tx) => {
        const r = readCollection("keys", await tx.read("keys"));
        if (!r.ok || r.value.kind !== "keys") throw new Error();
        tx.write("keys", { ...r.value.value, [drop]: {} });
      });
      const got = await receiveApplications(cedar.deps);
      expect(got.ok && got.report).toMatchObject({ added: 0, noKey: 1 });
    }
  });

  it("is refused before anything is sealed when the posting's hiring key is ML-KEM-1024, which the program takes and this app cannot seal to yet", async () => {
    const { chain, ana, posting } = await setup();
    // alg 2, the posting's P-256 key, and 1,568 bytes where the ML-KEM-1024 key would be.
    const mlKem1024 = Uint8Array.of(2, ...posting.hiringOffer.subarray(1, 34), ...new Uint8Array(1_568));
    expect(isMlKem1024Offer(mlKem1024)).toBe(true);
    expect(isMlKem1024Offer(posting.hiringOffer)).toBe(false);
    expect(isMlKem1024Offer(mlKem1024.subarray(0, mlKem1024.length - 1))).toBe(false);
    const shown = { ...posting, hiringOffer: mlKem1024 };
    expect(draftApplication(ana.deps.me, shown, { note: "", disclosure: null })).toEqual({ ok: false, reason: "hiring_key_not_supported" });
    expect(await apply(ana.deps, shown, { note: "Hello", facts: [] })).toEqual({ ok: false, reason: "hiring_key_not_supported" });
    expect(chain.log).toHaveLength(0);
    expect((await store(ana.session)).applications.markers).toEqual([]);
    expect((await store(ana.session)).applying.entries).toEqual([]);
  });

  it("is refused before anything is sealed when the posting's hiring key has no ML-KEM part", async () => {
    const { chain, ana, posting } = await setup();
    const p256Only = Uint8Array.of(1, ...posting.hiringOffer.subarray(1, 34));
    expect(await apply(ana.deps, { ...posting, hiringOffer: p256Only }, { note: "", facts: [] })).toEqual({ ok: false, reason: "bad_hiring_key" });
    expect(await apply(ana.deps, { ...posting, hiringOffer: posting.hiringOffer.subarray(1, 34) }, { note: "", facts: [] })).toEqual({ ok: false, reason: "bad_hiring_key" });
    expect(chain.log).toHaveLength(0);
    expect((await store(ana.session)).applications.markers).toEqual([]);
  });
});

describe("lock, reopen and giving up", () => {
  it("keeps both sides through a lock and reopen, and still refuses applying twice", async () => {
    const { ana, cedar, posting } = await setup();
    await apply(ana.deps, posting, { note: "Before the lock", facts: [] });
    await receiveApplications(cedar.deps);
    ana.session.lock();
    cedar.session.lock();
    const anaBack = await unlockAccount(ana.ctx, { username: ana.username, role: ana.role, passphrase: PASSPHRASE });
    const cedarBack = await unlockAccount(cedar.ctx, { username: cedar.username, role: cedar.role, passphrase: PASSPHRASE });
    if (!anaBack.ok || !cedarBack.ok) throw new Error("unlock");
    const mine = await store(anaBack.session);
    expect(myApplicationRows(mine.book, mine.applications, mine.applying)[0]).toMatchObject({ kind: "sent", state: "sent" });
    expect(await apply({ ...ana.deps, session: anaBack.session }, posting, { note: "", facts: [] })).toEqual({ ok: false, reason: "already_applied" });
    const theirs = await cedarBack.session.transaction(async (tx) => {
      const p = readCollection("postings", await tx.read("postings"));
      if (!p.ok || p.value.kind !== "postings") throw new Error();
      const ref = p.value.value.entries[0]!.ref;
      return readCollection(applicantsCollection(ref), await tx.read(applicantsCollection(ref)));
    });
    expect(theirs.ok && theirs.value.kind === "applicants" && theirs.value.value.applicants.map((a) => a.name)).toEqual(["ana-k"]);
  });

  it("lets a person give up one Shield declined and apply again; one that may have landed stays applied", async () => {
    const { chain, ana, posting } = await setup();
    chain.failNext(ADDRESS_A, { kind: "not_sent", problem: "declined", detail: "declined" });
    const declined = await apply(ana.deps, posting, { note: "", facts: [] });
    expect(declined.ok && declined.outcome.kind).toBe("not_sent");
    const id = (await store(ana.session)).applying.entries[0]!.conversationId as LocalId;
    await giveUpApplication(ana.deps, id);
    let mine = await store(ana.session);
    expect(mine.applying.entries).toEqual([]);
    expect(mine.applications.markers).toEqual([]);
    expect(mine.book.keys.pairs[id]).toBeUndefined();
    const second = await apply(ana.deps, posting, { note: "", facts: [] });
    expect(second.ok && second.outcome).toEqual({ kind: "on_chain" });

    const other = await keepPosting((await setup()).cedar, "Another job");
    chain.failNext(ADDRESS_A, { kind: "maybe", detail: "timeout" });
    await apply(ana.deps, other, { note: "", facts: [] });
    mine = await store(ana.session);
    const maybe = mine.applying.entries.find((e) => e.postingId === other.postingId)!;
    await giveUpApplication(ana.deps, maybe.conversationId);
    mine = await store(ana.session);
    expect(mine.applying.entries.find((e) => e.postingId === other.postingId)?.status).toBe("given_up");
    expect(await apply(ana.deps, other, { note: "", facts: [] })).toEqual({ ok: false, reason: "already_applied" });
  });

  it("keeps 'may have landed' once an attempt may have: a later declined retry does not let the person seal a second one", async () => {
    const { chain, ana, cedar, posting } = await setup();
    // The first attempt lands, but Shield's answer is lost; the retry is declined.
    const base = ana.deps.letters;
    let tries = 0;
    const letters = {
      ...base,
      send: async (call: Parameters<typeof base.send>[0], stage?: Parameters<typeof base.send>[1]) => {
        tries++;
        if (tries === 1) {
          await base.send(call, stage);
          return { kind: "maybe" as const, detail: "timeout" };
        }
        if (tries === 2) return { kind: "not_sent" as const, problem: "declined" as const, detail: "declined" };
        return base.send(call, stage);
      },
    };
    const deps = { ...ana.deps, letters };
    await apply(deps, posting, { note: "First", facts: [] });
    const id = (await store(ana.session)).applying.entries[0]!.conversationId;
    await deliverApplication(deps, id);
    const failed = (await store(ana.session)).applying.entries[0]!;
    expect(failed).toMatchObject({ status: "failed", problem: "declined", mayHaveLanded: true });
    await giveUpApplication(deps, id);
    const mine = await store(ana.session);
    expect(mine.applying.entries[0]).toMatchObject({ status: "given_up" });
    expect(mine.book.keys.pairs[id]).toBeDefined();
    expect(await apply(deps, posting, { note: "Second", facts: [] })).toEqual({ ok: false, reason: "already_applied" });
    expect(tries).toBe(2);
    // The business holds the first, the only one, and its replies stay readable to ana.
    const got = await receiveApplications(cedar.deps);
    expect(got.ok && got.report).toMatchObject({ added: 1, repeats: 0 });
  });

  it("reads the applying collection strictly", () => {
    expect(parseApplying(undefined)).toEqual({ v: 1, entries: [], titles: {} });
    expect(parseApplying({ v: 1, entries: [], titles: {}, extra: 1 })).toBeNull();
    expect(parseApplying({ v: 2, entries: [], titles: {} })).toBeNull();
    expect(parseApplying({ v: 1, entries: [{}], titles: {} })).toBeNull();
    expect(parseApplying({ v: 1, entries: [], titles: { nope: "x" } })).toBeNull();
    expect(parseApplying({ v: 1, entries: [], titles: { [newPostingId()]: "x".repeat(121) } })).toBeNull();
  });
});

/** A lock like the browser's Web Locks with `ifAvailable`, over one memory, for two "tabs". */
function memoryLock(): HoldLock {
  const held = new Set<string>();
  return async (name, run) => {
    if (held.has(name)) return { held: false };
    held.add(name);
    try {
      return { held: true, value: await run() };
    } finally {
      held.delete(name);
    }
  };
}

/** A letters port whose sends wait until `release` is called. */
function gated(base: ReturnType<ReturnType<typeof fakeChain>["port"]>) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let calls = 0;
  const letters = { ...base, send: async (...a: Parameters<typeof base.send>) => (calls++, await gate, base.send(...a)) };
  return { letters, release: () => release(), calls: () => calls };
}

const tick = () => new Promise((r) => setTimeout(r, 20));

describe("two tabs", () => {
  it("with the browser's lock: a second tab's Try again or Give up is refused while the first sends, and Shield is asked once", async () => {
    const { chain, ana, cedar, posting } = await setup();
    chain.failNext(ADDRESS_A, { kind: "maybe", detail: "timeout" });
    await apply(ana.deps, posting, { note: "", facts: [] });
    const id = (await store(ana.session)).applying.entries[0]!.conversationId;
    const lock = memoryLock();
    const port = gated(ana.deps.letters as ReturnType<typeof chain.port>);
    const tabA = deliverApplication({ ...ana.deps, letters: port.letters, lock }, id);
    await tick();
    expect((await store(ana.session)).applying.entries[0]!.status).toBe("asking");
    expect(await deliverApplication({ ...ana.deps, letters: port.letters, lock }, id)).toEqual({ ok: false, reason: "in_progress" });
    expect(await giveUpApplication({ ...ana.deps, lock }, id)).toEqual({ ok: false, reason: "in_progress" });
    port.release();
    const a = await tabA;
    expect(a.ok && a.outcome).toEqual({ kind: "on_chain" });
    expect(port.calls()).toBe(1);
    const got = await receiveApplications(cedar.deps);
    expect(got.ok && got.report).toMatchObject({ added: 1, duplicates: 0 });
  });

  it("without a lock: a Give up made meanwhile in another tab stays given up when the first tab's send fails", async () => {
    const { chain, ana, posting } = await setup();
    chain.failNext(ADDRESS_A, { kind: "maybe", detail: "timeout" }, { kind: "not_sent", problem: "declined", detail: "declined" });
    await apply(ana.deps, posting, { note: "", facts: [] });
    const id = (await store(ana.session)).applying.entries[0]!.conversationId;
    const port = gated(ana.deps.letters as ReturnType<typeof chain.port>);
    const tabA = deliverApplication({ ...ana.deps, letters: port.letters }, id);
    await tick();
    await giveUpApplication(ana.deps, id);
    port.release();
    await tabA;
    const e = (await store(ana.session)).applying.entries[0]!;
    expect(e).toMatchObject({ status: "given_up", mayHaveLanded: true });
    expect(await apply(ana.deps, posting, { note: "", facts: [] })).toEqual({ ok: false, reason: "already_applied" });
  });
});

describe("names nobody holds", () => {
  it("are dealt with once: eight of them first cannot keep a real application out", async () => {
    const chain = fakeChain();
    const names = namesTable({ "ana-k": { address: ADDRESS_A, kind: "person" }, "cedar-roofing": { address: ADDRESS_B, kind: "business" } });
    const cedar = await party(chain, ADDRESS_B, "cedar-roofing", "business", names);
    const posting = await keepPosting(cedar, "Roofer");
    for (let i = 1; i <= 8; i++) {
      const ghost = await party(chain, ADDRESS_C, `ghost-${i}`, "person", names);
      await apply(ghost.deps, posting, { note: "", facts: [] });
    }
    // A second letter under a name already found held by nobody costs no lookup.
    const again = await party(chain, ADDRESS_C, "ghost-1", "person", names);
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", names);
    await apply(ana.deps, posting, { note: "real", facts: [] });
    await apply(again.deps, posting, { note: "", facts: [] });
    const known = newKnown();
    const first = await receiveApplications(cedar.deps, known);
    // Eight names looked up and refused (the second ghost-1 letter with them); ana-k waits.
    expect(first.ok && first.report).toMatchObject({ added: 0, refusedNames: 9, deferred: 1 });
    expect(names.asked).toHaveLength(8);
    const second = await receiveApplications(cedar.deps, known);
    expect(second.ok && second.report).toMatchObject({ added: 1, refusedNames: 0, deferred: 0 });
    expect(names.asked).toHaveLength(9);
    const third = await receiveApplications(cedar.deps, known);
    expect(third.ok && third.report).toMatchObject({ added: 0, refusedNames: 0, deferred: 0 });
    expect(names.asked).toHaveLength(9);
  }, 30_000);
});

describe("a posting that changed while the page was open", () => {
  it("is read again just before sealing: closed, ended, removed or unreadable is refused before anything is kept", async () => {
    const { chain, ana, posting } = await setup();
    for (const [now, reason] of [
      [{ ...posting, status: "closed" as const }, "closed"],
      [{ ...posting, status: "expired" as const }, "expired"],
      ["removed" as const, "removed"],
      [null, "posting_unchecked"],
    ] as const) {
      const out = await apply({ ...ana.deps, recheck: async () => now }, posting, { note: "", facts: [] });
      expect(out, reason).toEqual({ ok: false, reason });
    }
    const mine = await store(ana.session);
    expect(mine.applying.entries).toEqual([]);
    expect(mine.applications.markers).toEqual([]);
    expect(chain.log).toEqual([]);
    // Still open: it goes, sealed to the hiring key the chain has now.
    const out = await apply({ ...ana.deps, recheck: async () => posting }, posting, { note: "", facts: [] });
    expect(out.ok && out.outcome).toEqual({ kind: "on_chain" });
  });
});

describe("through the wallet's real write path and fake Shield", () => {
  it("while the letters program is absent: refused before Shield is asked, and kept as not sent", async () => {
    const { ana, posting } = await setup();
    const fake = createFakeShield({ connect: ["approve"], execute: [{ value: { transactionId: "at1x" } }] });
    const { explorer } = scriptedExplorer();
    const letters = lettersPort({ write: (r) => sendWrite({ port: fake, explorer }, r), records: () => readRecords(fake, explorer.network, LETTERS) });
    const out = await apply({ ...ana.deps, letters }, posting, { note: "", facts: [] });
    expect(out.ok && out.outcome).toMatchObject({ kind: "not_sent", problem: "refused", detail: "not_in_table" });
    expect(fake.calls.execute).toEqual([]);
    const mine = await store(ana.session);
    expect(myApplicationRows(mine.book, mine.applications, mine.applying)[0]).toMatchObject({ kind: "pending", status: "failed", problem: "refused" });
    expect(mine.applications.entries).toEqual([]);
  });
});
