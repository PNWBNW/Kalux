import { describe, expect, it } from "vitest";
import { NETWORKS, createExplorer, packMarkDomain } from "@kalux/chain";
import { MARK_CHECKS } from "@kalux/core";
import { createFakeShield, sendWrite } from "@kalux/wallet";
import { ADDRESS_A, ADDRESS_B } from "../account/test_support";
import { type OwnMark, acceptMark, readOwnMark } from "./accept";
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
    const done = await acceptMark({ chain: f.chain, port }, NAME, ADDRESS_A, read.mark);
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
    await acceptMark({ chain: f.chain, port }, NAME, ADDRESS_A, read.mark);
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
    const done = await acceptMark({ chain: f.chain, port }, NAME, ADDRESS_A, read.mark);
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
      const done = await acceptMark({ chain: f.chain, port }, NAME, ADDRESS_A, read.mark);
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
      const port = f.port(ADDRESS_A);
      expect(await acceptMark({ chain: f.chain, port }, NAME, ADDRESS_A, read.mark), what).toMatchObject({ ok: false, reason: "would_not_show" });
      expect(port.shield.calls.execute, what).toEqual([]);
    }
  });

  it("an accept the wallet declines, or whose end is not known, says so; the mark stays waiting", async () => {
    const f = world();
    const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    f.failNext(ADDRESS_A, { kind: "not_sent", problem: "declined", detail: "declined" });
    expect(await acceptMark({ chain: f.chain, port: f.port(ADDRESS_A) }, NAME, ADDRESS_A, read.mark)).toEqual({ ok: true, outcome: { kind: "not_sent", problem: "declined", detail: "declined" } });
    f.failNext(ADDRESS_A, { kind: "maybe", detail: "timeout" });
    expect(await acceptMark({ chain: f.chain, port: f.port(ADDRESS_A) }, NAME, ADDRESS_A, read.mark)).toEqual({ ok: true, outcome: { kind: "maybe", detail: "timeout" } });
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
    expect(await acceptMark({ chain, port }, NAME, ADDRESS_A, read.mark)).toEqual({ ok: false, reason: "not_live", now: null });
    expect(asked).toEqual([]);
    expect(port.shield.calls.execute).toEqual([]);
  });

  it("through the wallet's real write path, the pinned-edition check stops it before Shield is asked", async () => {
    const f = world();
    const read = waiting(await readOwnMark(f.chain, NAME, ADDRESS_A));
    const shield = createFakeShield({ connect: ["approve"], execute: [{ value: { transactionId: "at1x" } }] });
    // The reads see the marks program (the fake's table); the wallet's own table is the real one, without it.
    const port = marksPort((r) => sendWrite({ port: shield, explorer: createExplorer({ network: NETWORKS.testnet, fetch: async () => new Response("null") }) }, r));
    expect(await acceptMark({ chain: f.chain, port }, NAME, ADDRESS_A, read.mark)).toEqual({ ok: false, reason: "not_live", now: null });
    expect(shield.calls.execute).toEqual([]);
    expect(f.get(NAME)?.acceptedAt).toBe(0);
  });
});
