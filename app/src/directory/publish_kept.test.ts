// A publish kept in the vault before Shield is asked (audit finding C3): a publish whose end is not
// known is never sent again under a new id. Try again sends the same id after reading the chain, a
// new publish is refused while the kept one may still land, Give up forgets only what surely never
// reached the network, and the entry survives a lock and reopen. Also the words each outcome gets
// (the directory words nit): a refusal before Shield says nothing was asked of it, and a wallet
// error says whether anything was sent cannot be told.

import type { WriteRequest, WriteResult } from "@kalux/wallet";
import { type VaultTransaction, createAccount, unlockAccount } from "@kalux/vault";
import { describe, expect, it, vi } from "vitest";
import { PASSPHRASE, memoryVault } from "../account/test_support";
import type { HoldLock } from "../locks/hold";
import { FakeDirectory, SAMPLE_ACCOUNTS } from "../components/directory/sample_directory";
import { DIRECTORY } from "../components/directory/copy";
import { nextPage } from "./directory";
import { type ListingDraft, PUBLISH_LOCK, RESEND_WAIT_MS, giveUpPublish, loadKeptEntry, loadPublishing, publishListing, retryPublish } from "./publish";
import { EMPTY_LISTING_SENDS, LISTING_SENDS_COLLECTION, parseListingSends } from "./publishing";
import { memorySession, shieldOver, transactionId, writeDeps } from "./test_support";
import { outcomeOf } from "./writes";

// The pins are the SHA-256 of each program's stand-in text below ("program <id>;" and a newline).
const PINS = await vi.hoisted(async () => {
  const { CARDS_PROGRAM, LISTINGS_PROGRAM, NAMES_PROGRAM } = await import("../../../packages/chain/src/program_names");
  return {
    [NAMES_PROGRAM]: { edition: 1, sha256: "7095c8ac9def705edaff6f2f4a2b5a06acf419ab355970a1d4dc1eb54871e73c" },
    [LISTINGS_PROGRAM]: { edition: 0, sha256: "73841e1d241f08cc4adaf2cb2dd09c0e846f9c2ca72a3bb025b99db6a4c7c9e1" },
    [CARDS_PROGRAM]: { edition: 0, sha256: "aa367e0845ed6f6481cbc71cd5a25ebd91a394fd246f1209597791dc772244b4" },
  };
});
vi.mock("../../../packages/chain/src/deployments", () => ({ DEPLOYMENTS: { testnet: PINS, mainnet: {} } }));

const { CARDS_PROGRAM, LISTINGS_PROGRAM, NAMES_PROGRAM, buildProgramTable } = await import("@kalux/chain");
const TABLE = buildProgramTable("testnet", PINS);
const idOf = (program: typeof NAMES_PROGRAM | typeof LISTINGS_PROGRAM | typeof CARDS_PROGRAM): string => {
  const entry = TABLE[program];
  if (!entry.present) throw new Error("not in the test table");
  return entry.id;
};
const PROGRAMS = Object.fromEntries(([NAMES_PROGRAM, LISTINGS_PROGRAM, CARDS_PROGRAM] as const).map((p) => [idOf(p), { text: `program ${idOf(p)};\n`, edition: PINS[p].edition }]));

const [ME, OTHER] = SAMPLE_ACCOUNTS;
const NAME = "sample-cedar-roofing";
const ME_ = { name: NAME, linked: ME as string };
const DRAFT: ListingDraft = { headline: "Roof repairs", area: "Bend, Oregon", description: "Cedar shake and metal roofs.", takingClients: true };

let seed = 1;
const random = (n: number) => {
  const b = new Uint8Array(n);
  b[0] = seed++;
  b[5] = 0x44;
  return b;
};

function world() {
  const chain = new FakeDirectory({ table: TABLE, programs: PROGRAMS });
  chain.register(NAME, ME, "business", "roofing");
  return chain;
}

async function listed(chain: FakeDirectory): Promise<number> {
  const r = await nextPage(chain.context(), { kind: "business", account: ME }, null);
  if (r.kind !== "ok") throw new Error(`read failed: ${r.kind}`);
  return r.value.total;
}

/** The same deps, `ms` later by their clock. */
const later = <D extends { now: () => number }>(deps: D, ms: number = RESEND_WAIT_MS): D => {
  const t = deps.now() + ms;
  return { ...deps, now: () => t };
};
/** A transaction id the explorer reads, other than any the fake Shield gives. */
const TX = transactionId(200);

const WALLET_ERROR = { outcome: "wallet_error", message: "Shield stopped", checked: [] } as unknown as WriteResult;
const TIMED_OUT = { outcome: "unknown", handle: "h", transactionId: null, why: "time_limit", checked: [] } as unknown as WriteResult;

/**
 * A send that loses Shield's answer: `land` says whether the call still reaches the chain. Every
 * request handed to Shield is recorded, with what the vault held at that moment.
 */
function losing(deps: ReturnType<typeof writeDeps>, plan: { land: boolean; answer: WriteResult }[]) {
  const sent: { id: string; keptThen: unknown }[] = [];
  const send = async (r: WriteRequest): Promise<WriteResult> => {
    const kept = await loadKeptEntry(deps.session);
    sent.push({ id: String(r.inputs[0]), keptThen: kept.ok ? { v: 1, entry: kept.entry } : "damaged" });
    const step = plan.shift();
    if (!step) return deps.send(r);
    if (step.land) await deps.send(r);
    return step.answer;
  };
  return { deps: { ...deps, send }, sent };
}

describe("a publish whose end is not known (C3)", () => {
  it("keeps the id and body, marked asking, before Shield is asked", async () => {
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const { deps, sent } = losing(writeDeps(chain, port, ME), [{ land: false, answer: TIMED_OUT }]);
    const out = await publishListing(deps, ME_, DRAFT, random);
    expect(out.state).toBe("unknown");
    const then = parseListingSends(sent[0]?.keptThen);
    expect(then?.entry?.status).toBe("asking");
    expect(then?.entry?.id).toBe(sent[0]?.id.replace(/field$/, ""));
    expect(then?.entry?.poster).toBe(ME);
    const now = await loadKeptEntry(deps.session);
    expect(now.ok && now.entry).toMatchObject({ status: "failed", problem: "uncertain", detail: "time_limit", mayHaveLanded: true });
  });

  it("a second publish is refused while it may still land, and Shield is not asked", async () => {
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const { deps, sent } = losing(writeDeps(chain, port, ME), [{ land: true, answer: WALLET_ERROR }]);
    expect((await publishListing(deps, ME_, DRAFT, random)).state).toBe("unknown");
    expect(await publishListing(deps, ME_, { ...DRAFT, headline: "Roof repairs, again" }, random)).toEqual({ state: "refused", reason: "publish_pending" });
    expect(sent.length).toBe(1);
    expect(await listed(chain)).toBe(1);
  });

  it("Try again finds the listing that landed and signs nothing: one listing, never two", async () => {
    const chain = world();
    const { port, fake } = await shieldOver(chain, ME);
    const { deps, sent } = losing(writeDeps(chain, port, ME), [{ land: true, answer: WALLET_ERROR }]);
    await publishListing(deps, ME_, DRAFT, random);
    const calls = fake.calls.execute.length;
    const again = await retryPublish(deps, ME);
    expect(again.state).toBe("done");
    expect(again.key).toEqual({ poster: ME, id: BigInt(sent[0]?.id.replace(/field$/, "") ?? "0") });
    expect(fake.calls.execute.length).toBe(calls);
    expect(await listed(chain)).toBe(1);
    expect((await loadKeptEntry(deps.session)).ok && (await loadKeptEntry(deps.session))).toEqual({ ok: true, entry: null });
    // And a new publish is open again, under a new id.
    const next = await publishListing(deps, ME_, { ...DRAFT, headline: "Gutters" }, random);
    expect(next.state).toBe("done");
    expect(sent.map((s) => s.id)).toHaveLength(2);
    expect(sent[1]?.id).not.toBe(sent[0]?.id);
    expect(await listed(chain)).toBe(2);
  });

  it("Try again of one that did not land waits while it may be on its way, then sends the same id, and it lands once", async () => {
    const chain = world();
    const { port, fake } = await shieldOver(chain, ME);
    const { deps, sent } = losing(writeDeps(chain, port, ME), [{ land: false, answer: TIMED_OUT }]);
    await publishListing(deps, ME_, DRAFT, random);
    const kept = await loadKeptEntry(deps.session);
    expect(kept.ok && kept.entry?.lastTry).toEqual({ at: deps.now(), transactionId: null });
    // Right after the uncertain end, and up to RESEND_WAIT_MS after it, nothing is asked of Shield.
    const calls = fake.calls.execute.length;
    expect(await retryPublish(deps, ME)).toEqual({ state: "refused", reason: "still_pending" });
    expect(await retryPublish(later(deps, RESEND_WAIT_MS - 1), ME)).toEqual({ state: "refused", reason: "still_pending" });
    expect(fake.calls.execute.length).toBe(calls);
    expect(sent).toHaveLength(1);
    const again = await retryPublish(later(deps), ME);
    expect(again.state).toBe("done");
    expect(sent.map((s) => s.id)).toEqual([sent[0]?.id, sent[0]?.id]);
    // The retry was marked asking, and still may-have-landed, before Shield was asked.
    expect(parseListingSends(sent[1]?.keptThen)?.entry).toMatchObject({ status: "asking", mayHaveLanded: true });
    expect(await listed(chain)).toBe(1);
    expect(await loadPublishing(deps)).toEqual({ ok: true, kept: null });
  });

  it("keeps Shield's transaction id: one the explorer shows rejected is sent again at once, under the same id", async () => {
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const { deps, sent } = losing(writeDeps(chain, port, ME), [{ land: false, answer: { ...TIMED_OUT, transactionId: TX } as WriteResult }]);
    await publishListing(deps, ME_, DRAFT, random);
    const kept = await loadKeptEntry(deps.session);
    expect(kept.ok && kept.entry?.lastTry).toEqual({ at: deps.now(), transactionId: TX });
    // Still unknown to the explorer: it may be on its way.
    expect(await retryPublish(deps, ME)).toEqual({ state: "refused", reason: "still_pending" });
    chain.transactions.set(TX, "rejected");
    expect((await retryPublish(deps, ME)).state).toBe("done");
    expect(sent.map((s) => s.id)).toEqual([sent[0]?.id, sent[0]?.id]);
    expect(await listed(chain)).toBe(1);
  });

  it("one the explorer shows accepted is finished, and nothing is signed", async () => {
    const chain = world();
    const { port, fake } = await shieldOver(chain, ME);
    const { deps } = losing(writeDeps(chain, port, ME), [{ land: false, answer: { ...TIMED_OUT, transactionId: TX } as WriteResult }]);
    const out = await publishListing(deps, ME_, DRAFT, random);
    expect(out.state).toBe("unknown");
    chain.transactions.set(TX, "accepted");
    const calls = fake.calls.execute.length;
    expect((await retryPublish(deps, ME)).state).toBe("done");
    expect(fake.calls.execute.length).toBe(calls);
    expect(await loadKeptEntry(deps.session)).toEqual({ ok: true, entry: null });
  });

  it("an explorer that cannot be read refuses Try again before Shield is asked", async () => {
    const chain = world();
    const { port, fake } = await shieldOver(chain, ME);
    const { deps } = losing(writeDeps(chain, port, ME), [{ land: false, answer: { ...TIMED_OUT, transactionId: TX } as WriteResult }]);
    await publishListing(deps, ME_, DRAFT, random);
    chain.statuses.set(`transaction/confirmed/${TX}`, 500);
    const calls = fake.calls.execute.length;
    expect(await retryPublish(later(deps), ME)).toEqual({ state: "refused", reason: "unreadable" });
    expect(fake.calls.execute.length).toBe(calls);
  });

  it("a later try that sent nothing keeps the earlier try's wait, and the entry may still land", async () => {
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const BUSY = { outcome: "refused", reason: "busy", checked: [] } as unknown as WriteResult;
    const { deps, sent } = losing(writeDeps(chain, port, ME), [
      { land: false, answer: TIMED_OUT },
      { land: false, answer: BUSY },
    ]);
    await publishListing(deps, ME_, DRAFT, random);
    const t0 = deps.now();
    // The wait is over; the second try is refused by the write path before Shield is asked.
    expect(await retryPublish(later(deps), ME)).toEqual({ state: "refused", reason: "busy" });
    const kept = await loadKeptEntry(deps.session);
    expect(kept.ok && kept.entry).toMatchObject({ status: "failed", problem: "refused", detail: "busy", mayHaveLanded: true, lastTry: { at: t0, transactionId: null } });
    const read = await loadPublishing(deps);
    expect(read.ok && read.kept).toMatchObject({ problem: "refused", mayLand: true });
    expect(await giveUpPublish(deps)).toEqual({ ok: false, reason: "may_still_land" });
    // Measured from the earlier try, not the refused one.
    expect(await retryPublish(deps, ME)).toEqual({ state: "refused", reason: "still_pending" });
    expect((await retryPublish(later(deps), ME)).state).toBe("done");
    expect(sent.map((s) => s.id)).toEqual([sent[0]?.id, sent[0]?.id, sent[0]?.id]);
    expect(await listed(chain)).toBe(1);
  });

  it("an entry left asking (the page went away while Shield asked) waits from when it was marked", async () => {
    const chain = world();
    const { port, fake } = await shieldOver(chain, ME);
    const deps = writeDeps(chain, port, ME);
    void publishListing({ ...deps, send: () => new Promise<WriteResult>(() => undefined) }, ME_, DRAFT, random);
    await vi.waitFor(async () => {
      const k = await loadKeptEntry(deps.session);
      expect(k.ok && k.entry?.status).toBe("asking");
    });
    const calls = fake.calls.execute.length;
    expect(await retryPublish(deps, ME)).toEqual({ state: "refused", reason: "still_pending" });
    expect(fake.calls.execute.length).toBe(calls);
    expect((await retryPublish(later(deps), ME)).state).toBe("done");
    expect(await listed(chain)).toBe(1);
  });

  it("a copy of an id already on chain is refused by the program: an earlier try landing late adds nothing", async () => {
    const chain = world();
    const { port, rejected } = await shieldOver(chain, ME);
    const base = writeDeps(chain, port, ME);
    let late: WriteRequest | null = null;
    // The first try is held back (it lands later); the retry lands first.
    const { deps } = losing(base, [{ land: false, answer: TIMED_OUT }]);
    const holding = { ...deps, send: async (r: WriteRequest) => {
      if (late === null) late = r;
      return deps.send(r);
    } };
    await publishListing(holding, ME_, DRAFT, random);
    expect((await retryPublish(later(holding), ME)).state).toBe("done");
    const lateResult = await base.send(late as unknown as WriteRequest);
    expect(lateResult.outcome).toBe("rejected");
    expect(rejected).toEqual(["id_used"]);
    expect(await listed(chain)).toBe(1);
  });

  it("opening the page finishes a kept listing the chain holds", async () => {
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const { deps, sent } = losing(writeDeps(chain, port, ME), [{ land: true, answer: TIMED_OUT }]);
    await publishListing(deps, ME_, DRAFT, random);
    const read = await loadPublishing(deps);
    expect(read).toEqual({ ok: true, kept: null, landed: { poster: ME, id: BigInt(sent[0]?.id.replace(/field$/, "") ?? "0") } });
    expect(await loadKeptEntry(deps.session)).toEqual({ ok: true, entry: null });
  });

  it("shows the kept listing's words, read back from its body, and whether it may land", async () => {
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const { deps } = losing(writeDeps(chain, port, ME), [{ land: false, answer: WALLET_ERROR }]);
    await publishListing(deps, ME_, DRAFT, random);
    const read = await loadPublishing(deps);
    expect(read.ok && read.kept).toMatchObject({ business: NAME, takingClients: true, text: { headline: DRAFT.headline, area: DRAFT.area, description: DRAFT.description }, problem: "uncertain", detail: "wallet_error", mayLand: true });
  });
});

describe("giving up", () => {
  it("forgets one that surely never reached the network, and a new publish goes under a new id", async () => {
    const chain = world();
    const { port } = await shieldOver(chain, ME, { decline: true });
    const deps = writeDeps(chain, port, ME);
    expect((await publishListing(deps, ME_, DRAFT, random)).state).toBe("declined");
    const kept = await loadKeptEntry(deps.session);
    expect(kept.ok && kept.entry).toMatchObject({ status: "failed", problem: "declined", mayHaveLanded: false });
    expect(await giveUpPublish(deps)).toEqual({ ok: true });
    expect(await loadKeptEntry(deps.session)).toEqual({ ok: true, entry: null });
  });

  it("a declined one is replaced by a new publish without giving it up", async () => {
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const base = writeDeps(chain, port, ME);
    const { deps, sent } = losing(base, [{ land: false, answer: { outcome: "not_sent", reason: "declined", message: "no", checked: [] } as unknown as WriteResult }]);
    await publishListing(deps, ME_, DRAFT, random);
    expect((await publishListing(deps, ME_, DRAFT, random)).state).toBe("done");
    expect(sent[1]?.id).not.toBe(sent[0]?.id);
    expect(await listed(chain)).toBe(1);
  });

  it("refuses one that may still land and is not on chain, and keeps it", async () => {
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const { deps } = losing(writeDeps(chain, port, ME), [{ land: false, answer: WALLET_ERROR }]);
    await publishListing(deps, ME_, DRAFT, random);
    expect(await giveUpPublish(deps)).toEqual({ ok: false, reason: "may_still_land" });
    const kept = await loadKeptEntry(deps.session);
    expect(kept.ok && kept.entry?.mayHaveLanded).toBe(true);
  });

  it("finishes one that may have landed and did", async () => {
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const { deps, sent } = losing(writeDeps(chain, port, ME), [{ land: true, answer: WALLET_ERROR }]);
    await publishListing(deps, ME_, DRAFT, random);
    expect(await giveUpPublish(deps)).toEqual({ ok: true, landed: { poster: ME, id: BigInt(sent[0]?.id.replace(/field$/, "") ?? "0") } });
    expect(await loadKeptEntry(deps.session)).toEqual({ ok: true, entry: null });
  });

  it("an entry still asking (the page went away while Shield asked) may land: never given up blind", async () => {
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const deps = writeDeps(chain, port, ME);
    // The page goes away while Shield asks: the send never returns.
    const gone = { ...deps, send: () => new Promise<WriteResult>(() => undefined) };
    void publishListing(gone, ME_, DRAFT, random);
    await vi.waitFor(async () => {
      const k = await loadKeptEntry(deps.session);
      expect(k.ok && k.entry?.status).toBe("asking");
    });
    expect(await giveUpPublish(deps)).toEqual({ ok: false, reason: "may_still_land" });
    expect(await publishListing(deps, ME_, DRAFT, random)).toEqual({ state: "refused", reason: "publish_pending" });
  });
});

describe("two tabs and a lock", () => {
  it("one tab's Try again is refused while another holds the lock, and nothing is signed", async () => {
    const chain = world();
    const { port, fake } = await shieldOver(chain, ME);
    const held = new Set<string>();
    const lock: HoldLock = async (name, run) => {
      if (held.has(name)) return { held: false };
      held.add(name);
      try {
        return { held: true, value: await run() };
      } finally {
        held.delete(name);
      }
    };
    const { deps } = losing({ ...writeDeps(chain, port, ME), lock }, [{ land: false, answer: TIMED_OUT }]);
    await publishListing(deps, ME_, DRAFT, random);
    const calls = fake.calls.execute.length;
    held.add(PUBLISH_LOCK);
    expect(await retryPublish(deps, ME)).toEqual({ state: "refused", reason: "in_progress" });
    expect(await publishListing(deps, ME_, DRAFT, random)).toEqual({ state: "refused", reason: "in_progress" });
    expect(await giveUpPublish(deps)).toEqual({ ok: false, reason: "in_progress" });
    expect(fake.calls.execute.length).toBe(calls);
  });

  it("a tab that read the entry before another tab marked it is refused", async () => {
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const base = writeDeps(chain, port, ME);
    const { deps } = losing(base, [{ land: false, answer: TIMED_OUT }]);
    await publishListing(deps, ME_, DRAFT, random);
    // Between this tab's read and its write, another tab's Try again marks the entry "asking".
    const session = deps.session as ReturnType<typeof memorySession>;
    let reads = 0;
    const racing = {
      ...later(deps),
      session: {
        transaction: <T,>(work: (tx: VaultTransaction) => T | Promise<T>) => {
          reads++;
          if (reads === 2) {
            const raw = session.data.get(LISTING_SENDS_COLLECTION) as { v: 1; entry: Record<string, unknown> };
            session.data.set(LISTING_SENDS_COLLECTION, { v: 1, entry: { ...raw.entry, status: "asking", problem: null, detail: null, at: 99 } });
          }
          return session.transaction<T>(work);
        },
      },
    };
    expect(await retryPublish(racing, ME)).toEqual({ state: "refused", reason: "in_progress" });
  });
});

describe("a lock and reopen", () => {
  it("keeps the entry, and Try again after reopening sends the same id", async () => {
    const ctx = memoryVault();
    const made = await createAccount(ctx, { username: "cedar", role: "business", passphrase: PASSPHRASE });
    if (!made.ok) throw new Error(made.reason);
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const { deps, sent } = losing(writeDeps(chain, port, ME, made.session), [{ land: false, answer: WALLET_ERROR }]);
    await publishListing(deps, ME_, DRAFT, random);
    made.session.lock();

    const back = await unlockAccount(ctx, { username: "cedar", role: "business", passphrase: PASSPHRASE });
    if (!back.ok) throw new Error(back.reason);
    const reopened = { ...deps, session: back.session };
    const read = await loadPublishing(reopened);
    expect(read.ok && read.kept?.mayLand).toBe(true);
    expect(await publishListing(reopened, ME_, DRAFT, random)).toEqual({ state: "refused", reason: "publish_pending" });
    expect(await retryPublish(reopened, ME)).toEqual({ state: "refused", reason: "still_pending" });
    expect((await retryPublish(later(reopened), ME)).state).toBe("done");
    expect(sent.map((s) => s.id)).toEqual([sent[0]?.id, sent[0]?.id]);
    expect(await listed(chain)).toBe(1);
  });

  it("a vault locked while Shield asked leaves the entry asking, read from the chain on opening", async () => {
    const ctx = memoryVault();
    const made = await createAccount(ctx, { username: "cedar", role: "business", passphrase: PASSPHRASE });
    if (!made.ok) throw new Error(made.reason);
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const base = writeDeps(chain, port, ME, made.session);
    const locking = { ...base, send: async (r: WriteRequest) => {
      const out = await base.send(r);
      made.session.lock();
      return out;
    } };
    expect((await publishListing(locking, ME_, DRAFT, random)).state).toBe("done");
    const back = await unlockAccount(ctx, { username: "cedar", role: "business", passphrase: PASSPHRASE });
    if (!back.ok) throw new Error(back.reason);
    const kept = await loadKeptEntry(back.session);
    expect(kept.ok && kept.entry?.status).toBe("asking");
    const read = await loadPublishing({ ...base, session: back.session });
    expect(read.ok && read.landed).toBeTruthy();
    expect(await loadKeptEntry(back.session)).toEqual({ ok: true, entry: null });
  });

  it("an entry kept for another account is not sent from this one", async () => {
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const { deps } = losing(writeDeps(chain, port, ME), [{ land: false, answer: WALLET_ERROR }]);
    await publishListing(deps, ME_, DRAFT, random);
    expect(await retryPublish({ ...deps, signer: OTHER as string }, OTHER as string)).toEqual({ state: "refused", reason: "kept_for_other" });
  });
});

describe("the kept collection", () => {
  it("reads back what it wrote, and refuses a damaged one", async () => {
    expect(parseListingSends(undefined)).toEqual(EMPTY_LISTING_SENDS);
    expect(parseListingSends({ v: 1, entry: null })).toEqual(EMPTY_LISTING_SENDS);
    const chain = world();
    const { port } = await shieldOver(chain, ME);
    const { deps } = losing(writeDeps(chain, port, ME), [{ land: false, answer: WALLET_ERROR }]);
    await publishListing(deps, ME_, DRAFT, random);
    const raw = (deps.session as ReturnType<typeof memorySession>).data.get(LISTING_SENDS_COLLECTION) as { v: 1; entry: Record<string, unknown> };
    expect(parseListingSends(raw)?.entry?.id).toBe(raw.entry.id);
    for (const bad of [{ ...raw.entry, id: "0" }, { ...raw.entry, poster: "aleo1x" }, { ...raw.entry, body: "" }, { ...raw.entry, status: "sent" }, { ...raw.entry, extra: 1 }, { ...raw.entry, status: "asking", problem: "declined" }]) {
      expect(parseListingSends({ v: 1, entry: bad })).toBeNull();
    }
    expect(parseListingSends({ v: 2, entry: null })).toBeNull();
    // The last try reads back, a damaged one is refused, and an entry kept before it existed reads with none.
    expect(parseListingSends({ v: 1, entry: { ...raw.entry, lastTry: { at: 5, transactionId: TX } } })?.entry?.lastTry).toEqual({ at: 5, transactionId: TX });
    for (const lastTry of [{ at: -1, transactionId: null }, { at: 5, transactionId: "at1x" }, { at: 5 }, { at: 5, transactionId: null, x: 1 }, 7]) {
      expect(parseListingSends({ v: 1, entry: { ...raw.entry, lastTry } }), JSON.stringify(lastTry)).toBeNull();
    }
    const { lastTry: _dropped, ...older } = raw.entry;
    expect(parseListingSends({ v: 1, entry: older })?.entry?.lastTry).toBeNull();
    // A damaged collection refuses a publish before Shield is asked.
    (deps.session as ReturnType<typeof memorySession>).data.set(LISTING_SENDS_COLLECTION, { v: 1, entry: { id: "x" } });
    expect(await publishListing(deps, ME_, DRAFT, random)).toEqual({ state: "refused", reason: "vault" });
  });
});

describe("the outcome words (directory words nit)", () => {
  const refused = (reason: string) => outcomeOf({ outcome: "refused", reason } as unknown as WriteResult);

  it("a refusal by the write path is a refusal before Shield, with its own reason", () => {
    for (const reason of ["edition_mismatch", "edition_unreadable", "busy", "cancelled"]) expect(refused(reason)).toEqual({ state: "refused", reason });
    for (const reason of ["unknown_function", "bad_input", "wrong_network", "unexpected"]) expect(refused(reason)).toEqual({ state: "refused", reason: "write_refused" });
    expect(refused("not_in_table")).toEqual({ state: "not_live" });
  });

  it("says nothing was asked of Shield, and why, for each", () => {
    for (const reason of ["edition_mismatch", "edition_unreadable", "busy", "cancelled", "write_refused"]) {
      const words = DIRECTORY.refusals[reason];
      expect(words, reason).toMatch(/^Nothing was asked of Shield: \S/);
    }
  });

  it("a wallet error cannot be told sent or not, and its words say so", () => {
    expect(outcomeOf(WALLET_ERROR)).toEqual({ state: "unknown", detail: "wallet_error" });
    expect(DIRECTORY.outcome.walletError).toMatch(/Shield failed/);
    expect(DIRECTORY.outcome.walletError).toMatch(/cannot be told whether anything was sent/);
    expect(DIRECTORY.kept.states.walletError).toMatch(/cannot be told whether anything was sent/);
  });
});
