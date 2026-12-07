// The admin's reservation scripts (scripts/deploy), and the reader they stand on
// (`readReservationState` in names.ts), over a sample chain: a scripted explorer on a virtual
// clock. Nothing here reaches a network, and nothing takes a key.
//
// The scripts live outside this package because the admin's workflow runs them; their tests
// live here because this package has the scripted explorer, and because `pnpm test` and
// `pnpm typecheck` read what this file imports.

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { appReservationBatches, appReservationOrder, appReservedWords } from "@kalux/core";
import {
  BATCH_FILE_NAME,
  type Batch,
  type BuiltBatchFile,
  MANIFEST_NAME,
  buildBatchFile,
  buildReservationBatchFile,
  describeProblem,
  parseBatchFile,
  verifyBatchFile,
} from "../../../../scripts/deploy/batch_file";
import { type Io, checkReservedCommand, chooseBatches, ranges, reservationBatches } from "../../../../scripts/deploy/cli";
import { nodeIo } from "../../../../scripts/deploy/node_io";
import { type Report, checkReserved } from "../../../../scripts/deploy/reserved_check";
import { FUNCTIONS, RESERVE_BATCH } from "../function_table";
import { NAMES_PROGRAM } from "../program_names";
import { programTable } from "../program_table";
import { sha256Hex } from "../sha256";
import { BASE, type Reply, type VirtualClock, drive, flush, json, status, testExplorer } from "../test_support";
import { nameKey } from "./name_key";
import { readReservationState, reserveManyInputs } from "./names";

const BEN = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const MAPPINGS = `${BASE}/program/${NAMES_PROGRAM}.aleo/mapping/`;
const DEPLOY = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "scripts", "deploy");

const keyOf = (name: string): bigint => {
  const key = nameKey(name);
  if (!key.ok) throw new Error(`${name} is not a name`);
  return key.value;
};
const literal = (name: string) => `${keyOf(name)}field`;

/** Sample names "sample-1", "sample-2", ..., cut into batches of 16. */
const sampleNames = (count: number, from = 1): string[] => Array.from({ length: count }, (_, i) => `sample-${from + i}`);
const cut = (names: readonly string[]): string[][] => {
  const out: string[][] = [];
  for (let i = 0; i < names.length; i += RESERVE_BATCH) out.push(names.slice(i, i + RESERVE_BATCH));
  return out;
};
async function sampleFile(count: number): Promise<BuiltBatchFile> {
  const built = await buildBatchFile(cut(sampleNames(count)));
  if (!built.ok) throw new Error(describeProblem(built.reason));
  return built.value;
}

/** What a sample chain holds: names reserved, names kept for an account, names an account holds. Every other key is unset. */
type Chain = { reserved?: readonly string[]; kept?: readonly string[]; held?: readonly string[] };

/**
 * The explorer of a sample chain. `faults` gives, for an address ending in `mapping/key`, the
 * replies it makes before it answers what the chain holds; `down` answers every address with one
 * reply and never anything else.
 */
function sampleChain(chain: Chain, faults: Record<string, readonly Reply[]> = {}, down?: Reply) {
  const reserved = new Set((chain.reserved ?? []).map(literal));
  const kept = new Set((chain.kept ?? []).map(literal));
  const held = new Set((chain.held ?? []).map(literal));
  return testExplorer((url) => {
    if (down !== undefined) return [down];
    if (!url.startsWith(MAPPINGS)) return [status(404)];
    const [mapping, key] = url.slice(MAPPINGS.length).split("/") as [string, string];
    const holds = mapping === "reserved" ? (reserved.has(key) ? json("true") : json(null)) : mapping === "reserved_for" ? (kept.has(key) ? json(BEN) : json(null)) : mapping === "owner_of" ? (held.has(key) ? json(BEN) : json(null)) : status(404);
    return [...(faults[`${mapping}/${key}`] ?? []), holds];
  });
}

/**
 * Runs a command to its end on the virtual clock. A command hashes its batch file before it reads
 * the chain, and the hash is computed off this thread, so there are moments with nothing on the
 * virtual clock yet: this waits through them (in real time, 20 s at most) and then goes on firing
 * timers, where `drive` gives such a moment one chance only.
 */
async function settle<T>(promise: Promise<T>, vc: VirtualClock): Promise<T> {
  let state: { value: T } | { error: unknown } | null = null;
  promise.then(
    (value) => void (state = { value }),
    (error: unknown) => void (state = { error }),
  );
  const until = Date.now() + 20_000;
  for (;;) {
    await flush();
    const now = state as { value: T } | { error: unknown } | null;
    if (now !== null) {
      if ("error" in now) throw now.error;
      return now.value;
    }
    if (vc.fireNext()) continue;
    if (Date.now() > until) throw new Error("settle: the command has not ended");
    await new Promise<void>((r) => setTimeout(r, 1));
  }
}

const asked = (net: { calls: readonly { url: string }[] }) => net.calls.map((c) => c.url.slice(MAPPINGS.length));

describe("readReservationState: one key of the admin's list, as the chain holds it", () => {
  const read = async (chain: Chain, name = "kalux", faults: Record<string, readonly Reply[]> = {}) => {
    const { explorer, vc, net } = sampleChain(chain, faults);
    return { state: await drive(readReservationState(explorer, keyOf(name)), vc), asked: asked(net) };
  };

  it("a reserved key is one request", async () => {
    expect(await read({ reserved: ["kalux"] })).toEqual({ state: { ok: true, value: "reserved" }, asked: [`reserved/${literal("kalux")}`] });
  });

  it("a key kept for one account is two, a held one three, a free one three", async () => {
    const k = literal("kalux");
    expect(await read({ kept: ["kalux"] })).toEqual({ state: { ok: true, value: "kept" }, asked: [`reserved/${k}`, `reserved_for/${k}`] });
    expect(await read({ held: ["kalux"] })).toEqual({ state: { ok: true, value: "held" }, asked: [`reserved/${k}`, `reserved_for/${k}`, `owner_of/${k}`] });
    expect(await read({})).toEqual({ state: { ok: true, value: "free" }, asked: [`reserved/${k}`, `reserved_for/${k}`, `owner_of/${k}`] });
  });

  it("reads the program by its id though this build's table lists it as absent", async () => {
    expect(programTable("testnet")[NAMES_PROGRAM].present).toBe(false);
    expect((await read({ reserved: ["kalux"] })).state).toEqual({ ok: true, value: "reserved" });
  });

  it("refuses a key that is 0 or not below 2^248 before any request", async () => {
    for (const bad of [0n, 1n << 248n, -1n]) {
      const { explorer, vc, net } = sampleChain({});
      expect(await drive(readReservationState(explorer, bad), vc)).toEqual({ ok: false, reason: "bad_input", problem: "bad_key" });
      expect(net.calls).toHaveLength(0);
    }
  });

  it("a stored value the program could not have written is bad_value, never a state", async () => {
    const k = literal("kalux");
    expect((await read({}, "kalux", { [`reserved/${k}`]: [json("false")] })).state).toMatchObject({ ok: false, reason: "bad_value" });
    expect((await read({}, "kalux", { [`reserved_for/${k}`]: [json("true")] })).state).toMatchObject({ ok: false, reason: "bad_value" });
    expect((await read({}, "kalux", { [`owner_of/${k}`]: [json("12field")] })).state).toMatchObject({ ok: false, reason: "bad_value" });
  });

  it("a read that fails is that failure, at whichever of the three it happens, never free", async () => {
    const k = literal("kalux");
    for (const mapping of ["reserved", "reserved_for", "owner_of"]) {
      const { state } = await read({}, "kalux", { [`${mapping}/${k}`]: [status(404)] });
      expect(state, mapping).toMatchObject({ ok: false, reason: "http_error", status: 404 });
    }
  });
});

describe("the batch file of the app's list", () => {
  it("holds the 13,678 names in 855 batches, the app's own words first, each line what the binding hands the wallet", async () => {
    const built = await buildReservationBatchFile();
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const file = built.value;
    const order = appReservationOrder();
    const batches = appReservationBatches();
    expect(batches.ok).toBe(true);
    if (!batches.ok) return;
    expect(order).toHaveLength(13_678);
    expect(file.keys).toBe(13_678);
    expect(file.batches).toHaveLength(855);
    expect(file.batches.flatMap((b) => b.names)).toEqual([...order]);
    // The app's own words fill the first batches, before any business name.
    const words = appReservedWords();
    expect(words).toHaveLength(52);
    expect(file.batches.flatMap((b) => b.names).slice(0, words.length)).toEqual([...words]);
    expect(file.batches[0]!.names![0]).toBe("kalux");
    // The file: one line a batch, each exactly the one input of the binding's call.
    const lines = file.text.split("\n");
    expect(lines.pop()).toBe("");
    expect(lines).toHaveLength(855);
    const all = new Set<bigint>();
    file.batches.forEach((batch, i) => {
      expect(batch.number).toBe(i + 1);
      expect(batch.keys.length).toBeGreaterThanOrEqual(1);
      expect(batch.keys.length).toBeLessThanOrEqual(RESERVE_BATCH);
      expect(batch.keys.length).toBe(i === 854 ? 14 : 16);
      const call = reserveManyInputs(batches.value[i]!);
      expect(call.ok && call.value.inputs).toEqual([lines[i]]);
      batch.keys.forEach((key, slot) => {
        expect(key).not.toBe(0n);
        expect(key).toBe(keyOf(batch.names![slot]!));
        all.add(key);
      });
    });
    expect(all.size).toBe(13_678);
    expect(/^[\x20-\x7e\n]+$/.test(file.text)).toBe(true);
    // The printed hash is the SHA-256 of the file's bytes, and the manifest names it.
    expect(file.sha256).toBe(await sha256Hex(file.text));
    expect(file.manifestSha256).toBe(await sha256Hex(file.manifest));
    const manifest = JSON.parse(file.manifest) as { program: string; function: string; sha256: string; names: number; batches: number; batch_size: number; file: string; batch: Record<string, { names: string[]; keys: string[] }> };
    expect(manifest.program).toBe(NAMES_PROGRAM);
    expect(Object.keys(FUNCTIONS[NAMES_PROGRAM])).toContain(manifest.function);
    expect(manifest).toMatchObject({ format: 1, sha256: file.sha256, names: 13_678, batches: 855, batch_size: 16, file: BATCH_FILE_NAME });
    expect(Object.keys(manifest.batch)).toEqual(file.batches.map((b) => String(b.number)));
    expect(manifest.batch["1"]!.names[0]).toBe("kalux");
    expect(manifest.batch["855"]!.keys).toEqual(file.batches[854]!.keys.map((k) => `${k}field`));
  });

  it("written twice it is the same bytes, file and manifest", async () => {
    const one = await buildReservationBatchFile();
    const two = await buildReservationBatchFile();
    expect(one.ok && two.ok).toBe(true);
    if (!one.ok || !two.ok) return;
    expect(two.value.text === one.value.text).toBe(true);
    expect(two.value.manifest === one.value.manifest).toBe(true);
    expect(two.value.sha256).toBe(one.value.sha256);
    expect(two.value.manifestSha256).toBe(one.value.manifestSha256);
  });

  it("reads back as itself, alone and with its manifest", async () => {
    const built = await buildReservationBatchFile();
    if (!built.ok) throw new Error("not built");
    const alone = await verifyBatchFile(built.value.text, { expect: built.value.sha256 });
    expect(alone.ok && alone.value.batches.map((b) => b.keys)).toEqual(built.value.batches.map((b) => b.keys));
    expect(alone.ok && alone.value.batches.every((b) => b.names === null)).toBe(true);
    const named = await verifyBatchFile(built.value.text, { manifest: built.value.manifest, expect: built.value.sha256 });
    expect(named.ok && named.value.batches).toEqual(built.value.batches);
  });
});

describe("the format, on a small list", () => {
  it("is exactly this text", async () => {
    const built = await buildBatchFile([["kalux", "abc"]]);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    // The keys of "kalux" and "abc" are the vectors of name_key.test.ts, which the names program's own tests assert too.
    const kalux = "76993510506104957914822134448200441275707179168022897948396624213565469632field";
    const abc = "347245478966234107304975183624799480131000846743421429385827536751456574004field";
    expect(built.value.text).toBe(`[${kalux}, ${abc}${", 0field".repeat(14)}]\n`);
    expect(built.value.manifest).toBe(
      [
        "{",
        '  "format": 1,',
        `  "program": "${NAMES_PROGRAM}",`,
        `  "function": "${Object.keys(FUNCTIONS[NAMES_PROGRAM]).find((f) => f.endsWith("_many"))}",`,
        '  "batch_size": 16,',
        '  "names": 2,',
        '  "batches": 1,',
        `  "file": "${BATCH_FILE_NAME}",`,
        `  "sha256": "${built.value.sha256}",`,
        '  "batch": {',
        `    "1": { "names": ["kalux", "abc"], "keys": ["${kalux}", "${abc}"] }`,
        "  }",
        "}",
        "",
      ].join("\n"),
    );
    expect(BATCH_FILE_NAME).toBe("reservation_batches.txt");
    expect(MANIFEST_NAME).toBe("reservation_batches.manifest.json");
  });

  it("refuses to write no batches, an empty or overfull batch, a name that is not one, a name twice, and a short batch that is not the last", async () => {
    const problem = async (batches: readonly (readonly string[])[]) => {
      const built = await buildBatchFile(batches);
      return built.ok ? null : built.reason.problem;
    };
    expect(await problem([])).toBe("no_batches");
    expect(await problem([[]])).toBe("bad_batch");
    expect(await problem([sampleNames(17)])).toBe("bad_batch");
    expect(await problem([["Not A Name"]])).toBe("bad_batch");
    expect(await problem([["kalux", "kalux"]])).toBe("duplicate_name");
    expect(await problem([sampleNames(16), ["sample-3"]])).toBe("duplicate_name");
    expect(await problem([sampleNames(15), ["sample-99"]])).toBe("short_batch");
    expect(await problem([sampleNames(16), ["sample-99"]])).toBeNull();
  });
});

describe("a batch file that was changed fails its check", () => {
  const problemOf = async (text: unknown, options: { manifest?: string; expect?: string } = {}) => {
    const r = await verifyBatchFile(text, options);
    return r.ok ? null : r.reason.problem;
  };

  it("one digit of one key: the SHA-256 differs from the expected one and from the manifest's", async () => {
    const file = await sampleFile(40);
    const at = file.text.indexOf("field") - 1;
    const digit = file.text[at] === "1" ? "2" : "1";
    const tampered = `${file.text.slice(0, at)}${digit}${file.text.slice(at + 1)}`;
    expect(tampered).not.toBe(file.text);
    expect(await sha256Hex(tampered)).not.toBe(file.sha256);
    expect(await problemOf(tampered, { expect: file.sha256 })).toBe("sha256_differs");
    expect(await problemOf(tampered, { manifest: file.manifest })).toBe("manifest_sha256_differs");
    expect(await problemOf(file.text, { expect: file.sha256, manifest: file.manifest })).toBeNull();
    expect(await problemOf(file.text, { expect: "0".repeat(64) })).toBe("sha256_differs");
    expect(await problemOf(file.text, { expect: file.sha256.toUpperCase() })).toBe("bad_expected_sha256");
  });

  it("a line dropped, moved or added", async () => {
    const file = await sampleFile(40);
    const lines = file.text.slice(0, -1).split("\n");
    expect(await problemOf(`${[lines[0], lines[2]].join("\n")}\n`, { expect: file.sha256 })).toBe("sha256_differs");
    expect(await problemOf(`${[lines[1], lines[0], lines[2]].join("\n")}\n`, { expect: file.sha256 })).toBe("sha256_differs");
    expect(await problemOf(`${[lines[2], lines[0], lines[1]].join("\n")}\n`)).toBe("short_batch");
    expect(await problemOf(`${[...lines, lines[0]].join("\n")}\n`)).toBe("short_batch");
    expect(await problemOf(`${[lines[0], lines[0]].join("\n")}\n`)).toBe("duplicate_key");
  });

  it("any other way of writing the same keys", async () => {
    const file = await sampleFile(3);
    const line = file.text.slice(0, -1);
    expect(parseBatchFile(file.text).ok).toBe(true);
    const refused: [unknown, string][] = [
      ["", "empty"],
      [null, "empty"],
      [line, "line_endings"],
      [`${line}\r\n`, "line_endings"],
      [`${line}\n\n`, "line_endings"],
      [`\n${line}\n`, "line_endings"],
      [` ${line}\n`, "bad_line"],
      [`${line} \n`, "bad_line"],
      [`${line.replaceAll(", ", ",")}\n`, "bad_line"],
      [`${line.replace("[", "[0")}\n`, "bad_line"],
      [`${line.replace(", 0field]", "]")}\n`, "bad_line"],
      [`${line.replace("]", ", 0field]")}\n`, "bad_line"],
      [`${line.replace("field", "u64")}\n`, "bad_line"],
      [`${line.replace("field", "field.public")}\n`, "bad_line"],
      [`# the reserved list\n${line}\n`, "bad_line"],
      [`[${Array.from({ length: 16 }, () => "0field").join(", ")}]\n`, "no_keys"],
      [`[0field, ${literal("sample-1")}${", 0field".repeat(14)}]\n`, "hole"],
      [`[${1n << 248n}field${", 0field".repeat(15)}]\n`, "bad_key"],
      [`[${literal("sample-1")}, ${literal("sample-1")}${", 0field".repeat(14)}]\n`, "duplicate_key"],
    ];
    for (const [text, problem] of refused) expect(await problemOf(text), JSON.stringify(text)).toBe(problem);
  });

  it("a manifest that is not this file's", async () => {
    const file = await sampleFile(20);
    const other = await sampleFile(21);
    const edit = (change: (m: { names: number; batches: number; sha256: string; batch: Record<string, { names: string[]; keys: string[] }> } & Record<string, unknown>) => void) => {
      const m = JSON.parse(file.manifest) as Parameters<typeof change>[0];
      change(m);
      return JSON.stringify(m);
    };
    expect(await problemOf(file.text, { manifest: other.manifest })).toBe("manifest_sha256_differs");
    expect(await problemOf(file.text, { manifest: "not json" })).toBe("bad_manifest");
    expect(await problemOf(file.text, { manifest: "[]" })).toBe("bad_manifest");
    expect(await problemOf(file.text, { manifest: edit((m) => void (m.format = 2)) })).toBe("bad_manifest");
    expect(await problemOf(file.text, { manifest: edit((m) => void (m.extra = 1)) })).toBe("bad_manifest");
    expect(await problemOf(file.text, { manifest: edit((m) => void delete m.batch["2"]) })).toBe("bad_manifest");
    expect(await problemOf(file.text, { manifest: edit((m) => void (m.names = 19)) })).toBe("manifest_differs");
    // A name that is not the name of the key beside it: the manifest would mislabel what goes on chain.
    expect(await problemOf(file.text, { manifest: edit((m) => void (m.batch["1"]!.names[0] = "kalux")) })).toBe("manifest_differs");
    expect(await problemOf(file.text, { manifest: edit((m) => void (m.batch["1"]!.keys[0] = literal("kalux"))) })).toBe("manifest_differs");
    expect(await problemOf(file.text, { manifest: edit((m) => void m.batch["2"]!.keys.reverse()) })).toBe("manifest_differs");
    expect(await problemOf(file.text, { manifest: edit(() => undefined) })).toBeNull();
  });
});

describe("the checker over a sample chain", () => {
  const names40 = sampleNames(40);
  const check = async (chain: Chain, options: { batches?: readonly Batch[]; faults?: Record<string, readonly Reply[]>; down?: Reply; pageBatches?: number; rounds?: number } = {}) => {
    const file = await sampleFile(40);
    const { explorer, vc, net } = sampleChain(chain, options.faults, options.down);
    const pages: number[] = [];
    const start = vc.now;
    const report: Report = await drive(
      checkReserved({
        explorer,
        batches: options.batches ?? file.batches,
        clock: vc.clock,
        ...(options.pageBatches === undefined ? {} : { pageBatches: options.pageBatches }),
        ...(options.rounds === undefined ? {} : { rounds: options.rounds }),
        onPage: (p) => pages.push(p.lastBatch),
      }),
      vc,
    );
    return { report, net, pages, waited: vc.now - start, file };
  };

  it("every key reserved: done, one request a key, and only GET requests", async () => {
    const { report, net } = await check({ reserved: names40 });
    expect(report).toEqual({ verdict: "done", chosen: [1, 2, 3], keys: 40, read: 40, reserved: 40, kept: [], held: [], missing: [], resend: [], stopped: null, notRead: [] });
    expect(net.calls).toHaveLength(40);
    expect(net.calls.every((c) => (c.init.method ?? "GET") === "GET" && c.init.body === undefined)).toBe(true);
    expect(net.calls.every((c) => c.url.startsWith(`${MAPPINGS}reserved/`))).toBe(true);
    expect(net.maxOpen).toBeLessThanOrEqual(6);
  });

  it("one missing key names its batch, its slot and its name", async () => {
    const { report } = await check({ reserved: names40.filter((n) => n !== "sample-20") });
    expect(report.verdict).toBe("missing");
    expect(report.missing).toEqual([{ batch: 2, slot: 4, key: keyOf("sample-20"), name: "sample-20" }]);
    expect(report.resend).toEqual([2]);
    expect(report).toMatchObject({ read: 40, reserved: 39, stopped: null, notRead: [] });
  });

  it("a batch never sent is missing whole; the batches to send again come in order, once each", async () => {
    const { report } = await check({ reserved: [...names40.slice(0, 15), ...names40.slice(16, 32)] });
    expect(report.verdict).toBe("missing");
    expect(report.resend).toEqual([1, 3]);
    expect(report.missing.map((m) => [m.batch, m.slot])).toEqual([[1, 16], ...Array.from({ length: 8 }, (_, i) => [3, i + 1])]);
  });

  it("a key kept for one account is not missing, and is listed: done", async () => {
    const { report, net } = await check({ reserved: names40.slice(1), kept: ["sample-1"] });
    expect(report.verdict).toBe("done");
    expect(report).toMatchObject({ read: 40, reserved: 39, held: [], missing: [], resend: [] });
    expect(report.kept).toEqual([{ batch: 1, slot: 1, key: keyOf("sample-1"), name: "sample-1" }]);
    // Two requests for the kept key: the second finds it.
    expect(net.calls).toHaveLength(39 + 2);
  });

  it("a key held by an account is listed and not sent again, but it is never done", async () => {
    const { report, net } = await check({ reserved: names40.slice(2), kept: ["sample-1"], held: ["sample-2"] });
    expect(report.verdict).toBe("missing");
    expect(report).toMatchObject({ read: 40, reserved: 38, missing: [], resend: [], stopped: null });
    expect(report.kept).toEqual([{ batch: 1, slot: 1, key: keyOf("sample-1"), name: "sample-1" }]);
    expect(report.held).toEqual([{ batch: 1, slot: 2, key: keyOf("sample-2"), name: "sample-2" }]);
    // Two requests for the kept key, three for the held one.
    expect(net.calls).toHaveLength(38 + 2 + 3);
  });

  it("every key held by a stranger is never done", async () => {
    const { report } = await check({ held: names40 });
    expect(report).toMatchObject({ verdict: "missing", read: 40, reserved: 0, missing: [], resend: [], stopped: null });
    expect(report.held).toHaveLength(40);
  });

  it("no batch chosen is could not check, never done, and asks nothing", async () => {
    const { report, net } = await check({ reserved: names40 }, { batches: [] });
    expect(report).toEqual({ verdict: "could_not_check", chosen: [], keys: 0, read: 0, reserved: 0, kept: [], held: [], missing: [], resend: [], stopped: { batch: 0, reason: "no_keys", keys: 0 }, notRead: [] });
    expect(net.calls).toHaveLength(0);
  });

  it("reads only the batches chosen", async () => {
    const file = await sampleFile(40);
    const { report, net } = await check({ reserved: names40 }, { batches: [file.batches[1]!] });
    expect(report).toMatchObject({ verdict: "done", chosen: [2], keys: 16, read: 16, reserved: 16 });
    expect(asked(net).sort()).toEqual(names40.slice(16, 32).map((n) => `reserved/${literal(n)}`).sort());
  });

  it("reads a page of batches at a time, in order", async () => {
    const one = await check({ reserved: names40 }, { pageBatches: 1 });
    expect(one.pages).toEqual([1, 2, 3]);
    // Batch 1's sixteen keys are all asked before any key of batch 2.
    const first16 = new Set(names40.slice(0, 16).map((n) => `reserved/${literal(n)}`));
    expect(asked(one.net).slice(0, 16).every((a) => first16.has(a))).toBe(true);
    const two = await check({ reserved: names40 }, { pageBatches: 2 });
    expect(two.pages).toEqual([2, 3]);
    expect((await check({ reserved: names40 })).pages).toEqual([3]);
  });

  it("a read the explorer fails at first is tried again by the client, and the answer is still done", async () => {
    const k = `reserved/${literal("sample-7")}`;
    const { report, net, waited } = await check({ reserved: names40 }, { faults: { [k]: [status(503), "network_error"] } });
    expect(report.verdict).toBe("done");
    expect(asked(net).filter((a) => a === k)).toHaveLength(3);
    expect(waited).toBeGreaterThan(0);
  });

  it("a read that fails through every attempt is asked again in a later round, after a wait", async () => {
    const k = `reserved/${literal("sample-7")}`;
    // Four failed attempts are one whole read of the client; the fifth request is round two.
    const { report, net, waited } = await check({ reserved: names40 }, { faults: { [k]: [status(503), status(503), status(503), status(503)] } });
    expect(report).toMatchObject({ verdict: "done", read: 40, reserved: 40, stopped: null });
    expect(asked(net).filter((a) => a === k)).toHaveLength(5);
    expect(waited).toBeGreaterThanOrEqual(5_000);
  });

  it("waits as long as the explorer asks when it limits the rate", async () => {
    const k = `reserved/${literal("sample-7")}`;
    const { report, waited } = await check({ reserved: names40 }, { faults: { [k]: [status(429, { "retry-after": "20" })] } });
    expect(report.verdict).toBe("done");
    expect(waited).toBeGreaterThanOrEqual(20_000);
  });

  it("an explorer that never answers is could not check, never done, and the rest is not read", async () => {
    for (const down of [status(500), "network_error", "hang"] satisfies Reply[]) {
      const { report, pages } = await check({ reserved: names40 }, { down, pageBatches: 1, rounds: 2 });
      expect(report.verdict, JSON.stringify(down)).toBe("could_not_check");
      expect(report).toMatchObject({ read: 0, reserved: 0, missing: [], resend: [], notRead: [1, 2, 3] });
      expect(report.stopped).toMatchObject({ batch: 1, keys: 16 });
      expect(["server_error", "network", "timeout", "unavailable"]).toContain(report.stopped!.reason);
      expect(pages).toEqual([]);
    }
  });

  it("one key that cannot be read makes the whole answer could not check, with what was read still reported", async () => {
    const k = `reserved/${literal("sample-20")}`;
    const { report, pages } = await check({ reserved: names40.filter((n) => n !== "sample-3") }, { faults: { [k]: [status(500)].flatMap((r) => Array.from({ length: 40 }, () => r)) }, pageBatches: 1, rounds: 2 });
    expect(report.verdict).toBe("could_not_check");
    expect(report.stopped).toEqual({ batch: 2, reason: "server_error", status: 500, keys: 1 });
    expect(report.notRead).toEqual([2, 3]);
    expect(pages).toEqual([1]);
    // Batch 1 was read in full, and its missing key is still named; batch 2's other fifteen were read too.
    expect(report.missing).toEqual([{ batch: 1, slot: 3, key: keyOf("sample-3"), name: "sample-3" }]);
    expect(report).toMatchObject({ read: 31, reserved: 30, resend: [1] });
  });

  it("a program that is not on the network (404) ends the check at once: no second round", async () => {
    const { report, net, waited } = await check({}, { down: status(404) });
    expect(report.verdict).toBe("could_not_check");
    expect(report.stopped).toEqual({ batch: 1, reason: "http_error", status: 404, keys: 40 });
    expect(net.calls).toHaveLength(40);
    expect(waited).toBe(0);
  });

  it("a stored value the program could not have written is could not check, never missing", async () => {
    const k = `reserved/${literal("sample-5")}`;
    const { report } = await check({ reserved: names40 }, { faults: { [k]: Array.from({ length: 10 }, () => json("false")) } });
    expect(report.verdict).toBe("could_not_check");
    expect(report.stopped).toMatchObject({ batch: 1, reason: "bad_value", keys: 1 });
    expect(report.missing).toEqual([]);
  });

  it("the whole list, every key reserved: 13,678 of 13,678", async () => {
    const built = await buildReservationBatchFile();
    if (!built.ok) throw new Error("not built");
    const { explorer, net } = testExplorer((url) => (url.startsWith(`${MAPPINGS}reserved/`) ? [json("true")] : [status(500)]));
    const report = await checkReserved({ explorer, batches: built.value.batches, pageBatches: 64 });
    expect(report).toMatchObject({ verdict: "done", keys: 13_678, read: 13_678, reserved: 13_678, missing: [], stopped: null });
    expect(report.chosen).toHaveLength(855);
    expect(new Set(net.calls.map((c) => c.url)).size).toBe(13_678);
  }, 60_000);
});

describe("the two commands", () => {
  /** Files in memory, output kept in lists, the sample chain's fetch and clock. */
  function memoryIo(chain: Chain = {}, files: Record<string, string> = {}, down?: Reply) {
    const { vc, net } = sampleChain(chain, {}, down);
    const disk = new Map(Object.entries(files));
    const out: string[] = [];
    const err: string[] = [];
    const io: Io = {
      readFile: async (path) => disk.get(path) ?? null,
      writeFile: async (path, text) => void disk.set(path, text),
      out: (line) => void out.push(line),
      err: (line) => void err.push(line),
      fetch: net.fetch,
      clock: vc.clock,
      random: () => 0.5,
    };
    return { io, disk, out, err, vc, net };
  }

  describe("reservation_batches", () => {
    it("with no argument prints the counts and the SHA-256, and writes nothing", async () => {
      const built = await buildReservationBatchFile();
      if (!built.ok) throw new Error("not built");
      const { io, disk, out, net } = memoryIo();
      expect(await reservationBatches([], io)).toBe(0);
      expect(out).toContain("names: 13678 (the app's own words first: 52)");
      expect(out).toContain("batches: 855 (854 of 16 and a last one of 14)");
      expect(out).toContain(`sha256: ${built.value.sha256}`);
      expect(out).toContain(`manifest sha256: ${built.value.manifestSha256}`);
      expect(disk.size).toBe(0);
      expect(net.calls).toHaveLength(0);
    });

    it("--out writes the file and its manifest; run twice, the bytes are the same", async () => {
      const a = memoryIo();
      const b = memoryIo();
      expect(await reservationBatches(["--out", "one"], a.io)).toBe(0);
      expect(await reservationBatches(["--out", "two/"], b.io)).toBe(0);
      expect([...a.disk.keys()].sort()).toEqual([`one/${MANIFEST_NAME}`, `one/${BATCH_FILE_NAME}`]);
      expect(b.disk.get(`two/${BATCH_FILE_NAME}`) === a.disk.get(`one/${BATCH_FILE_NAME}`)).toBe(true);
      expect(b.disk.get(`two/${MANIFEST_NAME}`) === a.disk.get(`one/${MANIFEST_NAME}`)).toBe(true);
      const printed = a.out.find((l) => l.startsWith("sha256: "))!.slice("sha256: ".length);
      expect(printed).toBe(await sha256Hex(a.disk.get(`one/${BATCH_FILE_NAME}`)!));
      expect(a.out.map((l) => l.replace("one/", "two/"))).toEqual(b.out);
      expect(a.net.calls).toHaveLength(0);
    });

    it("--expect with another SHA-256 writes nothing and exits 1; with the right one it writes", async () => {
      const { io, disk, out } = memoryIo();
      expect(await reservationBatches(["--out", "one", "--expect", "0".repeat(64)], io)).toBe(1);
      expect(disk.size).toBe(0);
      expect(out.join("\n")).toMatch(/^not written: The batch file's SHA-256 is [0-9a-f]{64}, not the expected 0{64}\.$/);
      const built = await buildReservationBatchFile();
      if (!built.ok) throw new Error("not built");
      expect(await reservationBatches(["--out", "one", "--expect", built.value.sha256], io)).toBe(0);
      expect(disk.size).toBe(2);
    });

    it("--verify accepts the file this checkout writes, and refuses a changed one or another list", async () => {
      const written = memoryIo();
      await reservationBatches(["--out", "d"], written.io);
      const file = written.disk.get(`d/${BATCH_FILE_NAME}`)!;
      const manifest = written.disk.get(`d/${MANIFEST_NAME}`)!;

      const good = memoryIo({}, { [`d/${BATCH_FILE_NAME}`]: file, [`d/${MANIFEST_NAME}`]: manifest });
      expect(await reservationBatches(["--verify", `d/${BATCH_FILE_NAME}`], good.io)).toBe(0);
      expect(good.out).toContain("manifest: agrees with the file");
      expect(good.out.at(-1)).toBe("verified: this is the batch file this checkout writes");

      const alone = memoryIo({}, { f: file });
      expect(await reservationBatches(["--verify", "f"], alone.io)).toBe(0);
      expect(alone.out).toContain("manifest: none read");

      // The last two lines swapped: still well formed, but not the reviewed order.
      const lines = file.slice(0, -1).split("\n");
      const moved = `${[...lines.slice(0, 852), lines[853], lines[852], lines[854]].join("\n")}\n`;
      const changed = memoryIo({}, { f: moved });
      expect(await reservationBatches(["--verify", "f"], changed.io)).toBe(1);
      expect(changed.out.join("\n")).toMatch(/^not verified: the file is well formed, but it is not the one this checkout writes/);

      const stale = memoryIo({}, { [`d/${BATCH_FILE_NAME}`]: moved, [`d/${MANIFEST_NAME}`]: manifest });
      expect(await reservationBatches(["--verify", `d/${BATCH_FILE_NAME}`], stale.io)).toBe(1);
      expect(stale.out.join("\n")).toMatch(/^not verified: The manifest is for a file with SHA-256/);

      const other = memoryIo({}, { f: (await sampleFile(20)).text });
      expect(await reservationBatches(["--verify", "f"], other.io)).toBe(1);

      const cut = memoryIo({}, { f: file.slice(0, -40) });
      expect(await reservationBatches(["--verify", "f"], cut.io)).toBe(1);
      expect(cut.out.join("\n")).toMatch(/^not verified: /);
    });

    it("a file it cannot read, and arguments it does not know, are exit 2 with nothing written", async () => {
      const runs: string[][] = [["--verify", "absent"], ["--verify", "f", "--manifest", "absent"], ["--frobnicate", "1"], ["--out"], ["--out", "a", "--out", "b"], ["--out", "a", "--verify", "f"], ["--manifest", "m"], ["--expect", "abc"], ["stray"]];
      for (const argv of runs) {
        const { io, disk, out } = memoryIo({}, { f: (await sampleFile(3)).text });
        expect(await reservationBatches(argv, io), argv.join(" ")).toBe(2);
        expect(disk.size).toBe(1);
        expect(out.join("\n")).not.toMatch(/verified: this is/);
      }
      const help = memoryIo();
      expect(await reservationBatches(["--help"], help.io)).toBe(0);
      expect(help.out.join("\n")).toMatch(/Takes no key and uses no network\./);
    });
  });

  describe("check_reserved", () => {
    const names40 = sampleNames(40);
    const filesOf = async () => {
      const file = await sampleFile(40);
      return { file, files: { [`d/${BATCH_FILE_NAME}`]: file.text, [`d/${MANIFEST_NAME}`]: file.manifest } };
    };
    const run = async (argv: string[], chain: Chain, down?: Reply, extra: Record<string, string> = {}) => {
      const { file, files } = await filesOf();
      const m = memoryIo(chain, { ...files, ...extra }, down);
      const code = await settle(checkReservedCommand(["--file", `d/${BATCH_FILE_NAME}`, "--expect", file.sha256, ...argv], m.io), m.vc);
      return { code, file, ...m };
    };

    it("every key reserved: done, exit 0", async () => {
      const { code, out, err, file } = await run([], { reserved: names40 });
      expect(code).toBe(0);
      expect(out).toEqual([
        "network: testnet",
        `batch file sha256: ${file.sha256}`,
        "batches: 1-3 (3 of 3)",
        "keys read: 40 of 40",
        "reserved: 40 of 40",
        "kept for one account: 0",
        "held by an account: 0",
        "missing: 0",
        "verdict: done",
      ]);
      expect(err).toEqual(["read batches 1 to 3 (page 1 of 1): 40 keys read, 0 missing"]);
    });

    it("keys missing: exit 1, the batches to send again in the form --batches takes, and a report", async () => {
      const chain = { reserved: names40.filter((n) => !["sample-1", "sample-20", "sample-40"].includes(n)), kept: ["sample-1"] };
      const { code, out, disk, file } = await run(["--report", "r.json"], chain);
      expect(code).toBe(1);
      expect(out).toContain("reserved: 37 of 40");
      expect(out).toContain("kept for one account in batch 1: slot 1 (sample-1)");
      expect(out).toContain("missing in batch 2: slot 4 (sample-20)");
      expect(out).toContain("missing in batch 3: slot 8 (sample-40)");
      expect(out).toContain("resend: 2-3");
      expect(out.at(-1)).toBe("verdict: missing");
      const report = JSON.parse(disk.get("r.json")!) as Record<string, unknown>;
      expect(report).toEqual({
        verdict: "missing",
        network: "testnet",
        sha256: file.sha256,
        batches_in_file: 3,
        chosen: "1-3",
        keys: 40,
        read: 40,
        reserved: 37,
        kept: [{ batch: 1, slot: 1, key: literal("sample-1"), name: "sample-1" }],
        held: [],
        missing: [
          { batch: 2, slot: 4, key: literal("sample-20"), name: "sample-20" },
          { batch: 3, slot: 8, key: literal("sample-40"), name: "sample-40" },
        ],
        resend: [2, 3],
        stopped: null,
        not_read: [],
      });
      // Asking for exactly those batches again reads exactly their keys.
      const again = await run(["--batches", "2-3"], chain);
      expect(again.code).toBe(1);
      expect(again.out).toContain("batches: 2-3 (2 of 3)");
      expect(again.out).toContain("keys read: 24 of 24");
    });

    it("without a manifest the report names batches and slots, not names", async () => {
      const file = await sampleFile(40);
      const m = memoryIo({ reserved: names40.slice(1) }, { f: file.text });
      expect(await settle(checkReservedCommand(["--file", "f", "--expect", file.sha256, "--batches", "1"], m.io), m.vc)).toBe(1);
      expect(m.out).toContain("missing in batch 1: slot 1");
    });

    it("an explorer it cannot read is could not check and exit 2, never done", async () => {
      for (const down of [status(500), "network_error", status(404)] satisfies Reply[]) {
        const { code, out } = await run(["--rounds", "1", "--report", "r.json"], { reserved: names40 }, down);
        expect(code, JSON.stringify(down)).toBe(2);
        expect(out.at(-1)).toBe("verdict: could not check");
        expect(out).not.toContain("verdict: done");
        expect(out).toContain("keys read: 0 of 40");
        expect(out).toContain("not read: 1-3");
      }
      const gone = await run([], {}, status(404));
      expect(gone.out).toContain("stopped at batch 1: 40 keys could not be read (http_error, HTTP 404)");
      expect(gone.out).toContain("the explorer has no such mapping there: the names program may not be deployed on this network");
    });

    it("a batch file that fails its check is could not check, with no request made", async () => {
      const { file } = await filesOf();
      const tampered = file.text.replace("field", "field ");
      const cases: [string[], Record<string, string>][] = [
        [["--file", "t"], { t: tampered }],
        [["--file", "absent"], {}],
        [["--file", "f", "--expect", "0".repeat(64)], { f: file.text }],
        [["--file", "f", "--manifest", "m"], { f: file.text, m: (await sampleFile(39)).manifest }],
        [["--file", "f", "--manifest", "absent"], { f: file.text }],
        [["--expect", "0".repeat(64)], {}],
      ];
      for (const [argv, files] of cases) {
        const m = memoryIo({ reserved: names40 }, files);
        expect(await settle(checkReservedCommand(argv, m.io), m.vc), argv.join(" ")).toBe(2);
        expect(m.out).toEqual(["verdict: could not check"]);
        expect(m.err.length).toBeGreaterThan(0);
        expect(m.net.calls).toHaveLength(0);
      }
    });

    it("every key held by an account: exit 1, said so, and nothing to send again", async () => {
      const { code, out } = await run([], { held: names40 });
      expect(code).toBe(1);
      expect(out).toContain("held by an account: 40");
      expect(out).toContain("missing: 0");
      expect(out).toContain("held by an account in batch 1: slots 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16 (" + names40.slice(0, 16).join(", ") + ")");
      expect(out).toContain("held by an account, not by the reservation: look before opening registration");
      expect(out.some((l) => l.startsWith("resend:"))).toBe(false);
      expect(out.at(-1)).toBe("verdict: missing");
    });

    it("a --file that is not the one this checkout writes is could not check without --expect, and runs with it", async () => {
      const built = await buildReservationBatchFile();
      if (!built.ok) throw new Error("not built");
      const firstLine = `${built.value.text.split("\n")[0]}\n`;
      const words = appReservationOrder().slice(0, RESERVE_BATCH);
      const one = memoryIo({ reserved: words }, { "one/reservation_batches.txt": firstLine });
      expect(await settle(checkReservedCommand(["--file", "one/reservation_batches.txt"], one.io), one.vc)).toBe(2);
      expect(one.out).toEqual(["verdict: could not check"]);
      expect(one.err.join("\n")).toContain(`The batch file is not the one this checkout writes (SHA-256 ${built.value.sha256}); its own is ${await sha256Hex(firstLine)}. Give --expect <sha256> to check it anyway.`);
      expect(one.net.calls).toHaveLength(0);

      // The same file, named by its own SHA-256: checked, and done.
      const named = memoryIo({ reserved: words }, { "one/reservation_batches.txt": firstLine });
      expect(await settle(checkReservedCommand(["--file", "one/reservation_batches.txt", "--expect", await sha256Hex(firstLine)], named.io), named.vc)).toBe(0);
      expect(named.out).toContain("batches: 1 (1 of 1)");
      expect(named.out.at(-1)).toBe("verdict: done");

      // The file this checkout writes needs no --expect.
      const whole = memoryIo({ reserved: words }, { f: built.value.text });
      expect(await settle(checkReservedCommand(["--file", "f", "--batches", "1"], whole.io), whole.vc)).toBe(0);
      expect(whole.out).toContain("batches: 1 (1 of 855)");
    });

    it("with no --file it checks the batches this checkout writes", async () => {
      const built = await buildReservationBatchFile();
      if (!built.ok) throw new Error("not built");
      const words = appReservedWords();
      const m = memoryIo({ reserved: words.filter((w) => w !== "kalux") });
      expect(await settle(checkReservedCommand(["--batches", "1-3", "--expect", built.value.sha256], m.io), m.vc)).toBe(1);
      expect(m.out).toContain(`batch file sha256: ${built.value.sha256}`);
      expect(m.out).toContain("batches: 1-3 (3 of 855)");
      expect(m.out).toContain("missing in batch 1: slot 1 (kalux)");
      expect(m.out).toContain("resend: 1");
    });

    it("reads the other network only when told, and refuses a network it does not know", async () => {
      const { file } = await filesOf();
      const m = memoryIo({}, { f: file.text }, json("true"));
      expect(await settle(checkReservedCommand(["--file", "f", "--expect", file.sha256, "--network", "mainnet", "--batches", "3"], m.io), m.vc)).toBe(0);
      expect(m.out[0]).toBe("network: mainnet");
      expect(m.net.calls.every((c) => c.url.startsWith(BASE.replace("testnet", "mainnet")))).toBe(true);
      for (const argv of [["--network", "devnet"], ["--batches", "0"], ["--batches", "4"], ["--batches", "2-1"], ["--batches", "1,,2"], ["--page", "0"], ["--page", "65"], ["--rounds", "11"], ["--key", "x"], ["--file", "g"], ["--batches"], ["stray"]]) {
        const bad = memoryIo({}, { f: file.text });
        expect(await settle(checkReservedCommand(["--file", "f", "--expect", file.sha256, ...argv], bad.io), bad.vc), argv.join(" ")).toBe(2);
        expect(bad.net.calls).toHaveLength(0);
        expect(bad.out).toEqual([]);
      }
    });

    it("lists at most twenty batches and points to the report for the rest", async () => {
      const built = await buildBatchFile(cut(sampleNames(16 * 25)));
      if (!built.ok) throw new Error("not built");
      const m = memoryIo({}, { f: built.value.text });
      expect(await settle(checkReservedCommand(["--file", "f", "--expect", built.value.sha256, "--page", "25"], m.io), m.vc)).toBe(1);
      expect(m.out.filter((l) => l.startsWith("missing in batch "))).toHaveLength(20);
      expect(m.out).toContain("missing in 5 more batches: see --report");
      expect(m.out).toContain("resend: 1-25");
    });
  });

  it("the batch choices and the ranges read each other", () => {
    expect(chooseBatches("all", 3)).toEqual([1, 2, 3]);
    expect(chooseBatches("3,1-2,2", 3)).toEqual([1, 2, 3]);
    expect(chooseBatches("1-200,305", 855)).toHaveLength(201);
    for (const bad of ["", "0", "4", "1-4", "2-1", "a", "1-", "-1", "1,", "01", " 1", "1 ", "all,1"]) expect(chooseBatches(bad, 3), bad).toBeNull();
    expect(ranges([1, 2, 3, 7, 9, 10])).toBe("1-3,7,9-10");
    expect(ranges([])).toBe("");
    expect(chooseBatches(ranges([1, 2, 3, 7, 9, 10]), 10)).toEqual([1, 2, 3, 7, 9, 10]);
  });
});

describe("the scripts' own files", () => {
  const files = readdirSync(DEPLOY).sort();
  const read = (name: string) => readFileSync(join(DEPLOY, name), "utf8");
  const code = files.filter((f) => f.endsWith(".ts") || f.endsWith(".mjs"));
  const word = (...pieces: string[]) => pieces.join("");
  /** A file's code with its comments taken out. */
  const codeOf = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1");

  it("are the ones the README lists", () => {
    expect(files).toEqual(["README.md", "batch_file.ts", "check_reserved.mjs", "cli.ts", "node_io.ts", "reservation_batches.mjs", "reserved_check.ts", "ts.mjs"]);
    for (const name of files.filter((f) => f !== "README.md")) expect(read("README.md"), name).toContain(`\`${name}\``);
  });

  it("each command file runs a command cli.ts has", async () => {
    const cli = (await import("../../../../scripts/deploy/cli")) as Record<string, unknown>;
    for (const [name, command] of [["reservation_batches.mjs", "reservationBatches"], ["check_reserved.mjs", "checkReservedCommand"]] as const) {
      expect(read(name)).toContain(`await run("${command}");`);
      expect(typeof cli[command]).toBe("function");
    }
  });

  it("take no key: none reads the environment, a prompt, or anything named like a key", () => {
    const banned = [word("process", ".env"), word("PRIVATE", "_KEY"), word("private", "Key"), word("View", "Key"), word("APrivate", "Key"), "readline", word("std", "in"), word("seed", " phrase")];
    for (const name of code) for (const b of banned) expect(codeOf(read(name)).includes(b), `${name} mentions ${b}`).toBe(false);
  });

  it("send nothing: no child process, no socket, no method but the client's GET, and the global fetch in node_io.ts only", () => {
    const banned = [word("child", "_process"), word("node:", "net"), word("node:", "http"), word("node:", "tls"), word("node:", "dgram"), word("Web", "Socket"), word("XMLHttp", "Request"), word("send", "Beacon"), word('"PO', 'ST"'), word('"PU', 'T"'), word("method", ":")];
    for (const name of code) {
      const text = codeOf(read(name));
      for (const b of banned) expect(text.includes(b), `${name} mentions ${b}`).toBe(false);
      expect(/\bhttps?:\/\//.test(text), `${name} writes a web address`).toBe(false);
      if (name !== "node_io.ts") expect(new RegExp(`(?<![A-Za-z.])${word("fet", "ch")}\\s*\\(|globalThis\\.${word("fet", "ch")}`).test(text), `${name} calls the global fetch`).toBe(false);
    }
    // Only the checker's command builds an explorer client; the batch writer has no way to the network.
    for (const name of code.filter((f) => f !== "cli.ts")) expect(codeOf(read(name)).includes("createExplorer"), name).toBe(false);
    expect(codeOf(read("batch_file.ts"))).not.toMatch(/Explorer|io\./);
  });

  it("write no program name and no function name: both come from this package's tables", () => {
    const functions = Object.values(FUNCTIONS).flatMap((table) => Object.keys(table)).filter((f) => f.includes("_"));
    for (const name of code) {
      const text = codeOf(read(name));
      expect(/kalux_[a-z]+_v\d+/.test(text), name).toBe(false);
      expect(/\.aleo\b/.test(text), name).toBe(false);
      for (const f of functions) expect(new RegExp(`["'\`]${f}["'\`]`).test(text), `${name} writes ${f}`).toBe(false);
    }
  });

  it("import only Node, each other and the two packages below, by path", () => {
    const allowed = /^(node:(fs|fs\/promises|path|url|module)|\.\/[a-z_]+(\.mjs)?|\.\.\/\.\.\/packages\/(core|chain)\/src\/index)$/;
    for (const name of code) {
      const targets = [...read(name).matchAll(/(?:from\s+|import\s*\(\s*)["']([^"']+)["']/g)].map((m) => m[1]!);
      for (const target of targets) expect(allowed.test(target), `${name} imports ${target}`).toBe(true);
    }
  });

  it("the real io reads a file that is there and answers null for one that is not", async () => {
    const io = nodeIo();
    expect(await io.readFile(join(DEPLOY, "reservation_batches.mjs"))).toBe(read("reservation_batches.mjs"));
    expect(await io.readFile(join(DEPLOY, "absent.txt"))).toBeNull();
    expect(typeof io.clock.now()).toBe("number");
  });

  it("no name of the app this one was built beside, no long dash, and no word from fishing in a comment, a string or the README", () => {
    const other = new RegExp([word("p", "n", "w"), word("h", "e", "w", "n"), word("proven", " national")].join("|"), "i");
    const dashes = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);
    const fishing = new RegExp(`\\b(${[word("ho", "ok"), word("ba", "it"), word("lu", "re"), word("re", "el"), word("ca", "st"), word("ph", "ish"), word("tack", "le"), word("ca", "tch")].join("|")})(e[sd]|s|ing)?\\b`, "i");
    for (const name of files) {
      const text = read(name);
      expect(other.test(text), name).toBe(false);
      expect(dashes.test(text), name).toBe(false);
      const prose = name.endsWith(".md") ? text : [...text.split("\n").filter((line) => /^\s*(\/\/|\*|\/\*)/.test(line) || /\/\/ /.test(line)), ...[...text.matchAll(/"([^"\n]*)"/g)].map((m) => m[1]!)].join("\n");
      expect(fishing.exec(prose)?.[0] ?? null, name).toBeNull();
    }
  });
});
