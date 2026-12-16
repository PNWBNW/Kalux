// Slice H9, the export (docs/architecture/HANDOFF.md, part 7), over the scripted chain: an export
// made on either side opens with its code in a test reader that runs the seven checks of part 7
// as a partner app would, from its own user's records; each check refuses an input made to fail
// it, beside a twin that passes; nothing is written to the vault, so no export or code is kept;
// two JobAccepted records with one offer id are said before anything is sealed; an offer with no
// partner app, or an acceptance that named another account, exports nothing. The reviews and names
// programs are in chain's table for these tests only, as in offers.test.ts.

import { describe, expect, it, vi } from "vitest";
import { type AccountKind, NO_PARTNER, type Terms, decodeTerms, termsHash } from "@kalux/core";
import {
  NAMES_PROGRAM,
  type ListedRecord,
  REVIEWS_PROGRAM,
  acceptInputs,
  checkEditions,
  decodeAcceptedRecord,
  decodeJobAcceptedRecord,
  decodeJobOfferRecord,
  offerInputs,
  readPartners,
} from "@kalux/chain";
import { HANDOFF_EXPORT_SIZES, canonicalHandoffCode, fromBase64Url, openHandoffExport, readHandoffExportText, sealHandoffExport, showHandoffCode } from "@kalux/crypto";
import { type VaultSession, createAccount } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault } from "../account/test_support";
import { type Deps, loadBook, refresh, sayHello, startConversation } from "../messages/service";
import { ADDRESS_C, type FakeChain, fakeChain, me, namesTable, randomBytes } from "../messages/test_support";
import { type ExportDone, type ExportTarget, type MadeExport, acceptorCanExport, businessCanExport, exportHandoff } from "./export";
import { JOBS_COLLECTION, type SendDeps, acceptOffer, checkOffersSent, findOffers, loadStore, sendOffer, termsHashOf } from "./service";
import { type FakeReviews, fakeReviews, idOf, offerOf, termsFor } from "./test_support";

const PIN = vi.hoisted(() => ({ edition: 0, sha256: "ca48b8924f18e4afe20ab5d1aff3edda7f3d111d7795683007ba66dfbfd65026" }));
vi.mock("../../../packages/chain/src/deployments", async () => {
  const names = await vi.importActual<{ REVIEWS_PROGRAM: string; NAMES_PROGRAM: string }>("../../../packages/chain/src/program_names");
  return { DEPLOYMENTS: { testnet: { [names.REVIEWS_PROGRAM]: PIN, [names.NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) } }, mainnet: {} } };
});

vi.setConfig({ testTimeout: 60_000 });

const NAMES = namesTable({ "ana-k": { address: ADDRESS_A, kind: "person" }, "ben-works": { address: ADDRESS_B, kind: "business" } });
/** The partner app these tests stand in for: Hewn's id in core's table. */
const PARTNER = 1;
/** The staleness limit part 8 suggests: 90 days of 28,800 blocks. */
const LIMIT = 90 * 28_800;
const DAY = 28_800;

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

/** Ben, a business, and Ana, a person, connected in messages. */
async function pair() {
  const letters = fakeChain();
  const fake = fakeReviews();
  fake.setName(ADDRESS_A, "ana-k", "person");
  fake.setName(ADDRESS_B, "ben-works", "business");
  const ben = await party(letters, fake, ADDRESS_B, "ben-works", "business");
  const ana = await party(letters, fake, ADDRESS_A, "ana-k", "person");
  const started = await startConversation(ana.deps, "ben-works");
  if (!started.ok) throw new Error(started.reason);
  expect((await sayHello(ana.deps, started.id, "Hello")).ok).toBe(true);
  expect((await refresh(ben.deps)).ok).toBe(true);
  const benBook = await loadBook(ben.session);
  if (!benBook.ok) throw new Error();
  const benId = benBook.book.index.entries[0]!.id;
  expect((await sayHello(ben.deps, benId, "Hi")).ok).toBe(true);
  expect((await refresh(ana.deps)).ok).toBe(true);
  return { letters, fake, ben, ana, anaId: started.id, benId };
}
type Pair = Awaited<ReturnType<typeof pair>>;

/** Ben sends an offer from the page's path (the words, then the offer), Ana accepts it naming `onward`, and Ben reads the acceptance. */
async function accepted(t: Pair, o: { partner?: number; seed?: number; onward?: string | null } = {}) {
  const before = (await loadStore(t.ben.session))!.jobs.offered.map((x) => x.ref);
  expect(await sendOffer(t.ben.offers, t.benId, offerOf(14, { partner: o.partner ?? PARTNER, seed: o.seed ?? 1 }))).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
  const found = await findOffers(t.ana.offers);
  if (!found.ok) throw new Error(found.reason);
  const open = found.offers.find((x) => x.state === "open")!;
  expect(await acceptOffer(t.ana.offers, open.offerId, o.onward ?? null)).toMatchObject({ ok: true, outcome: { kind: "on_chain" } });
  expect((await findOffers(t.ana.offers)).ok).toBe(true);
  expect((await checkOffersSent(t.ben.offers)).ok).toBe(true);
  const s = (await loadStore(t.ben.session))!;
  const offered = s.jobs.offered.find((x) => !before.includes(x.ref))!;
  const job = (await loadStore(t.ana.session))!.jobs.received.find((r) => r.terms === offered.terms)!;
  return { ref: offered.ref, offerId: open.offerId, job: job.job, terms: termsFor(1, o.seed ?? 1) };
}

const made = (done: ExportDone): MadeExport => {
  if (!done.ok) throw new Error(`no export: ${done.reason}`);
  return done;
};

// ---- the test reader: a partner app's side, from its own user's records ---------------------

type ReaderFailure =
  | "record"
  | "edition"
  | "own_id"
  | "status"
  | "stale"
  | "bad_size"
  | "bad_header"
  | "other_handoff"
  | "not_a_code"
  | "does_not_open"
  | "bad_padding"
  | "terms_hash"
  | "strict"
  | "kind_byte"
  | "bad_arguments";
type Read = { readonly ok: true; readonly terms: Terms; readonly bytes: Uint8Array } | { readonly ok: false; readonly check: number; readonly reason: ReaderFailure };

type Over = { partnerId?: number; height?: number; records?: unknown[] };

/**
 * What a partner app does with an export (part 7, "What the partner app checks"), in that order,
 * from the hand-off records of its connected account only. Check 1 is part 8's checks 1 to 7 on
 * each record: from the wallet (this account's listed records of the reviews program), named
 * JobAccepted or Accepted, owned by the account, its members as part 3 has them (chain's decoders,
 * which also hold `ext` to 0 and the kind to 1, 2 or 3); the pinned edition and text read fresh;
 * its own partner id; its status 1 on chain; not stale. Then the file against each record that
 * passed: check 2 (size, magic, version), check 3 (the locator picks the record), check 4 (the
 * code opens it), check 5 (the padding), check 6 (the terms hash) and check 7 (the strict read and
 * the kind byte).
 */
async function partnerReads(t: Pair, account: string, file: Uint8Array | string, code: string, over: Over = {}): Promise<Read> {
  const partnerId = over.partnerId ?? PARTNER;
  const fail = (check: number, reason: ReaderFailure): Read => ({ ok: false, check, reason });
  type Rec = { handoff: bigint; terms: bigint; kind: number; partner: number; acceptBy: number };
  const records: Rec[] = [];
  for (const raw of over.records ?? t.fake.listed(account)) {
    const r = raw as ListedRecord & { programName?: string };
    if (r.programName !== idOf(REVIEWS_PROGRAM)) continue;
    const a = r.recordName === "JobAccepted" ? decodeJobAcceptedRecord(r) : r.recordName === "Accepted" ? decodeAcceptedRecord(r) : null;
    if (a?.ok && a.value.owner === account) records.push(a.value);
  }
  if (records.length === 0) return fail(1, "record");
  const editions = await checkEditions(t.fake.explorer, [REVIEWS_PROGRAM]);
  if (!editions.ok) return fail(1, "edition");
  const mine = records.filter((r) => r.partner === partnerId);
  if (mine.length === 0) return fail(1, "own_id");
  const status = await readPartners({ explorer: t.fake.explorer }, [partnerId], { fresh: true });
  if (!status.ok || status.value[0]?.status !== "active") return fail(1, "status");
  const h = over.height ?? t.fake.height;
  const fresh = mine.filter((r) => h <= r.acceptBy + LIMIT && r.acceptBy < h + 366 * DAY);
  if (fresh.length === 0) return fail(1, "stale");

  const bytes = typeof file === "string" ? readHandoffExportText(file) : file;
  if (bytes === null) return fail(2, "bad_size");
  let last: ReaderFailure = "other_handoff";
  for (const r of fresh) {
    const opened = await openHandoffExport(r.handoff, code, bytes);
    if (!opened.ok) {
      last = opened.reason;
      if (opened.reason === "other_handoff") continue;
      const check = opened.reason === "bad_size" || opened.reason === "bad_header" ? 2 : opened.reason === "not_a_code" || opened.reason === "does_not_open" ? 4 : opened.reason === "bad_padding" ? 5 : 0;
      return fail(check, opened.reason);
    }
    if (termsHash(opened.value) !== r.terms) return fail(6, "terms_hash");
    const read = decodeTerms(opened.value);
    if (!read.ok) return fail(7, "strict");
    if (opened.value[1] !== r.kind) return fail(7, "kind_byte");
    return { ok: true, terms: read.value, bytes: opened.value };
  }
  return fail(last === "other_handoff" ? 3 : 0, last);
}

/** Every collection of an account's vault, as it reads: JSON values, and bytes as hex. */
async function vaultContents(session: VaultSession): Promise<Record<string, unknown>> {
  return session.transaction(async (tx) => {
    const out: Record<string, unknown> = {};
    for (const name of tx.list()) {
      try {
        out[name] = await tx.read(name);
      } catch {
        const b = await tx.readBytes(name);
        out[name] = b ? Buffer.from(b).toString("hex") : null;
      }
    }
    return out;
  });
}

// ---- the tests ------------------------------------------------------------------------------

describe("an export made on one side opens with its code, in a reader that runs the seven checks of part 7", () => {
  it("the business's export: the file and its text form open against its JobAccepted and the acceptor's Accepted, to the very terms bytes", async () => {
    const t = await pair();
    const a = await accepted(t);
    const e = made(await exportHandoff(t.ben.offers, { side: "business", ref: a.ref }));
    expect(e.partner).toBe(PARTNER);
    expect(e.twice).toBe(false);
    expect(HANDOFF_EXPORT_SIZES).toContain(e.file.length);
    expect(canonicalHandoffCode(e.code)).toBe(e.code);
    expect(e.text.startsWith("kalux-handoff:")).toBe(true);
    expect(readHandoffExportText(e.text)).toEqual(e.file);

    const opened = await partnerReads(t, ADDRESS_B, e.file, showHandoffCode(e.code));
    expect(opened).toMatchObject({ ok: true, bytes: a.terms });
    // The text form, broken over lines as a message would carry it, and the code typed in lower case with spaces.
    const wrapped = e.text.match(/.{1,60}/g)!.join("\n");
    expect(await partnerReads(t, ADDRESS_B, wrapped, showHandoffCode(e.code).toLowerCase().replace(/-/g, " "))).toMatchObject({ ok: true, bytes: a.terms });
    // The same hand-off value is in the onward account's Accepted: the file opens there too.
    expect(await partnerReads(t, ADDRESS_A, e.file, e.code)).toMatchObject({ ok: true, bytes: a.terms });
  });

  it("the acceptor's export, when the onward account is its own: opens against its Accepted", async () => {
    const t = await pair();
    const a = await accepted(t);
    const e = made(await exportHandoff(t.ana.offers, { side: "acceptor", job: a.job }));
    expect(await partnerReads(t, ADDRESS_A, e.file, e.code)).toMatchObject({ ok: true, bytes: a.terms });
    expect(await partnerReads(t, ADDRESS_B, e.text, e.code)).toMatchObject({ ok: true, bytes: a.terms });
  });

  it("each check refuses what is made to fail it, beside its twin that passes", async () => {
    const t = await pair();
    const a = await accepted(t);
    const b = await accepted(t, { seed: 2 });
    const e = made(await exportHandoff(t.ben.offers, { side: "business", ref: a.ref }));
    const pass = await partnerReads(t, ADDRESS_B, e.file, e.code);
    expect(pass.ok).toBe(true);

    // Check 1: a record pasted in, not from the wallet (another account's, or another program's), is not used.
    const anas = t.fake.listed(ADDRESS_A);
    expect(await partnerReads(t, ADDRESS_B, e.file, e.code, { records: anas })).toEqual({ ok: false, check: 1, reason: "record" });
    expect(await partnerReads(t, ADDRESS_B, e.file, e.code, { records: t.fake.listed(ADDRESS_B).map((r) => ({ ...(r as object), programName: idOf(NAMES_PROGRAM) })) })).toEqual({ ok: false, check: 1, reason: "record" });
    // Check 1: another partner's id, the partner retired, a hand-off too old or too far ahead.
    expect(await partnerReads(t, ADDRESS_B, e.file, e.code, { partnerId: 2 })).toEqual({ ok: false, check: 1, reason: "own_id" });
    t.fake.partners.set(PARTNER, 2);
    expect(await partnerReads(t, ADDRESS_B, e.file, e.code)).toEqual({ ok: false, check: 1, reason: "status" });
    t.fake.partners.set(PARTNER, 1);
    const acceptBy = (await loadStore(t.ben.session))!.jobs.offered.find((o) => o.ref === a.ref)!.acceptBy;
    expect(await partnerReads(t, ADDRESS_B, e.file, e.code, { height: acceptBy + LIMIT + 1 })).toEqual({ ok: false, check: 1, reason: "stale" });
    expect((await partnerReads(t, ADDRESS_B, e.file, e.code, { height: acceptBy + LIMIT })).ok).toBe(true);
    expect(await partnerReads(t, ADDRESS_B, e.file, e.code, { height: acceptBy - 366 * DAY })).toEqual({ ok: false, check: 1, reason: "stale" });

    // Check 2: a file one byte short, or with its magic changed.
    expect(await partnerReads(t, ADDRESS_B, e.file.slice(0, -1), e.code)).toEqual({ ok: false, check: 2, reason: "bad_size" });
    const magic = e.file.slice();
    magic[0] ^= 1;
    expect(await partnerReads(t, ADDRESS_B, magic, e.code)).toEqual({ ok: false, check: 2, reason: "bad_header" });
    // Check 3: a file for a hand-off this account does not hold (Ana's other hand-off has a record of Ben's too, so it is checked on Ana's side alone after removing it).
    const other = made(await exportHandoff(t.ben.offers, { side: "business", ref: b.ref }));
    const onlyA = t.fake.listed(ADDRESS_B).filter((r) => {
      const d = decodeJobAcceptedRecord(r as ListedRecord);
      return !d.ok || d.value.offerId.toString() === a.offerId;
    });
    expect(await partnerReads(t, ADDRESS_B, other.file, other.code, { records: onlyA })).toEqual({ ok: false, check: 3, reason: "other_handoff" });
    expect((await partnerReads(t, ADDRESS_B, other.file, other.code)).ok).toBe(true);
    // Check 4: a wrong code, and what is not a code.
    const wrong = e.code.slice(0, -1) + (e.code.endsWith("0") ? "1" : "0");
    expect(await partnerReads(t, ADDRESS_B, e.file, wrong)).toEqual({ ok: false, check: 4, reason: "does_not_open" });
    expect(await partnerReads(t, ADDRESS_B, e.file, "U".repeat(16))).toEqual({ ok: false, check: 4, reason: "not_a_code" });
    // Check 6: a file sealed under the true hand-off value with other words (anyone who knows the value can make one).
    const handoff = decodeJobAcceptedRecord(t.fake.listed(ADDRESS_B).find((r) => (r as { recordName: string }).recordName === "JobAccepted") as ListedRecord);
    if (!handoff.ok) throw new Error();
    const forged = await sealHandoffExport(handoff.value.handoff, termsFor(1, 99));
    expect(await partnerReads(t, ADDRESS_B, forged.file, forged.code)).toEqual({ ok: false, check: 6, reason: "terms_hash" });
  });
});

describe("no export or code is kept", () => {
  it("exporting writes nothing to either vault; the code, the text and the file are in neither", async () => {
    const t = await pair();
    const a = await accepted(t);
    const benBefore = await vaultContents(t.ben.session);
    const anaBefore = await vaultContents(t.ana.session);
    const one = made(await exportHandoff(t.ben.offers, { side: "business", ref: a.ref }));
    const two = made(await exportHandoff(t.ana.offers, { side: "acceptor", job: a.job }));
    expect(await vaultContents(t.ben.session)).toEqual(benBefore);
    expect(await vaultContents(t.ana.session)).toEqual(anaBefore);
    for (const session of [t.ben.session, t.ana.session]) {
      const all = JSON.stringify(await vaultContents(session));
      for (const e of [one, two]) {
        for (const needle of [e.code, showHandoffCode(e.code), e.text.slice("kalux-handoff:".length, 80), Buffer.from(e.file).toString("hex").slice(0, 64)]) expect(all.includes(needle)).toBe(false);
      }
    }
    // Every export draws a new code, salt and nonce: two exports of one hand-off share nothing but their size.
    const again = made(await exportHandoff(t.ben.offers, { side: "business", ref: a.ref }));
    expect(again.code).not.toBe(one.code);
    expect(again.file.subarray(9, 45)).not.toEqual(one.file.subarray(9, 45));
    expect(again.file.length).toBe(one.file.length);
  });
});

describe("two JobAccepted records with one offer id", () => {
  it("are said before anything is sealed; each hand-off is then exported on its own, and opens only against its own record", async () => {
    const t = await pair();
    const a = await accepted(t);
    // The same offer reached the chain twice (the same nonce and about), and a changed app on Ana's side accepted the second copy too.
    const o = (await loadStore(t.ben.session))!.jobs.offered.find((x) => x.ref === a.ref)!;
    const call = offerInputs({ business: ADDRESS_B, to: ADDRESS_A, nonce: fromBase64Url(o.nonce)!, acceptBy: o.acceptBy, about: fromBase64Url(o.about)!, kind: o.kind, terms: termsHashOf(o.kind, a.terms)!, partner: o.partner });
    if (!call.ok) throw new Error(call.reason);
    expect(t.fake.run(ADDRESS_B, call.value)).toBe("accepted");
    const copy = t.fake.listed(ADDRESS_A).find((r) => {
      const d = decodeJobOfferRecord(r as ListedRecord);
      return (r as { spent: boolean }).spent === false && d.ok && d.value.offerId.toString() === a.offerId;
    }) as ListedRecord;
    const second = acceptInputs(copy, randomBytes(31), ADDRESS_A, t.fake.height + 100);
    if (!second.ok) throw new Error(second.reason);
    expect(t.fake.run(ADDRESS_A, second.value)).toBe("accepted");

    // Twin: before the second acceptance there was one record and the export was made at once (the test above). Now the choice comes first.
    const asked = await exportHandoff(t.ben.offers, { side: "business", ref: a.ref });
    if (asked.ok || asked.reason !== "accepted_twice") throw new Error(`expected the choice, got ${JSON.stringify(asked)}`);
    expect(asked.choices).toHaveLength(2);
    expect(asked.choices.every((c) => c.onward === ADDRESS_A)).toBe(true);
    expect(new Set(asked.choices.map((c) => c.handoff)).size).toBe(2);
    expect(t.fake.held.filter((h) => h.recordName === "JobAccepted" && h.owner === ADDRESS_B)).toHaveLength(2);

    const files = [];
    for (const c of asked.choices) {
      const e = made(await exportHandoff(t.ben.offers, { side: "business", ref: a.ref }, c.handoff));
      expect(e.twice).toBe(true);
      files.push(e);
    }
    // Each opens for Ben, whose account holds both records; against the other record alone it is another hand-off's.
    for (const [i, e] of files.entries()) {
      expect((await partnerReads(t, ADDRESS_B, e.file, e.code)).ok).toBe(true);
      const others = t.fake.listed(ADDRESS_B).filter((r) => {
        const d = decodeJobAcceptedRecord(r as ListedRecord);
        return !d.ok || d.value.handoff.toString() !== asked.choices[i]!.handoff;
      });
      expect(await partnerReads(t, ADDRESS_B, e.file, e.code, { records: others })).toEqual({ ok: false, check: 3, reason: "other_handoff" });
    }
    // A value that is neither is refused.
    expect(await exportHandoff(t.ben.offers, { side: "business", ref: a.ref }, "12345")).toEqual({ ok: false, reason: "no_record" });
  });
});

describe("what is refused, each beside a twin that exports", () => {
  it("an offer that names no partner app exports nothing, on either side", async () => {
    const t = await pair();
    const none = await accepted(t, { partner: NO_PARTNER, seed: 3 });
    const one = await accepted(t, { seed: 4 });
    expect(await exportHandoff(t.ben.offers, { side: "business", ref: none.ref })).toEqual({ ok: false, reason: "no_partner" });
    expect(await exportHandoff(t.ana.offers, { side: "acceptor", job: none.job })).toEqual({ ok: false, reason: "no_partner" });
    expect((await exportHandoff(t.ben.offers, { side: "business", ref: one.ref })).ok).toBe(true);
    expect((await exportHandoff(t.ana.offers, { side: "acceptor", job: one.job })).ok).toBe(true);
    const s = (await loadStore(t.ben.session))!.jobs.offered;
    expect(s.map((o) => businessCanExport(o))).toEqual(["no_partner", "export"]);
  });

  it("an acceptor that named another account holds no hand-off record: nothing to export; the business still exports", async () => {
    const t = await pair();
    const a = await accepted(t, { onward: ADDRESS_C });
    expect(await exportHandoff(t.ana.offers, { side: "acceptor", job: a.job })).toEqual({ ok: false, reason: "other_onward" });
    const r = (await loadStore(t.ana.session))!.jobs.received[0]!;
    expect(acceptorCanExport(r, ADDRESS_A)).toBe("other_onward");
    const e = made(await exportHandoff(t.ben.offers, { side: "business", ref: a.ref }));
    // The other account holds the Accepted: the business's file opens there.
    expect((await partnerReads(t, ADDRESS_C, e.file, e.code)).ok).toBe(true);
  });

  it("an offer not yet accepted, or whose records Shield does not show, exports nothing", async () => {
    const t = await pair();
    expect(await sendOffer(t.ben.offers, t.benId, offerOf(14, { partner: PARTNER, seed: 5 }))).toMatchObject({ ok: true });
    const ref = (await loadStore(t.ben.session))!.jobs.offered[0]!.ref;
    expect(await exportHandoff(t.ben.offers, { side: "business", ref })).toEqual({ ok: false, reason: "not_accepted" });
    expect(businessCanExport((await loadStore(t.ben.session))!.jobs.offered[0]!)).toBe("not_accepted");
    const found = await findOffers(t.ana.offers);
    if (!found.ok) throw new Error();
    expect((await acceptOffer(t.ana.offers, found.offers[0]!.offerId)).ok).toBe(true);
    expect((await checkOffersSent(t.ben.offers)).ok).toBe(true);
    t.ben.port.recordsFail = true;
    expect(await exportHandoff(t.ben.offers, { side: "business", ref })).toEqual({ ok: false, reason: "records_unreadable" });
    t.ben.port.recordsFail = false;
    expect((await exportHandoff(t.ben.offers, { side: "business", ref })).ok).toBe(true);
    expect(await exportHandoff(t.ben.offers, { side: "business", ref: "0".repeat(32) as never })).toEqual({ ok: false, reason: "no_job" });
  });

  it("kept words that do not hash to the record's terms are never sealed", async () => {
    const t = await pair();
    const a = await accepted(t);
    // The kept offer's words swapped for other terms that read strictly: the record's hash refuses them.
    await t.ben.session.transaction(async (tx) => {
      const jobs = (await tx.read<{ offered: { ref: string; terms: string }[] }>(JOBS_COLLECTION))!;
      tx.write(JOBS_COLLECTION, { ...jobs, offered: jobs.offered.map((o) => (o.ref === a.ref ? { ...o, terms: Buffer.from(termsFor(1, 98)).toString("base64url") } : o)) });
    });
    expect(await exportHandoff(t.ben.offers, { side: "business", ref: a.ref })).toEqual({ ok: false, reason: "no_words" });
    // Twin: the acceptor's job, whose kept words are the record's.
    expect((await exportHandoff(t.ana.offers, { side: "acceptor", job: a.job })).ok).toBe(true);
  });

  // The review of slice H9: the hash alone was tested. These hold the kind byte, the strict reading
  // and the record's own partner id, each beside its twin, so that nothing a partner app's checks 6
  // and 7 (or its check 3 of part 8) would refuse is ever sealed.
  /** Rewrites one member of the business's JobAccepted for this offer, as a changed program or wallet could hand it over. */
  function rewriteJobAccepted(t: Pair, offerId: string, member: string, value: string) {
    const i = t.fake.held.findIndex((h) => h.recordName === "JobAccepted" && h.owner === ADDRESS_B && h.plaintext.includes(`offer_id: ${offerId}field`));
    expect(i).toBeGreaterThanOrEqual(0);
    const h = t.fake.held[i]!;
    const plaintext = h.plaintext.replace(new RegExp(`${member}: [^,\\s}]+`), `${member}: ${value}`);
    expect(plaintext).not.toBe(h.plaintext);
    t.fake.held[i] = { ...h, plaintext };
  }

  it("words whose kind byte is not the record's kind are never sealed, though they read and hash to it", async () => {
    const t = await pair();
    const a = await accepted(t);
    // Twin: the record as the acceptance made it.
    expect((await exportHandoff(t.ben.offers, { side: "business", ref: a.ref })).ok).toBe(true);
    // The record says kind 2; the kept words, of kind 1, still hash to its terms and read strictly.
    expect(a.terms[1]).toBe(1);
    expect(decodeTerms(a.terms).ok).toBe(true);
    rewriteJobAccepted(t, a.offerId, "kind", "2u8.private");
    expect(await exportHandoff(t.ben.offers, { side: "business", ref: a.ref })).toEqual({ ok: false, reason: "no_words" });
  });

  it("words that hash to the record but do not read strictly are never sealed", async () => {
    const t = await pair();
    const a = await accepted(t);
    // One byte after the letter: refused by the strict reader, and the record's terms made to be its hash.
    const longer = new Uint8Array([...a.terms, 0]);
    expect(decodeTerms(longer).ok).toBe(false);
    await t.ben.session.transaction(async (tx) => {
      const jobs = (await tx.read<{ offered: { ref: string; terms: string }[] }>(JOBS_COLLECTION))!;
      tx.write(JOBS_COLLECTION, { ...jobs, offered: jobs.offered.map((o) => (o.ref === a.ref ? { ...o, terms: Buffer.from(longer).toString("base64url") } : o)) });
    });
    rewriteJobAccepted(t, a.offerId, "terms", `${termsHash(longer)}field.private`);
    expect(await exportHandoff(t.ben.offers, { side: "business", ref: a.ref })).toEqual({ ok: false, reason: "no_words" });
    // Twin: the strict words, with the record's terms their own hash again, are sealed.
    await t.ben.session.transaction(async (tx) => {
      const jobs = (await tx.read<{ offered: { ref: string; terms: string }[] }>(JOBS_COLLECTION))!;
      tx.write(JOBS_COLLECTION, { ...jobs, offered: jobs.offered.map((o) => (o.ref === a.ref ? { ...o, terms: Buffer.from(a.terms).toString("base64url") } : o)) });
    });
    rewriteJobAccepted(t, a.offerId, "terms", `${termsHash(a.terms)}field.private`);
    expect((await exportHandoff(t.ben.offers, { side: "business", ref: a.ref })).ok).toBe(true);
  });

  it("the record's own partner id decides: a record with partner 0 exports nothing, whatever was kept", async () => {
    const t = await pair();
    const a = await accepted(t);
    rewriteJobAccepted(t, a.offerId, "partner", "0u16.private");
    expect((await loadStore(t.ben.session))!.jobs.offered.find((o) => o.ref === a.ref)!.partner).toBe(PARTNER);
    expect(await exportHandoff(t.ben.offers, { side: "business", ref: a.ref })).toEqual({ ok: false, reason: "no_partner" });
    rewriteJobAccepted(t, a.offerId, "partner", `${PARTNER}u16.private`);
    expect((await exportHandoff(t.ben.offers, { side: "business", ref: a.ref })).ok).toBe(true);
  });

  it("an offer whose id is read but which is not accepted yet exports nothing, even with its id kept", async () => {
    const t = await pair();
    expect(await sendOffer(t.ben.offers, t.benId, offerOf(14, { partner: PARTNER, seed: 6 }))).toMatchObject({ ok: true });
    expect((await checkOffersSent(t.ben.offers)).ok).toBe(true);
    const o = (await loadStore(t.ben.session))!.jobs.offered[0]!;
    expect(o.offerId).not.toBeNull();
    expect(o.accepted).toBe(false);
    expect(await exportHandoff(t.ben.offers, { side: "business", ref: o.ref })).toEqual({ ok: false, reason: "not_accepted" });
    expect(businessCanExport(o)).toBe("not_accepted");
  });

  it("an acceptor's job kept from its ticket alone (no words, no hand-off kept) takes the words from the conversation", async () => {
    const t = await pair();
    const a = await accepted(t);
    await t.ana.session.transaction(async (tx) => {
      const jobs = (await tx.read<{ received: Record<string, unknown>[] }>(JOBS_COLLECTION))!;
      tx.write(JOBS_COLLECTION, { ...jobs, received: jobs.received.map((r) => ({ ...r, kind: null, partner: null, terms: null, slip: null, onward: null, handoff: null })) });
    });
    expect((await loadStore(t.ana.session))!.jobs.received[0]).toMatchObject({ terms: null, handoff: null });
    const target: ExportTarget = { side: "acceptor", job: a.job };
    const e = made(await exportHandoff(t.ana.offers, target));
    expect(await partnerReads(t, ADDRESS_A, e.file, e.code)).toMatchObject({ ok: true, bytes: a.terms });
    // Twin that fails: with the conversation's words gone too, nothing is sealed.
    await t.ana.session.transaction(async (tx) => {
      for (const name of tx.list()) {
        if (!name.startsWith("conversation.")) continue;
        const c = await tx.read<{ messages: { message: { kind: string } }[] }>(name);
        if (c && Array.isArray(c.messages)) tx.write(name, { ...c, messages: c.messages.filter((m) => m.message.kind !== "offer") });
      }
    });
    expect(await exportHandoff(t.ana.offers, target)).toEqual({ ok: false, reason: "no_words" });
  });
});
