// The recovery key, and slots opened by key material from elsewhere.
import { afterEach, describe, expect, it, vi } from "vitest";
import { changePassphrase, deleteAccount, unlockAccount } from "./accounts";
import { addKeySlot, addRecoveryKey, describeKeySlots, removeKeySlot, removeRecoveryKey, resetWithRecoveryKey, unlockWithKeySlot } from "./slots";
import { ALICE, BOB, contextOn, flipBase64, flipBit, makeDevice, mustCreate, rawPut, rawRows, rawStore } from "./test_support";

afterEach(() => vi.restoreAllMocks());

const NO_MATCH = { ok: false, reason: "NO_MATCH" };
const NEXT = "velvet anchor museum thirty";

async function codeFor(ctx: Parameters<typeof addRecoveryKey>[0], credentials = ALICE): Promise<string> {
  const made = await addRecoveryKey(ctx, credentials);
  if (!made.ok) throw new Error("no recovery key was made");
  return made.code;
}

describe("the recovery key", () => {
  it("is shown once and stored nowhere", async () => {
    const { ctx, factory } = makeDevice();
    await mustCreate(ctx);
    const code = await codeFor(ctx);
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
    const stored = JSON.stringify(await rawRows(factory));
    expect(stored).not.toContain(code);
    expect(stored).not.toContain(code.replaceAll("-", ""));
    expect(stored.toLowerCase()).not.toContain(code.replaceAll("-", "").toLowerCase());
    const record = (await rawStore(factory, "accounts"))[0]!.value as { slots: { recovery: { kdf: unknown } } };
    expect(record.slots.recovery.kdf).toMatchObject({ name: "HKDF-SHA256" });
  });

  it("takes the passphrase to make", async () => {
    const { ctx, factory } = makeDevice();
    await mustCreate(ctx);
    expect(await addRecoveryKey(ctx, { ...ALICE, passphrase: "copper lantern river tenth" })).toEqual(NO_MATCH);
    expect(await addRecoveryKey(ctx, { ...ALICE, username: "nobody" })).toEqual(NO_MATCH);
    const record = (await rawStore(factory, "accounts"))[0]!.value as { slots: object };
    expect(Object.keys(record.slots)).toEqual(["passphrase"]);
  });

  it("replaces a forgotten passphrase and keeps the data", async () => {
    const { ctx, clock } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    const code = await codeFor(ctx);
    session.lock();
    clock.advance(60_000);

    const reset = await resetWithRecoveryKey(ctx, { username: "Alice", role: "worker", code: code.toLowerCase().replaceAll("-", " "), newPassphrase: NEXT });
    expect(reset.ok).toBe(true);
    if (!reset.ok) return;
    expect(await reset.session.read("profile")).toEqual({ name: "Alice" });
    expect(reset.session.loginAt).toBe(clock.now());

    expect(await unlockAccount(ctx, ALICE)).toEqual(NO_MATCH);
    const reopened = await unlockAccount(ctx, { ...ALICE, passphrase: NEXT });
    expect(reopened.ok && (await reopened.session.read("profile"))).toEqual({ name: "Alice" });
  });

  it("keeps working after a reset and after a passphrase change, until it is replaced or removed", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx);
    const code = await codeFor(ctx);
    expect((await resetWithRecoveryKey(ctx, { ...ALICE, code, newPassphrase: NEXT })).ok).toBe(true);
    expect(await changePassphrase(ctx, { ...ALICE, passphrase: NEXT }, "window marble copper eleven")).toEqual({ ok: true });
    expect((await resetWithRecoveryKey(ctx, { ...ALICE, code, newPassphrase: NEXT })).ok).toBe(true);

    const second = await codeFor(ctx, { ...ALICE, passphrase: NEXT });
    expect(second).not.toBe(code);
    expect(await resetWithRecoveryKey(ctx, { ...ALICE, code, newPassphrase: ALICE.passphrase })).toEqual(NO_MATCH);
    expect((await resetWithRecoveryKey(ctx, { ...ALICE, code: second, newPassphrase: ALICE.passphrase })).ok).toBe(true);

    expect(await removeRecoveryKey(ctx, { ...ALICE, passphrase: "not the passphrase at all" })).toEqual(NO_MATCH);
    expect(await removeRecoveryKey(ctx, ALICE)).toEqual({ ok: true });
    expect(await resetWithRecoveryKey(ctx, { ...ALICE, code: second, newPassphrase: NEXT })).toEqual(NO_MATCH);
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
  });

  it("says the same for a wrong key, a mistyped one, another account's, none made and no account", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx, ALICE);
    await mustCreate(ctx, BOB);
    await mustCreate(ctx, { ...ALICE, role: "customer" });
    const alices = await codeFor(ctx, ALICE);
    const bobs = await codeFor(ctx, BOB);
    const typo = alices.replace(/[0-9A-Z]$/, (c) => (c === "7" ? "8" : "7"));
    const answers = [
      await resetWithRecoveryKey(ctx, { ...ALICE, code: bobs, newPassphrase: NEXT }),
      await resetWithRecoveryKey(ctx, { ...BOB, code: alices, newPassphrase: NEXT }),
      await resetWithRecoveryKey(ctx, { ...ALICE, code: typo, newPassphrase: NEXT }),
      await resetWithRecoveryKey(ctx, { ...ALICE, code: "", newPassphrase: NEXT }),
      await resetWithRecoveryKey(ctx, { ...ALICE, role: "customer", code: alices, newPassphrase: NEXT }),
      await resetWithRecoveryKey(ctx, { ...ALICE, username: "nobody", code: alices, newPassphrase: NEXT }),
      await resetWithRecoveryKey(ctx, { ...ALICE, username: "not a username", code: alices, newPassphrase: NEXT }),
    ];
    for (const answer of answers) expect(answer).toEqual(NO_MATCH);
    // Nothing changed for anyone.
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
    expect((await unlockAccount(ctx, BOB)).ok).toBe(true);
    expect(await unlockAccount(ctx, { ...ALICE, passphrase: NEXT })).toEqual(NO_MATCH);
  });

  it("makes every failed reset cost a slow key derivation", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx);
    const code = await codeFor(ctx);
    // A well-formed key that belongs to the same username on another device.
    const elsewhere = makeDevice().ctx;
    await mustCreate(elsewhere);
    const anothers = await codeFor(elsewhere);
    const derive = vi.spyOn(crypto.subtle, "deriveBits");
    await resetWithRecoveryKey(ctx, { ...ALICE, code: anothers, newPassphrase: NEXT });
    await resetWithRecoveryKey(ctx, { ...ALICE, code: "nonsense", newPassphrase: NEXT });
    await resetWithRecoveryKey(ctx, { ...ALICE, username: "nobody", code, newPassphrase: NEXT });
    const decoys = derive.mock.calls.filter(([algorithm]) => (algorithm as { name: string }).name === "PBKDF2");
    expect(decoys).toHaveLength(3);
    // The right key runs no decoy.
    expect((await resetWithRecoveryKey(ctx, { ...ALICE, code, newPassphrase: NEXT })).ok).toBe(true);
    expect(derive.mock.calls).toHaveLength(3);
  });

  it("refuses a weak new passphrase before anything else", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx);
    const code = await codeFor(ctx);
    expect(await resetWithRecoveryKey(ctx, { ...ALICE, code, newPassphrase: "short" })).toMatchObject({ ok: false, reason: "WEAK_PASSPHRASE" });
    expect(await resetWithRecoveryKey(ctx, { ...ALICE, code, newPassphrase: "alice alice alice!" })).toMatchObject({ ok: false, reason: "WEAK_PASSPHRASE" });
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
  });

  it("does not open with a changed slot", async () => {
    const { ctx, factory } = makeDevice();
    await mustCreate(ctx);
    const code = await codeFor(ctx);
    const record = (await rawStore(factory, "accounts"))[0]!.value as { slots: { recovery: { kdf: { salt: string }; wrapped: { nonce: string; data: string } } } };
    for (const change of [
      (r: typeof record) => (r.slots.recovery.kdf.salt = flipBase64(r.slots.recovery.kdf.salt, 3)),
      (r: typeof record) => (r.slots.recovery.wrapped.nonce = flipBase64(r.slots.recovery.wrapped.nonce, 3)),
      (r: typeof record) => (r.slots.recovery.wrapped.data = flipBase64(r.slots.recovery.wrapped.data, 3)),
      // The passphrase's wrapped key put in the recovery slot: bound to another slot, so it does not open.
      (r: typeof record) => (r.slots.recovery.wrapped = (r.slots as unknown as { passphrase: { wrapped: { nonce: string; data: string } } }).passphrase.wrapped),
    ]) {
      const copy = structuredClone(record);
      change(copy);
      await rawPut(factory, "accounts", copy);
      expect(await resetWithRecoveryKey(ctx, { ...ALICE, code, newPassphrase: NEXT })).toEqual(NO_MATCH);
    }
  });
});

describe("a slot that opens but holds another key", () => {
  type Slots = { passphrase: unknown; recovery?: unknown };
  const storedSlots = async (factory: IDBFactory) => (await rawStore(factory, "accounts"))[0]!.value as { rev: number; slots: Slots };

  // An account is made, deleted and made again under the same username and passphrase. Slots
  // of the first are bound to the same account id and slot names as the second's, so they still
  // open there, with the first account's data key inside: a key that opens none of the data.
  async function madeTwice() {
    const device = makeDevice();
    await mustCreate(device.ctx);
    const oldCode = await codeFor(device.ctx);
    const old = await storedSlots(device.factory);
    expect(await deleteAccount(device.ctx, ALICE)).toEqual({ ok: true });
    const session = await mustCreate(device.ctx);
    await session.write("profile", { name: "the second account" });
    session.lock();
    return { ...device, oldCode, old };
  }

  it("in the recovery slot: a reset writes nothing, and the passphrase goes on opening the account", async () => {
    const { ctx, factory, oldCode, old } = await madeTwice();
    const now = await storedSlots(factory);
    await rawPut(factory, "accounts", { ...now, slots: { ...now.slots, recovery: old.slots.recovery } });
    const before = await rawRows(factory);

    expect(await resetWithRecoveryKey(ctx, { username: "alice", role: "worker", code: oldCode, newPassphrase: NEXT })).toEqual({ ok: false, reason: "DAMAGED" });
    expect(await rawRows(factory)).toEqual(before);
    expect(await unlockAccount(ctx, { ...ALICE, passphrase: NEXT })).toEqual(NO_MATCH);
    const opened = await unlockAccount(ctx, ALICE);
    expect(opened.ok && (await opened.session.read("profile"))).toEqual({ name: "the second account" });
  });

  it("in the passphrase slot: no change to the slots copies it over one that works", async () => {
    const { ctx, factory, old } = await madeTwice();
    const code = await codeFor(ctx); // the second account's own recovery key
    const now = await storedSlots(factory);
    await rawPut(factory, "accounts", { ...now, slots: { ...now.slots, passphrase: old.slots.passphrase } });
    const before = await rawRows(factory);
    expect(await unlockAccount(ctx, ALICE)).toEqual({ ok: false, reason: "DAMAGED" });

    // Each of these would have wrapped the wrong key again, the first over the one slot that still works.
    await expect(addRecoveryKey(ctx, ALICE)).rejects.toMatchObject({ name: "VaultError", code: "DAMAGED" });
    await expect(changePassphrase(ctx, ALICE, NEXT)).rejects.toMatchObject({ code: "DAMAGED" });
    await expect(addKeySlot(ctx, ALICE, "wallet", crypto.getRandomValues(new Uint8Array(32)))).rejects.toMatchObject({ code: "DAMAGED" });
    expect(await rawRows(factory)).toEqual(before);

    const reset = await resetWithRecoveryKey(ctx, { username: "alice", role: "worker", code, newPassphrase: NEXT });
    expect(reset.ok && (await reset.session.read("profile"))).toEqual({ name: "the second account" });
    expect((await unlockAccount(ctx, { ...ALICE, passphrase: NEXT })).ok).toBe(true);
  });

  it("a reset writes nothing either when the head itself is damaged", async () => {
    const { ctx, factory } = makeDevice();
    await mustCreate(ctx);
    const code = await codeFor(ctx);
    const head = (await rawStore(factory, "blobs")).find((r) => r.value.row === "head")!.value as { data: Uint8Array };
    await rawPut(factory, "blobs", { ...head, data: flipBit(head.data, 9) });
    const before = await rawRows(factory);
    expect(await resetWithRecoveryKey(ctx, { ...ALICE, code, newPassphrase: NEXT })).toEqual({ ok: false, reason: "DAMAGED" });
    expect(await rawRows(factory)).toEqual(before);
    // Put right again, the old passphrase still opens it and the reset then goes through.
    await rawPut(factory, "blobs", head);
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
    expect((await resetWithRecoveryKey(ctx, { ...ALICE, code, newPassphrase: NEXT })).ok).toBe(true);
  });
});

describe("the rounds of the passphrase's key after a reset", () => {
  it("are never fewer than the slot was made with", async () => {
    const { store, factory, ctx, clock } = makeDevice();
    const high = contextOn(store, clock, 5000);
    await mustCreate(high);
    const code = await codeFor(high);
    // This context would use 1,000.
    expect((await resetWithRecoveryKey(ctx, { ...ALICE, code, newPassphrase: NEXT })).ok).toBe(true);
    const record = (await rawStore(factory, "accounts"))[0]!.value as { slots: { passphrase: { kdf: { iterations: number } } } };
    expect(record.slots.passphrase.kdf.iterations).toBe(5000);
    expect((await unlockAccount(ctx, { ...ALICE, passphrase: NEXT })).ok).toBe(true);
  });

  it("are raised to the context's when the slot was made with fewer", async () => {
    const { store, factory, ctx, clock } = makeDevice();
    await mustCreate(ctx);
    const code = await codeFor(ctx);
    expect((await resetWithRecoveryKey(contextOn(store, clock, 3000), { ...ALICE, code, newPassphrase: NEXT })).ok).toBe(true);
    const record = (await rawStore(factory, "accounts"))[0]!.value as { slots: { passphrase: { kdf: { iterations: number } } } };
    expect(record.slots.passphrase.kdf.iterations).toBe(3000);
  });
});

describe("a slot from other key material", () => {
  // Fixed bytes stand in for what a wallet signature would be turned into.
  const MATERIAL = Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 255);
  const OTHER = Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + 4) & 255);

  it("opens the account with the same 32 bytes, and with nothing else", async () => {
    const { ctx, clock } = makeDevice();
    const session = await mustCreate(ctx);
    await session.write("profile", { name: "Alice" });
    expect(await addKeySlot(ctx, ALICE, "wallet", MATERIAL)).toEqual({ ok: true });
    session.lock();
    clock.advance(5000);

    const opened = await unlockWithKeySlot(ctx, { username: "ALICE", role: "worker", label: "wallet", material: Uint8Array.from(MATERIAL) });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(await opened.session.read("profile")).toEqual({ name: "Alice" });
    expect(opened.session.loginAt).toBe(clock.now());
    await opened.session.write("profile", { name: "Alice", via: "the added slot" });
    const withPassphrase = await unlockAccount(ctx, ALICE);
    expect(withPassphrase.ok && (await withPassphrase.session.read("profile"))).toEqual({ name: "Alice", via: "the added slot" });

    expect(await unlockWithKeySlot(ctx, { ...ALICE, label: "wallet", material: OTHER })).toEqual(NO_MATCH);
    expect(await unlockWithKeySlot(ctx, { ...ALICE, label: "other", material: MATERIAL })).toEqual(NO_MATCH);
    expect(await unlockWithKeySlot(ctx, { ...ALICE, role: "customer", label: "wallet", material: MATERIAL })).toEqual(NO_MATCH);
    expect(await unlockWithKeySlot(ctx, { ...ALICE, username: "bob", label: "wallet", material: MATERIAL })).toEqual(NO_MATCH);
    expect(await unlockWithKeySlot(ctx, { ...ALICE, username: "not a username", label: "wallet", material: MATERIAL })).toEqual(NO_MATCH);
  });

  it("stores none of the material, leaves the caller's bytes alone, and takes the passphrase to add", async () => {
    const { ctx, factory } = makeDevice();
    await mustCreate(ctx);
    const mine = Uint8Array.from(MATERIAL);
    expect(await addKeySlot(ctx, { ...ALICE, passphrase: "copper lantern river tenth" }, "wallet", mine)).toEqual(NO_MATCH);
    await addKeySlot(ctx, ALICE, "wallet", mine);
    expect(mine).toEqual(MATERIAL);
    const stored = JSON.stringify(await rawRows(factory));
    expect(stored).not.toContain(Buffer.from(MATERIAL).toString("base64"));
    expect(stored).not.toContain(Buffer.from(MATERIAL).toString("hex"));
  });

  it("is bound to its label and its account", async () => {
    const { ctx, factory } = makeDevice();
    await mustCreate(ctx);
    await addKeySlot(ctx, ALICE, "wallet", MATERIAL);
    await addKeySlot(ctx, ALICE, "second", MATERIAL);
    const record = (await rawStore(factory, "accounts"))[0]!.value as { slots: { external: Record<string, unknown>; recovery?: unknown } };
    // The same material under two labels gives two different slots; one put under the other's label does not open.
    expect(record.slots.external.wallet).not.toEqual(record.slots.external.second);
    const swapped = structuredClone(record);
    swapped.slots.external.wallet = record.slots.external.second;
    await rawPut(factory, "accounts", swapped);
    expect(await unlockWithKeySlot(ctx, { ...ALICE, label: "wallet", material: MATERIAL })).toEqual(NO_MATCH);
    expect((await unlockWithKeySlot(ctx, { ...ALICE, label: "second", material: MATERIAL })).ok).toBe(true);
    // Nor does it open as the recovery slot.
    const asRecovery = structuredClone(record);
    asRecovery.slots.recovery = record.slots.external.wallet;
    await rawPut(factory, "accounts", asRecovery);
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
  });

  it("can be listed, replaced and removed, and none of that touches the passphrase or the recovery key", async () => {
    const { ctx, clock } = makeDevice();
    const session = await mustCreate(ctx);
    expect(await describeKeySlots(ctx, session)).toEqual({ recovery: null, external: [] });
    const code = await codeFor(ctx);
    clock.advance(1000);
    await addKeySlot(ctx, ALICE, "wallet", MATERIAL);
    expect(await describeKeySlots(ctx, session)).toEqual({ recovery: { createdAt: clock.now() - 1000 }, external: [{ label: "wallet", createdAt: clock.now() }] });

    await addKeySlot(ctx, ALICE, "wallet", OTHER);
    expect(await unlockWithKeySlot(ctx, { ...ALICE, label: "wallet", material: MATERIAL })).toEqual(NO_MATCH);
    expect((await unlockWithKeySlot(ctx, { ...ALICE, label: "wallet", material: OTHER })).ok).toBe(true);

    expect(await removeKeySlot(ctx, { ...ALICE, passphrase: "copper lantern river tenth" }, "wallet")).toEqual(NO_MATCH);
    expect(await removeKeySlot(ctx, ALICE, "wallet")).toEqual({ ok: true, removed: true });
    expect(await removeKeySlot(ctx, ALICE, "wallet")).toEqual({ ok: true, removed: false });
    expect(await unlockWithKeySlot(ctx, { ...ALICE, label: "wallet", material: OTHER })).toEqual(NO_MATCH);
    expect((await describeKeySlots(ctx, session)).external).toEqual([]);

    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
    expect((await resetWithRecoveryKey(ctx, { ...ALICE, code, newPassphrase: NEXT })).ok).toBe(true);
  });

  it("survives a passphrase change, because it wraps the data key, not the passphrase", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx);
    await addKeySlot(ctx, ALICE, "wallet", MATERIAL);
    await changePassphrase(ctx, ALICE, NEXT);
    expect((await unlockWithKeySlot(ctx, { ...ALICE, label: "wallet", material: MATERIAL })).ok).toBe(true);
  });

  it("refuses material that is not exactly 32 bytes, labels that are not plain, and too many slots", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx);
    for (const material of [new Uint8Array(31), new Uint8Array(33), new Uint8Array(0), "x".repeat(32) as unknown as Uint8Array]) {
      await expect(addKeySlot(ctx, ALICE, "wallet", material)).rejects.toMatchObject({ code: "BAD_VALUE" });
      await expect(unlockWithKeySlot(ctx, { ...ALICE, label: "wallet", material })).rejects.toMatchObject({ code: "BAD_VALUE" });
    }
    for (const label of ["", "Wallet", "a b", "a.b", "a\nb", "constructor", "x".repeat(33)]) {
      await expect(addKeySlot(ctx, ALICE, label, MATERIAL), label).rejects.toMatchObject({ code: "BAD_NAME" });
      await expect(unlockWithKeySlot(ctx, { ...ALICE, label, material: MATERIAL }), label).rejects.toMatchObject({ code: "BAD_NAME" });
      await expect(removeKeySlot(ctx, ALICE, label), label).rejects.toMatchObject({ code: "BAD_NAME" });
    }
    for (let i = 0; i < 8; i++) expect(await addKeySlot(ctx, ALICE, `slot-${i}`, MATERIAL)).toEqual({ ok: true });
    await expect(addKeySlot(ctx, ALICE, "slot-8", MATERIAL)).rejects.toMatchObject({ code: "TOO_MANY" });
    expect(await addKeySlot(ctx, ALICE, "slot-3", OTHER)).toEqual({ ok: true });
  });
});
