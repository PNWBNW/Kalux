import { describe, expect, it } from "vitest";
import { NETWORKS, createExplorer, packMarkDomain } from "@kalux/chain";
import { MARK_CHECKS } from "@kalux/core";
import { createFakeShield, sendWrite } from "@kalux/wallet";
import { ADDRESS_A, ADDRESS_B } from "../account/test_support";
import { type OwnMark, acceptMark, readOwnMark } from "./accept";
import { ACCEPTS_COLLECTION, MARK_ACCEPT_WAIT_MS, keepPending, loadPending, parsePending } from "./pending";
import { MARK_FEE, marksPort, marksRequest } from "./port";
import { ACCEPT_FN, DAY, fakeMarks } from "./test_support";

// Accepting a mark (business-mark.md, slice M5; D13 and the addendum of 2026-12-06): the holder
// sees the mark waiting on its name, with its words, and accepts exactly the mark it read. A mark
// swapped between the read and the accept fails; every write stops before signing while the marks
// program is not in the table.

const MARKER = "aleo1dcqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq48vpzh";
const OTHER_MARKER = "aleo1duqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqnpuhcg";
const NAME = "cedar-roofing";

function world() {
  const f = fakeMarks();
  f.register(NAME, ADDRESS_A, "business");
  f.addMarker(MARKER);
  f.mark(NAME, { holder: ADDRESS_A, by: MARKER, checks: MARK_CHECKS.DOMAIN_FILE, domain: "cedar-roofing.com" });
  return f;
}

const waiting = (o: OwnMark) => {
  if (o.kind !== "waiting") throw new Error(`not waiting: ${o.kind}`);
  return o;
};

describe("a mark waiting for its holder", () => {
  it("is read with its words, and accepted with one approval; then it reads as accepted", async () => {
    const f = world();
    const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    expect(read.wouldNotShow).toBeNull();
    expect(read.shown?.label.line).toBe("Domain checked: cedar-roofing.com");
    expect(read.shown?.sentences[0]).toContain("checked that the website cedar-roofing.com names this account.");
    const port = f.port(ADDRESS_A);
    const done = await acceptMark({ chain: f.chain, session: f.session, port }, NAME, ADDRESS_A, read.mark);
    expect(done).toEqual({ ok: true, outcome: { kind: "accepted" } });
    expect(f.calls.map((c) => c.call.function)).toEqual([ACCEPT_FN]);
    expect(port.shield.calls.execute).toHaveLength(1);
    expect(f.get(NAME)?.acceptedAt).toBe(f.height);
    expect(await readOwnMark(f.chain, NAME, ADDRESS_A)).toEqual({ kind: "accepted" });
  });

  it("sends the four values of the mark it read, and nothing else, with a public fee", async () => {
    const f = world();
    const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    const port = f.port(ADDRESS_A);
    await acceptMark({ chain: f.chain, session: f.session, port }, NAME, ADDRESS_A, read.mark);
    const d = packMarkDomain("cedar-roofing.com");
    if (!d.ok) throw new Error("domain");
    expect(f.calls[0]?.call.inputs).toEqual(["1u8", `${d.value.length}u16`, `[${d.value.fields.map((x) => `${x}field`).join(", ")}]`, "7000001field"]);
    expect(marksRequest(f.calls[0]!.call)).toMatchObject({ fee: "public" });
    expect(MARK_FEE).toBe("public");
  });

  it("a mark replaced after the page read it, before the accept is built: shown afresh, nothing signed", async () => {
    const f = world();
    const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    f.mark(NAME, { holder: ADDRESS_A, by: MARKER, checks: MARK_CHECKS.DOMAIN_FILE, domain: "cedar-roofing.net" });
    const port = f.port(ADDRESS_A);
    const done = await acceptMark({ chain: f.chain, session: f.session, port }, NAME, ADDRESS_A, read.mark);
    expect(done).toMatchObject({ ok: false, reason: "changed" });
    if (!done.ok && done.now?.kind === "waiting") expect(done.now.shown?.domain).toBe("cedar-roofing.net");
    expect(port.shield.calls.execute).toEqual([]);
    expect(f.get(NAME)?.acceptedAt).toBe(0);
  });

  it("a mark swapped between the last read and the accept on chain: the program refuses it (D13)", async () => {
    for (const swap of [{ checks: 1 | 2 }, { domain: "cedar-roofing.net" }, { evidence: 9n }]) {
      const f = world();
      const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
      // The marker writes again while Shield is asking.
      const port = f.port(ADDRESS_A, () => {
        f.mark(NAME, { holder: ADDRESS_A, by: MARKER, checks: swap.checks ?? 1, domain: swap.domain ?? "cedar-roofing.com", ...(swap.evidence ? { evidence: swap.evidence } : {}) });
      });
      const done = await acceptMark({ chain: f.chain, session: f.session, port }, NAME, ADDRESS_A, read.mark);
      expect(done, JSON.stringify(swap, (_, v) => (typeof v === "bigint" ? String(v) : v))).toEqual({
        ok: true,
        outcome: { kind: "not_sent", problem: "rejected", detail: "rejected_other_mark" },
      });
      expect(f.get(NAME)?.acceptedAt).toBe(0);
    }
  });

  it("each state that is not a mark waiting for this account", async () => {
    const f = world();
    expect(await readOwnMark(f.chain, "not-held-here", ADDRESS_A)).toEqual({ kind: "none" });
    expect(await readOwnMark(f.chain, null, ADDRESS_A)).toEqual({ kind: "no_name" });
    expect(await readOwnMark(f.chain, NAME, ADDRESS_B)).toEqual({ kind: "other_holder" });
    f.set(NAME, { endedBy: ADDRESS_A, endedAt: f.height });
    expect(await readOwnMark(f.chain, NAME, ADDRESS_A)).toEqual({ kind: "ended", by: "holder" });
    f.set(NAME, { endedBy: MARKER, endedAt: f.height });
    expect(await readOwnMark(f.chain, NAME, ADDRESS_A)).toEqual({ kind: "ended", by: "marker" });
    f.set(NAME, { endedBy: null, endedAt: 0, expiresAt: f.height });
    expect(await readOwnMark(f.chain, NAME, ADDRESS_A)).toEqual({ kind: "expired" });
    f.set(NAME, { expiresAt: f.height + DAY * 300 });
    f.register(NAME, ADDRESS_B, "business");
    expect(await readOwnMark(f.chain, NAME, ADDRESS_A)).toEqual({ kind: "not_held" });
    f.register(NAME, ADDRESS_A, "person");
    expect(await readOwnMark(f.chain, NAME, ADDRESS_A)).toEqual({ kind: "not_held" });
    f.broken = true;
    expect(await readOwnMark(f.chain, NAME, ADDRESS_A)).toEqual({ kind: "failed" });
  });

  it("refuses before signing a mark no page would show, and says why", async () => {
    const cases: [string, (f: ReturnType<typeof fakeMarks>) => void, string][] = [
      ["a marker not in the markers mapping", (f) => f.set(NAME, { by: OTHER_MARKER }), "marker_unknown"],
      ["a marker retired before the mark", (f) => f.addMarker(MARKER, f.height - 5 * DAY), "marker_void"],
      ["a check the app has no words for", (f) => f.set(NAME, { checks: 1 | 16 }), "unknown_check"],
      ["a domain on a shared host", (f) => f.mark(NAME, { holder: ADDRESS_A, by: MARKER, checks: 1, domain: "cedar-roofing.github.io" }), "bad_domain"],
      ["a look-alike domain", (f) => f.mark(NAME, { holder: ADDRESS_A, by: MARKER, checks: 1, domain: "paypa1.com" }), "look_alike"],
    ];
    for (const [what, change, why] of cases) {
      const f = world();
      change(f);
      const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
      expect(read.wouldNotShow, what).toBe(why);
      // A mark no page would show is never given its words: the page cannot draw it as a label.
      expect(read.shown, what).toBeNull();
      const port = f.port(ADDRESS_A);
      expect(await acceptMark({ chain: f.chain, session: f.session, port }, NAME, ADDRESS_A, read.mark), what).toMatchObject({ ok: false, reason: "would_not_show" });
      expect(port.shield.calls.execute, what).toEqual([]);
    }
  });

  it("an accept the wallet declines, or whose end is not known, says so; the mark stays waiting", async () => {
    const f = world();
    const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    f.failNext(ADDRESS_A, { kind: "not_sent", problem: "declined", detail: "declined" });
    expect(await acceptMark({ chain: f.chain, session: f.session, port: f.port(ADDRESS_A) }, NAME, ADDRESS_A, read.mark)).toEqual({ ok: true, outcome: { kind: "not_sent", problem: "declined", detail: "declined" } });
    f.failNext(ADDRESS_A, { kind: "maybe", detail: "timeout" });
    expect(await acceptMark({ chain: f.chain, session: f.session, port: f.port(ADDRESS_A) }, NAME, ADDRESS_A, read.mark)).toEqual({ ok: true, outcome: { kind: "maybe", detail: "timeout" } });
    expect((await readOwnMark(f.chain, NAME, ADDRESS_A)).kind).toBe("waiting");
  });
});

describe("while the marks program is not deployed", () => {
  it("the real build's table: nothing is read and nothing is signed", async () => {
    const asked: string[] = [];
    const chain = { explorer: createExplorer({ network: NETWORKS.testnet, fetch: async (u) => (asked.push(u), new Response("null")) }) };
    const f = world();
    const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    expect(await readOwnMark(chain, NAME, ADDRESS_A)).toEqual({ kind: "not_live" });
    expect(await readOwnMark(null, NAME, ADDRESS_A)).toEqual({ kind: "not_live" });
    const port = f.port(ADDRESS_A);
    expect(await acceptMark({ chain, session: f.session, port }, NAME, ADDRESS_A, read.mark)).toEqual({ ok: false, reason: "not_live", now: null });
    expect(asked).toEqual([]);
    expect(port.shield.calls.execute).toEqual([]);
  });

  it("through the wallet's real write path, the pinned-edition check stops it before Shield is asked", async () => {
    const f = world();
    const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    const shield = createFakeShield({ connect: ["approve"], execute: [{ value: { transactionId: "at1x" } }] });
    // The reads see the marks program (the fake's table); the wallet's own table is the real one, without it.
    const port = marksPort((r) => sendWrite({ port: shield, explorer: createExplorer({ network: NETWORKS.testnet, fetch: async () => new Response("null") }) }, r));
    expect(await acceptMark({ chain: f.chain, session: f.session, port }, NAME, ADDRESS_A, read.mark)).toEqual({ ok: false, reason: "not_live", now: null });
    expect(shield.calls.execute).toEqual([]);
    expect(f.get(NAME)?.acceptedAt).toBe(0);
  });
});

describe("what the accept binds, and what it does not", () => {
  // accept_mark binds the checks, the domain length, the domain and the evidence; who made the mark,
  // when it was made and when it ends are not inputs. A mark written again with the same four while
  // Shield is asking is accepted in its place, so the page reads it again and never says the mark
  // it showed now shows.
  it("the same marker renews it for one day while Shield is asking: accepted, but not the mark shown", async () => {
    const f = world();
    const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    const port = f.port(ADDRESS_A, () => {
      f.mark(NAME, { holder: ADDRESS_A, by: MARKER, checks: MARK_CHECKS.DOMAIN_FILE, domain: "cedar-roofing.com", ago: 0, days: 1 });
    });
    expect(await acceptMark({ chain: f.chain, session: f.session, port }, NAME, ADDRESS_A, read.mark)).toEqual({ ok: true, outcome: { kind: "accepted_other" } });
    expect(f.get(NAME)?.acceptedAt).toBe(f.height);
    expect(f.get(NAME)?.expiresAt).not.toBe(read.mark.expiresAt);
    expect(await loadPending(f.session)).toBeNull();
  });

  it("another marker writes over it with the same four while Shield is asking: accepted, but not the mark shown", async () => {
    const f = world();
    f.addMarker(OTHER_MARKER);
    const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    const port = f.port(ADDRESS_A, () => f.set(NAME, { by: OTHER_MARKER }));
    expect(await acceptMark({ chain: f.chain, session: f.session, port }, NAME, ADDRESS_A, read.mark)).toEqual({ ok: true, outcome: { kind: "accepted_other" } });
  });

  it("the mark shown is accepted, and its marker is retired while Shield is asking: accepted, and the page does not say it shows", async () => {
    const f = world();
    const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    const port = f.port(ADDRESS_A, () => f.addMarker(MARKER, f.height - 5 * DAY));
    expect(await acceptMark({ chain: f.chain, session: f.session, port }, NAME, ADDRESS_A, read.mark)).toEqual({ ok: true, outcome: { kind: "accepted_hidden" } });
  });
});

describe("an accept that may still land", () => {
  const clockAt = (t: number) => {
    const clock = { t, now: () => clock.t };
    return clock;
  };

  it("after Shield's answer is not known, a second accept of the same mark signs nothing until the wait is over", async () => {
    const f = world();
    const clock = clockAt(1_800_000_000_000);
    const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    const port = f.port(ADDRESS_A);
    const deps = { chain: f.chain, session: f.session, port, now: clock.now };
    f.failNext(ADDRESS_A, { kind: "maybe", detail: "timeout" });
    expect(await acceptMark(deps, NAME, ADDRESS_A, read.mark)).toEqual({ ok: true, outcome: { kind: "maybe", detail: "timeout" } });
    expect(await loadPending(f.session)).toMatchObject({ name: NAME, at: clock.t });
    // The page reads the mark afresh: still waiting, the same one. Accept again signs nothing.
    const again = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    clock.t += MARK_ACCEPT_WAIT_MS - 1;
    expect(await acceptMark(deps, NAME, ADDRESS_A, again.mark)).toMatchObject({ ok: false, reason: "pending" });
    expect(port.shield.calls.execute).toHaveLength(1);
    // After the wait it may be sent again (the earlier one may still land; the page says so).
    clock.t += 1;
    expect(await acceptMark(deps, NAME, ADDRESS_A, again.mark)).toEqual({ ok: true, outcome: { kind: "accepted" } });
    expect(port.shield.calls.execute).toHaveLength(2);
    expect(await loadPending(f.session)).toBeNull();
  });

  it("the hold ends when a read shows the mark changed, ended or expired; a refused or declined accept keeps nothing", async () => {
    for (const change of [
      (f: ReturnType<typeof fakeMarks>) => void f.mark(NAME, { holder: ADDRESS_A, by: MARKER, checks: 1, domain: "cedar-roofing.net" }),
      (f: ReturnType<typeof fakeMarks>) => f.set(NAME, { endedBy: MARKER, endedAt: f.height }),
      (f: ReturnType<typeof fakeMarks>) => f.set(NAME, { expiresAt: f.height }),
    ]) {
      const f = world();
      const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
      f.failNext(ADDRESS_A, { kind: "maybe", detail: "timeout" });
      await acceptMark({ chain: f.chain, session: f.session, port: f.port(ADDRESS_A) }, NAME, ADDRESS_A, read.mark);
      expect(await loadPending(f.session)).not.toBeNull();
      change(f);
      const done = await acceptMark({ chain: f.chain, session: f.session, port: f.port(ADDRESS_A) }, NAME, ADDRESS_A, read.mark);
      expect(done.ok ? "sent" : done.reason).not.toBe("pending");
      expect(await loadPending(f.session)).toBeNull();
    }
    for (const failure of [
      { kind: "not_sent", problem: "declined", detail: "declined" },
      { kind: "not_sent", problem: "rejected", detail: "rejected" },
    ] as const) {
      const f = world();
      const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
      f.failNext(ADDRESS_A, failure);
      await acceptMark({ chain: f.chain, session: f.session, port: f.port(ADDRESS_A) }, NAME, ADDRESS_A, read.mark);
      expect(await loadPending(f.session)).toBeNull();
    }
  });

  it("an accept on chain that does not read back yet stays kept until a read shows it accepted", async () => {
    const f = world();
    const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    const port = f.port(ADDRESS_A);
    // The accept lands; then the marks mapping cannot be read.
    const send = port.send.bind(port);
    const deps = { chain: f.chain, session: f.session, port: { send: async (...a: Parameters<typeof send>) => { const r = await send(...a); f.broken = true; return r; } } };
    expect(await acceptMark(deps, NAME, ADDRESS_A, read.mark)).toEqual({ ok: true, outcome: { kind: "unconfirmed" } });
    expect(await loadPending(f.session)).not.toBeNull();
    f.broken = false;
    expect(await acceptMark(deps, NAME, ADDRESS_A, read.mark)).toMatchObject({ ok: false, reason: "not_waiting", now: { kind: "accepted" } });
    expect(await loadPending(f.session)).toBeNull();
  });

  it("nothing is signed when the accept cannot be kept first; a damaged entry is written over by a new accept", async () => {
    const f = world();
    const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    const port = f.port(ADDRESS_A);
    const failing = { transaction: async <T,>(work: (tx: never) => T | Promise<T>): Promise<T> => f.session.transaction(async (tx) => work({ ...tx, read: tx.read, write: () => { throw new Error("full"); } } as never)) };
    expect(await acceptMark({ chain: f.chain, session: failing, port }, NAME, ADDRESS_A, read.mark)).toMatchObject({ ok: false, reason: "not_kept" });
    expect(port.shield.calls.execute).toEqual([]);
    await f.session.transaction((tx) => tx.write(ACCEPTS_COLLECTION, { v: 1, nonsense: true }));
    expect(await loadPending(f.session)).toBe("damaged");
    expect(await acceptMark({ chain: f.chain, session: f.session, port }, NAME, ADDRESS_A, read.mark)).toEqual({ ok: true, outcome: { kind: "accepted" } });
  });
});

describe("the kept accept, as read back", () => {
  it("reads back exactly what was kept, and refuses anything this app could not have kept", async () => {
    const f = world();
    const mark = f.get(NAME)!;
    expect(await keepPending(f.session, { name: NAME as never, mark, at: 5 })).toBe(true);
    const raw = JSON.parse(f.session.data.get(ACCEPTS_COLLECTION)!);
    expect(parsePending(raw)).toEqual({ name: NAME, mark, at: 5 });
    expect(parsePending(undefined)).toBeNull();
    for (const bad of [{ v: 2 }, { name: "Cedar" }, { by: "aleo1nope" }, { checks: 0 }, { checks: 256 }, { evidence: "0" }, { evidence: "-1" }, { domainFields: ["1"] }, { at: -1 }, { extra: 1 }])
      expect(parsePending({ ...raw, ...bad }), JSON.stringify(bad)).toBe("damaged");
  });
});
