// A response through the wallet's real write path and fake Shield, with the letters program in
// chain's table for this test only (its deployments are replaced, as the wallet's own tests do; the
// real table lists nothing). The response goes through the pinned-edition check and one Shield
// request, for the letters program's signed hello, with a private fee; the record that call would
// make is read back for the poster, who opens it with the key it kept. A wallet that cannot pay a
// private fee is refused before the edition check and before Shield is asked.

import { describe, expect, it, vi } from "vitest";
import { type ChainContext, LETTERS_PROGRAM, NAMES_PROGRAM, NETWORKS, OPPORTUNITIES_PROGRAM, buildProgramTable, createExplorer, decodeLetterRecord, helloInputs, readOpportunity } from "@kalux/chain";
import { type OpportunityId, opportunityIdBytes, validateOpportunity } from "@kalux/core";
import { fromBase64Url, importKeyPair, openResponse } from "@kalux/crypto";
import { createFakeShield, readRecords, sendWrite } from "@kalux/wallet";
import { ADDRESS_A, ADDRESS_B } from "../account/test_support";
import { party } from "../apply/test_support";
import { LETTERS } from "../messages/letters";
import { lettersPort } from "../messages/wallet_port";
import { ADDRESS_C, fakeChain, randomBytes, recordText } from "../messages/test_support";
import { type PrivateFeeAbility, respond, toRespond } from "./respond";
import { type OpportunityDeps, chainId, loadOpportunityData, postOpportunity } from "./service";
import { fakeOpportunities } from "./test_support";

const PROGRAM = `${LETTERS}.aleo`;
const TEXT = `program ${PROGRAM};\n`;
const PIN = vi.hoisted(() => ({ edition: 0, sha256: "24ab93be6b04a4848bb56d02b300a6c4b9d70f466182397834dc2d5cd5f190e5" }));
vi.mock("../../../packages/chain/src/deployments", async () => {
  const names = await vi.importActual<{ LETTERS_PROGRAM: string }>("../../../packages/chain/src/program_names");
  return { DEPLOYMENTS: { testnet: { [names.LETTERS_PROGRAM]: PIN }, mainnet: {} } };
});
/** The letters function a response is sent with, as chain's binding names it. */
const HELLO = (() => {
  const call = helloInputs(ADDRESS_B, new Uint8Array(32).fill(1), new Uint8Array(1));
  if (!call.ok) throw new Error("no hello call");
  return call.value.function;
})();

// A transaction id the explorer takes: `at1`, 32 bytes, a bech32m checksum.
const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
function polymod(values: number[]): number {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= G[i]!;
  }
  return chk;
}
function transactionId(seed: number): string {
  const data: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const b of Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? seed : 0))) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      data.push((acc >>> bits) & 31);
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) data.push((acc << (5 - bits)) & 31);
  const prefix = "at";
  const expanded = [...[...prefix].map((c) => c.charCodeAt(0) >> 5), 0, ...[...prefix].map((c) => c.charCodeAt(0) & 31)];
  const mod = polymod([...expanded, ...data, 0, 0, 0, 0, 0, 0]) ^ 0x2bc830a3;
  const check = [0, 1, 2, 3, 4, 5].map((i) => (mod >>> (5 * (5 - i))) & 31);
  return `${prefix}1${[...data, ...check].map((v) => CHARSET[v]).join("")}`;
}

/** An explorer that answers the letters program's edition and text, and every transaction as accepted. */
function explorer() {
  const base = `${NETWORKS.testnet.explorerBase}/`;
  const asked: string[] = [];
  const fetch = async (url: string) => {
    const path = decodeURIComponent(url.startsWith(base) ? url.slice(base.length) : url);
    asked.push(path);
    let body: unknown = null;
    if (path === `program/${PROGRAM}/latest_edition`) body = 0;
    else if (path === `program/${PROGRAM}`) body = TEXT;
    else if (path.startsWith("transaction/confirmed/")) body = { status: "accepted", type: "execute" };
    return new Response(JSON.stringify(body), { status: body === null ? 404 : 200, headers: { "content-type": "application/json" } });
  };
  return { explorer: createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, cacheMs: { mapping: 0, height: 0 } }), asked };
}

/** Real time, with every wait cut to at most 20 ms: the follow's rounds come at once, and an explorer read (a few microtasks here) still beats its own time limit. */
const CLOCK = {
  now: () => Date.now(),
  sleep: (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve) => {
      if (signal?.aborted) return resolve();
      const t = setTimeout(resolve, Math.min(ms, 20));
      signal?.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
    }),
};

const NAMES = {
  "ana-k": { address: ADDRESS_A, kind: "person" },
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
  "pine-builders": { address: ADDRESS_C, kind: "business" },
} as const;

/** The table the responder's reads use: names and opportunities made up, letters as pinned above. */
const TABLE = buildProgramTable("testnet", {
  [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [OPPORTUNITIES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [LETTERS_PROGRAM]: PIN,
});

async function setup(fee: PrivateFeeAbility) {
  const opp = fakeOpportunities(NAMES);
  const chain = fakeChain();
  const cedar = await party(chain, ADDRESS_B, "cedar-roofing", "business", opp.lookup);
  const pine = await party(chain, ADDRESS_C, "pine-builders", "business", opp.lookup);
  const posterDeps: OpportunityDeps = { session: cedar.session, me: cedar.deps.me, chain: opp.chain, port: opp.port(ADDRESS_B), lookup: opp.lookup, now: cedar.deps.now, random: cedar.deps.random };
  const opportunity = validateOpportunity({
    title: "Framing crew for two weeks",
    area: "Salem, Oregon",
    description: "Two houses.",
    fieldOfWork: "carpentry",
    kind: "subcontracting",
    direction: "seeking",
    place: "on-site",
    valueType: "whole-job",
    currency: "usd",
    valueMin: 100000,
    valueMax: 200000,
  });
  if (!opportunity.ok) throw new Error("opportunity");
  const posted = await postOpportunity(posterDeps, opportunity.value, 21);
  if (!posted.ok) throw new Error(posted.reason);
  const reads: ChainContext = { explorer: opp.chain.explorer, table: TABLE };
  const read = await readOpportunity(reads, ADDRESS_B, chainId(posted.opportunityId));
  if (!read.ok || !read.value) throw new Error("not on chain");
  const shield = createFakeShield({ address: ADDRESS_C, connect: ["approve"], execute: [{ value: { transactionId: transactionId(9) } }] });
  await shield.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, [PROGRAM]);
  const ex = explorer();
  const letters = lettersPort({ write: (r) => sendWrite({ port: shield, explorer: ex.explorer, clock: CLOCK }, r), records: () => readRecords(shield, ex.explorer.network, LETTERS) });
  const deps = { session: pine.session, me: pine.deps.me, chain: reads, letters, now: pine.deps.now, random: randomBytes, privateFee: async () => fee };
  return { cedar, pine, shield, ex, deps, id: posted.opportunityId as OpportunityId, shown: toRespond(read.value, posted.opportunityId, "Framing crew for two weeks") };
}

describe("a response through the real write path and fake Shield", () => {
  it("one Shield request after the edition check: the signed hello, with a private fee, that the poster opens", async () => {
    const s = await setup("unknown");
    const out = await respond(s.deps, s.shown, { note: "Crew of four, free from the 9th.", listing: null });
    expect(out.ok && out.outcome).toEqual({ kind: "on_chain" });
    expect(s.shield.calls.execute).toHaveLength(1);
    expect(s.shield.calls.execute[0]).toMatchObject({ program: PROGRAM, function: HELLO, privateFee: true });
    expect(s.ex.asked).toContain(`program/${PROGRAM}/latest_edition`);
    expect(JSON.stringify(s.shield.calls.execute[0]!.inputs)).not.toContain("Crew");

    const inputs = s.shield.calls.execute[0]!.inputs as string[];
    const record = decodeLetterRecord(recordText(inputs, ADDRESS_B, ADDRESS_C));
    if (!record.ok || record.value.kind !== "signed_hello") throw new Error("not a hello");
    const kept = await loadOpportunityData(s.cedar.session);
    if (!kept.ok) throw new Error(kept.reason);
    const p = kept.store.keys.opportunity[s.id]![0]!;
    const pair = await importKeyPair({ publicKey: fromBase64Url(p.publicKey)!, scalar: fromBase64Url(p.scalar)! });
    if (!pair.ok) throw new Error("key");
    const opened = await openResponse({ poster: ADDRESS_B, keys: [{ opportunityId: opportunityIdBytes(s.id), pair: pair.value, kemSeed: fromBase64Url(kept.store.keys.kemOpportunity[s.id]![0]!)! }], parcel: record.value.bytes });
    expect(opened.ok && (opened.value.response as { body: { note: string } }).body.note).toBe("Crew of four, free from the 9th.");
  });

  it("a wallet that cannot pay a private fee: refused before the edition check and before Shield is asked", async () => {
    const s = await setup("unavailable");
    expect(await respond(s.deps, s.shown, { note: "Hello", listing: null })).toEqual({ ok: false, reason: "no_private_fee" });
    expect(s.shield.calls.execute).toEqual([]);
    expect(s.ex.asked).toEqual([]);
  });
});

describe("only a private fee", () => {
  it("nothing in this folder asks for a public fee but the opportunities program's own calls", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const dir = __dirname;
    const found = readdirSync(dir)
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "test_support.ts")
      .filter((f) => /fee:\s*"public"|privateFee:\s*false/.test(readFileSync(join(dir, f), "utf8")));
    expect(found).toEqual(["port.ts"]);
    expect(readFileSync(join(dir, "respond.ts"), "utf8")).not.toMatch(/"public"/);
  });

  it("the live model sends through the letters port, which asks for a private fee, and never asks for a public one", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const model = readFileSync(join(__dirname, "../components/opportunities/respond_model.tsx"), "utf8");
    expect(model).toContain("lettersPort(");
    expect(model).not.toMatch(/fee:\s*"public"|privateFee:\s*false|"public"/);
    // The port it builds asks for a private fee on every call.
    expect(readFileSync(join(__dirname, "../messages/letters.ts"), "utf8")).toMatch(/fee:\s*"private"/);
  });
});
