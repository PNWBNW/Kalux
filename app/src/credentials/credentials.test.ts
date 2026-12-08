// A worker and a business, connected over the messages flow on a fake letters chain, with a fake
// credentials and names program behind a scripted explorer and wallet's fake Shield: asking,
// vouching, issuing, retrying, delivering, keeping, settling, replacing and withdrawing, and every
// refusal made before anything is signed.

import { describe, expect, it } from "vitest";
import {
  type AccountKind,
  type LocalId,
  MAX_VOUCHED,
  type Message,
  type MessageId,
  type VouchedEntry,
  credentialIdText,
  holderLock,
  localIdFrom,
  messageIdFrom,
  parseCredentialIdText,
  prepareCredential,
  validateCredentialFacts,
} from "@kalux/core";
import { NETWORKS, createExplorer, programTable } from "@kalux/chain";
import { fromBase64Url, toBase64Url } from "@kalux/crypto";
import { MemoryStore, type VaultContext, type VaultSession, createAccount, exportAccount, importAccount, unlockAccount, vaultContext } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault } from "../account/test_support";
import { type Deps, giveUp as giveUpMessage, loadBook, refresh, sayHello, startConversation } from "../messages/service";
import { type FakeChain, fakeChain, me, namesTable, randomBytes } from "../messages/test_support";
import {
  type CredentialsDeps,
  VOUCHED_COLLECTION,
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
  tellKept,
  vouch,
  vouchRoom,
} from "./service";
import { MAX_SENDS, SENDS_COLLECTION } from "./sends";
import { type FakeCredentials, ISSUE_FN, REVOKE_FN, fakeCredentials } from "./test_support";
import type { CredentialsPort } from "./port";
import { openSeed } from "./seed_seal";
import { readHeld, showHeld } from "./held";
import { checkPresentation } from "./reader";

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
    // Giving up waits too: the try may still land.
    expect(await giveUp(w.b, v.ref)).toEqual({ ok: false, reason: "may_be_on_its_way" });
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
    const before = w.chain.log.length;
    const d = await deliverCredential({ ...w.b, messages }, v.ref);
    expect(d.ok && d.delivery.ok && d.delivery.outcome).toEqual({ kind: "on_chain" });
    // The seed sealed to Ana's offer makes the message longer than one letter: it goes by pages,
    // which leave the signer no record of its own.
    const sent = w.chain.log.slice(before);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((r) => r.page && r.owner === ADDRESS_A)).toBe(true);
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

  it("after credential_kept nothing the business holds opens the seed: not its vault, not the message it sent, not the conversation's key", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const v = await vouched(w, request);
    const seedText = (await entryOf(w.b, v.ref))!.seed!;
    const seed = fromBase64Url(seedText)!;
    expect((await deliverCredential(w.b, v.ref)).ok).toBe(true);
    expect((await refresh(w.ana.deps)).ok).toBe(true);
    const got = await arrivals(w.a, w.anaId);
    const messageId = got.ok ? got.arrivals[0]!.messageId : "";
    expect((await keepCredential(w.a, w.anaId, messageId)).ok).toBe(true);
    expect((await refresh(w.ben.deps)).ok).toBe(true);
    // Until settle runs in this vault its list still holds the seed: a saved-account file made now
    // (the vault as stored) would carry it, which is why the pages name that exception.
    const before = await Promise.all((await w.ben.session.list()).map(async (name) => JSON.stringify(await w.ben.session.read(name).catch(() => null))));
    expect(before.some((text) => text.includes(seedText))).toBe(true);
    expect((await settle(w.b)).ok).toBe(true);
    expect((await entryOf(w.b, v.ref))?.seed).toBeNull();

    // The message as it went: the business can read its own transaction's inputs back with its
    // view key, and open the conversation's layer with the pair key it keeps. Ana's copy of the
    // opened message stands for that.
    const anaConv = (await bookOf(w.ana)).conversations.get(w.anaId)!;
    const message = anaConv.messages.find((m) => m.message.kind === "credential")!.message as Message<"credential">;
    expect(JSON.stringify(message.body)).not.toContain(seedText);
    expect(Object.keys(message.body).sort()).toEqual(["facts", "issuerName", "request", "sealedSeed"]);

    // Every collection in the business's vault, opened with its own session: no seed.
    const names = await w.ben.session.list();
    expect(names.length).toBeGreaterThan(0);
    const hex = Buffer.from(seed).toString("hex");
    for (const name of names) {
      const value = await w.ben.session.read(name).catch(async () => w.ben.session.readBytes(name));
      const text = value instanceof Uint8Array ? Buffer.from(value).toString("hex") : JSON.stringify(value);
      expect(text, name).not.toContain(seedText);
      expect(text, name).not.toContain(hex);
    }

    // The business's own keys never open the sealed seed, even given the ask's secret (which a
    // bound presentation shows) and its lock; Ana's do.
    const kept = (await loadStore(w.a))!.held.entries[0]!;
    if (kept.state !== "kept") throw new Error("not kept");
    const secret = fromBase64Url(kept.opening.secret)!;
    const lock = holderLock(secret);
    if (!lock.ok) throw new Error("lock");
    const benKeys = (await bookOf(w.ben)).keys;
    expect(await openSeed(benKeys, w.benId, secret, lock.value, message.body.sealedSeed)).toBeNull();
    expect(await openSeed(benKeys, w.anaId, secret, lock.value, message.body.sealedSeed)).toBeNull();
    const anaKeys = (await bookOf(w.ana)).keys;
    const opened = await openSeed(anaKeys, w.anaId, secret, lock.value, message.body.sealedSeed);
    expect(opened && toBase64Url(opened)).toBe(seedText);
    // Without the ask's secret, Ana's key alone does not open it.
    expect(await openSeed(anaKeys, w.anaId, new Uint8Array(32), lock.value, message.body.sealedSeed)).toBeNull();
  });

  /** Ben saves his account file once the issue landed, before any delivery; a second device opens it. */
  async function restoredAtIssued(w: World, ref: LocalId) {
    const file = await exportAccount(w.ben.ctx, w.ben.session);
    return async () => {
      const other = vaultContext({ store: new MemoryStore() });
      const opened = await importAccount(other, { file, username: "ben-works", role: "business", passphrase: PASSPHRASE });
      if (!opened.ok) throw new Error(opened.reason);
      const there: Party = { ctx: other, session: opened.session, deps: { ...w.ben.deps, session: opened.session } };
      const b2 = credDeps(there, w.creds, w.benPort);
      expect((await entryOf(b2, ref))?.stage).toBe("issued");
      return { there, b2 };
    };
  }

  it("on a device restored from a file saved at issued, the worker's credential_kept clears the seed and the opening is never sent again", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const v = await vouched(w, request);
    expect((await entryOf(w.b, v.ref))?.stage).toBe("issued");
    const seedText = (await entryOf(w.b, v.ref))!.seed!;
    const restore = await restoredAtIssued(w, v.ref);

    // The first device delivers; Ana keeps it and says so.
    expect((await deliverCredential(w.b, v.ref)).ok).toBe(true);
    expect((await refresh(w.ana.deps)).ok).toBe(true);
    const got = await arrivals(w.a, w.anaId);
    expect((await keepCredential(w.a, w.anaId, got.ok ? got.arrivals[0]!.messageId : "")).ok).toBe(true);

    // A second device of Ben's, from the file. Nothing has read the letters there yet (the list
    // page reads no letters of its own): settle runs on the file's book, and the row still shows
    // the seed held and nothing delivered.
    const { there, b2 } = await restore();
    expect((await entryOf(b2, v.ref))?.seed).toBe(seedText);
    expect((await settle(b2)).ok).toBe(true);
    const stale = await readVouched(b2);
    expect(stale.ok && stale.rows.map((r) => [r.entry.stage, r.delivery, r.entry.seed !== null])).toEqual([["issued", "none", true]]);

    // Delivering reads the letters first and refuses before anything goes in the outbox or to
    // Shield; the seed is deleted from this device in the same step.
    const sentBefore = w.chain.log.length;
    expect(await deliverCredential(b2, v.ref)).toEqual({ ok: false, reason: "delivered" });
    expect(w.chain.log.length).toBe(sentBefore);
    expect((await bookOf(there)).outbox.entries).toEqual([]);
    const kept = (await bookOf(there)).conversations.get(w.benId)!.messages.filter((m) => !m.mine && m.message.kind === "credential_kept");
    expect(kept).toHaveLength(1);
    const after = await entryOf(b2, v.ref);
    expect([after?.stage, after?.seed]).toEqual(["kept", null]);
    for (const name of await there.session.list()) {
      const value = await there.session.read(name).catch(async () => there.session.readBytes(name));
      expect(value instanceof Uint8Array ? "" : JSON.stringify(value), name).not.toContain(seedText);
    }
    expect(await deliverCredential(b2, v.ref)).toEqual({ ok: false, reason: "no_seed" });
    expect(w.chain.log.length).toBe(sentBefore);
    const rows = await readVouched(b2);
    expect(rows.ok && rows.rows.map((r) => [r.entry.stage, r.delivery])).toEqual([["kept", "landed"]]);
    // Ana still holds one opening.
    const anaC = (await bookOf(w.ana)).conversations.get(w.anaId)!;
    expect(anaC.messages.filter((m) => !m.mine && m.message.kind === "credential")).toHaveLength(1);
  });

  it("on that restored device, settle alone also clears the seed once the letters were read", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const v = await vouched(w, request);
    const restore = await restoredAtIssued(w, v.ref);
    expect((await deliverCredential(w.b, v.ref)).ok).toBe(true);
    expect((await refresh(w.ana.deps)).ok).toBe(true);
    const got = await arrivals(w.a, w.anaId);
    expect((await keepCredential(w.a, w.anaId, got.ok ? got.arrivals[0]!.messageId : "")).ok).toBe(true);
    const { there, b2 } = await restore();
    expect((await refresh(there.deps)).ok).toBe(true);
    const s = await settle(b2);
    expect(s.ok && s.settled.kept).toBe(1);
    const after = await entryOf(b2, v.ref);
    expect([after?.stage, after?.seed]).toEqual(["kept", null]);
  });

  it("refuses to deliver, sending nothing, when the letters cannot be read first", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const v = await vouched(w, request);
    const blind: Deps = { ...w.ben.deps, letters: { ...w.ben.deps.letters, records: async () => ({ ok: false as const, reason: "unreadable" }) } };
    const b = { ...w.b, messages: blind };
    const sentBefore = w.chain.log.length;
    expect(await deliverCredential(b, v.ref)).toEqual({ ok: false, reason: "unreadable" });
    expect(w.chain.log.length).toBe(sentBefore);
    expect((await bookOf(w.ben)).outbox.entries).toEqual([]);
    expect((await entryOf(w.b, v.ref))?.stage).toBe("issued");
  });

  it("a device restored from a file saved before the delivery may send the opening again until the worker's credential_kept is read there", { timeout: T }, async () => {
    // The limit app/src/credentials/README.md states: the restored device cannot see the first
    // device's `credential` message (it goes as pages, which give the sender no copy), so it
    // signs and sends a second one under the same counter. Ana, who read the first, drops the
    // second; once her credential_kept is read, both devices delete the seed.
    const w = await connected();
    const request = await asked(w);
    const v = await vouched(w, request);
    const restore = await restoredAtIssued(w, v.ref);
    expect((await deliverCredential(w.b, v.ref)).ok).toBe(true);
    expect((await refresh(w.ana.deps)).ok).toBe(true);
    const { b2 } = await restore();
    const sentBefore = w.chain.log.length;
    expect((await deliverCredential(b2, v.ref)).ok).toBe(true);
    expect(w.chain.log.length).toBeGreaterThan(sentBefore);
    expect((await refresh(w.ana.deps)).ok).toBe(true);
    const got = await arrivals(w.a, w.anaId);
    expect(got.ok && got.arrivals.length).toBe(1);
    expect((await keepCredential(w.a, w.anaId, got.ok ? got.arrivals[0]!.messageId : "")).ok).toBe(true);
    for (const d of [w.b, b2]) {
      expect((await refresh(d.messages)).ok).toBe(true);
      expect((await settle(d)).ok).toBe(true);
      const e = await entryOf(d, v.ref);
      expect([e?.stage, e?.seed]).toEqual(["kept", null]);
    }
  });

  it("a credential_kept naming an entry still saved (not seen on chain) changes nothing", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    w.creds.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const v = await vouch(w.b, w.benId, request, ROOFER);
    if (!v.ok) throw new Error(v.reason);
    const before = await entryOf(w.b, v.ref);
    expect(before?.stage).toBe("saved");
    expect((await settle(w.b)).ok).toBe(true);
    expect(await entryOf(w.b, v.ref)).toEqual(before);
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

const refOf = (): LocalId => {
  const r = localIdFrom(randomBytes(16));
  if (!r.ok) throw new Error();
  return r.value;
};

/** Fills Ben's list with made-up entries for Ana until it holds `total`. */
async function padVouched(w: World, total: number): Promise<void> {
  const facts = validateCredentialFacts({ ...ROOFER, kind: "employment" });
  if (!facts.ok) throw new Error();
  const store = (await loadStore(w.b))!;
  const extra: VouchedEntry[] = [];
  while (store.vouched.entries.length + extra.length < total) {
    const made = prepareCredential({ issuer: ADDRESS_B, issuerName: "ben-works", subject: ADDRESS_A, lock: randomBytes(32), facts: facts.value, seed: randomBytes(32) });
    if (!made.ok) continue;
    const p = made.value;
    const request = messageIdFrom(randomBytes(16));
    if (!request.ok) throw new Error();
    extra.push({
      ref: refOf(),
      conversationId: w.benId,
      request: request.value,
      issuer: p.issuer,
      issuerName: p.issuerName,
      subject: p.subject,
      lock: toBase64Url(p.lock),
      holder: toBase64Url(p.holder),
      root: toBase64Url(p.root),
      id: credentialIdText(p.id),
      facts: p.records.map((r) => toBase64Url(r)),
      seed: toBase64Url(p.seed),
      stage: "issued",
      createdAt: 1,
    });
  }
  await w.ben.session.transaction(async (tx) => tx.write(VOUCHED_COLLECTION, { v: 1, entries: [...store.vouched.entries, ...extra] }));
}

describe("what the review found", () => {
  it("sets aside a credential the business since replaced, and never keeps it in place of the newer one", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const first = await vouched(w, request);
    expect((await deliverCredential(w.b, first.ref)).ok).toBe(true);
    expect((await refresh(w.ana.deps)).ok).toBe(true);
    const got = await arrivals(w.a, w.anaId);
    expect((await keepCredential(w.a, w.anaId, got.ok ? got.arrivals[0]!.messageId : "")).ok).toBe(true);
    expect(await revokeCredential(w.b, first.ref, "replaced")).toEqual({ kind: "on_chain" });
    const second = await vouch(w.b, w.benId, request, ROOFER, first.ref);
    if (!second.ok) throw new Error(second.reason);
    expect((await deliverCredential(w.b, second.ref)).ok).toBe(true);
    expect((await refresh(w.ana.deps)).ok).toBe(true);
    const both = await arrivals(w.a, w.anaId);
    const [old, fresh] = both.ok ? both.arrivals : [];
    expect([old!.state, fresh!.state]).toEqual(["kept", "ready"]);
    expect((await keepCredential(w.a, w.anaId, fresh!.messageId)).ok).toBe(true);

    // The old one, replaced on chain, is set aside: it is not taken back in place of the new one.
    const after = await arrivals(w.a, w.anaId);
    expect(after.ok && after.arrivals.map((a) => [a.state, a.id])).toEqual([
      ["replaced", first.id],
      ["kept", second.id],
    ]);
    const sent = w.anaPort.shield.calls.execute.length;
    const lettersBefore = w.chain.log.length;
    expect(await keepCredential(w.a, w.anaId, old!.messageId)).toEqual({ ok: false, reason: "replaced" });
    const held = (await loadStore(w.a))!.held.entries;
    expect(held.map((e) => (e.state === "kept" ? parseCredentialIdText(e.id) : null))).toEqual([second.id]);
    expect(w.anaPort.shield.calls.execute).toHaveLength(sent);
    expect(w.chain.log).toHaveLength(lettersBefore);
  });

  it("sets aside one withdrawn before it was kept, and one that would replace a kept credential still active", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const first = await vouched(w, request);
    expect((await deliverCredential(w.b, first.ref)).ok).toBe(true);
    expect((await refresh(w.ana.deps)).ok).toBe(true);
    expect(await revokeCredential(w.b, first.ref, "withdrawn")).toEqual({ kind: "on_chain" });
    const withdrawn = await arrivals(w.a, w.anaId);
    expect(withdrawn.ok && withdrawn.arrivals.map((a) => a.state)).toEqual(["withdrawn"]);
    expect(await keepCredential(w.a, w.anaId, withdrawn.ok ? withdrawn.arrivals[0]!.messageId : "")).toEqual({ ok: false, reason: "withdrawn" });

    // A business that issues a second one for the same ask, without marking the kept one replaced.
    const w2 = await connected();
    const request2 = await asked(w2);
    const one = await vouched(w2, request2);
    expect((await deliverCredential(w2.b, one.ref)).ok).toBe(true);
    expect((await refresh(w2.ana.deps)).ok).toBe(true);
    const a1 = await arrivals(w2.a, w2.anaId);
    expect((await keepCredential(w2.a, w2.anaId, a1.ok ? a1.arrivals[0]!.messageId : "")).ok).toBe(true);
    expect(await revokeCredential(w2.b, one.ref, "replaced")).toEqual({ kind: "on_chain" });
    const two = await vouch(w2.b, w2.benId, request2, ROOFER, one.ref);
    if (!two.ok) throw new Error(two.reason);
    expect((await deliverCredential(w2.b, two.ref)).ok).toBe(true);
    expect((await refresh(w2.ana.deps)).ok).toBe(true);
    w2.creds.entry(ADDRESS_B, one.id)!.status = 1;
    const a2 = await arrivals(w2.a, w2.anaId);
    expect(a2.ok && a2.arrivals.map((a) => a.state)).toEqual(["kept", "kept_other"]);
    expect(await keepCredential(w2.a, w2.anaId, a2.ok ? a2.arrivals[1]!.messageId : "")).toEqual({ ok: false, reason: "kept_other" });
    const held = (await loadStore(w2.a))!.held.entries;
    expect(held.map((e) => (e.state === "kept" ? parseCredentialIdText(e.id) : null))).toEqual([one.id]);
  });

  it("leaves a vouch refused before Shield (another tab holds it) one that can be tried again or given up", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const busy = { ...w.b, lock: async () => ({ held: false as const }) };
    const v = await vouch(busy, w.benId, request, ROOFER);
    if (!v.ok) throw new Error(v.reason);
    expect(v.outcome).toEqual({ kind: "refused", reason: "in_progress" });
    expect((await loadStore(w.b))!.sends.sends.map((s) => s.status)).toEqual(["waiting"]);
    expect(w.benPort.shield.calls.execute).toEqual([]);
    // Tried again once the lock is free: the same id goes.
    expect(await sendIssue(w.b, v.ref)).toEqual({ kind: "on_chain" });
    expect((await entryOf(w.b, v.ref))?.stage).toBe("issued");
    expect(w.creds.entry(ADDRESS_B, v.id)?.status).toBe(1);
  });

  it("drops an entry never handed to Shield when given up, so the request can be answered again", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    w.creds.broken = true;
    const v = await vouch(w.b, w.benId, request, ROOFER);
    if (!v.ok) throw new Error(v.reason);
    expect(v.outcome).toEqual({ kind: "refused", reason: "unreadable" });
    expect((await loadStore(w.b))!.sends.sends.map((s) => s.status)).toEqual(["waiting"]);
    expect(await vouch(w.b, w.benId, request, ROOFER)).toEqual({ ok: false, reason: "already_vouched" });
    // Never handed to Shield: sure, so no chain read is needed to give it up.
    expect(await giveUp(w.b, v.ref)).toEqual({ ok: true, kept: false });
    const store = (await loadStore(w.b))!;
    expect([store.vouched.entries, store.sends.sends]).toEqual([[], []]);
    w.creds.broken = false;
    expect((await vouchRoom(w.b, w.benId, request)).ok).toBe(true);
    expect(w.benPort.shield.calls.execute).toEqual([]);
  });

  it("reads the chain before giving up a try whose end was not known: kept when it landed, dropped when not", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    w.creds.failNext(ADDRESS_B, { kind: "maybe", detail: "timed_out" });
    const v = await vouch(w.b, w.benId, request, ROOFER);
    if (!v.ok) throw new Error();
    clockNow += WAIT_MS;
    w.creds.broken = true;
    expect(await giveUp(w.b, v.ref)).toEqual({ ok: false, reason: "unreadable" });
    w.creds.broken = false;
    expect(await giveUp(w.b, v.ref)).toEqual({ ok: true, kept: false });
    expect((await loadStore(w.b))!.vouched.entries).toEqual([]);

    const request2 = await asked(w);
    w.creds.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "timed_out" }, lands: true });
    const landed = await vouch(w.b, w.benId, request2, ROOFER);
    if (!landed.ok) throw new Error();
    clockNow += WAIT_MS;
    expect(await giveUp(w.b, landed.ref)).toEqual({ ok: true, kept: true });
    expect((await entryOf(w.b, landed.ref))?.stage).toBe("issued");
    expect((await loadStore(w.b))!.sends.sends).toEqual([]);
  });

  it("refuses a replacement when the list is full, and never writes a list that would read as damaged", { timeout: 300_000 }, async () => {
    const w = await connected();
    const request = await asked(w);
    const first = await vouched(w, request);
    expect(await revokeCredential(w.b, first.ref, "replaced")).toEqual({ kind: "on_chain" });
    await padVouched(w, MAX_VOUCHED);
    expect((await loadStore(w.b))!.vouched.entries).toHaveLength(MAX_VOUCHED);
    const calls = w.benPort.shield.calls.execute.length;
    expect(await vouchRoom(w.b, w.benId, request, first.ref)).toEqual({ ok: false, reason: "full" });
    expect(await vouch(w.b, w.benId, request, ROOFER, first.ref)).toEqual({ ok: false, reason: "full" });
    expect(w.benPort.shield.calls.execute).toHaveLength(calls);
    const store = await loadStore(w.b);
    expect(store?.vouched.entries).toHaveLength(MAX_VOUCHED);
    expect((await readVouched(w.b)).ok).toBe(true);
    // Removing the replaced one makes room for its replacement.
    expect(await clearEntry(w.b, first.ref)).toEqual({ ok: true });
    expect((await loadStore(w.b))!.vouched.entries).toHaveLength(MAX_VOUCHED - 1);
  });

  it("refuses a new send when as many as can be kept are waiting", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const waiting = Array.from({ length: MAX_SENDS }, () => ({ ref: refOf(), action: "revoke", why: "withdrawn", status: "failed", problem: "declined", at: 1 }));
    await w.ben.session.transaction(async (tx) => tx.write(SENDS_COLLECTION, { v: 1, sends: waiting, deliveries: [] }));
    expect(await vouch(w.b, w.benId, request, ROOFER)).toEqual({ ok: false, reason: "too_many_waiting" });
    const store = await loadStore(w.b);
    expect(store?.sends.sends).toHaveLength(MAX_SENDS);
    expect(store?.vouched.entries).toEqual([]);
    expect(w.benPort.shield.calls.execute).toEqual([]);
  });

  it("lets the worker tell the business again when the first credential_kept did not go", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const v = await vouched(w, request);
    expect((await deliverCredential(w.b, v.ref)).ok).toBe(true);
    expect((await refresh(w.ana.deps)).ok).toBe(true);
    const got = await arrivals(w.a, w.anaId);
    const messageId = got.ok ? got.arrivals[0]!.messageId : "";
    w.chain.failNext(ADDRESS_A, { kind: "not_sent", problem: "declined", detail: "declined" });
    const k = await keepCredential(w.a, w.anaId, messageId);
    expect(k.ok && k.delivery.ok && k.delivery.outcome).toMatchObject({ kind: "not_sent", problem: "declined" });
    // Kept, and the message is still in the outbox to try again: nothing more to offer yet.
    const kept = await arrivals(w.a, w.anaId);
    expect(kept.ok && kept.arrivals.map((a) => [a.state, a.told])).toEqual([["kept", true]]);
    expect(await tellKept(w.a, w.anaId, messageId)).toEqual({ ok: false, reason: "told" });
    // Given up: now nothing tells the business, so the page offers to.
    const entry = (await bookOf(w.ana)).outbox.entries.find((e) => e.message.kind === "credential_kept")!;
    expect((await giveUpMessage(w.ana.deps, entry.id)).ok).toBe(true);
    const untold = await arrivals(w.a, w.anaId);
    expect(untold.ok && untold.arrivals.map((a) => [a.state, a.told])).toEqual([["kept", false]]);
    const t = await tellKept(w.a, w.anaId, messageId);
    expect(t.ok && t.delivery.ok && t.delivery.outcome).toEqual({ kind: "on_chain" });
    const told = await arrivals(w.a, w.anaId);
    expect(told.ok && told.arrivals.map((a) => [a.state, a.told])).toEqual([["kept", true]]);
    expect(await tellKept(w.a, w.anaId, messageId)).toEqual({ ok: false, reason: "told" });
    expect((await refresh(w.ben.deps)).ok).toBe(true);
    expect((await settle(w.b)).ok).toBe(true);
    const after = await entryOf(w.b, v.ref);
    expect([after?.stage, after?.seed]).toEqual(["kept", null]);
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
    expect(await tellKept(a, w.anaId, id.value)).toEqual({ ok: false, reason: "not_live" });
    expect(asked).toEqual([]);
    expect(w.anaPort.shield.calls.execute).toEqual([]);
    expect(w.benPort.shield.calls.execute).toEqual([]);
    expect((await bookOf(w.ana)).outbox.entries).toEqual([]);
  });
});

describe("holding and showing", () => {
  it("lists what arrived, kept and asked; shows chosen fields bound or not; the reader's check reads the very text; all of it survives lock and reopen", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const v = await vouched(w, request);
    expect((await deliverCredential(w.b, v.ref)).ok).toBe(true);
    expect((await refresh(w.ana.deps)).ok).toBe(true);

    // Before keeping: one ask, one arrival ready to keep, nothing kept. Reading writes nothing and asks Shield nothing.
    const before = await readHeld(w.a);
    if (!before.ok) throw new Error(before.reason);
    expect(before.kept).toEqual([]);
    expect(before.asks.map((a) => a.kind)).toEqual(["employment"]);
    expect(before.arrived.map((a) => [a.state, a.issuerName, a.conversationId])).toEqual([["ready", "ben-works", w.anaId]]);
    expect(await readHeld(w.a)).toEqual(before);
    expect(w.anaPort.shield.calls.execute).toEqual([]);

    const k = await keepCredential(w.a, w.anaId, before.arrived[0]!.messageId);
    expect(k.ok).toBe(true);
    const held = await readHeld(w.a);
    if (!held.ok) throw new Error(held.reason);
    expect(held.asks).toEqual([]);
    expect(held.arrived).toEqual([]);
    expect(held.kept.map((r) => [r.kind, r.issuerName, r.issuer, r.id, r.status.state])).toEqual([["employment", "ben-works", ADDRESS_B, credentialIdText(v.id), "active"]]);
    expect(held.kept[0]!.status).toMatchObject({ state: "active", name: "held" });
    const ref = held.kept[0]!.ref;

    // Show: place 0 always goes; unbound names nobody, bound names this account.
    expect(await showHeld(w.a, ref, [], false)).toEqual({ ok: false, reason: "nothing_chosen" });
    expect(await showHeld(w.a, ref, [9], false)).toEqual({ ok: false, reason: "bad_choice" });
    expect(await showHeld(w.a, "0".repeat(32), [1], false)).toEqual({ ok: false, reason: "no_credential" });
    const loose = await showHeld(w.a, ref, [1, 3], false);
    const bound = await showHeld(w.a, ref, [1, 3], true);
    if (!loose.ok || !bound.ok) throw new Error("show");
    expect(loose.presentation.bound).toBeUndefined();
    expect(loose.presentation.facts.map((f) => f.place)).toEqual([0, 1, 3]);
    expect(bound.presentation.bound?.subject).toBe(ADDRESS_A);
    expect(loose.text).not.toContain(ADDRESS_A);

    const context = { where: "pasted" as const, sender: null, today: "2026-12", known: [] };
    const read = await checkPresentation(w.creds.chain, bound.text, context);
    if (read.state !== "checked") throw new Error(read.state);
    expect(read.words.heading).toBe("ben-works says:");
    expect(read.words.notes).toContain(`Issued to account ${ADDRESS_A}; this page cannot tell who gave it to you, or whether that account asked for it.`);
    expect((await checkPresentation(w.creds.chain, loose.text, context)).state).toBe("checked");

    // Lock, then open the account again with its passphrase: the same list, the same text.
    w.ana.session.lock();
    expect(w.ana.session.locked).toBe(true);
    await expect(readHeld(w.a)).rejects.toThrow();
    const again = await unlockAccount(w.ana.ctx, { username: "ana-k", role: "worker", passphrase: PASSPHRASE });
    if (!again.ok) throw new Error(again.reason);
    const reopened = credDeps({ ...w.ana, session: again.session, deps: { ...w.ana.deps, session: again.session } }, w.creds, w.anaPort);
    expect(await readHeld(reopened)).toEqual(held);
    expect(await showHeld(reopened, ref, [1, 3], true)).toEqual(bound);
    expect(await showHeld(reopened, ref, [1, 3], false)).toEqual(loose);

    // The business withdraws it: the list says so, and so does the reader's check.
    expect((await revokeCredential(w.b, v.ref, "withdrawn")).kind).toBe("on_chain");
    const after = await readHeld(reopened);
    expect(after.ok && after.kept[0]!.status).toMatchObject({ state: "withdrawn" });
    const late = await checkPresentation(w.creds.chain, bound.text, context);
    expect(late.state === "checked" && late.words.warnings[0]?.startsWith("Withdrawn by its issuer at block")).toBe(true);
    expect(w.anaPort.shield.calls.execute.length).toBe(0);
  });

  it("says what is not live, and what cannot be read, without guessing", { timeout: T }, async () => {
    const w = await connected();
    const request = await asked(w);
    const v = await vouched(w, request);
    expect((await deliverCredential(w.b, v.ref)).ok).toBe(true);
    expect((await refresh(w.ana.deps)).ok).toBe(true);
    const got = await arrivals(w.a, w.anaId);
    expect((await keepCredential(w.a, w.anaId, got.ok ? got.arrivals[0]!.messageId : "")).ok).toBe(true);
    w.creds.broken = true;
    const broken = await readHeld(w.a);
    expect(broken.ok && broken.kept[0]!.status).toEqual({ state: "unreadable" });
    w.creds.broken = false;
    const table = programTable("testnet");
    const off = await readHeld({ ...w.a, chain: { ...w.creds.chain, table } });
    expect(off.ok && off.kept[0]!.status).toEqual({ state: "not_live" });
  });
});
