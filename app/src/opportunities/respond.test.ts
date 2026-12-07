// Responding to an opportunity, over the fake opportunities program (chain's readers over a scripted
// explorer) and the fake letters chain: a response lands as one signed hello the poster opens with
// the key it kept; every refusal is made before anything is sealed or sent, and leaves the vault as
// it was; Try again sends the same sealed bytes after reading the opportunity again; Give up frees a
// response that surely was not sent and keeps one that may have landed; lock and reopen keeps it all.

import { describe, expect, it } from "vitest";
import {
  LETTERS_PROGRAM,
  NAMES_PROGRAM,
  NETWORKS,
  OPPORTUNITIES_PROGRAM,
  type ChainContext,
  HELLO_BYTES,
  buildProgramTable,
  createExplorer,
  decodeLetterRecord,
  helloInputs,
  readOpportunity,
} from "@kalux/chain";
import { type LocalId, type Opportunity, type OpportunityId, opportunityIdBytes, opportunityIdFrom, validateOpportunity } from "@kalux/core";
import { fromBase64Url, importKeyPair, opportunityLookupId, openResponse, toBase64Url } from "@kalux/crypto";
import { unlockAccount } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE } from "../account/test_support";
import { party } from "../apply/test_support";
import { ADDRESS_C, fakeChain, randomBytes } from "../messages/test_support";
import type { HoldLock } from "../locks/hold";
import { HIDE_LIST, type HideList } from "./hide_list";
import { type OpportunityDeps, chainId, closeOpportunity, loadOpportunityData, postOpportunity } from "./service";
import {
  type OpportunityToRespond,
  type PrivateFeeAbility,
  type RespondDeps,
  type ResponseInput,
  deliverResponse,
  draftResponse,
  giveUpResponse,
  largestParcel,
  loadResponding,
  respond,
  respondLive,
  toRespond,
} from "./respond";
import { EMPTY_RESPONDING, RESPONDING_COLLECTION, parseResponding } from "./responding";
import { TEST_TABLE, fakeOpportunities } from "./test_support";

const NAMES = {
  "ana-k": { address: ADDRESS_A, kind: "person" },
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
  "pine-builders": { address: ADDRESS_C, kind: "business" },
} as const;

/** The names, opportunities and letters programs, made up: nothing here is ever signed. */
const TABLE = buildProgramTable("testnet", {
  [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [OPPORTUNITIES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [LETTERS_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
});

function opportunity(over: Record<string, unknown> = {}): Opportunity {
  const checked = validateOpportunity({
    title: "Cedar shake tear-offs to subcontract",
    area: "Bend, Oregon",
    description: "Three houses this spring.",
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

async function setup() {
  const opp = fakeOpportunities(NAMES);
  const letters = fakeChain();
  const chain: ChainContext = { explorer: opp.chain.explorer, table: TABLE };
  const cedar = await party(letters, ADDRESS_B, "cedar-roofing", "business", opp.lookup);
  const pine = await party(letters, ADDRESS_C, "pine-builders", "business", opp.lookup);
  const ana = await party(letters, ADDRESS_A, "ana-k", "person", opp.lookup);
  const posterDeps: OpportunityDeps = { session: cedar.session, me: cedar.deps.me, chain: opp.chain, port: opp.port(ADDRESS_B), lookup: opp.lookup, now: cedar.deps.now, random: cedar.deps.random };
  const posted = await postOpportunity(posterDeps, opportunity(), 21);
  if (!posted.ok) throw new Error(posted.reason);
  const id = posted.opportunityId;
  let fee: PrivateFeeAbility = "unknown";
  const depsOf = (p: typeof pine, over: Partial<RespondDeps> = {}): RespondDeps => ({
    session: p.session,
    me: p.deps.me,
    chain,
    letters: letters.port(p.deps.me.address),
    now: p.deps.now,
    random: randomBytes,
    privateFee: async () => fee,
    ...over,
  });
  const shown = async (poster = ADDRESS_B, oid: OpportunityId = id, hide: HideList = HIDE_LIST): Promise<OpportunityToRespond> => {
    const r = await readOpportunity(chain, poster, chainId(oid));
    if (!r.ok || !r.value) throw new Error("not on chain");
    return toRespond(r.value, oid, "Cedar shake tear-offs to subcontract", hide);
  };
  return {
    opp,
    letters,
    chain,
    cedar,
    pine,
    ana,
    posterDeps,
    id,
    deps: depsOf(pine),
    depsOf,
    shown,
    setFee: (f: PrivateFeeAbility) => {
      fee = f;
    },
  };
}

function freshId(): OpportunityId {
  for (;;) {
    const id = opportunityIdFrom(randomBytes(31));
    if (id.ok) return id.value;
  }
}

type Setup = Awaited<ReturnType<typeof setup>>;

const NOTE: ResponseInput = { note: "We run two crews in Bend and can take all three houses in May.", listing: null };

async function vaultOf(session: RespondDeps["session"]) {
  const r = await loadResponding(session);
  if (!r.ok) throw new Error(r.reason);
  return r.store;
}

/** The hellos delivered to the poster, decoded. */
function hellosTo(s: Setup, owner = ADDRESS_B) {
  return s.letters.log
    .filter((r) => r.owner === owner)
    .map((r) => decodeLetterRecord(r.text))
    .flatMap((d) => (d.ok && d.value.kind === "signed_hello" ? [d.value] : []));
}

/** The poster's kept response keys for `id`, as crypto's openResponse takes them. */
async function posterKeys(s: Setup, id: OpportunityId) {
  const r = await loadOpportunityData(s.cedar.session);
  if (!r.ok) throw new Error(r.reason);
  const pairs = r.store.keys.opportunity[id] ?? [];
  const seeds = r.store.keys.kemOpportunity[id] ?? [];
  return Promise.all(
    pairs.map(async (p, i) => {
      const pair = await importKeyPair({ publicKey: fromBase64Url(p.publicKey)!, scalar: fromBase64Url(p.scalar)! });
      if (!pair.ok) throw new Error("key");
      return { opportunityId: opportunityIdBytes(id), pair: pair.value, kemSeed: fromBase64Url(seeds[i]!)! };
    }),
  );
}

describe("responding to an opportunity", () => {
  it("lands as one signed hello under the poster's lookup id, which the poster opens with the key it kept", async () => {
    const s = await setup();
    const stages: string[] = [];
    const out = await respond(s.deps, await s.shown(), NOTE, (st) => stages.push(st));
    expect(out.ok && out.outcome).toEqual({ kind: "on_chain" });
    expect(stages).toEqual(["checking", "asking", "sent"]);

    const hellos = hellosTo(s);
    expect(hellos).toHaveLength(1);
    const hello = hellos[0]!;
    expect(hello.from).toBe(ADDRESS_C);
    expect(toBase64Url(hello.lookupId)).toBe(toBase64Url(opportunityLookupId(ADDRESS_B)));
    expect(hello.bytes.length).toBeLessThanOrEqual(HELLO_BYTES);

    const opened = await openResponse({ poster: ADDRESS_B, keys: await posterKeys(s, s.id), parcel: hello.bytes });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const words = opened.value.response as { kind: string; body: Record<string, unknown> };
    expect(words.kind).toBe("opportunity_response");
    expect(words.body).toEqual({ poster: ADDRESS_B, opportunityId: s.id, name: "pine-builders", note: NOTE.note, listing: null });

    // The responder keeps core's record, the marker, the pair key both sides now share, and the words sent.
    const kept = await vaultOf(s.pine.session);
    expect(kept.opportunities.responded).toHaveLength(1);
    expect(kept.opportunities.responded[0]).toMatchObject({ poster: ADDRESS_B, opportunityId: s.id });
    expect(kept.opportunities.markers).toHaveLength(1);
    expect(kept.responding.entries).toEqual([]);
    expect(kept.responding.landed).toHaveLength(1);
    const landed = kept.responding.landed[0]!;
    expect(landed.conversationId).toBe(kept.opportunities.responded[0]!.conversationId);
    expect(kept.keys.pairs[landed.conversationId]).toBe(toBase64Url(opened.value.pairKey));
    expect(landed.message.body.note).toBe(NOTE.note);
  });

  it("says before anything is sealed what it would carry: one hello, never more than a hello holds", async () => {
    const s = await setup();
    const o = await s.shown();
    const d = draftResponse(s.deps.me, o, NOTE);
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    expect(d.draft.calls).toBe(1);
    expect(d.draft.body).toEqual({ poster: ADDRESS_B, opportunityId: s.id, name: "pine-builders", note: NOTE.note, listing: null });
    // The longest note core takes, of the characters JSON writes longest, still fits one hello record.
    for (const ch of ['"', "\\", "\u{1F600}", "a"]) {
      const note = ch.repeat(Math.floor(2000 / new TextEncoder().encode(ch).length));
      const big = draftResponse(s.deps.me, o, { note, listing: "18446744073709551615" });
      expect(big.ok, ch).toBe(true);
      if (big.ok) expect(big.draft.largest).toBeLessThanOrEqual(HELLO_BYTES);
    }
    expect(s.letters.log).toHaveLength(0);
  });

  it("seals the largest parcel no bigger than it said", async () => {
    const s = await setup();
    const note = '"'.repeat(2000);
    const out = await respond(s.deps, await s.shown(), { note, listing: null });
    expect(out.ok).toBe(true);
    const hello = hellosTo(s)[0]!;
    const kept = await vaultOf(s.pine.session);
    expect(hello.bytes.length).toBeLessThanOrEqual(largestParcel(kept.responding.landed[0]!.message));
  });
});

describe("refused before anything is sealed or sent", () => {
  async function refusedWith(s: Setup, deps: RespondDeps, o: OpportunityToRespond, reason: string, input = NOTE) {
    const before = await vaultOf(deps.session);
    const out = await respond(deps, o, input);
    expect(out).toEqual({ ok: false, reason });
    expect(hellosTo(s)).toHaveLength(0);
    const after = await vaultOf(deps.session);
    expect(after.responding).toEqual(before.responding);
    expect(after.opportunities.markers).toEqual(before.opportunities.markers);
    expect(after.keys.pairs).toEqual(before.keys.pairs);
  }

  it("from a person's account", async () => {
    const s = await setup();
    await refusedWith(s, s.depsOf(s.ana), await s.shown(), "not_a_business");
  });

  it("to the account's own opportunity", async () => {
    const s = await setup();
    await refusedWith(s, s.depsOf(s.cedar), await s.shown(), "own_opportunity");
  });

  it("to one closed since the page read it", async () => {
    const s = await setup();
    const o = await s.shown();
    const closed = await closeOpportunity(s.posterDeps, s.id);
    expect(closed.ok).toBe(true);
    await refusedWith(s, s.deps, o, "closed");
    await refusedWith(s, s.deps, await s.shown(), "closed");
  });

  it("to one past its end", async () => {
    const s = await setup();
    const o = await s.shown();
    s.opp.height = s.opp.stored(ADDRESS_B, `${chainId(s.id)}field`)!.expiresAt;
    await refusedWith(s, s.deps, o, "expired");
  });

  it("to one the administrator removed", async () => {
    const s = await setup();
    const o = await s.shown();
    s.opp.remove(ADDRESS_B, `${chainId(s.id)}field`);
    await refusedWith(s, s.deps, o, "removed");
  });

  it("to one this app's hide list names, by its key or by its business name", async () => {
    const s = await setup();
    const o = await s.shown();
    const byKey: HideList = { v: 1, opportunities: [{ poster: ADDRESS_B, id: s.id, why: "Test" }], names: [] };
    const byName: HideList = { v: 1, opportunities: [], names: [{ name: "cedar-roofing", why: "Test" }] };
    await refusedWith(s, s.depsOf(s.pine, { hide: byKey }), o, "removed");
    await refusedWith(s, s.depsOf(s.pine, { hide: byName }), o, "removed");
    expect((await s.shown(ADDRESS_B, s.id, byName)).status).toBe("removed");
  });

  it("to one whose business name its poster no longer holds", async () => {
    const s = await setup();
    const o = await s.shown();
    s.opp.names.set("cedar-roofing", { address: ADDRESS_A, kind: "business" });
    await refusedWith(s, s.deps, o, "name_not_held");
  });

  it("to one the chain does not hold", async () => {
    const s = await setup();
    const o = { ...(await s.shown()), opportunityId: freshId() };
    await refusedWith(s, s.deps, o, "no_opportunity");
  });

  it("when the opportunity cannot be read just before sealing", async () => {
    const s = await setup();
    const o = await s.shown();
    for (const p of s.opp.asked) if (p.includes("/mapping/opportunities/")) s.opp.failing.add(p);
    await refusedWith(s, s.deps, o, "opportunity_unchecked");
  });

  it("when the wallet says it cannot pay a private fee: never a public one instead", async () => {
    const s = await setup();
    s.setFee("unavailable");
    await refusedWith(s, s.deps, await s.shown(), "no_private_fee");
  });

  it("while the letters program is not in the table", async () => {
    const s = await setup();
    const deps = s.depsOf(s.pine, { chain: { explorer: s.opp.chain.explorer, table: TEST_TABLE } });
    expect(respondLive(deps.chain)).toBe(false);
    expect(respondLive(s.chain)).toBe(true);
    await refusedWith(s, deps, await s.shown(), "not_live");
  });

  it("to a response key this app cannot seal to yet", async () => {
    const s = await setup();
    await refusedWith(s, s.deps, { ...(await s.shown()), responseAlg: 2 }, "response_key_not_supported");
  });

  it("with a note core does not take", async () => {
    const s = await setup();
    const o = await s.shown();
    await refusedWith(s, s.deps, o, "too_long", { note: "a".repeat(2001), listing: null });
    await refusedWith(s, s.deps, o, "bad_note", { note: "Fine", listing: "not a listing id" });
  });

  it("responding twice, whether the first landed or is still on its way", async () => {
    const s = await setup();
    const o = await s.shown();
    const first = await respond(s.deps, o, NOTE);
    expect(first.ok && first.outcome.kind).toBe("on_chain");
    expect(await respond(s.deps, o, NOTE)).toEqual({ ok: false, reason: "already_responded" });
    expect(hellosTo(s)).toHaveLength(1);

    const t = await setup();
    t.letters.failNext(ADDRESS_C, { kind: "not_sent", problem: "declined", detail: "declined" });
    const failed = await respond(t.deps, await t.shown(), NOTE);
    expect(failed.ok && failed.outcome.kind).toBe("not_sent");
    expect(await respond(t.deps, await t.shown(), NOTE)).toEqual({ ok: false, reason: "already_responded" });
    expect(hellosTo(t)).toHaveLength(0);
  });
});

describe("what is kept before Shield is asked", () => {
  it("the sealed response, its marker and the pair key, all in the vault, before the letters port is called", async () => {
    const s = await setup();
    let seen: Awaited<ReturnType<typeof vaultOf>> | null = null;
    const deps = s.depsOf(s.pine, {
      letters: {
        ...s.letters.port(ADDRESS_C),
        async send() {
          seen = await vaultOf(s.pine.session);
          return { kind: "not_sent", problem: "declined", detail: "declined" };
        },
      },
    });
    await respond(deps, await s.shown(), NOTE);
    expect(seen).not.toBeNull();
    const v = seen as unknown as Awaited<ReturnType<typeof vaultOf>>;
    expect(v.responding.entries).toHaveLength(1);
    const e = v.responding.entries[0]!;
    expect(e.status).toBe("asking");
    expect(v.opportunities.markers).toHaveLength(1);
    expect(v.keys.markerSecret).not.toBeNull();
    expect(v.keys.pairs[e.conversationId]).toBeTruthy();
    expect(e.message.body.note).toBe(NOTE.note);
    expect(e.lookupId).toBe(toBase64Url(opportunityLookupId(ADDRESS_B)));
  });
});

describe("Try again and Give up", () => {
  async function failedOnce(s: Setup, outcome: Parameters<Setup["letters"]["failNext"]>[1]): Promise<LocalId> {
    s.letters.failNext(ADDRESS_C, outcome);
    const out = await respond(s.deps, await s.shown(), NOTE);
    if (!out.ok || !out.entry) throw new Error("expected a failed entry");
    return out.entry.conversationId;
  }

  it("Try again sends the same sealed bytes, once", async () => {
    const s = await setup();
    const id = await failedOnce(s, { kind: "not_sent", problem: "declined", detail: "declined" });
    const sealed = (await vaultOf(s.pine.session)).responding.entries[0]!.sealed;
    const again = await deliverResponse(s.deps, id);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    const hellos = hellosTo(s);
    expect(hellos).toHaveLength(1);
    expect(toBase64Url(hellos[0]!.bytes)).toBe(sealed);
    const kept = await vaultOf(s.pine.session);
    expect(kept.responding.entries).toEqual([]);
    expect(kept.opportunities.responded).toHaveLength(1);
  });

  it("Try again reads the opportunity again: one closed since is refused before Shield is asked", async () => {
    const s = await setup();
    const id = await failedOnce(s, { kind: "not_sent", problem: "declined", detail: "declined" });
    await closeOpportunity(s.posterDeps, s.id);
    expect(await deliverResponse(s.deps, id)).toEqual({ ok: false, reason: "closed" });
    expect(hellosTo(s)).toHaveLength(0);
    const e = (await vaultOf(s.pine.session)).responding.entries[0]!;
    expect(e).toMatchObject({ status: "failed", problem: "refused", detail: "closed" });
  });

  it("Try again asks about the private fee again", async () => {
    const s = await setup();
    const id = await failedOnce(s, { kind: "not_sent", problem: "declined", detail: "declined" });
    s.setFee("unavailable");
    expect(await deliverResponse(s.deps, id)).toEqual({ ok: false, reason: "no_private_fee" });
    expect(hellosTo(s)).toHaveLength(0);
  });

  it("Give up on one surely not sent takes it, its marker and its pair key away: the business may respond again", async () => {
    const s = await setup();
    const id = await failedOnce(s, { kind: "not_sent", problem: "declined", detail: "declined" });
    expect(await giveUpResponse(s.deps, id)).toEqual({ ok: true, kept: false });
    const v = await vaultOf(s.pine.session);
    expect(v.responding.entries).toEqual([]);
    expect(v.opportunities.markers).toEqual([]);
    expect(v.keys.pairs[id]).toBeUndefined();
    const again = await respond(s.deps, await s.shown(), NOTE);
    expect(again.ok && again.outcome.kind).toBe("on_chain");
  });

  it("Give up on one that may have landed keeps it, with its marker: this app never sends a second", async () => {
    const s = await setup();
    const id = await failedOnce(s, { kind: "maybe", detail: "timeout" });
    expect(await giveUpResponse(s.deps, id)).toEqual({ ok: true, kept: true });
    const v = await vaultOf(s.pine.session);
    expect(v.responding.entries[0]).toMatchObject({ status: "given_up", mayHaveLanded: true });
    expect(v.opportunities.markers).toHaveLength(1);
    expect(await respond(s.deps, await s.shown(), NOTE)).toEqual({ ok: false, reason: "already_responded" });
    expect(await deliverResponse(s.deps, id)).toEqual({ ok: false, reason: "given_up" });
  });

  it("Try again on one that landed though Shield did not say so: finds this account's own copy, records it, sends nothing", async () => {
    const s = await setup();
    const real = s.letters.port(ADDRESS_C);
    // The hello lands, but Shield never says so.
    const silent = s.depsOf(s.pine, { letters: { send: async (call, onStage) => (await real.send(call, onStage), { kind: "maybe", detail: "timeout" }), records: () => real.records() } });
    const out = await respond(silent, await s.shown(), NOTE);
    if (!out.ok || !out.entry) throw new Error("expected a kept entry");
    expect(out.entry).toMatchObject({ problem: "uncertain", mayHaveLanded: true });
    expect(hellosTo(s)).toHaveLength(1);

    const again = await deliverResponse(s.deps, out.entry.conversationId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(hellosTo(s)).toHaveLength(1);
    const kept = await vaultOf(s.pine.session);
    expect(kept.responding.entries).toEqual([]);
    expect(kept.responding.landed).toHaveLength(1);
    expect(kept.opportunities.responded).toHaveLength(1);
  });

  it("Try again on one that may have landed and did not: no copy found, the same sealed bytes go once", async () => {
    const s = await setup();
    const id = await failedOnce(s, { kind: "maybe", detail: "timeout" });
    const sealed = (await vaultOf(s.pine.session)).responding.entries[0]!.sealed;
    const again = await deliverResponse(s.deps, id);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    const hellos = hellosTo(s);
    expect(hellos).toHaveLength(1);
    expect(toBase64Url(hellos[0]!.bytes)).toBe(sealed);
  });

  it("Try again when the records cannot be read: goes on and sends the same sealed bytes", async () => {
    const s = await setup();
    const id = await failedOnce(s, { kind: "maybe", detail: "timeout" });
    const real = s.letters.port(ADDRESS_C);
    const blind = s.depsOf(s.pine, { letters: { send: (call, onStage) => real.send(call, onStage), records: async () => ({ ok: false, reason: "wallet_error" }) } });
    const again = await deliverResponse(blind, id);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(hellosTo(s)).toHaveLength(1);
  });

  it("a copy with the same lookup id but other bytes is not taken as this response", async () => {
    const s = await setup();
    const real = s.letters.port(ADDRESS_C);
    let first = true;
    // The first try lands with other bytes (another response under the same poster's lookup id), and Shield does not say so.
    const odd = s.depsOf(s.pine, {
      letters: {
        send: async (call, onStage) => {
          if (!first) return real.send(call, onStage);
          first = false;
          const other = helloInputs(ADDRESS_B, opportunityLookupId(ADDRESS_B), randomBytes(300));
          if (!other.ok) throw new Error(other.reason);
          await real.send(other.value, onStage);
          return { kind: "maybe", detail: "timeout" };
        },
        records: () => real.records(),
      },
    });
    const out = await respond(odd, await s.shown(), NOTE);
    if (!out.ok || !out.entry) throw new Error("expected a kept entry");
    const again = await deliverResponse(odd, out.entry.conversationId);
    expect(again.ok && again.outcome).toEqual({ kind: "on_chain" });
    expect(hellosTo(s)).toHaveLength(2);
  });

  it("another tab holding the lock: nothing sent, nothing given up", async () => {
    const s = await setup();
    const id = await failedOnce(s, { kind: "not_sent", problem: "declined", detail: "declined" });
    const busy: HoldLock = async () => ({ held: false });
    const deps = s.depsOf(s.pine, { lock: busy });
    expect(await deliverResponse(deps, id)).toEqual({ ok: false, reason: "in_progress" });
    expect(await giveUpResponse(deps, id)).toEqual({ ok: false, reason: "in_progress" });
    expect(hellosTo(s)).toHaveLength(0);
  });
});

describe("lock and reopen", () => {
  it("keeps the waiting response, its marker and pair key, and Try again goes from the reopened vault", async () => {
    const s = await setup();
    s.letters.failNext(ADDRESS_C, { kind: "not_sent", problem: "declined", detail: "declined" });
    const out = await respond(s.deps, await s.shown(), NOTE);
    if (!out.ok || !out.entry) throw new Error("expected a failed entry");
    const before = await vaultOf(s.pine.session);

    const back = await unlockAccount(s.pine.ctx, { username: s.pine.username, role: "business", passphrase: PASSPHRASE });
    if (!back.ok) throw new Error(back.reason);
    const after = await vaultOf(back.session);
    expect(after.responding).toEqual(before.responding);
    expect(after.opportunities.markers).toEqual(before.opportunities.markers);
    expect(after.keys.pairs).toEqual(before.keys.pairs);
    expect(after.keys.markerSecret).toBe(before.keys.markerSecret);

    const deps = s.depsOf({ ...s.pine, session: back.session });
    expect(await respond(deps, await s.shown(), NOTE)).toEqual({ ok: false, reason: "already_responded" });
    const again = await deliverResponse(deps, out.entry.conversationId);
    expect(again.ok && again.outcome.kind).toBe("on_chain");
    const opened = await openResponse({ poster: ADDRESS_B, keys: await posterKeys(s, s.id), parcel: hellosTo(s)[0]!.bytes });
    expect(opened.ok).toBe(true);
  });
});

describe("the responding collection", () => {
  it("reads back only what this app writes", async () => {
    const s = await setup();
    s.letters.failNext(ADDRESS_C, { kind: "not_sent", problem: "declined", detail: "declined" });
    await respond(s.deps, await s.shown(), NOTE);
    const r = (await vaultOf(s.pine.session)).responding;
    const raw = JSON.parse(JSON.stringify(r));
    expect(parseResponding(raw)).toEqual(r);
    expect(parseResponding(undefined)).toEqual(EMPTY_RESPONDING);
    expect(parseResponding({ ...raw, extra: 1 })).toBeNull();
    expect(parseResponding({ ...raw, entries: [...raw.entries, raw.entries[0]] })).toBeNull();
    const other = { ...raw.entries[0], poster: ADDRESS_A };
    expect(parseResponding({ ...raw, entries: [other] })).toBeNull();
    expect(parseResponding({ ...raw, entries: [{ ...raw.entries[0], detail: "Not like this" }] })).toBeNull();
  });

  it("a damaged collection refuses, and nothing is sent", async () => {
    const s = await setup();
    await s.pine.session.transaction(async (tx) => tx.write(RESPONDING_COLLECTION, { v: 2 }));
    expect(await respond(s.deps, await s.shown(), NOTE)).toEqual({ ok: false, reason: "damaged" });
    expect(hellosTo(s)).toHaveLength(0);
  });
});

describe("the explorer and the real build", () => {
  it("the real table lists no opportunities or letters program: responding is refused as not live", () => {
    const chain: ChainContext = { explorer: createExplorer({ network: NETWORKS.testnet, fetch: async () => new Response("null") }) };
    expect(respondLive(chain)).toBe(false);
  });
});
