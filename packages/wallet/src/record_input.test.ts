// Spending a record through the write path, proven with a made-up program. Six functions of
// chain's table take a record (the reviews program's extend, accept, accept_extended, review,
// revise and withdraw; accept_extended takes two); this file's tests call none of them, so the
// path is tested apart from any one program (reviews_records.test.ts sends the reviews program's
// own). chain's program
// names, function table and deployments are extended with `kalux_tickets_v1` for this file only;
// the write path, the input checks and the fake Shield are the real ones.
import type { FunctionSpec, RecordShape } from "@kalux/chain";
import { describe, expect, it, vi } from "vitest";
import { createFakeShield, type FakeRecord, type FakeScript } from "./fake_wallet";
import { type ShieldRecord, checkInputs, checkRecordInput, checkRecordText, mentionsRecord, recordTextLimit } from "./inputs";
import { RECORD_REFUSAL_WORDS, recordRefusalWords } from "./record_words";
import type { ShieldPort } from "./port";
import { readRecords, spendableRecords } from "./records";
import { RECORD_MESSAGE_WITHHELD, type Refusal, type WriteRequest, checkRequest, sendWrite } from "./send";
import { drive, json, status, testExplorer, transactionId } from "./test_support";

const MADE_UP = vi.hoisted(() => {
  const program = "kalux_tickets_v1";
  const note = { struct: "Note", members: [["kind", "u8"], ["words", { array: "field", length: 2 }]] };
  const ticket = { record: "Ticket", program, members: [["job", "field"], ["seats", { array: "u8", length: 2 }], ["note", note]] };
  const pass = { record: "Pass", program, members: [] };
  const functions = {
    // A function with no record: either fee.
    mint: { inputs: [["to", "address"]], visibility: "private", admin: false, touches: [] },
    // The record first, then public inputs.
    spend: { inputs: [["ticket", ticket], ["stars", "u8"]], visibility: "public", admin: false, touches: [] },
    // The record last, and a record with no members of its own.
    show: { inputs: [["stars", "u8"], ["pass", pass]], visibility: "public", admin: false, touches: [] },
    // Two records of one kind, and two of two kinds with a value between them.
    swap: { inputs: [["a", ticket], ["b", ticket]], visibility: "private", admin: false, touches: [] },
    pair: { inputs: [["ticket", ticket], ["stars", "u8"], ["pass", pass]], visibility: "public", admin: false, touches: [] },
    // Two faults a function table could hold: three records, and a record of another program.
    triple: { inputs: [["a", ticket], ["b", ticket], ["c", pass]], visibility: "private", admin: false, touches: [] },
    borrow: { inputs: [["letter", { record: "Letter", program: "kalux_letters_v1", members: [] }]], visibility: "private", admin: false, touches: [] },
  };
  return { program, ticket, pass, functions, pins: { [program]: { edition: 0, sha256: "1840945724c34c25dbda763045f773da87ee96f5213b81e4d7955fbf61740487" } } };
});

vi.mock("../../chain/src/program_names", async (importOriginal) => {
  const real = await importOriginal<{ PROGRAM_NAMES: readonly string[] }>();
  const names = [...real.PROGRAM_NAMES, MADE_UP.program];
  return { ...real, PROGRAM_NAMES: names, isProgramName: (name: unknown) => names.includes(name as string) };
});
vi.mock("../../chain/src/deployments", () => ({ DEPLOYMENTS: { testnet: MADE_UP.pins, mainnet: {} } }));
vi.mock("../../chain/src/function_table", async (importOriginal) => {
  const real = await importOriginal<{ FUNCTIONS: object; functionSpec: (program: string, name: string) => unknown; functionNames: (program: string) => readonly string[] }>();
  const own = MADE_UP.functions as Record<string, unknown>;
  return {
    ...real,
    FUNCTIONS: { ...real.FUNCTIONS, [MADE_UP.program]: own },
    functionSpec: (program: string, name: string) => (program === MADE_UP.program ? (typeof name === "string" && Object.hasOwn(own, name) ? own[name] : null) : real.functionSpec(program, name)),
    functionNames: (program: string) => (program === MADE_UP.program ? Object.keys(own) : real.functionNames(program)),
  };
});

const PROGRAM_ID = "kalux_tickets_v1.aleo";
const OTHER_PROGRAM_ID = "kalux_stubs_v1.aleo";
const ME = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const SOMEONE = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const TICKET = MADE_UP.ticket as unknown as RecordShape;
const PASS = MADE_UP.pass as unknown as RecordShape;
const SPEND = MADE_UP.functions.spend as unknown as FunctionSpec;

/** A Ticket's plaintext laid out as Shield hands records out: one member a line, a visibility on every literal. */
function ticket(owner: string, nonce = 7, over: { job?: string; version?: boolean } = {}): string {
  const lines = [
    `  owner: ${owner}.private,`,
    `  job: ${over.job ?? "42field"}.private,`,
    "  seats: [",
    "    3u8.private,",
    "    4u8.private",
    "  ],",
    "  note: {",
    "    kind: 1u8.private,",
    "    words: [",
    "      5field.private,",
    "      6field.private",
    "    ]",
    "  },",
    `  _nonce: ${nonce}group.public${over.version === false ? "" : ","}`,
    ...(over.version === false ? [] : ["  _version: 1u8.public"]),
  ];
  return `{\n${lines.join("\n")}\n}`;
}
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const pass = (owner: string, nonce = 9) => `{ owner: ${owner}.private, _nonce: ${nonce}group.public, _version: 1u8.public }`;

const held = (plaintext: string, over: Partial<FakeRecord> = {}): FakeRecord => ({ program: PROGRAM_ID, recordName: "Ticket", plaintext, ...over });
/** A record as Shield's reader lists it, the form a record input takes. */
const listed = (plaintext: string, over: Partial<ShieldRecord> = {}): ShieldRecord => ({ programName: PROGRAM_ID, recordName: "Ticket", recordPlaintext: plaintext, spent: false, ...over });
const idOf = (program: string) => (program === MADE_UP.program ? PROGRAM_ID : null);

function setup(script: FakeScript = {}) {
  const fake = createFakeShield({ execute: [{ value: { transactionId: transactionId(1) } }], ...script });
  const { explorer, vc, net } = testExplorer((url) => {
    const m = /\/program\/([a-z0-9_]+\.aleo)(\/latest_edition)?$/.exec(url);
    if (m) {
      if (m[1] !== PROGRAM_ID) return [status(404)];
      return [m[2] ? json(0) : json("program kalux_tickets_v1.aleo;\n")];
    }
    if (/\/transaction\/confirmed\/at1[a-z0-9]+$/.test(url)) return [json({ status: "accepted", type: "execute" })];
    return [status(404)];
  });
  return { fake, explorer, vc, net };
}

async function connected(fake: ReturnType<typeof createFakeShield>) {
  await fake.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, []);
  return fake;
}

const request = (fn: string, inputs: readonly unknown[], fee: unknown = "private") => ({ program: MADE_UP.program, function: fn, inputs, fee, touches: [] }) as unknown as WriteRequest;
const spend = (record: unknown, fee: unknown = "private") => request("spend", [record, "5u8"], fee);

describe("a record's plaintext against the record the function takes", () => {
  it("takes the record as Shield lays it out, on one line too, with or without a version", () => {
    expect(checkRecordText(ticket(ME), TICKET)).toEqual({ ok: true, owner: ME });
    expect(checkRecordText(oneLine(ticket(ME)), TICKET)).toEqual({ ok: true, owner: ME });
    expect(checkRecordText(ticket(SOMEONE, 7, { version: false }), TICKET)).toEqual({ ok: true, owner: SOMEONE });
    expect(checkRecordText(pass(ME), PASS)).toEqual({ ok: true, owner: ME });
  });

  const notRecords: [string, unknown][] = [
    ["nothing", undefined],
    ["a number", 7],
    ["an object", { recordPlaintext: ticket(ME) }],
    ["empty text", ""],
    ["a literal", "5field"],
    ["a list", "[1field.private, 2field.private]"],
    ["text that is not an Aleo value", "{ owner: me }"],
    ["a record and more text after it", `${pass(ME)} { }`],
    ["two records", `${pass(ME)}, ${pass(ME, 10)}`],
    ["an owner that is not an address", "{ owner: 5field.private, _nonce: 9group.public }"],
    ["an address that does not check out", `{ owner: ${ME.slice(0, -1)}q.private, _nonce: 9group.public }`],
    ["a public owner", `{ owner: ${ME}.public, _nonce: 9group.public }`],
    ["an owner with no visibility", `{ owner: ${ME}, _nonce: 9group.public }`],
    ["an owner that is not first", `{ job: 42field.private, owner: ${ME}.private, _nonce: 9group.public }`],
    ["no owner", "{ job: 42field.private, _nonce: 9group.public }"],
    ["no nonce", `{ owner: ${ME}.private, job: 42field.private }`],
    ["a private nonce", `{ owner: ${ME}.private, _nonce: 9group.private }`],
    ["a nonce with no visibility", `{ owner: ${ME}.private, _nonce: 9group }`],
    ["a nonce that is not a group", `{ owner: ${ME}.private, _nonce: 9field.public }`],
    ["a nonce that is not last", `{ owner: ${ME}.private, _nonce: 9group.public, job: 42field.private }`],
    ["a private version", `{ owner: ${ME}.private, _nonce: 9group.public, _version: 1u8.private }`],
    ["a version that is not a u8", `{ owner: ${ME}.private, _nonce: 9group.public, _version: 1u16.public }`],
    ["a version before the nonce", `{ owner: ${ME}.private, _version: 1u8.public, _nonce: 9group.public }`],
    ["two nonces", `{ owner: ${ME}.private, _nonce: 9group.public, _nonce: 9group.public }`],
  ];
  for (const [what, text] of notRecords) {
    it(`refuses ${what} as not a record`, () => {
      expect(checkRecordText(text, PASS)).toEqual({ ok: false, problem: "not_a_record" });
      expect(checkRecordText(text, TICKET)).toEqual({ ok: false, problem: "not_a_record" });
    });
  }

  const good = oneLine(ticket(ME));
  const change = (from: string, to: string) => {
    expect(good.includes(from), from).toBe(true);
    return good.replace(from, to);
  };
  const wrongRecords: [string, () => string][] = [
    ["a member missing", () => change("job: 42field.private, ", "")],
    ["a member too many", () => change("_nonce", "extra: 1u8.private, _nonce")],
    ["a member by another name", () => change("job:", "task:")],
    ["members in another order", () => change("job: 42field.private, seats: [ 3u8.private, 4u8.private ],", "seats: [ 3u8.private, 4u8.private ], job: 42field.private,")],
    ["a member of another type", () => change("42field", "42u64")],
    ["a list of another length", () => change("3u8.private, 4u8.private", "3u8.private, 4u8.private, 5u8.private")],
    ["a list where a value belongs", () => change("job: 42field.private", "job: [ 42field.private ]")],
    ["a struct with its members in another order", () => change("kind: 1u8.private, words: [ 5field.private, 6field.private ]", "words: [ 5field.private, 6field.private ], kind: 1u8.private")],
    ["a public member", () => change("42field.private", "42field.public")],
    ["a public value inside a member", () => change("6field.private", "6field.public")],
    ["a member with no visibility", () => change("42field.private", "42field")],
    ["a value with no visibility inside a member", () => change("4u8.private", "4u8")],
    ["a record with no members where the Ticket's are due", () => pass(ME)],
  ];
  for (const [what, make] of wrongRecords) {
    it(`refuses ${what} as the wrong record`, () => {
      expect(checkRecordText(make(), TICKET)).toEqual({ ok: false, problem: "wrong_record" });
    });
  }

  it("takes a record with some spaces in it, and refuses one padded beyond what its members could need, as not a record", () => {
    // Ticket: six literals of its own, then its owner, nonce and version: 4 KiB and 9 KiB.
    expect(recordTextLimit(TICKET)).toBe(4096 + 1024 * 9);
    expect(recordTextLimit(PASS)).toBe(4096 + 1024 * 3);
    const padded = (spaces: number) => ticket(ME).replace("  job:", `  ${" ".repeat(spaces)}job:`);
    expect(checkRecordText(padded(1000), TICKET)).toEqual({ ok: true, owner: ME });
    expect(checkRecordText(padded(recordTextLimit(TICKET) - ticket(ME).length), TICKET)).toEqual({ ok: true, owner: ME });
    expect(checkRecordText(padded(recordTextLimit(TICKET) - ticket(ME).length + 1), TICKET)).toEqual({ ok: false, problem: "not_a_record" });
    expect(checkRecordText(padded(1_000_000), TICKET)).toEqual({ ok: false, problem: "not_a_record" });
    expect(checkRecordInput(listed(padded(1_000_000)), TICKET, PROGRAM_ID)).toEqual({ ok: false, problem: "not_a_record" });
    expect(checkRecordText(pass(ME).replace("{", `{${" ".repeat(recordTextLimit(PASS))}`), PASS)).toEqual({ ok: false, problem: "not_a_record" });
  });

  it("refuses a Ticket where a record with no members is due", () => {
    expect(checkRecordText(ticket(ME), PASS)).toEqual({ ok: false, problem: "wrong_record" });
  });

  it("checks the record among a call's other inputs, gives its plaintext and says whose it is", () => {
    expect(checkInputs(SPEND, [listed(ticket(SOMEONE)), "5u8"], idOf)).toEqual({ ok: true, records: [{ index: 0, name: "ticket", plaintext: ticket(SOMEONE), owner: SOMEONE }] });
    expect(checkInputs(MADE_UP.functions.show as unknown as FunctionSpec, ["5u8", listed(pass(ME), { recordName: "Pass" })], idOf)).toEqual({ ok: true, records: [{ index: 1, name: "pass", plaintext: pass(ME), owner: ME }] });
    expect(checkInputs(SPEND, ["5u8", listed(ticket(ME))], idOf)).toEqual({ ok: false, reason: "bad_input", index: 0, name: "ticket", problem: "not_a_record" });
    expect(checkInputs(SPEND, [listed(ticket(ME)), listed(ticket(ME))], idOf)).toMatchObject({ ok: false, reason: "bad_input", index: 1, name: "stars", problem: "not_text" });
    expect(checkInputs(SPEND, [listed(ticket(ME))], idOf)).toEqual({ ok: false, reason: "wrong_input_count", expected: 2, found: 1 });
    expect(checkInputs(MADE_UP.functions.mint as unknown as FunctionSpec, [ME], idOf)).toEqual({ ok: true });
    // With no id for the record's program on this network, no record can be of it.
    expect(checkInputs(SPEND, [listed(ticket(ME)), "5u8"])).toEqual({ ok: false, reason: "bad_input", index: 0, name: "ticket", problem: "other_program" });
  });
});

describe("a record as Shield lists it, against the record the function takes", () => {
  it("takes the program, the name and the plaintext, and gives back the plaintext as it was and its owner", () => {
    expect(checkRecordInput(listed(ticket(ME)), TICKET, PROGRAM_ID)).toEqual({ ok: true, plaintext: ticket(ME), owner: ME });
    expect(checkRecordInput({ programName: PROGRAM_ID, recordName: "Ticket", recordPlaintext: ticket(ME) }, TICKET, PROGRAM_ID)).toEqual({ ok: true, plaintext: ticket(ME), owner: ME });
    expect(checkRecordInput(listed(ticket(ME), { spent: undefined, status: "Unspent" }), TICKET, PROGRAM_ID)).toMatchObject({ ok: true });
    expect(checkRecordInput({ ...listed(ticket(ME)), uid: "7", blockHeight: 12 }, TICKET, PROGRAM_ID)).toMatchObject({ ok: true });
  });

  const refused: [string, unknown, string | null, string][] = [
    ["the plaintext alone, with nothing Shield says of it", ticket(ME), PROGRAM_ID, "not_a_record"],
    ["nothing", undefined, PROGRAM_ID, "not_a_record"],
    ["a list", [listed(ticket(ME))], PROGRAM_ID, "not_a_record"],
    ["no program", { recordName: "Ticket", recordPlaintext: ticket(ME) }, PROGRAM_ID, "not_a_record"],
    ["no record name", { programName: PROGRAM_ID, recordPlaintext: ticket(ME) }, PROGRAM_ID, "not_a_record"],
    ["no plaintext, as when it was read without one", { programName: PROGRAM_ID, recordName: "Ticket", spent: false }, PROGRAM_ID, "not_a_record"],
    ["a plaintext that is not a record", listed("42field"), PROGRAM_ID, "not_a_record"],
    ["a record of another program", listed(ticket(ME), { programName: OTHER_PROGRAM_ID }), PROGRAM_ID, "other_program"],
    ["a program named without its .aleo", listed(ticket(ME), { programName: "kalux_tickets_v1" }), PROGRAM_ID, "other_program"],
    ["any record, when the program has no id on this network", listed(ticket(ME)), null, "other_program"],
    ["another record of the same program", listed(ticket(ME), { recordName: "Pass" }), PROGRAM_ID, "other_record"],
    ["a name in other letter case", listed(ticket(ME), { recordName: "ticket" }), PROGRAM_ID, "other_record"],
    ["members other than the record's", listed(pass(ME)), PROGRAM_ID, "wrong_record"],
    ["a record Shield marks spent", listed(ticket(ME), { spent: true }), PROGRAM_ID, "spent"],
    ["a record whose status is spent", listed(ticket(ME), { spent: undefined, status: "Spent" }), PROGRAM_ID, "spent"],
    ["a record whose status is anything but unspent", listed(ticket(ME), { spent: undefined, status: "pending" }), PROGRAM_ID, "spent"],
    // A mark this package does not read as unspent is taken as spent.
    ["a spent mark written as text", listed(ticket(ME), { spent: "true" as never }), PROGRAM_ID, "spent"],
    ["a spent mark written as a number", listed(ticket(ME), { spent: 1 as never }), PROGRAM_ID, "spent"],
    ["a spent mark of null", listed(ticket(ME), { spent: null as never }), PROGRAM_ID, "spent"],
    ["a status that is a number", listed(ticket(ME), { spent: undefined, status: 2 as never }), PROGRAM_ID, "spent"],
    ["a status that is true", listed(ticket(ME), { spent: undefined, status: true as never }), PROGRAM_ID, "spent"],
    ["an unspent status beside a spent mark", listed(ticket(ME), { spent: true, status: "unspent" }), PROGRAM_ID, "spent"],
  ];
  for (const [what, value, id, problem] of refused) {
    it(`refuses ${what} as ${problem}`, () => {
      expect(checkRecordInput(value, TICKET, id)).toEqual({ ok: false, problem });
    });
  }
});

describe("spending a record through the write path", () => {
  it("asks Shield once with the plaintext as it was given and a private fee, and the record is then spent", async () => {
    const mine = ticket(ME);
    const { fake, explorer, vc, net } = setup({ held: [held(mine)] });
    await connected(fake);
    const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(mine))), vc);
    expect(r).toEqual({ outcome: "accepted", handle: transactionId(1), transactionId: transactionId(1), checked: [MADE_UP.program] });
    expect(fake.calls.execute).toEqual([{ program: PROGRAM_ID, function: "spend", inputs: [mine, "5u8"], privateFee: true }]);
    expect(net.calls.filter((u) => u.includes("/program/"))).toHaveLength(2);
    expect(fake.held()).toEqual([{ program: PROGRAM_ID, recordName: "Ticket", plaintext: mine, owner: ME, spent: true }]);
  });

  it("takes the record wherever the function puts it", async () => {
    const mine = pass(ME);
    const { fake, explorer, vc } = setup({ held: [held(mine, { recordName: "Pass" })] });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request("show", ["5u8", listed(mine, { recordName: "Pass" })])), vc)).toMatchObject({ outcome: "accepted" });
    expect(fake.calls.execute[0]).toMatchObject({ function: "show", inputs: ["5u8", mine], privateFee: true });
  });

  it("a record is spent once: Shield refuses the second spend, and the write ends as a wallet error", async () => {
    const mine = ticket(ME);
    const { fake, explorer, vc } = setup({ held: [held(mine)] });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(mine))), vc)).toMatchObject({ outcome: "accepted" });
    const again = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(mine))), vc);
    expect(again).toEqual({ outcome: "wallet_error", message: "The record is already spent", checked: [MADE_UP.program] });
    expect(fake.calls.execute).toHaveLength(2);
  });

  it("refuses a public fee before the explorer or Shield, and never falls back to one", async () => {
    const mine = ticket(ME);
    const { fake, explorer, vc, net } = setup({ held: [held(mine)], execute: [{ error: "The prover could not build the fee" }] });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(mine), "public")), vc)).toEqual({ outcome: "refused", reason: "private_fee_only", function: "spend" });
    expect(fake.calls.execute).toEqual([]);
    expect(net.calls).toEqual([]);
    // The private fee fails in the wallet: one ask, private, and no second ask with a public fee.
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(mine))), vc)).toEqual({ outcome: "wallet_error", message: "The prover could not build the fee", checked: [MADE_UP.program] });
    expect(fake.calls.execute.map((c) => c.privateFee)).toEqual([true]);
    expect(fake.held()[0]!.spent).toBe(false);
  });

  it("never gives back a wallet message that repeats the record: fixed words in its place, sorted as before", async () => {
    const mine = ticket(ME);
    const echo = `Failed to parse input #0 ('${oneLine(mine)}')`;
    const cases: [string, { error: string; name?: string }, object][] = [
      ["a failure that repeats the record", { error: echo }, { outcome: "wallet_error" }],
      ["a failure that repeats it laid out over lines", { error: `Bad input:\n${mine}` }, { outcome: "wallet_error" }],
      ["a decline that repeats it", { error: `User rejected ${oneLine(mine)}`, name: "WalletTransactionRejectedError" }, { outcome: "not_sent", reason: "declined" }],
      ["a failure that names only the owner", { error: `No records for ${ME}` }, { outcome: "wallet_error" }],
      ["a failure that names only a member's value", { error: "Expected 42 field, found 42field" }, { outcome: "wallet_error" }],
      ["a failure that names only the nonce", { error: "Unknown commitment for nonce 7group" }, { outcome: "wallet_error" }],
      ["a failure whose record text comes after the first 200 characters", { error: `${"x".repeat(300)} ${oneLine(mine)}` }, { outcome: "wallet_error" }],
    ];
    for (const [what, error, sorted] of cases) {
      const { fake, explorer, vc } = setup({ held: [held(mine)], execute: [error] });
      await connected(fake);
      const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(mine))), vc);
      expect(r, what).toEqual({ ...sorted, message: RECORD_MESSAGE_WITHHELD, checked: [MADE_UP.program] });
      const said = JSON.stringify(r);
      expect(said, what).not.toContain(ME);
      expect(said, what).not.toContain(".private");
      expect(said, what).not.toContain("42field");
      expect(fake.held()[0]!.spent).toBe(false);
    }
  });

  it("a wallet message that does not repeat the record is kept, and a call with no record keeps its message as it was", async () => {
    const { fake, explorer, vc } = setup({ held: [held(ticket(ME))], execute: [{ error: "The prover ran out of memory" }, { error: "Bad input { to: 1u8 }" }] });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(ticket(ME)))), vc)).toMatchObject({ outcome: "wallet_error", message: "The prover ran out of memory" });
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request("mint", [SOMEONE])), vc)).toMatchObject({ outcome: "wallet_error", message: "Bad input { to: 1u8 }" });
  });

  it("reads a message as repeating the record on any of its marks or literals, and errs towards yes", () => {
    const mine = ticket(ME);
    for (const text of ["{", "x.private", "a.public", "_nonce", "_version", "aleo1", ME, "42field", "5 field", "seats 3u8", "7group"]) {
      expect(mentionsRecord(text, mine), text).toBe(true);
    }
    // A long number alone is taken for a value of the record.
    expect(mentionsRecord("value 123456", ticket(ME, 7, { job: "123456field" }))).toBe(true);
    for (const text of ["", "The prover ran out of memory", "Transaction rejected by the user", "The record is already spent"]) {
      expect(mentionsRecord(text, mine), text).toBe(false);
    }
    expect(mentionsRecord("anything", "not a record")).toBe(true);
  });

  it("a fee choice that is neither is still refused as that", async () => {
    const { fake, explorer, vc } = setup();
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(ticket(ME)), "free")), vc)).toEqual({ outcome: "refused", reason: "bad_fee_choice" });
  });

  it("a function of the same program that takes no record may still pay a public fee", async () => {
    const { fake, explorer, vc } = setup();
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request("mint", [SOMEONE], "public")), vc)).toMatchObject({ outcome: "accepted" });
    expect(fake.calls.execute[0]).toMatchObject({ function: "mint", privateFee: false });
  });

  it("refuses a record whose plaintext names another account, before the explorer or Shield", async () => {
    const theirs = ticket(SOMEONE);
    const { fake, explorer, vc, net } = setup({ held: [held(theirs, { owner: SOMEONE })] });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(theirs))), vc)).toEqual({ outcome: "refused", reason: "record_not_owned", index: 0, name: "ticket" });
    expect(fake.calls.execute).toEqual([]);
    expect(net.calls).toEqual([]);
    expect(fake.held()[0]!.spent).toBe(false);
  });

  it("refuses a record when Shield is not connected, as not connected", async () => {
    const { fake, explorer, vc } = setup();
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(ticket(ME)))), vc)).toEqual({ outcome: "refused", reason: "not_connected" });
  });

  it("refuses when the account changes while the editions are read, so a record is never sent from another account", async () => {
    const mine = ticket(ME);
    let address = ME;
    const fake = createFakeShield({ held: [held(mine)], execute: [{ value: { transactionId: transactionId(1) } }] });
    await connected(fake);
    const { explorer, vc } = testExplorer((url) => {
      address = SOMEONE;
      return [/latest_edition$/.test(url) ? json(0) : json("program kalux_tickets_v1.aleo;\n")];
    });
    const port = new Proxy(fake, { get: (t, p) => (p === "account" ? { address } : Reflect.get(t, p, t)) }) as ShieldPort;
    expect(await drive(sendWrite({ port, explorer, clock: vc.clock }, spend(listed(mine))), vc)).toEqual({ outcome: "refused", reason: "account_changed" });
    expect(fake.calls.execute).toEqual([]);
    expect(fake.held()[0]!.spent).toBe(false);
  });

  const recordInput = { reason: "bad_input", index: 0, name: "ticket" };
  const beforeShield: [string, unknown, object][] = [
    ["something that is not a record as Shield lists it", 7, { ...recordInput, problem: "not_a_record" }],
    ["the record's plaintext alone", ticket(ME), { ...recordInput, problem: "not_a_record" }],
    ["a plain value", listed("42field"), { ...recordInput, problem: "not_a_record" }],
    ["a record with no nonce", listed(`{ owner: ${ME}.private, job: 42field.private }`), { ...recordInput, problem: "not_a_record" }],
    ["a record Shield lists under another program", listed(ticket(ME), { programName: OTHER_PROGRAM_ID }), { ...recordInput, problem: "other_program" }],
    ["a record Shield calls by another name", listed(ticket(ME), { recordName: "Pass" }), { ...recordInput, problem: "other_record" }],
    ["a record of another shape", listed(pass(ME)), { ...recordInput, problem: "wrong_record" }],
    ["a record with a member changed in type", listed(oneLine(ticket(ME)).replace("42field", "42u64")), { ...recordInput, problem: "wrong_record" }],
    ["a record Shield marks spent", listed(ticket(ME), { spent: true }), { ...recordInput, problem: "spent" }],
  ];
  for (const [what, text, expected] of beforeShield) {
    it(`refuses ${what} before the explorer or Shield`, async () => {
      const { fake, explorer, vc, net } = setup({ held: [held(ticket(ME))] });
      await connected(fake);
      expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(text)), vc)).toEqual({ outcome: "refused", ...expected });
      expect(fake.calls.execute).toEqual([]);
      expect(net.calls).toEqual([]);
    });
  }

  it("refuses a function listed with three records, or with a record of another program", async () => {
    const mine = ticket(ME);
    const { fake, explorer, vc, net } = setup({ held: [held(mine), held(ticket(ME, 8)), held(pass(ME), { recordName: "Pass" })] });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request("triple", [listed(mine), listed(ticket(ME, 8)), listed(pass(ME), { recordName: "Pass" })])), vc)).toEqual({ outcome: "refused", reason: "bad_record_spec", function: "triple", problem: "more_than_two_records" });
    // Listed with three, it is refused whatever is passed, and whatever the fee.
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request("triple", [], "public")), vc)).toMatchObject({ outcome: "refused", reason: "bad_record_spec", problem: "more_than_two_records" });
    expect(fake.held().map((r) => r.spent)).toEqual([false, false, false]);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request("borrow", [listed(pass(ME), { recordName: "Letter" })])), vc)).toEqual({ outcome: "refused", reason: "bad_record_spec", function: "borrow", problem: "another_program" });
    expect(fake.calls.execute).toEqual([]);
    expect(net.calls).toEqual([]);
  });

  it("a record of another program, read from Shield, is refused before the explorer or Shield", async () => {
    const stray = ticket(ME, 11);
    const { fake, explorer, vc, net } = setup({ held: [held(stray, { program: OTHER_PROGRAM_ID })] });
    await connected(fake);
    const [read] = (await fake.requestRecords(OTHER_PROGRAM_ID, true)) as ShieldRecord[];
    expect(read).toMatchObject({ programName: OTHER_PROGRAM_ID, recordPlaintext: stray });
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(read)), vc)).toEqual({ outcome: "refused", ...recordInput, problem: "other_program" });
    expect(fake.calls.execute).toEqual([]);
    expect(net.calls).toEqual([]);
    expect(fake.held()[0]!.spent).toBe(false);
  });

  it("a record of another program with the same members, given this program's label by the caller, passes the checks here and is refused by Shield", async () => {
    const stray = ticket(ME, 11);
    const { fake, explorer, vc } = setup({ held: [held(stray, { program: OTHER_PROGRAM_ID })] });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(stray))), vc)).toEqual({ outcome: "wallet_error", message: "The record belongs to another program", checked: [MADE_UP.program] });
    expect(fake.held()[0]!.spent).toBe(false);
  });

  it("a plaintext that names this account for a record another account owns is refused by Shield", async () => {
    const forged = ticket(ME, 12);
    const { fake, explorer, vc } = setup({ held: [held(forged, { owner: SOMEONE })] });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(forged))), vc)).toEqual({ outcome: "wallet_error", message: "The record belongs to another account", checked: [MADE_UP.program] });
    expect(fake.held()[0]!.spent).toBe(false);
  });

  it("a record Shield does not hold is refused by Shield", async () => {
    const { fake, explorer, vc } = setup();
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(ticket(ME, 13)))), vc)).toEqual({ outcome: "wallet_error", message: "The wallet does not hold this record", checked: [MADE_UP.program] });
  });

  it("a spend the person turns down spends nothing, and the record can be spent afterwards", async () => {
    const mine = ticket(ME);
    const { fake, explorer, vc } = setup({ held: [held(mine)], execute: [{ error: "User rejected the request", name: "WalletTransactionRejectedError" }, { value: { transactionId: transactionId(2) } }] });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(mine))), vc)).toMatchObject({ outcome: "not_sent", reason: "declined" });
    expect(fake.held()[0]!.spent).toBe(false);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(listed(mine))), vc)).toMatchObject({ outcome: "accepted" });
    expect(fake.held()[0]!.spent).toBe(true);
  });

  it("checkRequest says which input is the record and whose it is, with no wallet", () => {
    const checked = checkRequest(spend(listed(ticket(SOMEONE))), "testnet");
    expect(checked).toMatchObject({ reason: null, records: [{ index: 0, name: "ticket", owner: SOMEONE }], programs: [MADE_UP.program] });
    // What would be sent: the record's plaintext alone in its place, frozen.
    expect(checked.reason === null && checked.request.inputs).toEqual([ticket(SOMEONE), "5u8"]);
    expect(checked.reason === null && Object.isFrozen(checked.request.inputs)).toBe(true);
    expect(checkRequest(request("mint", [SOMEONE]), "testnet")).toMatchObject({ reason: null, records: [] });
  });

  it("copies the record at the start: a change to the caller's list or record afterwards reaches nothing", async () => {
    const mine = ticket(ME);
    const other = ticket(ME, 8);
    const { fake, explorer, vc } = setup({ held: [held(mine), held(other)] });
    await connected(fake);
    const record = { ...listed(mine) } as { recordPlaintext: string };
    const inputs: unknown[] = [record, "5u8"];
    const sending = sendWrite({ port: fake, explorer, clock: vc.clock }, request("spend", inputs));
    record.recordPlaintext = other;
    inputs[0] = listed(other);
    expect(await drive(sending, vc)).toMatchObject({ outcome: "accepted" });
    expect(fake.calls.execute[0]!.inputs[0]).toBe(mine);
    expect(fake.held().map((r) => r.spent)).toEqual([true, false]);
  });
});

describe("two records in one call", () => {
  const ticketB = ticket(ME, 8);
  const passed = (plaintext = pass(ME), over: Partial<ShieldRecord> = {}) => listed(plaintext, { recordName: "Pass", ...over });
  const heldPass = (plaintext = pass(ME), over: Partial<FakeRecord> = {}) => held(plaintext, { recordName: "Pass", ...over });
  const pair = (t: unknown, p: unknown, fee: unknown = "private") => request("pair", [t, "5u8", p], fee);

  it("asks Shield once with both plaintexts in their places and a private fee, and both records are then spent", async () => {
    const mine = ticket(ME);
    const { fake, explorer, vc, net } = setup({ held: [held(mine), heldPass()] });
    await connected(fake);
    const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, pair(listed(mine), passed())), vc);
    expect(r).toEqual({ outcome: "accepted", handle: transactionId(1), transactionId: transactionId(1), checked: [MADE_UP.program] });
    expect(fake.calls.execute).toEqual([{ program: PROGRAM_ID, function: "pair", inputs: [mine, "5u8", pass(ME)], privateFee: true }]);
    expect(net.calls.filter((u) => u.includes("/program/"))).toHaveLength(2);
    expect(fake.held().map((h) => h.spent)).toEqual([true, true]);
  });

  it("takes two records of one kind, each checked on its own", async () => {
    const mine = ticket(ME);
    const { fake, explorer, vc } = setup({ held: [held(mine), held(ticketB)] });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request("swap", [listed(mine), listed(oneLine(ticketB))])), vc)).toMatchObject({ outcome: "accepted" });
    expect(fake.calls.execute[0]).toMatchObject({ function: "swap", inputs: [mine, oneLine(ticketB)], privateFee: true });
    expect(fake.held().map((h) => h.spent)).toEqual([true, true]);
  });

  it("checkRequest names both records and whose each is, in the function's order, with no wallet", () => {
    const checked = checkRequest(pair(listed(ticket(SOMEONE)), passed()), "testnet");
    expect(checked).toMatchObject({ reason: null, records: [{ index: 0, name: "ticket", owner: SOMEONE }, { index: 2, name: "pass", owner: ME }] });
    expect(checked.reason === null && checked.request.inputs).toEqual([ticket(SOMEONE), "5u8", pass(ME)]);
  });

  it("refuses a public fee before the explorer or Shield; the same call with a private fee goes", async () => {
    const mine = ticket(ME);
    const { fake, explorer, vc, net } = setup({ held: [held(mine), heldPass()] });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, pair(listed(mine), passed(), "public")), vc)).toEqual({ outcome: "refused", reason: "private_fee_only", function: "pair" });
    expect(fake.calls.execute).toEqual([]);
    expect(net.calls).toEqual([]);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, pair(listed(mine), passed())), vc)).toMatchObject({ outcome: "accepted" });
  });

  it("refuses one record given twice, however it is laid out, at the second place; two different records go", async () => {
    const mine = ticket(ME);
    const { fake, explorer, vc, net } = setup({ held: [held(mine), held(mine), held(ticketB)] });
    await connected(fake);
    // The same text, on one line, with other line breaks, without its `_version`, and a text with
    // the same nonce and another job: no two records share a nonce, so each is the first again.
    for (const again of [mine, oneLine(mine), mine.replace(/\n/g, "\r\n"), ticket(ME, 7, { version: false }), ticket(ME, 7, { job: "43field" })]) {
      expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request("swap", [listed(mine), listed(again)])), vc)).toEqual({ outcome: "refused", reason: "bad_input", index: 1, name: "b", problem: "same_record" });
    }
    // Across two kinds of record too: a Pass whose nonce is the Ticket's.
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request("pair", [listed(mine), "5u8", listed(pass(ME, 7), { recordName: "Pass" })])), vc)).toEqual({ outcome: "refused", reason: "bad_input", index: 2, name: "pass", problem: "same_record" });
    expect(fake.calls.execute).toEqual([]);
    expect(net.calls).toEqual([]);
    // The twin: a record and another one.
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request("swap", [listed(mine), listed(ticketB)])), vc)).toMatchObject({ outcome: "accepted" });
  });

  const secondRefused: [string, unknown, string][] = [
    ["not a record as Shield lists it", pass(ME), "not_a_record"],
    ["of another program", passed(pass(ME), { programName: OTHER_PROGRAM_ID }), "other_program"],
    ["called by another name", passed(pass(ME), { recordName: "Ticket" }), "other_record"],
    ["of another shape", passed(ticketB), "wrong_record"],
    ["marked spent", passed(pass(ME), { spent: true }), "spent"],
  ];
  for (const [what, second, problem] of secondRefused) {
    it(`refuses the second record when it is ${what}, at its own place, before the explorer or Shield`, async () => {
      const { fake, explorer, vc, net } = setup({ held: [held(ticket(ME)), heldPass()] });
      await connected(fake);
      expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, pair(listed(ticket(ME)), second)), vc)).toEqual({ outcome: "refused", reason: "bad_input", index: 2, name: "pass", problem });
      expect(fake.calls.execute).toEqual([]);
      expect(net.calls).toEqual([]);
    });
  }

  it("refuses when either record names another account, naming that one, and spends neither", async () => {
    const { fake, explorer, vc, net } = setup({ held: [held(ticket(ME)), heldPass(pass(SOMEONE), { owner: SOMEONE }), held(ticket(SOMEONE, 8), { owner: SOMEONE }), heldPass()] });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, pair(listed(ticket(ME)), passed(pass(SOMEONE)))), vc)).toEqual({ outcome: "refused", reason: "record_not_owned", index: 2, name: "pass" });
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, pair(listed(ticket(SOMEONE, 8)), passed())), vc)).toEqual({ outcome: "refused", reason: "record_not_owned", index: 0, name: "ticket" });
    expect(fake.calls.execute).toEqual([]);
    expect(net.calls).toEqual([]);
    expect(fake.held().map((h) => h.spent)).toEqual([false, false, false, false]);
  });

  it("when Shield refuses one of the two (already spent), neither is spent, and the message is kept when it repeats neither", async () => {
    const mine = ticket(ME);
    const { fake, explorer, vc } = setup({ held: [held(mine), heldPass(pass(ME), { spent: true })] });
    await connected(fake);
    // The caller passes the pass as unspent (a stale read): Shield's rule refuses the call.
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, pair(listed(mine), passed())), vc)).toEqual({ outcome: "wallet_error", message: "The record is already spent", checked: [MADE_UP.program] });
    expect(fake.held().map((h) => h.spent)).toEqual([false, true]);
  });

  it("never gives back a wallet message that repeats either record", async () => {
    for (const [what, error] of [
      ["the first", `Bad input #0 ${oneLine(ticket(ME))}`],
      ["the second's nonce only", "Unknown commitment for nonce 9group"],
      ["the second laid out over lines", `Bad input:\n${pass(ME)}`],
    ] as const) {
      const { fake, explorer, vc } = setup({ held: [held(ticket(ME)), heldPass()], execute: [{ error }] });
      await connected(fake);
      const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, pair(listed(ticket(ME)), passed())), vc);
      expect(r, what).toEqual({ outcome: "wallet_error", message: RECORD_MESSAGE_WITHHELD, checked: [MADE_UP.program] });
      expect(fake.held().map((h) => h.spent), what).toEqual([false, false]);
    }
  });

  it("a spend the person turns down spends neither, and both can be spent afterwards", async () => {
    const { fake, explorer, vc } = setup({ held: [held(ticket(ME)), heldPass()], execute: [{ error: "User rejected the request", name: "WalletTransactionRejectedError" }, { value: { transactionId: transactionId(2) } }] });
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, pair(listed(ticket(ME)), passed())), vc)).toMatchObject({ outcome: "not_sent", reason: "declined" });
    expect(fake.held().map((h) => h.spent)).toEqual([false, false]);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, pair(listed(ticket(ME)), passed())), vc)).toMatchObject({ outcome: "accepted" });
    expect(fake.held().map((h) => h.spent)).toEqual([true, true]);
  });
});

describe("the fake Shield's records", () => {
  const call = (program: string, input: string) => ({ program, function: "spend", inputs: [input, "5u8"], privateFee: true });

  it("lists the connected account's records of a program by status, and nobody else's", async () => {
    const mine = ticket(ME);
    const spent = ticket(ME, 8);
    const fake = createFakeShield({ held: [held(mine), held(spent, { spent: true }), held(ticket(SOMEONE, 9), { owner: SOMEONE }), held(pass(ME), { program: OTHER_PROGRAM_ID, recordName: "Pass" })] });
    await expect(fake.requestRecords(PROGRAM_ID, true)).rejects.toThrow("not in the allowed programs");
    await connected(fake);
    expect(await fake.requestRecords(PROGRAM_ID, true)).toEqual([
      { programName: PROGRAM_ID, recordName: "Ticket", recordPlaintext: mine, spent: false },
      { programName: PROGRAM_ID, recordName: "Ticket", recordPlaintext: spent, spent: true },
    ]);
    expect(await fake.requestRecords(PROGRAM_ID, true, "unspent")).toEqual([{ programName: PROGRAM_ID, recordName: "Ticket", recordPlaintext: mine, spent: false }]);
    expect(await fake.requestRecords(PROGRAM_ID, true, "spent")).toEqual([{ programName: PROGRAM_ID, recordName: "Ticket", recordPlaintext: spent, spent: true }]);
    expect(await fake.requestRecords(PROGRAM_ID, false, "all")).toEqual([{ programName: PROGRAM_ID, recordName: "Ticket", spent: false }, { programName: PROGRAM_ID, recordName: "Ticket", spent: true }]);
    expect(await fake.requestRecords(OTHER_PROGRAM_ID, true)).toEqual([{ programName: OTHER_PROGRAM_ID, recordName: "Pass", recordPlaintext: pass(ME), spent: false }]);
    await expect(fake.requestRecords("kalux_none_v1.aleo", true)).rejects.toThrow("not in the allowed programs");
  });

  it("a scripted answer for a program wins over what is held", async () => {
    const fake = createFakeShield({ held: [held(ticket(ME))], records: { [PROGRAM_ID]: { value: ["scripted"] } } });
    await connected(fake);
    expect(await fake.requestRecords(PROGRAM_ID, true)).toEqual(["scripted"]);
  });

  it("spends a record once and refuses the second spend", async () => {
    const mine = ticket(ME);
    const fake = createFakeShield({ held: [held(mine)], execute: [{ value: { transactionId: transactionId(1) } }] });
    await connected(fake);
    await expect(fake.executeTransaction(call(PROGRAM_ID, mine))).resolves.toEqual({ transactionId: transactionId(1) });
    await expect(fake.executeTransaction(call(PROGRAM_ID, mine))).rejects.toThrow("The record is already spent");
    await expect(fake.executeTransaction(call(PROGRAM_ID, oneLine(mine)))).rejects.toThrow("The record is already spent");
    expect(await fake.requestRecords(PROGRAM_ID, true, "unspent")).toEqual([]);
    expect(fake.calls.execute).toHaveLength(3);
  });

  it("refuses a record of another program, of another account, and one it does not hold, and spends nothing", async () => {
    const stray = ticket(ME, 11);
    const theirs = ticket(SOMEONE, 12);
    const forged = ticket(ME, 13);
    const fake = createFakeShield({
      held: [held(stray, { program: OTHER_PROGRAM_ID }), held(theirs, { owner: SOMEONE }), held(forged, { owner: SOMEONE })],
      execute: [{ value: { transactionId: transactionId(1) } }],
    });
    await connected(fake);
    await expect(fake.executeTransaction(call(PROGRAM_ID, stray))).rejects.toThrow("The record belongs to another program");
    await expect(fake.executeTransaction(call(PROGRAM_ID, theirs))).rejects.toThrow("The record belongs to another account");
    await expect(fake.executeTransaction(call(PROGRAM_ID, forged))).rejects.toThrow("The record belongs to another account");
    await expect(fake.executeTransaction(call(PROGRAM_ID, ticket(ME, 99)))).rejects.toThrow("The wallet does not hold this record");
    expect(fake.held().map((r) => r.spent)).toEqual([false, false, false]);
    // No refusal used up the scripted answer: the stray record is spendable in its own program.
    await expect(fake.executeTransaction(call(OTHER_PROGRAM_ID, stray))).resolves.toEqual({ transactionId: transactionId(1) });
    expect(fake.held().map((r) => r.spent)).toEqual([true, false, false]);
  });

  it("knows a record however its plaintext is laid out, and takes one it comes to hold later", async () => {
    const mine = ticket(ME);
    const fake = createFakeShield({ execute: [{ value: { transactionId: transactionId(1) } }] });
    await connected(fake);
    await expect(fake.executeTransaction(call(PROGRAM_ID, mine))).rejects.toThrow("The wallet does not hold this record");
    fake.hold(held(mine));
    await expect(fake.executeTransaction(call(PROGRAM_ID, oneLine(mine)))).resolves.toEqual({ transactionId: transactionId(1) });
    expect(fake.held()).toEqual([{ program: PROGRAM_ID, recordName: "Ticket", plaintext: mine, owner: ME, spent: true }]);
  });

  it("spends nothing when Shield fails, never answers, or is not connected", async () => {
    const mine = ticket(ME);
    const fake = createFakeShield({ held: [held(mine)], execute: [{ error: "The prover failed" }, "hang"] });
    await expect(fake.executeTransaction(call(PROGRAM_ID, mine))).rejects.toThrow("Not connected");
    await connected(fake);
    await expect(fake.executeTransaction(call(PROGRAM_ID, mine))).rejects.toThrow("The prover failed");
    void fake.executeTransaction(call(PROGRAM_ID, mine));
    await Promise.resolve();
    expect(fake.held()[0]!.spent).toBe(false);
  });

  it("two copies of one record are two spends, and a call that names one record twice spends both or neither", async () => {
    const mine = ticket(ME);
    const fake = createFakeShield({ held: [held(mine), held(mine)], execute: [{ value: { transactionId: transactionId(1) } }] });
    await connected(fake);
    await fake.executeTransaction({ program: PROGRAM_ID, function: "swap", inputs: [mine, mine], privateFee: true });
    expect(fake.held().map((r) => r.spent)).toEqual([true, true]);
    const one = createFakeShield({ held: [held(mine)], execute: [{ value: { transactionId: transactionId(1) } }] });
    await connected(one);
    await expect(one.executeTransaction({ program: PROGRAM_ID, function: "swap", inputs: [mine, mine], privateFee: true })).rejects.toThrow("The record is already spent");
    expect(one.held()[0]!.spent).toBe(false);
  });

  it("an input that is not a record is left alone, as before", async () => {
    const fake = createFakeShield({ execute: [{ value: { transactionId: transactionId(1) } }] });
    await connected(fake);
    await expect(fake.executeTransaction({ program: PROGRAM_ID, function: "mint", inputs: [SOMEONE, "{ length: 1u16, words: [1field] }"], privateFee: false })).resolves.toEqual({ transactionId: transactionId(1) });
  });
});

describe("picking the records that can be spent", () => {
  it("keeps the unspent records Shield lists under the program and the record's name, with the right members, owned by the account", () => {
    const mine = ticket(ME);
    const second = ticket(ME, 8);
    const t = (plaintext: unknown, over: object = {}) => ({ programName: PROGRAM_ID, recordName: "Ticket", recordPlaintext: plaintext, ...over });
    const shown: unknown[] = [
      t(mine, { spent: false, uid: "1" }),
      t(second),
      t(ticket(ME, 14), { status: "Unspent" }),
      t(ticket(ME, 9), { spent: true }),
      t(ticket(ME, 10), { status: "spent" }),
      t(ticket(ME, 15), { status: "pending" }),
      t(ticket(ME, 16), { programName: OTHER_PROGRAM_ID }),
      { recordName: "Ticket", recordPlaintext: ticket(ME, 17), spent: false },
      t(ticket(ME, 11), { recordName: "Pass" }),
      { programName: PROGRAM_ID, recordPlaintext: ticket(ME, 12), spent: false },
      t(ticket(SOMEONE, 13)),
      t(pass(ME)),
      { programName: PROGRAM_ID, recordName: "Ticket", spent: false },
      t(7),
      null,
      "text",
      7,
    ];
    expect(spendableRecords(shown, TICKET, ME, "testnet")).toEqual([
      { programName: PROGRAM_ID, recordName: "Ticket", recordPlaintext: mine, spent: false },
      { programName: PROGRAM_ID, recordName: "Ticket", recordPlaintext: second },
      { programName: PROGRAM_ID, recordName: "Ticket", recordPlaintext: ticket(ME, 14), status: "Unspent" },
    ]);
    expect(spendableRecords(shown, TICKET, SOMEONE, "testnet").map((r) => r.recordPlaintext)).toEqual([ticket(SOMEONE, 13)]);
    expect(spendableRecords(shown, PASS, ME, "testnet")).toEqual([]);
    // On a network where the program has no id, nothing is spendable.
    expect(spendableRecords(shown, TICKET, ME, "mainnet")).toEqual([]);
    expect(spendableRecords("nothing" as never, TICKET, ME, "testnet")).toEqual([]);
    expect(Object.isFrozen(spendableRecords(shown, TICKET, ME, "testnet")[0])).toBe(true);
  });

  it("gives a record Shield lists twice once, whatever its layout, as Shield first listed it", () => {
    const mine = ticket(ME);
    const t = (plaintext: string, over: object = {}) => ({ programName: PROGRAM_ID, recordName: "Ticket", recordPlaintext: plaintext, ...over });
    const shown = [t(mine, { uid: "1" }), t(mine, { uid: "2" }), t(oneLine(mine)), t(mine.replace(/\n/g, "\r\n")), t(ticket(ME, 8)), t(ticket(ME, 8))];
    expect(spendableRecords(shown, TICKET, ME, "testnet")).toEqual([
      { programName: PROGRAM_ID, recordName: "Ticket", recordPlaintext: mine },
      { programName: PROGRAM_ID, recordName: "Ticket", recordPlaintext: ticket(ME, 8) },
    ]);
    // A copy Shield marks spent does not hide the unspent one after it.
    expect(spendableRecords([t(mine, { spent: true }), t(mine)], TICKET, ME, "testnet")).toHaveLength(1);
  });

  it("from readRecords to a spend: the record read is the record spent, and it is not offered again", async () => {
    const mine = ticket(ME);
    const { fake, explorer, vc } = setup({ held: [held(mine), held(ticket(SOMEONE, 9), { owner: SOMEONE })] });
    await connected(fake);
    const read = await readRecords(fake, explorer.network, MADE_UP.program as never, { status: "unspent" });
    if (!read.ok) throw new Error(read.reason);
    const [first] = spendableRecords(read.value.records, TICKET, read.value.address, explorer.network);
    expect(first?.recordPlaintext).toBe(mine);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(first)), vc)).toMatchObject({ outcome: "accepted" });
    expect(fake.calls.execute[0]!.inputs).toEqual([mine, "5u8"]);
    const after = await readRecords(fake, explorer.network, MADE_UP.program as never, { status: "unspent" });
    expect(after.ok && spendableRecords(after.value.records, TICKET, ME, explorer.network)).toEqual([]);
    // The same record read before the spend, sent again, is refused by Shield as spent.
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spend(first)), vc)).toMatchObject({ outcome: "wallet_error", message: "The record is already spent" });
  });
});

describe("the plain reason for each record refusal", () => {
  const refusals: [Refusal, keyof typeof RECORD_REFUSAL_WORDS][] = [
    [{ reason: "bad_input", index: 0, name: "ticket", problem: "not_a_record" }, "not_a_record"],
    [{ reason: "bad_input", index: 0, name: "ticket", problem: "other_program" }, "other_program"],
    [{ reason: "bad_input", index: 0, name: "ticket", problem: "other_record" }, "other_record"],
    [{ reason: "bad_input", index: 0, name: "ticket", problem: "wrong_record" }, "wrong_record"],
    [{ reason: "bad_input", index: 0, name: "ticket", problem: "spent" }, "spent"],
    [{ reason: "bad_input", index: 1, name: "b", problem: "same_record" }, "same_record"],
    [{ reason: "record_not_owned", index: 0, name: "ticket" }, "record_not_owned"],
    [{ reason: "private_fee_only", function: "spend" }, "private_fee_only"],
    [{ reason: "bad_record_spec", function: "triple", problem: "more_than_two_records" }, "more_than_two_records"],
    [{ reason: "bad_record_spec", function: "borrow", problem: "another_program" }, "another_program"],
  ];

  it("has one sentence or two for each, each saying nothing was sent, and every entry is used", () => {
    for (const [refusal, key] of refusals) {
      expect(recordRefusalWords(refusal)).toBe(RECORD_REFUSAL_WORDS[key]);
      expect(RECORD_REFUSAL_WORDS[key].endsWith("Nothing was sent.")).toBe(true);
    }
    expect(refusals.map(([, key]) => key).sort()).toEqual(Object.keys(RECORD_REFUSAL_WORDS).sort());
  });

  it("has none for a refusal that is not about a record", () => {
    expect(recordRefusalWords({ reason: "bad_input", index: 1, name: "stars", problem: "wrong_shape" })).toBeNull();
    expect(recordRefusalWords({ reason: "busy" })).toBeNull();
    expect(recordRefusalWords({ reason: "bad_fee_choice" })).toBeNull();
  });

  it("names no program, function or record, and says verified of nothing", () => {
    for (const words of Object.values(RECORD_REFUSAL_WORDS)) {
      expect(words).not.toMatch(/kalux_|\.aleo|Ticket|verif/i);
    }
  });
});
