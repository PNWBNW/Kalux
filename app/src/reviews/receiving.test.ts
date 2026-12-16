// Slice H8 over the scripted chain (docs/architecture/HANDOFF.md, part 13): the acceptor's check
// of part 5, each failure with its own state and nothing signed, beside a twin that passes; kind 3
// for a business; both acceptances; extending; the onward account. The reviews and names programs
// are in chain's table for these tests only, as in offers.test.ts.

import { describe, expect, it, vi } from "vitest";
import { type ListedRecord, ZERO_ADDRESS, decodeAcceptedRecord, decodeJobOfferRecord, decodeOfferCopyRecord, extendInputs, offerInputs } from "@kalux/chain";
import { type AccountKind, JOB_DAY_BLOCKS, type TermsKind, acceptByFor, offerBody } from "@kalux/core";
import { toBase64Url } from "@kalux/crypto";
import { type VaultSession, createAccount } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault } from "../account/test_support";
import { pairKeyOf } from "../messages/keys";
import { type Deps, loadBook, refresh, sayHello, sendMessage, startConversation } from "../messages/service";
import { ADDRESS_C, type FakeChain, fakeChain, me, namesTable, randomBytes } from "../messages/test_support";
import { aboutFor } from "./about";
import { extendOffer, giveUpExtend, retryExtend } from "./extend";
import { ACCEPT_WINDOW_BLOCKS, RESEND_WAIT_MS, type SendDeps, acceptOffer, checkOffersSent, findOffers, loadStore, retryOffer, sendOffer, termsHashOf } from "./service";
import { ACCEPT_EXTENDED_FN, ACCEPT_FN, EXTEND_FN, type FakeReviews, OFFER_FN, fakeReviews, offerOf, termsFor } from "./test_support";

const PIN = vi.hoisted(() => ({ edition: 0, sha256: "ca48b8924f18e4afe20ab5d1aff3edda7f3d111d7795683007ba66dfbfd65026" }));
vi.mock("../../../packages/chain/src/deployments", async () => {
  const names = await vi.importActual<{ REVIEWS_PROGRAM: string; NAMES_PROGRAM: string }>("../../../packages/chain/src/program_names");
  return { DEPLOYMENTS: { testnet: { [names.REVIEWS_PROGRAM]: PIN, [names.NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) } }, mainnet: {} } };
});

vi.setConfig({ testTimeout: 30_000 });

const NAMES = namesTable({ "ana-k": { address: ADDRESS_A, kind: "person" }, "ben-works": { address: ADDRESS_B, kind: "business" }, "cedar-roofing": { address: ADDRESS_C, kind: "business" } });
const DAY = JOB_DAY_BLOCKS;

let clock = 1_900_000_000_000;
const tick = () => (clock += 1000);

type Party = { session: VaultSession; deps: Deps; offers: SendDeps; port: ReturnType<FakeReviews["port"]>; address: string };

async function party(letters: FakeChain, fake: FakeReviews, address: string, username: string, kind: AccountKind): Promise<Party> {
  const made = await createAccount(memoryVault(), { username, role: kind === "business" ? "business" : "worker", passphrase: PASSPHRASE });
  if (!made.ok) throw new Error(made.reason);
  const deps: Deps = { session: made.session, me: me(address, username, kind), letters: letters.port(address), lookup: NAMES, now: tick, random: randomBytes, refused: new Set() };
  const port = fake.port(address);
  const offers: SendDeps = { session: made.session, chain: { explorer: fake.explorer }, port, me: deps.me, now: () => clock, random: randomBytes, messages: deps };
  return { session: made.session, deps, offers, port, address };
}

/** A business (Ben) and the account its offers go to, connected in messages: Ana (a person), or Cedar (a business). */
async function pair(to: "ana" | "cedar" = "ana") {
  const letters = fakeChain();
  const fake = fakeReviews();
  fake.setName(ADDRESS_A, "ana-k", "person");
  fake.setName(ADDRESS_B, "ben-works", "business");
  fake.setName(ADDRESS_C, "cedar-roofing", "business");
  const ben = await party(letters, fake, ADDRESS_B, "ben-works", "business");
  const them = to === "ana" ? await party(letters, fake, ADDRESS_A, "ana-k", "person") : await party(letters, fake, ADDRESS_C, "cedar-roofing", "business");
  const started = await startConversation(them.deps, "ben-works");
  if (!started.ok) throw new Error(started.reason);
  expect((await sayHello(them.deps, started.id, "Hello")).ok).toBe(true);
  expect((await refresh(ben.deps)).ok).toBe(true);
  const benBook = await loadBook(ben.session);
  if (!benBook.ok) throw new Error();
  const benId = benBook.book.index.entries[0]!.id;
  expect((await sayHello(ben.deps, benId, "Hi")).ok).toBe(true);
  expect((await refresh(them.deps)).ok).toBe(true);
  return { letters, fake, ben, them, themId: started.id, benId };
}
type Pair = Awaited<ReturnType<typeof pair>>;

/** Ben's words of an offer, as his app sends them before the offer (part 5, check 6). */
async function words(t: Pair, bytes: Uint8Array) {
  const body = offerBody(null, bytes);
  if (!body.ok) throw new Error();
  expect((await sendMessage(t.ben.deps, t.benId, "offer", body.value)).ok).toBe(true);
}

type Raw = { acceptBy?: number; kind?: number; partner?: number; seed?: number; words?: boolean; nonce?: Uint8Array; about?: Uint8Array; termsKind?: TermsKind };

/**
 * An offer Ben signs by hand, as a changed app could: any deadline, kind or partner the program
 * takes. The same nonce and `about` give the same offer id: a second copy. Its words go first
 * unless `words` is false.
 */
async function raw(t: Pair, o: Raw = {}) {
  const b = await loadBook(t.them.session);
  if (!b.ok) throw new Error();
  const key = pairKeyOf(b.book.keys, b.book.conversations.get(t.themId)!)!;
  const about = o.about ?? (await aboutFor(key, randomBytes(16)));
  const nonce = o.nonce ?? randomBytes(31);
  const termsKind = o.termsKind ?? ((o.kind ?? 1) as TermsKind);
  const bytes = termsFor(termsKind, o.seed ?? 1);
  if (o.words !== false) await words(t, bytes);
  const call = offerInputs({ business: ADDRESS_B, to: t.them.address, nonce, acceptBy: o.acceptBy ?? acceptByFor(t.fake.height, 14)!, about, kind: (o.kind ?? 1) as TermsKind, terms: termsHashOf(termsKind, bytes)!, partner: o.partner ?? 0 });
  if (!call.ok) throw new Error(call.reason);
  expect(t.fake.run(ADDRESS_B, call.value)).toBe("accepted");
  return { nonce, about, bytes };
}

/** Ben's unspent copies, as Shield lists them, latest deadline first. */
const copies = (t: Pair): ListedRecord[] =>
  t.fake
    .listed(ADDRESS_B)
    .filter((r) => (r as { recordName: string; spent: boolean }).recordName === "OfferCopy" && !(r as { spent: boolean }).spent)
    .map((r) => r as ListedRecord)
    .sort((a, b) => {
      const [x, y] = [decodeOfferCopyRecord(a), decodeOfferCopyRecord(b)];
      return (y.ok ? y.value.acceptBy : 0) - (x.ok ? x.value.acceptBy : 0);
    });

/** `extend` signed by hand from Ben's latest copy, to any height the program takes: another device, or a changed app. */
function rawExtend(t: Pair, acceptBy: number) {
  const call = extendInputs(copies(t)[0]!, acceptBy);
  if (!call.ok) throw new Error(call.reason);
  expect(t.fake.run(ADDRESS_B, call.value)).toBe("accepted");
}

const found = async (p: Party) => {
  const r = await findOffers(p.offers);
  if (!r.ok) throw new Error(r.reason);
  return r;
};
const states = async (p: Party) => (await found(p)).offers.map((o) => o.state);
const store = async (p: Party) => {
  const s = await loadStore(p.session);
  if (!s) throw new Error("damaged");
  return s;
};
const u32 = (v: unknown) => Number(String(v).replace(/u32$/, ""));
/** The deadline of the record a call spends at `i`. */
const deadlineOf = (v: unknown) => {
  const d = decodeJobOfferRecord(v as ListedRecord);
  if (!d.ok) throw new Error(d.reason);
  return d.value.acceptBy;
};
/** The whole day `n` days of blocks after the start of the day the chain is in. */
const day = (t: Pair, n: number) => (Math.floor(t.fake.height / DAY) + n) * DAY;

/** Accept refused before Shield: the reason, and nothing sent. */
async function refused(p: Party, offerId: string, reason: string, onward: string | null = null) {
  expect(await acceptOffer(p.offers, offerId, onward)).toEqual({ ok: false, reason });
  expect(p.port.sent).toEqual([]);
}

describe("the acceptor's check: each failure has its own state, and nothing is signed for it", () => {
  it("check 2: the name moved to another account, or the account became a person's; restored, the offer is open", async () => {
    const t = await pair();
    await raw(t);
    t.fake.setName(ADDRESS_B, "someone-else", "business");
    expect(await states(t.them)).toEqual(["not_this_business"]);
    await refused(t.them, (await found(t.them)).offers[0]!.offerId, "not_this_business");
    t.fake.setName(ADDRESS_B, "ben-works", "person");
    expect(await states(t.them)).toEqual(["person_account"]);
    t.fake.setName(ADDRESS_B, "ben-works", "business");
    expect(await states(t.them)).toEqual(["open"]);
  });

  it("check 3: a kind or an `ext` this app does not know is unknown_kind; the same record with kind 1 and `ext` 0 is open", async () => {
    for (const [what, edit] of [
      ["kind 4", (s: string) => s.replace(/kind: 1u8/, "kind: 4u8")],
      ["ext 1", (s: string) => s.replace(/ext: 0field/, "ext: 1field")],
    ] as const) {
      const t = await pair();
      await raw(t);
      const held = t.fake.held.find((h) => h.recordName === "JobOffer")!;
      // The record a changed program could make: the same members but this one, and another offer id.
      const forged = edit(held.plaintext).replace(/offer_id: \d+field/, "offer_id: 4242field").replace(/_nonce: \d+group/, "_nonce: 99999group");
      expect(forged, what).not.toBe(held.plaintext);
      t.fake.held.push({ ...held, plaintext: forged });
      expect([what, (await states(t.them)).sort()]).toEqual([what, ["open", "unknown_kind"]]);
      await refused(t.them, "4242", "unknown_kind");
    }
  });

  it("check 4: business to business for a person's account, or a job for a business's, is kind_mismatch; the kind that fits is open", async () => {
    const t = await pair();
    await raw(t, { kind: 3 });
    expect(await states(t.them)).toEqual(["kind_mismatch"]);
    await refused(t.them, (await found(t.them)).offers[0]!.offerId, "kind_mismatch");
    await raw(t, { kind: 1, seed: 2 });
    expect((await states(t.them)).sort()).toEqual(["kind_mismatch", "open"]);

    const b = await pair("cedar");
    await raw(b, { kind: 1 });
    expect(await states(b.them)).toEqual(["kind_mismatch"]);
    await raw(b, { kind: 3, seed: 2 });
    expect((await states(b.them)).sort()).toEqual(["kind_mismatch", "open"]);
  });

  it("check 5: a partner retired, never added, or not in this app's table each hides Accept; active, or no partner, is open", async () => {
    const t = await pair();
    await raw(t, { partner: 1 });
    expect(await states(t.them)).toEqual(["open"]);
    t.fake.partners.set(1, 2);
    expect(await states(t.them)).toEqual(["partner_gone"]);
    await refused(t.them, (await found(t.them)).offers[0]!.offerId, "partner_gone");
    t.fake.partners.delete(1);
    expect(await states(t.them)).toEqual(["partner_unlisted"]);
    t.fake.partners.set(1, 1);
    expect(await states(t.them)).toEqual(["open"]);

    const u = await pair();
    await raw(u, { partner: 9 });
    expect(await states(u.them)).toEqual(["partner_unknown"]);
    // No partner app is always acceptable, whatever the list says.
    u.fake.partners.clear();
    await raw(u, { partner: 0, seed: 2 });
    expect((await states(u.them)).sort()).toEqual(["open", "partner_unknown"]);
  });

  it("check 6: no words, or words carrying another kind at offset 1, is no_terms; the words of the record's own kind are shown", async () => {
    const t = await pair();
    await raw(t, { words: false });
    expect(await states(t.them)).toEqual(["no_terms"]);
    await refused(t.them, (await found(t.them)).offers[0]!.offerId, "no_terms");

    // The record says kind 1, and its terms hash is of kind 2 words: the hash matches, the kind does not.
    const k = await pair();
    await raw(k, { kind: 1, termsKind: 2 });
    expect(await states(k.them)).toEqual(["no_terms"]);

    const ok = await pair();
    const { bytes } = await raw(ok);
    const open = (await found(ok.them)).offers[0]!;
    expect(open).toMatchObject({ state: "open", termsBytes: toBase64Url(bytes), terms: { kind: 1, title: "Finish carpenter", letter: "Welcome to the crew." } });
  });

  it("words that hash to no record of this account show no terms: words without an offer; once the offer lands, they are its terms", async () => {
    const t = await pair();
    await words(t, termsFor(1, 5));
    const r = await found(t.them);
    expect(r.offers).toEqual([]);
    expect(r.words).toHaveLength(1);
    expect(r.words[0]!.conversationId).toBe(t.themId);
    await raw(t, { seed: 5, words: false });
    const after = await found(t.them);
    expect(after.words).toEqual([]);
    expect(after.offers.map((o) => o.state)).toEqual(["open"]);
  });

  it("check 8: an unspent JobOffer whose offer id has a ticket, spent or not, is a second copy; nothing is signed for it", async () => {
    const t = await pair();
    const first = await raw(t);
    const offerId = (await found(t.them)).offers[0]!.offerId;
    expect((await acceptOffer(t.them.offers, offerId)).ok).toBe(true);
    // The same offer lands again (another copy, the same id).
    await raw(t, { nonce: first.nonce, about: first.about, words: false });
    expect(await states(t.them)).toEqual(["second_copy"]);
    const sent = t.them.port.sent.length;
    expect(await acceptOffer(t.them.offers, offerId)).toEqual({ ok: false, reason: "second_copy" });
    // The ticket spent (the review written): still a second copy.
    for (const h of t.fake.held) if (h.recordName === "ReviewTicket") h.spent = true;
    expect(await states(t.them)).toEqual(["second_copy"]);
    expect(t.them.port.sent).toHaveLength(sent);
  });
});

describe("kind 3: a business accepts an offer from another business", () => {
  it("is open with its terms, is accepted with one approval, and the business holds a ticket and the job", async () => {
    const t = await pair("cedar");
    expect(await sendOffer(t.ben.offers, t.benId, offerOf(14, { kind: 3 }))).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    const offer = (await found(t.them)).offers[0]!;
    expect(offer).toMatchObject({ state: "open", kind: 3, terms: { kind: 3, title: "Framing subcontract" } });
    expect(await acceptOffer(t.them.offers, offer.offerId)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.them.port.sent.map((c) => c.function)).toEqual([ACCEPT_FN]);
    expect(t.fake.held.filter((h) => h.recordName === "ReviewTicket").map((h) => h.owner)).toEqual([ADDRESS_C]);
    expect((await store(t.them)).jobs.received).toMatchObject([{ business: ADDRESS_B, kind: 3, partner: 0, onward: ADDRESS_C }]);
    expect(await checkOffersSent(t.ben.offers)).toMatchObject({ ok: true, accepted: 1 });
  });
});

describe("extending, and accepting with a slip", () => {
  it("Extend moves the deadline later with one approval; after the first deadline the offer is accepted with the slip", async () => {
    const t = await pair();
    expect(await sendOffer(t.ben.offers, t.benId, offerOf(1))).toMatchObject({ ok: true });
    const ref = (await store(t.ben)).jobs.offered[0]!.ref;
    const first = (await store(t.ben)).jobs.offered[0]!.acceptBy;
    // Not later than the deadline now: refused before Shield.
    expect(await extendOffer(t.ben.offers, ref, 1)).toEqual({ ok: false, reason: "not_later" });
    for (const days of [0, 366, 1.5]) expect(await extendOffer(t.ben.offers, ref, days)).toEqual({ ok: false, reason: "bad_days" });
    expect(t.ben.port.sent).toHaveLength(1);
    const done = await extendOffer(t.ben.offers, ref, 30);
    expect(done).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    const slip = done.ok ? done.acceptBy : 0;
    expect(slip).toBe(acceptByFor(t.fake.height, 30));
    expect(t.ben.port.sent.map((c) => c.function)).toEqual([OFFER_FN, EXTEND_FN]);
    expect((await store(t.ben)).jobs.offered[0]).toMatchObject({ acceptBy: slip, earlier: [first] });
    expect((await store(t.ben)).sends.extends).toEqual([]);

    t.fake.height = first + 5;
    const offer = (await found(t.them)).offers[0]!;
    expect(offer).toMatchObject({ state: "open", extended: true, acceptBy: slip });
    expect(await acceptOffer(t.them.offers, offer.offerId)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    const call = t.them.port.sent[0]!;
    expect(call.function).toBe(ACCEPT_EXTENDED_FN);
    expect(u32(call.inputs[4])).toBe(t.fake.height + ACCEPT_WINDOW_BLOCKS);
    expect((await store(t.them)).jobs.received).toMatchObject([{ acceptBy: slip, slip }]);
    // Once the JobAccepted is read, Extend is no longer offered: refused, and nothing is sent.
    expect(await checkOffersSent(t.ben.offers)).toMatchObject({ ok: true, accepted: 1 });
    expect(await extendOffer(t.ben.offers, ref, 60)).toEqual({ ok: false, reason: "already_accepted" });
    expect(t.ben.port.sent).toHaveLength(2);
  });

  it("an offer not on chain yet cannot be extended; a declined extension is tried again to the same deadline, or forgotten", async () => {
    const t = await pair();
    t.ben.port.ends.push({ outcome: { kind: "not_sent", problem: "declined", detail: "declined" }, lands: false });
    await sendOffer(t.ben.offers, t.benId, offerOf(7));
    const ref = (await store(t.ben)).jobs.offered[0]!.ref;
    expect(await extendOffer(t.ben.offers, ref, 30)).toEqual({ ok: false, reason: "not_on_chain" });
    expect(await retryOffer(t.ben.offers, ref)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    t.ben.port.ends.push({ outcome: { kind: "not_sent", problem: "declined", detail: "declined" }, lands: false });
    expect(await extendOffer(t.ben.offers, ref, 30)).toMatchObject({ ok: true, outcome: { kind: "not_sent" } });
    const kept = (await store(t.ben)).sends.extends[0]!;
    expect(kept).toMatchObject({ ref, status: "failed", problem: "declined", acceptBy: acceptByFor(t.fake.height, 30) });
    t.fake.height += 3 * DAY;
    expect(await retryExtend(t.ben.offers, ref)).toMatchObject({ ok: true, acceptBy: kept.acceptBy, outcome: { kind: "on_chain" } });
    expect(u32(t.ben.port.sent.at(-1)!.inputs[1])).toBe(kept.acceptBy);
    expect(await giveUpExtend(t.ben.offers, ref)).toEqual({ ok: false, reason: "no_entry" });
  });

  it("a slip to a height that is not a whole day, or 366 days or more ahead, is ignored: Accept stays, with the earlier deadline and `accept`", async () => {
    for (const odd of [(t: Pair) => day(t, 30) + 1, (t: Pair) => day(t, 367)]) {
      const t = await pair();
      await raw(t);
      const own = (await found(t.them)).offers[0]!.acceptBy;
      rawExtend(t, odd(t));
      const offer = (await found(t.them)).offers[0]!;
      expect(offer).toMatchObject({ state: "open", extended: false, acceptBy: own });
      expect((await acceptOffer(t.them.offers, offer.offerId)).ok).toBe(true);
      expect(t.them.port.sent[0]!.function).toBe(ACCEPT_FN);
    }
    // The twin: a whole day less than 366 days ahead counts.
    const t = await pair();
    await raw(t);
    rawExtend(t, day(t, 365));
    expect((await found(t.them)).offers[0]).toMatchObject({ state: "open", extended: true, acceptBy: day(t, 365) });
  });

  it("two unspent copies with one offer id and different deadlines: one offer, the later deadline that counts, whatever order Shield lists them in", async () => {
    for (const order of ["as made", "reversed"] as const) {
      const t = await pair();
      const a = await raw(t, { acceptBy: day(t, 7) });
      await raw(t, { acceptBy: day(t, 21), nonce: a.nonce, about: a.about, words: false });
      if (order === "reversed") t.fake.held.reverse();
      const r = await found(t.them);
      expect([order, r.offers.length]).toEqual([order, 1]);
      expect(r.offers[0]).toMatchObject({ state: "open", acceptBy: day(t, 21), copies: 2 });
      expect((await acceptOffer(t.them.offers, r.offers[0]!.offerId)).ok).toBe(true);
      expect(deadlineOf(t.them.port.sent[0]!.inputs[0])).toBe(day(t, 21));
      // The business sees the offer reached the chain twice.
      await checkOffersSent(t.ben.offers);
    }
  });

  it("a copy whose deadline does not count never hides Accept while another copy's counts; alone, it is bad_offer", async () => {
    const t = await pair();
    const a = await raw(t, { acceptBy: day(t, 21) + 7 });
    expect(await states(t.them)).toEqual(["bad_offer"]);
    await raw(t, { acceptBy: day(t, 7), nonce: a.nonce, about: a.about, words: false });
    const offer = (await found(t.them)).offers[0]!;
    expect(offer).toMatchObject({ state: "open", acceptBy: day(t, 7), copies: 2 });
    expect((await acceptOffer(t.them.offers, offer.offerId)).ok).toBe(true);
    expect(deadlineOf(t.them.port.sent[0]!.inputs[0])).toBe(day(t, 7));
  });

  it("a slip is sent with the copy whose own deadline is the latest that counts", async () => {
    const t = await pair();
    const a = await raw(t, { acceptBy: day(t, 7) });
    await raw(t, { acceptBy: day(t, 14), nonce: a.nonce, about: a.about, words: false });
    await raw(t, { acceptBy: day(t, 20) + 3, nonce: a.nonce, about: a.about, words: false });
    rawExtend(t, day(t, 40));
    const offer = (await found(t.them)).offers[0]!;
    expect(offer).toMatchObject({ state: "open", extended: true, acceptBy: day(t, 40), copies: 3 });
    expect((await acceptOffer(t.them.offers, offer.offerId)).ok).toBe(true);
    const call = t.them.port.sent[0]!;
    expect(call.function).toBe(ACCEPT_EXTENDED_FN);
    expect(deadlineOf(call.inputs[0])).toBe(day(t, 14));
  });

  it("valid_until is the height read plus 1,200 in both acceptances, and within 1,200 blocks of the deadline used it is refused, never shortened", async () => {
    // accept: one block more than the window left is sent; the window exactly is refused.
    const t = await pair();
    await raw(t, { acceptBy: day(t, 2) });
    t.fake.height = day(t, 0) + 2 * DAY - ACCEPT_WINDOW_BLOCKS;
    const id = (await found(t.them)).offers[0]!.offerId;
    await refused(t.them, id, "past_accept_by");
    t.fake.height -= 1;
    expect((await acceptOffer(t.them.offers, id)).ok).toBe(true);
    expect(u32(t.them.port.sent[0]!.inputs[3])).toBe(t.fake.height + ACCEPT_WINDOW_BLOCKS);

    // accept_extended: the window is measured from the slip's deadline, and the copy's own is never named.
    const e = await pair();
    await raw(e, { acceptBy: day(e, 3) });
    rawExtend(e, day(e, 9));
    const slip = day(e, 9);
    const eid = (await found(e.them)).offers[0]!.offerId;
    // While the copy's own deadline is still ahead, the slip is used all the same.
    expect((await found(e.them)).offers[0]).toMatchObject({ extended: true, acceptBy: slip });
    e.fake.height = slip - ACCEPT_WINDOW_BLOCKS;
    await refused(e.them, eid, "past_accept_by");
    e.fake.height = slip - ACCEPT_WINDOW_BLOCKS - 1;
    expect((await acceptOffer(e.them.offers, eid)).ok).toBe(true);
    const call = e.them.port.sent[0]!;
    expect(call.function).toBe(ACCEPT_EXTENDED_FN);
    expect(u32(call.inputs[4])).toBe(slip - 1);
    expect(u32(call.inputs[4]) % DAY).not.toBe(0);
  });

  it("an offer extended on another device is still found, is not sent again, and shows as accepted", async () => {
    const t = await pair();
    // This device's try landed, but Shield did not say so.
    t.ben.port.ends.push({ outcome: { kind: "maybe", detail: "timeout", transactionId: null }, lands: true });
    await sendOffer(t.ben.offers, t.benId, offerOf(14));
    const kept = (await store(t.ben)).jobs.offered[0]!;
    // Another device extends it: the only copy now carries a deadline this device never kept.
    rawExtend(t, day(t, 40));
    expect(copies(t)).toHaveLength(1);
    expect(kept.acceptBy).not.toBe(day(t, 40));
    clock += RESEND_WAIT_MS;
    expect(await retryOffer(t.ben.offers, kept.ref)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.ben.port.sent).toHaveLength(1);
    expect(await checkOffersSent(t.ben.offers)).toMatchObject({ ok: true, accepted: 0, twice: [] });
    const now = (await store(t.ben)).jobs.offered[0]!;
    expect(now).toMatchObject({ ref: kept.ref, acceptBy: day(t, 40), earlier: [kept.acceptBy], accepted: false });
    expect(now.offerId).not.toBeNull();

    const offer = (await found(t.them)).offers[0]!;
    expect(offer).toMatchObject({ state: "open", extended: true, offerId: now.offerId });
    expect((await acceptOffer(t.them.offers, offer.offerId)).ok).toBe(true);
    expect(await checkOffersSent(t.ben.offers)).toMatchObject({ ok: true, accepted: 1 });
    expect((await store(t.ben)).jobs.offered[0]).toMatchObject({ accepted: true, onward: ADDRESS_A });
    expect(t.ben.port.sent).toHaveLength(1);
  });

  it("the business sees an offer that reached the chain twice; one copy is not", async () => {
    const t = await pair();
    t.ben.port.ends.push({ outcome: { kind: "maybe", detail: "timeout", transactionId: null }, lands: true });
    await sendOffer(t.ben.offers, t.benId, offerOf(14));
    const ref = (await store(t.ben)).jobs.offered[0]!.ref;
    expect(await checkOffersSent(t.ben.offers)).toMatchObject({ ok: true, twice: [] });
    // The same call lands a second time (Shield sent it twice).
    expect(t.fake.run(ADDRESS_B, t.ben.port.sent[0]!)).toBe("accepted");
    expect(await checkOffersSent(t.ben.offers)).toMatchObject({ ok: true, twice: [ref] });
    // Extend spends the copy with the latest deadline, so the slip is later than every copy.
    expect(await extendOffer(t.ben.offers, ref, 30)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
  });
});

describe("the onward account", () => {
  it("the business, the zero address or no address is refused before Shield; another account of the acceptor's takes the hand-off", async () => {
    const t = await pair();
    await raw(t, { partner: 1 });
    const id = (await found(t.them)).offers[0]!.offerId;
    await refused(t.them, id, "onward_business", ADDRESS_B);
    await refused(t.them, id, "onward_zero", ZERO_ADDRESS);
    await refused(t.them, id, "bad_onward", "aleo1notanaddress");
    expect((await store(t.them)).sends.accepts).toEqual([]);
    expect(await acceptOffer(t.them.offers, id, ADDRESS_C)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.them.port.sent[0]!.inputs[2]).toBe(ADDRESS_C);
    expect(t.fake.held.filter((h) => h.recordName === "Accepted").map((h) => h.owner)).toEqual([ADDRESS_C]);
    // This account holds no hand-off record, so it keeps no hand-off value.
    expect((await store(t.them)).jobs.received).toMatchObject([{ onward: ADDRESS_C, handoff: null, partner: 1 }]);
    // The business reads the account named, to say so on its page.
    expect(await checkOffersSent(t.ben.offers)).toMatchObject({ ok: true, accepted: 0 });
    const jobAccepted = t.fake.held.find((h) => h.recordName === "JobAccepted")!;
    expect(jobAccepted.plaintext).toContain(ADDRESS_C);
  });

  it("an offer with no partner app takes no other account: refused; this account is the hand-off's", async () => {
    const t = await pair();
    await raw(t, { partner: 0 });
    const id = (await found(t.them)).offers[0]!.offerId;
    await refused(t.them, id, "onward_no_partner", ADDRESS_C);
    expect((await acceptOffer(t.them.offers, id, null)).ok).toBe(true);
    const held = t.fake.held.find((h) => h.recordName === "Accepted")!;
    const a = decodeAcceptedRecord(held.plaintext);
    expect(a.ok && a.value.owner).toBe(ADDRESS_A);
    expect((await store(t.them)).jobs.received).toMatchObject([{ onward: ADDRESS_A, handoff: a.ok ? a.value.handoff.toString() : "" }]);
  });

  it("a try again while an earlier try may still land keeps its onward account: another is refused, the same is sent", async () => {
    const t = await pair();
    await raw(t, { partner: 1 });
    const id = (await found(t.them)).offers[0]!.offerId;
    t.them.port.ends.push({ outcome: { kind: "maybe", detail: "timeout", transactionId: null }, lands: false });
    expect(await acceptOffer(t.them.offers, id, ADDRESS_C)).toMatchObject({ ok: true, outcome: { kind: "maybe" } });
    clock += RESEND_WAIT_MS;
    expect(await acceptOffer(t.them.offers, id, null)).toEqual({ ok: false, reason: "onward_changed" });
    expect(t.them.port.sent).toHaveLength(1);
    expect(await acceptOffer(t.them.offers, id, ADDRESS_C)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.them.port.sent.map((c) => c.inputs[2])).toEqual([ADDRESS_C, ADDRESS_C]);
    // The same copy, a fresh salt.
    expect(t.them.port.sent[1]!.inputs[0]).toEqual(t.them.port.sent[0]!.inputs[0]);
    expect(t.them.port.sent[1]!.inputs[1]).not.toEqual(t.them.port.sent[0]!.inputs[1]);
  });
});


describe("attacks on the acceptor's check (the review of slice H8)", () => {
  /** The slip Ben's last extend made for Ana, as held. */
  const lastSlip = (t: Pair) => t.fake.held.filter((h) => h.recordName === "Extension").at(-1)!;
  /** `extend` signed by hand from the copy of Ben's with this deadline. */
  const extendFrom = (t: Pair, from: number, to: number) => {
    const copy = copies(t).find((c) => {
      const d = decodeOfferCopyRecord(c);
      return d.ok && d.value.acceptBy === from;
    })!;
    const call = extendInputs(copy, to);
    if (!call.ok) throw new Error(call.reason);
    expect(t.fake.run(ADDRESS_B, call.value)).toBe("accepted");
  };

  it("a slip from another business is ignored: the offer keeps its own deadline and `accept`; the same slip from its business counts", async () => {
    for (const from of [ADDRESS_C, ADDRESS_B]) {
      const t = await pair();
      await raw(t, { acceptBy: day(t, 7) });
      rawExtend(t, day(t, 40));
      // The slip as a changed program could mint it: the same offer id, another business.
      const slip = lastSlip(t);
      const at = t.fake.held.indexOf(slip);
      t.fake.held[at] = { ...slip, plaintext: slip.plaintext.replace(`business: ${ADDRESS_B}`, `business: ${from}`) };
      expect(t.fake.held[at]!.plaintext).toContain(`business: ${from}`);
      const offer = (await found(t.them)).offers[0]!;
      const counts = from === ADDRESS_B;
      expect([from, offer]).toMatchObject([from, { state: "open", extended: counts, acceptBy: counts ? day(t, 40) : day(t, 7) }]);
      expect((await acceptOffer(t.them.offers, offer.offerId)).ok).toBe(true);
      expect(t.them.port.sent[0]!.function).toBe(counts ? ACCEPT_EXTENDED_FN : ACCEPT_FN);
    }
  });

  it("a slip for another offer extends only that offer, whatever its deadline", async () => {
    const t = await pair();
    await raw(t, { acceptBy: day(t, 7), seed: 1 });
    await raw(t, { acceptBy: day(t, 21), seed: 2 });
    // copies(t)[0] is the latest: the second offer's.
    rawExtend(t, day(t, 40));
    const offers = (await found(t.them)).offers;
    expect(offers).toHaveLength(2);
    const first = offers.find((o) => o.terms?.salt[0] === (1 * 31) % 256)!;
    const second = offers.find((o) => o !== first)!;
    expect(first).toMatchObject({ state: "open", extended: false, acceptBy: day(t, 7) });
    expect(second).toMatchObject({ state: "open", extended: true, acceptBy: day(t, 40) });
  });

  it("a slip not later than the latest copy that counts is ignored: `accept` with that copy; a later one is sent with it", async () => {
    for (const [to, extended] of [
      [14, false],
      [21, false],
      [28, true],
    ] as const) {
      const t = await pair();
      const a = await raw(t, { acceptBy: day(t, 7) });
      await raw(t, { acceptBy: day(t, 21), nonce: a.nonce, about: a.about, words: false });
      // A slip made from the earlier copy, which the program takes: later than that copy, not than the other.
      extendFrom(t, day(t, 7), day(t, to));
      const offer = (await found(t.them)).offers[0]!;
      expect([to, offer]).toMatchObject([to, { state: "open", extended, acceptBy: extended ? day(t, to) : day(t, 21) }]);
      expect((await acceptOffer(t.them.offers, offer.offerId)).ok).toBe(true);
      const call = t.them.port.sent[0]!;
      expect(call.function).toBe(extended ? ACCEPT_EXTENDED_FN : ACCEPT_FN);
      expect(deadlineOf(call.inputs[0])).toBe(day(t, 21));
    }
  });

  it("a copy whose deadline does not count never hides Accept, in either order Shield lists the copies", async () => {
    for (const order of ["as made", "reversed"] as const) {
      for (const odd of [(t: Pair) => day(t, 21) + 7, (t: Pair) => day(t, 367)]) {
        const t = await pair();
        const a = await raw(t, { acceptBy: odd(t) });
        await raw(t, { acceptBy: day(t, 7), nonce: a.nonce, about: a.about, words: false });
        if (order === "reversed") t.fake.held.reverse();
        expect([order, (await found(t.them)).offers[0]]).toMatchObject([order, { state: "open", acceptBy: day(t, 7), copies: 2 }]);
      }
    }
  });

  it("words that hash to another offer's terms are never drawn for this one: each offer shows only the words its record hashes to", async () => {
    const t = await pair();
    const x = termsFor(1, 7);
    const y = termsFor(1, 8);
    // Offer X's record lands with no words of its own; the words of Y are in the conversation.
    await raw(t, { seed: 7, words: false });
    await words(t, y);
    let r = await found(t.them);
    expect(r.offers.map((o) => o.state)).toEqual(["no_terms"]);
    expect(r.offers[0]!.termsBytes).toBeNull();
    expect(r.words).toHaveLength(1);
    // Y's record lands: Y shows Y's words; X still shows none.
    await raw(t, { seed: 8, words: false });
    r = await found(t.them);
    expect(r.words).toEqual([]);
    const byTerms = new Map(r.offers.map((o) => [o.termsBytes, o.state]));
    expect(byTerms.get(toBase64Url(y))).toBe("open");
    expect(byTerms.get(null)).toBe("no_terms");
    expect(byTerms.has(toBase64Url(x))).toBe(false);
    // Now X's own words arrive: both open, each with its own.
    await words(t, x);
    r = await found(t.them);
    expect(r.offers.map((o) => o.state)).toEqual(["open", "open"]);
    expect(new Set(r.offers.map((o) => o.termsBytes))).toEqual(new Set([toBase64Url(x), toBase64Url(y)]));
  });

  it("an onward address with one character changed is refused before Shield; the address as given is taken", async () => {
    const t = await pair();
    await raw(t, { partner: 1 });
    const id = (await found(t.them)).offers[0]!.offerId;
    const last = ADDRESS_C.at(-1)!;
    const typo = ADDRESS_C.slice(0, -1) + (last === "q" ? "p" : "q");
    await refused(t.them, id, "bad_onward", typo);
    await refused(t.them, id, "bad_onward", ` ${ADDRESS_C}`);
    expect(await acceptOffer(t.them.offers, id, ADDRESS_C)).toMatchObject({ ok: true });
    expect(t.them.port.sent[0]!.inputs[2]).toBe(ADDRESS_C);
  });

  it("valid_until at the edges: 1,199 and 1,200 blocks before the deadline are refused, 1,201 is sent with the height plus 1,200", async () => {
    for (const [left, sends] of [
      [1_199, false],
      [1_200, false],
      [1_201, true],
    ] as const) {
      const t = await pair();
      const deadline = day(t, 2);
      await raw(t, { acceptBy: deadline });
      const id = (await found(t.them)).offers[0]!.offerId;
      t.fake.height = deadline - left;
      if (!sends) {
        expect([left, (await found(t.them)).offers[0]!.state]).toEqual([left, "past_accept_by"]);
        await refused(t.them, id, "past_accept_by");
        continue;
      }
      expect((await acceptOffer(t.them.offers, id)).ok).toBe(true);
      const until = u32(t.them.port.sent[0]!.inputs[3]);
      expect(until).toBe(t.fake.height + ACCEPT_WINDOW_BLOCKS);
      expect(until).toBe(deadline - 1);
    }
  });
});

describe("a try sent again while an earlier one may still land (the review of slice H8)", () => {
  /** An offer accepted late, 2,500 blocks before its deadline, by a try that may have landed and did not; then extended by the business. */
  async function late() {
    const t = await pair();
    const first = day(t, 2);
    await raw(t, { acceptBy: first });
    const id = (await found(t.them)).offers[0]!.offerId;
    t.fake.height = first - 2_500;
    t.them.port.ends.push({ outcome: { kind: "maybe", detail: "timeout", transactionId: null }, lands: false });
    expect(await acceptOffer(t.them.offers, id)).toMatchObject({ ok: true, outcome: { kind: "maybe" } });
    expect((await store(t.them)).sends.accepts[0]!.landBy).toBe(first - 1_300);
    // Check 7 alone would now give the slip.
    rawExtend(t, day(t, 9));
    clock += RESEND_WAIT_MS;
    return { t, id, first };
  }

  it("sends the earlier try's copy and no slip, with a fresh valid_until, while one block more than the window is left before that copy's deadline", async () => {
    const { t, id, first } = await late();
    t.fake.height = first - ACCEPT_WINDOW_BLOCKS - 1;
    expect(await acceptOffer(t.them.offers, id)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    const [a, b] = t.them.port.sent;
    expect([a!.function, b!.function]).toEqual([ACCEPT_FN, ACCEPT_FN]);
    expect(b!.inputs[0]).toEqual(a!.inputs[0]);
    expect(u32(b!.inputs[3])).toBe(first - 1);
  });

  it("within the window of that copy's deadline it is refused before Shield, never moved to the slip nor shortened; once the earlier try is surely over, the slip is used", async () => {
    const { t, id, first } = await late();
    t.fake.height = first - ACCEPT_WINDOW_BLOCKS;
    expect(await acceptOffer(t.them.offers, id)).toEqual({ ok: false, reason: "past_accept_by" });
    expect(t.them.port.sent).toHaveLength(1);
    // The first try's last block (first - 1,300) is 100 blocks behind, the margin: one block more and it is over.
    t.fake.height += 1;
    expect(await acceptOffer(t.them.offers, id)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.them.port.sent.at(-1)!.function).toBe(ACCEPT_EXTENDED_FN);
  });
});
