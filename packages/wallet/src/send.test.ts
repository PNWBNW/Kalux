// The one write path, against a table where kalux_names_v1 and kalux_jobs_v1 are deployed on
// testnet. The real table says nothing is deployed (send_real.test.ts holds that); here chain's
// deployments are replaced, so chain's own table lists the two. The write path takes no table.
import { type ProgramTable, buildProgramTable } from "@kalux/chain";
import { describe, expect, it, vi } from "vitest";
import { createFakeShield, type FakeScript } from "./fake_wallet";
import type { ShieldPort } from "./port";
import { type WriteRequest, checkRequest, sendWrite, walletIsAsking } from "./send";
import { type Reply, drive, json, status, testExplorer, transactionId } from "./test_support";

const PINS = vi.hoisted(() => ({
  kalux_names_v1: { edition: 1, sha256: "7095c8ac9def705edaff6f2f4a2b5a06acf419ab355970a1d4dc1eb54871e73c" },
  kalux_jobs_v1: { edition: 0, sha256: "bda3f41f31d6b488bcf625aaf5bf7181266ac92530c540a3c9bae5ce8a432c49" },
}));
vi.mock("../../chain/src/deployments", () => ({ DEPLOYMENTS: { testnet: PINS, mainnet: {} } }));

const TABLE: ProgramTable = buildProgramTable("testnet", PINS);
const TEXTS: Record<string, string> = {
  "kalux_names_v1.aleo": "program kalux_names_v1.aleo;\n",
  "kalux_jobs_v1.aleo": "program kalux_jobs_v1.aleo;\n",
};
const EDITIONS: Record<string, number> = { "kalux_names_v1.aleo": 1, "kalux_jobs_v1.aleo": 0 };
const OTHER_ADDRESS = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";

type Chain = { edition?: Record<string, Reply>; tx?: Record<string, readonly Reply[]>; onEdition?: () => void };

function setup(script: FakeScript = {}, chain: Chain = {}) {
  const fake = createFakeShield({ execute: [{ value: { transactionId: transactionId(1) } }], ...script });
  const executedBeforeEditionRead: number[] = [];
  const { explorer, vc, net } = testExplorer((url) => {
    const m = /\/program\/([a-z0-9_]+\.aleo)(\/latest_edition)?$/.exec(url);
    if (m) {
      executedBeforeEditionRead.push(fake.calls.execute.length);
      chain.onEdition?.();
      const id = m[1]!;
      if (m[2]) return [chain.edition?.[id] ?? (id in EDITIONS ? json(EDITIONS[id]) : status(404))];
      return [id in TEXTS ? json(TEXTS[id]) : status(404)];
    }
    const t = /\/transaction\/confirmed\/(at1[a-z0-9]+)$/.exec(url);
    if (t) return chain.tx?.[t[1]!] ?? [json({ status: "accepted", type: "execute" })];
    return [status(404)];
  });
  return { fake, explorer, vc, net, executedBeforeEditionRead };
}

async function connected(fake: ReturnType<typeof createFakeShield>) {
  await fake.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, []);
  return fake;
}

const REGISTER: WriteRequest = { program: "kalux_names_v1", function: "register", inputs: ["1234field", "1u8", "3u8"], fee: "private", touches: [] };

const fields = (n: number) => `[${Array.from({ length: n }, (_, i) => `${i}field`).join(", ")}]`;
const POST: WriteRequest<"kalux_jobs_v1"> = {
  program: "kalux_jobs_v1",
  function: "post",
  inputs: [
    "7field",
    "1234field",
    "{ work_kind: 1u8, place: 2u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 3u8 }",
    "[2field, 3field]",
    `{ alg: 1u8, length: 1184u16, words: ${fields(51)} }`,
    "10u8",
    `{ length: 12u16, words: ${fields(48)} }`,
    "5001200u32",
  ],
  fee: "public",
  touches: ["kalux_jobs_v1"],
};

describe("the write path, when every check passes", () => {
  it("checks the editions, asks Shield once with the program id and fee, and follows to accepted", async () => {
    const { fake, explorer, vc, net, executedBeforeEditionRead } = setup();
    await connected(fake);
    const stages: string[] = [];
    const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER, { onStage: (s) => stages.push(s) }), vc);
    expect(r).toEqual({ outcome: "accepted", handle: transactionId(1), transactionId: transactionId(1), checked: ["kalux_names_v1"] });
    expect(fake.calls.execute).toEqual([{ program: "kalux_names_v1.aleo", function: "register", inputs: ["1234field", "1u8", "3u8"], privateFee: true }]);
    expect(stages).toEqual(["checking", "asking_wallet", "following"]);
    expect(executedBeforeEditionRead.every((n) => n === 0)).toBe(true);
    expect(net.calls.filter((u) => u.includes("/program/"))).toHaveLength(2);
  });

  it("checks every program the call touches, the table's and the caller's, once each", async () => {
    const { fake, explorer, vc, net } = setup();
    await connected(fake);
    const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, POST), vc);
    expect(r).toMatchObject({ outcome: "accepted", checked: ["kalux_jobs_v1", "kalux_names_v1"] });
    expect(net.calls.filter((u) => u.includes("/program/"))).toHaveLength(4);
    expect(fake.calls.execute[0]).toMatchObject({ program: "kalux_jobs_v1.aleo", function: "post", privateFee: false });
  });

  it("reads the editions fresh for every write", async () => {
    const { fake, explorer, vc, net } = setup();
    await connected(fake);
    await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER), vc);
    await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER), vc);
    expect(net.calls.filter((u) => u.includes("/program/"))).toHaveLength(4);
  });
});

describe("refusals before the wallet is asked", () => {
  const cases: [string, Partial<WriteRequest> | ((r: WriteRequest) => WriteRequest), object][] = [
    ["a program this app does not know", { program: "credits" as never }, { reason: "unknown_program", program: "credits" }],
    ["a function the program does not have", { function: "transfer" as never }, { reason: "unknown_function", function: "transfer" }],
    ["a function its program does not have", { program: "kalux_cards_v1", function: "post" as never }, { reason: "unknown_function" }],
    ["a program absent from the table", { program: "kalux_letters_v1", function: "send" as never, inputs: [] }, { reason: "not_in_table", programs: ["kalux_letters_v1"] }],
    ["a touched program absent from the table", { touches: ["kalux_letters_v1"] }, { reason: "not_in_table", programs: ["kalux_letters_v1"] }],
    ["a touched program this app does not know", { touches: ["credits" as never] }, { reason: "unknown_program", program: "credits" }],
    ["too few inputs", { inputs: ["1234field", "1u8"] }, { reason: "wrong_input_count", expected: 3, found: 2 }],
    ["too many inputs", { inputs: ["1234field", "1u8", "3u8", "4u8"] }, { reason: "wrong_input_count", expected: 3, found: 4 }],
    ["inputs that are not a list", { inputs: "1234field" as never }, { reason: "wrong_input_count" }],
    ["an input that is not text", { inputs: ["1234field", 1 as never, "3u8"] }, { reason: "bad_input", index: 1, name: "kind", problem: "not_text" }],
    ["an input that is not an Aleo value", { inputs: ["1234field", "one", "3u8"] }, { reason: "bad_input", index: 1, problem: "not_a_literal" }],
    ["an input out of its type's range", { inputs: ["1234field", "256u8", "3u8"] }, { reason: "bad_input", index: 1, problem: "out_of_range" }],
    ["an input of the wrong type", { inputs: ["1234field", "1u16", "3u8"] }, { reason: "bad_input", index: 1, problem: "wrong_shape" }],
    ["an input with a visibility", { inputs: ["1234field.public", "1u8", "3u8"] }, { reason: "bad_input", index: 0, problem: "visibility" }],
    ["an input not in chain's one-line form", { inputs: [" 1234field", "1u8", "3u8"] }, { reason: "bad_input", index: 0, problem: "not_canonical" }],
    ["a fee choice that is neither public nor private", { fee: "free" as never }, { reason: "bad_fee_choice" }],
  ];

  for (const [what, change, expected] of cases) {
    it(`refuses ${what}`, async () => {
      const { fake, explorer, vc, net } = setup();
      await connected(fake);
      const request = typeof change === "function" ? change(REGISTER) : ({ ...REGISTER, ...change } as WriteRequest);
      const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request), vc);
      expect(r).toMatchObject({ outcome: "refused", ...expected });
      expect(fake.calls.execute).toEqual([]);
      expect(net.calls).toEqual([]);
    });
  }

  it("refuses a struct input with its members out of order, and an array of the wrong length", async () => {
    const { fake, explorer, vc } = setup();
    await connected(fake);
    const swapped = [...POST.inputs];
    swapped[2] = "{ place: 2u8, work_kind: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 3u8 }";
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, { ...POST, inputs: swapped }), vc)).toMatchObject({ outcome: "refused", reason: "bad_input", index: 2, name: "facts", problem: "wrong_shape" });
    const short = [...POST.inputs];
    short[6] = `{ length: 12u16, words: ${fields(47)} }`;
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, { ...POST, inputs: short }), vc)).toMatchObject({ outcome: "refused", reason: "bad_input", index: 6, problem: "wrong_shape" });
    expect(fake.calls.execute).toEqual([]);
  });

  it("refuses when Shield is not connected, without reading the chain", async () => {
    const { fake, explorer, vc, net } = setup();
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER), vc)).toEqual({ outcome: "refused", reason: "not_connected" });
    expect(net.calls).toEqual([]);
  });

  it("refuses when Shield is on another network", async () => {
    const { fake, explorer, vc, net } = setup();
    await connected(fake);
    fake.moveNetwork("mainnet");
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER), vc)).toEqual({ outcome: "refused", reason: "wrong_network", expected: "testnet", found: "mainnet" });
    expect(fake.calls.execute).toEqual([]);
    expect(net.calls).toEqual([]);
  });

  it("refuses when a program's edition differs from its pin, and never asks the wallet", async () => {
    const { fake, explorer, vc } = setup({}, { edition: { "kalux_names_v1.aleo": json(2) } });
    await connected(fake);
    const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, POST), vc);
    expect(r).toEqual({ outcome: "refused", reason: "edition_mismatch", problems: [{ program: "kalux_names_v1", reason: "wrong_edition", expected: 1, found: 2 }] });
    expect(fake.calls.execute).toEqual([]);
  });

  it("refuses when the editions cannot be read, and never asks the wallet", async () => {
    const { fake, explorer, vc } = setup({}, { edition: { "kalux_names_v1.aleo": status(503) } });
    await connected(fake);
    const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER), vc);
    expect(r).toMatchObject({ outcome: "refused", reason: "edition_unreadable", problems: [{ program: "kalux_names_v1", reason: "read_failed" }] });
    expect(fake.calls.execute).toEqual([]);
  });

  it("refuses when the explorer cannot be reached at all", async () => {
    const fake = await connected(createFakeShield({ execute: [{ value: { transactionId: transactionId(1) } }] }));
    const { explorer, vc } = testExplorer(() => ["network_error"]);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER), vc)).toMatchObject({ outcome: "refused", reason: "edition_unreadable" });
    expect(fake.calls.execute).toEqual([]);
  });

  it("refuses an admin-only function unless the caller says it is the admin", async () => {
    const { fake, explorer, vc, net } = setup();
    await connected(fake);
    const reserve: WriteRequest = { program: "kalux_names_v1", function: "reserve", inputs: ["1234field"], fee: "public", touches: [] };
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, reserve), vc)).toEqual({ outcome: "refused", reason: "admin_only", function: "reserve" });
    expect(net.calls).toEqual([]);
    expect(fake.calls.execute).toEqual([]);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, reserve, { allowAdmin: true }), vc)).toMatchObject({ outcome: "accepted" });
    expect(fake.calls.execute[0]).toMatchObject({ program: "kalux_names_v1.aleo", function: "reserve" });
  });

  it("refuses when Shield disconnects while the editions are read", async () => {
    let fakeRef: ReturnType<typeof createFakeShield> | null = null;
    const { fake, explorer, vc } = setup({}, { onEdition: () => fakeRef?.dropConnection() });
    fakeRef = await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER), vc)).toEqual({ outcome: "refused", reason: "not_connected" });
    expect(fake.calls.execute).toEqual([]);
  });

  it("refuses when the account changes while the editions are read", async () => {
    let address = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
    const { fake, explorer, vc } = setup({}, { onEdition: () => (address = OTHER_ADDRESS) });
    await connected(fake);
    const port = new Proxy(fake, { get: (t, p) => (p === "account" ? { address } : Reflect.get(t, p, t)) }) as ShieldPort;
    expect(await drive(sendWrite({ port, explorer, clock: vc.clock }, REGISTER), vc)).toEqual({ outcome: "refused", reason: "account_changed" });
    expect(fake.calls.execute).toEqual([]);
  });

  it("refuses when cancelled before the wallet is asked", async () => {
    const { fake, explorer, vc } = setup();
    await connected(fake);
    const c = new AbortController();
    c.abort();
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER, { signal: c.signal }), vc)).toEqual({ outcome: "refused", reason: "cancelled" });
    const d = new AbortController();
    const { fake: f2, explorer: e2, vc: v2 } = setup({}, { onEdition: () => d.abort() });
    await connected(f2);
    expect(await drive(sendWrite({ port: f2, explorer: e2, clock: v2.clock }, REGISTER, { signal: d.signal }), v2)).toEqual({ outcome: "refused", reason: "cancelled" });
    expect(fake.calls.execute).toEqual([]);
    expect(f2.calls.execute).toEqual([]);
  });

  it("refuses a request that is not an object, without throwing", async () => {
    const { fake, explorer, vc } = setup();
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, null as never), vc)).toMatchObject({ outcome: "refused", reason: "unknown_program" });
  });
});

describe("what the wallet answers", () => {
  const ask = async (script: FakeScript) => {
    const { fake, explorer, vc } = setup(script);
    await connected(fake);
    return { r: await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER), vc), fake };
  };

  it("the person declines: nothing sent", async () => {
    const { r } = await ask({ execute: [{ error: "User rejected the transaction", name: "WalletTransactionError" }] });
    expect(r).toEqual({ outcome: "not_sent", reason: "declined", message: "User rejected the transaction", checked: ["kalux_names_v1"] });
  });

  it("Shield was not granted the program at connect: nothing sent", async () => {
    const { r } = await ask({ execute: [{ error: "kalux_names_v1.aleo is not in the allowed programs, request it when connect" }] });
    expect(r).toMatchObject({ outcome: "not_sent", reason: "program_not_allowed" });
  });

  it("another failure: whether anything was sent is not known", async () => {
    const { r } = await ask({ execute: [{ error: "Proving service unreachable" }] });
    expect(r).toMatchObject({ outcome: "wallet_error", message: "Proving service unreachable" });
  });

  it("no handle at all", async () => {
    const { r } = await ask({ execute: [{ value: { transactionId: "" } }] });
    expect(r).toMatchObject({ outcome: "wallet_error" });
  });

  it("a wallet that throws instead of rejecting still gives a result", async () => {
    const { fake, explorer, vc } = setup();
    await connected(fake);
    const port = new Proxy(fake, {
      get: (t, p) =>
        p === "executeTransaction"
          ? () => {
              throw new Error("boom");
            }
          : Reflect.get(t, p, t),
    }) as ShieldPort;
    expect(await drive(sendWrite({ port, explorer, clock: vc.clock }, REGISTER), vc)).toMatchObject({ outcome: "wallet_error" });
  });

  it("cancelled while Shield is still asking the person: unknown, it may still be approved", async () => {
    const { fake, explorer, vc } = setup({ execute: ["hang"] });
    await connected(fake);
    const c = new AbortController();
    const p = sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER, { signal: c.signal, onStage: (s) => s === "asking_wallet" && setTimeout(() => c.abort(), 0) });
    expect(await drive(p, vc)).toEqual({ outcome: "unknown", handle: null, transactionId: null, why: "cancelled", checked: ["kalux_names_v1"] });
    expect(fake.calls.execute).toHaveLength(1);
  });
});

describe("the program id comes from chain's own table, never from the caller", () => {
  // Built with the same entry shape as chain's table, with kalux_names_v1's id swapped.
  const swapped = { ...TABLE, kalux_names_v1: { ...TABLE.kalux_names_v1, id: "someone_elses_v9.aleo" } } as ProgramTable;

  it("a table slipped into the deps is ignored: the edition check and the wallet both see kalux_names_v1.aleo", async () => {
    const { fake, explorer, vc, net } = setup();
    await connected(fake);
    const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock, table: swapped } as never, REGISTER), vc);
    expect(r).toMatchObject({ outcome: "accepted" });
    expect(fake.calls.execute.map((c) => c.program)).toEqual(["kalux_names_v1.aleo"]);
    expect(net.calls.some((u) => u.includes("someone_elses"))).toBe(false);
  });

  it("a table that says a program is deployed when chain's does not changes nothing", async () => {
    const { fake, explorer, vc, net } = setup();
    await connected(fake);
    const wider = buildProgramTable("testnet", { ...PINS, kalux_letters_v1: { edition: 0, sha256: "24ab93be6b04a4848bb56d02b300a6c4b9d70f466182397834dc2d5cd5f190e5" } });
    const send: WriteRequest = { program: "kalux_letters_v1", function: "send", inputs: [OTHER_ADDRESS, "[1field, 0field]", "3u16", fields(32)], fee: "private", touches: [] };
    const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock, table: wider } as never, send), vc);
    expect(r).toEqual({ outcome: "refused", reason: "not_in_table", programs: ["kalux_letters_v1"] });
    expect(fake.calls.execute).toEqual([]);
    expect(net.calls).toEqual([]);
  });
});

describe("the request is read once, before any check", () => {
  it("a change to the inputs during the edition read does not reach Shield", async () => {
    const inputs = ["1234field", "1u8", "3u8"];
    const request = { ...REGISTER, inputs } as WriteRequest;
    const { fake, explorer, vc } = setup({}, { onEdition: () => (inputs[1] = "999u64.private") });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request), vc)).toMatchObject({ outcome: "accepted" });
    expect(fake.calls.execute[0]!.inputs).toEqual(["1234field", "1u8", "3u8"]);
  });

  it("a change to the function, the program or the fee during the edition read does not reach Shield", async () => {
    const request = { ...REGISTER } as { -readonly [K in keyof typeof REGISTER]: unknown };
    const { fake, explorer, vc } = setup({}, {
      onEdition: () => {
        request.function = "claim_reserved";
        request.program = "kalux_jobs_v1";
        request.fee = "public";
      },
    });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request as WriteRequest), vc)).toMatchObject({ outcome: "accepted", checked: ["kalux_names_v1"] });
    expect(fake.calls.execute).toEqual([{ program: "kalux_names_v1.aleo", function: "register", inputs: ["1234field", "1u8", "3u8"], privateFee: true }]);
  });

  it("reads each field once, even through getters", () => {
    let reads = 0;
    const request = {
      program: "kalux_names_v1",
      get function() {
        reads++;
        return reads === 1 ? "register" : "claim_reserved";
      },
      inputs: ["1234field", "1u8", "3u8"],
      fee: "private",
      touches: [],
    } as unknown as WriteRequest;
    const r = checkRequest(request, "testnet");
    expect(r).toMatchObject({ reason: null, request: { function: "register" } });
    expect(reads).toBe(1);
    expect(r.reason === null && Object.isFrozen(r.request) && Object.isFrozen(r.request.inputs)).toBe(true);
  });
});

describe("one write at a time per wallet", () => {
  it("after a cancel while Shield is asking, the wallet stays busy until Shield answers", async () => {
    // Shield holds the first write's prompt open until the test answers it; later writes go to the fake.
    let answer: (v: { transactionId: string }) => void = () => undefined;
    let held = false;
    const { fake, explorer, vc } = setup();
    await connected(fake);
    const port = new Proxy(fake, {
      get: (t, p) => {
        const real = Reflect.get(t, p, t);
        if (p !== "executeTransaction" || held) return real;
        return (o: unknown) => {
          held = true;
          void (real as (o: unknown) => Promise<unknown>)(o).catch(() => undefined);
          return new Promise<{ transactionId: string }>((resolve) => (answer = resolve));
        };
      },
    }) as ShieldPort;
    const c = new AbortController();
    const first = sendWrite({ port, explorer, clock: vc.clock }, REGISTER, { signal: c.signal, onStage: (s) => s === "asking_wallet" && setTimeout(() => c.abort(), 0) });
    expect(await drive(first, vc)).toMatchObject({ outcome: "unknown", why: "cancelled", handle: null });
    expect(walletIsAsking(port)).toBe(true);

    expect(await drive(sendWrite({ port, explorer, clock: vc.clock }, REGISTER), vc)).toEqual({ outcome: "refused", reason: "busy" });
    expect(fake.calls.execute).toHaveLength(1);

    answer({ transactionId: transactionId(1) });
    await new Promise((r) => setTimeout(r, 0));
    expect(walletIsAsking(port)).toBe(false);
    expect(await drive(sendWrite({ port, explorer, clock: vc.clock }, REGISTER), vc)).toMatchObject({ outcome: "accepted" });
    expect(fake.calls.execute).toHaveLength(2);
  });

  it("two writes started together on one wallet: the second is refused busy, Shield is asked once", async () => {
    const { fake, explorer, vc } = setup({ execute: ["hang"] });
    await connected(fake);
    const a = sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER, { timeLimitMs: 1_000 });
    const b = sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER, { timeLimitMs: 1_000 });
    // The first one started holds the wallet from its first step: the second is refused before
    // either has read an edition or asked Shield, whichever edition check would finish first.
    expect(await b).toEqual({ outcome: "refused", reason: "busy" });
    expect(fake.calls.execute).toHaveLength(0);
    await drive(new Promise<void>((resolve) => {
      const look = () => (fake.calls.execute.length > 0 ? resolve() : setTimeout(look, 1));
      look();
    }), vc);
    expect(fake.calls.execute).toHaveLength(1);
    void a;
  });

  it("a write refused before asking frees the wallet for the next one", async () => {
    const { fake, explorer, vc } = setup({ execute: [{ value: { transactionId: transactionId(1) } }] });
    await connected(fake);
    const c = new AbortController();
    c.abort();
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER, { signal: c.signal }), vc)).toEqual({ outcome: "refused", reason: "cancelled" });
    expect(walletIsAsking(fake)).toBe(false);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER), vc)).toMatchObject({ outcome: "accepted" });
  });

  it("a wallet that has answered is free again, whatever it answered", async () => {
    const { fake, explorer, vc } = setup({ execute: [{ error: "User rejected the transaction" }, { value: { transactionId: transactionId(1) } }] });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER), vc)).toMatchObject({ outcome: "not_sent" });
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, REGISTER), vc)).toMatchObject({ outcome: "accepted" });
  });
});
