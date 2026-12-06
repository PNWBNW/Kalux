// The posting's three loose ends, against chain's readers over a scripted explorer and wallet's fake
// Shield:
//
//   1. A posting the jobs program's administrator removed: its applications still arrive and open
//      with the kept hiring key, and its page shows them to the business that posted it (and only
//      the word "removed" to anyone else).
//   2. A post given up while it may have landed: clearing it is refused while any try of it can
//      still land, works once the chain is past its last block plus SETTLED_BLOCKS and the posting
//      is not there, and finishes it (keeping its seeds) when it landed after all.
//   3. Two tabs: two sessions on one vault, each with its own write queue and no Web Locks, as two
//      tabs of a browser without them would be. Both press Try again at once: Shield is asked once.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type JobPosting, type PostingId, validateJobPosting } from "@kalux/core";
import { readPosting } from "@kalux/chain";
import { createSerialiser, unlockAccount, vaultContext } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE } from "../account/test_support";
import { ADDRESS_C, fakeChain } from "../messages/test_support";
import { apply, receiveApplications, toApply } from "../apply/service";
import { party } from "../apply/test_support";
import { vaultLease } from "../locks/hold";
import { PostingBody } from "../components/jobs/PostingPage";
import { JOBS } from "../components/jobs/copy";
import { APPLY } from "../components/apply/copy";
import { ApplyModelProvider } from "../components/apply/model";
import { SAMPLE_PICK, loadSample } from "../components/apply/sample";
import { POST_ENDS } from "../components/post/ends_copy";
import { POST } from "../components/post/copy";
import { type PostDeps, POST_WINDOW_BLOCKS, RESEND_WAIT_MS, SETTLED_BLOCKS, clearGivenUp, deliver, discard, loadPostData, postJob, readStanding } from "./service";
import { MAX_TX_IDS, SENDS_COLLECTION } from "./sending";
import type { SendOutcome } from "./jobs_port";
import { fakeJobs, txId } from "./test_support";

const NAMES = {
  "ana-k": { address: ADDRESS_A, kind: "person" },
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
  "ivy-p": { address: ADDRESS_C, kind: "person" },
} as const;

function posting(over: Record<string, unknown> = {}): JobPosting {
  const checked = validateJobPosting({
    title: "Roofer, full time",
    location: "Bend, Oregon",
    description: "Cedar shake and metal roofs.",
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

async function setup() {
  const jobs = fakeJobs(NAMES);
  const letters = fakeChain();
  const cedar = await party(letters, ADDRESS_B, "cedar-roofing", "business", jobs.lookup);
  const ana = await party(letters, ADDRESS_A, "ana-k", "person", jobs.lookup);
  const port = jobs.port(ADDRESS_B);
  const deps: PostDeps = { session: cedar.session, me: cedar.deps.me, chain: jobs.chain, jobs: port, lookup: jobs.lookup, now: cedar.deps.now, random: cedar.deps.random };
  return { jobs, letters, cedar, ana, port, deps };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function kept(session: PostDeps["session"]) {
  const r = await loadPostData(session);
  if (!r.ok) throw new Error(r.reason);
  return r.store;
}

async function anaApplies(s: Setup, postingId: PostingId, note: string) {
  const p = await readPosting(s.jobs.chain, ADDRESS_B, postingId);
  if (!p.ok || !p.value) throw new Error("no posting");
  const out = await apply(s.ana.deps, toApply(p.value), { note, facts: [] });
  if (!out.ok || out.outcome.kind !== "on_chain") throw new Error(JSON.stringify(out));
}

/** A post Shield may have sent that did not land, given up: it waits, kept, until it can be cleared. */
async function givenUp(s: Setup, pending?: string) {
  if (pending) s.jobs.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "time_limit", transactionId: pending }, pending });
  else s.jobs.failNext(ADDRESS_B, { kind: "maybe", detail: "timeout" });
  const out = await postJob(s.deps, posting(), 30);
  if (!out.ok) throw new Error(out.reason);
  expect(await discard(s.deps, out.postingId)).toEqual({ ok: true, kept: true });
  const entry = (await kept(s.cedar.session)).sends.entries[0]!;
  expect(entry).toMatchObject({ status: "given_up", landBy: expect.any(Number) });
  return { postingId: out.postingId, landBy: entry.landBy! };
}

describe("a posting the administrator removed", () => {
  it("still receives applications, which open with the kept hiring key", async () => {
    const s = await setup();
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    await anaApplies(s, out.postingId, "Before it was removed.");
    s.jobs.remove(ADDRESS_B, s.jobs.postings[0]!.id);
    const read = await readPosting(s.jobs.chain, ADDRESS_B, out.postingId);
    expect(read.ok && read.value?.status).toBe("removed");

    const r = await receiveApplications(s.cedar.deps);
    if (!r.ok) throw new Error(r.reason);
    expect(r.report.added).toBe(1);
    // The seeds stay: removal on chain does not touch the vault.
    const store = await kept(s.cedar.session);
    expect(Object.keys(store.keys.hiring)).toEqual([out.postingId]);
    expect(Object.keys(store.keys.kemHiring)).toEqual([out.postingId]);
  });

  it("its page shows the business that posted it the applications it received, and anyone else only that it was removed", async () => {
    const own = await loadSample({ as: "business", absent: false, stage: "idle", posting: SAMPLE_PICK.own, resume: "sample" });
    const worker = await loadSample({ as: "worker", absent: false, stage: "idle", posting: SAMPLE_PICK.own, resume: "sample" });
    const removed = { ...own.posting, stored: "removed" as const, status: "removed" as const };
    const page = (model: typeof own.model | null) =>
      renderToStaticMarkup(
        <ApplyModelProvider value={model}>
          <PostingBody state={{ phase: "ready", posting: removed }} onRetry={() => {}} signedIn={model !== null} />
        </ApplyModelProvider>,
      ).replaceAll("&#x27;", "'");

    const business = page(own.model);
    expect(business).toContain(APPLY.received.heading);
    expect(business).toContain(POST_ENDS.removed.line);
    expect(business).toContain(POST_ENDS.removed.yours);
    expect(business).toContain(own.posting.posting.title);
    // The sample business holds six applications to this posting; each opens from the removed page.
    for (const note of ["Sample: I can start next Monday and have my own tools.", "Sample: weekends only until June, then full time.", "Sample: no resume attached."]) expect(business).toContain(note);
    expect(business).toContain("sample-kim-r");

    for (const other of [page(worker.model), page(null)]) {
      expect(other).toContain(JOBS.posting.removed.title);
      expect(other).toContain(JOBS.posting.removed.line);
      expect(other).not.toContain(APPLY.received.heading);
      expect(other).not.toContain(POST_ENDS.removed.yours);
      expect(other).not.toContain(own.posting.posting.title);
    }
  });
});

describe("clearing a given-up post", () => {
  it("is refused while it may still land, and clears its seeds, line and entry once it cannot", async () => {
    const s = await setup();
    const { postingId, landBy } = await givenUp(s);
    expect(landBy).toBe(s.jobs.height + POST_WINDOW_BLOCKS);

    // Inside the window, and up to SETTLED_BLOCKS past it: refused, with the block it can be cleared from.
    for (const h of [s.jobs.height, landBy, landBy + SETTLED_BLOCKS]) {
      s.jobs.height = h;
      expect(await clearGivenUp(s.deps, postingId)).toEqual({ ok: false, reason: "may_still_land", after: landBy + SETTLED_BLOCKS + 1 });
      const store = await kept(s.cedar.session);
      expect(Object.keys(store.keys.hiring)).toEqual([postingId]);
      expect(Object.keys(store.keys.kemHiring)).toEqual([postingId]);
      expect(store.postings.entries).toHaveLength(1);
    }

    s.jobs.height = landBy + SETTLED_BLOCKS + 1;
    expect(await clearGivenUp(s.deps, postingId)).toEqual({ ok: true, result: "cleared" });
    const store = await kept(s.cedar.session);
    expect([store.keys.hiring, store.keys.kemHiring, store.postings.entries, store.sends.entries]).toEqual([{}, {}, [], []]);
    const standing = await readStanding(s.deps);
    expect(standing.ok && standing.standing.onTheirWay).toBe(0);
    // Nothing was signed to clear it.
    expect(s.port.shield.calls.execute).toHaveLength(1);
  });

  it("a try still held by the network is refused by the program once past its last block, so it is cleared", async () => {
    const s = await setup();
    const id = txId(7);
    const { postingId, landBy } = await givenUp(s, id);
    s.jobs.height = landBy + 1;
    expect(s.jobs.mine(id)).toBe("rejected");
    s.jobs.height = landBy + SETTLED_BLOCKS + 1;
    expect(await clearGivenUp(s.deps, postingId)).toEqual({ ok: true, result: "cleared" });
    expect(s.jobs.postings).toHaveLength(0);
  });

  it("one that landed after all is finished and kept, with its seeds", async () => {
    const s = await setup();
    const id = txId(8);
    const { postingId } = await givenUp(s, id);
    expect(s.jobs.mine(id)).toBe("accepted");
    expect(await clearGivenUp(s.deps, postingId)).toEqual({ ok: true, result: "landed" });
    const store = await kept(s.cedar.session);
    expect(Object.keys(store.keys.hiring)).toEqual([postingId]);
    expect(store.postings.entries).toHaveLength(1);
    expect(store.sends.entries).toEqual([]);
  });

  it("one landed after the clear check began is still kept: the seeds go only when the chain shows it absent", async () => {
    const s = await setup();
    const id = txId(9);
    const { postingId, landBy } = await givenUp(s, id);
    // In a block within its window, while the network has moved far past it.
    expect(s.jobs.mine(id)).toBe("accepted");
    s.jobs.height = landBy + 10 * SETTLED_BLOCKS;
    expect(await clearGivenUp(s.deps, postingId)).toEqual({ ok: true, result: "landed" });
    expect(Object.keys((await kept(s.cedar.session)).keys.hiring)).toEqual([postingId]);
  });

  it("is refused for an entry kept without a last block, and for one not given up", async () => {
    const s = await setup();
    const { postingId } = await givenUp(s);
    // An entry kept before the last block was recorded: nothing shows it never landed.
    await s.cedar.session.transaction(async (tx) => {
      const raw = (await tx.read(SENDS_COLLECTION)) as { v: 1; entries: Record<string, unknown>[] };
      tx.write(SENDS_COLLECTION, { ...raw, entries: raw.entries.map((e) => ({ ...e, landBy: null })) });
    });
    s.jobs.height += 1_000_000;
    expect(await clearGivenUp(s.deps, postingId)).toEqual({ ok: false, reason: "unbounded" });
    expect(Object.keys((await kept(s.cedar.session)).keys.hiring)).toEqual([postingId]);

    const t = await setup();
    t.jobs.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const out = await postJob(t.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    expect(await clearGivenUp(t.deps, out.postingId)).toEqual({ ok: false, reason: "not_given_up" });
  });

  it("is refused when the chain cannot be read, and deletes nothing", async () => {
    const s = await setup();
    const { postingId, landBy } = await givenUp(s);
    s.jobs.height = landBy + SETTLED_BLOCKS + 1;
    const failing = { ...s.deps, chain: { ...s.deps.chain, explorer: { ...s.deps.chain.explorer, latestHeight: async () => ({ ok: false as const, reason: "network" }) } } } as unknown as PostDeps;
    expect(await clearGivenUp(failing, postingId)).toEqual({ ok: false, reason: "chain_unreadable" });
    expect(Object.keys((await kept(s.cedar.session)).keys.hiring)).toEqual([postingId]);
  });

  it("a may-have-landed post past its window is not given up: Try again sends it at once, under the same key", async () => {
    const s = await setup();
    s.jobs.failNext(ADDRESS_B, { kind: "maybe", detail: "timeout" });
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    s.jobs.height += POST_WINDOW_BLOCKS + SETTLED_BLOCKS + 1;
    const again = await deliver(s.deps, out.postingId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(s.port.shield.calls.execute).toHaveLength(2);
    expect(s.jobs.postings).toHaveLength(1);
  });

  it("a give-up once the chain shows the post never landed takes its seeds at once", async () => {
    const s = await setup();
    s.jobs.failNext(ADDRESS_B, { kind: "maybe", detail: "timeout" });
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    s.jobs.height += POST_WINDOW_BLOCKS + SETTLED_BLOCKS + 1;
    expect(await discard(s.deps, out.postingId)).toEqual({ ok: true, kept: false });
    const store = await kept(s.cedar.session);
    expect([store.keys.hiring, store.postings.entries, store.sends.entries]).toEqual([{}, [], []]);
  });
});

/** A second tab on the same account: a session of its own on the same store, with its own write queue and no Web Locks. */
async function secondTab(s: Setup) {
  const ctx = vaultContext({ store: s.cedar.ctx.store, now: s.cedar.ctx.now, serialise: createSerialiser(undefined) });
  const opened = await unlockAccount(ctx, { username: "cedar-roofing", role: "business", passphrase: PASSPHRASE });
  if (!opened.ok) throw new Error(opened.reason);
  return opened.session;
}

/**
 * Each tab's chain, held at its first fresh height read (taken after it read the entry, just before
 * it marks the entry "asking") until every tab has reached it: so both tabs decide from the same
 * entry, the case a lock or the check in the transaction must stop.
 */
function sideBySide(chain: PostDeps["chain"], tabs: number): (() => PostDeps["chain"]) {
  let arrived = 0;
  let open!: () => void;
  const all = new Promise<void>((r) => (open = r));
  return () => {
    let waited = false;
    const explorer = new Proxy(chain.explorer, {
      get(target, key, receiver) {
        const v = Reflect.get(target, key, receiver) as unknown;
        if (key !== "latestHeight" || typeof v !== "function") return typeof v === "function" ? v.bind(target) : v;
        return async (...args: unknown[]) => {
          if (!waited) {
            waited = true;
            if (++arrived === tabs) open();
            await all;
          }
          return (v as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
    return { ...chain, explorer } as PostDeps["chain"];
  };
}

/** Takes the posting out of what the explorer answers, as an index that trails or a stale read would; returns a function that puts it back. */
function hidePosting(s: Setup): () => void {
  const list = s.jobs.postings as unknown as unknown[];
  const hidden = list.splice(0, list.length);
  return () => void list.push(...hidden);
}

describe("a posting the explorer does not show yet", () => {
  it("a given-up post whose transaction the explorer shows accepted is kept, though the posting read absent past its window", async () => {
    const s = await setup();
    const id = txId(11);
    const { postingId, landBy } = await givenUp(s, id);
    expect((await kept(s.cedar.session)).sends.entries[0]!.txIds).toEqual([id]);
    expect(s.jobs.mine(id)).toBe("accepted");
    const show = hidePosting(s);
    s.jobs.height = landBy + SETTLED_BLOCKS + 1;
    expect(await clearGivenUp(s.deps, postingId)).toEqual({ ok: true, result: "landed" });
    const store = await kept(s.cedar.session);
    expect(Object.keys(store.keys.hiring)).toEqual([postingId]);
    expect(Object.keys(store.keys.kemHiring)).toEqual([postingId]);
    expect(store.postings.entries).toHaveLength(1);
    show();
    expect(s.jobs.postings).toHaveLength(1);
  });

  it("an id is kept after a later try that surely failed, and still keeps the key on give-up", async () => {
    const s = await setup();
    const clock = { t: 1_700_000_000_000 };
    const deps: PostDeps = { ...s.deps, now: () => clock.t };
    const id = txId(12);
    s.jobs.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "time_limit", transactionId: id }, pending: id }, { kind: "not_sent", problem: "declined", detail: "declined" });
    const out = await postJob(deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    // After the wait, Try again sends a second try, which Shield's user declines: the last try is now none.
    clock.t += RESEND_WAIT_MS;
    const again = await deliver(deps, out.postingId);
    expect(again.ok && again.outcome.kind).toBe("not_sent");
    const entry = (await kept(s.cedar.session)).sends.entries[0]!;
    expect(entry).toMatchObject({ lastTry: null, mayHaveLanded: true, txIds: [id] });
    // The first try lands; the explorer's posting read trails.
    expect(s.jobs.mine(id)).toBe("accepted");
    const show = hidePosting(s);
    s.jobs.height = entry.landBy! + SETTLED_BLOCKS + 1;
    expect(await discard(deps, out.postingId)).toEqual({ ok: true, kept: true });
    const store = await kept(s.cedar.session);
    expect(Object.keys(store.keys.hiring)).toEqual([out.postingId]);
    expect(store.sends.entries).toEqual([]);
    show();
  });

  it("a transaction the explorer cannot read refuses the clear, and deletes nothing", async () => {
    const s = await setup();
    const id = txId(13);
    const { postingId, landBy } = await givenUp(s, id);
    s.jobs.height = landBy + SETTLED_BLOCKS + 1;
    s.jobs.failing.add(`transaction/confirmed/${id}`);
    expect(await clearGivenUp(s.deps, postingId)).toEqual({ ok: false, reason: "chain_unreadable" });
    expect(Object.keys((await kept(s.cedar.session)).keys.hiring)).toEqual([postingId]);
  });

  it("one absent posting read is not enough: the posting is read a second time before the key is deleted", async () => {
    const s = await setup();
    const id = txId(15);
    const { postingId, landBy } = await givenUp(s, id);
    expect(s.jobs.mine(id)).toBe("accepted");
    // The explorer does not know the transaction, and its first posting read is stale.
    s.jobs.transactions.delete(id);
    const show = hidePosting(s);
    s.jobs.height = landBy + SETTLED_BLOCKS + 1;
    const explorer = new Proxy(s.deps.chain.explorer, {
      get(target, key, receiver) {
        const v = Reflect.get(target, key, receiver) as unknown;
        if (typeof v !== "function") return v;
        if (key !== "transactionStatus") return v.bind(target);
        return async (...args: unknown[]) => {
          // Between the first reading and the second, the posting shows.
          show();
          return (v as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
    const deps = { ...s.deps, chain: { ...s.deps.chain, explorer } } as PostDeps;
    expect(await clearGivenUp(deps, postingId)).toEqual({ ok: true, result: "landed" });
    expect(Object.keys((await kept(s.cedar.session)).keys.hiring)).toEqual([postingId]);
  });

  it("a post tried as many times as ids are kept is not tried again", async () => {
    const s = await setup();
    s.jobs.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    await s.cedar.session.transaction(async (tx) => {
      const raw = (await tx.read(SENDS_COLLECTION)) as { v: 1; entries: Record<string, unknown>[] };
      tx.write(SENDS_COLLECTION, { ...raw, entries: raw.entries.map((e) => ({ ...e, txIds: Array.from({ length: MAX_TX_IDS }, (_, i) => txId(100 + i)) })) });
    });
    expect(await deliver(s.deps, out.postingId)).toEqual({ ok: false, reason: "too_many_tries" });
    expect(s.port.shield.calls.execute).toHaveLength(1);
    expect(POST.refusal.too_many_tries).toMatch(/Nothing was sent/);
  });
});

describe("a give-up while a try is with Shield", () => {
  it("the post stays given up when the try ends, and is never sent again", async () => {
    const s = await setup();
    s.jobs.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    const id = txId(14);
    let release!: (o: SendOutcome) => void;
    let entered!: () => void;
    const inside = new Promise<void>((r) => (entered = r));
    const blocked: PostDeps = {
      ...s.deps,
      jobs: {
        send: () => {
          entered();
          return new Promise<SendOutcome>((r) => (release = r));
        },
      },
    };
    const sending = deliver(blocked, out.postingId);
    await inside;
    // Another tab (no lock here) gives it up while Shield is asking.
    expect(await discard(s.deps, out.postingId)).toEqual({ ok: true, kept: true });
    release({ kind: "maybe", detail: "time_limit", transactionId: id });
    const done = await sending;
    expect(done.ok && done.entry).toMatchObject({ status: "given_up", txIds: [id] });
    const entry = (await kept(s.cedar.session)).sends.entries[0]!;
    expect(entry).toMatchObject({ status: "given_up", mayHaveLanded: true, lastTry: { transactionId: id }, txIds: [id] });
    expect(await deliver(s.deps, out.postingId)).toEqual({ ok: false, reason: "given_up" });
  });

  it("one whose try landed meanwhile is finished, with its key kept", async () => {
    const s = await setup();
    s.jobs.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    let release!: (o: SendOutcome) => void;
    let entered!: () => void;
    const inside = new Promise<void>((r) => (entered = r));
    const sending = deliver({ ...s.deps, jobs: { send: () => (entered(), new Promise<SendOutcome>((r) => (release = r))) } }, out.postingId);
    await inside;
    expect(await discard(s.deps, out.postingId)).toEqual({ ok: true, kept: true });
    release({ kind: "on_chain" });
    await sending;
    const store = await kept(s.cedar.session);
    expect(store.sends.entries).toEqual([]);
    expect(Object.keys(store.keys.hiring)).toEqual([out.postingId]);
  });
});

describe("the words for the loose ends", () => {
  it("say what the code does: another tab at work on the posting, and the block a given-up post can be cleared from", () => {
    expect(POST.refusal.in_progress).not.toMatch(/being sent/);
    expect(POST.refusal.in_progress).toMatch(/sending, giving up, checking or clearing/);
    expect(POST_ENDS.givenUp.line(1_000)).toContain(`cleared from block ${(1_000 + SETTLED_BLOCKS + 1).toLocaleString("en-US")}`);
    expect(POST_ENDS.givenUp.how).toMatch(/reaches that block/);
    expect(POST_ENDS.refusal.may_still_land).not.toMatch(/not yet past/);
  });
});

describe("two tabs on one account", () => {
  it("without any lock, both pressing Try again at once ask Shield once: the check in the vault transaction refuses the second", async () => {
    const s = await setup();
    s.jobs.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    const other = await secondTab(s);
    const chain = sideBySide(s.deps.chain, 2);
    const tabs = [{ ...s.deps, chain: chain() }, { ...s.deps, session: other, chain: chain() }];
    const results = await Promise.all(tabs.map((d) => deliver(d, out.postingId)));
    expect(s.port.shield.calls.execute).toHaveLength(2);
    expect(s.jobs.postings).toHaveLength(1);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    // The second finds the entry marked "asking" by the first, or already finished by it.
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, reason: expect.stringMatching(/^(in_progress|no_entry)$/) });
  });

  it("with the vault lease (a browser without Web Locks), the second tab is answered in_progress and signs nothing", async () => {
    const s = await setup();
    s.jobs.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const out = await postJob(s.deps, posting(), 30);
    if (!out.ok) throw new Error(out.reason);
    const other = await secondTab(s);
    const never = () => () => {};
    const tabs = [
      { ...s.deps, lock: vaultLease(s.cedar.session, { every: never }) },
      { ...s.deps, session: other, lock: vaultLease(other, { every: never }) },
    ];
    const results = await Promise.all(tabs.map((d) => deliver(d, out.postingId)));
    expect(s.port.shield.calls.execute).toHaveLength(2);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, reason: "in_progress" });
  });

  it("two tabs giving up and clearing at once delete the seeds once, and never under a try that landed", async () => {
    const s = await setup();
    const { postingId, landBy } = await givenUp(s);
    s.jobs.height = landBy + SETTLED_BLOCKS + 1;
    const other = await secondTab(s);
    const results = await Promise.all([clearGivenUp(s.deps, postingId), clearGivenUp({ ...s.deps, session: other }, postingId)]);
    expect(results.filter((r) => r.ok)).toEqual([{ ok: true, result: "cleared" }]);
    const store = await kept(s.cedar.session);
    expect([store.keys.hiring, store.postings.entries, store.sends.entries]).toEqual([{}, [], []]);
  });
});
