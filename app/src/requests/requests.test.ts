import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { REPLY_BYTES, REQUESTS_PROGRAM, answerRequestInputs, nameKey, postRequestInputs, readAnswer, readRequest } from "@kalux/chain";
import { type Name, cleanBlock } from "@kalux/core";
import { exportKeyPair, generateKeyPair, hybridOffer, importKeyPair, newKemSeed, sealApplication } from "@kalux/crypto";
import { createSerialiser, unlockAccount, vaultContext } from "@kalux/vault";
import { createFakeShield, sendWrite } from "@kalux/wallet";
import { PASSPHRASE, scriptedExplorer } from "../account/test_support";
import { refresh, sayHello } from "../messages/service";
import { type Deps as MessagesDeps } from "../messages/service";
import { fakeChain, me as messagesMe, namesTable } from "../messages/test_support";
import { ANSWER_KIND, MAX_ANSWER_TEXT_BYTES, answerContext, cleanAnswerText, openAnswer, sealAnswer } from "./answer_seal";
import { packRequestBody } from "./body";
import { REQUESTS_COLLECTION, parseKept } from "./kept";
import { REQUEST_FEE, type RequestsPort, requestsPort } from "./port";
import { PRIVATE_HELLO_LINE, forwardPrivate, privateRequestText, sendPrivately } from "./private";
import { answerRequest, closeRequest, draftRequest, giveUpAnswer, giveUpPost, loadKept, myField, postRequest, readFieldPage, readMine, readOlderAnswers, retryAnswer, retryPost } from "./service";
import { FAILED_IN_WALLET, FN, type FakeRequests, type Party, UNKNOWN, fakeRequests, now, party, randomBytes } from "./test_support";

// Customer requests over a fake requests program and names program, read back through chain's own
// readers from a scripted explorer; writes go through the requests port, which records the fee
// each was asked for. The private path runs over the messages' fake chain.

const ANA = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const BEN = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const CEDAR = "aleo1qnr4dkkvkgfqph0vzc3y6z2eu975wnpz2925ntjccd5cfqxtyu8s7pyjh9";
const DUNE = "aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6";
const EVE = "aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e";

const LEAK = { title: "Kitchen tap drips", fieldOfWork: "plumbing", area: "Walla Walla", description: "The cold tap drips day and night. Washer, probably." } as const;
const PLUMBING = 4;

let fake: FakeRequests;
let ana: Party;
let ben: Party;
let cedar: Party;
let dune: Party;

beforeEach(async () => {
  fake = fakeRequests();
  fake.register("ana-k", ANA, "person");
  fake.register("ben-plumbing", BEN, "business", "plumbing");
  fake.register("cedar-pipes", CEDAR, "business", "plumbing");
  fake.register("dune-roofs", DUNE, "business", "roofing");
  ana = await party(fake, ANA, "ana-k", "person");
  ben = await party(fake, BEN, "ben-plumbing", "business");
  cedar = await party(fake, CEDAR, "cedar-pipes", "business");
  dune = await party(fake, DUNE, "dune-roofs", "business");
});

const kept = async (p: Party) => {
  const k = await loadKept(p.session);
  if (!k.ok) throw new Error(k.reason);
  return k.kept;
};

async function post(p: Party = ana, input: object = LEAK, days = 14): Promise<string> {
  const out = await postRequest(p.deps, input, days);
  if (!out.ok || out.outcome.kind !== "on_chain") throw new Error(JSON.stringify(out));
  return out.id;
}

describe("posting on the board", () => {
  it("shows exactly what will be public before anything is made, and refuses a street address", async () => {
    const d = await draftRequest(LEAK, 14);
    expect(d.ok && d.draft.request).toEqual(LEAK);
    expect(d.ok && d.draft.fieldCode).toBe(PLUMBING);
    const street = await draftRequest({ ...LEAK, area: "12 Alder Street" });
    expect(!street.ok && "problems" in street && street.problems.map((p) => [p.field, p.code])).toEqual([["area", "bad_format"]]);
    expect((await draftRequest(LEAK, 31)).ok).toBe(false);
    expect(fake.writes).toEqual([]);
  });

  it("sends post with a private fee, and the customer's account is no input of it", async () => {
    const id = await post();
    expect(fake.writes).toHaveLength(1);
    const w = fake.writes[0]!;
    expect(w.request).toMatchObject({ program: REQUESTS_PROGRAM, function: FN.post, fee: "private" });
    expect(REQUEST_FEE).toBe("private");
    expect(w.request.inputs.join(" ")).not.toContain(ANA);
    expect(fake.requests.has(id)).toBe(true);
    const k = await kept(ana);
    expect(k.mine).toHaveLength(1);
    expect(k.mine[0]).toMatchObject({ id, post: "on_chain", title: LEAK.title });
  });

  it("is refused before anything is made when the wallet can pay only a public fee", async () => {
    const only = await party(fake, EVE, "eve-k", "person", "unavailable");
    const out = await postRequest(only.deps, LEAK, 14);
    expect(out).toEqual({ ok: false, reason: "no_private_fee" });
    expect(fake.writes).toEqual([]);
    expect((await kept(only)).mine).toEqual([]);
  });

  it("keeps the secret and the answer key's private halves before Shield is asked, and a retry sends the same request", async () => {
    fake.failNext(ANA, FAILED_IN_WALLET);
    const out = await postRequest(ana.deps, LEAK, 14);
    expect(out.ok && out.outcome).toMatchObject({ kind: "not_sent", problem: "wallet_failed" });
    const k = await kept(ana);
    expect(k.mine[0]).toMatchObject({ post: "failed", postProblem: "wallet_failed", mayHaveLanded: false });
    expect(k.mine[0]!.secret.length).toBeGreaterThan(0);
    expect(k.mine[0]!.kemSeed.length).toBeGreaterThan(0);
    const first = fake.writes[0]!.request.inputs;
    const again = await retryPost(ana.deps, k.mine[0]!.id);
    expect(again.ok && again.outcome.kind).toBe("on_chain");
    expect(fake.writes[1]!.request.inputs).toEqual(first);
    expect(fake.writes[1]!.request.fee).toBe("private");
  });

  it("forgets a post only when it surely never landed", async () => {
    fake.failNext(ANA, UNKNOWN);
    const out = await postRequest(ana.deps, LEAK, 14);
    if (!out.ok) throw new Error();
    expect(await giveUpPost(ana.deps, out.id)).toEqual({ ok: false, reason: "may_have_landed" });
    fake.failNext(ANA, FAILED_IN_WALLET);
    const second = await postRequest(ana.deps, { ...LEAK, title: "Bathroom tap" }, 14);
    if (!second.ok) throw new Error();
    expect(await giveUpPost(ana.deps, second.id)).toEqual({ ok: true });
    expect((await kept(ana)).mine.map((m) => m.id)).toEqual([out.id]);
  });

  it("through the wallet's real write path while the program is absent: refused before Shield is asked", async () => {
    const shield = createFakeShield({ connect: ["approve"], execute: [{ value: { transactionId: "at1x" } }] });
    const { explorer } = scriptedExplorer();
    const port = requestsPort((r) => sendWrite({ port: shield, explorer }, r));
    const offer = hybridOffer((await generateKeyPair("session")).publicKey, newKemSeed());
    const body = await packRequestBody(LEAK);
    if (!body.ok) throw new Error();
    const call = postRequestInputs(12345n, PLUMBING, offer, 14, body.value);
    if (!call.ok) throw new Error();
    expect(await port.send(call.value)).toMatchObject({ kind: "not_sent", problem: "refused", detail: "not_in_table" });
    expect(shield.calls.execute).toEqual([]);
  });
});

describe("closing", () => {
  it("sends close with the secret and a private fee; the request leaves the board", async () => {
    const id = await post();
    const out = await closeRequest(ana.deps, id);
    expect(out.ok && out.outcome.kind).toBe("on_chain");
    expect(fake.writes[1]!.request).toMatchObject({ function: FN.close, fee: "private" });
    expect(fake.requests.get(id)!.status).toBe(2);
    const mine = await readMine(ana.deps);
    expect(mine.ok && mine.rows[0]!.onChain?.status).toBe("closed");
    const page = await readFieldPage(ben.deps, PLUMBING);
    expect(page.ok && page.page.rows).toEqual([]);
    expect(page.ok && page.page.hidden).toBe(1);
  });

  it("is refused when only a public fee is possible, and for a request never posted", async () => {
    const id = await post();
    const stuck = { ...ana.deps, privateFee: async () => "unavailable" as const };
    expect(await closeRequest(stuck, id)).toEqual({ ok: false, reason: "no_private_fee" });
    expect(await closeRequest(ana.deps, "999")).toEqual({ ok: false, reason: "no_entry" });
    expect(fake.writes).toHaveLength(1);
  });
});

describe("the board a business reads", () => {
  it("lists its own field's open requests, newest first, and hides closed and expired ones", async () => {
    const a = await post(ana, { ...LEAK, title: "First" }, 1);
    fake.height += 100;
    const b = await post(ana, { ...LEAK, title: "Second" }, 14);
    await post(ana, { ...LEAK, title: "Roof", fieldOfWork: "roofing" }, 14);
    const c = await post(ana, { ...LEAK, title: "Third" }, 14);
    await closeRequest(ana.deps, c);
    let page = await readFieldPage(ben.deps, PLUMBING);
    if (!page.ok) throw new Error(page.reason);
    expect(page.page.rows.map((r) => (r.kind === "request" ? r.text.title : r.kind))).toEqual(["Second", "First"]);
    expect(page.page.hidden).toBe(1);
    fake.height += 28_800;
    page = await readFieldPage(ben.deps, PLUMBING);
    if (!page.ok) throw new Error(page.reason);
    expect(page.page.rows.map((r) => (r.kind === "request" ? r.id : r.kind))).toEqual([b]);
    expect(page.page.hidden).toBe(2);
    expect(a).not.toBe(b);
  });

  it("one bad entry is a gap at its place, never a blank page", async () => {
    await post(ana, { ...LEAK, title: "Before" });
    fake.plantBadAt(PLUMBING);
    await post(ana, { ...LEAK, title: "After" });
    const page = await readFieldPage(ben.deps, PLUMBING);
    if (!page.ok) throw new Error(page.reason);
    expect(page.page.rows.map((r) => (r.kind === "request" ? r.text.title : "gap"))).toEqual(["After", "gap", "Before"]);
  });

  it("pages through many requests", async () => {
    for (let i = 0; i < 12; i++) await post(ana, { ...LEAK, title: `Tap ${i}` });
    const first = await readFieldPage(ben.deps, PLUMBING);
    if (!first.ok) throw new Error();
    expect(first.page.rows).toHaveLength(10);
    expect(first.page.next).toBe(2);
    const second = await readFieldPage(ben.deps, PLUMBING, first.page.next as number);
    expect(second.ok && second.page.rows.map((r) => (r.kind === "request" ? r.text.title : ""))).toEqual(["Tap 1", "Tap 0"]);
  });

  it("knows the business's own field from the names program", async () => {
    expect(await myField(ben.deps)).toMatchObject({ ok: true, code: PLUMBING, field: "plumbing" });
    expect(await myField(ana.deps)).toEqual({ ok: false, reason: "not_business" });
  });
});

describe("answering", () => {
  it("is sealed to the request's one-time key: the customer opens it, with the name checked", async () => {
    const id = await post();
    const out = await answerRequest(ben.deps, id, "I can come Thursday morning. A washer is about 20 dollars.");
    expect(out.ok && out.outcome.kind).toBe("on_chain");
    expect(fake.writes[1]!.request).toMatchObject({ function: FN.answer, fee: "private" });
    // The words are not on chain in the clear.
    expect(fake.writes[1]!.request.inputs.join(" ")).not.toContain("Thursday");
    const mine = await readMine(ana.deps);
    if (!mine.ok) throw new Error();
    const a = mine.rows[0]!.answers[0]!;
    expect(a).toMatchObject({ kind: "opened", business: BEN, answer: { from: "ben-plumbing", text: "I can come Thursday morning. A washer is about 20 dollars." } });
  });

  it("another account cannot open it, and the business keeps nothing that opens it after sending", async () => {
    const id = await post();
    await answerRequest(ben.deps, id, "Thursday works.");
    const theirs = await kept(ben);
    expect(theirs.answered).toEqual([expect.objectContaining({ request: id, state: "on_chain", sealed: null })]);
    expect(JSON.stringify(theirs)).not.toMatch(/scalar|kemSeed|secret/);
    // The reply as the chain holds it, opened with any key but the customer's, does not open.
    const reply = await sealedOnChain(id, BEN);
    for (const p of [ben, cedar, dune]) {
      const pair = await generateKeyPair("storable");
      const r = await openAnswer({ request: BigInt(id), keyPair: pair, kemSeed: newKemSeed(), sealed: reply.sealed, businessKey: reply.businessKey });
      expect(r, p.username).toEqual({ ok: false, reason: "does_not_open" });
    }
    // A second request of the customer's own: its key does not open the first request's answer.
    const other = await post(ana, { ...LEAK, title: "Another" });
    const second = (await kept(ana)).mine.find((m) => m.id === other)!;
    const pair = await importKeyPair({ publicKey: b64(second.keyPublic), scalar: b64(second.keyScalar) });
    if (!pair.ok) throw new Error();
    expect(await openAnswer({ request: BigInt(id), keyPair: pair.value, kemSeed: b64(second.kemSeed), sealed: reply.sealed, businessKey: reply.businessKey })).toEqual({ ok: false, reason: "does_not_open" });
  });

  it("a second answer from the same business is refused before signing, on this device and on another", async () => {
    const id = await post();
    await answerRequest(ben.deps, id, "Thursday works.");
    expect(await answerRequest(ben.deps, id, "Or Friday.")).toEqual({ ok: false, reason: "already_answered" });
    const benElsewhere = await party(fake, BEN, "ben-plumbing", "business");
    expect(await answerRequest(benElsewhere.deps, id, "Or Friday.")).toEqual({ ok: false, reason: "already_answered" });
    expect(fake.writes.filter((w) => w.request.function === FN.answer)).toHaveLength(1);
  });

  it("an answer from a business outside the field is refused before signing", async () => {
    const id = await post();
    expect(await answerRequest(dune.deps, id, "We do roofs, but could look.")).toEqual({ ok: false, reason: "outside_field" });
    expect(await answerRequest({ ...ana.deps }, id, "Me too")).toEqual({ ok: false, reason: "not_business" });
    expect(fake.writes).toHaveLength(1);
  });

  it("a closed or expired request takes no answer, and nothing is signed", async () => {
    const id = await post(ana, LEAK, 1);
    fake.height += 28_800;
    expect(await answerRequest(ben.deps, id, "Late")).toEqual({ ok: false, reason: "expired" });
    const id2 = await post(ana, { ...LEAK, title: "Closed one" });
    await closeRequest(ana.deps, id2);
    expect(await answerRequest(ben.deps, id2, "Too late")).toEqual({ ok: false, reason: "closed" });
    expect(fake.writes.filter((w) => w.request.function === FN.answer)).toEqual([]);
  });

  it("a failed answer is sent again with the same sealed bytes", async () => {
    const id = await post();
    fake.failNext(BEN, FAILED_IN_WALLET);
    const out = await answerRequest(ben.deps, id, "Thursday works.");
    expect(out.ok && out.outcome.kind).toBe("not_sent");
    const sealed = fake.writes[1]!.request.inputs[1];
    const again = await retryAnswer(ben.deps, id);
    expect(again.ok && again.outcome.kind).toBe("on_chain");
    expect(fake.writes[2]!.request.inputs[1]).toBe(sealed);
    const mine = await readMine(ana.deps);
    expect(mine.ok && mine.rows[0]!.answers).toHaveLength(1);
  });

  it("keeps and retries an answer only under the one id text the list reads give", async () => {
    const id = await post();
    fake.failNext(BEN, FAILED_IN_WALLET);
    await answerRequest(ben.deps, id, "Thursday works.");
    const k = await kept(ben);
    const entry = k.answered[0]!;
    const withId = (request: string) => ({ ...k, answered: [{ ...entry, request }] });
    // The vault takes the same shape canonicalRequestId takes: no leading zero, at most 80 digits.
    expect(parseKept(withId("9".repeat(80)))).not.toBeNull();
    for (const bad of ["9".repeat(81), "007", "00", "+7", " 7", "7 "]) expect(parseKept(withId(bad)), bad).toBeNull();
    // An id kept in the vault that is not a request id is not sent again: 80 nines is above 2^248.
    await ben.session.transaction(async (tx) => tx.write(REQUESTS_COLLECTION, withId("9".repeat(80))));
    const writes = fake.writes.length;
    expect(await retryAnswer(ben.deps, "9".repeat(80))).toEqual({ ok: false, reason: "damaged" });
    expect(fake.writes.length).toBe(writes);
  });

  it("the longest answer still fits the program's reply", async () => {
    const offer = hybridOffer((await generateKeyPair("session")).publicKey, newKemSeed());
    for (const ch of ['"', "\\", "é", "\u{1F600}", "x"]) {
      let text = "";
      while (new TextEncoder().encode(text + ch).length <= MAX_ANSWER_TEXT_BYTES) text += ch;
      const c = cleanAnswerText(text);
      if (!c.ok) continue;
      const s = await sealAnswer({ request: (1n << 247n) + 12345n, answerKey: offer, from: "a".repeat(31) as Name, text: c.text });
      expect(s.ok && s.reply.length, ch).toBeLessThanOrEqual(REPLY_BYTES);
    }
    expect(cleanAnswerText("x".repeat(MAX_ANSWER_TEXT_BYTES + 1))).toEqual({ ok: false, reason: "too_long" });
    expect(cleanAnswerText("   ")).toEqual({ ok: false, reason: "empty" });
  });
});

describe("lock and reopen", () => {
  it("keeps the request's secret and answer key: answers still open and the request still closes", async () => {
    const id = await post();
    await answerRequest(ben.deps, id, "Thursday works.");
    ana.session.lock();
    const back = await unlockAccount(ana.ctx, { username: ana.username, role: ana.role, passphrase: PASSPHRASE });
    if (!back.ok) throw new Error(back.reason);
    const deps = { ...ana.deps, session: back.session };
    const mine = await readMine(deps);
    expect(mine.ok && mine.rows[0]!.answers[0]).toMatchObject({ kind: "opened", answer: { text: "Thursday works." } });
    const closed = await closeRequest(deps, id);
    expect(closed.ok && closed.outcome.kind).toBe("on_chain");
    expect(fake.requests.get(id)!.status).toBe(2);
  });

  it("a damaged collection is said, never read as empty", async () => {
    await ana.session.transaction(async (tx) => tx.write(REQUESTS_COLLECTION, { v: 1, mine: "x", answered: [], private: [] }));
    expect(await loadKept(ana.session)).toEqual({ ok: false, reason: "requests_damaged" });
    expect(parseKept(undefined)).toEqual({ v: 1, mine: [], answered: [], private: [] });
  });
});

describe("a private request", () => {
  it("reaches only the businesses picked, through the messages flow, and never the board", async () => {
    const letters = fakeChain();
    const lookup = namesTable({
      "ana-k": { address: ANA, kind: "person" },
      "ben-plumbing": { address: BEN, kind: "business" },
      "cedar-pipes": { address: CEDAR, kind: "business" },
      "dune-roofs": { address: DUNE, kind: "business" },
    });
    const msg = (p: Party, address: string, kind: "person" | "business"): MessagesDeps => ({ session: p.session, me: messagesMe(address, p.username, kind), letters: letters.port(address), lookup, now, random: randomBytes });
    const anaMsg = msg(ana, ANA, "person");
    const out = await sendPrivately(ana.deps, anaMsg, LEAK, ["ben-plumbing", "dune-roofs", "Ben-Plumbing"]);
    if (!out.ok) throw new Error(out.reason);
    expect(out.request.to.map((t) => [t.name, t.state])).toEqual([["ben-plumbing", "hello"], ["dune-roofs", "hello"]]);
    // Hellos only: no word of the request travels before a pair key exists.
    const hellos = letters.log.filter((r) => r.owner !== ANA);
    expect(hellos.map((r) => r.owner).sort()).toEqual([BEN, DUNE].sort());
    for (const r of hellos) expect(r.text).not.toContain("drips");
    // Ben answers the hello; Dune does not.
    const benMsg = msg(ben, BEN, "business");
    await refresh(benMsg);
    const benBook = await (await import("../messages/service")).loadBook(ben.session);
    if (!benBook.ok) throw new Error();
    const conv = [...benBook.book.conversations.values()][0]!;
    expect(conv.messages.some((m) => m.message.kind === "hello" && (m.message.body as { line: string }).line === PRIVATE_HELLO_LINE)).toBe(true);
    await sayHello(benMsg, conv.id);
    await refresh(anaMsg);
    const forwarded = await forwardPrivate(ana.deps, anaMsg);
    expect(forwarded).toEqual({ ok: true, sent: 1 });
    await refresh(benMsg);
    const after = await (await import("../messages/service")).loadBook(ben.session);
    if (!after.ok) throw new Error();
    const texts = [...after.book.conversations.values()][0]!.messages.filter((m) => m.message.kind === "text").map((m) => (m.message.body as { text: string }).text);
    expect(texts).toEqual([cleanBlock(privateRequestText({ ...LEAK }))]);
    // Cedar was not picked: nothing reached it. Dune has only the hello. The board was never asked.
    expect(letters.log.filter((r) => r.owner === CEDAR)).toEqual([]);
    expect(letters.log.filter((r) => r.owner === DUNE)).toHaveLength(1);
    expect(fake.writes).toEqual([]);
    const k = await kept(ana);
    expect(k.private[0]!.to.map((t) => t.state)).toEqual(["sent", "hello"]);
  });

  it("refuses a name that is not a business's, and more than ten", async () => {
    const letters = fakeChain();
    const lookup = namesTable({ "eve-k": { address: EVE, kind: "person" } });
    const anaMsg: MessagesDeps = { session: ana.session, me: messagesMe(ANA, "ana-k", "person"), letters: letters.port(ANA), lookup, now, random: randomBytes };
    const out = await sendPrivately(ana.deps, anaMsg, LEAK, ["eve-k", "nobody-here"]);
    expect(out.ok && out.request.to.map((t) => [t.state, t.problem])).toEqual([["refused", "not_a_business"], ["refused", "not_found"]]);
    expect(letters.log).toEqual([]);
    const many = Array.from({ length: 11 }, (_, i) => `biz-${i}-name`);
    expect(await sendPrivately(ana.deps, anaMsg, LEAK, many)).toEqual({ ok: false, reason: "too_many" });
  });
});

describe("the private-fee rule in the source", () => {
  it("no file here asks for a public fee", () => {
    const dir = fileURLToPath(new URL(".", import.meta.url));
    const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."));
    for (const f of files) {
      const text = readFileSync(join(dir, f), "utf8");
      expect(text, f).not.toMatch(/fee:\s*["']public["']/);
      expect(text, f).not.toMatch(/FeeChoice\s*=\s*["']public["']/);
    }
  });
});

describe("a send whose result is lost (the tab closed, reloaded or lost Shield's answer)", () => {
  /** A port that hands the call to the fake (so it lands) and never comes back, as when the tab goes away mid-send. */
  const lostPort = (address: string): RequestsPort => {
    const real = fake.port(address);
    return {
      send(call, onStage) {
        void real.send(call, onStage);
        return new Promise(() => {});
      },
    };
  };

  it("a post left asking is never forgotten, and reading the chain marks it posted", async () => {
    void postRequest({ ...ana.deps, port: lostPort(ANA) }, LEAK, 14);
    await vi.waitFor(() => expect(fake.requests.size).toBe(1));
    const left = (await kept(ana)).mine[0]!;
    expect(left).toMatchObject({ post: "asking", mayHaveLanded: false });
    expect(await giveUpPost(ana.deps, left.id)).toEqual({ ok: false, reason: "may_have_landed" });
    expect((await kept(ana)).mine).toHaveLength(1);
    const mine = await readMine(ana.deps);
    expect(mine.ok && mine.rows[0]!.onChain?.status).toBe("open");
    expect(mine.ok && mine.rows[0]!.kept.post).toBe("on_chain");
    expect((await kept(ana)).mine[0]).toMatchObject({ post: "on_chain", mayHaveLanded: true });
    // Its secret is still here, so it still closes.
    const closed = await closeRequest(ana.deps, left.id);
    expect(closed.ok && closed.outcome.kind).toBe("on_chain");
  });

  it("a post left asking that did not land: a retry keeps it as may-have-landed, never forgettable", async () => {
    const stuck = { ...ana.deps, port: { send: () => new Promise<never>(() => {}) } as RequestsPort };
    void postRequest(stuck, LEAK, 14);
    await vi.waitFor(async () => expect((await kept(ana)).mine).toHaveLength(1));
    const left = (await kept(ana)).mine[0]!;
    expect(await giveUpPost(ana.deps, left.id)).toEqual({ ok: false, reason: "may_have_landed" });
    fake.failNext(ANA, FAILED_IN_WALLET);
    await retryPost(ana.deps, left.id);
    expect((await kept(ana)).mine[0]).toMatchObject({ post: "failed", mayHaveLanded: true });
    expect(await giveUpPost(ana.deps, left.id)).toEqual({ ok: false, reason: "may_have_landed" });
  });

  it("an answer left asking is never given up, and a retry finds it on chain and sends nothing", async () => {
    const id = await post();
    void answerRequest({ ...ben.deps, port: lostPort(BEN) }, id, "Thursday works.");
    await vi.waitFor(async () => {
      const a = await readAnswer(fake.chain, BigInt(id), BEN, { fresh: true });
      expect(a.ok && a.value).not.toBeNull();
    });
    expect((await kept(ben)).answered[0]).toMatchObject({ state: "asking", mayHaveLanded: false });
    expect(await giveUpAnswer(ben.deps, id)).toEqual({ ok: false, reason: "may_have_landed" });
    const writes = fake.writes.length;
    expect(await retryAnswer(ben.deps, id)).toEqual({ ok: false, reason: "already_answered" });
    expect(fake.writes).toHaveLength(writes);
    expect((await kept(ben)).answered[0]).toMatchObject({ state: "on_chain", sealed: null, mayHaveLanded: true });
  });
});

describe("retries and closing read the chain before Shield is asked", () => {
  it("a post that landed but was reported uncertain is marked posted, never sent again", async () => {
    // The fake applies the write, then the wallet reports it as uncertain.
    const landedButUnsure: RequestsPort = {
      async send(call, onStage) {
        await fake.port(ANA).send(call, onStage);
        return { kind: "maybe", detail: "time_limit" };
      },
    };
    const out = await postRequest({ ...ana.deps, port: landedButUnsure }, LEAK, 14);
    if (!out.ok) throw new Error(out.reason);
    expect((await kept(ana)).mine[0]).toMatchObject({ post: "failed", postProblem: "uncertain", mayHaveLanded: true });
    const posts = fake.writes.filter((w) => w.request.function === FN.post).length;
    const again = await retryPost(ana.deps, out.id);
    expect(again).toEqual({ ok: true, id: out.id, outcome: { kind: "on_chain" } });
    expect(fake.writes.filter((w) => w.request.function === FN.post)).toHaveLength(posts);
    expect((await kept(ana)).mine[0]).toMatchObject({ post: "on_chain", postProblem: null });
  });

  it("an answer that landed but was reported uncertain is not sent again, even past the request's end", async () => {
    const id = await post(ana, LEAK, 1);
    const landedButUnsure: RequestsPort = {
      async send(call, onStage) {
        await fake.port(BEN).send(call, onStage);
        return { kind: "maybe", detail: "time_limit" };
      },
    };
    await answerRequest({ ...ben.deps, port: landedButUnsure }, id, "Thursday works.");
    fake.height += 3 * 28_800;
    const answers = fake.writes.filter((w) => w.request.function === FN.answer).length;
    expect(await retryAnswer(ben.deps, id)).toEqual({ ok: false, reason: "already_answered" });
    expect(fake.writes.filter((w) => w.request.function === FN.answer)).toHaveLength(answers);
  });

  it("a failed answer to a request that has since ended or closed is refused before signing, and can then be given up", async () => {
    const id = await post(ana, LEAK, 1);
    fake.failNext(BEN, UNKNOWN);
    await answerRequest(ben.deps, id, "Thursday works.");
    expect((await kept(ben)).answered[0]).toMatchObject({ state: "failed", mayHaveLanded: true });
    fake.height += 28_800;
    const writes = fake.writes.length;
    expect(await retryAnswer(ben.deps, id)).toEqual({ ok: false, reason: "expired" });
    expect(fake.writes).toHaveLength(writes);
    expect(await giveUpAnswer(ben.deps, id)).toEqual({ ok: true });

    const id2 = await post(ana, { ...LEAK, title: "Closed one" });
    fake.failNext(BEN, FAILED_IN_WALLET);
    await answerRequest(ben.deps, id2, "Friday.");
    await closeRequest(ana.deps, id2);
    const before = fake.writes.length;
    expect(await retryAnswer(ben.deps, id2)).toEqual({ ok: false, reason: "closed" });
    expect(fake.writes).toHaveLength(before);
  });

  it("a retried answer from a business outside the field is refused before signing", async () => {
    const id = await post();
    fake.failNext(BEN, FAILED_IN_WALLET);
    await answerRequest(ben.deps, id, "Thursday works.");
    // Ben's name moves to roofing on chain.
    fake.register("ben-plumbing", BEN, "business", "roofing");
    const writes = fake.writes.length;
    expect(await retryAnswer(ben.deps, id)).toEqual({ ok: false, reason: "outside_field" });
    expect(fake.writes).toHaveLength(writes);
  });

  it("closing a request already closed (on another device) is refused before Shield is asked, and kept as closed", async () => {
    const id = await post();
    const elsewhere = await party(fake, ANA, "ana-k", "person");
    // The other device holds the same secret: copy the kept entry there.
    const entry = (await kept(ana)).mine[0]!;
    await elsewhere.session.transaction(async (tx) => tx.write(REQUESTS_COLLECTION, { v: 1, mine: [entry], answered: [], private: [] }));
    expect(await closeRequest(elsewhere.deps, id).then((r) => r.ok && r.outcome.kind)).toBe("on_chain");
    const writes = fake.writes.length;
    expect(await closeRequest(ana.deps, id)).toEqual({ ok: false, reason: "closed" });
    expect(fake.writes).toHaveLength(writes);
    expect((await kept(ana)).mine[0]).toMatchObject({ close: "on_chain" });
  });

  it("closing a request the chain does not hold is refused before Shield is asked", async () => {
    fake.failNext(ANA, UNKNOWN);
    const out = await postRequest(ana.deps, LEAK, 14);
    if (!out.ok) throw new Error();
    expect(await closeRequest(ana.deps, out.id)).toEqual({ ok: false, reason: "not_posted" });
    expect(fake.writes).toHaveLength(1);
  });
});

describe("reading a customer's requests", () => {
  it("when the height does not read, an open request is not called open", async () => {
    const id = await post(ana, LEAK, 1);
    fake.height += 3 * 28_800;
    fake.heightFails = true;
    const mine = await readMine(ana.deps);
    if (!mine.ok) throw new Error(mine.reason);
    expect(mine.rows[0]!.onChain?.status).toBe("unread");
    fake.heightFails = false;
    const again = await readMine(ana.deps);
    expect(again.ok && again.rows[0]!.onChain?.status).toBe("expired");
    expect(id).toBeTruthy();
  });

  it("lists a gap in the answers at its place, and reads older answers past the first page", async () => {
    const id = await post();
    await answerRequest(ben.deps, id, "Oldest, and real.");
    for (let i = 0; i < 21; i++) fake.plantAnswerGap(id, DUNE);
    const mine = await readMine(ana.deps);
    if (!mine.ok) throw new Error(mine.reason);
    const row = mine.rows[0]!;
    expect(row.answersTotal).toBe(22);
    expect(row.answers).toHaveLength(20);
    expect(row.answers.every((a) => a.kind === "gap" && a.business === DUNE)).toBe(true);
    expect(row.answersNext).toBe(2);
    const older = await readOlderAnswers(ana.deps, id, row.answersNext as number);
    if (!older.ok) throw new Error(older.reason);
    expect(older.next).toBeNull();
    expect(older.answers.map((a) => a.kind)).toEqual(["gap", "opened"]);
    expect(older.answers[1]).toMatchObject({ kind: "opened", business: BEN, answer: { text: "Oldest, and real." } });
  });
});

describe("an answer is bound to the business that sent it", () => {
  async function answerKeyOf(id: string): Promise<Uint8Array> {
    const r = await readRequest(fake.chain, BigInt(id), { fresh: true });
    if (!r.ok || r.value === null) throw new Error("no request");
    return r.value.answerKey;
  }

  it("another business re-sending a reply it copied from the chain gets an answer that does not open", async () => {
    const id = await post();
    await answerRequest(ben.deps, id, "Ben here. Call 555 0100.");
    const copied = await sealedOnChain(id, BEN);
    const call = answerRequestInputs(BigInt(id), copied.sealed);
    if (!call.ok) throw new Error();
    expect(await cedar.deps.port.send(call.value)).toMatchObject({ kind: "on_chain" });
    const mine = await readMine(ana.deps);
    if (!mine.ok) throw new Error();
    const byAccount = Object.fromEntries(mine.rows[0]!.answers.map((a) => [a.business, a]));
    expect(byAccount[BEN]).toMatchObject({ kind: "opened", answer: { from: "ben-plumbing" } });
    expect(byAccount[CEDAR]).toMatchObject({ kind: "unopened", reason: "does_not_open" });
  });

  it("a business sealing in another business's name, for its own key or the other's, gets an answer that does not show", async () => {
    const id = await post();
    const answerKey = await answerKeyOf(id);
    // Sealed through the app's own function in Ben's name: bound to Ben's key, so it does not open for Cedar's.
    const posed = await sealAnswer({ request: BigInt(id), answerKey, from: "ben-plumbing" as Name, text: "Ben here. Call 555 0199." });
    if (!posed.ok) throw new Error();
    // Sealed by hand to Cedar's own key, but naming Ben inside.
    const cedarKey = nameKey("cedar-pipes");
    if (!cedarKey.ok) throw new Error();
    const byHand = await sealApplication({ postingId: answerContext(BigInt(id), cedarKey.value), hiringKey: answerKey, application: { v: 1, kind: ANSWER_KIND, request: id, from: "ben-plumbing", text: "Ben here. Call 555 0199." } });
    if (!byHand.ok) throw new Error();
    const m = (await kept(ana)).mine[0]!;
    const pair = await importKeyPair({ publicKey: b64(m.keyPublic), scalar: b64(m.keyScalar) });
    if (!pair.ok) throw new Error();
    const open = (sealed: Uint8Array) => openAnswer({ request: BigInt(id), keyPair: pair.value, kemSeed: b64(m.kemSeed), sealed, businessKey: cedarKey.value });
    expect(await open(posed.reply)).toEqual({ ok: false, reason: "does_not_open" });
    expect(await open(byHand.value.parcel)).toEqual({ ok: false, reason: "wrong_name" });
    // And through the program: Cedar sends the hand-sealed one; the customer sees it listed, not shown.
    const call = answerRequestInputs(BigInt(id), byHand.value.parcel);
    if (!call.ok) throw new Error();
    await cedar.deps.port.send(call.value);
    const mine = await readMine(ana.deps);
    expect(mine.ok && mine.rows[0]!.answers).toEqual([expect.objectContaining({ kind: "unopened", business: CEDAR, reason: "wrong_name" })]);
  });
});

// ---- helpers ----

const b64 = (s: string) => {
  const out = Buffer.from(s, "base64url");
  return new Uint8Array(out);
};

async function sealedOnChain(id: string, business: string) {
  const { readAnswer } = await import("@kalux/chain");
  const r = await readAnswer(fake.chain, BigInt(id), business);
  if (!r.ok || r.value === null) throw new Error("no answer");
  return r.value;
}

describe("two tabs on one account", () => {
  const secondTab = async (p: Party) => {
    const ctx = vaultContext({ store: p.ctx.store, now: p.ctx.now, serialise: createSerialiser(undefined) });
    const opened = await unlockAccount(ctx, { username: p.username, role: p.role, passphrase: PASSPHRASE });
    if (!opened.ok) throw new Error(opened.reason);
    return opened.session;
  };
  const busy = (async () => ({ held: false as const })) as unknown as NonNullable<Party["deps"]["lock"]>;

  it("Try again on a post from both at once sends it once", async () => {
    fake.failNext(ANA, FAILED_IN_WALLET);
    const out = await postRequest(ana.deps, LEAK, 14);
    if (!out.ok) throw new Error(out.reason);
    const other = { ...ana.deps, session: await secondTab(ana) };
    const results = await Promise.all([retryPost(ana.deps, out.id), retryPost(other, out.id)]);
    expect(fake.writes.filter((w) => w.request.function === FN.post)).toHaveLength(2);
    expect(results.filter((r) => r.ok && r.outcome.kind === "on_chain")).toHaveLength(1);
    expect(await retryPost({ ...ana.deps, lock: busy }, out.id)).toEqual({ ok: false, reason: "in_progress" });
  });

  it("Try again on an answer from both at once sends it once, and a tab without the lock is refused", async () => {
    const id = await post();
    fake.failNext(BEN, FAILED_IN_WALLET);
    await answerRequest(ben.deps, id, "Thursday works.");
    expect(await retryAnswer({ ...ben.deps, lock: busy }, id)).toEqual({ ok: false, reason: "in_progress" });
    const other = { ...ben.deps, session: await secondTab(ben) };
    const results = await Promise.all([retryAnswer(ben.deps, id), retryAnswer(other, id)]);
    expect(fake.writes.filter((w) => w.request.function === FN.answer)).toHaveLength(2);
    expect(results.filter((r) => r.ok && r.outcome.kind === "on_chain")).toHaveLength(1);
  });
});

// Keep the type import used.
void exportKeyPair;
