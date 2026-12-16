// Writing, revising and withdrawing a review, the business's reply, retry and give up, and what a
// profile reads, over a fake chain: two accounts connected in messages, the reviews and names
// programs in chain's table for these tests only (their deployments are replaced, as the offers
// test does; the real table lists nothing), a fake reviews program behind the port, and one run
// through the wallet's real write path and fake Shield.

import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { REVIEWS_PROGRAM, REVIEW_WINDOW, nameKey } from "@kalux/chain";
import { type AccountKind, readCollection } from "@kalux/core";
import { MemoryStore, type VaultSession, createAccount, exportAccount, importAccount, vaultContext } from "@kalux/vault";
import { createFakeShield, readRecords, sendWrite } from "@kalux/wallet";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault } from "../account/test_support";
import { transactionId } from "../directory/test_support";
import { type Deps, loadBook, refresh, sayHello, startConversation } from "../messages/service";
import { ADDRESS_C, type FakeChain, fakeChain, me, namesTable, randomBytes } from "../messages/test_support";
import { reviewsPort } from "./port";
import { REVIEWS_PAGE_SIZE, readAccountReviews, readProfileReviews, summarize } from "./profile";
import { REVIEW_SENDS_COLLECTION, parseReviewSends } from "./review_sends";
import { ACCEPT_WINDOW_BLOCKS, type OffersDeps, RESEND_WAIT_MS, type SendDeps, acceptOffer, findOffers, loadStore, sendOffer } from "./service";
import { CLEARED_TEXT, type FakeReviews, REPLY_FN, REVIEW_FN, REVISE_FN, WITHDRAW_FN, fakeReviews, idOf, namesText, offerOf, reviewsText } from "./test_support";
import { REVIEWS_COLLECTION, checkReviews, giveUpReply, giveUpReview, loadReviewStore, replyToReview, retryReply, retryReview, reviseReview, withdrawReview, writeReview } from "./writing";

const PIN = vi.hoisted(() => ({ edition: 0, sha256: "ca48b8924f18e4afe20ab5d1aff3edda7f3d111d7795683007ba66dfbfd65026" }));
const NAMES_PIN = vi.hoisted(() => ({ edition: 0, sha256: "7095c8ac9def705edaff6f2f4a2b5a06acf419ab355970a1d4dc1eb54871e73c" }));
vi.mock("../../../packages/chain/src/deployments", async () => {
  const names = await vi.importActual<{ REVIEWS_PROGRAM: string; NAMES_PROGRAM: string }>("../../../packages/chain/src/program_names");
  return { DEPLOYMENTS: { testnet: { [names.REVIEWS_PROGRAM]: PIN, [names.NAMES_PROGRAM]: NAMES_PIN }, mainnet: {} } };
});

const NAMES = namesTable({ "ana-k": { address: ADDRESS_A, kind: "person" }, "ben-works": { address: ADDRESS_B, kind: "business" }, "cedar-roofing": { address: ADDRESS_C, kind: "business" } });

let clock = 1_900_000_000_000;
const tick = () => (clock += 1000);

type Party = { session: VaultSession; deps: Deps; offers: SendDeps; port: ReturnType<FakeReviews["port"]> };

async function party(letters: FakeChain, fake: FakeReviews, address: string, username: string, kind: AccountKind): Promise<Party> {
  const made = await createAccount(memoryVault(), { username, role: kind === "business" ? "business" : "worker", passphrase: PASSPHRASE });
  if (!made.ok) throw new Error(made.reason);
  const deps: Deps = { session: made.session, me: me(address, username, kind), letters: letters.port(address), lookup: NAMES, now: tick, random: randomBytes, refused: new Set() };
  const port = fake.port(address);
  const offers: SendDeps = { session: made.session, chain: { explorer: fake.explorer }, port, me: deps.me, now: () => clock, random: randomBytes, messages: deps };
  return { session: made.session, deps, offers, port };
}

/** Ana (a person) and Ben (a business) connected, Ben's offer accepted by Ana: Ana holds a ticket for one job. */
async function accepted() {
  const letters = fakeChain();
  const fake = fakeReviews();
  fake.setName(ADDRESS_A, "ana-k", "person");
  fake.setName(ADDRESS_B, "ben-works", "business");
  fake.setName(ADDRESS_C, "cedar-roofing", "business");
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
  const job = await anotherJob({ fake, ana, ben, benId });
  return { letters, fake, ana, ben, benId, job };
}

/** One more offer from Ben, accepted by Ana: the new job's id. */
async function anotherJob(t: { fake: FakeReviews; ana: Party; ben: Party; benId: string }): Promise<string> {
  expect(await sendOffer(t.ben.offers, t.benId as never, offerOf(14))).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
  const found = await findOffers(t.ana.offers);
  if (!found.ok) throw new Error(found.reason);
  const open = found.offers.find((o) => o.state === "open");
  if (!open) throw new Error("no open offer");
  expect(await acceptOffer(t.ana.offers, open.offerId)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
  const s = await loadReviewStore(t.ana.session);
  const jobs = s?.jobs.received.map((r) => r.job) ?? [];
  return jobs[jobs.length - 1]!;
}

const kept = async (p: Party) => {
  const s = await loadReviewStore(p.session);
  if (!s) throw new Error("damaged");
  return s;
};

const GOOD = { stars: 4, tags: ["on-time", "fair-price"], words: "Came on the day agreed and left the yard tidy." };

/** Letters and punctuation with no pattern, so deflate cannot shrink them below 992 bytes, and nothing reads as a personal detail. */
function noise(bytes: number): string {
  const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.,;!?'()";
  let out = "";
  let block = createHash("sha256").update("noise").digest();
  while (out.length < bytes) {
    for (const b of block) {
      out += chars[b % chars.length];
      if (out.length % 9 === 0) out += " ";
    }
    block = createHash("sha256").update(block).digest();
  }
  return out.slice(0, bytes).trim();
}

vi.setConfig({ testTimeout: 30_000 });

describe("writing a review", () => {
  it("is checked, kept in the vault before Shield is asked, sent with the ticket, and kept as on chain", async () => {
    const t = await accepted();
    let before: { written: unknown[]; sends: unknown } | null = null;
    t.ana.port.before = async () => {
      const s = await kept(t.ana);
      before = { written: [...s.reviews.written], sends: s.sends.authored };
    };
    const done = await writeReview(t.ana.offers, t.job, GOOD);
    expect(done).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    // In the vault before Shield was asked: the review, not yet on chain, and its entry asking.
    expect(before!.written).toEqual([expect.objectContaining({ job: t.job, business: ADDRESS_B, stars: 4, tags: 0b1001, words: GOOD.words, revision: 0, withdrawn: false, onChain: false })]);
    expect(before!.sends).toEqual([expect.objectContaining({ job: t.job, change: "write", status: "asking", prior: null })]);
    // The call spends the ticket, as the program's `review`.
    const call = t.ana.port.sent.at(-1)!;
    expect(call.function).toBe(REVIEW_FN);
    expect(call.inputs[0]).toMatchObject({ recordName: "ReviewTicket" });
    expect(call.inputs.slice(1, 3)).toEqual(["4u8", "9u8"]);
    // After: on chain, kept as on chain, no entry left.
    const s = await kept(t.ana);
    expect(s.reviews.written).toEqual([expect.objectContaining({ job: t.job, onChain: true })]);
    expect(s.sends.authored).toEqual([]);
    expect(t.fake.reviews.get(t.job)).toMatchObject({ business: ADDRESS_B, status: 1, stars: 4, tags: 9 });
    expect(t.fake.held.filter((h) => h.recordName === "ReviewTicket").map((h) => h.spent)).toEqual([true]);
  });

  it("one review per job: a second is refused before anything is sent, and another job gets its own", async () => {
    const t = await accepted();
    expect(await writeReview(t.ana.offers, t.job, GOOD)).toMatchObject({ ok: true });
    const sent = t.ana.port.sent.length;
    expect(await writeReview(t.ana.offers, t.job, { ...GOOD, stars: 1 })).toEqual({ ok: false, reason: "already_reviewed" });
    expect(t.ana.port.sent).toHaveLength(sent);
    const second = await anotherJob(t);
    expect(second).not.toBe(t.job);
    expect(await writeReview(t.ana.offers, second, { stars: 2 })).toMatchObject({ ok: true });
    expect(t.fake.index.get(ADDRESS_B)).toEqual([t.job, second]);
  });

  it("a review written from another device is found on chain and refused", async () => {
    const t = await accepted();
    t.fake.reviews.set(t.job, { business: ADDRESS_B, reviewedAt: 1, updatedAt: 1, revision: 0, status: 1, stars: 3, tags: 0, text: CLEARED_TEXT, reply: null });
    expect(await writeReview(t.ana.offers, t.job, GOOD)).toEqual({ ok: false, reason: "already_reviewed" });
    expect((await kept(t.ana)).reviews.written).toEqual([]);
  });

  it.each([
    ["no stars", { stars: 0 }],
    ["six stars", { stars: 6 }],
    ["a tag not in the list", { stars: 3, tags: ["fast"] }],
    ["a tag twice", { stars: 3, tags: ["tidy", "tidy"] }],
    ["an email address", { stars: 3, words: "Write to me at ana@example.com any time." }],
    ["a phone number", { stars: 3, words: "Call 503-555-0142 to ask." }],
    ["a street address", { stars: 3, words: "They worked at 1200 SW Main Street." }],
  ])("the words are checked by core's review rules first: %s is refused, nothing kept or sent", async (_, input) => {
    const t = await accepted();
    const done = await writeReview(t.ana.offers, t.job, input);
    expect(done).toMatchObject({ ok: false, reason: "bad_words" });
    expect((done as { problems?: unknown[] }).problems?.length).toBeGreaterThan(0);
    expect(t.ana.port.sent.filter((c) => c.function === REVIEW_FN)).toEqual([]);
    expect((await kept(t.ana)).reviews.written).toEqual([]);
  });

  it("words that pass the text rule but do not fit 992 bytes once packed are refused", async () => {
    const t = await accepted();
    const words = noise(1_450);
    expect(new TextEncoder().encode(words).length).toBeLessThanOrEqual(1_500);
    expect(await writeReview(t.ana.offers, t.job, { stars: 3, words })).toEqual({ ok: false, reason: "too_long" });
    expect((await kept(t.ana)).reviews.written).toEqual([]);
  });

  it("refuses a job this account did not accept, a business that is a person's account now, and a closed window", async () => {
    const t = await accepted();
    expect(await writeReview(t.ana.offers, "12345", GOOD)).toEqual({ ok: false, reason: "no_job" });
    t.fake.setName(ADDRESS_B, "ben-works", "person");
    expect(await writeReview(t.ana.offers, t.job, GOOD)).toEqual({ ok: false, reason: "person_account" });
    t.fake.setName(ADDRESS_B, "ben-works", "business");
    const acceptBy = (await kept(t.ana)).jobs.received[0]!.acceptBy;
    t.fake.height = acceptBy + REVIEW_WINDOW - 50;
    expect(await writeReview(t.ana.offers, t.job, GOOD)).toEqual({ ok: false, reason: "past_window" });
    expect(t.ana.port.sent.filter((c) => c.function === REVIEW_FN)).toEqual([]);
  });

  it("never names the end of the window: valid_until is always the height read plus the window, below it", async () => {
    const t = await accepted();
    const acceptBy = (await kept(t.ana)).jobs.received[0]!.acceptBy;
    const closes = acceptBy + REVIEW_WINDOW;
    for (const h of [closes - 500, closes - ACCEPT_WINDOW_BLOCKS]) {
      t.fake.height = h;
      expect(await writeReview(t.ana.offers, t.job, GOOD)).toEqual({ ok: false, reason: "past_window" });
    }
    expect(t.ana.port.sent.filter((c) => c.function === REVIEW_FN)).toEqual([]);
    t.fake.height = closes - 1_300;
    expect(await writeReview(t.ana.offers, t.job, GOOD)).toMatchObject({ ok: true });
    const call = t.ana.port.sent.at(-1)!;
    expect(call.function).toBe(REVIEW_FN);
    expect(call.inputs[4]).toBe(`${closes - 1_300 + ACCEPT_WINDOW_BLOCKS}u32`);
    expect(call.inputs[4]).not.toBe(`${closes}u32`);
  });

  it("is refused while the programs are not in the table", async () => {
    const t = await accepted();
    const absent = { ...t.ana.offers, chain: { explorer: t.fake.explorer, table: { ...(await import("@kalux/chain")).programTable("mainnet") } } };
    expect(await writeReview(absent, t.job, GOOD)).toEqual({ ok: false, reason: "not_live" });
  });
});

describe("revising and withdrawing", () => {
  it("revises once, with the review before it kept beside the change until it is on chain", async () => {
    const t = await accepted();
    await writeReview(t.ana.offers, t.job, GOOD);
    let during: unknown = null;
    t.ana.port.before = async () => {
      during = (await kept(t.ana)).sends.authored[0];
    };
    expect(await reviseReview(t.ana.offers, t.job, { stars: 5, tags: ["would-hire-again"], words: "They came back and fixed the gate." })).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(during).toMatchObject({ change: "revise", status: "asking", prior: { revision: 0, stars: 4, words: GOOD.words } });
    expect(t.ana.port.sent.at(-1)!.function).toBe(REVISE_FN);
    expect(t.ana.port.sent.at(-1)!.inputs[0]).toMatchObject({ recordName: "Authored" });
    expect((await kept(t.ana)).reviews.written[0]).toMatchObject({ revision: 1, stars: 5, onChain: true });
    expect(t.fake.reviews.get(t.job)).toMatchObject({ revision: 1, stars: 5 });
    expect(await reviseReview(t.ana.offers, t.job, { stars: 1 })).toEqual({ ok: false, reason: "already_revised" });
  });

  it("withdraws: the review and its reply are cleared on chain, and the vault keeps nothing of what it said", async () => {
    const t = await accepted();
    await writeReview(t.ana.offers, t.job, GOOD);
    expect(await replyToReview(t.ben.offers, t.job, "Thank you for the kind words.")).toMatchObject({ ok: true });
    expect(await withdrawReview(t.ana.offers, t.job)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.ana.port.sent.at(-1)!.function).toBe(WITHDRAW_FN);
    expect(t.fake.reviews.get(t.job)).toMatchObject({ status: 2, stars: 0, reply: { status: 2 } });
    expect((await kept(t.ana)).reviews.written[0]).toMatchObject({ withdrawn: true, stars: 0, tags: 0, words: "", onChain: true });
    expect(await withdrawReview(t.ana.offers, t.job)).toEqual({ ok: false, reason: "already_withdrawn" });
    expect(await reviseReview(t.ana.offers, t.job, GOOD)).toEqual({ ok: false, reason: "already_withdrawn" });
  });

  it("a review the admin removed can be neither revised nor withdrawn", async () => {
    const t = await accepted();
    await writeReview(t.ana.offers, t.job, GOOD);
    Object.assign(t.fake.reviews.get(t.job)!, { status: 3, stars: 0, tags: 0, text: CLEARED_TEXT });
    expect(await reviseReview(t.ana.offers, t.job, GOOD)).toEqual({ ok: false, reason: "removed" });
    expect(await withdrawReview(t.ana.offers, t.job)).toEqual({ ok: false, reason: "removed" });
  });
});

describe("the business's reply", () => {
  it("one reply per revision, with a private-fee call naming only the job and the words", async () => {
    const t = await accepted();
    await writeReview(t.ana.offers, t.job, GOOD);
    let before: unknown = null;
    t.ben.port.before = async () => {
      before = (await kept(t.ben)).reviews.replies;
    };
    expect(await replyToReview(t.ben.offers, t.job, "Thank you. We will be back in spring.")).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(before).toEqual([expect.objectContaining({ job: t.job, revision: 0, onChain: false })]);
    const call = t.ben.port.sent.at(-1)!;
    expect(call.function).toBe(REPLY_FN);
    expect(call.inputs[0]).toBe(`${t.job}field`);
    expect(call.inputs).toHaveLength(2);
    expect(await replyToReview(t.ben.offers, t.job, "Again.")).toEqual({ ok: false, reason: "already_replied" });
    // A revised review may be answered again.
    await reviseReview(t.ana.offers, t.job, { stars: 5 });
    expect(await replyToReview(t.ben.offers, t.job, "Glad it worked out.")).toMatchObject({ ok: true });
    expect((await kept(t.ben)).reviews.replies.map((r) => [r.revision, r.onChain])).toEqual([
      [0, true],
      [1, true],
    ]);
  });

  it("is refused: by another business, by a person's account, to no review, to a withdrawn one, and for words core refuses", async () => {
    const t = await accepted();
    expect(await replyToReview(t.ben.offers, t.job, "Thanks.")).toEqual({ ok: false, reason: "no_review" });
    await writeReview(t.ana.offers, t.job, GOOD);
    const cedar = { ...t.ben.offers, me: { address: ADDRESS_C, name: "cedar-roofing" as never, kind: "business" as const } };
    expect(await replyToReview(cedar, t.job, "Not ours.")).toEqual({ ok: false, reason: "not_yours" });
    expect(await replyToReview(t.ana.offers, t.job, "Me again.")).toEqual({ ok: false, reason: "not_a_business" });
    expect(await replyToReview(t.ben.offers, t.job, "")).toMatchObject({ ok: false, reason: "bad_words" });
    expect(await replyToReview(t.ben.offers, t.job, "Call us at 503-555-0142.")).toMatchObject({ ok: false, reason: "bad_words" });
    await withdrawReview(t.ana.offers, t.job);
    expect(await replyToReview(t.ben.offers, t.job, "Thanks.")).toEqual({ ok: false, reason: "not_shown" });
    expect(t.ben.port.sent.filter((c) => c.function === REPLY_FN)).toEqual([]);
  });
});

describe("when a send fails", () => {
  it("a review declined in Shield: kept with why; give up removes it, and it can be written again", async () => {
    const t = await accepted();
    t.ana.port.ends.push({ outcome: { kind: "not_sent", problem: "declined", detail: "declined" }, lands: false });
    expect(await writeReview(t.ana.offers, t.job, GOOD)).toMatchObject({ ok: true, outcome: { kind: "not_sent" } });
    expect((await kept(t.ana)).sends.authored[0]).toMatchObject({ status: "failed", problem: "declined", mayHaveLanded: false });
    expect(await giveUpReview(t.ana.offers, t.job)).toEqual({ ok: true, result: "removed" });
    expect((await kept(t.ana)).reviews.written).toEqual([]);
    expect(await writeReview(t.ana.offers, t.job, GOOD)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
  });

  it("a review Shield lost that landed: Try again finds it on chain and signs nothing", async () => {
    const t = await accepted();
    t.ana.port.ends.push({ outcome: { kind: "maybe", detail: "unknown", transactionId: "x" }, lands: true });
    await writeReview(t.ana.offers, t.job, GOOD);
    expect((await kept(t.ana)).sends.authored[0]).toMatchObject({ status: "failed", problem: "uncertain", mayHaveLanded: true });
    const sent = t.ana.port.sent.length;
    expect(await retryReview(t.ana.offers, t.job)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.ana.port.sent).toHaveLength(sent);
    expect((await kept(t.ana)).reviews.written[0]).toMatchObject({ onChain: true });
  });

  it("a review Shield lost that did not land: waits, then sends the same words again with the same ticket", async () => {
    const t = await accepted();
    t.ana.port.ends.push({ outcome: { kind: "maybe", detail: "unknown", transactionId: null }, lands: false });
    await writeReview(t.ana.offers, t.job, GOOD);
    expect(await retryReview(t.ana.offers, t.job)).toEqual({ ok: false, reason: "still_pending" });
    clock += RESEND_WAIT_MS + 1;
    expect(await retryReview(t.ana.offers, t.job)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    const [first, second] = t.ana.port.sent.filter((c) => c.function === REVIEW_FN);
    expect(second!.inputs.slice(0, 4)).toEqual(first!.inputs.slice(0, 4));
  });

  it("a lost review given up is kept until the chain is past the last block it named, then forgotten", async () => {
    const t = await accepted();
    t.ana.port.ends.push({ outcome: { kind: "maybe", detail: "unknown", transactionId: null }, lands: false });
    await writeReview(t.ana.offers, t.job, GOOD);
    clock += RESEND_WAIT_MS + 1;
    expect(await giveUpReview(t.ana.offers, t.job)).toEqual({ ok: true, result: "given_up" });
    expect(await retryReview(t.ana.offers, t.job)).toEqual({ ok: false, reason: "given_up" });
    expect(await checkReviews(t.ana.offers)).toEqual({ ok: true, landed: 0, cleared: 0 });
    t.fake.height += 5_000;
    expect(await checkReviews(t.ana.offers)).toEqual({ ok: true, landed: 0, cleared: 1 });
    expect((await kept(t.ana)).reviews.written).toEqual([]);
  });

  it("a revision declined in Shield and given up puts the review back as it was", async () => {
    const t = await accepted();
    await writeReview(t.ana.offers, t.job, GOOD);
    t.ana.port.ends.push({ outcome: { kind: "not_sent", problem: "declined", detail: "declined" }, lands: false });
    await reviseReview(t.ana.offers, t.job, { stars: 1 });
    expect((await kept(t.ana)).reviews.written[0]).toMatchObject({ revision: 1, stars: 1, onChain: false });
    expect(await reviseReview(t.ana.offers, t.job, { stars: 2 })).toEqual({ ok: false, reason: "in_progress" });
    expect(await giveUpReview(t.ana.offers, t.job)).toEqual({ ok: true, result: "removed" });
    expect((await kept(t.ana)).reviews.written[0]).toMatchObject({ revision: 0, stars: 4, words: GOOD.words, onChain: true });
  });

  it("a withdrawal Shield lost, given up, is finished once the chain shows it", async () => {
    const t = await accepted();
    await writeReview(t.ana.offers, t.job, GOOD);
    t.ana.port.ends.push({ outcome: { kind: "maybe", detail: "unknown", transactionId: null }, lands: false });
    await withdrawReview(t.ana.offers, t.job);
    clock += RESEND_WAIT_MS + 1;
    expect(await giveUpReview(t.ana.offers, t.job)).toEqual({ ok: true, result: "given_up" });
    Object.assign(t.fake.reviews.get(t.job)!, { status: 2, stars: 0, tags: 0, text: CLEARED_TEXT });
    expect(await checkReviews(t.ana.offers)).toEqual({ ok: true, landed: 1, cleared: 0 });
    expect((await kept(t.ana)).reviews.written[0]).toMatchObject({ withdrawn: true, onChain: true });
  });

  it("a revision Shield lost that the chain refused: given up, it is forgotten, and the review can be withdrawn", async () => {
    const t = await accepted();
    await writeReview(t.ana.offers, t.job, GOOD);
    t.ana.port.ends.push({ outcome: { kind: "maybe", detail: "unknown", transactionId: "x" }, lands: false });
    await reviseReview(t.ana.offers, t.job, { stars: 1 });
    const id = (await kept(t.ana)).sends.authored[0]!.txIds[0]!;
    clock += RESEND_WAIT_MS + 1;
    // Not on chain yet: it may still land, so it is given up and kept.
    expect(await giveUpReview(t.ana.offers, t.job)).toEqual({ ok: true, result: "given_up" });
    // The chain refuses it: the next check forgets it and puts back the review as it was.
    t.fake.txs.set(id, "rejected");
    expect(await checkReviews(t.ana.offers)).toEqual({ ok: true, landed: 0, cleared: 1 });
    expect((await kept(t.ana)).sends.authored).toEqual([]);
    expect((await kept(t.ana)).reviews.written[0]).toMatchObject({ revision: 0, stars: 4, onChain: true });
    expect(await withdrawReview(t.ana.offers, t.job)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.fake.reviews.get(t.job)).toMatchObject({ status: 2, revision: 0 });
  });

  it("a change or a reply the chain refused at every try is forgotten on give up, whatever it was", async () => {
    const t = await accepted();
    await writeReview(t.ana.offers, t.job, GOOD);
    t.ana.port.ends.push({ outcome: { kind: "maybe", detail: "unknown", transactionId: "x" }, lands: false });
    await withdrawReview(t.ana.offers, t.job);
    t.fake.txs.set((await kept(t.ana)).sends.authored[0]!.txIds[0]!, "rejected");
    clock += RESEND_WAIT_MS + 1;
    expect(await giveUpReview(t.ana.offers, t.job)).toEqual({ ok: true, result: "removed" });
    expect((await kept(t.ana)).reviews.written[0]).toMatchObject({ withdrawn: false, stars: 4, onChain: true });
    // A reply: one refused on chain no longer blocks replying to that version.
    t.ben.port.ends.push({ outcome: { kind: "maybe", detail: "unknown", transactionId: "x" }, lands: false });
    await replyToReview(t.ben.offers, t.job, "Thanks.");
    const replyId = (await kept(t.ben)).sends.replies[0]!.txIds[0]!;
    clock += RESEND_WAIT_MS + 1;
    expect(await giveUpReply(t.ben.offers, t.job, 0)).toEqual({ ok: true, result: "given_up" });
    expect(await replyToReview(t.ben.offers, t.job, "Thanks.")).toEqual({ ok: false, reason: "in_progress" });
    t.fake.txs.set(replyId, "rejected");
    expect(await checkReviews(t.ben.offers)).toEqual({ ok: true, landed: 0, cleared: 1 });
    expect(await replyToReview(t.ben.offers, t.job, "Thanks.")).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    // And on give up itself, with the refusal already on chain.
    await reviseReview(t.ana.offers, t.job, { stars: 5 });
    t.ben.port.ends.push({ outcome: { kind: "maybe", detail: "unknown", transactionId: "x" }, lands: false });
    await replyToReview(t.ben.offers, t.job, "Glad it worked out.");
    t.fake.txs.set((await kept(t.ben)).sends.replies[0]!.txIds[0]!, "rejected");
    clock += RESEND_WAIT_MS + 1;
    expect(await giveUpReply(t.ben.offers, t.job, 1)).toEqual({ ok: true, result: "removed" });
    expect((await kept(t.ben)).reviews.replies.map((r) => r.revision)).toEqual([0]);
  });

  it("a withdrawal after a revision given up is sent, and starts from the review before it", async () => {
    const t = await accepted();
    await writeReview(t.ana.offers, t.job, GOOD);
    t.ana.port.ends.push({ outcome: { kind: "maybe", detail: "unknown", transactionId: null }, lands: false });
    await reviseReview(t.ana.offers, t.job, { stars: 1 });
    clock += RESEND_WAIT_MS + 1;
    expect(await giveUpReview(t.ana.offers, t.job)).toEqual({ ok: true, result: "given_up" });
    // A second revision still waits; a withdrawal does not.
    expect(await reviseReview(t.ana.offers, t.job, { stars: 2 })).toEqual({ ok: false, reason: "in_progress" });
    let before: unknown = null;
    t.ana.port.before = async () => {
      before = (await kept(t.ana)).sends.authored;
    };
    expect(await withdrawReview(t.ana.offers, t.job)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(before).toEqual([expect.objectContaining({ change: "withdraw", status: "asking", prior: expect.objectContaining({ revision: 0, stars: 4, onChain: true }) })]);
    expect(t.fake.reviews.get(t.job)).toMatchObject({ status: 2, revision: 0 });
    const s = await kept(t.ana);
    expect(s.sends.authored).toEqual([]);
    expect(s.reviews.written[0]).toMatchObject({ withdrawn: true, onChain: true });
  });

  it("a revision given up that lands later is finished when a withdrawal reads the chain, and the withdrawal spends its record", async () => {
    const t = await accepted();
    await writeReview(t.ana.offers, t.job, GOOD);
    t.ana.port.ends.push({ outcome: { kind: "maybe", detail: "unknown", transactionId: null }, lands: false });
    await reviseReview(t.ana.offers, t.job, { stars: 1 });
    clock += RESEND_WAIT_MS + 1;
    expect(await giveUpReview(t.ana.offers, t.job)).toEqual({ ok: true, result: "given_up" });
    // The lost revision reaches the chain after all.
    expect(t.fake.run(ADDRESS_A, t.ana.port.sent.at(-1)!)).toBe("accepted");
    expect(await withdrawReview(t.ana.offers, t.job)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.fake.reviews.get(t.job)).toMatchObject({ status: 2, revision: 1 });
    expect(t.fake.held.filter((h) => h.recordName === "Authored").map((h) => h.spent)).toEqual([true, true]);
    expect((await kept(t.ana)).reviews.written[0]).toMatchObject({ revision: 1, withdrawn: true, onChain: true });
  });

  it("a reply Shield lost: retry finds it on chain; one declined and given up is forgotten", async () => {
    const t = await accepted();
    await writeReview(t.ana.offers, t.job, GOOD);
    t.ben.port.ends.push({ outcome: { kind: "maybe", detail: "unknown", transactionId: "x" }, lands: true });
    await replyToReview(t.ben.offers, t.job, "Thanks.");
    const sent = t.ben.port.sent.length;
    expect(await retryReply(t.ben.offers, t.job, 0)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.ben.port.sent).toHaveLength(sent);
    await reviseReview(t.ana.offers, t.job, { stars: 3 });
    t.ben.port.ends.push({ outcome: { kind: "not_sent", problem: "declined", detail: "declined" }, lands: false });
    await replyToReview(t.ben.offers, t.job, "Thanks again.");
    expect(await giveUpReply(t.ben.offers, t.job, 1)).toEqual({ ok: true, result: "removed" });
    expect((await kept(t.ben)).reviews.replies.map((r) => r.revision)).toEqual([0]);
  });

  it("the chain unreadable: nothing is sent", async () => {
    const t = await accepted();
    t.fake.failing.add("mapping/reviews/");
    expect(await writeReview(t.ana.offers, t.job, GOOD)).toEqual({ ok: false, reason: "chain_unreadable" });
    expect((await kept(t.ana)).reviews.written).toEqual([]);
  });

  it("what is kept reads back by core's rules and this folder's", async () => {
    const t = await accepted();
    t.ana.port.ends.push({ outcome: { kind: "not_sent", problem: "declined", detail: "declined" }, lands: false });
    await writeReview(t.ana.offers, t.job, GOOD);
    await t.ana.session.transaction(async (tx) => {
      expect(readCollection(REVIEWS_COLLECTION, await tx.read(REVIEWS_COLLECTION)).ok).toBe(true);
      expect(parseReviewSends(await tx.read(REVIEW_SENDS_COLLECTION))).not.toBeNull();
    });
    expect(parseReviewSends({ v: 1, authored: [{ job: "1", change: "revise", status: "failed", problem: null, mayHaveLanded: false, lastTry: null, landBy: null, txIds: [], prior: null }], replies: [] })).toBeNull();
  });
});

describe("a device restored from a file saved before accepting", () => {
  /** Ben offers, Ana saves her account file, then accepts on her first device. The file and her context. */
  async function savedBeforeAccepting() {
    const letters = fakeChain();
    const fake = fakeReviews();
    fake.setName(ADDRESS_A, "ana-k", "person");
    fake.setName(ADDRESS_B, "ben-works", "business");
    const ctx = memoryVault();
    const made = await createAccount(ctx, { username: "ana-k", role: "worker", passphrase: PASSPHRASE });
    if (!made.ok) throw new Error(made.reason);
    const anaDeps: Deps = { session: made.session, me: me(ADDRESS_A, "ana-k", "person"), letters: letters.port(ADDRESS_A), lookup: NAMES, now: tick, random: randomBytes, refused: new Set() };
    const anaPort = fake.port(ADDRESS_A);
    const ana: Party = { session: made.session, deps: anaDeps, offers: { session: made.session, chain: { explorer: fake.explorer }, port: anaPort, me: anaDeps.me, now: () => clock, random: randomBytes, messages: anaDeps }, port: anaPort };
    const ben = await party(letters, fake, ADDRESS_B, "ben-works", "business");
    const started = await startConversation(ana.deps, "ben-works");
    if (!started.ok) throw new Error(started.reason);
    expect((await sayHello(ana.deps, started.id, "Hello")).ok).toBe(true);
    expect((await refresh(ben.deps)).ok).toBe(true);
    const benBook = await loadBook(ben.session);
    if (!benBook.ok) throw new Error();
    expect((await sayHello(ben.deps, benBook.book.index.entries[0]!.id, "Hi")).ok).toBe(true);
    expect((await refresh(ana.deps)).ok).toBe(true);
    expect(await sendOffer(ben.offers, benBook.book.index.entries[0]!.id, offerOf(14))).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    const found = await findOffers(ana.offers);
    const open = found.ok ? found.offers.find((o) => o.state === "open") : undefined;
    if (!open) throw new Error("no open offer");
    const file = await exportAccount(ctx, ana.session);
    expect(await acceptOffer(ana.offers, open.offerId)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    const job = (await kept(ana)).jobs.received[0]!.job;
    const other = vaultContext({ store: new MemoryStore() });
    const opened = await importAccount(other, { file, username: "ana-k", role: "worker", passphrase: PASSPHRASE });
    if (!opened.ok) throw new Error(opened.reason);
    return { fake, ana, anaId: started.id, open, job, restored: opened.session };
  }

  it("keeps the job from the unspent ticket, tied to its conversation by the spent offer, and writes the review", async () => {
    const t = await savedBeforeAccepting();
    const port = t.fake.port(ADDRESS_A);
    const there: OffersDeps = { ...t.ana.offers, session: t.restored, port };
    // The file holds no acceptance and no job.
    const before = await kept({ ...t.ana, session: t.restored });
    expect(before.jobs.received).toEqual([]);
    expect((await loadStore(t.restored))?.sends.accepts).toEqual([]);
    expect(await writeReview(there, t.job, GOOD)).toEqual({ ok: false, reason: "no_job" });
    // Opening the offers keeps the job from the ticket Shield lists.
    const found = await findOffers(there);
    expect(found.ok).toBe(true);
    const received = (await kept({ ...t.ana, session: t.restored })).jobs.received;
    expect(received).toEqual([expect.objectContaining({ job: t.job, conversationId: t.anaId, business: ADDRESS_B, acceptBy: t.open.acceptBy, about: t.open.about, stage: "accepted" })]);
    // Nothing was signed to keep it, and the review goes from this device.
    expect(port.sent).toEqual([]);
    expect(await writeReview(there, t.job, GOOD)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(t.fake.reviews.get(t.job)).toMatchObject({ business: ADDRESS_B, stars: 4 });
    // Once the ticket is spent, opening the offers again keeps nothing more.
    expect((await findOffers(there)).ok).toBe(true);
    expect((await kept({ ...t.ana, session: t.restored })).jobs.received).toHaveLength(1);
  });

  it("with the spent offer not listed, ties the job to the conversation with the business's account", async () => {
    const t = await savedBeforeAccepting();
    const port = t.fake.port(ADDRESS_A);
    const records = async () => {
      const r = await port.records();
      return r.ok ? { ...r, records: r.records.filter((x) => (x as { recordName: string }).recordName !== "JobOffer") } : r;
    };
    const there: OffersDeps = { ...t.ana.offers, session: t.restored, port: { ...port, records } };
    expect((await findOffers(there)).ok).toBe(true);
    const received = (await kept({ ...t.ana, session: t.restored })).jobs.received;
    expect(received).toEqual([expect.objectContaining({ job: t.job, conversationId: t.anaId, business: ADDRESS_B, acceptBy: t.open.acceptBy, stage: "accepted" })]);
    expect(await writeReview(there, t.job, GOOD)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
  });

  it("keeps nothing from a ticket whose business has no conversation here", async () => {
    const t = await savedBeforeAccepting();
    const port = t.fake.port(ADDRESS_A);
    const records = async () => {
      const r = await port.records();
      return r.ok ? { ...r, records: r.records.filter((x) => (x as { recordName: string }).recordName !== "JobOffer") } : r;
    };
    // A restored vault with no conversation: a fresh account standing in for it.
    const empty = await createAccount(memoryVault(), { username: "ana-k", role: "worker", passphrase: PASSPHRASE });
    if (!empty.ok) throw new Error(empty.reason);
    const there: OffersDeps = { ...t.ana.offers, session: empty.session, port: { ...port, records } };
    expect((await findOffers(there)).ok).toBe(true);
    expect((await kept({ ...t.ana, session: empty.session })).jobs.received).toEqual([]);
  });
});

describe("a profile's reviews", () => {
  it("shows the shown reviews, leaves out withdrawn ones with their replies, and averages the shown ones only", async () => {
    const t = await accepted();
    const second = await anotherJob(t);
    const third = await anotherJob(t);
    await writeReview(t.ana.offers, t.job, { stars: 5, words: "Very good." });
    await writeReview(t.ana.offers, second, { stars: 2 });
    await writeReview(t.ana.offers, third, { stars: 1, words: "Never came." });
    await replyToReview(t.ben.offers, third, "We called twice.");
    await withdrawReview(t.ana.offers, third);
    await replyToReview(t.ben.offers, t.job, "Thank you.");
    const read = await readProfileReviews({ explorer: t.fake.explorer }, "ben-works");
    if (read.state !== "read") throw new Error(read.state);
    expect(read.page.total).toBe(3);
    expect(read.page.leftOut).toBe(1);
    expect(read.page.entries.map((e) => (e.kind === "review" ? [e.review.job, e.review.stars] : "gap"))).toEqual([
      [second, 2],
      [t.job, 5],
    ]);
    const firstShown = read.page.entries.find((e) => e.kind === "review" && e.review.job === t.job);
    expect(firstShown).toMatchObject({ review: { words: "Very good.", reply: { words: "Thank you." } } });
    expect(JSON.stringify(read.page)).not.toContain("We called twice");
    expect(JSON.stringify(read.page)).not.toContain("Never came");
    expect(summarize([read.page])).toEqual({ shown: 2, stars: 7, average: 3.5, leftOut: 1, gaps: 0 });
    // Nothing that names the reviewer is read or kept.
    expect(JSON.stringify(read.page)).not.toContain(ADDRESS_A);
  });

  it("a review whose words this app could not have written is a gap at its place, and never counts", async () => {
    const t = await accepted();
    await writeReview(t.ana.offers, t.job, { stars: 5 });
    const second = await anotherJob(t);
    await writeReview(t.ana.offers, second, { stars: 4 });
    t.fake.reviews.get(second)!.text = `{ length: 3u16, words: [${["5000000field", ...Array(31).fill("0field")].join(", ")}] }`;
    const read = await readAccountReviews({ explorer: t.fake.explorer }, ADDRESS_B, false);
    if (read.state !== "read") throw new Error(read.state);
    expect(read.page.entries.map((e) => e.kind)).toEqual(["gap", "review"]);
    expect(summarize([read.page])).toMatchObject({ shown: 1, average: 5, gaps: 1 });
  });

  it("marks a name another account released before; a person's name has no reviews; nobody's name has none", async () => {
    const t = await accepted();
    const key = nameKey("ben-works");
    if (!key.ok) throw new Error();
    t.fake.released.set(key.value.toString(), { by: ADDRESS_C, height: 10 });
    const moved = await readProfileReviews({ explorer: t.fake.explorer }, "ben-works");
    expect(moved).toMatchObject({ state: "read", page: { moved: true, account: ADDRESS_B } });
    t.fake.released.set(key.value.toString(), { by: ADDRESS_B, height: 10 });
    expect(await readProfileReviews({ explorer: t.fake.explorer }, "ben-works")).toMatchObject({ state: "read", page: { moved: false } });
    expect(await readProfileReviews({ explorer: t.fake.explorer }, "ana-k")).toEqual({ state: "person" });
    expect(await readProfileReviews({ explorer: t.fake.explorer }, "nobody-here")).toEqual({ state: "no_name" });
    t.fake.failing.add("business_count");
    expect(await readProfileReviews({ explorer: t.fake.explorer }, "ben-works")).toEqual({ state: "failed" });
  });

  it("reads twelve at a time, newest first", async () => {
    expect(REVIEWS_PAGE_SIZE).toBe(12);
    expect(summarize([])).toEqual({ shown: 0, stars: 0, average: null, leftOut: 0, gaps: 0 });
  });
});

describe("through the wallet's real write path and fake Shield", () => {
  it("writes a review with a private fee after the edition check, spending the ticket", async () => {
    const t = await accepted();
    const ex = t.fake.explorer;
    const program = idOf(REVIEWS_PROGRAM);
    const CLOCK = { now: () => Date.now(), sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, Math.min(ms, 20))) };
    t.fake.txs.set(transactionId(93), "accepted");
    const shield = createFakeShield({ address: ADDRESS_A, connect: ["approve"], execute: [{ value: { transactionId: transactionId(93) } }] });
    await shield.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, [program]);
    for (const h of t.fake.held.filter((r) => r.owner === ADDRESS_A && !r.spent)) shield.hold({ program, recordName: h.recordName, plaintext: h.plaintext, owner: h.owner });
    const port = reviewsPort({ write: (r) => sendWrite({ port: shield, explorer: ex, clock: CLOCK }, r), records: () => readRecords(shield, ex.network, REVIEWS_PROGRAM) });
    const wrote = await writeReview({ ...t.ana.offers, port }, t.job, GOOD);
    expect(wrote).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
    expect(shield.calls.execute).toHaveLength(1);
    expect(shield.calls.execute[0]).toMatchObject({ program, function: REVIEW_FN, privateFee: true });
    expect(shield.held().filter((r) => r.recordName === "ReviewTicket").map((r) => r.spent)).toEqual([true]);
    expect(t.fake.asked).toContain(`program/${program}/latest_edition`);
  });

  it("pins the texts the explorer gives", () => {
    expect(createHash("sha256").update(reviewsText()).digest("hex")).toBe(PIN.sha256);
    expect(createHash("sha256").update(namesText()).digest("hex")).toBe(NAMES_PIN.sha256);
  });
});
