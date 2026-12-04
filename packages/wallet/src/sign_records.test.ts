// signMessage and readRecords: typed results, never thrown. Chain's deployments are replaced so
// that kalux_names_v1 is deployed on testnet; readRecords reads chain's table and takes no other.
import { NETWORKS } from "@kalux/chain";
import { describe, expect, it, vi } from "vitest";
import { createFakeShield, type FakeScript } from "./fake_wallet";
import { readRecords } from "./records";
import { signMessage } from "./sign";

vi.mock("../../chain/src/deployments", () => ({
  DEPLOYMENTS: { testnet: { kalux_names_v1: { edition: 1, sha256: "7095c8ac9def705edaff6f2f4a2b5a06acf419ab355970a1d4dc1eb54871e73c" } }, mainnet: {} },
}));
const BYTES = new TextEncoder().encode("Kalux test message");

async function connected(script: FakeScript = {}) {
  const fake = createFakeShield(script);
  await fake.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, []);
  return fake;
}

describe("signMessage", () => {
  it("returns the signature and the account that signed", async () => {
    const fake = await connected({ sign: { value: new Uint8Array([1, 2, 3]) } });
    expect(await signMessage(fake, NETWORKS.testnet, BYTES)).toEqual({ ok: true, value: { signature: new Uint8Array([1, 2, 3]), address: fake.account!.address } });
    expect(fake.calls.sign).toEqual([BYTES]);
  });

  it("refuses an empty message, no connection and the wrong network without asking", async () => {
    const fake = createFakeShield({ sign: { value: new Uint8Array([1]) } });
    expect(await signMessage(fake, NETWORKS.testnet, new Uint8Array())).toEqual({ ok: false, reason: "empty_message" });
    expect(await signMessage(fake, NETWORKS.testnet, BYTES)).toEqual({ ok: false, reason: "not_connected" });
    const other = await connected({ sign: { value: new Uint8Array([1]) } });
    other.moveNetwork("mainnet");
    expect(await signMessage(other, NETWORKS.testnet, BYTES)).toEqual({ ok: false, reason: "wrong_network" });
    expect(fake.calls.sign).toEqual([]);
    expect(other.calls.sign).toEqual([]);
  });

  it("says declined when the person says no, failed otherwise", async () => {
    expect(await signMessage(await connected({ sign: { error: "User rejected the request" } }), NETWORKS.testnet, BYTES)).toMatchObject({ ok: false, reason: "declined" });
    expect(await signMessage(await connected({ sign: { error: "Signing broke" } }), NETWORKS.testnet, BYTES)).toEqual({ ok: false, reason: "failed", message: "Signing broke" });
    expect(await signMessage(await connected({ sign: { value: new Uint8Array() } }), NETWORKS.testnet, BYTES)).toMatchObject({ ok: false, reason: "failed" });
  });
});

describe("readRecords", () => {
  const RECORDS = [{ recordPlaintext: "{ owner: aleo1x.private }", spent: false }];

  it("asks Shield for the program's records with plaintexts, and hands them back frozen", async () => {
    const fake = await connected({ records: { "kalux_names_v1.aleo": { value: RECORDS } } });
    const r = await readRecords(fake, NETWORKS.testnet, "kalux_names_v1", { status: "unspent" });
    expect(r).toEqual({ ok: true, value: { address: fake.account!.address, records: RECORDS } });
    expect(r.ok && Object.isFrozen(r.value.records)).toBe(true);
    expect(fake.calls.records).toEqual([{ program: "kalux_names_v1.aleo", includePlaintext: true, status: "unspent" }]);
  });

  it("refuses before asking: unknown program, not in the table, bad status, not connected, wrong network", async () => {
    const fake = await connected({ records: { "kalux_names_v1.aleo": { value: RECORDS } } });
    expect(await readRecords(fake, NETWORKS.testnet, "credits" as never)).toEqual({ ok: false, reason: "unknown_program" });
    expect(await readRecords(fake, NETWORKS.testnet, "kalux_letters_v1")).toEqual({ ok: false, reason: "not_in_table" });
    expect(await readRecords(fake, NETWORKS.mainnet, "kalux_names_v1")).toEqual({ ok: false, reason: "not_in_table" });
    expect(await readRecords(fake, NETWORKS.testnet, "kalux_names_v1", { status: "open" as never })).toEqual({ ok: false, reason: "bad_status" });
    expect(await readRecords(createFakeShield(), NETWORKS.testnet, "kalux_names_v1")).toEqual({ ok: false, reason: "not_connected" });
    const other = await connected();
    other.moveNetwork("mainnet");
    expect(await readRecords(other, NETWORKS.testnet, "kalux_names_v1")).toEqual({ ok: false, reason: "wrong_network" });
    expect(fake.calls.records).toEqual([]);
  });

  it("sorts what Shield answers: not a list, declined, not allowed, failed", async () => {
    const ask = async (records: FakeScript["records"]) => readRecords(await connected({ records }), NETWORKS.testnet, "kalux_names_v1");
    expect(await ask({ "kalux_names_v1.aleo": { value: "x" as never } })).toEqual({ ok: false, reason: "bad_answer" });
    expect(await ask({ "kalux_names_v1.aleo": { error: "User denied" } })).toMatchObject({ ok: false, reason: "declined" });
    expect(await ask({})).toMatchObject({ ok: false, reason: "program_not_allowed" });
    expect(await ask({ "kalux_names_v1.aleo": { error: "Timed out" } })).toEqual({ ok: false, reason: "failed", message: "Timed out" });
  });

  it("asks Shield for chain's id even when a table is slipped into the options", async () => {
    const swapped = { kalux_names_v1: { name: "kalux_names_v1", present: true, id: "someone_elses_v9.aleo", edition: 1, sha256: "0".repeat(64) } };
    const fake = await connected({ records: { "kalux_names_v1.aleo": { value: RECORDS } } });
    expect(await readRecords(fake, NETWORKS.testnet, "kalux_names_v1", { table: swapped } as never)).toMatchObject({ ok: true });
    expect(fake.calls.records.map((c) => c.program)).toEqual(["kalux_names_v1.aleo"]);
  });
});
