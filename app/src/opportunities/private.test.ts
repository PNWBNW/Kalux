// A private opportunity, over the messages' fake letters chain and a names table: a business picks
// up to ten businesses; each gets a signed hello that says only that an opportunity follows, then,
// once it answers, the words sealed in the conversation. What is checked: every refusal is made
// before anything is kept or sent; the opportunity is in the vault before the first hello is handed
// to Shield, and the words' message id before the words are; a failed send goes again as the same
// hello or the same message; giving up stops one copy; a lock and reopen keeps it all; the
// opportunities program and the board are never used.

import { describe, expect, it } from "vitest";
import { LETTERS_PROGRAM, NAMES_PROGRAM, type ChainContext, type LettersCall, buildProgramTable } from "@kalux/chain";
import { MAX_TEXT_BYTES, type Opportunity, cleanBlock, validateOpportunity } from "@kalux/core";
import { unlockAccount } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, scriptedExplorer } from "../account/test_support";
import { type Party, party } from "../apply/test_support";
import { FakeDirectory } from "../components/directory/sample_directory";
import type { LettersPort } from "../messages/letters";
import { type Deps as MessagesDeps, loadBook, refresh, sayHello } from "../messages/service";
import { ADDRESS_C, type FakeChain, fakeChain, isHelloCall, namesTable, randomBytes } from "../messages/test_support";
import {
  MAX_PRIVATE_TO,
  PRIVATE_COLLECTION,
  PRIVATE_OPPORTUNITY_HELLO_LINE,
  type PrivateDeps,
  businessesToPick,
  forwardPrivate,
  giveUpPrivate,
  loadPrivate,
  privateLive,
  privateOpportunityText,
  sendPrivately,
} from "./private";
import { parsePrivate } from "./private_kept";

const ADDRESS_D = "aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6";
const ADDRESS_E = "aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e";

const NAMES = {
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
  "pine-builders": { address: ADDRESS_C, kind: "business" },
  "dune-supply": { address: ADDRESS_D, kind: "business" },
  "ana-k": { address: ADDRESS_A, kind: "person" },
  // A second name held by the sending business's own account.
  "cedar-annex": { address: ADDRESS_B, kind: "business" },
  // A name this app keeps back (one of its own words), held by a business account.
  "kalux-roofing": { address: ADDRESS_E, kind: "business" },
} as const;

/** The names and letters programs, made up: nothing here is ever signed. The opportunities program is left out on purpose. */
const TABLE = buildProgramTable("testnet", {
  [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [LETTERS_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
});

function opportunity(over: Record<string, unknown> = {}): Opportunity {
  const checked = validateOpportunity({
    title: "Cedar shake tear-offs to subcontract",
    area: "Bend, Oregon",
    description: "Three houses this spring. Crews of four, insured.",
    fieldOfWork: "roofing",
    kind: "subcontracting",
    direction: "offering",
    place: "on-site",
    valueType: "whole-job",
    currency: "usd",
    valueMin: 400000,
    valueMax: 650000,
    ...over,
  });
  if (!checked.ok) throw new Error(JSON.stringify(checked));
  return checked.value;
}

type World = {
  letters: FakeChain;
  chain: ChainContext;
  cedar: Party;
  deps: PrivateDeps;
  messages: MessagesDeps;
  /** Every call handed to the letters port by the sending business, in order. */
  calls: LettersCall[];
  /** What the vault held each time a call was handed over. */
  seen: unknown[];
  /** The session the port reads the vault through (changed after a reopen). */
  open: { session: PrivateDeps["session"] };
};

async function world(table = TABLE): Promise<World> {
  const letters = fakeChain();
  const lookup = namesTable(NAMES);
  const cedar = await party(letters, ADDRESS_B, "cedar-roofing", "business", lookup);
  const chain: ChainContext = { explorer: scriptedExplorer().explorer, table };
  const calls: LettersCall[] = [];
  const seen: unknown[] = [];
  const open = { session: cedar.session as PrivateDeps["session"] };
  const inner = letters.port(ADDRESS_B);
  // Before each call reaches "Shield", the private collection is read as it is in the vault then.
  const port: LettersPort = {
    async send(call, onStage) {
      seen.push(await open.session.transaction(async (tx) => tx.read(PRIVATE_COLLECTION)));
      calls.push(call);
      return inner.send(call, onStage);
    },
    records: () => inner.records(),
  };
  const messages: MessagesDeps = { ...cedar.deps, letters: port };
  const deps: PrivateDeps = { session: cedar.session, me: cedar.deps.me, chain, now: cedar.deps.now, random: randomBytes };
  return { letters, chain, cedar, deps, messages, calls, seen, open };
}

async function kept(session: PrivateDeps["session"]) {
  const r = await loadPrivate(session);
  if (!r.ok) throw new Error(r.reason);
  return r.kept;
}

/** Another business, holding `name`, reading its letters and answering the hello. */
async function answer(w: World, address: string, name: string): Promise<{ texts: () => Promise<string[]>; p: Party }> {
  const p = await party(w.letters, address, name, "business", namesTable(NAMES));
  await refresh(p.deps);
  const book = await loadBook(p.session);
  if (!book.ok) throw new Error(book.reason);
  const c = [...book.book.conversations.values()].find((x) => x.them.name === "cedar-roofing");
  if (!c) throw new Error("no conversation");
  const said = await sayHello(p.deps, c.id);
  if (!said.ok || said.outcome.kind !== "on_chain") throw new Error("hello not sent");
  const texts = async () => {
    await refresh(p.deps);
    const b = await loadBook(p.session);
    if (!b.ok) throw new Error(b.reason);
    return [...b.book.conversations.values()].flatMap((x) => x.messages.filter((m) => m.message.kind === "text").map((m) => (m.message.body as { text: string }).text));
  };
  return { texts, p };
}

const helloLines = async (p: Party): Promise<string[]> => {
  await refresh(p.deps);
  const b = await loadBook(p.session);
  if (!b.ok) throw new Error(b.reason);
  return [...b.book.conversations.values()].flatMap((c) => c.messages.filter((m) => m.message.kind === "hello").map((m) => (m.message.body as { line: string }).line));
};

describe("the words of a private opportunity", () => {
  it("say what it is, in plain lines, and fit one text message at their largest", () => {
    const text = privateOpportunityText(opportunity());
    expect(text.split("\n").slice(0, 6)).toEqual([
      "Private opportunity: Cedar shake tear-offs to subcontract",
      "Offering: Work to subcontract",
      "Field of work: Roofing",
      "Place: On site",
      "Area: Bend, Oregon",
      "Value: $4,000 to $6,500, for the whole job",
    ]);
    expect(text.endsWith("Three houses this spring. Crews of four, insured.")).toBe(true);
    const plain = privateOpportunityText(opportunity({ valueType: "not-shown", currency: undefined, valueMin: undefined, valueMax: undefined, area: "", fieldOfWork: "none" }));
    expect(plain).not.toContain("Value:");
    expect(plain).not.toContain("Area:");
    expect(plain).toContain("Field of work: Any field of work");
    const largest = privateOpportunityText(opportunity({ title: "\u{10348}".repeat(30), area: "\u{10348}".repeat(30), description: "\u{10348}".repeat(375) }));
    expect(new TextEncoder().encode(largest).length).toBeLessThanOrEqual(MAX_TEXT_BYTES);
    expect(PRIVATE_OPPORTUNITY_HELLO_LINE).not.toMatch(/cedar|shake|roof/i);
  });
});

describe("sending privately", () => {
  it("keeps the opportunity first, greets only the businesses picked, and sends the words once one answers", async () => {
    const w = await world();
    const out = await sendPrivately(w.deps, w.messages, opportunity(), ["pine-builders", "dune-supply", "Pine-Builders", ""]);
    if (!out.ok) throw new Error(out.reason);
    expect(out.sent.to.map((t) => [t.name, t.state])).toEqual([
      ["pine-builders", "hello"],
      ["dune-supply", "hello"],
    ]);
    // Two hellos, one to each, both signed; the opportunity was in the vault before the first.
    expect(w.calls.map((c) => [c.inputs[0], isHelloCall(c.inputs)])).toEqual([
      [ADDRESS_C, true],
      [ADDRESS_D, true],
    ]);
    const first = parsePrivate(w.seen[0]);
    expect(first?.sent[0]?.opportunity).toEqual(opportunity());
    expect(first?.sent[0]?.to.map((t) => t.name)).toEqual(["pine-builders", "dune-supply"]);
    // Every call goes to the letters program: no board, no opportunities program.
    expect(w.calls.every((c) => c.program === LETTERS_PROGRAM)).toBe(true);

    // Pine answers the hello; Dune does not.
    const pine = await answer(w, ADDRESS_C, "pine-builders");
    expect(await helloLines(pine.p)).toContain(PRIVATE_OPPORTUNITY_HELLO_LINE);
    expect(await pine.texts()).toEqual([]);
    const forwarded = await forwardPrivate(w.deps, w.messages);
    expect(forwarded).toEqual({ ok: true, sent: 1, read: true });
    expect(await pine.texts()).toEqual([cleanBlock(privateOpportunityText(opportunity()))]);
    // The words' message id was in the vault before the words were handed over.
    const before = parsePrivate(w.seen[2]);
    const words = before?.sent[0]?.to.find((t) => t.name === "pine-builders")?.words;
    expect(words).toEqual(expect.any(String));
    const k = await kept(w.cedar.session);
    expect(k.sent[0]!.to.map((t) => [t.name, t.state, t.words])).toEqual([
      ["pine-builders", "sent", words],
      ["dune-supply", "hello", null],
    ]);
    // Forwarding again sends nothing more; the words went once.
    expect(await forwardPrivate(w.deps, w.messages)).toEqual({ ok: true, sent: 0, read: true });
    expect(w.calls).toHaveLength(3);
    expect(await pine.texts()).toHaveLength(1);
    // Nothing reached anyone not picked.
    expect(w.letters.log.filter((r) => r.owner !== ADDRESS_B && r.owner !== ADDRESS_C && r.owner !== ADDRESS_D)).toEqual([]);
  });

  it("refuses before anything is kept or sent", async () => {
    const w = await world();
    const o = opportunity();
    const tooMany = Array.from({ length: MAX_PRIVATE_TO + 1 }, (_, i) => `business-${i}-name`);
    const cases: [Parameters<typeof sendPrivately>, string][] = [
      [[{ ...w.deps, chain: { ...w.chain, table: buildProgramTable("testnet", { [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) } }) } }, w.messages, o, ["pine-builders"]], "not_live"],
      [[{ ...w.deps, me: { ...w.deps.me, kind: "person" } }, w.messages, o, ["pine-builders"]], "not_a_business"],
      [[w.deps, w.messages, { ...o, title: "" }, ["pine-builders"]], "bad_opportunity"],
      [[w.deps, w.messages, { ...o, value: { ...o.value, min: 9, max: 1 } }, ["pine-builders"]], "bad_opportunity"],
      [[w.deps, w.messages, o, []], "no_businesses"],
      [[w.deps, w.messages, o, ["  "]], "no_businesses"],
      [[w.deps, w.messages, o, tooMany], "too_many"],
      [[w.deps, w.messages, o, ["not a name!"]], "bad_name"],
      [[w.deps, w.messages, o, ["pine-builders", "Cedar-Roofing"]], "own_name"],
    ];
    for (const [args, reason] of cases) expect(await sendPrivately(...args), reason).toEqual({ ok: false, reason });
    expect(await kept(w.cedar.session)).toEqual({ v: 1, sent: [] });
    expect(w.calls).toEqual([]);
    expect(privateLive(w.chain)).toBe(true);
    expect(privateLive({ ...w.chain, table: buildProgramTable("testnet", {}) })).toBe(false);
  });

  it("refuses, copy by copy, a person's account, a name nobody holds, its own account under another name and a name this app keeps back, and sends them nothing", async () => {
    const w = await world();
    const out = await sendPrivately(w.deps, w.messages, opportunity(), ["ana-k", "nobody-holds-this", "cedar-annex", "kalux-roofing", "pine-builders"]);
    if (!out.ok) throw new Error(out.reason);
    expect(out.sent.to.map((t) => [t.name, t.state, t.problem])).toEqual([
      ["ana-k", "refused", "not_a_business"],
      ["nobody-holds-this", "refused", "not_held"],
      ["cedar-annex", "refused", "own_name"],
      ["kalux-roofing", "refused", "refused_name"],
      ["pine-builders", "hello", null],
    ]);
    expect(w.calls.map((c) => c.inputs[0])).toEqual([ADDRESS_C]);
    // No conversation was made with any refused name.
    const book = await loadBook(w.cedar.session);
    expect(book.ok && [...book.book.conversations.values()].map((c) => c.them.name)).toEqual(["pine-builders"]);
    // A refused copy stays refused: forwarding never tries it.
    await forwardPrivate(w.deps, w.messages);
    expect(w.calls).toHaveLength(1);
  });

  it("a damaged collection is said, never read as empty, and nothing is sent over it", async () => {
    const w = await world();
    await w.cedar.session.transaction(async (tx) => tx.write(PRIVATE_COLLECTION, { v: 1, sent: "x" }));
    expect(await loadPrivate(w.cedar.session)).toEqual({ ok: false, reason: "damaged" });
    expect(await sendPrivately(w.deps, w.messages, opportunity(), ["pine-builders"])).toEqual({ ok: false, reason: "damaged" });
    expect(await forwardPrivate(w.deps, w.messages)).toEqual({ ok: false, reason: "damaged" });
    expect(w.calls).toEqual([]);
    expect(parsePrivate(undefined)).toEqual({ v: 1, sent: [] });
    // A stored opportunity core would not take back reads as damaged.
    const k = { v: 1, sent: [{ id: "AAAAAAAAAAAAAAAAAAAAAA", opportunity: { ...opportunity(), kind: "bribes" }, to: [{ name: "pine-builders", conversationId: null, state: "start", words: null, problem: null }], at: 1 }] };
    expect(parsePrivate(k)).toBeNull();
    expect(parsePrivate({ ...k, sent: [{ ...k.sent[0], opportunity: opportunity() }] })).not.toBeNull();
  });
});

describe("trying again and giving up", () => {
  it("sends a failed hello again as it was kept", async () => {
    const w = await world();
    w.letters.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "" });
    const out = await sendPrivately(w.deps, w.messages, opportunity(), ["pine-builders"]);
    expect(out.ok && out.sent.to.map((t) => [t.state, t.problem])).toEqual([["failed", "declined"]]);
    expect(w.calls).toHaveLength(1);
    const r = await forwardPrivate(w.deps, w.messages);
    expect(r).toEqual({ ok: true, sent: 0, read: true });
    expect((await kept(w.cedar.session)).sent[0]!.to[0]!.state).toBe("hello");
    // The same hello, both times.
    expect(w.calls).toHaveLength(2);
    expect(w.calls[1]!.inputs).toEqual(w.calls[0]!.inputs);
  });

  it("sends words whose send was uncertain again as the same message, never a second one", async () => {
    const w = await world();
    await sendPrivately(w.deps, w.messages, opportunity(), ["pine-builders"]);
    const pine = await answer(w, ADDRESS_C, "pine-builders");
    w.letters.failNext(ADDRESS_B, { kind: "maybe", detail: "" });
    await forwardPrivate(w.deps, w.messages);
    const failed = (await kept(w.cedar.session)).sent[0]!.to[0]!;
    expect([failed.state, failed.problem]).toEqual(["failed", "uncertain"]);
    expect(failed.words).toEqual(expect.any(String));
    await forwardPrivate(w.deps, w.messages);
    const done = (await kept(w.cedar.session)).sent[0]!.to[0]!;
    expect([done.state, done.words]).toEqual(["sent", failed.words]);
    expect(await pine.texts()).toHaveLength(1);
    const book = await loadBook(w.cedar.session);
    expect(book.ok && book.book.outbox.entries).toEqual([]);
  });

  it("gives up a copy that was not sent, and never sends it again; a copy sent cannot be given up", async () => {
    const w = await world();
    w.letters.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "" });
    const out = await sendPrivately(w.deps, w.messages, opportunity(), ["pine-builders", "dune-supply"]);
    if (!out.ok) throw new Error(out.reason);
    const id = out.sent.id;
    expect(await giveUpPrivate(w.deps, w.messages, id, "pine-builders")).toEqual({ ok: true });
    const book = await loadBook(w.cedar.session);
    expect(book.ok && book.book.outbox.entries).toEqual([]);
    await forwardPrivate(w.deps, w.messages);
    const k = (await kept(w.cedar.session)).sent[0]!;
    expect(k.to.map((t) => [t.name, t.state, t.problem])).toEqual([
      ["pine-builders", "given_up", null],
      ["dune-supply", "hello", null],
    ]);
    expect(w.calls.filter((c) => c.inputs[0] === ADDRESS_C)).toHaveLength(1);
    // Dune answers; its words go; then giving it up is refused.
    await answer(w, ADDRESS_D, "dune-supply");
    await forwardPrivate(w.deps, w.messages);
    expect(await giveUpPrivate(w.deps, w.messages, id, "dune-supply")).toEqual({ ok: false, reason: "already_sent" });
    expect(await giveUpPrivate(w.deps, w.messages, id, "nobody-here")).toEqual({ ok: false, reason: "no_copy" });
  });

  it("giving up words that may have landed keeps them marked as maybe sent", async () => {
    const w = await world();
    const out = await sendPrivately(w.deps, w.messages, opportunity(), ["pine-builders"]);
    if (!out.ok) throw new Error(out.reason);
    await answer(w, ADDRESS_C, "pine-builders");
    w.letters.failNext(ADDRESS_B, { kind: "maybe", detail: "" });
    await forwardPrivate(w.deps, w.messages);
    expect(await giveUpPrivate(w.deps, w.messages, out.sent.id, "pine-builders")).toEqual({ ok: true });
    const to = (await kept(w.cedar.session)).sent[0]!.to[0]!;
    expect([to.state, to.problem]).toEqual(["given_up", "uncertain"]);
    const book = await loadBook(w.cedar.session);
    expect(book.ok && book.book.outbox.entries.map((e) => e.status)).toEqual(["given_up"]);
    const calls = w.calls.length;
    await forwardPrivate(w.deps, w.messages);
    expect(w.calls).toHaveLength(calls);
  });
});

describe("a lock and reopen", () => {
  it("keeps the opportunity and where each copy is, and the words go after the business answers", async () => {
    const w = await world();
    const out = await sendPrivately(w.deps, w.messages, opportunity(), ["pine-builders"]);
    if (!out.ok) throw new Error(out.reason);
    const before = await kept(w.cedar.session);
    w.cedar.session.lock();
    const back = await unlockAccount(w.cedar.ctx, { username: "cedar-roofing", role: "business", passphrase: PASSPHRASE });
    if (!back.ok) throw new Error(back.reason);
    expect(await kept(back.session)).toEqual(before);
    w.open.session = back.session;
    const pine = await answer(w, ADDRESS_C, "pine-builders");
    const deps: PrivateDeps = { ...w.deps, session: back.session };
    const messages: MessagesDeps = { ...w.messages, session: back.session };
    expect(await forwardPrivate(deps, messages)).toEqual({ ok: true, sent: 1, read: true });
    expect(await pine.texts()).toEqual([cleanBlock(privateOpportunityText(opportunity()))]);
  });
});

describe("businesses to pick from the directory", () => {
  it("lists businesses listed and taking clients, in the field or the whole directory, never this business's own", async () => {
    const dir = new FakeDirectory();
    dir.register("cedar-roofing", ADDRESS_B, "business", "roofing");
    dir.register("pine-builders", ADDRESS_C, "business", "roofing");
    dir.register("dune-supply", ADDRESS_D, "business", "plumbing");
    dir.register("kalux-roofing", ADDRESS_E, "business", "roofing");
    const text = { headline: "Sample listing", area: "Bend", description: "Sample." };
    await dir.put(ADDRESS_B, "cedar-roofing", 1n, text);
    await dir.put(ADDRESS_C, "pine-builders", 2n, text);
    await dir.put(ADDRESS_D, "dune-supply", 3n, text);
    await dir.put(ADDRESS_D, "dune-supply", 4n, text, { taking: false });
    await dir.put(ADDRESS_E, "kalux-roofing", 5n, text);
    const me = { address: ADDRESS_B, name: "cedar-roofing" as never };
    const roofing = await businessesToPick(dir.context(), me, "roofing");
    expect(roofing).toEqual({ ok: true, names: ["pine-builders"], keptBack: 1 });
    const any = await businessesToPick(dir.context(), me, "none");
    expect(any.ok && [...any.names].sort()).toEqual(["dune-supply", "pine-builders"]);
    const absent = await businessesToPick({ explorer: dir.context().explorer, table: buildProgramTable("testnet", {}) }, me, "none");
    expect(absent).toEqual({ ok: false, reason: "not_live" });
  });
});
