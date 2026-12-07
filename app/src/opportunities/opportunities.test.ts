// Posting, editing and closing an opportunity through a fake opportunities program (chain's readers
// over a scripted explorer, wallet's fake Shield asked before anything lands), and once through the
// wallet's real write path: round trips; the response key's private halves kept before Shield is
// asked; an edit that keeps the key or makes a new one, every earlier key kept, and a 17th refused;
// the refusals decided before signing (a person's account, a name not held, a person's name, the open
// cap reached counting posts on their way, a fee setting not 0); Try again and Give up; lock and reopen.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_RESPONSE_KEYS, type Opportunity, type OpportunityId, validateOpportunity } from "@kalux/core";
import { OPPORTUNITIES_PROGRAM, OPPORTUNITY_BLOCKS_PER_DAY, functionSpec, readBusinessOpportunities, readOpportunity } from "@kalux/chain";
import { fromBase64Url, hybridOffer } from "@kalux/crypto";
import { checkInputs, createFakeShield, sendWrite } from "@kalux/wallet";
import { unlockAccount } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault, scriptedExplorer } from "../account/test_support";
import { ADDRESS_C, fakeChain } from "../messages/test_support";
import { party } from "../apply/test_support";
import { opportunitiesPort, opportunitiesRequest } from "./port";
import { fromDone } from "../components/opportunities/model";
import {
  type OpportunityDeps,
  POST_WINDOW_BLOCKS,
  SETTLED_BLOCKS,
  chainId,
  clearGivenUp,
  closeOpportunity,
  deliver,
  discard,
  editOpportunity,
  keptOffer,
  keyCount,
  loadOpportunityData,
  measureBody,
  postOpportunity,
  readStanding,
  settle,
} from "./service";
import { parseSends, opportunityBack } from "./sending";
import { checkForm, EMPTY_FORM, formOf } from "./form";
import { CLOSE_FN, type FakeOpportunities, POST_FN, UPDATE_FN, fakeOpportunities, txId } from "./test_support";

const NAMES = {
  "ana-k": { address: ADDRESS_A, kind: "person" },
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
  "ivy-p": { address: ADDRESS_C, kind: "person" },
} as const;

function opportunity(over: Record<string, unknown> = {}): Opportunity {
  const checked = validateOpportunity({
    title: "Cedar shake tear-offs to subcontract",
    area: "Bend, Oregon",
    description: "Three houses this spring.\n\nCrew of two or more, own truck.",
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

async function setup(names: Record<string, { address: string; kind: "person" | "business" }> = NAMES) {
  const opp = fakeOpportunities(names);
  const letters = fakeChain();
  const cedar = await party(letters, ADDRESS_B, "cedar-roofing", "business", opp.lookup);
  const port = opp.port(ADDRESS_B);
  const deps: OpportunityDeps = { session: cedar.session, me: cedar.deps.me, chain: opp.chain, port, lookup: opp.lookup, now: cedar.deps.now, random: cedar.deps.random };
  return { opp, letters, cedar, port, deps };
}

async function kept(session: OpportunityDeps["session"]) {
  const r = await loadOpportunityData(session);
  if (!r.ok) throw new Error(r.reason);
  return r.store;
}

async function onChain(opp: FakeOpportunities, id: OpportunityId, poster = ADDRESS_B) {
  const r = await readOpportunity(opp.chain, poster, chainId(id));
  if (!r.ok) throw new Error(r.reason);
  return r.value;
}

const validUntilOf = (inputs: readonly unknown[]) => Number.parseInt(String(inputs[inputs.length - 1]), 10);

/** Text that does not deflate: `n` bytes of letters, two-byte and three-byte characters picked at random. */
function noisy(n: number, seed: number): string {
  const ALNUM = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const WIDE: string[] = [];
  for (let c = 0x100; c < 0x800; c++) {
    const l = String.fromCodePoint(c);
    if (/^\p{L}$/u.test(l) && l.normalize("NFC") === l) WIDE.push(l);
  }
  let x = seed;
  let s = "";
  let len = 0;
  while (len < n) {
    x = (x * 1103515245 + 12345) % 2 ** 31;
    const pick = (x >> 7) % 3;
    const r = x >> 9;
    if (pick === 2 && n - len >= 3) {
      s += String.fromCodePoint(0x4e00 + (r % 0x5000));
      len += 3;
    } else if (pick === 1 && n - len >= 2) {
      s += WIDE[r % WIDE.length];
      len += 2;
    } else {
      s += ALNUM[r % ALNUM.length];
      len += 1;
    }
  }
  return s;
}

describe("posting an opportunity", () => {
  it("lands on chain as the form gave it, under a fresh hybrid response key kept in the vault", async () => {
    const s = await setup();
    const stages: string[] = [];
    const out = await postOpportunity(s.deps, opportunity(), 21, (st) => stages.push(st));
    expect(out.ok && out.outcome).toEqual({ kind: "on_chain" });
    expect(stages).toEqual(["checking", "asking", "sent"]);
    if (!out.ok) return;

    // Shield was asked once, for the program's post, with inputs of the shapes the program takes.
    expect(s.port.shield.calls.execute).toHaveLength(1);
    const asked = s.port.shield.calls.execute[0]!;
    expect(asked.function).toBe(POST_FN);
    expect(checkInputs(functionSpec(OPPORTUNITIES_PROGRAM, POST_FN)!, asked.inputs)).toEqual({ ok: true });
    // Every call names the last block it may land in: the height now plus the post window.
    expect(validUntilOf(asked.inputs)).toBe(s.opp.height + POST_WINDOW_BLOCKS);

    const o = await onChain(s.opp, out.opportunityId);
    expect(o).not.toBeNull();
    expect(o!.business).toBe("cedar-roofing");
    expect(o!.status).toBe("open");
    expect(o!.businessName).toBe("held");
    expect(o!.expiresAt - o!.postedAt).toBe(21 * OPPORTUNITY_BLOCKS_PER_DAY);

    // The vault keeps both private halves, the opportunity's line, and no send entry.
    const store = await kept(s.cedar.session);
    expect(keyCount(store.keys, out.opportunityId)).toBe(1);
    const pair = store.keys.opportunity[out.opportunityId]![0]!;
    const seed = fromBase64Url(store.keys.kemOpportunity[out.opportunityId]![0]!)!;
    expect(seed).toHaveLength(64);
    expect(fromBase64Url(pair.scalar)).toHaveLength(32);
    expect(Array.from(o!.responseOffer)).toEqual(Array.from(hybridOffer(fromBase64Url(pair.publicKey)!, seed)));
    expect(store.opportunities.posted).toMatchObject([{ opportunityId: out.opportunityId, title: "Cedar shake tear-offs to subcontract" }]);
    expect(store.sends.entries).toEqual([]);
    expect(s.opp.openCount(ADDRESS_B)).toBe(1);

    // "Your opportunities" reads the business's own list.
    const list = await readBusinessOpportunities(s.opp.chain, ADDRESS_B, { size: 10 });
    expect(list.ok && list.value.total).toBe(1);
  });

  it("keeps both private halves of the response key, the line and the entry before Shield is asked", async () => {
    const s = await setup();
    let seen: Awaited<ReturnType<typeof kept>> | null = null;
    let shieldCallsThen = -1;
    const watching = {
      send: async (call: Parameters<typeof s.port.send>[0], onStage?: Parameters<typeof s.port.send>[1]) => {
        seen = await kept(s.cedar.session);
        shieldCallsThen = s.port.shield.calls.execute.length;
        return s.port.send(call, onStage);
      },
    };
    const out = await postOpportunity({ ...s.deps, port: watching }, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    expect(shieldCallsThen).toBe(0);
    const before = seen as unknown as Awaited<ReturnType<typeof kept>>;
    expect(Object.keys(before.keys.opportunity)).toEqual([out.opportunityId]);
    expect(Object.keys(before.keys.kemOpportunity)).toEqual([out.opportunityId]);
    expect(before.keys.opportunity[out.opportunityId]![0]!.scalar.length).toBeGreaterThan(0);
    expect(before.opportunities.posted.map((p) => p.opportunityId)).toEqual([out.opportunityId]);
    expect(before.sends.entries).toMatchObject([{ opportunityId: out.opportunityId, action: "post", status: "asking", keyIndex: 0, mayHaveLanded: false }]);
    // The key sent is the one kept.
    const o = await onChain(s.opp, out.opportunityId);
    expect(Array.from(o!.responseOffer)).toEqual(Array.from(keptOffer(before.keys, out.opportunityId, 0)!));
  });

  it("goes to any field when the form says so, and refuses a body that does not fit before anything is made", async () => {
    const s = await setup();
    const any = await postOpportunity(s.deps, opportunity({ fieldOfWork: "none" }), 30);
    expect(any.ok && any.outcome).toEqual({ kind: "on_chain" });
    if (any.ok) expect((await onChain(s.opp, any.opportunityId))!.fieldOfWork).toBe(0);

    const big = opportunity({ title: noisy(120, 1), area: noisy(120, 2), description: noisy(1_500, 3) });
    expect(await measureBody(big)).toEqual({ ok: false, reason: "body_too_long" });
    const n = s.port.shield.calls.execute.length;
    expect(await postOpportunity(s.deps, big, 30)).toEqual({ ok: false, reason: "body_too_long" });
    expect(s.port.shield.calls.execute.length).toBe(n);
    expect(Object.keys((await kept(s.cedar.session)).keys.opportunity)).toHaveLength(1);
  });
});

describe("refused before signing", () => {
  async function refusedWith(s: Awaited<ReturnType<typeof setup>>, reason: string, deps = s.deps) {
    const before = s.port.shield.calls.execute.length;
    expect(await postOpportunity(deps, opportunity(), 30)).toEqual({ ok: false, reason });
    expect(s.port.shield.calls.execute.length).toBe(before);
  }

  it("for a person's account", async () => {
    const s = await setup();
    await refusedWith(s, "not_a_business", { ...s.deps, me: { ...s.deps.me, kind: "person" } });
    expect((await kept(s.cedar.session)).keys.opportunity).toEqual({});
  });

  it("when the account's name is held by another account, or nobody", async () => {
    const s = await setup({ ...NAMES, "cedar-roofing": { address: ADDRESS_C, kind: "business" } });
    await refusedWith(s, "name_not_held");
    s.opp.names.delete("cedar-roofing");
    await refusedWith(s, "name_not_held");
    expect((await kept(s.cedar.session)).keys.opportunity).toEqual({});
  });

  it("when the name is a person's", async () => {
    const s = await setup({ ...NAMES, "cedar-roofing": { address: ADDRESS_B, kind: "person" } });
    await refusedWith(s, "person_name");
  });

  it("at the cap of open opportunities, counting posts still on their way", async () => {
    const s = await setup();
    s.opp.openCap = 2n;
    expect((await postOpportunity(s.deps, opportunity(), 30)).ok).toBe(true);
    s.opp.failNext(ADDRESS_B, { kind: "maybe", detail: "unknown" });
    const second = await postOpportunity(s.deps, opportunity({ title: "Second" }), 30);
    expect(second.ok && second.outcome.kind).toBe("maybe");
    await refusedWith(s, "over_cap");
    const standing = await readStanding(s.deps);
    expect(standing.ok && standing.standing).toMatchObject({ openCap: 2, openOnChain: 1, onTheirWay: 1 });
    // The default cap is 10 when the setting is unset.
    s.opp.openCap = null;
    const back = await readStanding(s.deps);
    expect(back.ok && back.standing.openCap).toBe(10);
  });

  it("when the fee setting is not 0", async () => {
    const s = await setup();
    s.opp.fee = 1n;
    await refusedWith(s, "fee_not_zero");
    s.opp.fee = 0n;
    expect((await postOpportunity(s.deps, opportunity(), 30)).ok).toBe(true);
  });

  it("when the days are out of range, the programs are absent, or the chain cannot be read", async () => {
    const s = await setup();
    for (const days of [0, 31, 1.5]) expect(await postOpportunity(s.deps, opportunity(), days)).toEqual({ ok: false, reason: "bad_days" });
    const { explorer } = scriptedExplorer();
    await refusedWith(s, "not_live", { ...s.deps, chain: { explorer } });
    await readStanding(s.deps);
    const cap = s.opp.asked.find((p) => p.endsWith("/settings/0u8"));
    if (!cap) throw new Error("the cap was not read");
    s.opp.failing.add(cap);
    await refusedWith(s, "chain_unreadable");
    expect((await kept(s.cedar.session)).keys.opportunity).toEqual({});
  });

  it("when Shield is asked through the wallet's real write path while the program is not in the table", async () => {
    const s = await setup();
    const fake = createFakeShield({ connect: ["approve"], execute: [{ value: { transactionId: "at1x" } }] });
    const { explorer } = scriptedExplorer();
    const port = opportunitiesPort((r) => sendWrite({ port: fake, explorer }, r));
    const out = await postOpportunity({ ...s.deps, port }, opportunity(), 30);
    expect(out.ok && out.outcome).toMatchObject({ kind: "not_sent", problem: "refused", detail: "not_in_table" });
    expect(fake.calls.execute).toEqual([]);
    if (!out.ok) return;
    expect((await kept(s.cedar.session)).sends.entries).toMatchObject([{ status: "failed", problem: "refused", mayHaveLanded: false }]);
    expect(await discard(s.deps, out.opportunityId)).toEqual({ ok: true, kept: false });
    const store = await kept(s.cedar.session);
    expect([store.keys.opportunity, store.keys.kemOpportunity, store.opportunities.posted, store.sends.entries]).toEqual([{}, {}, [], []]);
  });

  it("goes with a public fee, its program and function from chain's builder", () => {
    const req = opportunitiesRequest({ program: OPPORTUNITIES_PROGRAM, function: CLOSE_FN, inputs: ["1field", "5u32"] } as never);
    expect(req).toMatchObject({ program: OPPORTUNITIES_PROGRAM, function: CLOSE_FN, fee: "public" });
    // No program or function name is written out in this folder's shipped code.
    for (const f of ["service.ts", "port.ts", "sending.ts", "form.ts"]) {
      const src = readFileSync(join(__dirname, f), "utf8");
      // A function is only ever named by chain's builders: no call is put together here.
      expect(src).not.toMatch(/function:\s*["'`]/);
      expect(src).not.toMatch(/kalux_opportunities_v\d/);
    }
  });
});

describe("a send that fails", () => {
  it("leaves no opportunity, keeps the key, and Try again goes under the same id and key", async () => {
    const s = await setup();
    s.opp.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const out = await postOpportunity(s.deps, opportunity(), 30);
    expect(out.ok && out.outcome).toMatchObject({ kind: "not_sent", problem: "declined" });
    if (!out.ok) return;
    expect(s.opp.opportunities).toEqual([]);
    const after = await kept(s.cedar.session);
    expect(after.sends.entries).toMatchObject([{ opportunityId: out.opportunityId, status: "failed", problem: "declined", mayHaveLanded: false }]);
    const keyBefore = after.keys.opportunity[out.opportunityId];

    s.opp.height += 50;
    const again = await deliver(s.deps, out.opportunityId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    // The second try has its own window, from the height when it was sent.
    expect(validUntilOf(s.port.shield.calls.execute[1]!.inputs)).toBe(s.opp.height + POST_WINDOW_BLOCKS);
    const store = await kept(s.cedar.session);
    expect(store.keys.opportunity[out.opportunityId]).toEqual(keyBefore);
    expect(store.sends.entries).toEqual([]);
    const o = await onChain(s.opp, out.opportunityId);
    expect(Array.from(o!.responseOffer)).toEqual(Array.from(keptOffer(store.keys, out.opportunityId, 0)!));
  });

  it("checks the chain again before Try again, and refuses there when the chain now says no", async () => {
    const s = await setup();
    s.opp.failNext(ADDRESS_B, { kind: "not_sent", problem: "wallet_failed", detail: "x" });
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    s.opp.fee = 5n;
    expect(await deliver(s.deps, out.opportunityId)).toEqual({ ok: false, reason: "fee_not_zero" });
    expect(s.port.shield.calls.execute).toHaveLength(1);
    expect((await kept(s.cedar.session)).sends.entries).toMatchObject([{ status: "failed", problem: "refused", detail: "fee_not_zero" }]);
  });

  it("Give up on one surely not sent takes the key, the line and the entry away together", async () => {
    const s = await setup();
    s.opp.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    expect(await discard(s.deps, out.opportunityId)).toEqual({ ok: true, kept: false });
    const store = await kept(s.cedar.session);
    expect([store.keys.opportunity, store.keys.kemOpportunity, store.opportunities.posted, store.sends.entries]).toEqual([{}, {}, [], []]);
    expect(await deliver(s.deps, out.opportunityId)).toEqual({ ok: false, reason: "no_entry" });
  });

  it("that may have landed: is looked for on chain before anything is sent again, and never sent twice", async () => {
    const s = await setup();
    s.opp.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "timeout" }, lands: true });
    const out = await postOpportunity(s.deps, opportunity(), 30);
    expect(out.ok && out.outcome.kind).toBe("maybe");
    if (!out.ok) return;
    const again = await deliver(s.deps, out.opportunityId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(s.port.shield.calls.execute).toHaveLength(1);
    expect(s.opp.opportunities).toHaveLength(1);
    expect((await kept(s.cedar.session)).sends.entries).toEqual([]);
  });

  it("that may still be on its way: Try again signs nothing until it can say", async () => {
    const s = await setup();
    const id = txId(1);
    s.opp.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "timeout", transactionId: id }, pending: id });
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    expect(await deliver(s.deps, out.opportunityId)).toEqual({ ok: false, reason: "still_pending" });
    expect(s.port.shield.calls.execute).toHaveLength(1);
    expect(s.opp.mine(id)).toBe("accepted");
    const again = await deliver(s.deps, out.opportunityId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(s.port.shield.calls.execute).toHaveLength(1);
  });

  it("Give up on one that may have landed keeps it as given up until the chain is past its last block, then it clears", async () => {
    const s = await setup();
    s.opp.failNext(ADDRESS_B, { kind: "maybe", detail: "timeout" });
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    expect(await discard(s.deps, out.opportunityId)).toEqual({ ok: true, kept: true });
    const store = await kept(s.cedar.session);
    expect(Object.keys(store.keys.opportunity)).toEqual([out.opportunityId]);
    expect(store.sends.entries).toMatchObject([{ status: "given_up", mayHaveLanded: true, landBy: s.opp.height + POST_WINDOW_BLOCKS }]);
    const standing = await readStanding(s.deps);
    expect(standing.ok && standing.standing.onTheirWay).toBe(1);
    expect(await deliver(s.deps, out.opportunityId)).toEqual({ ok: false, reason: "given_up" });

    const early = await clearGivenUp(s.deps, out.opportunityId);
    expect(early).toEqual({ ok: false, reason: "may_still_land", after: s.opp.height + POST_WINDOW_BLOCKS + SETTLED_BLOCKS + 1 });
    s.opp.height += POST_WINDOW_BLOCKS + SETTLED_BLOCKS + 1;
    expect(await clearGivenUp(s.deps, out.opportunityId)).toEqual({ ok: true, result: "cleared" });
    const cleared = await kept(s.cedar.session);
    expect([cleared.keys.opportunity, cleared.opportunities.posted, cleared.sends.entries]).toEqual([{}, [], []]);
    expect(s.port.shield.calls.execute).toHaveLength(1);
  });

  it("left asking when the page went away: settled once it is seen on chain", async () => {
    const s = await setup();
    s.opp.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "gone" }, lands: true });
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    expect(await settle(s.deps)).toEqual({ finished: 1 });
    expect((await kept(s.cedar.session)).sends.entries).toEqual([]);
  });

  it("is not sent by a second tab while the first holds its lock", async () => {
    const s = await setup();
    s.opp.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    const busy = (async () => ({ held: false as const })) as unknown as NonNullable<OpportunityDeps["lock"]>;
    expect(await deliver({ ...s.deps, lock: busy }, out.opportunityId)).toEqual({ ok: false, reason: "in_progress" });
    expect(await discard({ ...s.deps, lock: busy }, out.opportunityId)).toEqual({ ok: false, reason: "in_progress" });
    expect(s.port.shield.calls.execute).toHaveLength(1);
  });
});

describe("editing an opportunity", () => {
  it("changes its words, facts and days and keeps the same response key, with the field as posted", async () => {
    const s = await setup();
    const out = await postOpportunity(s.deps, opportunity(), 10);
    if (!out.ok) throw new Error(out.reason);
    const before = s.opp.opportunities[0]!;
    const [keyBefore, kemBefore] = [before.responseKey, before.kem];

    s.opp.height += 100;
    const edited = await editOpportunity(s.deps, out.opportunityId, opportunity({ title: "Tear-offs, three houses", valueMax: 700000, fieldOfWork: "none" }), 20);
    expect(edited.ok && edited.outcome).toEqual({ kind: "on_chain" });
    const asked = s.port.shield.calls.execute[1]!;
    expect(asked.function).toBe(UPDATE_FN);
    expect(checkInputs(functionSpec(OPPORTUNITIES_PROGRAM, UPDATE_FN)!, asked.inputs)).toEqual({ ok: true });
    expect(validUntilOf(asked.inputs)).toBe(s.opp.height + POST_WINDOW_BLOCKS);

    const o = await onChain(s.opp, out.opportunityId);
    expect(o!.expiresAt).toBe(s.opp.height + 20 * OPPORTUNITY_BLOCKS_PER_DAY);
    expect([s.opp.opportunities[0]!.responseKey, s.opp.opportunities[0]!.kem]).toEqual([keyBefore, kemBefore]);
    expect(o!.fieldOfWork).toBe(before.field);
    const store = await kept(s.cedar.session);
    expect(store.opportunities.posted).toMatchObject([{ opportunityId: out.opportunityId, title: "Tear-offs, three houses" }]);
    expect(keyCount(store.keys, out.opportunityId)).toBe(1);
  });

  it("with a new key: keeps every old key, sends the new one, and refuses a 17th before anything is made", async () => {
    const s = await setup();
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    const first = (await kept(s.cedar.session)).keys.opportunity[out.opportunityId]![0];

    const edited = await editOpportunity(s.deps, out.opportunityId, opportunity({ title: "New key" }), 30, { newKey: true });
    expect(edited.ok && edited.outcome).toEqual({ kind: "on_chain" });
    let store = await kept(s.cedar.session);
    expect(keyCount(store.keys, out.opportunityId)).toBe(2);
    expect(store.keys.opportunity[out.opportunityId]![0]).toEqual(first);
    const o = await onChain(s.opp, out.opportunityId);
    expect(Array.from(o!.responseOffer)).toEqual(Array.from(keptOffer(store.keys, out.opportunityId, 1)!));
    expect(Array.from(o!.responseOffer)).not.toEqual(Array.from(keptOffer(store.keys, out.opportunityId, 0)!));

    // An edit without a new key now finds and sends the second.
    s.opp.height += 1;
    const same = await editOpportunity(s.deps, out.opportunityId, opportunity({ title: "Same key" }), 30);
    expect(same.ok && same.outcome).toEqual({ kind: "on_chain" });
    expect(keyCount((await kept(s.cedar.session)).keys, out.opportunityId)).toBe(2);

    // Up to 16 kept; the 17th is refused before Shield is asked, and nothing is added.
    for (let i = 2; i < MAX_RESPONSE_KEYS; i++) {
      s.opp.height += 1;
      const r = await editOpportunity(s.deps, out.opportunityId, opportunity({ title: `Key ${i + 1}` }), 30, { newKey: true });
      expect(r.ok && r.outcome).toEqual({ kind: "on_chain" });
    }
    store = await kept(s.cedar.session);
    expect(keyCount(store.keys, out.opportunityId)).toBe(MAX_RESPONSE_KEYS);
    const n = s.port.shield.calls.execute.length;
    expect(await editOpportunity(s.deps, out.opportunityId, opportunity({ title: "One too many" }), 30, { newKey: true })).toEqual({ ok: false, reason: "too_many_keys" });
    expect(s.port.shield.calls.execute.length).toBe(n);
    expect(keyCount((await kept(s.cedar.session)).keys, out.opportunityId)).toBe(MAX_RESPONSE_KEYS);
    // Without a new key the edit still goes, under the 16th.
    s.opp.height += 1;
    const last = await editOpportunity(s.deps, out.opportunityId, opportunity({ title: "Still editable" }), 30);
    expect(last.ok && last.outcome).toEqual({ kind: "on_chain" });
  });

  it("a new key from an edit that is given up stays kept, and the opportunity keeps its old key", async () => {
    const s = await setup();
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    s.opp.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const failed = await editOpportunity(s.deps, out.opportunityId, opportunity({ title: "New" }), 30, { newKey: true });
    expect(failed.ok && failed.outcome.kind).toBe("not_sent");
    expect(await editOpportunity(s.deps, out.opportunityId, opportunity({ title: "Newer" }), 30)).toEqual({ ok: false, reason: "pending" });
    expect(await closeOpportunity(s.deps, out.opportunityId)).toEqual({ ok: false, reason: "pending" });
    expect(await discard(s.deps, out.opportunityId)).toEqual({ ok: true, kept: false });
    const store = await kept(s.cedar.session);
    expect(keyCount(store.keys, out.opportunityId)).toBe(2);
    const o = await onChain(s.opp, out.opportunityId);
    expect(Array.from(o!.responseOffer)).toEqual(Array.from(keptOffer(store.keys, out.opportunityId, 0)!));
  });

  it("is refused before signing: another device without the key, someone else's, expired, not open, the name passed on", async () => {
    const s = await setup();
    const out = await postOpportunity(s.deps, opportunity(), 1);
    if (!out.ok) throw new Error(out.reason);
    const n = s.port.shield.calls.execute.length;
    const other = await party(s.letters, ADDRESS_B, "cedar-roofing", "business", s.opp.lookup, memoryVault());
    expect(await editOpportunity({ ...s.deps, session: other.session }, out.opportunityId, opportunity(), 5)).toEqual({ ok: false, reason: "no_key" });
    expect(await editOpportunity({ ...s.deps, me: { ...s.deps.me, address: ADDRESS_C } }, out.opportunityId, opportunity(), 5)).toEqual({ ok: false, reason: "no_opportunity" });
    expect(await editOpportunity({ ...s.deps, me: { ...s.deps.me, kind: "person" } }, out.opportunityId, opportunity(), 5)).toEqual({ ok: false, reason: "not_a_business" });

    s.opp.names.set("cedar-roofing", { address: ADDRESS_C, kind: "business" });
    expect(await editOpportunity(s.deps, out.opportunityId, opportunity(), 5)).toEqual({ ok: false, reason: "name_not_held" });
    s.opp.names.set("cedar-roofing", { address: ADDRESS_B, kind: "business" });

    s.opp.height += OPPORTUNITY_BLOCKS_PER_DAY * 2;
    expect(await editOpportunity(s.deps, out.opportunityId, opportunity(), 5)).toEqual({ ok: false, reason: "expired" });
    expect(s.port.shield.calls.execute.length).toBe(n);
    expect((await closeOpportunity(s.deps, out.opportunityId)).ok).toBe(true);
    expect(await editOpportunity(s.deps, out.opportunityId, opportunity(), 5)).toEqual({ ok: false, reason: "not_open" });
  });

  it("that failed is tried again with the same key it was kept with", async () => {
    const s = await setup();
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    s.opp.failNext(ADDRESS_B, { kind: "not_sent", problem: "wallet_failed", detail: "x" });
    const failed = await editOpportunity(s.deps, out.opportunityId, opportunity({ title: "Edited" }), 30, { newKey: true });
    expect(failed.ok && failed.outcome.kind).toBe("not_sent");
    const again = await deliver(s.deps, out.opportunityId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    const store = await kept(s.cedar.session);
    expect(keyCount(store.keys, out.opportunityId)).toBe(2);
    const o = await onChain(s.opp, out.opportunityId);
    expect(Array.from(o!.responseOffer)).toEqual(Array.from(keptOffer(store.keys, out.opportunityId, 1)!));
    expect(store.opportunities.posted[0]!.title).toBe("Edited");
  });
});

describe("closing an opportunity", () => {
  it("is permanent, frees a place under the cap, and the keys and line stay", async () => {
    const s = await setup();
    s.opp.openCap = 1n;
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    expect(await postOpportunity(s.deps, opportunity({ title: "Another" }), 30)).toEqual({ ok: false, reason: "over_cap" });
    const closed = await closeOpportunity(s.deps, out.opportunityId);
    expect(closed.ok && closed.outcome).toEqual({ kind: "on_chain" });
    const asked = s.port.shield.calls.execute.at(-1)!;
    expect(asked.function).toBe(CLOSE_FN);
    expect(checkInputs(functionSpec(OPPORTUNITIES_PROGRAM, CLOSE_FN)!, asked.inputs)).toEqual({ ok: true });
    expect(validUntilOf(asked.inputs)).toBe(s.opp.height + POST_WINDOW_BLOCKS);
    const o = await onChain(s.opp, out.opportunityId);
    expect([o!.stored, o!.status]).toEqual(["closed", "closed"]);
    expect(await closeOpportunity(s.deps, out.opportunityId)).toEqual({ ok: false, reason: "not_open" });
    const store = await kept(s.cedar.session);
    expect(keyCount(store.keys, out.opportunityId)).toBe(1);
    expect(store.opportunities.posted).toHaveLength(1);
    expect((await postOpportunity(s.deps, opportunity({ title: "Another" }), 30)).ok).toBe(true);
  });

  it("is refused for an opportunity the admin removed", async () => {
    const s = await setup();
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    s.opp.remove(ADDRESS_B, s.opp.opportunities[0]!.id);
    expect(await closeOpportunity(s.deps, out.opportunityId)).toEqual({ ok: false, reason: "removed" });
    expect(await editOpportunity(s.deps, out.opportunityId, opportunity(), 5)).toEqual({ ok: false, reason: "removed" });
  });

  it("that may have landed is given up as never-sent once the chain shows it closed", async () => {
    const s = await setup();
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    s.opp.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "timeout" }, lands: true });
    const closed = await closeOpportunity(s.deps, out.opportunityId);
    expect(closed.ok && closed.outcome.kind).toBe("maybe");
    expect(await discard(s.deps, out.opportunityId)).toEqual({ ok: true, kept: false });
    expect((await kept(s.cedar.session)).sends.entries).toEqual([]);
    expect((await onChain(s.opp, out.opportunityId))!.stored).toBe("closed");
  });
});

describe("a change Shield may have sent is not given up while it may still land", () => {
  it("an edit given up while it may land is refused, so it cannot land later over a newer edit", async () => {
    const s = await setup();
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    const id = txId(901);
    s.opp.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "timeout", transactionId: id }, pending: id });
    const first = await editOpportunity(s.deps, out.opportunityId, opportunity({ title: "Old edit given up" }), 30);
    expect(first.ok && first.outcome.kind).toBe("maybe");
    const landBy = (await kept(s.cedar.session)).sends.entries[0]!.landBy!;
    expect(await discard(s.deps, out.opportunityId)).toEqual({ ok: false, reason: "may_still_land", after: landBy + SETTLED_BLOCKS + 1 });
    expect((await kept(s.cedar.session)).sends.entries).toMatchObject([{ action: "update", status: "failed", mayHaveLanded: true }]);
    // A newer edit waits for it: nothing can land in between.
    expect(await editOpportunity(s.deps, out.opportunityId, opportunity({ title: "Newer edit" }), 30)).toEqual({ ok: false, reason: "pending" });
    expect(s.opp.mine(id)).toBe("accepted");
    const found = await deliver(s.deps, out.opportunityId);
    expect(found.ok && found.outcome).toEqual({ kind: "on_chain" });
    s.opp.height += 1;
    const newer = await editOpportunity(s.deps, out.opportunityId, opportunity({ title: "Newer edit" }), 30);
    expect(newer.ok && newer.outcome).toEqual({ kind: "on_chain" });
    const o = await onChain(s.opp, out.opportunityId);
    const read = await (await import("./service")).opportunityOf(o!);
    expect(read!.title).toBe("Newer edit");
  });

  it("a close given up while it may land is refused, and the close that lands is finished, not lost", async () => {
    const s = await setup();
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    const id = txId(902);
    s.opp.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "timeout", transactionId: id }, pending: id });
    const closed = await closeOpportunity(s.deps, out.opportunityId);
    expect(closed.ok && closed.outcome.kind).toBe("maybe");
    const r = await discard(s.deps, out.opportunityId);
    expect(r.ok === false && r.reason).toBe("may_still_land");
    expect((await kept(s.cedar.session)).sends.entries).toMatchObject([{ action: "close", mayHaveLanded: true }]);
    expect(s.opp.mine(id)).toBe("accepted");
    expect((await onChain(s.opp, out.opportunityId))!.stored).toBe("closed");
    // Now the chain shows it: Give up finishes it, and says nothing was kept as given up.
    expect(await discard(s.deps, out.opportunityId)).toEqual({ ok: true, kept: false });
    expect((await kept(s.cedar.session)).sends.entries).toEqual([]);
  });

  it("is given up once the chain is past its last block and it is not there; refused while the chain cannot be read", async () => {
    const s = await setup();
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    const id = txId(903);
    s.opp.failNext(ADDRESS_B, { outcome: { kind: "maybe", detail: "timeout", transactionId: id }, pending: id });
    await editOpportunity(s.deps, out.opportunityId, opportunity({ title: "Never mined" }), 30, { newKey: true });
    s.opp.failing.add("block/height/latest");
    expect(await discard(s.deps, out.opportunityId)).toEqual({ ok: false, reason: "chain_unreadable" });
    s.opp.failing.clear();
    s.opp.height += POST_WINDOW_BLOCKS + SETTLED_BLOCKS + 1;
    expect(await discard(s.deps, out.opportunityId)).toEqual({ ok: true, kept: false });
    const store = await kept(s.cedar.session);
    expect(store.sends.entries).toEqual([]);
    // The key the edit made stays kept, with the first.
    expect(keyCount(store.keys, out.opportunityId)).toBe(2);
  });
});

describe("a post kept and then refused before Shield is asked", () => {
  it("comes back as its kept entry, so the form does not post a second one", async () => {
    const s = await setup();
    s.opp.failing.add("block/height/latest");
    const out = await postOpportunity(s.deps, opportunity(), 30);
    expect(out.ok && out.outcome).toEqual({ kind: "not_sent", problem: "refused", detail: "chain_unreadable" });
    if (!out.ok) return;
    expect(out.entry).toMatchObject({ opportunityId: out.opportunityId, status: "failed", problem: "refused", detail: "chain_unreadable", mayHaveLanded: false });
    expect(fromDone(out)).toEqual({ ok: false, reason: "refused", shown: true });
    expect(s.port.shield.calls.execute).toHaveLength(0);
    let store = await kept(s.cedar.session);
    expect(Object.keys(store.keys.opportunity)).toEqual([out.opportunityId]);
    // Try again sends the same id and key, once.
    s.opp.failing.clear();
    const again = await deliver(s.deps, out.opportunityId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(s.opp.opportunities).toHaveLength(1);
    expect(s.port.shield.calls.execute).toHaveLength(1);
    store = await kept(s.cedar.session);
    expect(store.sends.entries).toEqual([]);
    expect(Object.keys(store.keys.opportunity)).toEqual([out.opportunityId]);
  });

  it("the same for an edit and a close: each stays kept, shown, and not refused as the form's", async () => {
    const s = await setup();
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    // The opportunity reads (edit and close read the height for it); the height read after the entry is kept fails.
    const explorer = s.opp.chain.explorer;
    const latestHeight: typeof explorer.latestHeight = async (opts) =>
      (await kept(s.cedar.session)).sends.entries.some((e) => e.status === "waiting") ? { ok: false, reason: "unreachable" } as never : explorer.latestHeight(opts);
    const deps = { ...s.deps, chain: { ...s.opp.chain, explorer: { ...explorer, latestHeight } } };
    const edited = await editOpportunity(deps, out.opportunityId, opportunity({ title: "Edited" }), 30);
    expect(edited.ok && edited.outcome).toMatchObject({ kind: "not_sent", detail: "chain_unreadable" });
    expect(await editOpportunity(deps, out.opportunityId, opportunity({ title: "Edited" }), 30)).toEqual({ ok: false, reason: "pending" });
    expect(await discard(deps, out.opportunityId)).toEqual({ ok: true, kept: false });
    const closed = await closeOpportunity(deps, out.opportunityId);
    expect(closed.ok && closed.outcome).toMatchObject({ kind: "not_sent", detail: "chain_unreadable" });
    expect((await kept(s.cedar.session)).sends.entries).toMatchObject([{ action: "close", status: "failed", problem: "refused" }]);
    expect(s.port.shield.calls.execute).toHaveLength(1);
  });
});

describe("a transaction id that does not read as one", () => {
  it("is not kept, so the kept sends still read and the next change goes", async () => {
    const s = await setup();
    s.opp.failNext(ADDRESS_B, { kind: "maybe", detail: "timeout", transactionId: "not an id" });
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    const store = await kept(s.cedar.session);
    expect(store.sends.entries).toMatchObject([{ status: "failed", mayHaveLanded: true, txIds: [], lastTry: { transactionId: null } }]);
    expect(await discard(s.deps, out.opportunityId)).toEqual({ ok: true, kept: true });
    expect((await postOpportunity(s.deps, opportunity({ title: "Next" }), 30)).ok).toBe(true);
  });
});

describe("editing from a device that keeps none of the opportunity's keys", () => {
  it("goes with a new key made and kept on that device, and is refused without one", async () => {
    const s = await setup();
    const out = await postOpportunity(s.deps, opportunity(), 30);
    if (!out.ok) throw new Error(out.reason);
    const other = await party(s.letters, ADDRESS_B, "cedar-roofing", "business", s.opp.lookup, memoryVault());
    const there = { ...s.deps, session: other.session };
    expect(await editOpportunity(there, out.opportunityId, opportunity({ title: "From the other device" }), 30)).toEqual({ ok: false, reason: "no_key" });
    const edited = await editOpportunity(there, out.opportunityId, opportunity({ title: "From the other device" }), 30, { newKey: true });
    expect(edited.ok && edited.outcome).toEqual({ kind: "on_chain" });
    const store = await kept(other.session);
    expect(keyCount(store.keys, out.opportunityId)).toBe(1);
    const o = await onChain(s.opp, out.opportunityId);
    expect(Array.from(o!.responseOffer)).toEqual(Array.from(keptOffer(store.keys, out.opportunityId, 0)!));
  });
});

describe("lock and reopen", () => {
  it("keeps the keys, the lines and a failed send, and the send goes from the reopened vault", async () => {
    const s = await setup();
    const first = await postOpportunity(s.deps, opportunity(), 30);
    if (!first.ok) throw new Error(first.reason);
    s.opp.failNext(ADDRESS_B, { kind: "not_sent", problem: "declined", detail: "declined" });
    const second = await postOpportunity(s.deps, opportunity({ title: "Second" }), 30);
    if (!second.ok) throw new Error(second.reason);
    const before = await kept(s.cedar.session);

    const back = await unlockAccount(s.cedar.ctx, { username: s.cedar.username, role: "business", passphrase: PASSPHRASE });
    if (!back.ok) throw new Error(back.reason);
    const after = await kept(back.session);
    expect(after.keys.opportunity).toEqual(before.keys.opportunity);
    expect(after.keys.kemOpportunity).toEqual(before.keys.kemOpportunity);
    expect(after.opportunities).toEqual(before.opportunities);
    expect(after.sends).toEqual(before.sends);

    const again = await deliver({ ...s.deps, session: back.session }, second.opportunityId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(s.opp.opportunities).toHaveLength(2);
  });
});

describe("what is kept and typed", () => {
  it("reads the kept sends back strictly", () => {
    expect(parseSends(undefined)).toEqual({ v: 1, entries: [] });
    for (const bad of [null, [], { v: 2, entries: [] }, { v: 1, entries: [{}] }, { v: 1, entries: [], extra: 1 }]) expect(parseSends(bad)).toBeNull();
    expect(opportunityBack({ ...opportunity(), title: "  spaced  " })).toBeNull();
    expect(opportunityBack(opportunity())).toEqual(opportunity());
    const notShown = opportunity({ valueType: "not-shown", currency: undefined, valueMin: undefined, valueMax: undefined });
    expect(opportunityBack(notShown)).toEqual(notShown);
  });

  it("checks the form through core and gives it back for an edit", () => {
    expect(checkForm(EMPTY_FORM).ok).toBe(false);
    const form = { ...EMPTY_FORM, title: "Supplies wanted", area: "Bend, Oregon", description: "Cedar shakes, about forty squares.", fieldOfWork: "none", kind: "supply", direction: "seeking", place: "either", days: "14" };
    const c = checkForm(form);
    expect(c.ok && c.days).toBe(14);
    if (!c.ok) return;
    expect(c.opportunity.value.type).toBe("not-shown");
    expect(checkForm(formOf(c.opportunity, 14))).toEqual(c);
    const shown = checkForm({ ...form, valueType: "whole-job", valueMin: "", valueMax: "$1,200" });
    expect(shown.ok && shown.opportunity.value).toMatchObject({ type: "whole-job", currency: "usd", min: 0, max: 120000 });
    const bad = checkForm({ ...form, valueType: "hourly", valueMax: "lots", days: "31" });
    expect(!bad.ok && Object.keys(bad.problems).sort()).toEqual(["days", "valueMax"]);
  });
});
