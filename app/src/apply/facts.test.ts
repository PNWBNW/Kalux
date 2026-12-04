// Resume facts attached to an application, through the messages' fake chain: 0, 1 and many facts
// sent and checked by the business with the reader's check; one root across applications until a
// new root; a changed disclosure inside a valid application shown as failed with the rest still
// read; the room for facts measured exactly and too many refused before anything is sealed; lock
// and reopen on both sides.

import { describe, expect, it } from "vitest";
import { type ResumeFact, applicantsCollection, makeMessage, messageIdFrom, postingIdBytes, readCollection, rootText } from "@kalux/core";
import { sealApplication, toHex } from "@kalux/crypto";
import { HELLO_BYTES, helloInputs } from "@kalux/chain";
import { unlockAccount } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE } from "../account/test_support";
import { ADDRESS_C, fakeChain, namesTable, recordText, randomBytes } from "../messages/test_support";
import { type Kept, editResume, loadResume, rootOf, showKept } from "../resume/service";
import { factCosts, measureRoom } from "./room";
import { apply, draftApplication, loadApplications, loadPageData, receiveApplications } from "./service";
import { type Party, keepPosting, party } from "./test_support";
import { receivedOn } from "./view";

const NAMES = namesTable({
  "ana-k": { address: ADDRESS_A, kind: "person" },
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
  "oak-builders": { address: ADDRESS_C, kind: "business" },
});
// For the tests where two names send facts under one root: another person holds the third address.
const NAMES_WITH_BOB = namesTable({
  "ana-k": { address: ADDRESS_A, kind: "person" },
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
  "bob-m": { address: ADDRESS_C, kind: "person" },
});

const FACTS: readonly ResumeFact[] = [
  { kind: "headline", fields: { text: "Roofer with eight years on steep roofs." } },
  { kind: "experience", fields: { role: "Roofer", employer: "Hill Roofing", place: "Salem, Oregon", from: "2019-04", to: "", summary: "Tear-offs and new shingle roofs." } },
  { kind: "experience", fields: { role: "Helper", employer: "Ridge Homes", place: "", from: "2017-01", to: "2019-03", summary: "" } },
  { kind: "education", fields: { course: "Roofing safety", school: "Valley College", year: "2016" } },
  { kind: "licence", fields: { name: "Fall protection", issuer: "State Board", expires: "2027-05" } },
  { kind: "skill", fields: { name: "Roof repair" } },
  { kind: "skill", fields: { name: "Gutters" } },
  { kind: "language", fields: { name: "Spanish", level: "fluent" } },
  { kind: "availability", fields: { job_kind: "full-time", from: "2027-01" } },
  { kind: "contact", fields: { method: "phone", value: "555 0100" } },
] as ResumeFact[];

async function keepResume(who: Party, facts: readonly unknown[]): Promise<Kept> {
  let last: Kept | null = null;
  for (const fact of facts) {
    const now = await loadResume(who.session);
    if (!now.ok) throw new Error(now.reason);
    const r = await editResume({ session: who.session, random: randomBytes }, now.kept.facts, { kind: "add", fact });
    if (!r.ok) throw new Error(`${r.reason} ${JSON.stringify(r.problems ?? [])}`);
    last = r.kept;
  }
  const now = await loadResume(who.session);
  if (!now.ok) throw new Error(now.reason);
  if (!last) return now.kept;
  const prepared = await editResume({ session: who.session, random: randomBytes }, now.kept.facts, { kind: "prepare" });
  if (!prepared.ok) throw new Error(prepared.reason);
  return prepared.kept;
}

async function setup(names = NAMES) {
  const chain = fakeChain();
  const ana = await party(chain, ADDRESS_A, "ana-k", "person", names);
  const cedar = await party(chain, ADDRESS_B, "cedar-roofing", "business", names);
  const posting = await keepPosting(cedar, "Roofer, full time");
  return { chain, ana, cedar, posting };
}

/** The applications the business holds on its first posting, as its page shows them. */
async function receivedBy(business: Party, session = business.session) {
  const page = await loadPageData(session);
  if (!page.ok) throw new Error(page.reason);
  const p = page.data.postings[0]!;
  const list = page.data.lists[p.postingId];
  return list ? receivedOn(page.data.book, list) : [];
}

const hex = (b: Uint8Array | null) => (b ? toHex(b) : null);

describe("resume facts in an application", () => {
  it.each([0, 1, 7])("%i facts go sealed and the business checks them against the full root", async (count) => {
    const { chain, ana, cedar, posting } = await setup();
    const kept = await keepResume(ana, FACTS);
    const chosen = kept.facts.slice(0, count);
    const sent = await apply(ana.deps, posting, { note: "Here is my resume.", facts: chosen });
    expect(sent.ok && sent.outcome).toEqual({ kind: "on_chain" });
    // Sealed: no word of a fact is in the record.
    const text = chain.log.find((r) => r.owner === ADDRESS_B)!.text;
    expect(text).not.toContain("Roof");

    expect((await receiveApplications(cedar.deps)).ok).toBe(true);
    const [row] = await receivedBy(cedar);
    expect(row?.note).toBe("Here is my resume.");
    if (count === 0) {
      expect(row?.attached).toBeNull();
      return;
    }
    const a = row!.attached;
    if (!a?.ok) throw new Error(`refused: ${a?.reason}`);
    expect(a.value.shown.map((s) => s.fact)).toEqual(chosen);
    expect(a.value.placesNotShown).toBe(64 - count);
    // The root the business sees is the root the worker's resume has.
    expect(hex(a.value.root)).toBe(hex(rootOf(kept)));
    expect(rootText(a.value.root).replace(/ /g, "")).toHaveLength(64);
  });

  it("carries the same root to every business until the worker makes a new root", async () => {
    const { chain, ana, cedar, posting } = await setup();
    const oak = await party(chain, ADDRESS_C, "oak-builders", "business", NAMES);
    const second = await keepPosting(oak, "Framer");
    const third = await keepPosting(cedar, "Gutter fitter");
    const kept = await keepResume(ana, FACTS);
    await apply(ana.deps, posting, { note: "", facts: [kept.facts[1]!] });
    await apply(ana.deps, second, { note: "", facts: [kept.facts[5]!] });
    await receiveApplications(cedar.deps);
    await receiveApplications(oak.deps);
    const atCedar = (await receivedBy(cedar))[0]!.attached;
    const atOak = (await receivedBy(oak))[0]!.attached;
    if (!atCedar?.ok || !atOak?.ok) throw new Error("check");
    // Two businesses who compare roots can tell they saw parts of one resume.
    expect(hex(atCedar.value.root)).toBe(hex(atOak.value.root));

    const fresh = await editResume({ session: ana.session, random: randomBytes }, kept.facts, { kind: "new_root" });
    if (!fresh.ok) throw new Error(fresh.reason);
    await apply(ana.deps, third, { note: "", facts: [kept.facts[1]!] });
    await receiveApplications(cedar.deps);
    const page = await loadPageData(cedar.session);
    if (!page.ok) throw new Error();
    const list = page.data.lists[third.postingId]!;
    const later = receivedOn(page.data.book, list)[0]!.attached;
    if (!later?.ok) throw new Error("check");
    expect(hex(later.value.root)).not.toBe(hex(atCedar.value.root));
    expect(hex(later.value.root)).toBe(hex(rootOf(fresh.kept)));
  });

  it("marks two applications on one posting that carry the same root", async () => {
    const { chain, ana, cedar, posting } = await setup();
    const kept = await keepResume(ana, FACTS);
    await apply(ana.deps, posting, { note: "First", facts: [kept.facts[0]!] });
    // The same name's account again, from another app, with other facts of the same resume.
    const shown = showKept(kept, [2]);
    if (!shown.ok) throw new Error();
    await plantApplication(chain, posting, "Second", JSON.parse(shown.value.text));
    await receiveApplications(cedar.deps);
    const rows = await receivedBy(cedar);
    expect(rows).toHaveLength(2);
    // The same name twice: a plain note, never the name's own name as "another".
    for (const r of rows) expect([r.sameName, r.otherNames]).toEqual([true, []]);
  });

  it("names the other applicants when another name sends facts under the same root", async () => {
    const { chain, ana, cedar, posting } = await setup(NAMES_WITH_BOB);
    const kept = await keepResume(ana, FACTS);
    await apply(ana.deps, posting, { note: "Mine", facts: [kept.facts[0]!] });
    // Bob's account sends facts shown from Ana's resume. Each checks out: facts carry no name.
    const shown = showKept(kept, [1, 2]);
    if (!shown.ok) throw new Error();
    await plantApplication(chain, posting, "Also mine", JSON.parse(shown.value.text), { name: "bob-m", from: ADDRESS_C });
    expect((await receiveApplications(cedar.deps)).ok).toBe(true);
    const rows = await receivedBy(cedar);
    expect(rows.map((r) => [r.name, r.attached?.ok, r.sameName, r.otherNames]).sort()).toEqual([
      ["ana-k", true, false, ["bob-m"]],
      ["bob-m", true, false, ["ana-k"]],
    ]);

    // Ana again, from another app, with the same root: her two rows say so, and Bob's names her once.
    const again = showKept(kept, [5]);
    if (!again.ok) throw new Error();
    await plantApplication(chain, posting, "Again", JSON.parse(again.value.text));
    await receiveApplications(cedar.deps);
    const three = await receivedBy(cedar);
    expect(three).toHaveLength(3);
    for (const r of three) {
      if (r.name === "ana-k") expect([r.sameName, r.otherNames]).toEqual([true, ["bob-m"]]);
      else expect([r.sameName, r.otherNames]).toEqual([false, ["ana-k"]]);
    }
  });

  it("refuses facts no longer in the resume before anything is sealed", async () => {
    const { chain, ana, posting } = await setup();
    await keepResume(ana, FACTS.slice(0, 2));
    const gone = FACTS[5]!;
    expect(await apply(ana.deps, posting, { note: "", facts: [gone] })).toEqual({ ok: false, reason: "resume_changed" });
    expect(chain.log).toHaveLength(0);
    const read = await loadApplications(ana.session);
    expect(read.ok && read.store.applications.markers).toEqual([]);
  });
});

/** An application sealed by hand to the posting's key and signed by Ana's account (or `by`), carrying `disclosure` as it is. */
async function plantApplication(
  chain: ReturnType<typeof fakeChain>,
  posting: Awaited<ReturnType<typeof setup>>["posting"],
  note: string,
  disclosure: Record<string, unknown> | null,
  by: { name: string; from: string } = { name: "ana-k", from: ADDRESS_A },
) {
  const id = messageIdFrom(randomBytes(16));
  if (!id.ok) throw new Error();
  const message = makeMessage(id.value, "application", { postingId: posting.postingId, name: by.name as never, note, disclosure });
  if (!message.ok) throw new Error(message.reason);
  const sealed = await sealApplication({ postingId: postingIdBytes(posting.postingId), hiringKey: posting.hiringOffer, application: message.value as never });
  if (!sealed.ok) throw new Error();
  const call = helloInputs(ADDRESS_B, sealed.value.lookupId, sealed.value.parcel);
  if (!call.ok) throw new Error();
  chain.plant(ADDRESS_B, recordText(call.value.inputs, ADDRESS_B, by.from));
}

describe("a disclosure that fails the reader's check", () => {
  it("inside a valid application: the application is taken, its facts shown as failed, the note still read", async () => {
    const { chain, ana, cedar, posting } = await setup();
    const kept = await keepResume(ana, FACTS);
    const shown = showKept(kept, [0, 5]);
    if (!shown.ok) throw new Error();
    const d = JSON.parse(shown.value.text) as { facts: { fact: string }[] };
    // The second fact's words swapped for the first's: its salt and path no longer lead to the root.
    const tampered = { ...d, facts: d.facts.map((f, i) => (i === 1 ? { ...f, fact: d.facts[0]!.fact } : f)) };
    await plantApplication(chain, posting, "I can start Monday.", tampered);
    const got = await receiveApplications(cedar.deps);
    expect(got.ok && got.report).toMatchObject({ added: 1, ignored: 0, forged: 0 });
    const [row] = await receivedBy(cedar);
    expect(row?.note).toBe("I can start Monday.");
    expect(row?.attached).toEqual({ ok: false, reason: "not_in_root" });
    expect([row?.sameName, row?.otherNames]).toEqual([false, []]);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ["not a disclosure at all", { hello: "there" }, "malformed"],
    ["one that shows nothing", { format: "kalux-resume-facts", v: 1, root: "A".repeat(43), places: 64, facts: [] }, "empty"],
  ])("%s: shown as failed", async (_, disclosure, reason) => {
    const { chain, cedar, posting } = await setup();
    await plantApplication(chain, posting, "Note", disclosure);
    await receiveApplications(cedar.deps);
    const [row] = await receivedBy(cedar);
    expect(row?.note).toBe("Note");
    expect(row?.attached).toEqual({ ok: false, reason });
  });
});

/** A resume whose facts are long: experience with a full summary. */
const longFacts = (n: number): ResumeFact[] =>
  Array.from({ length: n }, (_, i) => ({
    kind: "experience",
    fields: { role: `Roofer ${i + 1}`, employer: `Company number ${i + 1}`, place: "", from: "2019-04", to: "", summary: `${"Steep roofs, tear-offs and repairs. ".repeat(5)}${i}` },
  })) as ResumeFact[];

describe("the room for facts", () => {
  it("is measured exactly: what the page measures is what the draft finds", async () => {
    const { ana, posting } = await setup();
    const kept = await keepResume(ana, [...FACTS, ...longFacts(6)]);
    const costs = factCosts(kept)!;
    for (const [note, chosen] of [
      ["", []],
      ["", [0]],
      ["A short note", [3]],
      ["é".repeat(300), [0, 2, 4, 6, 8, 10, 12, 14]],
      ["", kept.facts.map((_, i) => i)],
    ] as const) {
      const room = measureRoom(posting.postingId, ana.deps.me.name, note, costs, chosen)!;
      const shown = chosen.length === 0 ? null : showKept(kept, [...chosen]);
      if (shown && !shown.ok) throw new Error();
      const draft = draftApplication(ana.deps.me, posting, { note, disclosure: shown ? shown.value.disclosure : null });
      if (room.left >= 0) expect(draft.ok && draft.draft.largest).toBe(room.largest);
      else expect(draft).toEqual({ ok: false, reason: "too_long" });
    }
  });

  it("says how many more fit, and that many more fit while one past them does not", async () => {
    const { ana, posting } = await setup();
    const kept = await keepResume(ana, longFacts(40));
    const costs = factCosts(kept)!;
    const room = measureRoom(posting.postingId, ana.deps.me.name, "", costs, [])!;
    expect(room.moreFit).toBe(room.mostFit);
    expect(room.mostFit).toBeGreaterThan(0);
    expect(room.mostFit).toBeLessThan(40);
    const byCost = kept.facts.map((_, i) => i).sort((a, b) => costs.each[a]! - costs.each[b]!);
    const fits = byCost.slice(0, room.mostFit);
    const after = measureRoom(posting.postingId, ana.deps.me.name, "", costs, fits)!;
    expect(after.left).toBeGreaterThanOrEqual(0);
    expect(after.moreFit).toBe(0);
    // Every fact left is too big to add now.
    expect(after.tooBig.size).toBe(40 - room.mostFit);
    const over = measureRoom(posting.postingId, ana.deps.me.name, "", costs, byCost.slice(0, room.mostFit + 1))!;
    expect(over.left).toBeLessThan(0);
    expect(over.limit).toBe(HELLO_BYTES);
  });

  it("refuses too many facts before anything is sealed, kept or asked", async () => {
    const { chain, ana, posting } = await setup();
    const kept = await keepResume(ana, longFacts(40));
    const out = await apply(ana.deps, posting, { note: "", facts: kept.facts });
    expect(out).toEqual({ ok: false, reason: "too_long" });
    expect(chain.log).toEqual([]);
    expect(ana.deps.letters).toBeDefined();
    const read = await loadApplications(ana.session);
    if (!read.ok) throw new Error();
    expect(read.store.applying.entries).toEqual([]);
    expect(read.store.applications.markers).toEqual([]);
    // The count that fits goes.
    const costs = factCosts(kept)!;
    const room = measureRoom(posting.postingId, ana.deps.me.name, "", costs, [])!;
    const byCost = kept.facts.map((_, i) => i).sort((a, b) => costs.each[a]! - costs.each[b]!);
    const sent = await apply(ana.deps, posting, { note: "", facts: byCost.slice(0, room.mostFit).map((i) => kept.facts[i]!) });
    expect(sent.ok && sent.outcome).toEqual({ kind: "on_chain" });
    expect(chain.log.filter((r) => r.owner === ADDRESS_B)).toHaveLength(1);
  });

  it("a fact costs about 400 bytes: the wrapper, the salt, the six hashes and the fact's own words", async () => {
    const { ana, posting } = await setup();
    const kept = await keepResume(ana, [{ kind: "skill", fields: { name: "Gutters" } }]);
    const costs = factCosts(kept)!;
    // place, a 32-byte salt and six 32-byte hashes in base64url, and the fact's canonical bytes.
    expect(costs.each[0]).toBeGreaterThan(43 * 7 + 6 * 3);
    expect(costs.each[0]).toBeLessThan(450);
    expect(costs.wrapper).toBeGreaterThan(43);
    const room = measureRoom(posting.postingId, ana.deps.me.name, "", costs, [])!;
    expect(room.left).toBeGreaterThan(6_000);
  });
});

describe("lock and reopen", () => {
  it("keeps the attached facts on both sides, the same root, and still refuses applying twice", async () => {
    const { ana, cedar, posting } = await setup();
    const kept = await keepResume(ana, FACTS);
    await apply(ana.deps, posting, { note: "Before the lock", facts: kept.facts.slice(1, 4) });
    await receiveApplications(cedar.deps);
    ana.session.lock();
    cedar.session.lock();
    const anaBack = await unlockAccount(ana.ctx, { username: ana.username, role: ana.role, passphrase: PASSPHRASE });
    const cedarBack = await unlockAccount(cedar.ctx, { username: cedar.username, role: cedar.role, passphrase: PASSPHRASE });
    if (!anaBack.ok || !cedarBack.ok) throw new Error("unlock");
    const [row] = await receivedBy(cedar, cedarBack.session);
    const a = row!.attached;
    if (!a?.ok) throw new Error("check");
    expect(a.value.shown.map((s) => s.fact)).toEqual(kept.facts.slice(1, 4));
    const again = await loadResume(anaBack.session);
    expect(again.ok && hex(rootOf(again.kept))).toBe(hex(rootOf(kept)));
    expect(hex(a.value.root)).toBe(hex(rootOf(kept)));
    // The applicant's own copy of the application keeps the disclosure it sent.
    const page = await loadPageData(anaBack.session);
    if (!page.ok) throw new Error();
    const mine = [...page.data.book.conversations.values()][0]!;
    const first = mine.messages[0]!.message;
    expect(first.kind === "application" && first.body.disclosure !== null).toBe(true);
    expect(await apply({ ...ana.deps, session: anaBack.session }, posting, { note: "", facts: [] })).toEqual({ ok: false, reason: "already_applied" });
    // The business's list is read back whole.
    const listRaw = await cedarBack.session.transaction(async (tx) => {
      const p = readCollection("postings", await tx.read("postings"));
      if (!p.ok || p.value.kind !== "postings") throw new Error();
      return readCollection(applicantsCollection(p.value.value.entries[0]!.ref), await tx.read(applicantsCollection(p.value.value.entries[0]!.ref)));
    });
    expect(listRaw.ok).toBe(true);
  });
});
