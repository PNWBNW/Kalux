// The cipher layer: fresh nonces, bound associated data, and keys that only do what they are for.
import { describe, expect, it } from "vitest";
import { randomBytes, utf8 } from "./bytes";
import { dataAad, headAad, slotAad } from "./format";
import { DATA_KEY_BYTES, KDF_ITERATIONS, NONCE_BYTES, TAG_BYTES, materialKey, newDataKey, open, passphraseKey, seal, unwrapDataKey, wrapDataKey } from "./sealed";
import { flipBit } from "./test_support";

const ID_A = "kalux:acct:v1:00000000000000000000000000000001";
const ID_B = "kalux:acct:v1:00000000000000000000000000000002";

async function sessionKey(): Promise<CryptoKey> {
  const wrapping = await passphraseKey("secret", randomBytes(16), 1000);
  const aad = slotAad(ID_A, "passphrase");
  return (await unwrapDataKey(wrapping, await wrapDataKey(wrapping, await newDataKey(), aad), aad, false))!;
}

describe("the constants", () => {
  it("are AES-256-GCM with 12-byte nonces and PBKDF2 at 600,000 rounds", () => {
    expect(KDF_ITERATIONS).toBe(600_000);
    expect(NONCE_BYTES).toBe(12);
    expect(DATA_KEY_BYTES).toBe(32);
    expect(TAG_BYTES).toBe(16);
  });
});

describe("associated data", () => {
  it("is the tag, the version, the vault id and the purpose, one per line", () => {
    const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
    expect(text(headAad(ID_A))).toBe(`kalux-vault\nv1\n${ID_A}\nhead`);
    expect(text(dataAad(ID_A, "profile"))).toBe(`kalux-vault\nv1\n${ID_A}\ndata\nprofile`);
    expect(text(slotAad(ID_A, "passphrase"))).toBe(`kalux-vault\nv1\n${ID_A}\nslot\npassphrase`);
    expect(text(slotAad(ID_A, "ext.wallet"))).toBe(`kalux-vault\nv1\n${ID_A}\nslot\next.wallet`);
  });

  it("is refused for anything that is not this app's vault id or a plain collection name", () => {
    expect(() => headAad("acct-0123456789abcdef0123456789abcdef")).toThrow();
    expect(() => headAad(`${ID_A}\nhead`)).toThrow();
    for (const name of ["", "Profile", "a b", "a\nb", "a:b", "a/b", ".hidden", "x".repeat(65)]) expect(() => dataAad(ID_A, name), name).toThrow();
  });
});

describe("seal and open", () => {
  it("round-trips, and seals the same bytes differently every time", async () => {
    const key = await sessionKey();
    const aad = dataAad(ID_A, "profile");
    const a = await seal(key, utf8("the same words"), aad);
    const b = await seal(key, utf8("the same words"), aad);
    expect(a.nonce).not.toEqual(b.nonce);
    expect(a.data).not.toEqual(b.data);
    expect(a.nonce).toHaveLength(NONCE_BYTES);
    expect(a.data).toHaveLength("the same words".length + TAG_BYTES);
    expect(await open(key, a, aad)).toEqual(utf8("the same words"));
    expect(await open(key, b, aad)).toEqual(utf8("the same words"));
  });

  it("never repeats a nonce over many seals", async () => {
    const key = await sessionKey();
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) seen.add((await seal(key, utf8("x"), headAad(ID_A))).nonce.join(","));
    expect(seen.size).toBe(500);
  });

  it("does not open for another account, another collection, another purpose or another key", async () => {
    const key = await sessionKey();
    const sealed = await seal(key, utf8("for alice's profile"), dataAad(ID_A, "profile"));
    expect(await open(key, sealed, dataAad(ID_B, "profile"))).toBeNull();
    expect(await open(key, sealed, dataAad(ID_A, "drafts"))).toBeNull();
    expect(await open(key, sealed, headAad(ID_A))).toBeNull();
    expect(await open(key, sealed, new Uint8Array(0))).toBeNull();
    expect(await open(await sessionKey(), sealed, dataAad(ID_A, "profile"))).toBeNull();
  });

  it("does not open under another app's binding or another format version", async () => {
    const key = await sessionKey();
    const sealed = await seal(key, utf8("sealed by this app"), dataAad(ID_A, "profile"));
    const text = new TextDecoder().decode(dataAad(ID_A, "profile"));
    expect(await open(key, sealed, utf8(text.replace("kalux-vault", "other-vault")))).toBeNull();
    expect(await open(key, sealed, utf8(text.replace("\nv1\n", "\nv2\n")))).toBeNull();
    expect(await open(key, sealed, utf8(text.replaceAll("\n", ":")))).toBeNull();
  });

  it("does not open with any one bit changed, in the ciphertext or the nonce", async () => {
    const key = await sessionKey();
    const aad = dataAad(ID_A, "profile");
    const sealed = await seal(key, utf8("every bit counts"), aad);
    for (let bit = 0; bit < sealed.data.length * 8; bit++) expect(await open(key, { ...sealed, data: flipBit(sealed.data, bit) }, aad), `data bit ${bit}`).toBeNull();
    for (let bit = 0; bit < sealed.nonce.length * 8; bit++) expect(await open(key, { ...sealed, nonce: flipBit(sealed.nonce, bit) }, aad), `nonce bit ${bit}`).toBeNull();
    expect(await open(key, { ...sealed, data: sealed.data.slice(0, -1) }, aad)).toBeNull();
    expect(await open(key, { nonce: sealed.nonce.slice(0, 8), data: sealed.data }, aad)).toBeNull();
    expect(await open(key, sealed, aad)).toEqual(utf8("every bit counts"));
  });
});

describe("the data key", () => {
  it("comes out of a slot non-extractable, good for sealing and nothing else", async () => {
    const key = await sessionKey();
    expect(key.extractable).toBe(false);
    expect([...key.usages].sort()).toEqual(["decrypt", "encrypt"]);
    expect(key.algorithm).toMatchObject({ name: "AES-GCM", length: 256 });
    await expect(crypto.subtle.exportKey("raw", key)).rejects.toThrow();
    await expect(crypto.subtle.exportKey("jwk", key)).rejects.toThrow();
  });

  it("is wrapped to 48 bytes, differently every time, bound to its account and slot", async () => {
    const wrapping = await passphraseKey("secret", randomBytes(16), 1000);
    const dataKey = await newDataKey();
    const aad = slotAad(ID_A, "passphrase");
    const a = await wrapDataKey(wrapping, dataKey, aad);
    const b = await wrapDataKey(wrapping, dataKey, aad);
    expect(a.data).toHaveLength(DATA_KEY_BYTES + TAG_BYTES);
    expect(a.data).not.toEqual(b.data);
    expect(await unwrapDataKey(wrapping, a, aad, false)).not.toBeNull();
    expect(await unwrapDataKey(wrapping, a, slotAad(ID_B, "passphrase"), false)).toBeNull();
    expect(await unwrapDataKey(wrapping, a, slotAad(ID_A, "recovery"), false)).toBeNull();
    expect(await unwrapDataKey(wrapping, a, slotAad(ID_A, "ext.passphrase"), false)).toBeNull();
    for (const bit of [0, 100, 383]) expect(await unwrapDataKey(wrapping, { ...a, data: flipBit(a.data, bit) }, aad, false)).toBeNull();
  });

  it("is not unwrapped by another secret, another salt or another number of rounds", async () => {
    const salt = randomBytes(16);
    const aad = slotAad(ID_A, "passphrase");
    const wrapped = await wrapDataKey(await passphraseKey("secret", salt, 1000), await newDataKey(), aad);
    expect(await unwrapDataKey(await passphraseKey("secret", salt, 1000), wrapped, aad, false)).not.toBeNull();
    expect(await unwrapDataKey(await passphraseKey("Secret", salt, 1000), wrapped, aad, false)).toBeNull();
    expect(await unwrapDataKey(await passphraseKey("secret", randomBytes(16), 1000), wrapped, aad, false)).toBeNull();
    expect(await unwrapDataKey(await passphraseKey("secret", salt, 1001), wrapped, aad, false)).toBeNull();
  });

  it("wrapping keys cannot seal data or be read out", async () => {
    for (const wrapping of [await passphraseKey("secret", randomBytes(16), 1000), await materialKey(randomBytes(32), randomBytes(16), slotAad(ID_A, "recovery"))]) {
      expect(wrapping.extractable).toBe(false);
      expect([...wrapping.usages].sort()).toEqual(["unwrapKey", "wrapKey"]);
      await expect(crypto.subtle.exportKey("raw", wrapping)).rejects.toThrow();
    }
  });

  it("a key from random material depends on the material, the salt and the slot it is for", async () => {
    const material = randomBytes(32);
    const salt = randomBytes(16);
    const aad = slotAad(ID_A, "ext.wallet");
    const wrapped = await wrapDataKey(await materialKey(material, salt, aad), await newDataKey(), aad);
    expect(await unwrapDataKey(await materialKey(material, salt, aad), wrapped, aad, false)).not.toBeNull();
    expect(await unwrapDataKey(await materialKey(randomBytes(32), salt, aad), wrapped, aad, false)).toBeNull();
    expect(await unwrapDataKey(await materialKey(material, randomBytes(16), aad), wrapped, aad, false)).toBeNull();
    // The same material and salt, derived for another slot, is another key even with the right associated data.
    expect(await unwrapDataKey(await materialKey(material, salt, slotAad(ID_A, "ext.other")), wrapped, aad, false)).toBeNull();
  });
});
