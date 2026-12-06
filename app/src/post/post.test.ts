// Posting, editing and closing a job through a fake jobs program (chain's readers over a scripted
// explorer, wallet's fake Shield asked before anything lands), and once through the wallet's real
// write path: round trips; both halves of the hiring key kept before Shield is asked, and an
// application sealed by the apply code opening with them, before and after an edit and after a
// close; the refusals decided before signing (over the cap, a name not held, a person's name, a fee
// setting that is not 0); a failed send that leaves no posting and goes again cleanly; a send that
// may have landed; lock and reopen.

import { describe, expect, it } from "vitest";
import { type JobPosting, type PostingId, applicantsCollection, readCollection, validateJobPosting } from "@kalux/core";
import { BLOCKS_PER_DAY, JOBS_PROGRAM, functionSpec, readBusinessPostings, readPosting } from "@kalux/chain";
import { fromBase64Url, hybridOffer } from "@kalux/crypto";
import { checkInputs, createFakeShield, sendWrite } from "@kalux/wallet";
import { unlockAccount } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault, scriptedExplorer } from "../account/test_support";
import { ADDRESS_C, fakeChain } from "../messages/test_support";
import { apply, receiveApplications, toApply } from "../apply/service";
import { party } from "../apply/test_support";
import { jobsOutcomeOf, jobsPort } from "./jobs_port";
import { type PostDeps, POST_WINDOW_BLOCKS, RESEND_WAIT_MS, closeJob, deliver, discard, editJob, landed, loadPostData, measureBody, postJob, readStanding, settle } from "./service";
import { MAX_TX_IDS, SENDS_COLLECTION, parseSends, postingBack } from "./sending";
import { type FakeJobs, fakeJobs, txId } from "./test_support";

const NAMES = {
  "ana-k": { address: ADDRESS_A, kind: "person" },
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
  "ivy-p": { address: ADDRESS_C, kind: "person" },
} as const;

function posting(over: Record<string, unknown> = {}): JobPosting {
  const checked = validateJobPosting({
    title: "Roofer, full time",
    location: "Bend, Oregon",
    description: "Cedar shake and metal roofs.\n\nTwo years on roofs, or willing to learn.",
    fieldOfWork: "roofing",
    jobKind: "full-time",
    placeType: "on-site",
    payType: "hourly",
    currency: "usd",
    payMin: 2800,
    payMax: 3600,
    ...over,
  });
  if (!checked.ok) throw new Error(JSON.stringify(checked));
  return checked.value;
}

async function setup(names: Record<string, { address: string; kind: "person" | "business" }> = NAMES) {
  const jobs = fakeJobs(names);
  const letters = fakeChain();
  const cedar = await party(letters, ADDRESS_B, "cedar-roofing", "business", jobs.lookup);
  const ana = await party(letters, ADDRESS_A, "ana-k", "person", jobs.lookup);
  const port = jobs.port(ADDRESS_B);
  const deps: PostDeps = { session: cedar.session, me: cedar.deps.me, chain: jobs.chain, jobs: port, lookup: jobs.lookup, now: cedar.deps.now, random: cedar.deps.random };
  return { jobs, letters, cedar, ana, port, deps };
}

async function kept(session: PostDeps["session"]) {
  const r = await loadPostData(session);
  if (!r.ok) throw new Error(r.reason);
  return r.store;
}

async function onChain(jobs: FakeJobs, postingId: PostingId, poster = ADDRESS_B) {
  const r = await readPosting(jobs.chain, poster, postingId);
  if (!r.ok) throw new Error(r.reason);
  return r.value;
}

async function applicantsOf(cedar: Awaited<ReturnType<typeof setup>>["cedar"], postingId: PostingId) {
  return cedar.session.transaction(async (tx) => {
    const raw = await tx.read("postings");
    const postings = readCollection("postings", raw);
    if (!postings.ok || postings.value.kind !== "postings") throw new Error("postings");
    const line = postings.value.value.entries.find((p) => p.postingId === postingId);
    if (!line) throw new Error("no line");
    const list = await tx.read(applicantsCollection(line.ref));
    if (list === undefined) return [];
    const r = readCollection(applicantsCollection(line.ref), list);
    if (!r.ok || r.value.kind !== "applicants") throw new Error("list");
    return r.value.value.applicants;
  });
}

/** Ana applies to the posting as the board shows it now. */
async function anaApplies(s: Awaited<ReturnType<typeof setup>>, postingId: PostingId, note: string, asShown?: ReturnType<typeof toApply>) {
  const p = await onChain(s.jobs, postingId);
  if (!p) throw new Error("no posting");
  const shown = asShown ?? toApply(p);
  const out = await apply(s.ana.deps, shown, { note, facts: [] });
  if (!out.ok || out.outcome.kind !== "on_chain") throw new Error(JSON.stringify(out));
}

async function receive(s: Awaited<ReturnType<typeof setup>>) {
  const r = await receiveApplications(s.cedar.deps);
  if (!r.ok) throw new Error(r.reason);
  return r.report;
}

describe("posting a job", () => {
  it("lands on chain as the form gave it, under a fresh hybrid hiring key kept in the vault", async () => {
    const s = await setup();
    const stages: string[] = [];
    const out = await postJob(s.deps, posting(), 21, (st) => stages.push(st));
    expect(out.ok && out.outcome).toEqual({ kind: "on_chain" });
    expect(stages).toEqual(["checking", "asking", "sent"]);
    if (!out.ok) return;

    // Shield was asked once, for the jobs program's post, with inputs of the shapes the program takes.
    expect(s.port.shield.calls.execute).toHaveLength(1);
    const asked = s.port.shield.calls.execute[0]!;
    expect(asked.function).toBe("post");
    expect(checkInputs(functionSpec(JOBS_PROGRAM, "post")!, asked.inputs)).toEqual({ ok: true });

    // The chain has it, read back by chain's own reader.
    const p = await onChain(s.jobs, out.postingId);
    expect(p).not.toBeNull();
    expect(p!.business).toBe("cedar-roofing");
    expect(p!.status).toBe("open");
    expect(p!.posting).toMatchObject({ title: "Roofer, full time", location: "Bend, Oregon", fieldOfWork: "roofing", pay: { type: "hourly", currency: "usd", minCents: 2800, maxCents: 3600 } });
    expect(p!.expiresAt - p!.postedAt).toBe(21 * BLOCKS_PER_DAY);

    // The vault keeps both private halves, the posting's line, and no send entry.
    const store = await kept(s.cedar.session);
    const pair = store.keys.hiring[out.postingId]!;
    const seed = fromBase64Url(store.keys.kemHiring[out.postingId]!)!;
    expect(seed).toHaveLength(64);
    expect(fromBase64Url(pair.scalar)).toHaveLength(32);
    // The key on chain is the one kept: the P-256 public key and the ML-KEM key of the kept seed.
    expect(Array.from(p!.hiringOffer)).toEqual(Array.from(hybridOffer(fromBase64Url(pair.publicKey)!, seed)));
    expect(store.postings.entries).toMatchObject([{ postingId: out.postingId, title: "Roofer, full time" }]);
    expect(store.sends.entries).toEqual([]);
    expect(s.jobs.openCount(ADDRESS_B)).toBe(1);
  });

  it("keeps both halves of the key before Shield is asked, and an application sealed to it opens with them", async () => {
    const s = await setup();
    let seen: Awaited<ReturnType<typeof kept>> | null = null;
    const watching = {
      send: async (call: Parameters<typeof s.port.send>[0], onStage?: Parameters<typeof s.port.send>[1]) => {
        seen = await kept(s.cedar.session);
        return s.port.send(call, onStage);
      },
    };
    const out = await postJob({ ...s.deps, jobs: watching }, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    const before = seen as unknown as Awaited<ReturnType<typeof kept>>;
    expect(Object.keys(before.keys.hiring)).toEqual([out.postingId]);
    expect(Object.keys(before.keys.kemHiring)).toEqual([out.postingId]);
    expect(before.postings.entries.map((p) => p.postingId)).toEqual([out.postingId]);
    expect(before.sends.entries).toMatchObject([{ postingId: out.postingId, action: "post", status: "asking", mayHaveLanded: false }]);

    await anaApplies(s, out.postingId, "Five years on cedar roofs.");
    const report = await receive(s);
    expect(report).toMatchObject({ added: 1, noKey: 0, ignored: 0 });
    const list = await applicantsOf(s.cedar, out.postingId);
    expect(list).toHaveLength(1);
  });

  it("measures the body as the program holds it, and refuses one that does not fit before anything is made", async () => {
    const s = await setup();
    const m = await measureBody(posting());
    expect(m.ok && m.bytes).toBeGreaterThan(0);
    expect(m.ok && m.bytes).toBeLessThanOrEqual(1488);
    const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!$%&*+;=?@^_~";
    let x = 7;
    const noisy = Array.from({ length: 2000 }, () => alphabet[(x = (x * 48271) % 2147483647) % alphabet.length]).join("");
    const big = posting({ title: "A".repeat(100), location: "B".repeat(100), description: noisy });
    expect(await measureBody(big)).toEqual({ ok: false, reason: "body_too_long" });
    expect(await postJob(s.deps, big, 30)).toEqual({ ok: false, reason: "body_too_long" });
    expect(s.port.shield.calls.execute).toEqual([]);
    const store = await kept(s.cedar.session);
    expect(store.keys.hiring).toEqual({});
  });
});

describe("refused before signing", () => {
  async function refusedWith(s: Awaited<ReturnType<typeof setup>>, reason: string, deps = s.deps) {
    const before = s.port.shield.calls.execute.length;
    expect(await postJob(deps, posting(), 30)).toEqual({ ok: false, reason });
    expect(s.port.shield.calls.execute.length).toBe(before);
  }

  it("at the cap of open postings, counting posts still on their way", async () => {
    const s = await setup();
    s.jobs.openCap = 2n;
    expect((await postJob(s.deps, posting(), 30)).ok).toBe(true);
    // A second one fails to send but may still land: it counts.
    s.jobs.failNext(ADDRESS_B, { kind: "maybe", detail: "unknown" });
    const second = await postJob(s.deps, posting({ title: "Second" }), 30);
    expect(second.ok && second.outcome.kind).toBe("maybe");
    await refusedWith(s, "over_cap");
    const standing = await readStanding(s.deps);
    expect(standing.ok && standing.standing).toMatchObject({ openCap: 2, openOnChain: 1, onTheirWay: 1 });
    const store = await kept(s.cedar.session);
    expect(store.postings.entries).toHaveLength(2);
    expect(Object.keys(store.keys.hiring)).toHaveLength(2);
  });

  it("when the account's name is held by another account, or nobody", async () => {
    const s = await setup({ ...NAMES, "cedar-roofing": { address: ADDRESS_C, kind: "business" } });
    await refusedWith(s, "name_not_held");
    s.jobs.names.delete("cedar-roofing");
    await refusedWith(s, "name_not_held");
    expect((await kept(s.cedar.session)).keys.hiring).toEqual({});
  });

  it("when the name is a person's", async () => {
    const s = await setup({ ...NAMES, "cedar-roofing": { address: ADDRESS_B, kind: "person" } });
    await refusedWith(s, "person_name");
  });

  it("when the posting fee setting is not 0", async () => {
    const s = await setup();
    s.jobs.postingFee = 1n;
    await refusedWith(s, "fee_not_zero");
    s.jobs.postingFee = 0n;
    expect((await postJob(s.deps, posting(), 30)).ok).toBe(true);
  });

  it("when the account is not a business, the days are out of range, the programs are absent, or the chain cannot be read", async () => {
    const s = await setup();
    await refusedWith(s, "not_a_business", { ...s.deps, me: { ...s.deps.me, kind: "person" } });
    for (const days of [0, 31, 1.5]) expect(await postJob(s.deps, posting(), days)).toEqual({ ok: false, reason: "bad_days" });
    const { explorer } = scriptedExplorer();
    await refusedWith(s, "not_live", { ...s.deps, chain: { explorer } });
    await readStanding(s.deps);
    const cap = s.jobs.asked.find((p) => p.endsWith("/settings/0u8"));
    if (!cap) throw new Error("the cap was not read");
    s.jobs.failing.add(cap);
    await refusedWith(s, "chain_unreadable");
    expect((await kept(s.cedar.session)).keys.hiring).toEqual({});
  });

  it("when Shield is asked through the wallet's real write path while the jobs program is not in the table", async () => {
    const s = await setup();
    const fake = createFakeShield({ connect: ["approve"], execute: [{ value: { transactionId: "at1x" } }] });
    const { explorer } = scriptedExplorer();
    const jobs = jobsPort((r) => sendWrite({ port: fake, explorer }, r));
    const out = await postJob({ ...s.deps, jobs }, posting(), 30);
    expect(out.ok && out.outcome).toMatchObject({ kind: "not_sent", problem: "refused", detail: "not_in_table" });
    expect(fake.calls.execute).toEqual([]);
    if (!out.ok) return;
    // Kept as not sent, with its key, until it is tried again or given up.
    expect((await kept(s.cedar.session)).sends.entries).toMatchObject([{ status: "failed", problem: "refused", mayHaveLanded: false }]);
    expect(await discard(s.deps, out.postingId)).toEqual({ ok: true, kept: false });
    const store = await kept(s.cedar.session);
    expect([store.keys.hiring, store.keys.kemHiring, store.postings.entries, store.sends.entries]).toEqual([{}, {}, [], []]);
  });
});

describe("a send that fails", () => {
  it("leaves no posting, keeps the key, and goes again cleanly under the same id and key", async () => {
    const s = await setup();
    s.jobs.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const out = await postJob(s.deps, posting(), 30);
    expect(out.ok && out.outcome).toMatchObject({ kind: "not_sent", problem: "declined" });
    if (!out.ok) return;
    expect(s.jobs.postings).toEqual([]);
    expect(await onChain(s.jobs, out.postingId)).toBeNull();
    const list = await readBusinessPostings(s.jobs.chain, ADDRESS_B, { size: 10 });
    expect(list.ok && [list.value.total, list.value.entries]).toEqual([0, []]);
    const after = await kept(s.cedar.session);
    expect(after.sends.entries).toMatchObject([{ postingId: out.postingId, status: "failed", problem: "declined", mayHaveLanded: false }]);
    const keyBefore = after.keys.hiring[out.postingId];

    const again = await deliver(s.deps, out.postingId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(s.jobs.postings).toHaveLength(1);
    const store = await kept(s.cedar.session);
    expect(store.keys.hiring[out.postingId]).toEqual(keyBefore);
    expect(store.sends.entries).toEqual([]);
    expect(store.postings.entries).toHaveLength(1);
    // The posting on chain carries the kept key.
    const p = await onChain(s.jobs, out.postingId);
    expect(Array.from(p!.hiringOffer)).toEqual(Array.from(hybridOffer(fromBase64Url(keyBefore!.publicKey)!, fromBase64Url(store.keys.kemHiring[out.postingId]!)!)));
  });

  it("checks the chain again before a retry, and refuses it there when the chain now says no", async () => {
    const s = await setup();
    s.jobs.failNext(ADDRESS_B, { kind: "not_sent", problem: "wallet_failed", detail: "x" });
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    s.jobs.postingFee = 5n;
    expect(await deliver(s.deps, out.postingId)).toEqual({ ok: false, reason: "fee_not_zero" });
    expect(s.port.shield.calls.execute).toHaveLength(1);
    expect((await kept(s.cedar.session)).sends.entries).toMatchObject([{ status: "failed", problem: "refused", detail: "fee_not_zero" }]);
  });

  it("given up, takes the key, the line and the entry away together", async () => {
    const s = await setup();
    s.jobs.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    expect(await discard(s.deps, out.postingId)).toEqual({ ok: true, kept: false });
    const store = await kept(s.cedar.session);
    expect([store.keys.hiring, store.keys.kemHiring, store.postings.entries, store.sends.entries]).toEqual([{}, {}, [], []]);
    expect(await deliver(s.deps, out.postingId)).toEqual({ ok: false, reason: "no_entry" });
  });

  it("that may have landed: is looked for on chain before anything is sent again, and never sent twice", async () => {
    const s = await setup();
    s.jobs.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "timeout" }, lands: true });
    const out = await postJob(s.deps, posting(), 30);
    expect(out.ok && out.outcome.kind).toBe("maybe");
    if (!out.ok) return;
    expect((await kept(s.cedar.session)).sends.entries).toMatchObject([{ status: "failed", problem: "uncertain", mayHaveLanded: true }]);
    const entry = (await kept(s.cedar.session)).sends.entries[0]!;
    expect(await landed(s.deps, entry)).toBe(true);
    const again = await deliver(s.deps, out.postingId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(s.port.shield.calls.execute).toHaveLength(1);
    expect(s.jobs.postings).toHaveLength(1);
    expect((await kept(s.cedar.session)).sends.entries).toEqual([]);
  });

  it("that may have landed and is given up: the entry stays as given up, with the key and line, until it can be cleared", async () => {
    const s = await setup();
    s.jobs.failNext(ADDRESS_B, { kind: "maybe", detail: "timeout" });
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    expect(await discard(s.deps, out.postingId)).toEqual({ ok: true, kept: true });
    const store = await kept(s.cedar.session);
    expect(Object.keys(store.keys.hiring)).toEqual([out.postingId]);
    expect(store.postings.entries).toHaveLength(1);
    expect(store.sends.entries).toMatchObject([{ postingId: out.postingId, status: "given_up", mayHaveLanded: true, landBy: s.jobs.height + POST_WINDOW_BLOCKS }]);
    // It may still land, so it still counts toward the cap, and it is never sent again.
    const standing = await readStanding(s.deps);
    expect(standing.ok && standing.standing.onTheirWay).toBe(1);
    expect(await deliver(s.deps, out.postingId)).toEqual({ ok: false, reason: "given_up" });
    expect(s.port.shield.calls.execute).toHaveLength(1);
  });

  it("left asking when the page went away: settled once it is seen on chain", async () => {
    const s = await setup();
    s.jobs.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "gone" }, lands: true });
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    expect(await settle(s.deps)).toEqual({ finished: 1 });
    expect((await kept(s.cedar.session)).sends.entries).toEqual([]);
    expect(await settle(s.deps)).toEqual({ finished: 0 });
  });

  it("is not sent by a second tab while the first holds its lock", async () => {
    const s = await setup();
    s.jobs.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    const busy = (async () => ({ held: false as const })) as unknown as NonNullable<PostDeps["lock"]>;
    expect(await deliver({ ...s.deps, lock: busy }, out.postingId)).toEqual({ ok: false, reason: "in_progress" });
    expect(await discard({ ...s.deps, lock: busy }, out.postingId)).toEqual({ ok: false, reason: "in_progress" });
    expect(s.port.shield.calls.execute).toHaveLength(1);
  });
});

describe("editing a posting", () => {
  it("changes its words, facts and days, keeps the same hiring key, and applications before and after open", async () => {
    const s = await setup();
    const out = await postJob(s.deps, posting(), 10);
    if (!out.ok) throw new Error(out.reason);
    const before = s.jobs.postings[0]!;
    const [keyBefore, kemBefore] = [before.hiringKey, before.kem];
    await anaApplies(s, out.postingId, "Before the edit.");

    s.jobs.height += 100;
    const stages: string[] = [];
    const edited = await editJob(s.deps, out.postingId, posting({ title: "Roofer, cedar shake", payMax: 4000 }), 20, (st) => stages.push(st));
    expect(edited.ok && edited.outcome).toEqual({ kind: "on_chain" });
    expect(stages).toEqual(["checking", "asking", "sent"]);
    const asked = s.port.shield.calls.execute[1]!;
    expect(asked.function).toBe("update");
    expect(checkInputs(functionSpec(JOBS_PROGRAM, "update")!, asked.inputs)).toEqual({ ok: true });

    const p = await onChain(s.jobs, out.postingId);
    expect(p!.posting).toMatchObject({ title: "Roofer, cedar shake", pay: { maxCents: 4000 } });
    expect(p!.expiresAt).toBe(s.jobs.height + 20 * BLOCKS_PER_DAY);
    expect([s.jobs.postings[0]!.hiringKey, s.jobs.postings[0]!.kem]).toEqual([keyBefore, kemBefore]);
    const store = await kept(s.cedar.session);
    expect(store.postings.entries).toMatchObject([{ postingId: out.postingId, title: "Roofer, cedar shake" }]);
    expect(Object.keys(store.keys.hiring)).toEqual([out.postingId]);

    // A second applicant would be refused as Ana's repeat; Ana's first and Ivy's (sealed after) both open.
    const ivy = await party(s.letters, ADDRESS_C, "ivy-p", "person", s.jobs.lookup);
    const shown = toApply(p!);
    const sent = await apply(ivy.deps, shown, { note: "After the edit.", facts: [] });
    expect(sent.ok && sent.outcome).toEqual({ kind: "on_chain" });
    expect(await receive(s)).toMatchObject({ added: 2, noKey: 0, ignored: 0 });
    expect(await applicantsOf(s.cedar, out.postingId)).toHaveLength(2);
  });

  it("is refused before signing: not open, expired, someone else's, no key on this device, a change already on its way", async () => {
    const s = await setup();
    const out = await postJob(s.deps, posting(), 1);
    if (!out.ok) throw new Error(out.reason);
    const n = s.port.shield.calls.execute.length;

    // Another device of the same business, without the key.
    const other = await party(s.letters, ADDRESS_B, "cedar-roofing", "business", s.jobs.lookup, memoryVault());
    expect(await editJob({ ...s.deps, session: other.session }, out.postingId, posting(), 5)).toEqual({ ok: false, reason: "no_key" });
    // Someone else's posting id is not found under this account.
    expect(await editJob({ ...s.deps, me: { ...s.deps.me, address: ADDRESS_C } }, out.postingId, posting(), 5)).toEqual({ ok: false, reason: "no_posting" });

    // A change on its way.
    s.jobs.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const failed = await editJob(s.deps, out.postingId, posting({ title: "New" }), 5);
    expect(failed.ok && failed.outcome.kind).toBe("not_sent");
    expect(await editJob(s.deps, out.postingId, posting({ title: "Newer" }), 5)).toEqual({ ok: false, reason: "pending" });
    expect(await closeJob(s.deps, out.postingId)).toEqual({ ok: false, reason: "pending" });
    expect(await discard(s.deps, out.postingId)).toEqual({ ok: true, kept: false });
    // Given up, an edit leaves the posting and its key as they were.
    expect(Object.keys((await kept(s.cedar.session)).keys.hiring)).toEqual([out.postingId]);
    expect((await onChain(s.jobs, out.postingId))!.posting.title).toBe("Roofer, full time");

    // Expired: edit refused, close still allowed.
    s.jobs.height += BLOCKS_PER_DAY * 10;
    expect(await editJob(s.deps, out.postingId, posting(), 5)).toEqual({ ok: false, reason: "expired" });
    expect(s.port.shield.calls.execute.length).toBe(n + 1);
    expect((await closeJob(s.deps, out.postingId)).ok).toBe(true);
    expect(await editJob(s.deps, out.postingId, posting(), 5)).toEqual({ ok: false, reason: "not_open" });
  });

  it("is refused when the name has passed to another account", async () => {
    const s = await setup();
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    s.jobs.names.set("cedar-roofing", { address: ADDRESS_C, kind: "business" });
    expect(await editJob(s.deps, out.postingId, posting(), 5)).toEqual({ ok: false, reason: "name_not_held" });
    // Closing needs no name: a business that gave its name up can still close.
    expect((await closeJob(s.deps, out.postingId)).ok).toBe(true);
  });
});

describe("closing a posting", () => {
  it("is public and permanent, frees a place under the cap, and applications received before it stay readable", async () => {
    const s = await setup();
    s.jobs.openCap = 1n;
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    await anaApplies(s, out.postingId, "Sent while open.");
    const shownWhileOpen = toApply((await onChain(s.jobs, out.postingId))!);
    expect(await postJob(s.deps, posting({ title: "Another" }), 30)).toEqual({ ok: false, reason: "over_cap" });

    const stages: string[] = [];
    const closed = await closeJob(s.deps, out.postingId, (st) => stages.push(st));
    expect(closed.ok && closed.outcome).toEqual({ kind: "on_chain" });
    expect(stages).toEqual(["checking", "asking", "sent"]);
    expect(checkInputs(functionSpec(JOBS_PROGRAM, "close")!, s.port.shield.calls.execute.at(-1)!.inputs)).toEqual({ ok: true });
    const p = await onChain(s.jobs, out.postingId);
    expect([p!.stored, p!.status]).toEqual(["closed", "closed"]);
    expect(s.jobs.openCount(ADDRESS_B)).toBe(0);
    expect(await closeJob(s.deps, out.postingId)).toEqual({ ok: false, reason: "not_open" });

    // The key and the line stay, so the application sent while it was open is read after the close.
    const store = await kept(s.cedar.session);
    expect(Object.keys(store.keys.hiring)).toEqual([out.postingId]);
    expect(Object.keys(store.keys.kemHiring)).toEqual([out.postingId]);
    expect(store.postings.entries).toHaveLength(1);
    expect(await receive(s)).toMatchObject({ added: 1, noKey: 0 });

    // One sent after the close by a page that read it while open (or by another app) still opens.
    const ivy = await party(s.letters, ADDRESS_C, "ivy-p", "person", s.jobs.lookup);
    const late = await apply(ivy.deps, shownWhileOpen, { note: "Sent after the close.", facts: [] });
    expect(late.ok && late.outcome).toEqual({ kind: "on_chain" });
    expect(await receive(s)).toMatchObject({ added: 1, noKey: 0 });
    expect(await applicantsOf(s.cedar, out.postingId)).toHaveLength(2);

    // A place under the cap is free again.
    expect((await postJob(s.deps, posting({ title: "Another" }), 30)).ok).toBe(true);
  });

  it("is refused for a posting the admin removed", async () => {
    const s = await setup();
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    s.jobs.remove(ADDRESS_B, s.jobs.postings[0]!.id);
    expect(await closeJob(s.deps, out.postingId)).toEqual({ ok: false, reason: "removed" });
    expect(await editJob(s.deps, out.postingId, posting(), 5)).toEqual({ ok: false, reason: "removed" });
  });
});

describe("lock and reopen", () => {
  it("keeps the seeds, the lines and a failed send, and the send goes from the reopened vault", async () => {
    const s = await setup();
    const first = await postJob(s.deps, posting(), 30);
    if (!first.ok) throw new Error(first.reason);
    s.jobs.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const second = await postJob(s.deps, posting({ title: "Second" }), 30);
    if (!second.ok) throw new Error(second.reason);
    const before = await kept(s.cedar.session);

    const back = await unlockAccount(s.cedar.ctx, { username: s.cedar.username, role: "business", passphrase: PASSPHRASE });
    if (!back.ok) throw new Error(back.reason);
    const after = await kept(back.session);
    expect(after.keys.hiring).toEqual(before.keys.hiring);
    expect(after.keys.kemHiring).toEqual(before.keys.kemHiring);
    expect(after.postings).toEqual(before.postings);
    expect(after.sends).toEqual(before.sends);

    const again = await deliver({ ...s.deps, session: back.session }, second.postingId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(s.jobs.postings).toHaveLength(2);
    // An application to either posting opens from the reopened vault.
    await anaApplies(s, second.postingId, "After reopening.");
    const r = await receiveApplications({ ...s.cedar.deps, session: back.session });
    expect(r.ok && r.report).toMatchObject({ added: 1, noKey: 0 });
  });
});

describe("what is kept about a send", () => {
  it("is read back strictly: a damaged collection is refused, and nothing is sent from it", async () => {
    const s = await setup();
    expect(parseSends(undefined)).toEqual({ v: 1, entries: [] });
    for (const bad of [null, [], { v: 2, entries: [] }, { v: 1, entries: [{}] }, { v: 1, entries: [], extra: 1 }]) expect(parseSends(bad)).toBeNull();
    expect(postingBack({ ...posting(), title: "  spaced  " })).toBeNull();
    expect(postingBack(posting())).toEqual(posting());
    // The currency is kept with the pay and read back with it; pay kept with no currency, or a
    // currency this app does not offer, is refused, so nothing is sent from it.
    const kept = posting();
    expect(postingBack({ ...kept, pay: { type: "hourly", minCents: 2800, maxCents: 3600 } })).toBeNull();
    expect(postingBack({ ...kept, pay: { ...kept.pay, currency: "usdcx" } })).toBeNull();
    expect(postingBack({ ...kept, pay: { ...kept.pay, currency: "none" } })).toBeNull();
    const hidden = posting({ payType: "not-shown", currency: undefined, payMin: undefined, payMax: undefined });
    expect(hidden.pay).toEqual({ type: "not-shown", currency: "none", minCents: 0, maxCents: 0 });
    expect(postingBack(hidden)).toEqual(hidden);
    expect(postingBack({ ...hidden, pay: { ...hidden.pay, currency: "usd" } })).toBeNull();
    await s.cedar.session.transaction(async (tx) => tx.write(SENDS_COLLECTION, { v: 1, entries: "nope" }));
    expect(await postJob(s.deps, posting(), 30)).toEqual({ ok: false, reason: "damaged" });
    expect(s.port.shield.calls.execute).toEqual([]);
  });
});

/** A clock the test moves by hand, for the wait before a try that may still land is sent again. */
function handClock(start = 1_700_000_000_000) {
  const clock = { t: start, now: () => clock.t };
  return clock;
}

describe("a try that may still be on its way", () => {
  it("a post Shield sent and the chain does not have yet is not signed again; once in a block, it is finished", async () => {
    const s = await setup();
    const clock = handClock();
    const deps: PostDeps = { ...s.deps, now: clock.now };
    const id = txId(1);
    s.jobs.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "time_limit", transactionId: id }, pending: id });
    const out = await postJob(deps, posting(), 30);
    expect(out.ok && out.outcome.kind).toBe("maybe");
    if (!out.ok) return;
    expect((await kept(s.cedar.session)).sends.entries).toMatchObject([{ lastTry: { transactionId: id }, mayHaveLanded: true }]);
    // Not in a block yet: nothing is signed, even after the wait, since the explorer knows the id.
    expect(await deliver(deps, out.postingId)).toEqual({ ok: false, reason: "still_pending" });
    expect(s.port.shield.calls.execute).toHaveLength(1);
    expect(s.jobs.mine(id)).toBe("accepted");
    expect(await deliver(deps, out.postingId)).toEqual({ ok: true, postingId: out.postingId, outcome: { kind: "on_chain" }, entry: null });
    expect(s.port.shield.calls.execute).toHaveLength(1);
    expect(s.jobs.postings).toHaveLength(1);
    expect((await kept(s.cedar.session)).sends.entries).toEqual([]);
  });

  it("a try the chain rejected is sent again at once, under the same id and key", async () => {
    const s = await setup();
    const clock = handClock();
    const deps: PostDeps = { ...s.deps, now: clock.now };
    const id = txId(2);
    s.jobs.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "time_limit", transactionId: id }, pending: id });
    const out = await postJob(deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    // The chain refuses it when it is mined (the fee setting moved meanwhile), then the setting is 0 again.
    s.jobs.postingFee = 5n;
    expect(s.jobs.mine(id)).toBe("rejected");
    s.jobs.postingFee = null;
    const again = await deliver(deps, out.postingId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(s.port.shield.calls.execute).toHaveLength(2);
    expect(s.port.shield.calls.execute[1]!.inputs).toEqual(s.port.shield.calls.execute[0]!.inputs);
  });

  it("without a transaction id, waits the set time after Shield was asked before it can send again", async () => {
    const s = await setup();
    const clock = handClock();
    const deps: PostDeps = { ...s.deps, now: clock.now };
    s.jobs.failNext(ADDRESS_B, { kind: "maybe", detail: "wallet_error" });
    const out = await postJob(deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    clock.t += RESEND_WAIT_MS - 1;
    expect(await deliver(deps, out.postingId)).toEqual({ ok: false, reason: "still_pending" });
    expect(s.port.shield.calls.execute).toHaveLength(1);
    clock.t += 1;
    const again = await deliver(deps, out.postingId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(s.port.shield.calls.execute).toHaveLength(2);
  });

  it("left asking when the page went away: waits from when Shield was asked", async () => {
    const s = await setup();
    const clock = handClock();
    const deps: PostDeps = { ...s.deps, now: clock.now };
    const gone = { send: () => new Promise<never>(() => {}) };
    void postJob({ ...deps, jobs: gone }, posting(), 30);
    await new Promise((r) => setTimeout(r, 200));
    const entry = (await kept(s.cedar.session)).sends.entries[0]!;
    expect(entry).toMatchObject({ status: "asking", lastTry: { at: clock.t, transactionId: null } });
    expect(await deliver(deps, entry.postingId)).toEqual({ ok: false, reason: "still_pending" });
    clock.t += RESEND_WAIT_MS;
    const again = await deliver(deps, entry.postingId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
  });
});

describe("a renewal: the same words, more days", () => {
  async function renewal() {
    const s = await setup();
    const clock = handClock();
    const deps: PostDeps = { ...s.deps, now: clock.now };
    const out = await postJob(deps, posting(), 5);
    if (!out.ok) throw new Error(out.reason);
    const before = await onChain(s.jobs, out.postingId);
    s.jobs.height += 1000;
    return { ...s, clock, deps, postingId: out.postingId, before: before! };
  }

  it("that came back unknown and did not land is not called on chain, and Try again sends it", async () => {
    const r = await renewal();
    r.jobs.failNext(ADDRESS_B, { kind: "maybe", detail: "time_limit" });
    const ed = await editJob(r.deps, r.postingId, posting(), 30);
    expect(ed.ok && ed.outcome.kind).toBe("maybe");
    const entry = (await kept(r.cedar.session)).sends.entries[0]!;
    expect(entry).toMatchObject({ action: "update", baseUpdatedAt: r.before.updatedAt });
    expect(await landed(r.deps, entry)).toBe(false);
    expect(await settle(r.deps)).toEqual({ finished: 0 });
    expect(await deliver(r.deps, r.postingId)).toEqual({ ok: false, reason: "still_pending" });
    r.clock.t += RESEND_WAIT_MS;
    const again = await deliver(r.deps, r.postingId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(r.port.shield.calls.execute).toHaveLength(3);
    const after = await onChain(r.jobs, r.postingId);
    expect(after!.expiresAt).toBe(r.jobs.height + 30 * BLOCKS_PER_DAY);
    expect(after!.expiresAt).toBeGreaterThan(r.before.expiresAt);
  });

  it("that came back unknown and landed is finished without sending", async () => {
    const r = await renewal();
    r.jobs.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "time_limit" }, lands: true });
    const ed = await editJob(r.deps, r.postingId, posting(), 30);
    expect(ed.ok && ed.outcome.kind).toBe("maybe");
    const again = await deliver(r.deps, r.postingId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(r.port.shield.calls.execute).toHaveLength(2);
    expect((await kept(r.cedar.session)).sends.entries).toEqual([]);
  });

  it("is not finished by a second tab while Shield is still asking", async () => {
    const r = await renewal();
    let settled: unknown;
    const watching = {
      send: async (call: Parameters<typeof r.port.send>[0], stage?: Parameters<typeof r.port.send>[1]) => {
        settled = await settle(r.deps);
        return r.port.send(call, stage);
      },
    };
    const ed = await editJob({ ...r.deps, jobs: watching }, r.postingId, posting(), 30);
    expect(settled).toEqual({ finished: 0 });
    expect(ed.ok && ed.outcome.kind).toBe("on_chain");
    expect((await onChain(r.jobs, r.postingId))!.expiresAt).toBe(r.jobs.height + 30 * BLOCKS_PER_DAY);
  });
});

describe("the vault refusing the record after Shield was asked", () => {
  it("does not throw: the outcome is returned, and the entry stays asking to be looked for later", async () => {
    const s = await setup();
    let sent = false;
    const watching = {
      send: async (call: Parameters<typeof s.port.send>[0], stage?: Parameters<typeof s.port.send>[1]) => {
        const o = await s.port.send(call, stage);
        sent = true;
        return o;
      },
    };
    const session: PostDeps["session"] = {
      transaction: ((work: never) => {
        if (sent) throw new Error("LOCKED");
        return s.cedar.session.transaction(work);
      }) as PostDeps["session"]["transaction"],
    };
    const out = await postJob({ ...s.deps, session, jobs: watching }, posting(), 30);
    expect(out.ok && out.outcome).toEqual({ kind: "on_chain" });
    expect(out.ok && out.entry).toBeNull();
    expect(s.jobs.postings).toHaveLength(1);
    expect((await kept(s.cedar.session)).sends.entries).toMatchObject([{ status: "asking" }]);
    expect(await settle(s.deps)).toEqual({ finished: 1 });
  });
});

describe("the jobs outcome", () => {
  it("keeps the transaction id of an unknown answer, and none for a wallet error", () => {
    const id = txId(3);
    expect(jobsOutcomeOf({ outcome: "unknown", handle: "h", transactionId: id, why: "time_limit", checked: [] } as never)).toEqual({ kind: "maybe", detail: "time_limit", transactionId: id });
    expect(jobsOutcomeOf({ outcome: "unknown", handle: "h", transactionId: "at1nope", why: "time_limit", checked: [] } as never)).toEqual({ kind: "maybe", detail: "time_limit", transactionId: null });
    expect(jobsOutcomeOf({ outcome: "wallet_error", message: "x", checked: [] } as never)).toEqual({ kind: "maybe", detail: "wallet_error", transactionId: null });
    expect(jobsOutcomeOf({ outcome: "accepted", handle: "h", transactionId: id, checked: [] } as never)).toEqual({ kind: "on_chain" });
  });

  it("an entry is read back with its last try and, for an edit only, the height it was kept against", async () => {
    const s = await setup();
    const clock = handClock();
    const id = txId(4);
    s.jobs.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "time_limit", transactionId: id }, pending: id });
    const out = await postJob({ ...s.deps, now: clock.now }, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    const raw = await s.cedar.session.transaction((tx) => tx.read(SENDS_COLLECTION));
    const good = JSON.parse(JSON.stringify(raw)) as { v: 1; entries: Record<string, unknown>[] };
    expect(parseSends(good)?.entries[0]).toMatchObject({ lastTry: { at: clock.t, transactionId: id }, baseUpdatedAt: null });
    const variant = (over: Record<string, unknown>) => ({ v: 1, entries: [{ ...good.entries[0], ...over }] });
    expect(parseSends(variant({ lastTry: { at: 1, transactionId: "at1nope" } }))).toBeNull();
    expect(parseSends(variant({ lastTry: { at: 1 } }))).toBeNull();
    expect(parseSends(variant({ baseUpdatedAt: 5 }))).toBeNull();
    expect(parseSends(variant({ action: "update", baseUpdatedAt: null }))).toBeNull();
    expect(parseSends(variant({ action: "update", baseUpdatedAt: 5 }))).toBeNull();
    expect(parseSends(variant({ action: "update", baseUpdatedAt: 5, landBy: null }))).toBeNull();
    expect(parseSends(variant({ action: "update", baseUpdatedAt: 5, landBy: null, txIds: [] }))?.entries[0]).toMatchObject({ baseUpdatedAt: 5, landBy: null, txIds: [] });
    // A post keeps the id of each try Shield gave one for: well formed, each once, at most MAX_TX_IDS.
    expect(parseSends(good)?.entries[0]).toMatchObject({ txIds: [id] });
    expect(parseSends(variant({ txIds: ["at1nope"] }))).toBeNull();
    expect(parseSends(variant({ txIds: [id, id] }))).toBeNull();
    expect(parseSends(variant({ txIds: id }))).toBeNull();
    expect(parseSends(variant({ txIds: Array.from({ length: MAX_TX_IDS + 1 }, (_, i) => txId(50 + i)) }))).toBeNull();
    expect(parseSends(variant({ txIds: Array.from({ length: MAX_TX_IDS }, (_, i) => txId(50 + i)) }))?.entries[0]?.txIds).toHaveLength(MAX_TX_IDS);
    // The post's last block is kept; only a post carries one, and only a post is given up.
    expect(parseSends(good)?.entries[0]).toMatchObject({ landBy: s.jobs.height + POST_WINDOW_BLOCKS });
    expect(parseSends(variant({ landBy: -1 }))).toBeNull();
    expect(parseSends(variant({ landBy: 2 ** 32 }))).toBeNull();
    expect(parseSends(variant({ landBy: "5" }))).toBeNull();
    expect(parseSends(variant({ action: "close", posting: null, days: null, landBy: null, status: "given_up" }))).toBeNull();
    // An entry kept before the bound existed reads with none.
    const { landBy: _none, txIds: _ids, ...older } = good.entries[0]!;
    expect(parseSends({ v: 1, entries: [older] })?.entries[0]).toMatchObject({ landBy: null, txIds: [id] });
    const { txIds: _only, ...noIds } = good.entries[0]!;
    expect(parseSends({ v: 1, entries: [noIds] })).toBeNull();
    const { baseUpdatedAt: _gone, ...without } = good.entries[0]!;
    expect(parseSends({ v: 1, entries: [without] })).toBeNull();
  });
});
