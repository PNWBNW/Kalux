import { deflateRawSync } from "node:zlib";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { eagerInflate } from "../test-support/eager_inflate";
import { sideOf } from "./agreement";
import { APPLICATION_OVERHEAD, applicationLookupId, appliedMarker, openApplication, sealApplication } from "./application";
import { concatBytes, copyBytes, randomBytes, u32be, utf8 } from "./bytes";
import { SLICE_BYTES } from "./compress";
import { toHex } from "./encoding";
import { ENVELOPE_VERSION, MAX_MESSAGE_BYTES, open, seal } from "./envelope";
import { CryptoError } from "./errors";
import { exportKeyPair, generateKeyPair, importKeyPair } from "./keys";
import { otherSide } from "./lookup";
import { compressPoint, decompressPoint } from "./point";
import { TAGS, taggedHash } from "./tags";

const postingId = utf8("posting-0042");
const application = { name: "Sample Applicant", note: "I baked for four years.", resume: "Sample Bakery, 2020 to 2024" };
const code = async (run: () => unknown) => {
  try {
    await run();
  } catch (e) {
    return e instanceof CryptoError ? e.code : `not a CryptoError: ${String(e)}`;
  }
  return "no error";
};
async function applied(hiringPublicKey: Uint8Array, id = postingId, body: Record<string, unknown> = application) {
  const sealed = await sealApplication({ postingId: id, hiringPublicKey, application: body });
  if (!sealed.ok) throw new Error(sealed.reason);
  return sealed.value;
}

/**
 * A parcel built by hand from the written construction, around any packed
 * bytes at all, by someone who holds only what a posting makes public: its id
 * and its hiring public key. This is what a hostile applicant can send. The
 * key agreement and HKDF here are WebCrypto's and a second implementation,
 * not the package's own functions.
 */
async function parcelByHand(id: Uint8Array, hiringPublicKey: Uint8Array, packed: Uint8Array): Promise<Uint8Array> {
  const curve = { name: "ECDH", namedCurve: "P-256" } as const;
  const mine = await crypto.subtle.generateKey(curve, true, ["deriveBits"]);
  const oneTime = compressPoint(new Uint8Array(await crypto.subtle.exportKey("raw", mine.publicKey)));
  const hiringPoint = decompressPoint(hiringPublicKey);
  if (!oneTime.ok || !hiringPoint.ok) throw new Error("not a point");
  const theirs = await crypto.subtle.importKey("raw", hiringPoint.value, curve, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, mine.privateKey, 256));
  const pair = hkdf(sha256, shared, utf8(TAGS.APPLICATION_PAIR), concatBytes(u32be(id.length), id, oneTime.value, hiringPublicKey), 32);
  const aesBytes = copyBytes(hkdf(sha256, pair, utf8(TAGS.APPLICATION_KEY), new Uint8Array(0), 32));
  const aes = await crypto.subtle.importKey("raw", aesBytes, "AES-GCM", false, ["encrypt"]);
  const nonce = randomBytes(12);
  const aad = concatBytes(utf8(TAGS.ENVELOPE_AAD), new Uint8Array([0x00, ENVELOPE_VERSION]), taggedHash(TAGS.APPLICATION_LOOKUP, id));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: aad }, aes, copyBytes(packed)));
  return concatBytes(oneTime.value, new Uint8Array([ENVELOPE_VERSION]), nonce, sealed);
}
const stored = (text: string) => concatBytes(new Uint8Array([0x00]), utf8(text));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the application exchange", () => {
  it("opens for the business, which learns the application, the pair key and the applicant's one-time public key", async () => {
    const hiring = await generateKeyPair("storable");
    const sent = await applied(hiring.publicKey);
    const opened = await openApplication({ postingId, hiring, parcel: sent.parcel });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.value.application).toEqual(application);
    expect(toHex(opened.value.pairKey)).toBe(toHex(sent.pairKey));
    expect(toHex(opened.value.oneTimePublicKey)).toBe(toHex(sent.oneTimePublicKey));
  });

  it("is laid out as the one-time public key, then the envelope", async () => {
    const hiring = await generateKeyPair("storable");
    const sent = await applied(hiring.publicKey, postingId, { a: 1 });
    expect(toHex(sent.parcel.subarray(0, 33))).toBe(toHex(sent.oneTimePublicKey));
    expect(sent.parcel[33]).toBe(0x01);
    expect(sent.parcel.length).toBe(APPLICATION_OVERHEAD + 1 + utf8(JSON.stringify({ a: 1 })).length);
    expect(APPLICATION_OVERHEAD).toBe(62);
  });

  it("hands the applicant nothing of the one-time private key", async () => {
    const hiring = await generateKeyPair("storable");
    const sent = await applied(hiring.publicKey);
    expect(Object.keys(sent).sort()).toEqual(["lookupId", "oneTimePublicKey", "pairKey", "parcel"]);
  });

  it("makes the one-time private key, and every key it seals with, so that none can be read out", async () => {
    const hiring = await generateKeyPair("storable");
    const generated = vi.spyOn(crypto.subtle, "generateKey");
    const derived = vi.spyOn(crypto.subtle, "deriveKey");
    const imported = vi.spyOn(crypto.subtle, "importKey");
    const sent = await applied(hiring.publicKey);
    // One key pair is made: the one-time pair. Its second argument is "extractable".
    expect(generated.mock.calls.length).toBe(1);
    expect(generated.mock.calls[0]?.[0]).toEqual({ name: "ECDH", namedCurve: "P-256" });
    expect(generated.mock.calls[0]?.[1]).toBe(false);
    const oneTime = (await generated.mock.results[0]?.value) as CryptoKeyPair;
    expect(oneTime.privateKey.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("jwk", oneTime.privateKey)).rejects.toThrow();
    await expect(crypto.subtle.exportKey("pkcs8", oneTime.privateKey)).rejects.toThrow();
    // It is the pair whose public half is in the parcel.
    const itsPublic = compressPoint(new Uint8Array(await crypto.subtle.exportKey("raw", oneTime.publicKey)));
    expect(itsPublic.ok && toHex(itsPublic.value)).toBe(toHex(sent.oneTimePublicKey));
    // The application key, and everything imported on the way to it, likewise.
    expect(derived.mock.calls.length).toBe(1);
    expect(imported.mock.calls.length).toBeGreaterThan(0);
    for (const call of derived.mock.calls) expect(call[3]).toBe(false);
    for (const call of imported.mock.calls) expect(call[3]).toBe(false);

    // The business's side makes no key pair, and derives its key the same way.
    generated.mockClear();
    derived.mockClear();
    imported.mockClear();
    expect((await openApplication({ postingId, hiring, parcel: sent.parcel })).ok).toBe(true);
    expect(generated.mock.calls.length).toBe(0);
    expect(derived.mock.calls.length).toBe(1);
    for (const call of derived.mock.calls) expect(call[3]).toBe(false);
    for (const call of imported.mock.calls) expect(call[3]).toBe(false);
  });

  it("opens only for the business: another posting's hiring key fails", async () => {
    const hiring = await generateKeyPair("storable");
    const other = await generateKeyPair("storable");
    const sent = await applied(hiring.publicKey);
    expect(await openApplication({ postingId, hiring: other, parcel: sent.parcel })).toEqual({ ok: false, reason: "not_authentic" });
  });

  it("opens only as an application to its own posting", async () => {
    const hiring = await generateKeyPair("storable");
    const sent = await applied(hiring.publicKey);
    expect(await openApplication({ postingId: utf8("posting-0043"), hiring, parcel: sent.parcel })).toEqual({ ok: false, reason: "not_authentic" });
  });

  it("can't be opened by someone who has only what is public: the posting, the hiring public key and the parcel", async () => {
    const hiring = await generateKeyPair("storable");
    const sent = await applied(hiring.publicKey);
    // An onlooker makes their own key pair and tries it as the hiring key, then as a conversation key.
    const onlooker = await generateKeyPair("storable");
    expect((await openApplication({ postingId, hiring: onlooker, parcel: sent.parcel })).ok).toBe(false);
    for (const writer of ["low", "high"] as const) {
      expect((await open(hiring.publicKey.subarray(1), { writer, counter: 0 }, sent.parcel.subarray(33))).ok).toBe(false);
      expect((await open(sent.oneTimePublicKey.subarray(1), { writer, counter: 0 }, sent.parcel.subarray(33))).ok).toBe(false);
    }
    expect(Buffer.from(sent.parcel).includes(Buffer.from("Sample Applicant"))).toBe(false);
  });

  it("is not a conversation message: the pair key's own envelope key doesn't open it", async () => {
    const hiring = await generateKeyPair("storable");
    const sent = await applied(hiring.publicKey);
    for (const writer of ["low", "high"] as const) {
      expect(await open(sent.pairKey, { writer, counter: 0 }, sent.parcel.subarray(33))).toEqual({ ok: false, reason: "not_authentic" });
    }
  });

  it("fails when the one-time public key in front is swapped for another valid key", async () => {
    const hiring = await generateKeyPair("storable");
    const sent = await applied(hiring.publicKey);
    const swapped = concatBytes((await generateKeyPair("session")).publicKey, sent.parcel.subarray(33));
    expect(await openApplication({ postingId, hiring, parcel: swapped })).toEqual({ ok: false, reason: "not_authentic" });
  });

  it("fails for a flipped bit anywhere in the parcel", async () => {
    const hiring = await generateKeyPair("storable");
    const sent = await applied(hiring.publicKey, postingId, { a: 1 });
    for (let bit = 0; bit < sent.parcel.length * 8; bit++) {
      const changed = copyBytes(sent.parcel);
      changed[bit >> 3] = (changed[bit >> 3] ?? 0) ^ (1 << (bit & 7));
      const result = await openApplication({ postingId, hiring, parcel: changed });
      expect(result.ok, `bit ${bit}`).toBe(false);
    }
  });

  it("makes a new one-time key and pair key for every application, even the same one twice", async () => {
    const hiring = await generateKeyPair("storable");
    const first = await applied(hiring.publicKey);
    const second = await applied(hiring.publicKey);
    expect(toHex(first.oneTimePublicKey)).not.toBe(toHex(second.oneTimePublicKey));
    expect(toHex(first.pairKey)).not.toBe(toHex(second.pairKey));
    expect(toHex(first.parcel)).not.toBe(toHex(second.parcel));
  });

  it("leaves the two with a conversation: each side seals from 0 and the other opens", async () => {
    const hiring = await generateKeyPair("storable");
    const sent = await applied(hiring.publicKey);
    const opened = await openApplication({ postingId, hiring, parcel: sent.parcel });
    if (!opened.ok) throw new Error(opened.reason);
    const applicantSide = sideOf(sent.oneTimePublicKey, hiring.publicKey);
    const businessSide = sideOf(hiring.publicKey, opened.value.oneTimePublicKey);
    expect(businessSide).toBe(otherSide(applicantSide));
    const reply = await seal(opened.value.pairKey, { writer: businessSide, counter: 0 }, { text: "Can you come in on Friday?" });
    expect(await open(sent.pairKey, { writer: businessSide, counter: 0 }, reply.envelope)).toEqual({ ok: true, value: { text: "Can you come in on Friday?" } });
    const answer = await seal(sent.pairKey, { writer: applicantSide, counter: 0 }, { text: "Yes." });
    expect(await open(opened.value.pairKey, { writer: applicantSide, counter: 0 }, answer.envelope)).toEqual({ ok: true, value: { text: "Yes." } });
  });

  it("still opens after the hiring key has been saved and loaded", async () => {
    const hiring = await generateKeyPair("storable");
    const sent = await applied(hiring.publicKey);
    const loaded = await importKeyPair(await exportKeyPair(hiring));
    if (!loaded.ok) throw new Error(loaded.reason);
    const opened = await openApplication({ postingId, hiring: loaded.value, parcel: sent.parcel });
    expect(opened.ok && opened.value.application).toEqual(application);
  });
});

describe("sealApplication", () => {
  it("fails, without throwing, when the posting's hiring key isn't a public key", async () => {
    for (const bad of [new Uint8Array(33), new Uint8Array(65), utf8("not a key"), null, "02ab", concatBytes(new Uint8Array([2]), new Uint8Array(31), new Uint8Array([1]))]) {
      expect(await sealApplication({ postingId, hiringPublicKey: bad, application })).toEqual({ ok: false, reason: "bad_hiring_key" });
    }
  });

  it("throws for a bad posting id or an application that can't be sealed", async () => {
    const hiring = await generateKeyPair("storable");
    const base = { hiringPublicKey: hiring.publicKey, application };
    expect(await code(() => sealApplication({ ...base, postingId: new Uint8Array(0) }))).toBe("bad_posting_id");
    expect(await code(() => sealApplication({ ...base, postingId: new Uint8Array(129) }))).toBe("bad_posting_id");
    expect(await code(() => sealApplication({ ...base, postingId: "posting-0042" as never }))).toBe("bad_posting_id");
    expect(await code(() => sealApplication({ ...base, postingId, application: [] as never }))).toBe("bad_message");
    expect(await code(() => sealApplication({ ...base, postingId, application: { resume: "x".repeat(MAX_MESSAGE_BYTES) } }))).toBe("too_large");
  });
});

describe("openApplication", () => {
  it("returns a reason, never an error, for anything sent to the posting's lookup id", async () => {
    const hiring = await generateKeyPair("storable");
    for (const junk of [null, undefined, "parcel", 7, {}, new Uint8Array(0), new Uint8Array(61), new Uint8Array(62)]) {
      expect(await openApplication({ postingId, hiring, parcel: junk })).toEqual({ ok: false, reason: "malformed" });
    }
    expect(await openApplication({ postingId, hiring, parcel: new Uint8Array(200) })).toEqual({ ok: false, reason: "bad_one_time_key" });
    expect(await openApplication({ postingId, hiring, parcel: new Uint8Array(100000) })).toEqual({ ok: false, reason: "too_large" });
    for (let i = 0; i < 200; i++) {
      const noise = randomBytes(63 + Math.floor(Math.random() * 200));
      if (i % 2 === 0) noise[0] = 0x02 + (i % 4) / 2;
      expect((await openApplication({ postingId, hiring, parcel: noise })).ok).toBe(false);
    }
  });

  it("opens a parcel built by hand from what a posting makes public, so the hostile ones below are real", async () => {
    const hiring = await generateKeyPair("storable");
    const parcel = await parcelByHand(postingId, hiring.publicKey, stored(JSON.stringify(application)));
    const opened = await openApplication({ postingId, hiring, parcel });
    expect(opened.ok && opened.value.application).toEqual(application);
  });

  it("refuses a decompression bomb from anyone at all, inflating the limit and one slice at most", async () => {
    // A stream that inflates every write to the end, as a browser's does, and counts (../test-support/eager_inflate.ts).
    const inflate = eagerInflate();
    vi.stubGlobal("DecompressionStream", inflate.Stream);
    const hiring = await generateKeyPair("storable");
    const bomb = new Uint8Array(deflateRawSync(new Uint8Array(50 * 1024 * 1024)));
    for (const stated of [100, MAX_MESSAGE_BYTES]) {
      const before = inflate.counts.produced;
      const parcel = await parcelByHand(postingId, hiring.publicKey, concatBytes(new Uint8Array([0x01]), u32be(stated), bomb));
      expect(parcel.length).toBeLessThan(52 * 1024);
      expect(await openApplication({ postingId, hiring, parcel })).toEqual({ ok: false, reason: "bad_content" });
      await inflate.idle();
      const produced = inflate.counts.produced - before;
      expect(produced).toBeGreaterThan(stated);
      expect(produced).toBeLessThanOrEqual(stated + SLICE_BYTES * 1032);
    }
  });

  it("refuses an application nested too deep to store, or with a key named __proto__", async () => {
    const hiring = await generateKeyPair("storable");
    const deep = `{"a":${"[".repeat(30000)}${"]".repeat(30000)}}`;
    for (const text of [deep, '{"name":"Sample Applicant","__proto__":{"isAdmin":true}}']) {
      const parcel = await parcelByHand(postingId, hiring.publicKey, stored(text));
      expect(await openApplication({ postingId, hiring, parcel })).toEqual({ ok: false, reason: "bad_content" });
    }
  });

  it("refuses a parcel whose key is valid but whose envelope is from another version", async () => {
    const hiring = await generateKeyPair("storable");
    const sent = await applied(hiring.publicKey);
    const changed = copyBytes(sent.parcel);
    changed[33] = 0x02;
    expect(await openApplication({ postingId, hiring, parcel: changed })).toEqual({ ok: false, reason: "unsupported_version" });
  });

  it("throws for the caller's own mistakes: a bad posting id, or something that isn't a key pair", async () => {
    const hiring = await generateKeyPair("storable");
    const sent = await applied(hiring.publicKey);
    expect(await code(() => openApplication({ postingId: new Uint8Array(0), hiring, parcel: sent.parcel }))).toBe("bad_posting_id");
    expect(await code(() => openApplication({ postingId, hiring: { publicKey: hiring.publicKey } as never, parcel: sent.parcel }))).toBe("bad_key");
  });
});

describe("applicationLookupId", () => {
  it("is the same for every applicant to a posting, and different for another posting", async () => {
    const hiring = await generateKeyPair("storable");
    const first = await applied(hiring.publicKey);
    const second = await applied(hiring.publicKey);
    expect(toHex(first.lookupId)).toBe(toHex(second.lookupId));
    expect(toHex(first.lookupId)).toBe(toHex(applicationLookupId(postingId)));
    expect(toHex(applicationLookupId(utf8("posting-0043")))).not.toBe(toHex(first.lookupId));
    expect(first.lookupId.length).toBe(32);
  });
});

describe("appliedMarker", () => {
  const secret = Uint8Array.from({ length: 32 }, (_, i) => 200 - i);

  it("is the same when the same account applies to the same posting twice", () => {
    expect(toHex(appliedMarker(secret, postingId))).toBe(toHex(appliedMarker(copyBytes(secret), utf8("posting-0042"))));
    expect(appliedMarker(secret, postingId).length).toBe(32);
  });

  it("is different for a different posting", () => {
    const markers = new Set<string>();
    for (let i = 0; i < 500; i++) markers.add(toHex(appliedMarker(secret, utf8(`posting-${i}`))));
    expect(markers.size).toBe(500);
    // Posting ids that differ only in where a byte sits are still different postings.
    expect(toHex(appliedMarker(secret, new Uint8Array([1, 0])))).not.toBe(toHex(appliedMarker(secret, new Uint8Array([1]))));
  });

  it("is different for a different account, so it doesn't say which posting it is for", () => {
    const other = copyBytes(secret);
    other[0] = (other[0] ?? 0) ^ 1;
    expect(toHex(appliedMarker(other, postingId))).not.toBe(toHex(appliedMarker(secret, postingId)));
  });

  it("is not the posting's lookup id, and holds neither the secret nor the posting id", () => {
    const marker = appliedMarker(secret, postingId);
    expect(toHex(marker)).not.toBe(toHex(applicationLookupId(postingId)));
    expect(toHex(marker)).not.toBe(toHex(secret));
    expect(Buffer.from(marker).includes(Buffer.from(postingId))).toBe(false);
  });

  it("refuses a secret that isn't 32 bytes and a posting id out of range", async () => {
    expect(await code(() => appliedMarker(new Uint8Array(31), postingId))).toBe("bad_key");
    expect(await code(() => appliedMarker("secret" as never, postingId))).toBe("bad_key");
    expect(await code(() => appliedMarker(secret, new Uint8Array(0)))).toBe("bad_posting_id");
    expect(await code(() => appliedMarker(secret, new Uint8Array(129)))).toBe("bad_posting_id");
  });
});
