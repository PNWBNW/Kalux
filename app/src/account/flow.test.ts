import { NAMES_FUNCTIONS, NAMES_PROGRAM, NETWORKS, nameMappingKey, registerInputs } from "@kalux/chain";
import type { Name } from "@kalux/core";
import { addRecoveryKey, exportAccount, importAccount, logOut, resetWithRecoveryKey, resumeSession, unlockAll, vaultContext, MemoryStore } from "@kalux/vault";
import { type WriteResult, createConnection, createFakeShield, sendWrite } from "@kalux/wallet";
import { describe, expect, it } from "vitest";
import { linkShield, registerName } from "./flow";
import { availability, checkTypedName, namesOpen, registerRequest } from "./names";
import { NEW_SETUP, SETUP_COLLECTION, chooseRecovery, putOffName, putOffWallet, setupStep } from "./setup";
import { makeAccount, readAccountState, saveMove } from "./store";
import { ADDRESS_A, ADDRESS_B, NAMES_LIVE, PASSPHRASE, memoryVault, namesPath, scriptedExplorer } from "./test_support";

/** The names program's registration gate, as the explorer is asked for it. */
const OPEN = namesPath("registration_open", "0u8");

// Setup end to end, below the screens: the vault in memory, the fake Shield, and an explorer that
// answers from a script. The program table is the real one (no program deployed) unless a test
// passes the table in which the names program is live.

const NAME = "cedar-fence" as Name;
const key = (name: string) => {
  const k = nameMappingKey(name);
  if (!k.ok) throw new Error(k.reason);
  return k.value;
};
const ownerPath = (name: string) => namesPath("owner_of", key(name));
const kindPath = (address: string) => namesPath("account_kind", address);

async function connectedFake(address = ADDRESS_A) {
  const fake = createFakeShield({ address, connect: ["approve"] });
  const connection = createConnection(fake, { network: NETWORKS.testnet, phone: false });
  connection.start();
  const state = await connection.connect();
  connection.stop();
  if (state.status !== "connected") throw new Error(state.status);
  return { fake, address: state.address };
}

const accepted = (): WriteResult => ({ outcome: "accepted", handle: "h", transactionId: "at1", checked: [NAMES_PROGRAM] }) as unknown as WriteResult;

describe("an account made at setup", () => {
  it("is made for each door, with a profile of the door's kind and a fresh setup record", async () => {
    const ctx = memoryVault();
    for (const [role, kind] of [["worker", "person"], ["business", "business"], ["customer", "person"]] as const) {
      const made = await makeAccount(ctx, { username: `ana-${role}`, role, passphrase: PASSPHRASE, stayLoggedIn: false });
      expect(made.ok).toBe(true);
      if (!made.ok) return;
      const read = await readAccountState(made.session);
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      expect(read.state.profile.accountKind).toBe(kind);
      expect(read.state.profile.name).toBeNull();
      expect(setupStep({ door: role, setup: read.state.setup, profile: read.state.profile, namesOpen: false })).toBe("recovery");
    }
  });

  it("keeps a business and a person apart under one username, and says why", async () => {
    const ctx = memoryVault();
    const worker = await makeAccount(ctx, { username: "ben", role: "worker", passphrase: PASSPHRASE, stayLoggedIn: false });
    expect(worker.ok).toBe(true);
    const business = await makeAccount(ctx, { username: "ben", role: "business", passphrase: PASSPHRASE, stayLoggedIn: false });
    expect(business).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "PERSON_USERNAME" });
    const customer = await makeAccount(ctx, { username: "ben", role: "customer", passphrase: PASSPHRASE, stayLoggedIn: false });
    expect(customer.ok).toBe(true);
  });

  it("refuses a weak passphrase with the vault's own words", async () => {
    const made = await makeAccount(memoryVault(), { username: "cleo", role: "worker", passphrase: "password", stayLoggedIn: false });
    expect(made.ok).toBe(false);
    if (made.ok || made.reason !== "WEAK_PASSPHRASE") throw new Error("expected WEAK_PASSPHRASE");
    expect(made.problems).toContain("Use at least 12 characters");
  });

  it("stays logged in only when the person ticks it, and logging out forgets it", async () => {
    const ctx = memoryVault();
    await makeAccount(ctx, { username: "dee", role: "customer", passphrase: PASSPHRASE, stayLoggedIn: false });
    expect(await resumeSession(ctx)).toBeNull();
    const made = await makeAccount(ctx, { username: "eli", role: "customer", passphrase: PASSPHRASE, stayLoggedIn: true });
    if (!made.ok) throw new Error(made.reason);
    const resumed = await resumeSession(ctx);
    expect(resumed?.session.username).toBe("eli");
    expect(await logOut(ctx, made.session)).toBe(true);
    expect(await resumeSession(ctx)).toBeNull();
  });

  it("logs back in, and opens every account the username and passphrase hold", async () => {
    const ctx = memoryVault();
    await makeAccount(ctx, { username: "fay", role: "worker", passphrase: PASSPHRASE, stayLoggedIn: false });
    await makeAccount(ctx, { username: "fay", role: "customer", passphrase: PASSPHRASE, stayLoggedIn: false });
    const all = await unlockAll(ctx, { username: "FAY ", passphrase: PASSPHRASE });
    expect(all.ok && all.sessions.map((s) => s.role).sort()).toEqual(["customer", "worker"]);
    expect(await unlockAll(ctx, { username: "fay", passphrase: "copper lantern river meadoW" })).toEqual({ ok: false, reason: "NO_MATCH" });
  });

  it("reopens with the recovery key after the passphrase is lost, with setup where it was", async () => {
    const ctx = memoryVault();
    const made = await makeAccount(ctx, { username: "gus", role: "business", passphrase: PASSPHRASE, stayLoggedIn: false });
    if (!made.ok) throw new Error(made.reason);
    const code = await addRecoveryKey(ctx, { username: "gus", role: "business", passphrase: PASSPHRASE });
    if (!code.ok) throw new Error("no code");
    await saveMove(made.session, (s) => chooseRecovery(s, "made"));
    made.session.lock();
    const reset = await resetWithRecoveryKey(ctx, { username: "gus", role: "business", code: code.code, newPassphrase: "slate harbor ember willow" });
    if (!reset.ok) throw new Error(reset.reason);
    const read = await readAccountState(reset.session);
    expect(read.ok && read.state.setup.recovery).toBe("made");
  });

  it("opens from a saved-account file on another device, setup and all", async () => {
    const ctx = memoryVault();
    const made = await makeAccount(ctx, { username: "hal", role: "worker", passphrase: PASSPHRASE, stayLoggedIn: false });
    if (!made.ok) throw new Error(made.reason);
    await saveMove(made.session, (s) => chooseRecovery(s, "skipped"));
    const file = await exportAccount(ctx, made.session);
    const other = vaultContext({ store: new MemoryStore() });
    const opened = await importAccount(other, { file, username: "hal", role: "worker", passphrase: PASSPHRASE });
    if (!opened.ok) throw new Error(opened.reason);
    const read = await readAccountState(opened.session);
    expect(read.ok && read.state.setup.recovery).toBe("skipped");
    expect(await importAccount(other, { file, username: "hal", role: "customer", passphrase: PASSPHRASE })).toEqual({ ok: false, reason: "WRONG_ACCOUNT" });
  });
});

describe("a stored record that does not read", () => {
  it("is reported, refuses every move and is never written over", async () => {
    const made = await makeAccount(memoryVault(), { username: "ivy", role: "worker", passphrase: PASSPHRASE, stayLoggedIn: false });
    if (!made.ok) throw new Error(made.reason);
    const newer = { ...NEW_SETUP, v: 2, recovery: "made" };
    const damaged = { ...NEW_SETUP, recovery: "maybe" };
    for (const [stored, reason] of [[newer, "newer_version"], [damaged, "damaged"]] as const) {
      await made.session.transaction(async (tx) => {
        tx.write(SETUP_COLLECTION, stored);
      });
      expect(await readAccountState(made.session)).toEqual({ ok: false, reason });
      expect(await saveMove(made.session, (s) => chooseRecovery(s, "skipped"))).toEqual({ ok: false, reason: "unreadable" });
      expect(await made.session.read(SETUP_COLLECTION)).toEqual(stored);
    }
  });
});

describe("linking Shield", () => {
  it("links the fake wallet while the names program is not live, reading nothing from the explorer", async () => {
    const ctx = memoryVault();
    const made = await makeAccount(ctx, { username: "ida", role: "worker", passphrase: PASSPHRASE, stayLoggedIn: false });
    if (!made.ok) throw new Error(made.reason);
    const { address } = await connectedFake();
    const { explorer, asked } = scriptedExplorer();
    const linked = await linkShield({ explorer }, made.session, address);
    expect(linked).toEqual({ ok: true, check: { state: "not_open" } });
    expect(asked).toEqual([]);
    const read = await readAccountState(made.session);
    expect(read.ok && read.state.setup.wallet).toBe(address);
  });

  it("refuses a business's wallet for a person's account, and the reverse, once it can read the kind", async () => {
    const ctx = memoryVault();
    const { explorer } = scriptedExplorer({ [kindPath(ADDRESS_A)]: "1u8", [kindPath(ADDRESS_B)]: "2u8" });
    const chain = { explorer, table: NAMES_LIVE };
    const worker = await makeAccount(ctx, { username: "joe", role: "worker", passphrase: PASSPHRASE, stayLoggedIn: false });
    const business = await makeAccount(ctx, { username: "joe-shop", role: "business", passphrase: PASSPHRASE, stayLoggedIn: false });
    if (!worker.ok || !business.ok) throw new Error("not made");
    expect(await linkShield(chain, worker.session, ADDRESS_A)).toEqual({ ok: false, check: { state: "other_kind", kind: "business", needed: "person" } });
    expect(await linkShield(chain, business.session, ADDRESS_B)).toEqual({ ok: false, check: { state: "other_kind", kind: "person", needed: "business" } });
    const read = await readAccountState(worker.session);
    expect(read.ok && read.state.setup.wallet).toBeNull();
    expect((await linkShield(chain, worker.session, ADDRESS_B)).ok).toBe(true);
    expect((await linkShield(chain, business.session, ADDRESS_A)).ok).toBe(true);
  });
});

describe("registering a name", () => {
  async function linkedWorker(role: "worker" | "business" | "customer" = "worker") {
    const ctx = memoryVault();
    const made = await makeAccount(ctx, { username: `kim-${role}`, role, passphrase: PASSPHRASE, stayLoggedIn: false });
    if (!made.ok) throw new Error(made.reason);
    await saveMove(made.session, (s) => chooseRecovery(s, "skipped"));
    return made.session;
  }

  it("says names are not open while the program is absent, asks nothing of the wallet, and keeps no name", async () => {
    const session = await linkedWorker();
    const { fake, address } = await connectedFake();
    const { explorer, asked } = scriptedExplorer();
    expect(namesOpen({ explorer })).toBe(false);
    const out = await registerName({ chain: { explorer }, send: (r) => sendWrite({ port: fake, explorer }, r) }, session, { name: NAME, fieldOfWork: "none", address });
    expect(out).toEqual({ state: "not_open" });
    expect(fake.calls.execute).toHaveLength(0);
    expect(asked).toEqual([]);
    const read = await readAccountState(session);
    expect(read.ok && read.state.profile.name).toBeNull();
  });

  it("lets the person finish for now, unfinished, and never marks the name as registered", async () => {
    const session = await linkedWorker("customer");
    await saveMove(session, (s) => putOffWallet(s, false));
    await saveMove(session, (s) => putOffName(s, false));
    const read = await readAccountState(session);
    if (!read.ok) throw new Error(read.reason);
    expect(setupStep({ door: "customer", setup: read.state.setup, profile: read.state.profile, namesOpen: false })).toBe("done");
    expect(read.state.profile.name).toBeNull();
  });

  it("goes through the wallet's one write path, which refuses while the program table has no names program", async () => {
    const session = await linkedWorker("business");
    const { fake, address } = await connectedFake();
    const { explorer } = scriptedExplorer({ "block/height/latest": 100 });
    const out = await registerName(
      { chain: { explorer, table: NAMES_LIVE }, send: (r) => sendWrite({ port: fake, explorer }, r) },
      session,
      { name: NAME, fieldOfWork: "plumbing", address },
    );
    expect(out).toEqual({ state: "not_open" });
    expect(fake.calls.execute).toHaveLength(0);
    const read = await readAccountState(session);
    if (!read.ok) throw new Error(read.reason);
    expect(read.state.profile.name).toBeNull();
    // The field of work is kept: picking one needs no program.
    expect(read.state.profile.fieldOfWork).toBe("plumbing");
  });

  it("builds the register request from core's codes", () => {
    const built = registerRequest(NAME, "business", "plumbing");
    // The function's name comes from chain's builder, as the app's does: never written out here (K-09).
    const fromChain = registerInputs(NAME, "business", "plumbing");
    if (!fromChain.ok) throw new Error(fromChain.reason);
    expect(Object.keys(NAMES_FUNCTIONS)).toContain(fromChain.value.function);
    expect(built.ok && built.request).toMatchObject({ program: NAMES_PROGRAM, function: fromChain.value.function, fee: "public", touches: [] });
    expect(built.ok && built.request.inputs.slice(1)).toEqual(["1u8", "4u8"]);
    const person = registerRequest(NAME, "customer", "plumbing");
    expect(person.ok && person.request.inputs.slice(1)).toEqual(["2u8", "0u8"]);
  });

  it("keeps the name only after an accepted write that the chain then confirms", async () => {
    const session = await linkedWorker();
    const sent: unknown[] = [];
    const send = async (r: unknown) => {
      sent.push(r);
      return accepted();
    };
    // The chain does not show the name as ours: not kept.
    const unconfirmed = scriptedExplorer({ "block/height/latest": 100, [OPEN]: "true" });
    expect(await registerName({ chain: { explorer: unconfirmed.explorer, table: NAMES_LIVE }, send }, session, { name: NAME, fieldOfWork: "none", address: ADDRESS_A })).toEqual({ state: "unconfirmed" });
    let read = await readAccountState(session);
    expect(read.ok && read.state.profile.name).toBeNull();

    // After the write, owner_of names this account.
    let writes = 0;
    const { explorer } = scriptedExplorer({ "block/height/latest": 100, [OPEN]: "true" });
    const confirming = { ...explorer, mapping: async (...args: Parameters<typeof explorer.mapping>) => (args[1] === "owner_of" && writes > 0 ? { ok: true as const, value: { present: true as const, text: ADDRESS_A, value: { kind: "literal" as const, literal: { type: "address" as const, value: ADDRESS_A } } } } : explorer.mapping(...args)) };
    const out = await registerName({ chain: { explorer: confirming as typeof explorer, table: NAMES_LIVE }, send: async (r) => { writes++; return send(r); } }, session, { name: NAME, fieldOfWork: "none", address: ADDRESS_A });
    expect(out).toEqual({ state: "registered", name: NAME });
    read = await readAccountState(session);
    expect(read.ok && read.state.profile.name).toBe(NAME);
    expect(sent).toHaveLength(2);
  });

  it("does not send for a name someone holds, a reserved one, or one in another account's hold", async () => {
    const session = await linkedWorker();
    let sends = 0;
    const send = async () => {
      sends++;
      return accepted();
    };
    const taken = scriptedExplorer({ [ownerPath(NAME)]: ADDRESS_B });
    expect(await registerName({ chain: { explorer: taken.explorer, table: NAMES_LIVE }, send }, session, { name: NAME, fieldOfWork: "none", address: ADDRESS_A })).toEqual({ state: "unavailable", why: "taken" });
    const reserved = scriptedExplorer({ [namesPath("reserved", key(NAME))]: "true" });
    expect(await availability({ explorer: reserved.explorer, table: NAMES_LIVE }, NAME, ADDRESS_A)).toEqual({ state: "reserved" });
    const reservedForB = scriptedExplorer({ [namesPath("reserved_for", key(NAME))]: ADDRESS_B, [OPEN]: "true" });
    expect(await availability({ explorer: reservedForB.explorer, table: NAMES_LIVE }, NAME, ADDRESS_A)).toEqual({ state: "reserved" });
    expect(await availability({ explorer: reservedForB.explorer, table: NAMES_LIVE }, NAME, ADDRESS_B)).toEqual({ state: "free" });
    const held = scriptedExplorer({
      [namesPath("released", key(NAME))]: `{\n  by: ${ADDRESS_B},\n  height: 50u32\n}`,
      "block/height/latest": 100,
      [OPEN]: "true",
    });
    expect(await availability({ explorer: held.explorer, table: NAMES_LIVE }, NAME, ADDRESS_A)).toEqual({ state: "held" });
    expect(await availability({ explorer: held.explorer, table: NAMES_LIVE }, NAME, ADDRESS_B)).toEqual({ state: "free" });
    expect(sends).toBe(0);
  });

  it("does not send while the admin has not opened registration, even for a free name", async () => {
    const session = await linkedWorker();
    let sends = 0;
    const send = async () => {
      sends++;
      return accepted();
    };
    const closed = scriptedExplorer({ "block/height/latest": 100 });
    expect(await availability({ explorer: closed.explorer, table: NAMES_LIVE }, NAME, ADDRESS_A)).toEqual({ state: "not_open" });
    expect(closed.asked).toContain(OPEN);
    expect(await registerName({ chain: { explorer: closed.explorer, table: NAMES_LIVE }, send }, session, { name: NAME, fieldOfWork: "none", address: ADDRESS_A })).toEqual({ state: "not_open" });
    const open = scriptedExplorer({ "block/height/latest": 100, [OPEN]: "true" });
    expect(await availability({ explorer: open.explorer, table: NAMES_LIVE }, NAME, ADDRESS_A)).toEqual({ state: "free" });
    expect(sends).toBe(0);
  });
});

describe("the name as the person types", () => {
  it("applies core's rule, the reserved list and the look-alike warning", () => {
    expect(checkTypedName("  ")).toEqual({ state: "empty" });
    expect(checkTypedName("ab")).toMatchObject({ state: "bad", problem: "too_short" });
    expect(checkTypedName("ａbc")).toMatchObject({ state: "bad", problem: "not_ascii" });
    expect(checkTypedName("Cedar--Fence")).toMatchObject({ state: "bad", problem: "double_hyphen" });
    expect(checkTypedName("Cedar-Fence")).toEqual({ state: "ok", name: "cedar-fence" });
    expect(checkTypedName("support")).toMatchObject({ state: "reserved", word: "support", exact: true });
    expect(checkTypedName("kalvx")).toMatchObject({ state: "reserved", word: "kalux", exact: false });
    expect(checkTypedName("site-admin")).toMatchObject({ state: "reserved", exact: false });
    expect(checkTypedName("cedar-fenc3", ["cedar-fence"])).toEqual({ state: "look_alike", name: "cedar-fenc3", like: "cedar-fence" });
  });
});
