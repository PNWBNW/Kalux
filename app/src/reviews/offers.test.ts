// Job offers over a fake chain: two accounts connected in messages, the reviews and names programs
// in chain's table for these tests only (their deployments are replaced, as the wallet's own tests
// do; the real table lists nothing), a fake reviews program behind the port, and one run through
// the wallet's real write path and fake Shield.

import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { REVIEWS_PROGRAM, type ReviewsCall, buildProgramTable, nameKey } from "@kalux/chain";
import { type AccountKind, JOB_DAY_BLOCKS, type LocalId, MAX_OFFER_DAYS, MIN_OFFER_DAYS, type Message, acceptByFor, decodeTerms, encodeTerms, offerBody, offerTerms, partnerIdsToRead, termsHash } from "@kalux/core";
import { fromBase64Url, toBase64Url } from "@kalux/crypto";
import { type VaultSession, createAccount } from "@kalux/vault";
import { createFakeShield, readRecords, sendWrite } from "@kalux/wallet";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault } from "../account/test_support";
import { pairKeyOf } from "../messages/keys";
import { type Deps, loadBook, refresh, sayHello, sendMessage, startConversation } from "../messages/service";
import { ADDRESS_C, type FakeChain, fakeChain, me, namesTable, randomBytes } from "../messages/test_support";
import { transactionId } from "../directory/test_support";
import { aboutFor } from "./about";
import { reviewsPort } from "./port";
import {
  ACCEPT_WINDOW_BLOCKS,
  NOTE_OFFER_ACCEPTED,
  NOTE_OFFER_SENT,
  type OffersDeps,
  RESEND_WAIT_MS,
  type SendDeps,
  type Store,
  acceptOffer,
  change,
  checkOffersSent,
  findOffers,
  giveUpAccept,
  giveUpOffer,
  loadStore,
  retryOffer,
  sendOffer,
  termsHashOf,
  theirKind,
} from "./service";
import { ACCEPT_FN, type FakeReviews, OFFER_FN, fakeReviews, idOf, offerOf, plaintext, reviewsText, termsFor } from "./test_support";

const PIN = vi.hoisted(() => ({ edition: 0, sha256: "ca48b8924f18e4afe20ab5d1aff3edda7f3d111d7795683007ba66dfbfd65026" }));
vi.mock("../../../packages/chain/src/deployments", async () => {
  const names = await vi.importActual<{ REVIEWS_PROGRAM: string; NAMES_PROGRAM: string }>("../../../packages/chain/src/program_names");
  return { DEPLOYMENTS: { testnet: { [names.REVIEWS_PROGRAM]: PIN, [names.NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) } }, mainnet: {} } };
});

const NAMES = namesTable({ "ana-k": { address: ADDRESS_A, kind: "person" }, "ben-works": { address: ADDRESS_B, kind: "business" }, "cedar-roofing": { address: ADDRESS_C, kind: "business" } });

let clock = 1_900_000_000_000;
const tick = () => (clock += 1000);

type Party = { session: VaultSession; deps: Deps; offers: SendDeps; port: ReturnType<FakeReviews["port"]>; words: ReturnType<FakeChain["port"]> };

async function party(letters: FakeChain, fake: FakeReviews, address: string, username: string, kind: AccountKind): Promise<Party> {
  const made = await createAccount(memoryVault(), { username, role: kind === "business" ? "business" : "worker", passphrase: PASSPHRASE });
  if (!made.ok) throw new Error(made.reason);
  const words = letters.port(address);
  const deps: Deps = { session: made.session, me: me(address, username, kind), letters: words, lookup: NAMES, now: tick, random: randomBytes, refused: new Set() };
  const port = fake.port(address);
  // The offer's words go through the messages flow of the same account (HANDOFF.md, part 5).
  const offers: SendDeps = { session: made.session, chain: { explorer: fake.explorer }, port, me: deps.me, now: () => clock, random: randomBytes, messages: deps };
  return { session: made.session, deps, offers, port, words };
}

async function connected() {
  const letters = fakeChain();
  const fake = fakeReviews();
  fake.setName(ADDRESS_A, "ana-k", "person");
  fake.setName(ADDRESS_B, "ben-works", "business");
  const ana = await party(letters, fake, ADDRESS_A, "ana-k", "person");
  const ben = await party(letters, fake, ADDRESS_B, "ben-works", "business");
  const started = await startConversation(ana.deps, "ben-works");
  if (!started.ok) throw new Error(started.reason);
  expect((await sayHello(ana.deps, started.id, "Hello")).ok).toBe(true);
  expect((await refresh(ben.deps)).ok).toBe(true);
  const benBook = await loadBook(ben.session);
  if (!benBook.ok) throw new Error();
  const benId = benBook.book.index.entries[0]!.id;
  expect((await sayHello(ben.deps, benId, "Hi")).ok).toBe(true);
  expect((await refresh(ana.deps)).ok).toBe(true);
  // From here on, the letters each side sends are its offers' words.
  for (const p of [ana, ben]) p.words.sent.splice(0);
  return { letters, fake, ana, ben, anaId: started.id, benId };
}

/** Two businesses connected in messages: Ben makes offers to Cedar, a business's account. */
async function businesses() {
  const letters = fakeChain();
  const fake = fakeReviews();
  fake.setName(ADDRESS_B, "ben-works", "business");
  fake.setName(ADDRESS_C, "cedar-roofing", "business");
  const ben = await party(letters, fake, ADDRESS_B, "ben-works", "business");
  const cedar = await party(letters, fake, ADDRESS_C, "cedar-roofing", "business");
  const started = await startConversation(cedar.deps, "ben-works");
  if (!started.ok) throw new Error(started.reason);
  expect((await sayHello(cedar.deps, started.id, "Hello")).ok).toBe(true);
  expect((await refresh(ben.deps)).ok).toBe(true);
  const benBook = await loadBook(ben.session);
  if (!benBook.ok) throw new Error();
  const benId = benBook.book.index.entries[0]!.id;
  expect((await sayHello(ben.deps, benId, "Hi")).ok).toBe(true);
  expect((await refresh(cedar.deps)).ok).toBe(true);
  for (const p of [ben, cedar]) p.words.sent.splice(0);
  return { letters, fake, ben, cedar, benId };
}

/** The `offer` messages this side sent in a conversation, with the terms hash each carries. */
const offerWords = async (p: Party, id: LocalId): Promise<{ id: string; terms: bigint }[]> => {
  const b = await loadBook(p.session);
  if (!b.ok) throw new Error();
  return (b.book.conversations.get(id)?.messages ?? []).flatMap((m) => {
    if (!m.mine || m.message.kind !== "offer") return [];
    const read = offerTerms(m.message as Message<"offer">);
    return read.ok ? [{ id: m.message.id, terms: termsHash(read.value.bytes) }] : [];
  });
};

/** Every `partners` read the explorer was asked for, by id. */
const partnerReads = (fake: FakeReviews): number[] =>
  fake.asked.flatMap((path) => {
    const m = new RegExp(`^program/${idOf(REVIEWS_PROGRAM)}/mapping/partners/(\\d+)u16$`).exec(path);
    return m ? [Number(m[1])] : [];
  });

const notes = async (p: Party, id: LocalId): Promise<string[]> => {
  const b = await loadBook(p.session);
  if (!b.ok) throw new Error();
  return (b.book.conversations.get(id)?.messages ?? []).flatMap((m) => (m.message.kind === "note" ? [m.message.body.text] : []));
};

const store = async (p: Party) => {
  const s = await loadStore(p.session);
  if (!s) throw new Error("damaged");
  return s;
};

/** The u32 a call carries at `i`, as a number. */
const u32At = (call: ReviewsCall, i: number): number => Number(String(call.inputs[i]).replace(/u32$/, ""));

/** A 31-byte nonce read as the field the binding sends (little-endian). */
const fieldOf = (bytes: Uint8Array): string => `${bytes.reduceRight((n, b) => (n << 8n) | BigInt(b), 0n)}field`;

async function offered(days = 14) {
  const t = await connected();
  const sent = await sendOffer(t.ben.offers, t.benId, offerOf(days));
  expect(sent).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
  return t;
}

vi.setConfig({ testTimeout: 30_000 });

describe("a job offer from the conversation's business", () => {
  it("is sent, found, checked and accepted; both sides keep the job", async () => {
    const t = await offered();
    const call = t.ben.port.sent[0]!;
    expect(call.function).toBe(OFFER_FN);
    expect(call.inputs[0]).toBe(ADDRESS_A);
    // The kind, the terms hash (core's, of the bytes the caller gave), the partner, and `ext` 0.
    const terms = termsFor(1);
    expect(call.inputs.slice(4)).toEqual(["1u8", `${termsHash(terms)}field`, "0u16", "0field"]);
    // The business keeps the offer, with the kind, the partner and the terms bytes, no send entry left, and a line in the conversation.
    const benStore = await store(t.ben);
    expect(benStore.jobs.offered).toHaveLength(1);
    expect(benStore.jobs.offered[0]).toMatchObject({ conversationId: t.benId, customer: ADDRESS_A, kind: 1, partner: 0, terms: toBase64Url(terms), days: 14, earlier: [], offerId: null, job: null, accepted: false, onward: null, handoff: null });
    expect(benStore.sends.offers).toEqual([]);
    expect(await notes(t.ben, t.benId)).toEqual([NOTE_OFFER_SENT(14)]);

    const found = await findOffers(t.ana.offers);
    if (!found.ok) throw new Error(found.reason);
    expect(found.ignored).toBe(0);
    expect(found.offers).toHaveLength(1);
    const offer = found.offers[0]!;
    expect(offer).toMatchObject({ conversationId: t.anaId, account: ADDRESS_B, state: "open", acceptBy: benStore.jobs.offered[0]!.acceptBy });

    const accepted = await acceptOffer(t.ana.offers, offer.offerId);
    expect(accepted).toEqual({ ok: true, offerId: offer.offerId, outcome: { kind: "on_chain" } });
    const acceptCall = t.ana.port.sent[0]!;
    expect(acceptCall.function).toBe(ACCEPT_FN);
    // This account is the onward account: it holds the hand-off record (Accepted), with the offer's kind, terms hash and partner.
    expect(acceptCall.inputs[2]).toBe(ADDRESS_A);
    const handoff = t.fake.held.filter((r) => r.recordName === "Accepted");
    expect(handoff.map((r) => r.owner)).toEqual([ADDRESS_A]);
    const { decodeAcceptedRecord } = await import("@kalux/chain");
    expect(decodeAcceptedRecord(handoff[0]!.plaintext)).toMatchObject({ ok: true, value: { owner: ADDRESS_A, business: ADDRESS_B, kind: 1, terms: termsHash(terms), partner: 0 } });
    const validUntil = u32At(acceptCall, 3);
    expect(validUntil).toBeLessThanOrEqual(offer.acceptBy);
    expect(validUntil).toBeLessThanOrEqual(t.fake.height + ACCEPT_WINDOW_BLOCKS);

    const anaStore = await store(t.ana);
    expect(anaStore.sends.accepts).toEqual([]);
    expect(anaStore.jobs.received).toHaveLength(1);
    // The hand-off on this side (slice H8): the kind, the partner, the terms bytes the hash was checked against, no slip, this account as onward, and the hand-off value of the Accepted record it holds.
    const value = decodeAcceptedRecord(handoff[0]!.plaintext);
    if (!value.ok) throw new Error();
    expect(anaStore.jobs.received[0]).toMatchObject({ conversationId: t.anaId, business: ADDRESS_B, acceptBy: offer.acceptBy, stage: "accepted", kind: 1, partner: 0, terms: toBase64Url(terms), slip: null, onward: ADDRESS_A, handoff: value.value.handoff.toString() });
    expect(await notes(t.ana, t.anaId)).toEqual([NOTE_OFFER_ACCEPTED]);
    const again = await findOffers(t.ana.offers);
    expect(again.ok && again.offers).toEqual([]);

    // The business reads its JobAccepted and marks the offer accepted, with the same job id.
    expect(await checkOffersSent(t.ben.offers)).toEqual({ ok: true, landed: 0, accepted: 1, twice: [] });
    const after = await store(t.ben);
    expect(after.jobs.offered[0]).toMatchObject({ accepted: true, job: anaStore.jobs.received[0]!.job });
  });

  it("sets accept_by to a whole day, 1 to 365 days ahead, and refuses any other number of days before anything", async () => {
    const one = await connected();
    const counts = [MIN_OFFER_DAYS, 7, 14, 30, MAX_OFFER_DAYS];
    for (const days of counts) {
      for (const height of [2_000_001, 28_800 * 70 + 28_799]) {
        one.fake.height = height;
        const r = await sendOffer(one.ben.offers, one.benId, offerOf(days));
        expect(r.ok).toBe(true);
        const acceptBy = u32At(one.ben.port.sent.at(-1)!, 2);
        expect(acceptBy % JOB_DAY_BLOCKS).toBe(0);
        expect(acceptBy).toBe(acceptByFor(height, days));
        expect(acceptBy - height).toBeGreaterThanOrEqual(days * JOB_DAY_BLOCKS);
        expect(acceptBy - height).toBeLessThan((days + 1) * JOB_DAY_BLOCKS);
      }
    }
    expect(one.ben.port.sent).toHaveLength(counts.length * 2);
    const t = await connected();
    // Each fails as a number of days: none a whole number from 1 to 365.
    for (const days of [0, MAX_OFFER_DAYS + 1, 1.5, 7.5, -7, Number.NaN, Number.POSITIVE_INFINITY, "14" as unknown as number]) {
      expect(await sendOffer(t.ben.offers, t.benId, offerOf(days))).toEqual({ ok: false, reason: "bad_days" });
    }
    expect(t.ben.port.sent).toEqual([]);
    expect(t.ben.words.sent).toEqual([]);
    expect((await store(t.ben)).jobs.offered).toEqual([]);
  }, 120_000);

  it("takes the kind, the terms and the partner from its caller, and refuses terms or a partner it cannot send before anything", async () => {
    const t = await connected();
    const job = termsFor(1, 2);
    const refused: [string, Parameters<typeof offerOf>[1], string][] = [
      ["terms of another kind", { kind: 2, terms: job }, "bad_terms"],
      ["terms that do not read: one byte more", { terms: Uint8Array.from([...job, 0]) }, "bad_terms"],
      ["terms that do not read: a format byte of 2", { terms: Uint8Array.from(job, (b, i) => (i === 0 ? 2 : b)) }, "bad_terms"],
      ["no terms", { terms: new Uint8Array(0) }, "bad_terms"],
      ["a partner id not in the table", { partner: 2 }, "bad_partner"],
      ["the largest partner id, not in the table", { partner: 65_535 }, "bad_partner"],
      ["a partner id past a u16", { partner: 65_536 }, "bad_partner"],
      ["a partner id below 0", { partner: -1 }, "bad_partner"],
    ];
    for (const [why, over, reason] of refused) expect([why, await sendOffer(t.ben.offers, t.benId, offerOf(14, over))]).toEqual([why, { ok: false, reason }]);
    expect(t.ben.port.sent).toEqual([]);
    expect((await store(t.ben)).jobs.offered).toEqual([]);
    // The twins, each differing in the one input: the terms of their own kind, and the table's partner (kind 3 goes to a business: see "the kind fits").
    for (const [kind, partner] of [[2, 0], [1, 1]] as const) {
      expect(await sendOffer(t.ben.offers, t.benId, offerOf(14, { kind, partner, seed: 10 + kind + partner }))).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
      expect(t.ben.port.sent.at(-1)!.inputs.slice(4, 7)).toEqual([`${kind}u8`, `${termsHash(termsFor(kind, 10 + kind + partner))}field`, `${partner}u16`]);
    }
    expect((await store(t.ben)).jobs.offered.map((o) => [o.kind, o.partner])).toEqual([[2, 0], [1, 1]]);
  });

  it("a caller that changes its terms bytes after the call changes nothing kept or sent", async () => {
    const t = await connected();
    const terms = termsFor(1, 3);
    const before = toBase64Url(terms);
    t.ben.port.before = () => {
      terms.fill(0);
    };
    expect((await sendOffer(t.ben.offers, t.benId, offerOf(14, { terms }))).ok).toBe(true);
    expect((await store(t.ben)).jobs.offered[0]!.terms).toBe(before);
    expect(t.ben.port.sent[0]!.inputs[5]).toBe(`${termsHash(fromBase64Url(before)!)}field`);
  });

  it("keeps the nonce, about and deadline in the vault before Shield is asked", async () => {
    const t = await connected();
    let seen: unknown = null;
    t.ben.port.before = async (call) => {
      const s = await store(t.ben);
      const o = s.jobs.offered[0]!;
      seen = { nonce: fieldOf(fromBase64Url(o.nonce)!), acceptBy: o.acceptBy, terms: `${termsHash(fromBase64Url(o.terms)!)}field`, kind: o.kind, status: s.sends.offers[0]?.status, call: [call.inputs[1], u32At(call, 2), call.inputs[5]] };
    };
    expect((await sendOffer(t.ben.offers, t.benId, offerOf(30))).ok).toBe(true);
    const call = t.ben.port.sent[0]!;
    expect(seen).toEqual({ nonce: call.inputs[1], acceptBy: u32At(call, 2), terms: call.inputs[5], kind: 1, status: "asking", call: [call.inputs[1], u32At(call, 2), call.inputs[5]] });

    // The acceptance too: its entry is kept before Shield is asked.
    const found = await findOffers(t.ana.offers);
    if (!found.ok) throw new Error();
    let entry: unknown = null;
    t.ana.port.before = async () => {
      entry = (await store(t.ana)).sends.accepts[0];
    };
    expect((await acceptOffer(t.ana.offers, found.offers[0]!.offerId)).ok).toBe(true);
    expect(entry).toMatchObject({ offerId: found.offers[0]!.offerId, conversationId: t.anaId, from: ADDRESS_B, status: "asking" });
  });
});

describe("the message, then the offer (slice H7)", () => {
  it("sends an offer of each kind in two approvals, the message first, carrying the terms whose hash the offer names", async () => {
    const t = await connected();
    const order: string[] = [];
    const words = t.ben.offers.messages.letters;
    const counted: SendDeps = { ...t.ben.offers, messages: { ...t.ben.offers.messages, letters: { ...words, send: (call, stage) => (order.push("message"), words.send(call, stage)) } } };
    t.ben.port.before = () => {
      order.push("offer");
    };
    for (const kind of [1, 2] as const) {
      const r = await sendOffer(counted, t.benId, offerOf(14, { kind, seed: 20 + kind }));
      expect(r).toMatchObject({ ok: true, stage: "offer", outcome: { kind: "on_chain" } });
    }
    expect(order).toEqual(["message", "offer", "message", "offer"]);
    expect(t.ben.words.sent).toHaveLength(2);
    expect(t.ben.port.sent).toHaveLength(2);
    // The words carry the terms the offer names: the same hash, in the same order.
    expect((await offerWords(t.ben, t.benId)).map((w) => w.terms)).toEqual(t.ben.port.sent.map((c) => BigInt(String(c.inputs[5]).replace(/field$/, ""))));
    expect((await store(t.ben)).sends.offers).toEqual([]);

    // Kind 3, to a business's account: two approvals as well.
    const b = await businesses();
    const r3 = await sendOffer(b.ben.offers, b.benId, offerOf(14, { kind: 3 }));
    expect(r3).toMatchObject({ ok: true, stage: "offer", outcome: { kind: "on_chain" } });
    expect(b.ben.words.sent).toHaveLength(1);
    expect(b.ben.port.sent.map((c) => c.inputs[4])).toEqual(["3u8"]);
    expect((await offerWords(b.ben, b.benId)).map((w) => w.terms)).toEqual([termsHash(termsFor(3))]);
  });

  it("writes the offer, its entry and the message waiting to go before Shield is asked for either", async () => {
    const t = await connected();
    let atMessage: unknown = null;
    const words = t.ben.offers.messages.letters;
    const watched: SendDeps = {
      ...t.ben.offers,
      messages: {
        ...t.ben.offers.messages,
        letters: {
          ...words,
          send: async (call, stage) => {
            const s = await store(t.ben);
            const b = await loadBook(t.ben.session);
            if (!b.ok) throw new Error();
            const e = s.sends.offers[0];
            atMessage = { offered: s.jobs.offered.length, stage: e?.stage, status: e?.status, waiting: b.book.outbox.entries.filter((o) => o.id === e?.message).map((o) => o.message?.kind) };
            return words.send(call, stage);
          },
        },
      },
    };
    let atOffer: unknown = null;
    t.ben.port.before = async () => {
      const e = (await store(t.ben)).sends.offers[0];
      atOffer = { stage: e?.stage, status: e?.status };
    };
    expect((await sendOffer(watched, t.benId, offerOf(14))).ok).toBe(true);
    expect(atMessage).toEqual({ offered: 1, stage: "message", status: "asking", waiting: ["offer"] });
    expect(atOffer).toEqual({ stage: "offer", status: "asking" });
  });

  it("reads `partners` for every id in the table whatever is picked, and never only the one picked", async () => {
    const table = partnerIdsToRead();
    expect(table.length).toBeGreaterThan(0);
    for (const partner of [0, ...table]) {
      const t = await connected();
      t.fake.asked.length = 0;
      expect(await sendOffer(t.ben.offers, t.benId, offerOf(14, { partner }))).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
      expect([partner, [...new Set(partnerReads(t.fake))].sort((x, y) => x - y)]).toEqual([partner, [...table].sort((x, y) => x - y)]);
    }
  });

  it("refuses a retired partner, one never added, one not in the table and an unreadable list before anything; each beside its twin", async () => {
    const t = await connected();
    const refused: [string, () => void, number, string][] = [
      ["partner 1 retired on chain", () => t.fake.partners.set(1, 2), 1, "partner_retired"],
      ["partner 1 never added on chain", () => t.fake.partners.delete(1), 1, "partner_not_listed"],
      ["a partner id core's table does not hold", () => t.fake.partners.set(2, 1), 2, "bad_partner"],
      ["a status the program never writes", () => t.fake.partners.set(1, 3), 1, "chain_unreadable"],
      ["the list cannot be read", () => t.fake.failing.add("mapping/partners"), 1, "chain_unreadable"],
      ["the list cannot be read, with no partner picked", () => t.fake.failing.add("mapping/partners"), 0, "chain_unreadable"],
    ];
    for (const [why, set, partner, reason] of refused) {
      t.fake.partners.clear();
      t.fake.partners.set(1, 1);
      t.fake.failing.clear();
      set();
      expect([why, await sendOffer(t.ben.offers, t.benId, offerOf(14, { partner }))]).toEqual([why, { ok: false, reason }]);
    }
    expect(t.ben.words.sent).toEqual([]);
    expect(t.ben.port.sent).toEqual([]);
    expect((await store(t.ben)).jobs.offered).toEqual([]);
    // The twins: partner 1 active; no partner with partner 1 retired.
    t.fake.failing.clear();
    t.fake.partners.set(1, 1);
    expect(await sendOffer(t.ben.offers, t.benId, offerOf(14, { partner: 1, seed: 31 }))).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    t.fake.partners.set(1, 2);
    expect(await sendOffer(t.ben.offers, t.benId, offerOf(14, { partner: 0, seed: 32 }))).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.ben.port.sent.map((c) => c.inputs[6])).toEqual(["1u16", "0u16"]);
  });

  it("the kind fits the other side's account: 1 or 2 to a person's, 3 to a business's", async () => {
    const t = await connected();
    expect(await sendOffer(t.ben.offers, t.benId, offerOf(14, { kind: 3 }))).toEqual({ ok: false, reason: "wrong_kind" });
    const b = await businesses();
    for (const kind of [1, 2] as const) expect(await sendOffer(b.ben.offers, b.benId, offerOf(14, { kind }))).toEqual({ ok: false, reason: "wrong_kind" });
    expect([t.ben.words.sent, t.ben.port.sent, b.ben.words.sent, b.ben.port.sent]).toEqual([[], [], [], []]);
    // The twins: the same sends to the account each kind fits.
    expect((await sendOffer(b.ben.offers, b.benId, offerOf(14, { kind: 3 }))).ok).toBe(true);
    for (const kind of [1, 2] as const) expect((await sendOffer(t.ben.offers, t.benId, offerOf(14, { kind, seed: 40 + kind }))).ok).toBe(true);
  });

  it("a failed offer after its message went is tried again with the same offer id and deadline, and the message is not sent again", async () => {
    const t = await connected();
    t.ben.port.ends.push({ outcome: { kind: "not_sent", problem: "declined", detail: "declined" }, lands: false });
    expect(await sendOffer(t.ben.offers, t.benId, offerOf(30))).toMatchObject({ ok: true, stage: "offer", outcome: { kind: "not_sent", problem: "declined" } });
    const before = await store(t.ben);
    expect(before.sends.offers[0]).toMatchObject({ stage: "offer", status: "failed", problem: "declined" });
    const ref = before.jobs.offered[0]!.ref;
    // Some days pass: the deadline stays the one first set.
    t.fake.height += 3 * JOB_DAY_BLOCKS;
    clock += RESEND_WAIT_MS;
    expect(await retryOffer(t.ben.offers, ref)).toMatchObject({ ok: true, stage: "offer", outcome: { kind: "on_chain" } });
    expect(t.ben.words.sent).toHaveLength(1);
    expect(t.ben.port.sent).toHaveLength(2);
    // The same inputs: the nonce, the deadline, about, the kind, the terms and the partner, so the same offer id.
    expect(t.ben.port.sent[1]!.inputs).toEqual(t.ben.port.sent[0]!.inputs);
    expect(u32At(t.ben.port.sent[1]!, 2)).toBe(before.jobs.offered[0]!.acceptBy);
    const found = await findOffers(t.ana.offers);
    expect(found.ok && found.offers.map((o) => [o.state, o.acceptBy])).toEqual([["open", before.jobs.offered[0]!.acceptBy]]);
    expect((await offerWords(t.ben, t.benId))).toHaveLength(1);
    expect((await store(t.ben)).sends.offers).toEqual([]);
  });

  it("a retry reads the partner list again: a partner retired since is refused, beside its twin", async () => {
    const t = await connected();
    t.ben.port.ends.push({ outcome: { kind: "not_sent", problem: "declined", detail: "declined" }, lands: false });
    await sendOffer(t.ben.offers, t.benId, offerOf(14, { partner: 1 }));
    const ref = (await store(t.ben)).jobs.offered[0]!.ref;
    t.fake.partners.set(1, 2);
    t.fake.asked.length = 0;
    expect(await retryOffer(t.ben.offers, ref)).toEqual({ ok: false, reason: "partner_retired" });
    expect(partnerReads(t.fake)).toEqual(partnerIdsToRead());
    expect(t.ben.port.sent).toHaveLength(1);
    t.fake.partners.set(1, 1);
    expect(await retryOffer(t.ben.offers, ref)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.ben.port.sent).toHaveLength(2);
  });

  it("a message that did not go stops the offer; trying again sends the words, then the offer", async () => {
    const t = await connected();
    t.letters.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    expect(await sendOffer(t.ben.offers, t.benId, offerOf(14))).toMatchObject({ ok: true, stage: "message", outcome: { kind: "not_sent", problem: "declined" } });
    expect(t.ben.port.sent).toEqual([]);
    const s = await store(t.ben);
    expect(s.sends.offers[0]).toMatchObject({ stage: "message", status: "failed", problem: "declined", lastTry: null, mayHaveLanded: false });
    const nonce = s.jobs.offered[0]!.nonce;
    expect(await retryOffer(t.ben.offers, s.jobs.offered[0]!.ref)).toMatchObject({ ok: true, stage: "offer", outcome: { kind: "on_chain" } });
    expect(t.ben.words.sent).toHaveLength(1);
    expect(t.ben.port.sent).toHaveLength(1);
    expect(t.ben.port.sent[0]!.inputs[1]).toBe(fieldOf(fromBase64Url(nonce)!));
    expect(await offerWords(t.ben, t.benId)).toHaveLength(1);
  });

  it("the other side opens, sealed, the very terms bytes whose hash the offer carries; nothing of them goes plain", async () => {
    const t = await connected();
    // A long letter goes as pages, each its own approval, and the offer still goes after all of them.
    const job = decodeTerms(termsFor(1, 60));
    if (!job.ok) throw new Error(job.reason);
    const long = encodeTerms({ ...job.value, letter: `L${Array.from(randomBytes(12_000), (b) => "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ."[b % 64]).join("")}L` });
    if (!long.ok) throw new Error(long.reason);
    const sent: Uint8Array[] = [termsFor(1, 61), termsFor(2, 62), long.value];
    for (const [i, terms] of sent.entries()) {
      const before = t.ben.words.sent.length;
      const r = await sendOffer(t.ben.offers, t.benId, { days: 14, kind: i === 1 ? 2 : 1, partner: i === 1 ? 1 : 0, terms });
      expect(r).toMatchObject({ ok: true, stage: "offer", outcome: { kind: "on_chain" } });
      expect(t.ben.port.sent.at(-1)!.inputs[5]).toBe(`${termsHash(terms)}field`);
      // Neither the salt nor the title is in the clear in what the letters program is given.
      const given = JSON.stringify(t.ben.words.sent.slice(before).map((c) => c.inputs));
      expect(given).not.toContain(Buffer.from(terms.slice(2, 34)).toString("hex"));
      expect(given).not.toMatch(/carpenter|Kitchen/i);
      expect(t.ben.words.sent.length - before).toBe(i === 2 ? 2 : 1);
    }
    expect((await refresh(t.ana.deps)).ok).toBe(true);
    const b = await loadBook(t.ana.session);
    if (!b.ok) throw new Error();
    const read = (b.book.conversations.get(t.anaId)?.messages ?? []).flatMap((m) => (!m.mine && m.message.kind === "offer" ? [offerTerms(m.message as Message<"offer">)] : []));
    expect(read.map((r) => (r.ok ? Buffer.from(r.value.bytes).toString("hex") : r.reason))).toEqual(sent.map((s) => Buffer.from(s).toString("hex")));

    // Kind 3: the business on the other side opens the same bytes.
    const two = await businesses();
    const terms3 = termsFor(3, 63);
    expect(await sendOffer(two.ben.offers, two.benId, { days: 1, kind: 3, partner: 0, terms: terms3 })).toMatchObject({ ok: true, stage: "offer" });
    expect(two.ben.port.sent[0]!.inputs[5]).toBe(`${termsHash(terms3)}field`);
    expect((await refresh(two.cedar.deps)).ok).toBe(true);
    const c = await loadBook(two.cedar.session);
    if (!c.ok) throw new Error();
    const theirs = [...c.book.conversations.values()].flatMap((x) => x.messages).flatMap((m) => (!m.mine && m.message.kind === "offer" ? [offerTerms(m.message as Message<"offer">)] : []));
    expect(theirs.map((r) => (r.ok ? Buffer.from(r.value.bytes).toString("hex") : r.reason))).toEqual([Buffer.from(terms3).toString("hex")]);
  }, 60_000);

  it("uses the kind of account the other side's hello carried and reads none on chain (HANDOFF.md, part 2, step 3)", async () => {
    const t = await connected();
    t.fake.asked.length = 0;
    expect((await sendOffer(t.ben.offers, t.benId, offerOf(14))).ok).toBe(true);
    const kindReads = (address: string) => t.fake.asked.filter((p) => p.includes("/mapping/account_kind/") && p.endsWith(address));
    expect(kindReads(ADDRESS_A)).toEqual([]);
    // The business's own kind is still read, as before every offer: the read path is the one watched.
    expect(kindReads(ADDRESS_B).length).toBeGreaterThan(0);
  });

  it("reads the other side's kind on chain only when none is kept, and refuses when it cannot be told; each beside its twin", async () => {
    const fake = fakeReviews();
    const chain = { explorer: fake.explorer };
    fake.setName(ADDRESS_A, "ana-k", "person");
    fake.setName(ADDRESS_C, "cedar-roofing", "business");
    const reads = () => fake.asked.filter((p) => p.includes("/mapping/account_kind/"));
    // Kept: no read at all, whatever the chain says.
    expect(await theirKind(chain, "business", ADDRESS_A)).toEqual({ ok: true, kind: "business" });
    expect(reads()).toEqual([]);
    // None kept: read, and the chain's answer is the kind.
    expect(await theirKind(chain, null, ADDRESS_A)).toEqual({ ok: true, kind: "person" });
    expect(await theirKind(chain, null, ADDRESS_C)).toEqual({ ok: true, kind: "business" });
    expect(reads()).toHaveLength(2);
    // An account with no kind on chain, and a kind that cannot be read.
    fake.setName(ADDRESS_A, null, null);
    expect(await theirKind(chain, null, ADDRESS_A)).toEqual({ ok: false, reason: "kind_unknown" });
    fake.failing.add("mapping/account_kind");
    expect(await theirKind(chain, null, ADDRESS_C)).toEqual({ ok: false, reason: "chain_unreadable" });
  });

  it("giving up an offer whose words wait gives the words up too: they never go without the offer", async () => {
    const t = await connected();
    t.letters.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    await sendOffer(t.ben.offers, t.benId, offerOf(14));
    const s = await store(t.ben);
    const message = s.sends.offers[0]!.message;
    expect(await giveUpOffer(t.ben.offers, s.jobs.offered[0]!.ref)).toEqual({ ok: true, result: "removed" });
    const b = await loadBook(t.ben.session);
    if (!b.ok) throw new Error();
    expect(b.book.outbox.entries.filter((e) => e.id === message && e.status !== "given_up")).toEqual([]);
    expect((await store(t.ben)).jobs.offered).toEqual([]);
    expect([t.ben.words.sent, t.ben.port.sent]).toEqual([[], []]);
  });
});

describe("refused before signing", () => {
  it("an offer whose business account's current key is not the conversation's", async () => {
    const t = await offered();
    t.fake.setName(ADDRESS_B, "another-name", "business");
    const found = await findOffers(t.ana.offers);
    expect(found.ok && found.offers.map((o) => o.state)).toEqual(["not_this_business"]);
    const id = found.ok ? found.offers[0]!.offerId : "";
    expect(await acceptOffer(t.ana.offers, id)).toEqual({ ok: false, reason: "not_this_business" });
    // The account released its name and holds none.
    t.fake.setName(ADDRESS_B, null, "business");
    expect(await acceptOffer(t.ana.offers, id)).toEqual({ ok: false, reason: "not_this_business" });
    expect(t.ana.port.sent).toEqual([]);
  });

  it("an offer from an account that is not the conversation's, even with an about that checks", async () => {
    const t = await connected();
    // Another account makes an offer whose about checks against the conversation's pair key.
    const b = await loadBook(t.ana.session);
    if (!b.ok) throw new Error();
    const key = pairKeyOf(b.book.keys, b.book.conversations.get(t.anaId)!)!;
    const about = await aboutFor(key, randomBytes(16));
    t.fake.setName(ADDRESS_C, "ben-works", "business");
    const fields = (await import("@kalux/chain")).offerInputs({ business: ADDRESS_C, to: ADDRESS_A, nonce: randomBytes(31), acceptBy: acceptByFor(t.fake.height, 14)!, about, kind: 1, terms: termsHashOf(1, termsFor(1))!, partner: 0 });
    if (!fields.ok) throw new Error();
    t.fake.run(ADDRESS_C, fields.value);
    const found = await findOffers(t.ana.offers);
    expect(found.ok && found.offers.map((o) => o.state)).toEqual(["not_this_business"]);
    expect(await acceptOffer(t.ana.offers, found.ok ? found.offers[0]!.offerId : "")).toEqual({ ok: false, reason: "not_this_business" });
    expect(t.ana.port.sent).toEqual([]);
  });

  it("an offer from a person's account", async () => {
    const t = await offered();
    t.fake.setName(ADDRESS_B, "ben-works", "person");
    const found = await findOffers(t.ana.offers);
    expect(found.ok && found.offers.map((o) => o.state)).toEqual(["person_account"]);
    expect(await acceptOffer(t.ana.offers, found.ok ? found.offers[0]!.offerId : "")).toEqual({ ok: false, reason: "person_account" });
    expect(t.ana.port.sent).toEqual([]);
    // A person's account cannot send one: not in the vault, and not on chain.
    const sam = await connected();
    expect(await sendOffer({ ...sam.ben.offers, me: { ...sam.ben.offers.me, kind: "person" } }, sam.benId, offerOf(14))).toEqual({ ok: false, reason: "not_a_business" });
    sam.fake.setName(ADDRESS_B, "ben-works", "person");
    expect(await sendOffer(sam.ben.offers, sam.benId, offerOf(14))).toEqual({ ok: false, reason: "person_account" });
    expect(sam.ben.port.sent).toEqual([]);
  });

  it("an offer whose accept_by has passed, or is too close", async () => {
    const t = await offered(7);
    const acceptBy = (await store(t.ben)).jobs.offered[0]!.acceptBy;
    for (const h of [acceptBy - 500, acceptBy - ACCEPT_WINDOW_BLOCKS, acceptBy, acceptBy + 1, acceptBy + 50_000]) {
      t.fake.height = h;
      const found = await findOffers(t.ana.offers);
      expect(found.ok && found.offers.map((o) => o.state)).toEqual(["past_accept_by"]);
      expect(await acceptOffer(t.ana.offers, found.ok ? found.offers[0]!.offerId : "")).toEqual({ ok: false, reason: "past_accept_by" });
    }
    expect(t.ana.port.sent).toEqual([]);
    t.fake.height = acceptBy - ACCEPT_WINDOW_BLOCKS - 1;
    const found = await findOffers(t.ana.offers);
    expect(found.ok && found.offers.map((o) => o.state)).toEqual(["open"]);
  });

  it("never names the offer's deadline: valid_until is always the height read plus the window, below the deadline", async () => {
    const t = await offered(7);
    const acceptBy = (await store(t.ben)).jobs.offered[0]!.acceptBy;
    t.fake.height = acceptBy - 1_300;
    const found = await findOffers(t.ana.offers);
    expect(found.ok && found.offers.map((o) => o.state)).toEqual(["open"]);
    expect(await acceptOffer(t.ana.offers, found.ok ? found.offers[0]!.offerId : "")).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    const call = t.ana.port.sent.at(-1)!;
    expect(call.function).toBe(ACCEPT_FN);
    expect(u32At(call, 3)).toBe(acceptBy - 1_300 + ACCEPT_WINDOW_BLOCKS);
    expect(u32At(call, 3)).toBe(acceptBy - 100);
    expect(u32At(call, 3) % JOB_DAY_BLOCKS).not.toBe(0);
  });

  it("a business does not send an offer again once it could no longer be accepted", async () => {
    const t = await connected();
    t.ben.port.ends.push({ outcome: { kind: "not_sent", problem: "declined", detail: "declined" }, lands: false });
    expect(await sendOffer(t.ben.offers, t.benId, offerOf(7))).toMatchObject({ ok: true, outcome: { kind: "not_sent" } });
    const offered0 = (await store(t.ben)).jobs.offered[0]!;
    t.fake.height = offered0.acceptBy - 500;
    expect(await retryOffer(t.ben.offers, offered0.ref)).toEqual({ ok: false, reason: "past_accept_by" });
    expect(t.ben.port.sent.filter((c) => c.function === OFFER_FN)).toHaveLength(1);
  });

  it("an offer with no conversation: ignored as junk, and none can be sent outside one", async () => {
    const t = await connected();
    t.fake.setName(ADDRESS_C, "cedar-roofing", "business");
    const call = (await import("@kalux/chain")).offerInputs({ business: ADDRESS_C, to: ADDRESS_A, nonce: randomBytes(31), acceptBy: acceptByFor(t.fake.height, 14)!, about: randomBytes(32), kind: 1, terms: termsHashOf(1, termsFor(1))!, partner: 0 });
    if (!call.ok) throw new Error();
    t.fake.run(ADDRESS_C, call.value);
    const found = await findOffers(t.ana.offers);
    expect(found).toMatchObject({ ok: true, offers: [], ignored: 1 });
    expect(await acceptOffer(t.ana.offers, "12345")).toEqual({ ok: false, reason: "no_offer" });
    expect(t.ana.port.sent).toEqual([]);
    // The business: no conversation, or one that is not connected.
    expect(await sendOffer(t.ben.offers, "0".repeat(32), offerOf(14))).toEqual({ ok: false, reason: "no_conversation" });
    const other = await startConversation(t.ben.deps, "cedar-roofing");
    expect(other.ok).toBe(true);
    expect(await sendOffer(t.ben.offers, other.ok ? other.id : "", offerOf(14))).toEqual({ ok: false, reason: "not_connected" });
    expect(t.ben.port.sent).toEqual([]);
  });

  it("the business: a name it no longer holds, a fee setting that is not 0, programs not live", async () => {
    const t = await connected();
    t.fake.setName(ADDRESS_B, "other-name", "business");
    expect(await sendOffer(t.ben.offers, t.benId, offerOf(14))).toEqual({ ok: false, reason: "name_not_held" });
    t.fake.setName(ADDRESS_B, "ben-works", "business");
    t.fake.offerFee = 5n;
    expect(await sendOffer(t.ben.offers, t.benId, offerOf(14))).toEqual({ ok: false, reason: "offers_closed" });
    t.fake.offerFee = 0n;
    const none = { ...t.ben.offers, chain: { explorer: t.fake.explorer, table: buildProgramTable("testnet", {}) } };
    expect(await sendOffer(none, t.benId, offerOf(14))).toEqual({ ok: false, reason: "not_live" });
    expect(await findOffers({ ...t.ana.offers, chain: none.chain })).toEqual({ ok: false, reason: "not_live" });
    expect(t.ben.port.sent).toEqual([]);
    expect((await store(t.ben)).jobs.offered).toEqual([]);
  });

  it("an offer whose accept_by is not a whole day: refused as not made by this app, and nothing kept is damaged", async () => {
    const t = await connected();
    const b = await loadBook(t.ana.session);
    if (!b.ok) throw new Error();
    const key = pairKeyOf(b.book.keys, b.book.conversations.get(t.anaId)!)!;
    const about = await aboutFor(key, randomBytes(16));
    // The conversation's own business, one block off a whole day: the program takes any height.
    const call = (await import("@kalux/chain")).offerInputs({ business: ADDRESS_B, to: ADDRESS_A, nonce: randomBytes(31), acceptBy: acceptByFor(t.fake.height, 14)! - 1, about, kind: 1, terms: termsHashOf(1, termsFor(1))!, partner: 0 });
    if (!call.ok) throw new Error();
    // Its words, as the business's app sends them first, so the checks before the deadline pass (part 5, check 6).
    const body = offerBody(null, termsFor(1));
    if (!body.ok) throw new Error();
    expect((await sendMessage(t.ben.deps, t.benId, "offer", body.value)).ok).toBe(true);
    expect(t.fake.run(ADDRESS_B, call.value)).toBe("accepted");
    const found = await findOffers(t.ana.offers);
    expect(found.ok && found.offers.map((o) => o.state)).toEqual(["bad_offer"]);
    const id = found.ok ? found.offers[0]!.offerId : "";
    expect(await acceptOffer(t.ana.offers, id)).toEqual({ ok: false, reason: "bad_offer" });
    expect(t.ana.port.sent).toEqual([]);
    // What the account keeps still reads, and an honest offer after it is found and accepted.
    expect(await loadStore(t.ana.session)).not.toBeNull();
    expect((await sendOffer(t.ben.offers, t.benId, offerOf(14))).ok).toBe(true);
    const again = await findOffers(t.ana.offers);
    if (!again.ok) throw new Error(again.reason);
    expect(again.offers.map((o) => o.state).sort()).toEqual(["bad_offer", "open"]);
    const open = again.offers.find((o) => o.state === "open")!;
    expect(await acceptOffer(t.ana.offers, open.offerId)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect((await store(t.ana)).jobs.received).toHaveLength(1);
  });
});

describe("what is kept is checked before it is written", () => {
  it("a change whose result would not read back is refused as damaged, and nothing is written", async () => {
    const t = await connected();
    const writes: string[] = [];
    const session: OffersDeps["session"] = {
      transaction: (fn) =>
        t.ana.session.transaction((tx) =>
          fn(
            new Proxy(tx, {
              get(target, prop, receiver) {
                if (prop === "write") return (name: string, value: unknown) => (writes.push(name), target.write(name, value));
                return Reflect.get(target, prop, receiver);
              },
            }),
          ),
        ),
    };
    // An acceptance entry with a deadline that is not a whole day cannot be kept: the vault is left as it was.
    const r = await change(session, clock, (s: Store) => ({ store: { ...s, sends: { ...s.sends, accepts: [{ offerId: "5", conversationId: t.anaId, from: ADDRESS_B, about: "A".repeat(43), acceptBy: 28_801, copy: "1group", slip: null, onward: ADDRESS_A, kind: 1, partner: 0, terms: toBase64Url(termsFor(1)), status: "asking", problem: null, mayHaveLanded: false, lastTry: null, landBy: null, txIds: [] }] } }, value: null }));
    expect(r).toEqual({ ok: false, reason: "damaged" });
    expect(writes).toEqual([]);
    expect(await loadStore(t.ana.session)).not.toBeNull();
  });
});

describe("an acceptance the chain refuses", () => {
  it("ends not sent, rejected: the offer can no longer be accepted", async () => {
    const t = await offered(7);
    const found = await findOffers(t.ana.offers);
    if (!found.ok) throw new Error();
    // The deadline passes while Shield proves.
    t.ana.port.before = () => {
      t.fake.height = found.offers[0]!.acceptBy + 1;
    };
    const r = await acceptOffer(t.ana.offers, found.offers[0]!.offerId);
    expect(r).toMatchObject({ ok: true, outcome: { kind: "not_sent", problem: "rejected" } });
    const s = await store(t.ana);
    expect(s.jobs.received).toEqual([]);
    expect(s.sends.accepts[0]).toMatchObject({ status: "failed", problem: "rejected", mayHaveLanded: false });
    // It cannot be tried again, and giving it up forgets it.
    expect(await acceptOffer(t.ana.offers, found.offers[0]!.offerId)).toEqual({ ok: false, reason: "past_accept_by" });
    expect(await giveUpAccept(t.ana.offers, found.offers[0]!.offerId)).toEqual({ ok: true, result: "removed" });
  });
});

describe("try again and give up", () => {
  it("an offer whose answer was lost but landed is finished without a second send", async () => {
    const t = await connected();
    t.ben.port.ends.push({ outcome: { kind: "maybe", detail: "timeout", transactionId: "set" }, lands: true });
    const r = await sendOffer(t.ben.offers, t.benId, offerOf(14));
    expect(r).toMatchObject({ ok: true, outcome: { kind: "maybe" } });
    const s = await store(t.ben);
    expect(s.sends.offers[0]).toMatchObject({ status: "failed", problem: "uncertain", mayHaveLanded: true });
    expect(s.sends.offers[0]!.txIds).toHaveLength(1);
    const again = await retryOffer(t.ben.offers, s.jobs.offered[0]!.ref);
    expect(again).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.ben.port.sent).toHaveLength(1);
    expect((await store(t.ben)).sends.offers).toEqual([]);
    expect(await notes(t.ben, t.benId)).toEqual([NOTE_OFFER_SENT(14)]);
  });

  it("an offer that did not land is sent again with the same nonce, once its try is over", async () => {
    const t = await connected();
    t.ben.port.ends.push({ outcome: { kind: "maybe", detail: "timeout", transactionId: null }, lands: false });
    await sendOffer(t.ben.offers, t.benId, offerOf(14));
    const ref = (await store(t.ben)).jobs.offered[0]!.ref;
    expect(await retryOffer(t.ben.offers, ref)).toEqual({ ok: false, reason: "still_pending" });
    clock += RESEND_WAIT_MS;
    expect(await retryOffer(t.ben.offers, ref)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.ben.port.sent).toHaveLength(2);
    expect(t.ben.port.sent[1]!.inputs).toEqual(t.ben.port.sent[0]!.inputs);
  });

  it("an offer sent twice is one offer to the customer, and accepted once", async () => {
    const t = await connected();
    t.ben.port.ends.push({ outcome: { kind: "maybe", detail: "timeout", transactionId: null }, lands: true });
    await sendOffer(t.ben.offers, t.benId, offerOf(14));
    // The business cannot see the first copy (its records do not read), and sends again after the wait.
    t.ben.port.recordsFail = true;
    const ref = (await store(t.ben)).jobs.offered[0]!.ref;
    expect(await retryOffer(t.ben.offers, ref)).toEqual({ ok: false, reason: "records_unreadable" });
    t.ben.port.recordsFail = false;
    t.fake.held.splice(t.fake.held.findIndex((h) => h.recordName === "OfferCopy"), 1);
    clock += RESEND_WAIT_MS;
    expect(await retryOffer(t.ben.offers, ref)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.fake.held.filter((h) => h.recordName === "JobOffer")).toHaveLength(2);
    const found = await findOffers(t.ana.offers);
    expect(found.ok && found.offers.map((o) => o.state)).toEqual(["open"]);
    expect((await acceptOffer(t.ana.offers, found.ok ? found.offers[0]!.offerId : "")).ok).toBe(true);
    const after = await findOffers(t.ana.offers);
    // The copy left is a second copy of an offer accepted (part 5): never open, never accepted, nothing signed for it.
    expect(after.ok && after.offers.map((o) => o.state)).toEqual(["second_copy"]);
    expect(await acceptOffer(t.ana.offers, after.ok ? after.offers[0]!.offerId : "")).toEqual({ ok: false, reason: "second_copy" });
    expect(t.ana.port.sent).toHaveLength(1);
  });

  it("giving up: an offer surely not sent is forgotten with its nonce; one that may land is kept, never sent again", async () => {
    const t = await connected();
    t.ben.port.ends.push({ outcome: { kind: "not_sent", problem: "declined", detail: "declined" }, lands: false });
    await sendOffer(t.ben.offers, t.benId, offerOf(14));
    const ref = (await store(t.ben)).jobs.offered[0]!.ref;
    expect(await giveUpOffer(t.ben.offers, ref)).toEqual({ ok: true, result: "removed" });
    expect((await store(t.ben)).jobs.offered).toEqual([]);

    t.ben.port.ends.push({ outcome: { kind: "maybe", detail: "timeout", transactionId: null }, lands: false });
    await sendOffer(t.ben.offers, t.benId, offerOf(7));
    const ref2 = (await store(t.ben)).jobs.offered[0]!.ref;
    clock += RESEND_WAIT_MS;
    expect(await giveUpOffer(t.ben.offers, ref2)).toEqual({ ok: true, result: "given_up" });
    expect(await retryOffer(t.ben.offers, ref2)).toEqual({ ok: false, reason: "given_up" });
    // Once its deadline is well behind the chain it is forgotten.
    t.fake.height = (await store(t.ben)).jobs.offered[0]!.acceptBy + 1_000;
    expect(await checkOffersSent(t.ben.offers)).toEqual({ ok: true, landed: 0, accepted: 0, twice: [] });
    expect((await store(t.ben)).jobs.offered).toEqual([]);
    expect(t.ben.port.sent).toHaveLength(2);
  });

  it("an acceptance whose answer was lost but landed is kept from its ticket", async () => {
    const t = await offered();
    const found = await findOffers(t.ana.offers);
    if (!found.ok) throw new Error();
    t.ana.port.ends.push({ outcome: { kind: "maybe", detail: "timeout", transactionId: "set" }, lands: true });
    const r = await acceptOffer(t.ana.offers, found.offers[0]!.offerId);
    expect(r).toMatchObject({ ok: true, outcome: { kind: "maybe" } });
    // The next look reads the ticket and keeps the job.
    const again = await findOffers(t.ana.offers);
    expect(again.ok && again.offers).toEqual([]);
    const s = await store(t.ana);
    expect(s.sends.accepts).toEqual([]);
    expect(s.jobs.received).toHaveLength(1);
    expect(t.ana.port.sent).toHaveLength(1);
  });
});

describe("an acceptance on chain whose ticket Shield does not list yet", () => {
  for (const [label, end] of [
    ["the explorer reads its try as accepted", { outcome: { kind: "maybe", detail: "timeout", transactionId: "set" }, lands: true }],
    ["Shield said it is on chain", { outcome: { kind: "on_chain" }, lands: true }],
  ] as const) {
    it(`is never signed again (${label})`, async () => {
      const t = await offered();
      const found = await findOffers(t.ana.offers);
      if (!found.ok) throw new Error();
      const id = found.offers[0]!.offerId;
      // Shield's list stays as it was before the acceptance: the JobOffer unspent, no ticket.
      const lagged = t.fake.listed(ADDRESS_A);
      const live = t.ana.port.records;
      t.ana.port.records = async () => ({ ok: true as const, records: lagged });
      t.ana.port.ends.push(end as never);
      const first = await acceptOffer(t.ana.offers, id);
      expect(first.ok).toBe(true);
      expect(t.ana.port.sent).toHaveLength(1);
      clock += RESEND_WAIT_MS;
      const again = await acceptOffer(t.ana.offers, id);
      expect(again).toEqual({ ok: true, offerId: id, outcome: { kind: "on_chain" } });
      expect(t.ana.port.sent).toHaveLength(1);
      expect((await store(t.ana)).sends.accepts[0]).toMatchObject({ status: "landed", mayHaveLanded: true });
      const look = await findOffers(t.ana.offers);
      expect(look.ok && look.offers.map((o) => o.state)).toEqual(["accepting"]);
      expect(await giveUpAccept(t.ana.offers, id)).toEqual({ ok: false, reason: "already_accepted" });
      // Once the list is up to date, the job is kept.
      t.ana.port.records = live;
      const caught = await findOffers(t.ana.offers);
      expect(caught.ok && caught.offers).toEqual([]);
      const s = await store(t.ana);
      expect(s.sends.accepts).toEqual([]);
      expect(s.jobs.received).toHaveLength(1);
      expect(t.ana.port.sent).toHaveLength(1);
    });
  }
});

describe("an acceptance that surely never reached the chain", () => {
  for (const problem of ["declined", "not_allowed", "refused", "wallet_failed"] as const) {
    it(`shows the offer open again, with its Accept button (${problem})`, async () => {
      const t = await offered();
      const found = await findOffers(t.ana.offers);
      if (!found.ok) throw new Error();
      const id = found.offers[0]!.offerId;
      t.ana.port.ends.push({ outcome: { kind: "not_sent", problem, detail: problem }, lands: false });
      expect(await acceptOffer(t.ana.offers, id)).toMatchObject({ ok: true, outcome: { kind: "not_sent", problem } });
      expect((await store(t.ana)).sends.accepts[0]).toMatchObject({ status: "failed", problem, mayHaveLanded: false, lastTry: null });
      const look = await findOffers(t.ana.offers);
      expect(look.ok && look.offers.map((o) => o.state)).toEqual(["open"]);
      // The checks still run on it: a sender that no longer holds the name is refused.
      t.fake.setName(ADDRESS_B, "another-name", "business");
      const refused = await findOffers(t.ana.offers);
      expect(refused.ok && refused.offers.map((o) => o.state)).toEqual(["not_this_business"]);
      t.fake.setName(ADDRESS_B, "ben-works", "business");
      expect(await acceptOffer(t.ana.offers, id)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
      expect(t.ana.port.sent).toHaveLength(2);
      expect((await store(t.ana)).jobs.received).toHaveLength(1);
    });
  }
});

describe("through the wallet's real write path and fake Shield", () => {
  it("sends offer and accept with a private fee after the edition check, spending the customer's record", async () => {
    const t = await connected();
    const ex = t.fake.explorer;
    const program = idOf(REVIEWS_PROGRAM);
    const CLOCK = { now: () => Date.now(), sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, Math.min(ms, 20))) };
    t.fake.txs.set(transactionId(91), "accepted");
    t.fake.txs.set(transactionId(92), "accepted");

    const benShield = createFakeShield({ address: ADDRESS_B, connect: ["approve"], execute: [{ value: { transactionId: transactionId(91) } }] });
    await benShield.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, [program]);
    const benPort = reviewsPort({ write: (r) => sendWrite({ port: benShield, explorer: ex, clock: CLOCK }, r), records: () => readRecords(benShield, ex.network, REVIEWS_PROGRAM) });
    const sent = await sendOffer({ ...t.ben.offers, port: benPort }, t.benId, offerOf(14));
    expect(sent).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(benShield.calls.execute).toHaveLength(1);
    expect(benShield.calls.execute[0]).toMatchObject({ program, function: OFFER_FN, privateFee: true });
    expect(t.fake.asked).toContain(`program/${program}/latest_edition`);

    // What the offer makes, handed to each side's Shield.
    expect(t.fake.run(ADDRESS_B, { function: OFFER_FN, inputs: benShield.calls.execute[0]!.inputs as string[] })).toBe("accepted");
    const anaShield = createFakeShield({ address: ADDRESS_A, connect: ["approve"], execute: [{ value: { transactionId: transactionId(92) } }] });
    await anaShield.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, [program]);
    for (const h of t.fake.held.filter((r) => r.owner === ADDRESS_A)) anaShield.hold({ program, recordName: h.recordName, plaintext: h.plaintext, owner: h.owner });
    const anaPort = reviewsPort({ write: (r) => sendWrite({ port: anaShield, explorer: ex, clock: CLOCK }, r), records: () => readRecords(anaShield, ex.network, REVIEWS_PROGRAM) });
    const found = await findOffers({ ...t.ana.offers, port: anaPort });
    if (!found.ok) throw new Error(found.reason);
    expect(found.offers.map((o) => o.state)).toEqual(["open"]);
    const accepted = await acceptOffer({ ...t.ana.offers, port: anaPort }, found.offers[0]!.offerId);
    expect(accepted).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(anaShield.calls.execute).toHaveLength(1);
    expect(anaShield.calls.execute[0]).toMatchObject({ program, function: ACCEPT_FN, privateFee: true });
    expect(anaShield.held().filter((r) => r.recordName === "JobOffer").map((r) => r.spent)).toEqual([true]);
  });

  it("pins the program text the explorer gives", () => {
    expect(createHash("sha256").update(reviewsText()).digest("hex")).toBe(PIN.sha256);
  });
});

it("the fake's records read back through chain's decoders", async () => {
  const said: [string, string][] = [["kind", "1u8"], ["terms", "7field"], ["partner", "0u16"], ["ext", "0field"]];
  const text = plaintext([["owner", ADDRESS_A], ["business", ADDRESS_B], ["offer_id", "5field"], ["accept_by", "28800u32"], ["about", "[1field, 2field]"], ...said]);
  const { decodeJobOfferRecord } = await import("@kalux/chain");
  expect(decodeJobOfferRecord(text).ok).toBe(true);
  // The twin: the record of the program before the hand-off, with no kind, terms, partner or ext, is not one.
  expect(decodeJobOfferRecord(plaintext([["owner", ADDRESS_A], ["business", ADDRESS_B], ["offer_id", "5field"], ["accept_by", "28800u32"], ["about", "[1field, 2field]"]]))).toEqual({ ok: false, reason: "wrong_members" });
  // Every record the fake makes for one offer and its acceptance reads back.
  const t = await connected();
  expect((await sendOffer(t.ben.offers, t.benId, offerOf(14))).ok).toBe(true);
  const found = await findOffers(t.ana.offers);
  if (!found.ok) throw new Error(found.reason);
  expect((await acceptOffer(t.ana.offers, found.offers[0]!.offerId)).ok).toBe(true);
  const chain = await import("@kalux/chain");
  const decoders: Record<string, (raw: unknown) => { ok: boolean }> = {
    JobOffer: chain.decodeJobOfferRecord,
    OfferCopy: chain.decodeOfferCopyRecord,
    ReviewTicket: chain.decodeReviewTicketRecord,
    JobAccepted: chain.decodeJobAcceptedRecord,
    Accepted: chain.decodeAcceptedRecord,
  };
  expect(t.fake.held.map((r) => r.recordName).sort()).toEqual(["Accepted", "JobAccepted", "JobOffer", "OfferCopy", "ReviewTicket"]);
  for (const r of t.fake.held) expect([r.recordName, decoders[r.recordName]!(r.plaintext).ok]).toEqual([r.recordName, true]);
  expect(nameKey("ben-works").ok).toBe(true);
});
