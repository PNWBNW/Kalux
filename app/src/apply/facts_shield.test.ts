// Applying with resume facts through the wallet's real write path and fake Shield, with the
// letters program in chain's table for this test only (its deployments are replaced, as the
// wallet's own tests do; the real table lists nothing). The applicant's application goes through
// the pinned-edition check and one Shield request; the record that call would make is handed to
// the business's fake Shield, which reads it back; the business opens it and checks the facts, and
// the credentials against the record's sender with the reader's check over a scripted explorer.

import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { ResumeFact } from "@kalux/core";
import { NETWORKS, createExplorer, helloInputs } from "@kalux/chain";
import { createFakeShield, readRecords, sendWrite } from "@kalux/wallet";
import { ADDRESS_A, ADDRESS_B } from "../account/test_support";
import { LETTERS } from "../messages/letters";
import { lettersPort } from "../messages/wallet_port";
import { ADDRESS_C, fakeChain, namesTable, randomBytes, recordText } from "../messages/test_support";
import { editResume, loadResume, rootOf } from "../resume/service";
import { apply, loadPageData, receiveApplications } from "./service";
import { checkAttached } from "./credentials";
import { keepCredential, keepPosting, party } from "./test_support";
import { fakeCredentials } from "../credentials/test_support";
import { receivedOn } from "./view";

const PROGRAM = `${LETTERS}.aleo`;
const TEXT = `program ${PROGRAM};\n`;
// The pins of the letters program for this test: edition 0 and the SHA-256 of TEXT (a test below
// holds it to that). The program's name is read from chain's own list, never written out here.
const PIN = vi.hoisted(() => ({ edition: 0, sha256: "24ab93be6b04a4848bb56d02b300a6c4b9d70f466182397834dc2d5cd5f190e5" }));
vi.mock("../../../packages/chain/src/deployments", async () => {
  const names = await vi.importActual<{ LETTERS_PROGRAM: string }>("../../../packages/chain/src/program_names");
  return { DEPLOYMENTS: { testnet: { [names.LETTERS_PROGRAM]: PIN }, mainnet: {} } };
});
/** The letters function an application is sent with, as chain's binding names it. */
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

const NAMES = namesTable({ "ana-k": { address: ADDRESS_A, kind: "person" }, "cedar-roofing": { address: ADDRESS_B, kind: "business" } });

const CREDENTIAL = { kind: "employment", expires: "", fields: { role: "Site lead", from: "2024-03", to: "", place: "Yakima", hours: "full-time", summary: "" } };

const FACTS = [
  { kind: "skill", fields: { name: "Roof repair" } },
  { kind: "experience", fields: { role: "Roofer", employer: "Hill Roofing", from: "2019-04" } },
  { kind: "contact", fields: { method: "phone", value: "555 0100" } },
];

describe("resume facts through the real write path and fake Shield", () => {
  it.each([0, 1, 3])("%i facts: one Shield request after the edition check, and the business checks them", async (count) => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const cedar = await party(chain, ADDRESS_B, "cedar-roofing", "business", NAMES);
    const posting = await keepPosting(cedar, "Roofer");
    for (const fact of FACTS) {
      const now = await loadResume(ana.session);
      if (!now.ok) throw new Error();
      const r = await editResume({ session: ana.session, random: randomBytes }, now.kept.facts, { kind: "add", fact });
      if (!r.ok) throw new Error(r.reason);
    }
    const kept = await loadResume(ana.session);
    if (!kept.ok) throw new Error();
    const chosen: ResumeFact[] = kept.kept.facts.slice(0, count);

    const shield = createFakeShield({ address: ADDRESS_A, connect: ["approve"], execute: [{ value: { transactionId: transactionId(7) } }] });
    await shield.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, [PROGRAM]);
    const ex = explorer();
    const letters = lettersPort({ write: (r) => sendWrite({ port: shield, explorer: ex.explorer, clock: CLOCK }, r), records: () => readRecords(shield, ex.explorer.network, LETTERS) });
    const out = await apply({ ...ana.deps, letters }, posting, { note: "Through Shield", facts: chosen });
    expect(out.ok && out.outcome).toEqual({ kind: "on_chain" });
    expect(shield.calls.execute).toHaveLength(1);
    expect(shield.calls.execute[0]).toMatchObject({ program: PROGRAM, function: HELLO });
    expect(ex.asked).toContain(`program/${PROGRAM}/latest_edition`);
    // The words of the facts are not in what Shield was asked to send.
    expect(JSON.stringify(shield.calls.execute[0]!.inputs)).not.toContain("Roof");

    // The record that call makes for the business, read back through the business's fake Shield.
    const inputs = shield.calls.execute[0]!.inputs as string[];
    const record = { recordName: "Hello", recordPlaintext: recordText(inputs, ADDRESS_B, ADDRESS_A) };
    const theirs = createFakeShield({ address: ADDRESS_B, connect: ["approve"], records: { [PROGRAM]: { value: [record] } } });
    await theirs.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, [PROGRAM]);
    const theirLetters = lettersPort({ write: (r) => sendWrite({ port: theirs, explorer: ex.explorer, clock: CLOCK }, r), records: () => readRecords(theirs, ex.explorer.network, LETTERS) });
    const got = await receiveApplications({ ...cedar.deps, letters: theirLetters });
    expect(got.ok && got.report).toMatchObject({ added: 1 });
    const page = await loadPageData(cedar.session);
    if (!page.ok) throw new Error();
    const [row] = receivedOn(page.data.book, page.data.lists[posting.postingId]!);
    expect(row?.note).toBe("Through Shield");
    if (count === 0) expect(row?.attached).toBeNull();
    else {
      const a = row!.attached;
      if (!a?.ok) throw new Error(`refused ${a?.reason}`);
      expect(a.value.shown.map((s) => s.fact)).toEqual(chosen);
      expect(Buffer.from(a.value.root).toString("hex")).toBe(Buffer.from(rootOf((await loadResume(ana.session).then((r) => (r.ok ? r.kept : kept.kept))))!).toString("hex"));
    }
  });

  it("too many facts: refused before the edition check and before Shield is asked", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const cedar = await party(chain, ADDRESS_B, "cedar-roofing", "business", NAMES);
    const posting = await keepPosting(cedar, "Roofer");
    for (let i = 0; i < 30; i++) {
      const now = await loadResume(ana.session);
      if (!now.ok) throw new Error();
      const r = await editResume({ session: ana.session, random: randomBytes }, now.kept.facts, { kind: "add", fact: { kind: "skill", fields: { name: `Skill number ${i} ${"x".repeat(60)}` } } });
      if (!r.ok) throw new Error(r.reason);
    }
    const kept = await loadResume(ana.session);
    if (!kept.ok) throw new Error();
    const shield = createFakeShield({ address: ADDRESS_A, connect: ["approve"], execute: [{ value: { transactionId: transactionId(8) } }] });
    await shield.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, [PROGRAM]);
    const ex = explorer();
    const letters = lettersPort({ write: (r) => sendWrite({ port: shield, explorer: ex.explorer, clock: CLOCK }, r), records: () => readRecords(shield, ex.explorer.network, LETTERS) });
    expect(await apply({ ...ana.deps, letters }, posting, { note: "", facts: kept.kept.facts })).toEqual({ ok: false, reason: "too_long" });
    expect(shield.calls.execute).toEqual([]);
    expect(ex.asked).toEqual([]);
  });

  it("credentials: one Shield request after the edition check, bound to the account Shield signs for, and the business checks them", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const cedar = await party(chain, ADDRESS_B, "cedar-roofing", "business", NAMES);
    const posting = await keepPosting(cedar, "Site lead");
    const creds = fakeCredentials();
    creds.register("ridge-homes", ADDRESS_C, "business");
    const kept = await keepCredential(ana, CREDENTIAL, { subject: ADDRESS_A, issuer: ADDRESS_C, name: "ridge-homes" });
    creds.put(ADDRESS_C, kept.id, "ridge-homes");

    const shield = createFakeShield({ address: ADDRESS_A, connect: ["approve"], execute: [{ value: { transactionId: transactionId(9) } }] });
    await shield.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, [PROGRAM]);
    const ex = explorer();
    const letters = lettersPort({ write: (r) => sendWrite({ port: shield, explorer: ex.explorer, clock: CLOCK }, r), records: () => readRecords(shield, ex.explorer.network, LETTERS) });
    const out = await apply({ ...ana.deps, letters }, posting, { note: "", facts: [], credentials: [{ ref: kept.ref, chosen: [1, 2] }] });
    expect(out.ok && out.outcome).toEqual({ kind: "on_chain" });
    expect(shield.calls.execute).toHaveLength(1);
    expect(shield.calls.execute[0]).toMatchObject({ program: PROGRAM, function: HELLO });
    expect(JSON.stringify(shield.calls.execute[0]!.inputs)).not.toContain("ridge-homes");

    const inputs = shield.calls.execute[0]!.inputs as string[];
    const record = { recordName: "Hello", recordPlaintext: recordText(inputs, ADDRESS_B, ADDRESS_A) };
    const theirs = createFakeShield({ address: ADDRESS_B, connect: ["approve"], records: { [PROGRAM]: { value: [record] } } });
    await theirs.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, [PROGRAM]);
    const theirLetters = lettersPort({ write: (r) => sendWrite({ port: theirs, explorer: ex.explorer, clock: CLOCK }, r), records: () => readRecords(theirs, ex.explorer.network, LETTERS) });
    expect((await receiveApplications({ ...cedar.deps, letters: theirLetters })).ok).toBe(true);
    const page = await loadPageData(cedar.session);
    if (!page.ok) throw new Error();
    const [row] = receivedOn(page.data.book, page.data.lists[posting.postingId]!);
    // The sender is the account Shield signed for, as the record names it.
    expect(row?.sender).toBe(ADDRESS_A);
    const [o] = await checkAttached(creds.chain, row!.credentials, row!.sender, { today: "2026-12", known: [] });
    expect(o?.state === "checked" && [o.report.holder.state, o.words.checked]).toEqual(["sender", true]);
  });

  it("credentials too long for one record: refused before the edition check and before Shield is asked", async () => {
    const chain = fakeChain();
    const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
    const cedar = await party(chain, ADDRESS_B, "cedar-roofing", "business", NAMES);
    const posting = await keepPosting(cedar, "Site lead");
    const long = { ...CREDENTIAL, fields: { ...CREDENTIAL.fields, summary: "Ran a crew of six on steep roofs, through two winters. ".repeat(18).trim() } };
    const picks = [];
    for (let i = 0; i < 3; i++) picks.push({ ref: (await keepCredential(ana, long, { subject: ADDRESS_A, issuer: ADDRESS_C, name: "ridge-homes" })).ref, chosen: [1, 2, 3, 4, 5, 6] });
    const shield = createFakeShield({ address: ADDRESS_A, connect: ["approve"], execute: [{ value: { transactionId: transactionId(10) } }] });
    await shield.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, [PROGRAM]);
    const ex = explorer();
    const letters = lettersPort({ write: (r) => sendWrite({ port: shield, explorer: ex.explorer, clock: CLOCK }, r), records: () => readRecords(shield, ex.explorer.network, LETTERS) });
    expect(await apply({ ...ana.deps, letters }, posting, { note: "", facts: [], credentials: picks })).toEqual({ ok: false, reason: "too_long" });
    expect(shield.calls.execute).toEqual([]);
    expect(ex.asked).toEqual([]);
  });

  it("pins the program text the explorer gives", () => {
    expect(createHash("sha256").update(TEXT).digest("hex")).toBe(PIN.sha256);
  });
});
