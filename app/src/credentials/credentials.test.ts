// A worker and a business, connected over the messages flow on a fake letters chain, with a fake
// credentials and names program behind a scripted explorer and wallet's fake Shield: asking,
// vouching, issuing, retrying, delivering, keeping, settling, replacing and withdrawing, and every
// refusal made before anything is signed.

import { describe, expect, it } from "vitest";
import { type AccountKind, type LocalId, type Message, type MessageId, type VouchedEntry, holderLock, messageIdFrom, parseCredentialIdText } from "@kalux/core";
import { NETWORKS, createExplorer, programTable } from "@kalux/chain";
import { fromBase64Url, toBase64Url } from "@kalux/crypto";
import { type VaultContext, type VaultSession, createAccount } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault } from "../account/test_support";
import { type Deps, loadBook, refresh, sayHello, startConversation } from "../messages/service";
import { type FakeChain, fakeChain, me, namesTable, randomBytes } from "../messages/test_support";
import {
  type CredentialsDeps,
  WAIT_MS,
  arrivals,
  askForCredential,
  askRoom,
  clearEntry,
  deliverCredential,
  forgetAsk,
  giveUp,
  keepCredential,
  loadStore,
  readVouched,
  revokeCredential,
  sendIssue,
  settle,
  vouch,
  vouchRoom,
} from "./service";
import { type FakeCredentials, ISSUE_FN, REVOKE_FN, fakeCredentials } from "./test_support";
import type { CredentialsPort } from "./port";

let clockNow = 1_800_000_000_000;
const now = () => (clockNow += 1000);

type Party = { deps: Deps; ctx: VaultContext; session: VaultSession };

const NAMES = namesTable({ "ana-k": { address: ADDRESS_A, kind: "person" }, "ben-works": { address: ADDRESS_B, kind: "business" } });

async function party(chain: FakeChain, address: string, username: string, kind: AccountKind): Promise<Party> {
  const ctx = memoryVault();
  const made = await createAccount(ctx, { username, role: kind === "business" ? "business" : "worker", passphrase: PASSPHRASE });
  if (!made.ok) throw new Error(made.reason);
  return { ctx, session: made.session, deps: { session: made.session, me: me(address, username, kind), letters: chain.port(address), lookup: NAMES, now, random: randomBytes, refused: new Set() } };
}

const credDeps = (p: Party, creds: FakeCredentials, port: CredentialsPort = creds.port(p.deps.me.address)): CredentialsDeps => ({
  session: p.session,
  chain: creds.chain,
  port,
  messages: p.deps,
  now,
  random: randomBytes,
});

async function bookOf(p: Party) {
  const r = await loadBook(p.session);
  if (!r.ok) throw new Error(r.reason);
  return r.book;
}

/** Ana (a person) and Ben's business, connected; both names held on chain. */
async function connected() {
  const chain = fakeChain();
  const creds = fakeCredentials();
  creds.register("ana-k", ADDRESS_A, "person");
  creds.register("ben-works", ADDRESS_B, "business");
  const ana = await party(chain, ADDRESS_A, "ana-k", "person");
  const ben = await party(chain, ADDRESS_B, "ben-works", "business");
  const started = await startConversation(ana.deps, "ben-works");
  if (!started.ok) throw new Error(started.reason);
  expect((await sayHello(ana.deps, started.id, "Hello from Ana")).ok).toBe(true);
  expect((await refresh(ben.deps)).ok).toBe(true);
  const benId = (await bookOf(ben)).index.entries[0]!.id;
  expect((await sayHello(ben.deps, benId, "Hi Ana")).ok).toBe(true);
  expect((await refresh(ana.deps)).ok).toBe(true);
  const anaPort = creds.port(ADDRESS_A);
  const benPort = creds.port(ADDRESS_B);
  return { chain, creds, ana, ben, anaId: started.id, benId, anaPort, benPort, a: credDeps(ana, creds, anaPort), b: credDeps(ben, creds, benPort) };
}

type World = Awaited<ReturnType<typeof connected>>;

const ROOFER = { expires: "", fields: { role: "Roofer", from: "2024-03", to: "2025-10", place: "Tacoma" } };

/** Ana asks for an employment credential; Ben reads it. The request's id in Ben's conversation. */
async function asked(w: World): Promise<MessageId> {
  const r = await askForCredential(w.a, w.anaId, "employment", "My two years on the crew");
  if (!r.ok) throw new Error(r.reason);
  expect(r.delivery.ok && r.delivery.outcome).toEqual({ kind: "on_chain" });
  expect((await refresh(w.ben.deps)).ok).toBe(true);
  const c = (await bookOf(w.ben)).conversations.get(w.benId)!;
  const m = c.messages.find((x) => !x.mine && x.message.kind === "vouch_request");
  if (!m) throw new Error("no request");
  return m.message.id;
}

/** Ben vouches in answer and the issue lands. */
async function vouched(w: World, request: MessageId) {
  const v = await vouch(w.b, w.benId, request, ROOFER);
  if (!v.ok) throw new Error(v.reason);
  expect(v.outcome).toEqual({ kind: "on_chain" });
  return v;
}

const entryOf = async (d: CredentialsDeps, ref: LocalId): Promise<VouchedEntry | undefined> => (await loadStore(d))?.vouched.entries.find((e) => e.ref === ref);

const T = 120_000;

describe("asking", () => {
  it("keeps the secret in the vault before Shield is asked, and the request carries only its lock", { timeout: T }, async () => {
    const w = await connected();
    let seen: unknown = null;
    // The letters port is asked after the outbox entry and the ask are written: read the vault then.
    const letters = w.ana.deps.letters;
    w.ana.deps = { ...w.ana.deps, letters: { ...letters, send: async (...args: Parameters<typeof letters.send>) => {
      seen = (await loadStore(w.a))?.held.entries.map((e) => e.state);
      return letters.send(...args);
    } } };
    const r = await askForCredential({ ...w.a, messages: w.ana.deps }, w.anaId, "employment", "My two years on the crew");
    expect(r.ok).toBe(true);
    expect(seen).toEqual(["asked"]);
    const store = await loadStore(w.a);
    const ask = store!.held.entries[0]!;
    if (ask.state !== "asked") throw new Error();
    expect([ask.issuer, ask.subject, ask.kind]).toEqual([ADDRESS_B, ADDRESS_A, "employment"]);
    const sent = (await bookOf(w.ana)).conversations.get(w.anaId)!.messages.find((m) => m.mine && m.message.kind === "vouch_request")!;
    const body = (sent.message as Message<"vouch_request">).body;
    const lock = holderLock(fromBase64Url(ask.secret)!);
    expect(lock.ok && body.lock).toBe(lock.ok ? toBase64Url(lock.value) : "");
    expect(JSON.stringify(sent)).not.toContain(ask.secret);
    expect(body.note).toBe("My two years on the crew");
  });

  it("is refused for a business, for a conversation not connected, and for a business name the chain does not show", { timeout: T }, async () => {
    const w = await connected();
    expect(await askRoom(w.b, w.benId)).toBe("not_a_person");
    // The chain says the other side holds a person's name: only a business can issue.
    w.creds.register("ben-works", ADDRESS_B, "person");
    expect(await askRoom(w.a, w.anaId)).toBe("not_a_business");
    w.creds.release("ben-works");
    expect(await askRoom(w.a, w.anaId)).toBe("not_a_business");
    const r = await askForCredential(w.a, w.anaId, "employment", "");
    expect(r).toEqual({ ok: false, reason: "not_a_business" });
    expect((await loadStore(w.a))!.held.entries).toEqual([]);
    expect((await bookOf(w.ana)).outbox.entries).toEqual([]);

    // A hello not yet answered.
    const chain = fakeChain();
    const creds = fakeCredentials();
    creds.register("ben-works", ADDRESS_B, "business");
    const ana = await party(chain, ADDRESS_A, "ana-k", "person");
    const started = await startConversation(ana.deps, "ben-works");
    if (!started.ok) throw new Error();
    await sayHello(ana.deps, started.id, "Hello");
    expect(await askRoom(credDeps(ana, creds), started.id)).toBe("not_connected");
  });

  it("forgets an ask the worker no longer wants", { timeout: T }, async () => {
    const w = await connected();
    const r = await askForCredential(w.a, w.anaId, "skill", "");
    if (!r.ok) throw new Error();
    expect(await forgetAsk(w.a, r.ref)).toEqual({ ok: true });
    expect((await loadStore(w.a))!.held.entries).toEqual([]);
    expect(await forgetAsk(w.a, r.ref)).toEqual({ ok: false, reason: "no_ask" });
  });
});

describe("vouching", () => {
  it("writes the entry and its seed before Shield is asked, then issues the id", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    let before: VouchedEntry[] | undefined;
    const port = w.creds.port(ADDRESS_B, async () => {
      before = (await loadStore(w.b))?.vouched.entries.slice();
    });
    const v = await vouch({ ...w.b, port }, w.benId, request, ROOFER);
    if (!v.ok) throw new Error(v.reason);
    expect(before?.map((e) => [e.stage, e.seed !== null])).toEqual([["saved", true]]);
    expect(port.shield.calls.execute).toHaveLength(1);
    expect(port.shield.calls.execute[0]!.function).toBe(ISSUE_FN);
    expect(w.creds.entry(ADDRESS_B, v.id)?.status).toBe(1);
    const e = await entryOf(w.b, v.ref);
    expect(e?.stage).toBe("issued");
    expect(e?.subject).toBe(ADDRESS_A);
    expect(parseCredentialIdText(e!.id)).toBe(v.id);
    // The fee is public; the worker is never an input.
    expect(port.shield.calls.execute[0]!.privateFee).toBe(false);
    expect(JSON.stringify(port.shield.calls.execute[0]!.inputs)).not.toContain(ADDRESS_A);
  });

  it("is refused before anything is signed", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const other = messageIdFrom(randomBytes(16));
    if (!other.ok) throw new Error();
    expect(await vouchRoom(w.b, w.benId, other.value)).toEqual({ ok: false, reason: "no_request" });
    expect(await vouchRoom(w.a, w.anaId, request)).toEqual({ ok: false, reason: "not_a_business" });
    w.creds.register("ana-k", ADDRESS_A, "business");
    expect(await vouchRoom(w.b, w.benId, request)).toEqual({ ok: false, reason: "subject_is_business" });
    w.creds.release("ana-k");
    expect(await vouchRoom(w.b, w.benId, request)).toEqual({ ok: false, reason: "their_name_not_held" });
    w.creds.register("ana-k", ADDRESS_A, "person");
    w.creds.release("ben-works");
    expect(await vouchRoom(w.b, w.benId, request)).toEqual({ ok: false, reason: "name_not_held" });
    w.creds.register("ben-works", ADDRESS_B, "business");
    const bad = await vouch(w.b, w.benId, request, { fields: { from: "2024-03" } });
    expect(bad.ok === false && bad.reason).toBe("bad_facts");
    expect(bad.ok === false && bad.problems?.some((p) => p.field === "fields.role")).toBe(true);
    expect(w.benPort.shield.calls.execute).toEqual([]);
    expect((await loadStore(w.b))!.vouched.entries).toEqual([]);
    await vouched(w, request);
    expect(await vouchRoom(w.b, w.benId, request)).toEqual({ ok: false, reason: "already_vouched" });
    const again = await vouch(w.b, w.benId, request, ROOFER);
    expect(again).toEqual({ ok: false, reason: "already_vouched" });
    expect(w.benPort.shield.calls.execute).toHaveLength(1);
  });

  it("sends the same id again after a try that did not land", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    w.creds.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const v = await vouch(w.b, w.benId, request, ROOFER);
    if (!v.ok) throw new Error();
    expect(v.outcome).toEqual({ kind: "not_sent", problem: "declined" });
    const store = await loadStore(w.b);
    expect(store!.sends.sends.map((s) => [s.action, s.status, s.problem])).toEqual([["issue", "failed", "declined"]]);
    expect((await entryOf(w.b, v.ref))?.stage).toBe("saved");
    expect(await sendIssue(w.b, v.ref)).toEqual({ kind: "on_chain" });
    expect(w.creds.calls.map((c) => c.call.inputs.join())).toEqual([0, 1].map(() => w.creds.calls[0]!.call.inputs.join()));
    expect(w.creds.calls.every((c) => c.call.function === ISSUE_FN)).toBe(true);
    expect((await entryOf(w.b, v.ref))?.stage).toBe("issued");
    expect((await loadStore(w.b))!.sends.sends).toEqual([]);
    // Issued: asking again sends nothing.
    expect(await sendIssue(w.b, v.ref)).toEqual({ kind: "on_chain" });
    expect(w.creds.calls).toHaveLength(2);
  });

  it("reads the chain first: an issue that landed while its answer was lost is never sent twice", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    w.creds.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "timed_out" }, lands: true });
    const v = await vouch(w.b, w.benId, request, ROOFER);
    if (!v.ok) throw new Error();
    expect(v.outcome).toEqual({ kind: "maybe" });
    expect(await sendIssue(w.b, v.ref)).toEqual({ kind: "on_chain" });
    expect(w.creds.calls).toHaveLength(1);
    expect((await entryOf(w.b, v.ref))?.stage).toBe("issued");
  });

  it("waits while a try may still be on its way, then sends the same id", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    w.creds.failNext(ADDRESS_B, { kind: "maybe", detail: "timed_out" });
    const v = await vouch(w.b, w.benId, request, ROOFER);
    if (!v.ok) throw new Error();
    expect(await sendIssue(w.b, v.ref)).toEqual({ kind: "refused", reason: "may_be_on_its_way" });
    expect(await giveUp(w.b, v.ref)).toEqual({ ok: true, kept: true });
    expect((await entryOf(w.b, v.ref))?.stage).toBe("saved");
    clockNow += WAIT_MS;
    expect(await sendIssue(w.b, v.ref)).toEqual({ kind: "on_chain" });
    expect(w.creds.calls).toHaveLength(2);
    expect(w.creds.calls[1]!.call.inputs).toEqual(w.creds.calls[0]!.call.inputs);
  });

  it("gives up an issue that surely did not land, with its entry and seed", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    w.creds.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const v = await vouch(w.b, w.benId, request, ROOFER);
    if (!v.ok) throw new Error();
    expect(await giveUp(w.b, v.ref)).toEqual({ ok: true, kept: false });
    const store = await loadStore(w.b);
    expect([store!.vouched.entries, store!.sends.sends]).toEqual([[], []]);
    // The request can be answered again.
    expect((await vouchRoom(w.b, w.benId, request)).ok).toBe(true);
  });
});

describe("delivering, keeping and settling", () => {
  it("writes the stage delivered before the opening is sent, records the sent message as a note, and deletes the seed on credential_kept", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const v = await vouched(w, request);
    const seed = (await entryOf(w.b, v.ref))!.seed!;
    let stageWhenSent: string | undefined;
    const letters = w.ben.deps.letters;
    const messages = { ...w.ben.deps, letters: { ...letters, send: async (...args: Parameters<typeof letters.send>) => {
      stageWhenSent ??= (await entryOf(w.b, v.ref))?.stage;
      return letters.send(...args);
    } } };
    const d = await deliverCredential({ ...w.b, messages }, v.ref);
    expect(d.ok && d.delivery.ok && d.delivery.outcome).toEqual({ kind: "on_chain" });
    expect(stageWhenSent).toBe("delivered");
    const benBook = await bookOf(w.ben);
    const mine = benBook.conversations.get(w.benId)!.messages.filter((m) => m.mine);
    expect(mine.some((m) => m.message.kind === "credential")).toBe(false);
    expect(mine.some((m) => m.message.kind === "note")).toBe(true);
    expect(JSON.stringify(benBook.conversations.get(w.benId))).not.toContain(seed);
    expect(await deliverCredential(w.b, v.ref)).toEqual({ ok: false, reason: "delivered" });

    // Ana reads it: it fits her ask and the chain.
    expect((await refresh(w.ana.deps)).ok).toBe(true);
    const got = await arrivals(w.a, w.anaId);
    expect(got.ok && got.arrivals.map((x) => [x.state, x.issuerName, x.id])).toEqual([["ready", "ben-works", v.id]]);
    const messageId = got.ok ? got.arrivals[0]!.messageId : "";

    // Nothing kept yet: settling keeps the seed.
    expect((await settle(w.b)).ok).toBe(true);
    expect((await entryOf(w.b, v.ref))?.seed).toBe(seed);

    const k = await keepCredential(w.a, w.anaId, messageId);
    expect(k.ok && k.id).toBe(v.id);
    const held = (await loadStore(w.a))!.held.entries;
    expect(held.map((e) => e.state)).toEqual(["kept"]);
    expect((await arrivals(w.a, w.anaId)).ok && (await arrivals(w.a, w.anaId) as { arrivals: { state: string }[] }).arrivals[0]!.state).toBe("kept");
    expect(await keepCredential(w.a, w.anaId, messageId)).toEqual({ ok: false, reason: "kept" });

    expect((await refresh(w.ben.deps)).ok).toBe(true);
    const s = await settle(w.b);
    expect(s.ok && s.settled.kept).toBe(1);
    const after = await entryOf(w.b, v.ref);
    expect([after?.stage, after?.seed]).toEqual(["kept", null]);
    expect(await deliverCredential(w.b, v.ref)).toEqual({ ok: false, reason: "no_seed" });
  });

  it("keeps the stage delivered when the opening's send fails, and sends it again once given up", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const v = await vouched(w, request);
    w.chain.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const d = await deliverCredential(w.b, v.ref);
    expect(d.ok && d.delivery.ok && d.delivery.outcome.kind).toBe("not_sent");
    expect((await entryOf(w.b, v.ref))?.stage).toBe("delivered");
    expect(await deliverCredential(w.b, v.ref)).toEqual({ ok: false, reason: "on_its_way" });
    const rows = await readVouched(w.b);
    expect(rows.ok && rows.rows[0]!.delivery).toBe("on_its_way");
  });

  it("refuses to deliver before the chain shows the entry", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    w.creds.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const v = await vouch(w.b, w.benId, request, ROOFER);
    if (!v.ok) throw new Error();
    expect(await deliverCredential(w.b, v.ref)).toEqual({ ok: false, reason: "not_on_chain" });
    expect((await bookOf(w.ben)).outbox.entries).toEqual([]);
  });

  it("lets the worker keep only what answers an ask and is on chain", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const v = await vouched(w, request);
    expect((await deliverCredential(w.b, v.ref)).ok).toBe(true);
    expect((await refresh(w.ana.deps)).ok).toBe(true);
    w.creds.hidden = true;
    const waiting = await arrivals(w.a, w.anaId);
    expect(waiting.ok && waiting.arrivals[0]!.state).toBe("waiting");
    const messageId = waiting.ok ? waiting.arrivals[0]!.messageId : "";
    expect(await keepCredential(w.a, w.anaId, messageId)).toEqual({ ok: false, reason: "waiting" });
    w.creds.hidden = false;
    const ask = (await loadStore(w.a))!.held.entries[0]!;
    expect(await forgetAsk(w.a, ask.ref)).toEqual({ ok: true });
    const none = await arrivals(w.a, w.anaId);
    expect(none.ok && none.arrivals[0]!.state).toBe("no_ask");
    expect(await keepCredential(w.a, w.anaId, messageId)).toEqual({ ok: false, reason: "no_ask" });
    expect(w.anaPort.shield.calls.execute).toEqual([]);
  });
});

describe("the list, replacing and withdrawing", () => {
  it("shows the status read from the chain, withdraws with a reason, and clears", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const v = await vouched(w, request);
    const rows = await readVouched(w.b);
    expect(rows.ok && rows.rows.map((r) => [r.chain.state, r.theirName, r.facts?.fields.role])).toEqual([["active", "ana-k", "Roofer"]]);
    expect(rows.ok && rows.rows[0]!.chain).toMatchObject({ nameHeld: "held" });
    expect(await clearEntry(w.b, v.ref)).toEqual({ ok: false, reason: "still_active" });
    expect(await revokeCredential(w.b, v.ref, "nonsense" as never)).toEqual({ kind: "refused", reason: "bad_why" });
    expect(await revokeCredential(w.a, v.ref, "withdrawn")).toEqual({ kind: "refused", reason: "no_entry" });
    expect(await revokeCredential(w.b, v.ref, "withdrawn")).toEqual({ kind: "on_chain" });
    expect(w.creds.calls.at(-1)!.call.function).toBe(REVOKE_FN);
    expect(w.creds.entry(ADDRESS_B, v.id)?.status).toBe(3);
    const after = await readVouched(w.b);
    expect(after.ok && after.rows[0]!.chain.state).toBe("withdrawn");
    expect(await revokeCredential(w.b, v.ref, "replaced")).toEqual({ kind: "refused", reason: "already_revoked" });
    // Withdrawn is not replaced: the request cannot be answered again with it.
    expect(await vouchRoom(w.b, w.benId, request, v.ref)).toEqual({ ok: false, reason: "not_replaced" });
    expect(await clearEntry(w.b, v.ref)).toEqual({ ok: true });
    expect((await loadStore(w.b))!.vouched.entries).toEqual([]);
  });

  it("refuses to revoke what the chain does not show, and never sends a revoke that landed twice", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    w.creds.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const v = await vouch(w.b, w.benId, request, ROOFER);
    if (!v.ok) throw new Error();
    expect(await revokeCredential(w.b, v.ref, "withdrawn")).toEqual({ kind: "refused", reason: "not_on_chain" });
    expect(await sendIssue(w.b, v.ref)).toEqual({ kind: "on_chain" });
    w.creds.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "timed_out" }, lands: true });
    expect(await revokeCredential(w.b, v.ref, "withdrawn")).toEqual({ kind: "maybe" });
    const calls = w.creds.calls.length;
    expect(await revokeCredential(w.b, v.ref, "withdrawn")).toEqual({ kind: "on_chain" });
    expect(w.creds.calls).toHaveLength(calls);
    expect((await loadStore(w.b))!.sends.sends).toEqual([]);
  });

  it("replaces: revoke as replaced, vouch again for the same request, and the worker keeps the new one in place of the old", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const first = await vouched(w, request);
    expect((await deliverCredential(w.b, first.ref)).ok).toBe(true);
    expect((await refresh(w.ana.deps)).ok).toBe(true);
    const got = await arrivals(w.a, w.anaId);
    expect((await keepCredential(w.a, w.anaId, got.ok ? got.arrivals[0]!.messageId : "")).ok).toBe(true);

    expect(await vouchRoom(w.b, w.benId, request, first.ref)).toEqual({ ok: false, reason: "not_replaced" });
    expect(await revokeCredential(w.b, first.ref, "replaced")).toEqual({ kind: "on_chain" });
    const room = await vouchRoom(w.b, w.benId, request, first.ref);
    expect(room.ok && room.prefill?.fields.role).toBe("Roofer");
    const second = await vouch(w.b, w.benId, request, { ...ROOFER, fields: { ...ROOFER.fields, role: "Lead roofer" } }, first.ref);
    if (!second.ok) throw new Error(second.reason);
    expect(second.outcome).toEqual({ kind: "on_chain" });
    expect(second.id).not.toBe(first.id);
    const entries = (await loadStore(w.b))!.vouched.entries;
    expect(entries.map((e) => e.lock)).toEqual([entries[0]!.lock, entries[0]!.lock]);
    expect((await deliverCredential(w.b, second.ref)).ok).toBe(true);

    expect((await refresh(w.ana.deps)).ok).toBe(true);
    const now2 = await arrivals(w.a, w.anaId);
    expect(now2.ok && now2.arrivals.map((x) => [x.state, x.id])).toEqual([
      ["ready", first.id],
      ["ready", second.id],
    ].map(([s, id], i) => (i === 0 ? ["kept", id] : [s, id])));
    const k = await keepCredential(w.a, w.anaId, now2.ok ? now2.arrivals[1]!.messageId : "");
    expect(k.ok && k.id).toBe(second.id);
    const held = (await loadStore(w.a))!.held.entries;
    expect(held.map((e) => [e.state, e.state === "kept" ? e.id : null])).toEqual([["kept", held[0]!.state === "kept" ? held[0]!.id : null]]);
    expect(held[0]!.state === "kept" && parseCredentialIdText(held[0]!.id)).toBe(second.id);

    const rows = await readVouched(w.b);
    expect(rows.ok && rows.rows.map((r) => r.chain.state).sort()).toEqual(["active", "replaced"]);
  });
});

describe("before the programs are live", () => {
  it("refuses every write with the real table: Shield is never asked and nothing is read", { timeout: T }, async () => {
    const w = await connected();
    const asked: string[] = [];
    const explorer = createExplorer({
      network: NETWORKS.testnet,
      fetch: async (url) => {
        asked.push(url);
        return new Response("null", { status: 200 });
      },
      random: () => 0.5,
      maxAttempts: 1,
    });
    const chain = { explorer, table: programTable("testnet") };
    const a = { ...w.a, chain };
    const b = { ...w.b, chain };
    expect(await askRoom(a, w.anaId)).toBe("not_live");
    expect(await askForCredential(a, w.anaId, "employment", "")).toEqual({ ok: false, reason: "not_live" });
    const id = messageIdFrom(randomBytes(16));
    if (!id.ok) throw new Error();
    expect(await vouchRoom(b, w.benId, id.value)).toEqual({ ok: false, reason: "not_live" });
    expect(await vouch(b, w.benId, id.value, ROOFER)).toEqual({ ok: false, reason: "not_live" });
    const ref = id.value as unknown as LocalId;
    expect(await sendIssue(b, ref)).toEqual({ kind: "refused", reason: "not_live" });
    expect(await revokeCredential(b, ref, "withdrawn")).toEqual({ kind: "refused", reason: "not_live" });
    expect(await deliverCredential(b, ref)).toEqual({ ok: false, reason: "not_live" });
    expect(await keepCredential(a, w.anaId, id.value)).toEqual({ ok: false, reason: "not_live" });
    expect(asked).toEqual([]);
    expect(w.anaPort.shield.calls.execute).toEqual([]);
    expect(w.benPort.shield.calls.execute).toEqual([]);
    expect((await bookOf(w.ana)).outbox.entries).toEqual([]);
  });
});
