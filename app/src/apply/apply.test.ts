// Applying to a job through the messages' fake chain, and once through the wallet's real write
// path with fake Shield: an application reaching the business sealed, the applicant's sent state,
// a second application refused before anything is sealed, a duplicate letter and a second
// application under the same name dropped on the business's side, closed and expired postings
// refused, junk ignored, lock and reopen, giving up.

import { describe, expect, it } from "vitest";
import { type LocalId, type ResumeFact, applicantsCollection, makeMessage, messageIdFrom, readCollection } from "@kalux/core";
import { applicationLookupId, sealApplication } from "@kalux/crypto";
import { sendInputs } from "@kalux/chain";
import { createFakeShield, readRecords, sendWrite } from "@kalux/wallet";
import { unlockAccount } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, scriptedExplorer } from "../account/test_support";
import { refresh, sendText } from "../messages/service";
import { LETTERS } from "../messages/letters";
import { lettersPort } from "../messages/wallet_port";
import { ADDRESS_C, fakeChain, namesTable, randomBytes, recordText } from "../messages/test_support";
import { parseApplying } from "./applying";
import { apply, appliedTo, deliverApplication, draftApplication, giveUpApplication, loadApplications, receiveApplications } from "./service";
import { keepPosting, newPostingId, party } from "./test_support";
import { myApplicationRows, receivedOn } from "./view";
import { postingIdBytes } from "@kalux/core";

const NAMES = namesTable({
  "ana-k": { address: ADDRESS_A, kind: "person" },
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
  "ivy-p": { address: ADDRESS_C, kind: "person" },
  "oak-builders": { address: ADDRESS_C, kind: "business" },
});

const SKILL: ResumeFact = { kind: "skill", fields: { name: "Roof repair" } } as ResumeFact;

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
    const sent = await apply(ana.deps, posting, { note: "I have five years on roofs.", facts: [SKILL] }, (s) => stages.push(s));
    expect(sent.ok && sent.outcome).toEqual({ kind: "on_chain" });
    expect(stages).toEqual(["checking", "asking", "sent"]);

    // On chain, one letter to the business under the posting's application lookup id; its bytes are sealed.
    expect(chain.log.filter((r) => r.owner === ADDRESS_B)).toHaveLength(1);
    const text = chain.log.find((r) => r.owner === ADDRESS_B)!.text;
    expect(text).not.toContain("five years");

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
    expect(received[0]!.facts).toEqual([SKILL]);
    // The business knows the applicant's address from the names program, and holds the pair key.
    const c = theirs.book.conversations.get(received[0]!.conversationId)!;
    expect(c.them).toEqual({ name: "ana-k", address: ADDRESS_A });
    expect(theirs.book.keys.pairs[c.id]).toBeDefined();
  });

  it("starts a conversation both sides can write in through messages", async () => {
    const { ana, cedar, posting } = await setup();
    await apply(ana.deps, posting, { note: "", facts: [] });
    await receiveApplications(cedar.deps);
    const list = await listOf(cedar);
    const id = list.applicants[0]!.conversationId;
    const reply = await sendText({ ...cedar.deps, refused: new Set() }, id, "Thanks. Can you start Monday?");
    expect(reply.ok && reply.outcome).toEqual({ kind: "on_chain" });
    const back = await refresh({ ...ana.deps, refused: new Set() });
    expect(back.ok && back.report.added).toBe(1);
    const mine = await store(ana.session);
    const conv = [...mine.book.conversations.values()][0]!;
    expect(conv.messages.map((m) => m.message.kind)).toEqual(["application", "text"]);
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
    expect(draftApplication(cedar.deps.me, posting, { note: "", facts: [] })).toEqual({ ok: false, reason: "not_a_worker" });
    expect(draftApplication(ana.deps.me, { ...posting, poster: ADDRESS_A }, { note: "", facts: [] })).toEqual({ ok: false, reason: "own_posting" });
    expect(draftApplication(ana.deps.me, posting, { note: "x".repeat(2_001), facts: [] }).ok).toBe(false);
    const small = draftApplication(ana.deps.me, posting, { note: "Short", facts: [] });
    expect(small.ok && small.draft.calls).toBe(1);
    const long = draftApplication(ana.deps.me, posting, { note: "é".repeat(1_000), facts: [] });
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
    const later = await receiveApplications(cedar.deps, new Set());
    expect(later.ok && later.report).toMatchObject({ added: 0, duplicates: 1 });
    expect((await listOf(cedar)).applicants).toHaveLength(1);
  });

  it("drops a second application under the same name to the same posting, from another account", async () => {
    const { chain, ana, cedar, posting } = await setup();
    await apply(ana.deps, posting, { note: "From my phone", facts: [] });
    // A second account (another vault) writing under the same name.
    const other = await party(chain, ADDRESS_C, "ana-k", "person", NAMES);
    const second = await apply(other.deps, posting, { note: "From somewhere else", facts: [] });
    expect(second.ok && second.outcome).toEqual({ kind: "on_chain" });
    const got = await receiveApplications(cedar.deps);
    expect(got.ok && got.report).toMatchObject({ added: 1, repeats: 1 });
    const list = await listOf(cedar);
    expect(list.applicants).toHaveLength(1);
    const theirs = await store(cedar.session);
    expect(receivedOn(theirs.book, list)[0]!.note).toBe("From my phone");
  });

  it("ignores junk under the posting's lookup id, a letter sealed for another posting, and names it cannot take", async () => {
    const { chain, ana, cedar, posting } = await setup();
    const lid = applicationLookupId(postingIdBytes(posting.postingId));
    const junk = sendInputs(ADDRESS_B, lid, randomBytes(300));
    if (!junk.ok) throw new Error();
    chain.plant(ADDRESS_B, recordText(junk.value.inputs, ADDRESS_B));
    // Sealed to this posting's key, but naming another posting.
    const id = messageIdFrom(randomBytes(16));
    if (!id.ok) throw new Error();
    const wrong = makeMessage(id.value, "application", { postingId: newPostingId(), name: "ana-k" as never, note: "", facts: [] });
    if (!wrong.ok) throw new Error();
    const sealed = await sealApplication({ postingId: postingIdBytes(posting.postingId), hiringPublicKey: posting.hiringKey, application: wrong.value as never });
    if (!sealed.ok) throw new Error();
    const w = sendInputs(ADDRESS_B, sealed.value.lookupId, sealed.value.parcel);
    if (!w.ok) throw new Error();
    chain.plant(ADDRESS_B, recordText(w.value.inputs, ADDRESS_B));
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

  it("does nothing for a posting whose hiring key is not on this device", async () => {
    const { ana, cedar, posting } = await setup();
    await apply(ana.deps, posting, { note: "", facts: [] });
    await cedar.session.transaction(async (tx) => {
      const r = readCollection("keys", await tx.read("keys"));
      if (!r.ok || r.value.kind !== "keys") throw new Error();
      tx.write("keys", { ...r.value.value, hiring: {} });
    });
    const got = await receiveApplications(cedar.deps);
    expect(got.ok && got.report).toMatchObject({ added: 0, noKey: 1 });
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

  it("reads the applying collection strictly", () => {
    expect(parseApplying(undefined)).toEqual({ v: 1, entries: [], titles: {} });
    expect(parseApplying({ v: 1, entries: [], titles: {}, extra: 1 })).toBeNull();
    expect(parseApplying({ v: 2, entries: [], titles: {} })).toBeNull();
    expect(parseApplying({ v: 1, entries: [{}], titles: {} })).toBeNull();
    expect(parseApplying({ v: 1, entries: [], titles: { nope: "x" } })).toBeNull();
    expect(parseApplying({ v: 1, entries: [], titles: { [newPostingId()]: "x".repeat(121) } })).toBeNull();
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
