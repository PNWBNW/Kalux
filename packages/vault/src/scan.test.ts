// What is on the device after an account has been used: every row of the database is read
// straight from IndexedDB and searched for things that must never be there in the clear.
import { describe, expect, it } from "vitest";
import { exportAccount } from "./account_file";
import { changePassphrase, type Credentials, unlockAccount } from "./accounts";
import { parseRecoveryCode } from "./recovery_code";
import { rememberSession, resumeSession } from "./remember";
import { addKeySlot, addRecoveryKey } from "./slots";
import { type RawRow, makeDevice, mustCreate, rawPut, rawRows } from "./test_support";

const PLANTED: Credentials = { username: "zq-planted-user", role: "business", passphrase: "zq-PLANTED-passphrase 4471 orchard" };
const NEXT_PASSPHRASE = "zq-PLANTED-second 9903 harbour lamp";
const COLLECTION = "zq-planted-collection";
const VALUE = "zq-PLANTED-value: 12 Harbour Street";
const BYTES_MARKER = "zq-PLANTED-bytes";
const MATERIAL = Uint8Array.from({ length: 32 }, (_, i) => 200 - i * 3);

type Found = { strings: string[]; bytes: Uint8Array[]; keys: CryptoKey[] };

/** Everything inside a stored value: its strings (keys included), its byte arrays and its keys. */
function collect(value: unknown, found: Found = { strings: [], bytes: [], keys: [] }): Found {
  if (typeof value === "string") found.strings.push(value);
  else if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") found.strings.push(String(value));
  else if (value instanceof CryptoKey) found.keys.push(value);
  else if (value instanceof ArrayBuffer) found.bytes.push(new Uint8Array(value));
  else if (ArrayBuffer.isView(value)) found.bytes.push(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
  else if (Array.isArray(value)) for (const item of value) collect(item, found);
  else if (value instanceof Map || value instanceof Set) for (const item of value) collect(item, found);
  else if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      found.strings.push(key);
      collect(item, found);
    }
  }
  return found;
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** The database as searchable material: its text, its bytes, and the bytes behind any base64 or hex text. */
function searchable(rows: RawRow[]): { text: string; binary: Buffer } {
  const found = collect(rows.map((row) => [row.store, row.key, row.value]));
  const decoded = found.strings.flatMap((s) => [
    ...(BASE64.test(s) && s.length % 4 === 0 ? [Buffer.from(s, "base64")] : []),
    ...(/^([0-9a-f]{2})+$/i.test(s) ? [Buffer.from(s, "hex")] : []),
  ]);
  // A zero byte between pieces, so a marker cannot be made by two neighbours running together.
  const binary = Buffer.concat([...found.bytes, ...decoded].flatMap((b) => [Buffer.from(b), Buffer.from([0])]));
  return { text: found.strings.join("\n"), binary };
}

/** Whether a marker shows in the material in any plain encoding. */
function shows(marker: string | Uint8Array, material: { text: string; binary: Buffer }): boolean {
  if (typeof marker !== "string") return material.binary.includes(Buffer.from(marker));
  const text = material.text.toLowerCase();
  const lower = marker.toLowerCase();
  const variants = [marker, lower, marker.toUpperCase()];
  if (text.includes(lower)) return true;
  if (text.includes(Buffer.from(marker, "utf8").toString("hex"))) return true;
  // base64 of the marker at each of the three alignments, without the edge characters that depend on neighbours
  for (let pad = 0; pad < 3; pad++) {
    const encoded = Buffer.from("\0".repeat(pad) + marker, "utf8").toString("base64").replace(/=+$/, "");
    const inner = encoded.slice(pad === 0 ? 0 : pad + 1, encoded.length - 2);
    if (material.text.includes(inner)) return true;
  }
  return variants.some((v) => material.binary.includes(Buffer.from(v, "utf8")) || material.binary.includes(Buffer.from(v, "utf16le")));
}

async function usedDevice() {
  const device = makeDevice();
  const session = await mustCreate(device.ctx, PLANTED);
  await session.write(COLLECTION, { address: VALUE, list: Array.from({ length: 40 }, (_, i) => `${VALUE} #${i}`) });
  await session.write("zq-planted-second", VALUE);
  await session.writeBytes("zq-planted-file", Buffer.concat([Buffer.alloc(100, 7), Buffer.from(BYTES_MARKER), Buffer.alloc(100, 7)]));
  await session.update<string>("zq-planted-second", (was) => `${was} again`);
  await session.remove("zq-planted-second");
  const recovery = await addRecoveryKey(device.ctx, PLANTED);
  if (!recovery.ok) throw new Error("no recovery key");
  await addKeySlot(device.ctx, PLANTED, "wallet", MATERIAL);
  await changePassphrase(device.ctx, PLANTED, NEXT_PASSPHRASE);
  const again = await unlockAccount(device.ctx, { ...PLANTED, passphrase: NEXT_PASSPHRASE });
  if (!again.ok) throw new Error("unlock failed");
  await again.session.write(COLLECTION, { address: VALUE, changed: true });
  await rememberSession(device.ctx, again.session);
  await resumeSession(device.ctx);
  return { ...device, session: again.session, recoveryCode: recovery.code };
}

const markers = async (recoveryCode: string): Promise<[string, string | Uint8Array][]> => [
  ["the username", PLANTED.username],
  ["the role", PLANTED.role],
  ["the first passphrase", PLANTED.passphrase],
  ["a word of the first passphrase", "zq-PLANTED-passphrase"],
  ["the second passphrase", NEXT_PASSPHRASE],
  ["a collection's name", COLLECTION],
  ["a removed collection's name", "zq-planted-second"],
  ["a bytes collection's name", "zq-planted-file"],
  ["a stored value", VALUE],
  ["part of a stored value", "Harbour Street"],
  ["stored bytes", BYTES_MARKER],
  ["the recovery code", recoveryCode],
  ["the recovery code without its dashes", recoveryCode.replaceAll("-", "")],
  ["the recovery key's bytes", (await parseRecoveryCode(recoveryCode))!],
  ["the key material of an added slot", MATERIAL],
  ["the marker every planted string carries", "planted"],
];

describe("the stored database after an account has been used", () => {
  it("is the one database, named kalux: nothing is kept in any other", async () => {
    const { factory } = await usedDevice();
    expect((await factory.databases()).map((db) => db.name)).toEqual(["kalux"]);
    // And a device that was never used has none at all: a database is made only when first needed.
    expect(await makeDevice().factory.databases()).toEqual([]);
  });


  it("shows none of the planted plaintext, in text or in bytes", async () => {
    const { factory, recoveryCode } = await usedDevice();
    const rows = await rawRows(factory);
    expect(rows.length).toBeGreaterThanOrEqual(6); // the record, the head, two collections, the session's two rows
    const material = searchable(rows);
    expect(material.binary.length).toBeGreaterThan(1000);
    for (const [what, marker] of await markers(recoveryCode)) expect(shows(marker, material), what).toBe(false);
  });

  it("holds only what the README lists: the format, the account id, salts, rounds, wrapped keys, slot labels, times and ciphertext", async () => {
    const { factory, session, clock } = await usedDevice();
    const rows = await rawRows(factory);
    const byStore = (name: string) => rows.filter((r) => r.store === name);
    expect(byStore("accounts")).toHaveLength(1);
    const record = byStore("accounts")[0]!.value;
    expect(Object.keys(record).sort()).toEqual(["format", "id", "rev", "slots", "version"]);
    expect(record).toMatchObject({ format: "kalux-vault", version: 1, id: session.id });
    const slots = record.slots as Record<string, Record<string, unknown>>;
    expect(Object.keys(slots).sort()).toEqual(["external", "passphrase", "recovery"]);
    expect(Object.keys(slots.passphrase!).sort()).toEqual(["kdf", "wrapped"]);
    expect(Object.keys(slots.recovery!).sort()).toEqual(["createdAt", "kdf", "wrapped"]);
    expect(Object.keys(slots.external!)).toEqual(["wallet"]);

    for (const blob of byStore("blobs")) {
      expect(Object.keys(blob.value).sort()).toEqual(["data", "key", "nonce", "row", "v", "vaultId"]);
      expect(blob.value.vaultId).toBe(session.id);
      expect(String(blob.value.row)).toMatch(/^(head|[0-9a-f]{32})$/);
      expect(blob.key).toBe(`${session.id}/${String(blob.value.row)}`);
    }
    expect(byStore("blobs")).toHaveLength(3);

    const kept = byStore("session");
    expect(kept.map((r) => r.key)).toEqual(["current", "seen"]);
    expect(Object.keys(kept[0]!.value).sort()).toEqual(["expiresAt", "key", "loginAt", "slot", "vaultId"]);
    expect(kept[1]!.value).toEqual({ slot: "seen", seenAt: clock.now() });
  });

  it("keeps the remembered key as a key that cannot be read out, and no other key at all", async () => {
    const { factory } = await usedDevice();
    const found = collect((await rawRows(factory)).map((row) => row.value));
    expect(found.keys).toHaveLength(1);
    const key = found.keys[0]!;
    expect(key.extractable).toBe(false);
    expect(key.algorithm).toMatchObject({ name: "AES-GCM", length: 256 });
    for (const format of ["raw", "jwk", "pkcs8", "spki"] as const) await expect(crypto.subtle.exportKey(format, key)).rejects.toThrow();
    // Wrapping it under another key is the other way a key's bytes come out; that is refused too.
    const wrapper = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["wrapKey"]);
    await expect(crypto.subtle.wrapKey("raw", key, wrapper, { name: "AES-GCM", iv: new Uint8Array(12) })).rejects.toThrow();
  });

  it("holds no key at all when the person did not ask to stay logged in", async () => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx, PLANTED);
    await session.write(COLLECTION, VALUE);
    const rows = await rawRows(device.factory);
    expect(collect(rows.map((r) => r.value)).keys).toEqual([]);
    expect(rows.filter((r) => r.store === "session")).toEqual([]);
  });

  it("gives away sizes and counts, and says so: a longer value is a longer row", async () => {
    const device = makeDevice();
    const session = await mustCreate(device.ctx, PLANTED);
    await session.write("short", "x");
    await session.write("long", "x".repeat(5000));
    const sizes = (await rawRows(device.factory)).filter((r) => r.store === "blobs" && r.value.row !== "head").map((r) => (r.value.data as Uint8Array).length);
    expect(sizes.sort((a, b) => a - b)).toEqual([3 + 16, 5002 + 16]);
  });
});

describe("the saved-account file", () => {
  it("shows none of the planted plaintext either", async () => {
    const { ctx, session, recoveryCode } = await usedDevice();
    const file = await exportAccount(ctx, session);
    const material = searchable([{ store: "file", key: "file", value: JSON.parse(file) as Record<string, unknown> }]);
    for (const [what, marker] of await markers(recoveryCode)) expect(shows(marker, material), what).toBe(false);
    expect(file.toLowerCase()).not.toContain("planted");
  });
});

describe("the search itself", () => {
  it("finds a marker that is there, however it is written", async () => {
    const encodings: [string, unknown][] = [
      ["as text", { note: `before ${VALUE} after` }],
      ["in another case", { note: VALUE.toUpperCase() }],
      ["as an object key", { [COLLECTION]: 1 }],
      ["as UTF-8 bytes", { data: new TextEncoder().encode(`..${VALUE}..`) }],
      ["as UTF-16 bytes", { data: new Uint8Array(Buffer.from(`..${VALUE}..`, "utf16le")) }],
      ["in an ArrayBuffer", { data: new TextEncoder().encode(VALUE).buffer }],
      ["as base64", { data: Buffer.from(VALUE).toString("base64") }],
      ["as base64 inside longer base64", { data: Buffer.from(`ab${VALUE}cd`).toString("base64") }],
      ["as hex", { data: Buffer.from(VALUE).toString("hex") }],
      ["nested", { a: [{ b: new Map([["k", { c: VALUE }]]) }] }],
    ];
    for (const [what, value] of encodings) {
      const device = makeDevice();
      await mustCreate(device.ctx, PLANTED);
      await rawPut(device.factory, "blobs", { key: "planted-row", ...(value as object) });
      const material = searchable(await rawRows(device.factory));
      const marker = what === "as an object key" ? COLLECTION : VALUE;
      expect(shows(marker, material), what).toBe(true);
    }
    const device = makeDevice();
    await mustCreate(device.ctx, PLANTED);
    await rawPut(device.factory, "blobs", { key: "planted-row", data: MATERIAL });
    expect(shows(MATERIAL, searchable(await rawRows(device.factory)))).toBe(true);
  });
});
