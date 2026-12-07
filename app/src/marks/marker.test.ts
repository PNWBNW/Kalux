import { describe, expect, it } from "vitest";
import { MARKER_TRUSTED, NETWORKS, createExplorer, markInputs, nameKey, unmarkInputs } from "@kalux/chain";
import { MARK_CHECKS, type MarkEvidence, appReservedWords, checkMarkEvidence, evidenceCommitment, markToken } from "@kalux/core";
import { createAccount, exportAccount, importAccount, MemoryStore, unlockAccount, vaultContext } from "@kalux/vault";
import { createFakeShield, sendWrite } from "@kalux/wallet";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault } from "../account/test_support";
import { EVIDENCE_COLLECTION, MAX_EVIDENCE, keepEvidence, loadEvidence, newEvidence, parseEvidence, removeEvidence } from "./evidence";
import {
  EVIDENCE_KEEP_BLOCKS,
  MARK_SEND_HOLD_MS,
  type MarkForm,
  endMark,
  keepRecord,
  makeKeptMark,
  makeMark,
  planMarkLocal,
  planMarkerMark,
  planUnmark,
  readKept,
  removeKept,
} from "./marker";
import { keepName, planKeepName } from "./marker_admin";
import { MARKER_FEE, markerPort, markerRequest } from "./marker_port";
import { ADMIN_ACCOUNT, readMarkerRole } from "./marker_role";
import { DAY, fakeMarks } from "./test_support";

// The marker's page (business-mark.md, slice M6): the marking rule (core's planMark) before anything
// else, the key computed from the token's name, the record kept in the vault before Shield is asked,
// and every write stopped before signing while the marks program is not in the table.

const MARKER = "aleo1dcqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq48vpzh";
const OTHER_MARKER = "aleo1duqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqnpuhcg";
const NAME = "cedar-roofing";
const DOMAIN = "cedar-roofing.com";

const tokenFor = (name: string, account: string, network = "testnet") => {
  const t = markToken(network, name, account);
  if (!t.ok) throw new Error(t.reason);
  return t.value;
};

function form(over: Partial<MarkForm> = {}, name = NAME, account = ADDRESS_A): MarkForm {
  const token = tokenFor(name, account);
  return {
    token,
    domain: DOMAIN,
    checks: { file: true, dns: false, official: false, register: false },
    days: 365,
    fileStatus: 200,
    wwwStatus: 200,
    fileText: `${token}\n`,
    dns: [],
    register: "",
    contact: "The owner, by a hello in Messages.",
    notes: "",
    ...over,
  };
}

function world() {
  const f = fakeMarks();
  f.register(NAME, ADDRESS_A, "business");
  f.addMarker(MARKER);
  return f;
}

/** Fixed salt bytes, so a commitment can be computed again in the test. */
const fixed = (n: number) => new Uint8Array(n).fill(7);

describe("the role", () => {
  it("reads a trusted marker, a retired one, an account never added, and the admin", async () => {
    const f = world();
    f.addMarker(OTHER_MARKER, f.height - DAY);
    expect(await readMarkerRole(f.chain, MARKER)).toMatchObject({ kind: "read", trusted: true, admin: false, entry: { voidFrom: MARKER_TRUSTED } });
    expect(await readMarkerRole(f.chain, OTHER_MARKER)).toMatchObject({ kind: "read", trusted: false, entry: { voidFrom: f.height - DAY } });
    expect(await readMarkerRole(f.chain, ADDRESS_B)).toMatchObject({ kind: "read", trusted: false, entry: null, admin: false });
    expect(await readMarkerRole(f.chain, ADMIN_ACCOUNT)).toMatchObject({ kind: "read", trusted: false, admin: true });
    expect(await readMarkerRole(f.chain, null)).toEqual({ kind: "no_wallet" });
  });

  it("reads nothing in a build whose table has no marks program", async () => {
    const asked: string[] = [];
    const chain = { explorer: createExplorer({ network: NETWORKS.testnet, fetch: async (u) => (asked.push(u), new Response("null")) }) };
    expect(await readMarkerRole(chain, MARKER)).toEqual({ kind: "not_live" });
    expect(await readMarkerRole(null, MARKER)).toEqual({ kind: "not_live" });
    expect(asked).toEqual([]);
  });
});

describe("the marking rule comes first (planMark)", () => {
  it("refuses a domain the rule refuses even when its record holds together", () => {
    // A shared host's address: core's evidence check takes the record, the rule does not.
    const shared = "cedar-roofing.github.io";
    const f = form({ domain: shared });
    const record: MarkEvidence = {
      v: 1,
      network: "testnet",
      name: NAME as never,
      account: ADDRESS_A,
      marker: MARKER,
      checks: 1,
      domain: shared as never,
      height: 5,
      file: { url: `https://${shared}/.well-known/kalux.txt`, status: 200, redirect: null, redirectStatus: null, text: f.fileText },
      dns: null,
      register: "",
      contact: "",
      notes: "",
    };
    expect(checkMarkEvidence(record).ok).toBe(true);
    expect(planMarkLocal(f, MARKER, "testnet", 5)).toMatchObject({ ok: false, refusal: { reason: "rule", refusal: { reason: "private_suffix" } } });
  });

  it("each refusal of the rule, before the record is looked at", () => {
    const cases: [Partial<MarkForm>, string][] = [
      [{ domain: "shop.cedar-roofing.com" }, "subdomain"],
      [{ domain: "com" }, "bad_domain"],
      [{ domain: "paypa1.com" }, "look_alike"],
      [{ domain: "kalux-support.com" }, "app_word"],
      [{ checks: { file: false, dns: false, official: false, register: true } }, "bad_checks"],
      [{ checks: { file: false, dns: false, official: true, register: false } }, "bad_checks"],
      // The record is wrong too (no token in the file): the rule's refusal is the one given.
      [{ domain: "shop.cedar-roofing.com", fileText: "<html>" }, "subdomain"],
    ];
    for (const [over, reason] of cases) expect(planMarkLocal(form(over), MARKER, "testnet", 5), reason).toMatchObject({ ok: false, refusal: { reason: "rule", refusal: { reason } } });
    // The marker's own account, named by the token.
    expect(planMarkLocal(form({}, NAME, MARKER), MARKER, "testnet", 5)).toMatchObject({ ok: false, refusal: { reason: "rule", refusal: { reason: "own_account" } } });
    // A name on the business list with its own domain passes only with check 4.
    const paypal = form({ domain: "paypal.com" }, "paypal");
    expect(planMarkLocal(paypal, MARKER, "testnet", 5)).toMatchObject({ ok: false, refusal: { reason: "rule", refusal: { reason: "look_alike", allowedWithOfficial: true } } });
    expect(planMarkLocal({ ...paypal, checks: { file: true, dns: false, official: true, register: false } }, MARKER, "testnet", 5).ok).toBe(true);
  });

  it("refuses a name kept for the app, a bad token, another network, bad days, and a record that does not hold together", () => {
    for (const word of appReservedWords().slice(0, 5)) {
      const r = planMarkLocal(form({ domain: "cedar-roofing.com" }, word), MARKER, "testnet", 5);
      expect(r.ok, word).toBe(false);
      if (!r.ok) expect(["app_name", "rule"], word).toContain(r.refusal.reason);
    }
    expect(planMarkLocal(form({ token: "" }), MARKER, "testnet", 5)).toMatchObject({ ok: false, refusal: { reason: "bad_token", failure: "empty" } });
    expect(planMarkLocal(form({ token: `${tokenFor(NAME, ADDRESS_A)} ` + "x" }), MARKER, "testnet", 5)).toMatchObject({ ok: false, refusal: { reason: "bad_token" } });
    expect(planMarkLocal(form({ token: tokenFor(NAME, ADDRESS_A, "mainnet") }), MARKER, "testnet", 5)).toMatchObject({ ok: false, refusal: { reason: "other_network", network: "mainnet" } });
    for (const days of [0, 401, 1.5]) expect(planMarkLocal(form({ days }), MARKER, "testnet", 5), String(days)).toMatchObject({ ok: false, refusal: { reason: "bad_days" } });
    for (const over of [{ fileText: "<html>hello</html>" }, { fileText: tokenFor("cedar-roof", ADDRESS_A) }, { fileStatus: 404 }, { fileStatus: 301, wwwStatus: 404 }]) {
      const r = planMarkLocal(form(over), MARKER, "testnet", 5);
      expect(r, JSON.stringify(over)).toMatchObject({ ok: false, refusal: { reason: "evidence" } });
    }
    // The DNS check needs two resolvers, each holding the token.
    const t = tokenFor(NAME, ADDRESS_A);
    const dns = { checks: { file: false, dns: true, official: false, register: false } };
    expect(planMarkLocal(form({ ...dns, dns: [{ resolver: "1.1.1.1", text: `"${t}"` }] }), MARKER, "testnet", 5)).toMatchObject({ ok: false, refusal: { reason: "evidence" } });
    expect(planMarkLocal(form({ ...dns, dns: [{ resolver: "1.1.1.1", text: `"${t}"` }, { resolver: "8.8.8.8", text: `"${t}"` }, { resolver: "", text: "" }] }), MARKER, "testnet", 5).ok).toBe(true);
    // A redirect from the bare domain to its www address, once.
    expect(planMarkLocal(form({ fileStatus: 301, wwwStatus: 200 }), MARKER, "testnet", 5).ok).toBe(true);
  });
});

describe("planning against the chain", () => {
  it("a mark for a name the account holds as a business's", async () => {
    const f = world();
    const r = await planMarkerMark(f.chain, form(), MARKER);
    expect(r).toMatchObject({ ok: true, plan: { name: NAME, account: ADDRESS_A, marker: MARKER, domain: DOMAIN, checks: 1, days: 365, height: f.height, expiresAt: f.height + 365 * DAY, replaces: null, keptNotHeld: false } });
  });

  it("a mark for a name nobody holds yet, kept for the account by the admin", async () => {
    const f = fakeMarks();
    f.addMarker(MARKER);
    f.keepFor("paypal", ADDRESS_A);
    const r = await planMarkerMark(f.chain, form({ domain: "paypal.com", checks: { file: true, dns: false, official: true, register: false } }, "paypal"), MARKER);
    expect(r).toMatchObject({ ok: true, plan: { keptNotHeld: true } });
  });

  it("refuses what the program would refuse once the fee is paid", async () => {
    const cases: [string, (f: ReturnType<typeof fakeMarks>) => void, unknown][] = [
      ["an account never added", (f) => f.addMarker(OTHER_MARKER), { reason: "not_marker" }],
      ["held by another account", (f) => f.register(NAME, ADDRESS_B, "business"), { reason: "held_by_other" }],
      ["held as a person's name", (f) => f.register(NAME, ADDRESS_A, "person"), { reason: "held_as_person" }],
      ["held by the marker itself", (f) => f.register(NAME, MARKER, "business"), { reason: "marker_holds" }],
      ["standing for another trusted marker", (f) => (f.addMarker(OTHER_MARKER), f.mark(NAME, { holder: ADDRESS_A, by: OTHER_MARKER, checks: 1, domain: DOMAIN })), { reason: "standing_other", by: OTHER_MARKER }],
    ];
    for (const [what, change, refusal] of cases) {
      const f = world();
      change(f);
      expect(await planMarkerMark(f.chain, form(), what === "an account never added" ? ADDRESS_B : MARKER), what).toEqual({ ok: false, refusal });
    }
    const retired = world();
    retired.addMarker(MARKER, retired.height - DAY);
    expect(await planMarkerMark(retired.chain, form(), MARKER)).toEqual({ ok: false, refusal: { reason: "retired", voidFrom: retired.height - DAY } });
    // Nobody holds the name: kept for nobody, for another account, or for the marker.
    for (const [keep, reason] of [[null, "not_kept_for_account"], [ADDRESS_B, "not_kept_for_account"], [MARKER, "marker_holds"]] as const) {
      const f = fakeMarks();
      f.addMarker(MARKER);
      if (keep) f.keepFor(NAME, keep);
      expect(await planMarkerMark(f.chain, form(), MARKER), String(keep)).toEqual({ ok: false, refusal: { reason } });
    }
    // Kept for the account, but the account registered as a person.
    const person = fakeMarks();
    person.addMarker(MARKER);
    person.keepFor(NAME, ADDRESS_A);
    person.setKind(ADDRESS_A, "person");
    expect(await planMarkerMark(person.chain, form(), MARKER)).toEqual({ ok: false, refusal: { reason: "account_is_person" } });
  });

  it("may write over its own mark, an ended or expired one, a retired marker's, and, as the admin, any", async () => {
    const own = world();
    own.mark(NAME, { holder: ADDRESS_A, by: MARKER, checks: 1, domain: DOMAIN });
    // Its own standing mark only as a renewal, asked for.
    expect(await planMarkerMark(own.chain, form(), MARKER)).toEqual({ ok: false, refusal: { reason: "already_made", expiresAt: own.get(NAME)!.expiresAt } });
    expect(await planMarkerMark(own.chain, form({ renew: true }), MARKER)).toMatchObject({ ok: true, plan: { replaces: { by: MARKER } } });
    // Once it ended or ran out, no renewal is needed.
    own.set(NAME, { expiresAt: own.height });
    expect(await planMarkerMark(own.chain, form(), MARKER)).toMatchObject({ ok: true, plan: { replaces: { by: MARKER } } });
    for (const change of [
      (f: ReturnType<typeof fakeMarks>) => f.set(NAME, { endedBy: OTHER_MARKER, endedAt: f.height }),
      (f: ReturnType<typeof fakeMarks>) => f.set(NAME, { expiresAt: f.height }),
      (f: ReturnType<typeof fakeMarks>) => f.addMarker(OTHER_MARKER, f.height - DAY),
    ]) {
      const f = world();
      f.addMarker(OTHER_MARKER);
      f.mark(NAME, { holder: ADDRESS_A, by: OTHER_MARKER, checks: 1, domain: DOMAIN });
      change(f);
      expect((await planMarkerMark(f.chain, form(), MARKER)).ok).toBe(true);
    }
    const admin = world();
    admin.addMarker(ADMIN_ACCOUNT);
    admin.mark(NAME, { holder: ADDRESS_A, by: MARKER, checks: 1, domain: DOMAIN });
    expect((await planMarkerMark(admin.chain, form(), ADMIN_ACCOUNT)).ok).toBe(true);
  });

  it("reads nothing when the local rules refuse, and a failed read refuses with nothing kept", async () => {
    const f = world();
    const before = f.asked.length;
    expect((await planMarkerMark(f.chain, form({ domain: "shop.cedar-roofing.com" }), MARKER)).ok).toBe(false);
    expect(f.asked.length).toBe(before);
    f.broken = true;
    expect(await planMarkerMark(f.chain, form(), MARKER)).toEqual({ ok: false, refusal: { reason: "unreadable" } });
  });
});

describe("making the mark", () => {
  it("keeps the record in the vault before Shield is asked, then signs a mark whose key is the token's name's and whose evidence is the record's commitment", async () => {
    const f = world();
    let keptBeforeShield: unknown = null;
    const port = f.writer(MARKER, async () => {
      keptBeforeShield = await loadEvidence(f.session);
    });
    const done = await makeMark({ chain: f.chain, port, session: f.session, random: fixed, now: () => 42 }, form(), MARKER);
    expect(done).toMatchObject({ ok: true, outcome: { kind: "done" } });
    if (!done.ok) throw new Error("refused");
    const kept = await loadEvidence(f.session);
    expect(kept).toHaveLength(1);
    expect(keptBeforeShield).toEqual(kept);
    const entry = kept![0]!;
    expect(entry.salt).toEqual(fixed(32));
    expect(entry.at).toBe(42);
    expect(evidenceCommitment(fixed(32), entry.record)).toEqual({ ok: true, value: done.commitment });
    // The call: chain's builder, the key of the token's name, the commitment, the days.
    const expected = markInputs({ name: NAME, account: ADDRESS_A, marker: MARKER, checks: 1, domain: DOMAIN, evidence: done.commitment, days: 365 });
    if (!expected.ok) throw new Error("builder");
    expect(f.calls.map((c) => c.call)).toEqual([expected.value]);
    const key = nameKey(NAME);
    expect(key.ok && f.calls[0]!.call.inputs[0]).toBe(key.ok ? `${key.value}field` : "");
    expect(port.admin).toEqual([false]);
    expect(f.get(NAME)).toMatchObject({ holder: ADDRESS_A, by: MARKER, evidence: done.commitment, acceptedAt: 0, expiresAt: f.height + 365 * DAY });
    expect(markerRequest(f.calls[0]!.call)).toMatchObject({ fee: "public" });
    expect(MARKER_FEE).toBe("public");
  });

  it("a token for one name never makes a mark for another name's key", async () => {
    const f = world();
    f.register("cedar-roofing-pay", ADDRESS_A, "business");
    // The domain and the record are for cedar-roofing-pay's token; the key is cedar-roofing-pay's, never cedar-roofing's.
    const other = form({}, "cedar-roofing-pay");
    const done = await makeMark({ chain: f.chain, port: f.writer(MARKER), session: f.session, random: fixed }, other, MARKER);
    expect(done.ok).toBe(true);
    const k = nameKey("cedar-roofing-pay");
    expect(f.calls[0]!.call.inputs[0]).toBe(k.ok ? `${k.value}field` : "");
    expect(f.get(NAME)).toBeUndefined();
  });

  it("nothing is signed when the record cannot be kept, or the vault's records are damaged", async () => {
    const f = world();
    const port = f.writer(MARKER);
    const failing = { transaction: async <T,>(work: (tx: never) => T | Promise<T>): Promise<T> => f.session.transaction(async (tx) => work({ ...tx, read: tx.read, write: () => { throw new Error("full"); } } as never)) };
    expect(await makeMark({ chain: f.chain, port, session: failing }, form(), MARKER)).toEqual({ ok: false, refusal: { reason: "not_kept" } });
    await f.session.transaction((tx) => tx.write(EVIDENCE_COLLECTION, { v: 1, entries: [{ nonsense: true }] }));
    expect(await makeMark({ chain: f.chain, port, session: f.session }, form(), MARKER)).toEqual({ ok: false, refusal: { reason: "damaged" } });
    expect(port.shield.calls.execute).toEqual([]);
  });

  it("a declined or refused mark takes its record back off this device; one whose end is not known keeps it", async () => {
    for (const failure of [
      { kind: "not_sent", problem: "declined", detail: "declined" },
      { kind: "not_sent", problem: "rejected", detail: "rejected" },
    ] as const) {
      const f = world();
      f.failNext(MARKER, failure);
      expect(await makeMark({ chain: f.chain, port: f.writer(MARKER), session: f.session }, form(), MARKER)).toMatchObject({ ok: true, outcome: failure });
      expect(await loadEvidence(f.session)).toEqual([]);
    }
    const f = world();
    f.failNext(MARKER, { kind: "maybe", detail: "timeout" });
    expect(await makeMark({ chain: f.chain, port: f.writer(MARKER), session: f.session }, form(), MARKER)).toMatchObject({ ok: true, outcome: { kind: "maybe" } });
    expect(await loadEvidence(f.session)).toHaveLength(1);
  });

  it("a mark the program refuses after planning (another marker's lands first) is reported, and its record goes", async () => {
    const f = world();
    f.addMarker(OTHER_MARKER);
    const port = f.writer(MARKER, () => void f.mark(NAME, { holder: ADDRESS_A, by: OTHER_MARKER, checks: 1, domain: DOMAIN }));
    expect(await makeMark({ chain: f.chain, port, session: f.session }, form(), MARKER)).toMatchObject({ ok: true, outcome: { kind: "not_sent", detail: "rejected_standing" } });
    expect(await loadEvidence(f.session)).toEqual([]);
  });
});

describe("while the marks program is not deployed", () => {
  it("the real build's table: nothing is read, kept or signed", async () => {
    const asked: string[] = [];
    const chain = { explorer: createExplorer({ network: NETWORKS.testnet, fetch: async (u) => (asked.push(u), new Response("null")) }) };
    const f = world();
    const port = f.writer(MARKER);
    expect(await makeMark({ chain, port, session: f.session }, form(), MARKER)).toEqual({ ok: false, refusal: { reason: "not_live" } });
    expect(await endMark({ chain, port }, NAME, MARKER)).toEqual({ ok: false, refusal: { reason: "not_live" } });
    expect(await readKept(chain, [], MARKER)).toEqual([]);
    expect(asked).toEqual([]);
    expect(port.shield.calls.execute).toEqual([]);
    expect(await loadEvidence(f.session)).toEqual([]);
  });

  it("through the wallet's real write path, the pinned-edition check stops it before Shield is asked, and the record goes", async () => {
    const f = world();
    const shield = createFakeShield({ connect: ["approve"], execute: [{ value: { transactionId: "at1x" } }] });
    const port = markerPort((r, o) => sendWrite({ port: shield, explorer: createExplorer({ network: NETWORKS.testnet, fetch: async () => new Response("null") }) }, r, o), () => MARKER);
    expect(await makeMark({ chain: f.chain, port, session: f.session }, form(), MARKER)).toEqual({ ok: false, refusal: { reason: "not_live" } });
    expect(shield.calls.execute).toEqual([]);
    expect(await loadEvidence(f.session)).toEqual([]);
    expect(f.get(NAME)).toBeUndefined();
  });
});

describe("ending a mark", () => {
  it("ends this marker's own mark, and reads it back ended by this marker", async () => {
    const f = world();
    f.mark(NAME, { holder: ADDRESS_A, by: MARKER, checks: 1, domain: DOMAIN });
    const port = f.writer(MARKER);
    expect(await endMark({ chain: f.chain, port }, NAME, MARKER)).toEqual({ ok: true, outcome: { kind: "done" } });
    const call = unmarkInputs(NAME);
    expect(call.ok && f.calls[0]!.call).toEqual(call.ok ? call.value : null);
    expect(f.get(NAME)).toMatchObject({ endedBy: MARKER, endedAt: f.height });
  });

  it("refuses another trusted marker's mark, one that already ended by an end that counts, no mark, a bad name, a retired marker", async () => {
    const f = world();
    f.addMarker(OTHER_MARKER);
    f.mark(NAME, { holder: ADDRESS_A, by: OTHER_MARKER, checks: 1, domain: DOMAIN });
    expect(await planUnmark(f.chain, NAME, MARKER)).toEqual({ ok: false, refusal: { reason: "other_marker", by: OTHER_MARKER } });
    f.set(NAME, { endedBy: ADDRESS_A, endedAt: f.height });
    expect(await planUnmark(f.chain, NAME, MARKER)).toEqual({ ok: false, refusal: { reason: "already_ended", by: "holder" } });
    f.set(NAME, { endedBy: OTHER_MARKER, endedAt: f.height });
    expect(await planUnmark(f.chain, NAME, MARKER)).toEqual({ ok: false, refusal: { reason: "already_ended", by: "marker" } });
    expect(await planUnmark(f.chain, "nobody-here", MARKER)).toEqual({ ok: false, refusal: { reason: "no_mark" } });
    expect(await planUnmark(f.chain, "Not A Name", MARKER)).toEqual({ ok: false, refusal: { reason: "bad_name" } });
    expect(await planUnmark(f.chain, NAME, ADDRESS_B)).toEqual({ ok: false, refusal: { reason: "not_marker" } });
    f.addMarker(MARKER, f.height - 1);
    expect(await planUnmark(f.chain, NAME, MARKER)).toEqual({ ok: false, refusal: { reason: "retired", voidFrom: f.height - 1 } });
  });

  it("may end a retired marker's mark, one whose end does not count, and, as the admin, any", async () => {
    const f = world();
    f.addMarker(OTHER_MARKER, f.height - DAY);
    f.mark(NAME, { holder: ADDRESS_A, by: OTHER_MARKER, checks: 1, domain: DOMAIN, ago: 2 });
    // Ended by the retired marker after it was voided: that end does not count.
    f.set(NAME, { endedBy: OTHER_MARKER, endedAt: f.height });
    expect(await planUnmark(f.chain, NAME, MARKER)).toMatchObject({ ok: true, plan: { byMe: false } });
    expect(await endMark({ chain: f.chain, port: f.writer(MARKER) }, NAME, MARKER)).toEqual({ ok: true, outcome: { kind: "done" } });
    const admin = world();
    admin.addMarker(ADMIN_ACCOUNT);
    admin.addMarker(OTHER_MARKER);
    admin.mark(NAME, { holder: ADDRESS_A, by: OTHER_MARKER, checks: 1, domain: DOMAIN });
    expect(await endMark({ chain: admin.chain, port: admin.writer(ADMIN_ACCOUNT) }, NAME, ADMIN_ACCOUNT)).toEqual({ ok: true, outcome: { kind: "done" } });
  });
});

describe("the records kept", () => {
  it("each record with what the chain says of its mark now", async () => {
    const f = world();
    const deps = { chain: f.chain, port: f.writer(MARKER), session: f.session };
    let t = 1;
    const at = () => t++;
    const one = await makeMark({ ...deps, now: at }, form(), MARKER);
    f.register("birch-tiles", ADDRESS_B, "business");
    const two = await makeMark({ ...deps, now: at }, { ...form({ domain: "birch-tiles.com" }, "birch-tiles", ADDRESS_B) }, MARKER);
    if (!one.ok || !two.ok) throw new Error("not made");
    const kept = (await loadEvidence(f.session))!;
    const states = async () => Object.fromEntries((await readKept(f.chain, kept, MARKER)).map((v) => [v.entry.record.name, [v.state.kind, v.canEnd, v.canRemove]]));
    expect(await states()).toEqual({ [NAME]: ["waiting", true, false], "birch-tiles": ["waiting", true, false] });
    f.set(NAME, { acceptedAt: f.height });
    f.set("birch-tiles", { endedBy: ADDRESS_B, endedAt: f.height });
    expect(await states()).toEqual({ [NAME]: ["accepted", true, false], "birch-tiles": ["ended", false, false] });
    f.height += EVIDENCE_KEEP_BLOCKS;
    expect((await states())["birch-tiles"]).toEqual(["ended", false, true]);
    // Replaced: kept until a year after the replaced mark could have ended (made at the latest when the one there now was).
    f.set(NAME, { evidence: 5n });
    expect((await states())[NAME]).toEqual(["replaced", false, false]);
    f.height = f.get(NAME)!.markedAt + 365 * DAY + EVIDENCE_KEEP_BLOCKS;
    expect((await states())[NAME]).toEqual(["replaced", false, true]);
    f.broken = true;
    expect((await states())[NAME]?.[0]).toBe("failed");
  });

  it("read back are checked in full; a tampered record or commitment reads as damaged", async () => {
    const f = world();
    await makeMark({ chain: f.chain, port: f.writer(MARKER), session: f.session, random: fixed }, form(), MARKER);
    const raw = JSON.parse(f.session.data.get(EVIDENCE_COLLECTION)!);
    expect(parseEvidence(raw)).toHaveLength(1);
    const entry = raw.entries[0];
    for (const bad of [
      { ...entry, commitment: "12345" },
      { ...entry, salt: "AAAA" },
      { ...entry, days: 401 },
      { ...entry, record: { ...entry.record, notes: "changed after" } },
      { ...entry, record: { ...entry.record, domain: "cedar-roofing.net" } },
      { ...entry, extra: 1 },
      { ...entry, sentAt: -1 },
      { ...entry, sentAt: "1" },
      (({ sentAt: _, ...rest }) => rest)(entry),
    ])
      expect(parseEvidence({ v: 1, entries: [bad] })).toBeNull();
    expect(parseEvidence({ v: 1, entries: [entry, entry] })).toBeNull();
    expect(parseEvidence(undefined)).toEqual([]);
    // Removing it, and keeping more than the limit.
    expect(await removeEvidence(f.session, BigInt(entry.commitment))).toBe(true);
    expect(await loadEvidence(f.session)).toEqual([]);
    expect(MAX_EVIDENCE).toBe(100);
  });

  it("survive a lock and reopen, and travel in the account file", async () => {
    const ctx = memoryVault();
    const made = await createAccount(ctx, { username: "marker-one", role: "business", passphrase: PASSPHRASE });
    if (!made.ok) throw new Error("account");
    const p = planMarkLocal(form(), MARKER, "testnet", 6_000_000);
    if (!p.ok) throw new Error("plan");
    const entry = newEvidence(p.plan.record, 365, 9, fixed)!;
    expect(await keepEvidence(made.session, entry)).toEqual({ ok: true });
    const file = await exportAccount(ctx, made.session);
    made.session.lock();
    const back = await unlockAccount(ctx, { username: "marker-one", role: "business", passphrase: PASSPHRASE });
    if (!back.ok) throw new Error(back.reason);
    expect(await loadEvidence(back.session)).toEqual([entry]);
    const other = vaultContext({ store: new MemoryStore() });
    const opened = await importAccount(other, { file, username: "marker-one", role: "business", passphrase: PASSPHRASE });
    if (!opened.ok) throw new Error(opened.reason);
    expect(await loadEvidence(opened.session)).toEqual([entry]);
  });
});

describe("the checks this page makes", () => {
  it("each check bit is the one core names", () => {
    expect(MARK_CHECKS).toEqual({ DOMAIN_FILE: 1, DOMAIN_DNS: 2, OFFICIAL_DOMAIN: 4, PUBLIC_REGISTER: 8 });
  });
});

describe("a mark that may still land", () => {
  const states = async (f: ReturnType<typeof fakeMarks>, now: number) =>
    (await readKept(f.chain, (await loadEvidence(f.session))!, MARKER, { now })).map((v) => [v.state.kind, v.canRemove]);

  it("a record whose mark Shield may still send cannot be removed until the hold has run, and is there when the mark lands", async () => {
    const f = world();
    const deps = { chain: f.chain, port: f.writer(MARKER), session: f.session, random: fixed, now: () => 1_000 };
    f.failNext(MARKER, { kind: "maybe", detail: "timeout" });
    const done = await makeMark(deps, form(), MARKER);
    if (!done.ok) throw new Error("refused");
    expect(done.outcome).toEqual({ kind: "maybe", detail: "timeout" });
    expect(await states(f, 1_000 + MARK_SEND_HOLD_MS - 1)).toEqual([["no_mark", false]]);
    expect(await removeKept(deps, done.commitment, MARKER, { now: 1_000 + MARK_SEND_HOLD_MS - 1 })).toEqual({ ok: false, reason: "kept" });
    // The mark lands later, with the record's commitment: the record is still on this device.
    f.mark(NAME, { holder: ADDRESS_A, by: MARKER, checks: 1, domain: DOMAIN, evidence: done.commitment });
    expect(await states(f, 1_000 + MARK_SEND_HOLD_MS - 1)).toEqual([["waiting", false]]);
    expect((await loadEvidence(f.session))!.map((e) => e.commitment)).toEqual([done.commitment]);
  });

  it("once the hold has run with no mark, the record may go", async () => {
    const f = world();
    const deps = { chain: f.chain, port: f.writer(MARKER), session: f.session, random: fixed, now: () => 1_000 };
    f.failNext(MARKER, { kind: "maybe", detail: "timeout" });
    const done = await makeMark(deps, form(), MARKER);
    if (!done.ok) throw new Error("refused");
    expect(await states(f, 1_000 + MARK_SEND_HOLD_MS)).toEqual([["no_mark", true]]);
    expect(await removeKept({ ...deps, now: () => 1_000 + MARK_SEND_HOLD_MS }, done.commitment, MARKER)).toEqual({ ok: true });
    expect(await loadEvidence(f.session)).toEqual([]);
  });

  it("no second mark while the first may still land; one that landed is made again only as a renewal", async () => {
    const f = world();
    let t = 1_000;
    const deps = { chain: f.chain, port: f.writer(MARKER), session: f.session, now: () => t };
    // Not landed, end not known: a second try is refused, and nothing more is kept or sent.
    f.failNext(MARKER, { kind: "maybe", detail: "timeout" });
    expect(await makeMark(deps, form(), MARKER)).toMatchObject({ ok: true, outcome: { kind: "maybe" } });
    t += 60_000;
    expect(await makeMark(deps, form(), MARKER)).toEqual({ ok: false, refusal: { reason: "may_still_land", sentAt: 1_000, until: 1_000 + MARK_SEND_HOLD_MS } });
    expect(f.calls).toHaveLength(1);
    expect(await loadEvidence(f.session)).toHaveLength(1);
    // Landed, though the page was told it may not have: the same form is refused as already made.
    const g = world();
    const gd = { chain: g.chain, port: g.writer(MARKER), session: g.session, now: () => t };
    g.landButSay(MARKER, { kind: "maybe", detail: "timeout" });
    const first = await makeMark(gd, form(), MARKER);
    if (!first.ok) throw new Error("refused");
    expect(g.get(NAME)?.evidence).toBe(first.commitment);
    g.set(NAME, { acceptedAt: g.height });
    expect(await makeMark(gd, form(), MARKER)).toEqual({ ok: false, refusal: { reason: "already_made", expiresAt: g.get(NAME)!.expiresAt } });
    expect(await planMarkerMark(g.chain, form(), MARKER)).toEqual({ ok: false, refusal: { reason: "already_made", expiresAt: g.get(NAME)!.expiresAt } });
    expect(g.calls).toHaveLength(1);
    expect(g.get(NAME)?.acceptedAt).toBe(g.height);
    // Asked for on purpose, it is a renewal.
    expect(await makeMark(gd, form({ renew: true }), MARKER)).toMatchObject({ ok: true, outcome: { kind: "done" } });
    expect(g.calls).toHaveLength(2);
    expect(g.get(NAME)?.acceptedAt).toBe(0);
  });

  it("a replaced record stays until a year after its mark could have ended", async () => {
    const f = world();
    let t = 1_000;
    const deps = { chain: f.chain, port: f.writer(MARKER), session: f.session, now: () => t };
    const first = await makeMark(deps, form(), MARKER);
    if (!first.ok) throw new Error("refused");
    f.set(NAME, { acceptedAt: f.height });
    f.height += 1;
    t += MARK_SEND_HOLD_MS;
    const renewed = await makeMark(deps, form({ renew: true }), MARKER);
    if (!renewed.ok) throw new Error("refused");
    const view = async () => (await readKept(f.chain, (await loadEvidence(f.session))!, MARKER, { now: t })).find((v) => v.entry.commitment === first.commitment)!;
    const until = f.get(NAME)!.markedAt + 365 * DAY + EVIDENCE_KEEP_BLOCKS;
    expect(await view()).toMatchObject({ state: { kind: "replaced", until }, canRemove: false });
    expect(await removeKept({ ...deps, now: () => t }, first.commitment, MARKER)).toEqual({ ok: false, reason: "kept" });
    f.height = until;
    expect(await view()).toMatchObject({ state: { kind: "replaced" }, canRemove: true });
  });

  it("a retired marker reads its records, and can end or make nothing from them", async () => {
    const f = world();
    const done = await makeMark({ chain: f.chain, port: f.writer(MARKER), session: f.session }, form(), MARKER);
    if (!done.ok) throw new Error("refused");
    f.addMarker(MARKER, f.height - 1);
    const [v] = await readKept(f.chain, (await loadEvidence(f.session))!, MARKER, { trusted: false });
    expect(v).toMatchObject({ state: { kind: "waiting" }, canEnd: false, canMake: false, canRemove: false });
  });
});

describe("a name the admin keeps for the business after the marker's check (section 5)", () => {
  const PAYPAL = form({ domain: "paypal.com", checks: { file: true, dns: false, official: true, register: false } }, "paypal");
  function reserved() {
    const f = fakeMarks();
    f.addMarker(MARKER);
    f.addMarker(ADMIN_ACCOUNT);
    f.reserve("paypal");
    return f;
  }

  it("the marker keeps the record first, with nothing signed; the admin then keeps the name; the mark is made from that record", async () => {
    const f = reserved();
    const deps = { chain: f.chain, port: f.writer(MARKER), session: f.session, random: fixed, now: () => 5 };
    // Making the mark now is refused, and nothing is kept.
    expect(await makeMark(deps, PAYPAL, MARKER)).toEqual({ ok: false, refusal: { reason: "not_kept_for_account" } });
    expect(await loadEvidence(f.session)).toEqual([]);
    expect(await planMarkerMark(f.chain, PAYPAL, MARKER)).toMatchObject({ ok: true, plan: { awaitingReserve: true, keptNotHeld: true } });
    // Keeping the record: planned by every rule, kept, nothing signed.
    const kept = await keepRecord(deps, PAYPAL, MARKER);
    if (!kept.ok) throw new Error("refused");
    expect(f.calls).toEqual([]);
    expect(deps.port.shield.calls.execute).toEqual([]);
    const entries = (await loadEvidence(f.session))!;
    expect(entries).toMatchObject([{ commitment: kept.commitment, sentAt: null }]);
    expect(await keepRecord(deps, PAYPAL, MARKER)).toEqual({ ok: false, refusal: { reason: "record_waiting" } });
    expect(await readKept(f.chain, entries, MARKER)).toMatchObject([{ state: { kind: "awaiting_reserve", ready: false }, canMake: false, canRemove: true }]);
    expect(await makeKeptMark(deps, kept.commitment, MARKER)).toEqual({ ok: false, refusal: { reason: "not_kept_for_account" } });
    // The admin, a marker on another device, keeps the name.
    const admin = f.writer(ADMIN_ACCOUNT);
    expect(await keepName({ chain: f.chain, port: admin }, ADMIN_ACCOUNT, tokenFor("paypal", ADDRESS_A))).toEqual({ ok: true, outcome: { kind: "done" } });
    expect(await readKept(f.chain, entries, MARKER)).toMatchObject([{ state: { kind: "awaiting_reserve", ready: true }, canMake: true }]);
    // The mark is made from the same record, salt and commitment.
    const made = await makeKeptMark(deps, kept.commitment, MARKER);
    expect(made).toMatchObject({ ok: true, outcome: { kind: "done" }, commitment: kept.commitment });
    expect(f.get("paypal")).toMatchObject({ holder: ADDRESS_A, by: MARKER, evidence: kept.commitment, checks: 5 });
    expect((await loadEvidence(f.session))!).toMatchObject([{ commitment: kept.commitment, sentAt: 5, salt: fixed(32) }]);
    expect(await makeKeptMark(deps, kept.commitment, MARKER)).toEqual({ ok: false, refusal: { reason: "not_found" } });
  });

  it("a record made from but not sent goes back to waiting; one for a name that needs no keeping, or that the admin may not keep, is refused", async () => {
    const f = reserved();
    const deps = { chain: f.chain, port: f.writer(MARKER), session: f.session, now: () => 5 };
    const kept = await keepRecord(deps, PAYPAL, MARKER);
    if (!kept.ok) throw new Error("refused");
    f.keepFor("paypal", ADDRESS_A);
    f.failNext(MARKER, { kind: "not_sent", problem: "declined", detail: "declined" });
    expect(await makeKeptMark(deps, kept.commitment, MARKER)).toMatchObject({ ok: true, outcome: { kind: "not_sent" } });
    expect((await loadEvidence(f.session))!).toMatchObject([{ commitment: kept.commitment, sentAt: null }]);
    // The name is kept for the account now: make the mark instead.
    expect(await keepRecord(deps, PAYPAL, MARKER)).toEqual({ ok: false, refusal: { reason: "not_needed" } });
    // A name off the business list that nobody holds is never kept by the admin: nothing to wait for.
    const g = fakeMarks();
    g.addMarker(MARKER);
    expect(await keepRecord({ ...deps, chain: g.chain, session: g.session }, form(), MARKER)).toEqual({ ok: false, refusal: { reason: "not_kept_for_account" } });
    expect(await loadEvidence(g.session)).toEqual([]);
  });

  it("the admin, a marker on this device, keeps a name only for a token whose record is here", async () => {
    const f = reserved();
    const token = tokenFor("paypal", ADDRESS_A);
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, token, {}, [])).toEqual({ ok: false, refusal: { reason: "no_record" } });
    const admin = f.writer(ADMIN_ACCOUNT);
    expect(await keepName({ chain: f.chain, port: admin }, ADMIN_ACCOUNT, token, {}, [])).toEqual({ ok: false, refusal: { reason: "no_record" } });
    expect(admin.shield.calls.execute).toEqual([]);
    const kept = await keepRecord({ chain: f.chain, session: f.session }, PAYPAL, ADMIN_ACCOUNT);
    if (!kept.ok) throw new Error(JSON.stringify(kept));
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, token, {}, (await loadEvidence(f.session))!)).toMatchObject({ ok: true, plan: { name: "paypal", account: ADDRESS_A } });
  });
});

describe("the account that signs", () => {
  it("nothing is sent when Shield holds another account than the one the call was planned for", async () => {
    const f = world();
    const shield = createFakeShield({ address: ADDRESS_B, connect: ["approve"], execute: [{ value: { transactionId: "at1x" } }] });
    const write = async (r: Parameters<typeof sendWrite>[1], o: Parameters<typeof sendWrite>[2]) => sendWrite({ port: shield, explorer: f.chain.explorer }, r, o);
    const port = markerPort(write, () => ADDRESS_B);
    expect(await makeMark({ chain: f.chain, port, session: f.session }, form(), MARKER)).toMatchObject({ ok: true, outcome: { kind: "not_sent", problem: "refused", detail: "account_changed" } });
    expect(await endMark({ chain: f.chain, port }, NAME, MARKER)).toMatchObject({ ok: false });
    expect(shield.calls.execute).toEqual([]);
    expect(await loadEvidence(f.session)).toEqual([]);
    const none = markerPort(write, () => null);
    expect(await none.send({ program: "x", function: "y", inputs: [] } as never, { admin: false, as: MARKER })).toEqual({ kind: "not_sent", problem: "refused", detail: "not_connected" });
    expect(shield.calls.execute).toEqual([]);
  });
});
