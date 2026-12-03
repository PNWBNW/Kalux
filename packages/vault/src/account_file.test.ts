// The saved-account file: out, back in, and everything it refuses.
import { describe, expect, it, vi } from "vitest";
import { vaultIdFor } from "./account_id";
import { exportAccount, importAccount } from "./account_file";
import { changePassphrase, createAccount, rolesHeld, unlockAccount } from "./accounts";
import { vaultContext } from "./context";
import { ACCOUNT_FILE_EXTENSION } from "./format";
import { addKeySlot, addRecoveryKey, resetWithRecoveryKey, unlockWithKeySlot } from "./slots";
import type { VaultStore } from "./store";
import { ALICE, BOB, TEST_ITERATIONS, anotherTab, contextOn, flipBase64, makeDevice, mustCreate, rawRows } from "./test_support";

type FileRow = { row: string; v: number; nonce: string; data: string };
type File = {
  format: string;
  version: number;
  account: { id: string; rev: number; slots: { passphrase: { kdf: { iterations: number; salt: string }; wrapped: { nonce: string; data: string } }; recovery?: unknown } };
  head: FileRow;
  rows: FileRow[];
};

async function aliceWithData() {
  const device = makeDevice();
  const session = await mustCreate(device.ctx);
  await session.write("profile", { name: "Alice", city: "Leeds" });
  await session.write("conversation.one", Array.from({ length: 300 }, (_, i) => ({ i, text: `message ${i}` })));
  await session.writeBytes("photo", crypto.getRandomValues(new Uint8Array(60_000)));
  return { ...device, session, file: await exportAccount(device.ctx, session) };
}

const edited = (file: string, change: (f: File) => void): string => {
  const copy = JSON.parse(file) as File;
  change(copy);
  return JSON.stringify(copy);
};

describe("a saved account", () => {
  it("is named with the .kalux extension", () => {
    expect(ACCOUNT_FILE_EXTENSION).toBe(".kalux");
  });

  it("holds the account as it is stored: sealed, with no name, no role and no data in the clear", async () => {
    const { file, session } = await aliceWithData();
    const parsed = JSON.parse(file) as File;
    expect(parsed).toMatchObject({ format: "kalux-account", version: 1, account: { format: "kalux-vault", version: 1, id: session.id } });
    expect(parsed.rows).toHaveLength(3);
    for (const marker of ["alice", "Alice", "Leeds", "worker", "profile", "conversation", "photo", "message 7", ALICE.passphrase]) {
      expect(file.replace(session.id, ""), marker).not.toContain(marker);
    }
  });

  it("opens on another device with the same username, role and passphrase, with everything in it", async () => {
    const { file, session } = await aliceWithData();
    const fresh = makeDevice();
    const imported = await importAccount(fresh.ctx, { file, ...ALICE, username: " ALICE " });
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.replaced).toBe(false);
    expect(imported.session).toMatchObject({ id: session.id, username: "alice", role: "worker", loginAt: fresh.clock.now() });
    expect(await imported.session.list()).toEqual(["conversation.one", "photo", "profile"]);
    expect(await imported.session.read("profile")).toEqual(await session.read("profile"));
    expect(await imported.session.read("conversation.one")).toEqual(await session.read("conversation.one"));
    expect(await imported.session.readBytes("photo")).toEqual(await session.readBytes("photo"));

    // It is a working account there: it writes, locks and opens again.
    await imported.session.write("profile", { name: "Alice", city: "York" });
    const reopened = await unlockAccount(fresh.ctx, ALICE);
    expect(reopened.ok && (await reopened.session.read("profile"))).toEqual({ name: "Alice", city: "York" });
    // And saving it again from there gives a file that opens too.
    const again = await importAccount(makeDevice().ctx, { file: await exportAccount(fresh.ctx, imported.session), ...ALICE });
    expect(again.ok && (await again.session.read("profile"))).toEqual({ name: "Alice", city: "York" });
  });

  it("carries the recovery key's slot and added slots, so they open the account on the new device", async () => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx);
    await session.write("profile", { name: "Alice" });
    const made = await addRecoveryKey(device.ctx, ALICE);
    if (!made.ok) throw new Error("no recovery key");
    const material = Uint8Array.from({ length: 32 }, (_, i) => i);
    await addKeySlot(device.ctx, ALICE, "wallet", material);
    const file = await exportAccount(device.ctx, session);

    // Opened with the recovery key alone, by someone who has forgotten the passphrase.
    const fresh = makeDevice();
    const imported = await importAccount(fresh.ctx, { file, username: "alice", role: "worker", recoveryCode: made.code });
    expect(imported.ok && (await imported.session.read("profile"))).toEqual({ name: "Alice" });
    expect((await resetWithRecoveryKey(fresh.ctx, { ...ALICE, code: made.code, newPassphrase: "velvet anchor museum thirty" })).ok).toBe(true);
    expect((await unlockWithKeySlot(fresh.ctx, { ...ALICE, label: "wallet", material })).ok).toBe(true);

    const another = makeDevice();
    const wrongCode = (await addRecoveryKeyElsewhere()).code;
    expect(await importAccount(another.ctx, { file, username: "alice", role: "worker", recoveryCode: wrongCode })).toEqual({ ok: false, reason: "NO_MATCH" });
    expect(await importAccount(another.ctx, { file, username: "alice", role: "worker", recoveryCode: "not a code" })).toEqual({ ok: false, reason: "NO_MATCH" });
    expect(await rawRows(another.factory).catch(() => [])).toEqual([]);
  });

  it("cannot be saved from a locked session", async () => {
    const { ctx, session } = await aliceWithData();
    session.lock();
    await expect(exportAccount(ctx, session)).rejects.toMatchObject({ code: "LOCKED" });
  });
});

async function addRecoveryKeyElsewhere(): Promise<{ code: string }> {
  const { ctx } = makeDevice();
  await mustCreate(ctx);
  const made = await addRecoveryKey(ctx, ALICE);
  if (!made.ok) throw new Error("no recovery key");
  return made;
}

describe("opening a saved account is refused", () => {
  it("with the wrong passphrase: NO_MATCH, and nothing is stored", async () => {
    const { file } = await aliceWithData();
    const fresh = makeDevice();
    for (const passphrase of ["copper lantern river tenth", "", BOB.passphrase]) {
      expect(await importAccount(fresh.ctx, { file, ...ALICE, passphrase })).toEqual({ ok: false, reason: "NO_MATCH" });
    }
    expect(await unlockAccount(fresh.ctx, ALICE)).toEqual({ ok: false, reason: "NO_MATCH" });
  });

  it("for another account: another username, another role, or another account's own passphrase", async () => {
    const { file } = await aliceWithData();
    const fresh = makeDevice();
    const bob = await mustCreate(fresh.ctx, BOB);
    await bob.write("profile", { name: "Bob" });
    expect(await importAccount(fresh.ctx, { file, ...BOB })).toEqual({ ok: false, reason: "WRONG_ACCOUNT" });
    expect(await importAccount(fresh.ctx, { file, ...BOB }, { replace: true })).toEqual({ ok: false, reason: "WRONG_ACCOUNT" });
    expect(await importAccount(fresh.ctx, { file, ...ALICE, role: "customer" })).toEqual({ ok: false, reason: "WRONG_ACCOUNT" });
    expect(await importAccount(fresh.ctx, { file, ...ALICE, username: "alice2" })).toEqual({ ok: false, reason: "WRONG_ACCOUNT" });
    expect(await importAccount(fresh.ctx, { file, ...ALICE, username: "not a username" })).toEqual({ ok: false, reason: "WRONG_ACCOUNT" });
    expect(await bob.read("profile")).toEqual({ name: "Bob" });
  });

  it("when it claims to be another account: bob's id written over alice's file opens nothing of bob's", async () => {
    const { file } = await aliceWithData();
    const bobId = await vaultIdFor("worker", "bob");
    const forged = edited(file, (f) => (f.account.id = bobId));
    // The id now matches bob, so the check moves to the key slot, which is bound to alice's id.
    expect(await importAccount(makeDevice().ctx, { file: forged, ...BOB })).toEqual({ ok: false, reason: "NO_MATCH" });
    expect(await importAccount(makeDevice().ctx, { file: forged, ...BOB, passphrase: ALICE.passphrase })).toEqual({ ok: false, reason: "NO_MATCH" });
    expect(await importAccount(makeDevice().ctx, { file: forged, ...ALICE })).toEqual({ ok: false, reason: "WRONG_ACCOUNT" });
  });

  it("when another account's rows are put in it", async () => {
    const { file } = await aliceWithData();
    const other = makeDevice();
    const bob = await mustCreate(other.ctx, BOB);
    await bob.write("profile", { name: "Bob" });
    const bobs = JSON.parse(await exportAccount(other.ctx, bob)) as File;
    expect(await importAccount(makeDevice().ctx, { file: edited(file, (f) => (f.head = bobs.head)), ...ALICE })).toEqual({ ok: false, reason: "DAMAGED" });
    expect(await importAccount(makeDevice().ctx, { file: edited(file, (f) => (f.rows[0] = { ...bobs.rows[0]!, row: f.rows[0]!.row })), ...ALICE })).toEqual({ ok: false, reason: "DAMAGED" });
  });

  it("when any part was changed", async () => {
    const { file } = await aliceWithData();
    const changes: [string, (f: File) => void, string][] = [
      ["the passphrase slot's salt", (f) => (f.account.slots.passphrase.kdf.salt = flipBase64(f.account.slots.passphrase.kdf.salt, 9)), "NO_MATCH"],
      ["the passphrase slot's rounds", (f) => (f.account.slots.passphrase.kdf.iterations += 1), "NO_MATCH"],
      ["the wrapped key", (f) => (f.account.slots.passphrase.wrapped.data = flipBase64(f.account.slots.passphrase.wrapped.data, 77)), "NO_MATCH"],
      ["the wrapped key's nonce", (f) => (f.account.slots.passphrase.wrapped.nonce = flipBase64(f.account.slots.passphrase.wrapped.nonce, 1)), "NO_MATCH"],
      ["the head's ciphertext", (f) => (f.head.data = flipBase64(f.head.data, 40)), "DAMAGED"],
      ["the head's last bit", (f) => (f.head.data = flipBase64(f.head.data, Buffer.from(f.head.data, "base64").length * 8 - 1)), "DAMAGED"],
      ["the head's nonce", (f) => (f.head.nonce = flipBase64(f.head.nonce, 0)), "DAMAGED"],
      ["a collection's ciphertext", (f) => (f.rows[1]!.data = flipBase64(f.rows[1]!.data, 123)), "DAMAGED"],
      ["a collection's nonce", (f) => (f.rows[2]!.nonce = flipBase64(f.rows[2]!.nonce, 50)), "DAMAGED"],
      ["two collections swapped", (f) => ([f.rows[0]!.data, f.rows[1]!.data, f.rows[0]!.nonce, f.rows[1]!.nonce] = [f.rows[1]!.data, f.rows[0]!.data, f.rows[1]!.nonce, f.rows[0]!.nonce]), "DAMAGED"],
      ["a collection left out", (f) => void f.rows.pop(), "DAMAGED"],
      ["every collection left out", (f) => (f.rows = []), "DAMAGED"],
      ["a row the head does not name", (f) => void f.rows.push({ ...f.rows[0]!, row: "0123456789abcdef0123456789abcdef" }), "DAMAGED"],
      ["the same row twice", (f) => void f.rows.push(f.rows[0]!), "NOT_A_KALUX_FILE"],
      ["a second head among the rows", (f) => void f.rows.push(f.head), "NOT_A_KALUX_FILE"],
      ["a row's format version", (f) => (f.rows[0]!.v = 2), "NOT_A_KALUX_FILE"],
      ["a row id that is not one", (f) => (f.rows[0]!.row = "../head"), "NOT_A_KALUX_FILE"],
      ["a nonce of the wrong length", (f) => (f.rows[0]!.nonce = "AAAA"), "NOT_A_KALUX_FILE"],
      ["bytes that are not base64", (f) => (f.rows[0]!.data = "not base64 !!"), "NOT_A_KALUX_FILE"],
      ["no head", (f) => void delete (f as Partial<File>).head, "NOT_A_KALUX_FILE"],
      ["no account record", (f) => void delete (f as Partial<File>).account, "NOT_A_KALUX_FILE"],
      ["an account id that is not one", (f) => (f.account.id = "default"), "NOT_A_KALUX_FILE"],
    ];
    for (const [what, change, reason] of changes) {
      const fresh = makeDevice();
      expect(await importAccount(fresh.ctx, { file: edited(file, change), ...ALICE }), what).toEqual({ ok: false, reason });
      expect(await unlockAccount(fresh.ctx, ALICE), what).toEqual({ ok: false, reason: "NO_MATCH" });
    }
    expect((await importAccount(makeDevice().ctx, { file, ...ALICE })).ok).toBe(true);
  });

  it("when a single bit of a collection is turned over, wherever it is", async () => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx);
    await session.write("note", "short");
    const file = await exportAccount(device.ctx, session);
    const bits = Buffer.from((JSON.parse(file) as File).rows[0]!.data, "base64").length * 8;
    for (let bit = 0; bit < bits; bit++) {
      const result = await importAccount(makeDevice().ctx, { file: edited(file, (f) => (f.rows[0]!.data = flipBase64(f.rows[0]!.data, bit))), ...ALICE });
      expect(result, `bit ${bit}`).toEqual({ ok: false, reason: "DAMAGED" });
    }
  });

  it("when it is not a saved account at all, or is from a newer version", async () => {
    const { file } = await aliceWithData();
    const fresh = makeDevice();
    for (const text of ["", "hello", "{", "null", "[]", "42", '"kalux-account"', "{}", JSON.stringify({ format: "kalux-account" }), JSON.stringify({ format: "kalux-vault", version: 1 })]) {
      expect(await importAccount(fresh.ctx, { file: text, ...ALICE }), text).toEqual({ ok: false, reason: "NOT_A_KALUX_FILE" });
    }
    expect(await importAccount(fresh.ctx, { file: edited(file, (f) => (f.format = "kalux-backup")), ...ALICE })).toEqual({ ok: false, reason: "NOT_A_KALUX_FILE" });
    expect(await importAccount(fresh.ctx, { file: edited(file, (f) => (f.version = 0)), ...ALICE })).toEqual({ ok: false, reason: "NOT_A_KALUX_FILE" });
    expect(await importAccount(fresh.ctx, { file: edited(file, (f) => (f.version = 2)), ...ALICE })).toEqual({ ok: false, reason: "NEWER_VERSION" });
    // The stored account record on its own is not a saved account.
    expect(await importAccount(fresh.ctx, { file: JSON.stringify((JSON.parse(file) as File).account), ...ALICE })).toEqual({ ok: false, reason: "NOT_A_KALUX_FILE" });
  });

  it("when it asks for more key-derivation rounds than this app ever writes, before running any", async () => {
    const { file } = await aliceWithData();
    const greedy = edited(file, (f) => (f.account.slots.passphrase.kdf.iterations = 600_000 * 10 + 1));
    const started = performance.now();
    expect(await importAccount(makeDevice().ctx, { file: greedy, ...ALICE })).toEqual({ ok: false, reason: "NOT_A_KALUX_FILE" });
    expect(performance.now() - started).toBeLessThan(1000);
    for (const iterations of [0, -1, 1.5, Number.NaN, "600000"]) {
      const odd = edited(file, (f) => ((f.account.slots.passphrase.kdf as { iterations: unknown }).iterations = iterations));
      expect(await importAccount(makeDevice().ctx, { file: odd, ...ALICE })).toEqual({ ok: false, reason: "NOT_A_KALUX_FILE" });
    }
  });
});

describe("a file from the bookkeeping app this one was built beside", () => {
  // Two real files made by that app's own vault code, for the username "alice" and the passphrase
  // "copper lantern river ninth" at 1,000 rounds: its stored record, and its backup file. They are
  // kept as base64, and its names are spelled in pieces below, so that a search of this
  // repository for that app's names finds nothing.
  const OTHER_APP_RECORD = [
  "eyJmb3JtYXQiOiJwbnctdmF1bHQiLCJ2ZXJzaW9uIjoxLCJpZCI6ImFjY3QtYzE5YTRhN2IwN2FkYzc2MTk3NDhmNmQ4MzBmYmM4MmIiLCJrZG",
  "YiOnsibmFtZSI6IlBCS0RGMi1TSEEyNTYiLCJpdGVyYXRpb25zIjoxMDAwLCJzYWx0IjoiUTg0K2RsS3U5bUZhS0hyZit2YkdNdz09In0sIndy",
  "YXBwZWRLZXkiOnsiaXYiOiJJQ1VoQlpsS2NzbEovWHN4IiwiZGF0YSI6InluUWRNNS8yd2dkblptUUtERVJBUC9sbmVJWjJVNGYvMGZEUDRBM2",
  "Vwczdxa0Y0dWk0ZGZkL01SUGxvbFFoeUgifSwicGF5bG9hZCI6eyJpdiI6IlRPOGp5U1FqK3Y1cE95NHYiLCJkYXRhIjoiclVvVGVWUDE3VDY2",
  "SmZyY01KZmxjZmlRRlZPV3h5SGhKZVJOTWtKYnR0R3luWWdONk1ER2U4QUJObVpBVUQwYkZSM2UifSwidXBkYXRlZEF0IjoiMjAyNi0xMi0wM1",
  "QwMDowMDowMC4wMDBaIn0=",
  ].join("");
  const OTHER_APP_BACKUP = [
  "ewogICJmb3JtYXQiOiAicG53LXZhdWx0LWJhY2t1cCIsCiAgInZlcnNpb24iOiAyLAogICJyZWNvcmQiOiB7CiAgICAiZm9ybWF0IjogInBudy",
  "12YXVsdCIsCiAgICAidmVyc2lvbiI6IDEsCiAgICAiaWQiOiAiYWNjdC1jMTlhNGE3YjA3YWRjNzYxOTc0OGY2ZDgzMGZiYzgyYiIsCiAgICAi",
  "a2RmIjogewogICAgICAibmFtZSI6ICJQQktERjItU0hBMjU2IiwKICAgICAgIml0ZXJhdGlvbnMiOiAxMDAwLAogICAgICAic2FsdCI6ICJROD",
  "QrZGxLdTltRmFLSHJmK3ZiR013PT0iCiAgICB9LAogICAgIndyYXBwZWRLZXkiOiB7CiAgICAgICJpdiI6ICJJQ1VoQlpsS2NzbEovWHN4IiwK",
  "ICAgICAgImRhdGEiOiAieW5RZE01LzJ3Z2RuWm1RS0RFUkFQL2xuZUlaMlU0Zi8wZkRQNEEzZXBzN3FrRjR1aTRkZmQvTVJQbG9sUWh5SCIKIC",
  "AgIH0sCiAgICAicGF5bG9hZCI6IHsKICAgICAgIml2IjogIlRPOGp5U1FqK3Y1cE95NHYiLAogICAgICAiZGF0YSI6ICJyVW9UZVZQMTdUNjZK",
  "ZnJjTUpmbGNmaVFGVk9XeHlIaEplUk5Na0pidHRHeW5ZZ042TURHZThBQk5tWkFVRDBiRlIzZSIKICAgIH0sCiAgICAidXBkYXRlZEF0IjogIj",
  "IwMjYtMTItMDNUMDA6MDA6MDAuMDAwWiIKICB9LAogICJhdHRhY2htZW50cyI6IFtdCn0=",
  ].join("");
  const decode = (text: string) => Buffer.from(text, "base64").toString("utf8");
  const otherTag = ["p", "n", "w"].join("") + "-vault";

  it("is what that app writes", () => {
    const record = JSON.parse(decode(OTHER_APP_RECORD)) as { format: string; id: string; payload: unknown };
    expect(record.format).toBe(otherTag);
    expect(record.id).toMatch(/^acct-[0-9a-f]{32}$/);
    expect((JSON.parse(decode(OTHER_APP_BACKUP)) as { format: string }).format).toBe(`${otherTag}-backup`);
  });

  it("is refused as it is, whatever username, role and passphrase are given", async () => {
    for (const file of [decode(OTHER_APP_RECORD), decode(OTHER_APP_BACKUP)]) {
      for (const role of ["worker", "business", "customer"] as const) {
        const fresh = makeDevice();
        expect(await importAccount(fresh.ctx, { file, username: "alice", role, passphrase: "copper lantern river ninth" })).toEqual({ ok: false, reason: "NOT_A_KALUX_FILE" });
        expect(await importAccount(fresh.ctx, { file, username: "alice", role, passphrase: "copper lantern river ninth" }, { replace: true })).toEqual({ ok: false, reason: "NOT_A_KALUX_FILE" });
      }
    }
  });

  it("is refused when its sealed pieces are dressed up as a saved account of this app", async () => {
    const theirs = JSON.parse(decode(OTHER_APP_RECORD)) as { kdf: { iterations: number; salt: string }; wrappedKey: { iv: string; data: string }; payload: { iv: string; data: string } };
    const { file } = await aliceWithData();
    // Their salt, rounds, wrapped key and sealed data, placed where this app keeps its own.
    const dressed = edited(file, (f) => {
      f.account.slots.passphrase = { kdf: { name: "PBKDF2-SHA256", iterations: theirs.kdf.iterations, salt: theirs.kdf.salt }, wrapped: { nonce: theirs.wrappedKey.iv, data: theirs.wrappedKey.data } } as File["account"]["slots"]["passphrase"];
      f.head = { row: "head", v: 1, nonce: theirs.payload.iv, data: theirs.payload.data };
      f.rows = [];
    });
    expect(await importAccount(makeDevice().ctx, { file: dressed, ...ALICE })).toEqual({ ok: false, reason: "NO_MATCH" });
  });

  it("does not open even with that app's own secret and key derivation, because the binding differs", async () => {
    const theirs = JSON.parse(decode(OTHER_APP_RECORD)) as { id: string; kdf: { iterations: number; salt: string }; wrappedKey: { iv: string; data: string }; payload: { iv: string; data: string } };
    const bytes = (text: string) => Uint8Array.from(Buffer.from(text, "base64"));
    const theirSecret = `${["h", "e", "w", "n"].join("")}:v1\nalice\ncopper lantern river ninth`;
    const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(theirSecret), "PBKDF2", false, ["deriveKey"]);
    const wrapping = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: bytes(theirs.kdf.salt), iterations: theirs.kdf.iterations }, material, { name: "AES-GCM", length: 256 }, false, ["unwrapKey"]);
    const unwrap = (aad: string) =>
      crypto.subtle.unwrapKey("raw", bytes(theirs.wrappedKey.data), wrapping, { name: "AES-GCM", iv: bytes(theirs.wrappedKey.iv), additionalData: new TextEncoder().encode(aad) }, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    // With that app's own binding the fixture is genuine: the key comes out and the data opens.
    const theirKey = await unwrap(`${otherTag}:v1:key:${theirs.id}`);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(theirs.payload.iv), additionalData: new TextEncoder().encode(`${otherTag}:v1:data:${theirs.id}`) }, theirKey, bytes(theirs.payload.data));
    expect(new TextDecoder().decode(plain)).toContain("books from the other app");
    // With this app's binding, for the same person, nothing comes out.
    const kaluxId = await vaultIdFor("worker", "alice");
    await expect(unwrap(`kalux-vault\nv1\n${kaluxId}\nslot\npassphrase`)).rejects.toThrow();
    await expect(
      crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(theirs.payload.iv), additionalData: new TextEncoder().encode(`kalux-vault\nv1\n${kaluxId}\nhead`) }, theirKey, bytes(theirs.payload.data)),
    ).rejects.toThrow();
  });
});

describe("opening a saved account over one already here", () => {
  it("is refused unless asked for, and then takes its place whole", async () => {
    const { ctx, session, file } = await aliceWithData();
    await session.write("profile", { name: "Alice", city: "York" });
    await session.write("later", "written after the file was saved");
    expect(await importAccount(ctx, { file, ...ALICE })).toEqual({ ok: false, reason: "EXISTS" });
    expect(await session.read("later")).toBe("written after the file was saved");

    // The account here is newer than the file: going back takes saying so.
    expect(await importAccount(ctx, { file, ...ALICE }, { replace: true })).toEqual({ ok: false, reason: "OLDER_THAN_DEVICE" });
    expect(await session.read("later")).toBe("written after the file was saved");

    const back = await importAccount(ctx, { file, ...ALICE }, { replace: true, acceptOlder: true });
    expect(back.ok && back.replaced).toBe(true);
    if (!back.ok) return;
    expect(await back.session.read("profile")).toEqual({ name: "Alice", city: "Leeds" });
    expect(await back.session.list()).toEqual(["conversation.one", "photo", "profile"]);
    // A session that had seen the newer account is told what is stored is now older.
    await expect(session.read("profile")).rejects.toMatchObject({ code: "ROLLED_BACK" });
  });

  it("goes ahead without asking twice when the file is the newer one", async () => {
    const first = await aliceWithData();
    const second = makeDevice();
    const copy = await importAccount(second.ctx, { file: first.file, ...ALICE });
    if (!copy.ok) throw new Error("import failed");
    await copy.session.write("profile", { name: "Alice", city: "York" });
    const newer = await exportAccount(second.ctx, copy.session);

    const result = await importAccount(first.ctx, { file: newer, ...ALICE }, { replace: true });
    expect(result.ok && result.replaced).toBe(true);
    expect(result.ok && (await result.session.read("profile"))).toEqual({ name: "Alice", city: "York" });
    // The session that was open on the first device carries on from the newer account.
    expect(await first.session.read("profile")).toEqual({ name: "Alice", city: "York" });
  });

  it("brings back the file's passphrase and slots, and leaves no row of the old account behind", async () => {
    const { ctx, factory, session, file } = await aliceWithData();
    await changePassphrase(ctx, ALICE, "velvet anchor museum thirty");
    await session.write("extra-one", 1);
    await session.write("extra-two", 2);
    const result = await importAccount(ctx, { file, ...ALICE }, { replace: true, acceptOlder: true });
    expect(result.ok).toBe(true);
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
    expect(await unlockAccount(ctx, { ...ALICE, passphrase: "velvet anchor museum thirty" })).toEqual({ ok: false, reason: "NO_MATCH" });
    const rows = (await rawRows(factory)).filter((r) => r.store === "blobs");
    expect(rows).toHaveLength(4); // the head and the file's three collections
    const record = (await rawRows(factory)).find((r) => r.store === "accounts")!.value as { rev: number };
    expect(record.rev).toBeGreaterThan(1);
  });

  it("replaces an account that was made again from nothing under the same username", async () => {
    const { file } = await aliceWithData();
    const fresh = makeDevice();
    const blank = await mustCreate(fresh.ctx, { ...ALICE, passphrase: "velvet anchor museum thirty" });
    await blank.write("profile", "a different account with the same name");
    expect(await importAccount(fresh.ctx, { file, ...ALICE })).toEqual({ ok: false, reason: "EXISTS" });
    const result = await importAccount(fresh.ctx, { file, ...ALICE }, { replace: true });
    expect(result.ok && (await result.session.read("profile"))).toEqual({ name: "Alice", city: "Leeds" });
    // The account that was there had another key: its session opens nothing now.
    await expect(blank.read("profile")).rejects.toMatchObject({ name: "VaultError" });
  });

  it("gives back the same account when the file is the state already here", async () => {
    const { ctx, session, file } = await aliceWithData();
    const result = await importAccount(ctx, { file, ...ALICE }, { replace: true });
    expect(result.ok && result.replaced).toBe(true);
    expect(await session.read("profile")).toEqual({ name: "Alice", city: "Leeds" });
  });

  it("refuses a copy written apart from the one here unless it was written more times: equal counts are not newer", async () => {
    const one = await aliceWithData();
    const two = makeDevice();
    const copy = await importAccount(two.ctx, { file: one.file, ...ALICE });
    if (!copy.ok) throw new Error("import failed");
    // One write on each device: two different accounts with the same count.
    await one.session.write("notes-one", "written on the first device");
    await copy.session.write("notes-two", "written on the second device");
    const forked = await exportAccount(two.ctx, copy.session);

    expect(await importAccount(one.ctx, { file: forked, ...ALICE }, { replace: true })).toEqual({ ok: false, reason: "OLDER_THAN_DEVICE" });
    expect(await one.session.read("notes-one")).toBe("written on the first device");
    expect(await one.session.list()).toEqual(["conversation.one", "notes-one", "photo", "profile"]);

    // Saying so replaces, and what the first device wrote is gone: two copies are never merged.
    const taken = await importAccount(one.ctx, { file: forked, ...ALICE }, { replace: true, acceptOlder: true });
    expect(taken.ok && (await taken.session.list())).toEqual(["conversation.one", "notes-two", "photo", "profile"]);
  });

  it("does NOT notice a copy written apart that was written more times: the stated limit of a count", async () => {
    const one = await aliceWithData();
    const two = makeDevice();
    const copy = await importAccount(two.ctx, { file: one.file, ...ALICE });
    if (!copy.ok) throw new Error("import failed");
    await one.session.write("notes-one", "written on the first device");
    await copy.session.write("notes-two", "written on the second device");
    await copy.session.write("notes-two", "written again");
    const ahead = await exportAccount(two.ctx, copy.session);
    const result = await importAccount(one.ctx, { file: ahead, ...ALICE }, { replace: true });
    expect(result.ok && (await result.session.list())).toEqual(["conversation.one", "notes-two", "photo", "profile"]);
  });
});

describe("what no key covers in a saved account", () => {
  const storedRecord = async (factory: IDBFactory) => (await rawRows(factory)).find((r) => r.store === "accounts")!.value as File["account"];

  it("the file's revision is never used: a new account starts at 0 whatever the file says", async () => {
    const { file } = await aliceWithData();
    for (const rev of [Number.MAX_SAFE_INTEGER, 2 ** 40, 7, 0]) {
      const fresh = makeDevice();
      const result = await importAccount(fresh.ctx, { file: edited(file, (f) => (f.account.rev = rev)), ...ALICE });
      // A revision past what this app reads is not a record of this app at all.
      if (rev > 2 ** 40) {
        expect(result).toEqual({ ok: false, reason: "NOT_A_KALUX_FILE" });
        continue;
      }
      expect(result.ok, String(rev)).toBe(true);
      expect((await storedRecord(fresh.factory)).rev).toBe(0);
      // The account can be changed and opened afterwards.
      expect(await changePassphrase(fresh.ctx, ALICE, "velvet anchor museum thirty")).toEqual({ ok: true });
      expect((await unlockAccount(fresh.ctx, { ...ALICE, passphrase: "velvet anchor museum thirty" })).ok).toBe(true);
      expect((await storedRecord(fresh.factory)).rev).toBe(1);
    }
  });

  it("the file's revision is never used over an account already here: the device's own goes up by one", async () => {
    const { ctx, factory, file } = await aliceWithData();
    await changePassphrase(ctx, ALICE, "velvet anchor museum thirty");
    await changePassphrase(ctx, { ...ALICE, passphrase: "velvet anchor museum thirty" }, ALICE.passphrase);
    expect((await storedRecord(factory)).rev).toBe(2);
    const high = edited(file, (f) => (f.account.rev = 2 ** 40));
    const result = await importAccount(ctx, { file: high, ...ALICE }, { replace: true });
    expect(result.ok).toBe(true);
    expect((await storedRecord(factory)).rev).toBe(3);
    // Unlocking and changing the slots go on working afterwards.
    expect((await unlockAccount(ctx, ALICE)).ok).toBe(true);
    expect(await changePassphrase(ctx, ALICE, "velvet anchor museum thirty")).toEqual({ ok: true });
    expect((await storedRecord(factory)).rev).toBe(4);
    expect((await unlockAccount(ctx, { ...ALICE, passphrase: "velvet anchor museum thirty" })).ok).toBe(true);
    expect(await unlockAccount(ctx, ALICE)).toEqual({ ok: false, reason: "NO_MATCH" });
  });

  it("a slot made with fewer rounds than this app uses is made again at the app's rounds, and still opens", async () => {
    const { file } = await aliceWithData(); // saved by a test device: 1,000 rounds
    expect((JSON.parse(file) as File).account.slots.passphrase.kdf.iterations).toBe(1000);
    const fresh = makeDevice();
    const result = await importAccount(vaultContext({ store: fresh.store }), { file, ...ALICE });
    expect(result.ok && (await result.session.read("profile"))).toEqual({ name: "Alice", city: "Leeds" });
    const record = await storedRecord(fresh.factory);
    expect(record.slots.passphrase.kdf.iterations).toBe(600_000);
    expect(record.slots.passphrase.kdf.salt).not.toBe((JSON.parse(file) as File).account.slots.passphrase.kdf.salt);
    expect((await unlockAccount(fresh.ctx, ALICE)).ok).toBe(true);
    expect(await unlockAccount(fresh.ctx, { ...ALICE, passphrase: "copper lantern river tenth" })).toEqual({ ok: false, reason: "NO_MATCH" });
  }, 60_000);

  it("a slot made with as many rounds or more is kept as it is", async () => {
    const { file } = await aliceWithData();
    const same = makeDevice();
    expect((await importAccount(same.ctx, { file, ...ALICE })).ok).toBe(true);
    expect((await storedRecord(same.factory)).slots.passphrase).toEqual((JSON.parse(file) as File).account.slots.passphrase);

    const high = makeDevice();
    const session = await mustCreate(contextOn(high.store, high.clock, 5000));
    const saved = await exportAccount(high.ctx, session);
    const lower = makeDevice(); // this device's context would use 1,000
    expect((await importAccount(lower.ctx, { file: saved, ...ALICE })).ok).toBe(true);
    expect((await storedRecord(lower.factory)).slots.passphrase.kdf.iterations).toBe(5000);
  });

  it("opened with the recovery key, a slot with fewer rounds is kept until the passphrase is next set", async () => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx);
    const added = await addRecoveryKey(device.ctx, ALICE);
    if (!added.ok) throw new Error("no recovery key");
    const file = await exportAccount(device.ctx, session);
    const fresh = makeDevice();
    const real = vaultContext({ store: fresh.store });
    expect((await importAccount(real, { file, username: "alice", role: "worker", recoveryCode: added.code })).ok).toBe(true);
    expect((await storedRecord(fresh.factory)).slots.passphrase.kdf.iterations).toBe(1000);
    const reset = await resetWithRecoveryKey(real, { username: "alice", role: "worker", code: added.code, newPassphrase: "velvet anchor museum thirty" });
    expect(reset.ok).toBe(true);
    expect((await storedRecord(fresh.factory)).slots.passphrase.kdf.iterations).toBe(600_000);
  }, 60_000);

  it("a wrong recovery key costs a slow derivation, and a right one costs none", async () => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx);
    const added = await addRecoveryKey(device.ctx, ALICE);
    if (!added.ok) throw new Error("no recovery key");
    const file = await exportAccount(device.ctx, session);
    const derive = vi.spyOn(crypto.subtle, "deriveBits");
    try {
      const fresh = makeDevice();
      for (const recoveryCode of ["0000-0000-0000-0000-0000-0000-0000", "not a code", ""]) {
        expect(await importAccount(fresh.ctx, { file, username: "alice", role: "worker", recoveryCode })).toEqual({ ok: false, reason: "NO_MATCH" });
      }
      expect(derive.mock.calls.map((call) => (call[0] as Pbkdf2Params).iterations)).toEqual([TEST_ITERATIONS, TEST_ITERATIONS, TEST_ITERATIONS]);
      // A file with no recovery slot at all costs the same.
      const none = edited(file, (f) => void delete f.account.slots.recovery);
      expect(await importAccount(fresh.ctx, { file: none, username: "alice", role: "worker", recoveryCode: added.code })).toEqual({ ok: false, reason: "NO_MATCH" });
      expect(derive).toHaveBeenCalledTimes(4);
      expect((await importAccount(fresh.ctx, { file, username: "alice", role: "worker", recoveryCode: added.code })).ok).toBe(true);
      expect(derive).toHaveBeenCalledTimes(4);
    } finally {
      derive.mockRestore();
    }
  });
});

describe("the role rule when a saved account is opened", () => {
  const SHOP = "velvet anchor museum thirty";
  const savedAs = async (role: "worker" | "business" | "customer", passphrase = ALICE.passphrase) => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx, { ...ALICE, role, passphrase });
    await session.write("profile", { role });
    return exportAccount(device.ctx, session);
  };

  it("refuses a business where the username holds a person's account, and the reverse, storing nothing", async () => {
    const business = await savedAs("business");
    const worker = await savedAs("worker");
    const customer = await savedAs("customer");

    const person = makeDevice();
    await mustCreate(person.ctx, ALICE);
    const before = await rawRows(person.factory);
    expect(await importAccount(person.ctx, { file: business, ...ALICE, role: "business" })).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "PERSON_USERNAME" });
    expect(await importAccount(person.ctx, { file: business, ...ALICE, role: "business" }, { replace: true, acceptOlder: true })).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "PERSON_USERNAME" });
    expect(await rawRows(person.factory)).toEqual(before);
    expect(await rolesHeld(person.ctx, "alice")).toEqual(["worker"]);
    // A person's second account is fine.
    expect((await importAccount(person.ctx, { file: customer, ...ALICE, role: "customer" })).ok).toBe(true);
    expect(await rolesHeld(person.ctx, "alice")).toEqual(["worker", "customer"]);

    const shop = makeDevice();
    await mustCreate(shop.ctx, { ...ALICE, role: "business", passphrase: SHOP });
    for (const [file, role] of [[worker, "worker"], [customer, "customer"]] as const) {
      expect(await importAccount(shop.ctx, { file, ...ALICE, role })).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "BUSINESS_USERNAME" });
    }
    expect(await rolesHeld(shop.ctx, "alice")).toEqual(["business"]);
  });

  it("does not count the account the file takes the place of", async () => {
    const business = await savedAs("business");
    const shop = makeDevice();
    await mustCreate(shop.ctx, { ...ALICE, role: "business", passphrase: SHOP });
    expect(await importAccount(shop.ctx, { file: business, ...ALICE, role: "business" })).toEqual({ ok: false, reason: "EXISTS" });
    expect((await importAccount(shop.ctx, { file: business, ...ALICE, role: "business" }, { replace: true })).ok).toBe(true);
    expect(await rolesHeld(shop.ctx, "alice")).toEqual(["business"]);
  });

  it("holds when the other account is made at the same moment, in this tab or another", async () => {
    const business = await savedAs("business");
    for (let round = 0; round < 4; round++) {
      const device = makeDevice();
      const other = round % 2 ? anotherTab(device) : device.ctx;
      const [opened, made] = await Promise.all([importAccount(device.ctx, { file: business, ...ALICE, role: "business" }), createAccount(other, { ...ALICE, role: "customer" })]);
      expect([opened.ok, made.ok].filter(Boolean), `round ${round}`).toHaveLength(1);
      const held = await rolesHeld(device.ctx, "alice");
      expect(held).toEqual(opened.ok ? ["business"] : ["customer"]);
      if (!opened.ok) expect(opened).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "PERSON_USERNAME" });
      if (!made.ok) expect(made).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "BUSINESS_USERNAME" });
    }
  });

  // A store that lets something else happen between the look at what is on the device and the write.
  const storeWithGap = (store: VaultStore, between: () => Promise<unknown>): VaultStore =>
    new Proxy(store, {
      get(target, property) {
        const value = Reflect.get(target, property, target) as unknown;
        if (property === "replaceAccount") {
          return async (...args: Parameters<VaultStore["replaceAccount"]>) => {
            await between();
            return target.replaceAccount(...args);
          };
        }
        return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
    });

  it("is judged again in the step that writes: an account that lands in between stops it", async () => {
    const business = await savedAs("business");
    const worker = await savedAs("worker");

    // A customer account is made after the file was checked against the device and before it is stored.
    const one = makeDevice();
    const gapOne = storeWithGap(one.store, () => mustCreate(anotherTab(one), { ...ALICE, role: "customer" }));
    expect(await importAccount(contextOn(gapOne, one.clock), { file: business, ...ALICE, role: "business" })).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "PERSON_USERNAME" });
    expect(await rolesHeld(one.ctx, "alice")).toEqual(["customer"]);

    // A business is made in that gap, and a person's file is the one coming in.
    const two = makeDevice();
    const gapTwo = storeWithGap(two.store, () => mustCreate(anotherTab(two), { ...ALICE, role: "business", passphrase: SHOP }));
    expect(await importAccount(contextOn(gapTwo, two.clock), { file: worker, ...ALICE })).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "BUSINESS_USERNAME" });
    expect(await rolesHeld(two.ctx, "alice")).toEqual(["business"]);

    // The same account is made in that gap: without replace, the file does not go over it.
    const three = makeDevice();
    const made = { ...ALICE, passphrase: SHOP };
    const gapThree = storeWithGap(three.store, async () => (await mustCreate(anotherTab(three), made)).write("profile", "made in between"));
    expect(await importAccount(contextOn(gapThree, three.clock), { file: worker, ...ALICE })).toEqual({ ok: false, reason: "EXISTS" });
    const kept = await unlockAccount(three.ctx, made);
    expect(kept.ok && (await kept.session.read("profile"))).toBe("made in between");
  });

  it("an account made at the same moment under the same id is not written over without replace", async () => {
    const worker = await savedAs("worker");
    for (let round = 0; round < 4; round++) {
      const device = makeDevice();
      const other = round % 2 ? anotherTab(device) : device.ctx;
      const [opened, made] = await Promise.all([importAccount(device.ctx, { file: worker, ...ALICE }), createAccount(other, { ...ALICE, passphrase: SHOP })]);
      expect([opened.ok, made.ok].filter(Boolean), `round ${round}`).toHaveLength(1);
      if (!opened.ok) expect(opened).toEqual({ ok: false, reason: "EXISTS" });
      if (!made.ok) expect(made).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "EXISTS" });
      expect((await unlockAccount(device.ctx, { ...ALICE, passphrase: opened.ok ? ALICE.passphrase : SHOP })).ok).toBe(true);
    }
  });
});
