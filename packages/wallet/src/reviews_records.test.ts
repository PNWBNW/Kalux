// The reviews program's own calls through the write path and the fake Shield (slice H6 of
// docs/architecture/HANDOFF.md): `accept_extended` spends a JobOffer and a slip (an Extension) in
// one call, and `offer`, which spends no record, is held to a private fee as the calls that spend
// one are. The program is put in chain's table for this file only (its deployments are replaced,
// as record_input.test.ts does); the function table, chain's builders, the write path, the input
// checks and the fake Shield are the real ones. Nothing here is the program: the fake Shield only
// spends what it holds, and what the program itself refuses is programs/run_tests.py's.
import { EXTENSION_RECORD, type InputShape, JOB_OFFER_RECORD, OFFER_COPY_RECORD, REVIEWS_PROGRAM, type ReviewsCall, acceptExtendedInputs, acceptInputs, extendInputs, formatValue, functionNames, functionSpec, isRecordShape, offerInputs, parseValue, programTable, sha256Hex } from "@kalux/chain";
import { describe, expect, it, vi } from "vitest";
import { createFakeShield, type FakeRecord, type FakeScript } from "./fake_wallet";
import type { ShieldRecord } from "./inputs";
import { recordRefusalWords } from "./record_words";
import { type WriteRequest, checkRequest, sendWrite } from "./send";
import { drive, json, status, testExplorer, transactionId } from "./test_support";

const PIN = vi.hoisted(() => ({ edition: 0, sha256: "ca48b8924f18e4afe20ab5d1aff3edda7f3d111d7795683007ba66dfbfd65026" }));
vi.mock("../../chain/src/deployments", async () => {
  const names = await vi.importActual<{ REVIEWS_PROGRAM: string; NAMES_PROGRAM: string }>("../../chain/src/program_names");
  // The names program too, which `review` touches, so every function of the reviews program can be checked; only the reviews program is ever read here.
  return { DEPLOYMENTS: { testnet: { [names.REVIEWS_PROGRAM]: PIN, [names.NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) } }, mainnet: {} } };
});

const ME = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const BUSINESS = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";

const programId = (): string => {
  const entry = programTable("testnet")[REVIEWS_PROGRAM];
  if (!entry.present) throw new Error("the reviews program is not in this test's table");
  return entry.id;
};
const programText = () => `program ${programId()};\n`;

const DAY = 28_800;
const OFFER_ID = "77field";
const ABOUT = "[ 5field.private, 6field.private ]";

/** A JobOffer's plaintext as Shield lays records out: one member a line. */
const jobOffer = (owner: string, acceptBy: number, nonce = 11) =>
  [
    "{",
    `  owner: ${owner}.private,`,
    `  business: ${BUSINESS}.private,`,
    `  offer_id: ${OFFER_ID}.private,`,
    `  accept_by: ${acceptBy}u32.private,`,
    `  about: ${ABOUT},`,
    "  kind: 2u8.private,",
    "  terms: 99field.private,",
    "  partner: 1u16.private,",
    "  ext: 0field.private,",
    `  _nonce: ${nonce}group.public,`,
    "  _version: 1u8.public",
    "}",
  ].join("\n");

/** A slip (Extension) for the same offer. */
const slip = (owner: string, acceptBy: number, nonce = 12) => `{ owner: ${owner}.private, business: ${BUSINESS}.private, offer_id: ${OFFER_ID}.private, accept_by: ${acceptBy}u32.private, _nonce: ${nonce}group.public, _version: 1u8.public }`;

/** The business's OfferCopy, for `extend`. */
const offerCopy = (owner: string, acceptBy: number, nonce = 13) =>
  `{ owner: ${owner}.private, to: ${BUSINESS}.private, offer_id: ${OFFER_ID}.private, accept_by: ${acceptBy}u32.private, about: ${ABOUT}, kind: 2u8.private, terms: 99field.private, partner: 1u16.private, ext: 0field.private, _nonce: ${nonce}group.public, _version: 1u8.public }`;

const listed = (recordName: string, plaintext: string, over: Partial<ShieldRecord> = {}): ShieldRecord => ({ programName: programId(), recordName, recordPlaintext: plaintext, spent: false, ...over });
const held = (recordName: string, plaintext: string, over: Partial<FakeRecord> = {}): FakeRecord => ({ program: programId(), recordName, plaintext, ...over });

const SALT = new Uint8Array(31).fill(3);
const FIRST = 10 * DAY;
const LATER = 14 * DAY;

/** A call built by chain's builder, as the app's port makes a request of it. */
function requestOf(built: { ok: true; value: ReviewsCall } | { ok: false; reason: string }, fee: "private" | "public" = "private"): WriteRequest {
  if (!built.ok) throw new Error(`the builder refused: ${built.reason}`);
  return { ...built.value, fee, touches: [] } as unknown as WriteRequest;
}

const acceptExtended = (offer: ShieldRecord, s: ShieldRecord, fee: "private" | "public" = "private", validUntil = FIRST + DAY) => requestOf(acceptExtendedInputs(offer, s, SALT, ME, validUntil), fee);

function setup(heldRecords: FakeRecord[] = [], execute: FakeScript["execute"] = [{ value: { transactionId: transactionId(1) } }]) {
  const fake = createFakeShield({ held: heldRecords, execute });
  const { explorer, vc, net } = testExplorer((url) => {
    const m = /\/program\/([a-z0-9_]+\.aleo)(\/latest_edition)?$/.exec(url);
    if (m) {
      if (m[1] !== programId()) return [status(404)];
      return [m[2] ? json(PIN.edition) : json(programText())];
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

describe("the reviews program in this test's table", () => {
  it("is present on testnet with the pin of the text the scripted explorer gives", async () => {
    expect(programId()).toBe(`${REVIEWS_PROGRAM}.aleo`);
    expect(await sha256Hex(programText())).toBe(PIN.sha256);
  });
});

describe("accept_extended: an offer and a slip in one call", () => {
  it("the fake Shield spends the offer and the slip in one call, with both plaintexts in their places and a private fee", async () => {
    const offer = jobOffer(ME, FIRST);
    const later = slip(ME, LATER);
    const { fake, explorer, vc, net } = setup([held(JOB_OFFER_RECORD.record, offer), held(EXTENSION_RECORD.record, later)]);
    await connected(fake);
    const request = acceptExtended(listed(JOB_OFFER_RECORD.record, offer), listed(EXTENSION_RECORD.record, later));
    const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request), vc);
    expect(r).toEqual({ outcome: "accepted", handle: transactionId(1), transactionId: transactionId(1), checked: [REVIEWS_PROGRAM] });
    expect(fake.calls.execute).toHaveLength(1);
    const [call] = fake.calls.execute;
    expect(call).toMatchObject({ program: programId(), function: request.function, privateFee: true });
    expect(call!.inputs.slice(0, 2)).toEqual([offer, later]);
    expect(call!.inputs.slice(3)).toEqual([ME, `${FIRST + DAY}u32`]);
    // Both records are spent by that one call, and the fake refuses either again.
    expect(fake.held().map((h) => [h.recordName, h.spent])).toEqual([
      [JOB_OFFER_RECORD.record, true],
      [EXTENSION_RECORD.record, true],
    ]);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request), vc)).toMatchObject({ outcome: "wallet_error", message: "The record is already spent" });
    expect(net.calls.filter((u) => u.includes("/program/"))).toHaveLength(4);
  });

  it("checkRequest names both records, the offer and the slip, as the function table orders them", () => {
    const checked = checkRequest(acceptExtended(listed(JOB_OFFER_RECORD.record, jobOffer(ME, FIRST)), listed(EXTENSION_RECORD.record, slip(ME, LATER))), "testnet");
    expect(checked).toMatchObject({ reason: null, records: [{ index: 0, name: "offer", owner: ME }, { index: 1, name: "slip", owner: ME }], programs: [REVIEWS_PROGRAM] });
  });

  it("refuses a public fee before the explorer or Shield, and spends neither record", async () => {
    const offer = jobOffer(ME, FIRST);
    const later = slip(ME, LATER);
    const { fake, explorer, vc, net } = setup([held(JOB_OFFER_RECORD.record, offer), held(EXTENSION_RECORD.record, later)]);
    await connected(fake);
    const request = acceptExtended(listed(JOB_OFFER_RECORD.record, offer), listed(EXTENSION_RECORD.record, later), "public");
    const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request), vc);
    expect(r).toEqual({ outcome: "refused", reason: "private_fee_only", function: request.function });
    expect(fake.calls.execute).toEqual([]);
    expect(net.calls).toEqual([]);
    expect(fake.held().map((h) => h.spent)).toEqual([false, false]);
  });

  it("refuses the slip where the offer belongs, and the offer where the slip belongs, before Shield", async () => {
    const offer = listed(JOB_OFFER_RECORD.record, jobOffer(ME, FIRST));
    const later = listed(EXTENSION_RECORD.record, slip(ME, LATER));
    const built = requestOf(acceptExtendedInputs(offer, later, SALT, ME, FIRST + DAY));
    const swapped = { ...built, inputs: [later, offer, ...built.inputs.slice(2)] } as unknown as WriteRequest;
    const { fake, explorer, vc, net } = setup();
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, swapped), vc)).toEqual({ outcome: "refused", reason: "bad_input", index: 0, name: "offer", problem: "other_record" });
    // The slip's own label on the offer's place is refused there too, by its members.
    const relabelled = { ...built, inputs: [{ ...later, recordName: JOB_OFFER_RECORD.record }, later, ...built.inputs.slice(2)] } as unknown as WriteRequest;
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, relabelled), vc)).toEqual({ outcome: "refused", reason: "bad_input", index: 0, name: "offer", problem: "wrong_record" });
    expect(fake.calls.execute).toEqual([]);
    expect(net.calls).toEqual([]);
  });

  it("refuses a slip Shield marks spent, at the slip's place, before the explorer or Shield", async () => {
    const offer = listed(JOB_OFFER_RECORD.record, jobOffer(ME, FIRST));
    const built = requestOf(acceptExtendedInputs(offer, listed(EXTENSION_RECORD.record, slip(ME, LATER)), SALT, ME, FIRST + DAY));
    const spentSlip = { ...built, inputs: [offer, listed(EXTENSION_RECORD.record, slip(ME, LATER), { spent: true }), ...built.inputs.slice(2)] } as unknown as WriteRequest;
    const { fake, explorer, vc, net } = setup();
    await connected(fake);
    const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, spentSlip), vc);
    expect(r).toEqual({ outcome: "refused", reason: "bad_input", index: 1, name: "slip", problem: "spent" });
    expect(r.outcome === "refused" && recordRefusalWords(r)).toBe("The wallet says this record is already spent. Nothing was sent.");
    expect(fake.calls.execute).toEqual([]);
    expect(net.calls).toEqual([]);
  });

  it("refuses a slip whose plaintext names another account, naming the slip, before the explorer or Shield", async () => {
    const offer = listed(JOB_OFFER_RECORD.record, jobOffer(ME, FIRST));
    const built = requestOf(acceptExtendedInputs(offer, listed(EXTENSION_RECORD.record, slip(ME, LATER)), SALT, ME, FIRST + DAY));
    const theirs = { ...built, inputs: [offer, listed(EXTENSION_RECORD.record, slip(BUSINESS, LATER)), ...built.inputs.slice(2)] } as unknown as WriteRequest;
    const { fake, explorer, vc, net } = setup([held(JOB_OFFER_RECORD.record, jobOffer(ME, FIRST)), held(EXTENSION_RECORD.record, slip(BUSINESS, LATER), { owner: BUSINESS })]);
    await connected(fake);
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, theirs), vc)).toEqual({ outcome: "refused", reason: "record_not_owned", index: 1, name: "slip" });
    expect(fake.calls.execute).toEqual([]);
    expect(net.calls).toEqual([]);
    expect(fake.held().map((h) => h.spent)).toEqual([false, false]);
  });

  it("when the slip was already spent elsewhere, Shield refuses the call and the offer stays unspent", async () => {
    const offer = jobOffer(ME, FIRST);
    const later = slip(ME, LATER);
    const { fake, explorer, vc } = setup([held(JOB_OFFER_RECORD.record, offer), held(EXTENSION_RECORD.record, later, { spent: true })]);
    await connected(fake);
    const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, acceptExtended(listed(JOB_OFFER_RECORD.record, offer), listed(EXTENSION_RECORD.record, later))), vc);
    expect(r).toEqual({ outcome: "wallet_error", message: "The record is already spent", checked: [REVIEWS_PROGRAM] });
    expect(fake.held().map((h) => h.spent)).toEqual([false, true]);
    // The offer alone can still be accepted to its own deadline.
    const alone = requestOf(acceptInputs(listed(JOB_OFFER_RECORD.record, offer), SALT, ME, FIRST));
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, alone), vc)).toMatchObject({ outcome: "accepted" });
    expect(fake.held().map((h) => h.spent)).toEqual([true, true]);
  });
});

describe("offer: a private fee only, though it spends no record", () => {
  const offerRequest = (fee: "private" | "public") =>
    requestOf(offerInputs({ business: BUSINESS, to: ME, nonce: new Uint8Array(31).fill(9), acceptBy: FIRST, about: new Uint8Array(32).fill(1), kind: 2, terms: 99n, partner: 1 }), fee);

  it("is marked private fee only in chain's function table and takes no record", () => {
    const spec = functionSpec(REVIEWS_PROGRAM, offerRequest("private").function)!;
    expect(spec.privateFeeOnly).toBe(true);
    expect(spec.inputs.some(([, shape]) => typeof shape === "object" && "record" in shape)).toBe(false);
  });

  it("refuses a public fee for offer before the explorer or Shield, with the plain words", async () => {
    const { fake, explorer, vc, net } = setup();
    await connected(fake);
    const request = offerRequest("public");
    const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request), vc);
    expect(r).toEqual({ outcome: "refused", reason: "private_fee_only", function: request.function });
    expect(r.outcome === "refused" && recordRefusalWords(r)).toBe("This step is paid with a private fee only, so the fee does not name the account. Nothing was sent.");
    expect(fake.calls.execute).toEqual([]);
    expect(net.calls).toEqual([]);
  });

  it("sends offer with a private fee, and nothing is spent", async () => {
    const { fake, explorer, vc } = setup();
    await connected(fake);
    const request = offerRequest("private");
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request), vc)).toMatchObject({ outcome: "accepted" });
    expect(fake.calls.execute).toEqual([{ program: programId(), function: request.function, inputs: request.inputs, privateFee: true }]);
  });

  it("an admin function of the same program, not marked, may still pay a public fee", () => {
    const fn = "add_partner";
    expect(functionSpec(REVIEWS_PROGRAM, fn)?.privateFeeOnly).toBeUndefined();
    expect(checkRequest({ program: REVIEWS_PROGRAM, function: fn, inputs: ["1u16"], fee: "public", touches: [] } as unknown as WriteRequest, "testnet", { allowAdmin: true })).toMatchObject({ reason: null });
  });
});

describe("extend: one record, private fee only", () => {
  it("spends the business's copy with a private fee, and refuses a public one before Shield", async () => {
    const copy = offerCopy(ME, FIRST);
    const { fake, explorer, vc, net } = setup([held(OFFER_COPY_RECORD.record, copy)]);
    await connected(fake);
    const pub = requestOf(extendInputs(listed(OFFER_COPY_RECORD.record, copy), LATER), "public");
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, pub), vc)).toEqual({ outcome: "refused", reason: "private_fee_only", function: pub.function });
    expect(net.calls).toEqual([]);
    const priv = requestOf(extendInputs(listed(OFFER_COPY_RECORD.record, copy), LATER));
    expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, priv), vc)).toMatchObject({ outcome: "accepted" });
    expect(fake.calls.execute).toEqual([{ program: programId(), function: priv.function, inputs: [copy, `${LATER}u32`], privateFee: true }]);
    expect(fake.held()[0]!.spent).toBe(true);
  });
});

describe("every function of the reviews program: which may pay a public fee", () => {
  /** A value of this shape in Aleo's text, every literal zero (an address is this account), each literal with `suffix`. */
  const valueOf = (shape: InputShape, suffix: string): string => {
    if (typeof shape === "string") return `${shape === "address" ? ME : shape === "bool" ? "false" : `0${shape}`}${suffix}`;
    if ("array" in shape) return `[ ${Array.from({ length: shape.length }, () => valueOf(shape.array, suffix)).join(", ")} ]`;
    return `{ ${shape.members.map(([name, member]) => `${name}: ${valueOf(member, suffix)}`).join(", ")} }`;
  };
  const canonical = (text: string): string => {
    const parsed = parseValue(text);
    const formatted = parsed.ok ? formatValue(parsed.value) : null;
    if (formatted === null || !formatted.ok) throw new Error(`not a value: ${text}`);
    return formatted.value;
  };
  /** Inputs the write path takes for this function: each record listed as Shield lists it, owned by this account, each with its own nonce. */
  const inputsOf = (fn: string) =>
    functionSpec(REVIEWS_PROGRAM, fn)!.inputs.map(([, shape], i) =>
      isRecordShape(shape)
        ? listed(shape.record, `{ owner: ${ME}.private, ${shape.members.map(([name, member]) => `${name}: ${valueOf(member, ".private")}, `).join("")}_nonce: ${100 + i}group.public, _version: 1u8.public }`)
        : canonical(valueOf(shape, "")),
    );
  const call = (fn: string, fee: "private" | "public") => ({ program: REVIEWS_PROGRAM, function: fn, inputs: inputsOf(fn), fee, touches: [] }) as unknown as WriteRequest;

  it("refuses a public fee for exactly offer and the six that spend a record, each before the explorer or Shield; with a private fee each passes the checks", async () => {
    const refused: string[] = [];
    for (const fn of functionNames(REVIEWS_PROGRAM)) {
      const admin = { allowAdmin: functionSpec(REVIEWS_PROGRAM, fn)!.admin };
      // The twin: the same inputs with a private fee pass every check that needs no network.
      expect(checkRequest(call(fn, "private"), "testnet", admin), fn).toMatchObject({ reason: null });
      const pub = checkRequest(call(fn, "public"), "testnet", admin);
      if (pub.reason === null) continue;
      expect(pub, fn).toEqual({ reason: "private_fee_only", function: fn });
      const { fake, explorer, vc, net } = setup();
      await connected(fake);
      expect(await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, call(fn, "public"), admin), vc), fn).toEqual({ outcome: "refused", reason: "private_fee_only", function: fn });
      expect(fake.calls.execute, fn).toEqual([]);
      expect(net.calls, fn).toEqual([]);
      refused.push(fn);
    }
    expect(refused.sort()).toEqual(["accept", "accept_extended", "extend", "offer", "review", "revise", "withdraw"]);
  });
});
