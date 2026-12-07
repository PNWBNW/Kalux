import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { describe, expect, it } from "vitest";
import { MARKER_SECRET_BYTES, appliedMarker, openApplication, sealApplication } from "./application";
import { concatBytes, copyBytes, randomBytes, u32be, utf8 } from "./bytes";
import { toHex } from "./encoding";
import { ENVELOPE_VERSION } from "./envelope";
import { CryptoError } from "./errors";
import { HYBRID_ALG, HYBRID_ANSWER_BYTES, hybridOffer, newKemSeed } from "./hybrid";
import { type KeyPair, generateKeyPair } from "./keys";
import {
  ADDRESS_TEXT_BYTES,
  type HeldResponseKey,
  MAX_OPPORTUNITY_ID_BYTES,
  MAX_RESPONSE_OVERHEAD,
  RESPONSE_OVERHEAD,
  openResponse,
  opportunityLookupId,
  respondedMarker,
  sealResponse,
} from "./opportunity";
import { compressPoint, decompressPoint } from "./point";
import { TAGS, taggedHash } from "./tags";

// Two posters' accounts. Only their shape matters here; the checksum is the chain package's.
const POSTER = `aleo1${"q".repeat(58)}`;
const OTHER_POSTER = `aleo1${"p".repeat(58)}`;
const id = (n: number) => Uint8Array.from({ length: 31 }, (_, i) => (i === 30 ? n : i === 0 ? 7 : 0));
const response = { name: "sample-works", note: "We can take the framing work in March." };

const code = async (run: () => unknown) => {
  try {
    await run();
  } catch (e) {
    return e instanceof CryptoError ? e.code : `not a CryptoError: ${String(e)}`;
  }
  return "no error";
};

/** An opportunity's response key: its P-256 pair, its ML-KEM seed and the offer the opportunity publishes. */
type Made = { readonly key: HeldResponseKey; readonly offer: Uint8Array };
async function made(opportunityId: Uint8Array): Promise<Made> {
  const pair = await generateKeyPair("storable");
  const kemSeed = newKemSeed();
  return { key: { opportunityId, pair, kemSeed }, offer: hybridOffer(pair.publicKey, kemSeed) };
}
async function sealed(to: Made, poster = POSTER, body: Record<string, unknown> = response) {
  const r = await sealResponse({ poster, opportunityId: to.key.opportunityId, responseKey: to.offer, response: body });
  if (!r.ok) throw new Error(r.reason);
  return r.value;
}

/**
 * A response built by hand from the written construction, by someone who holds only what an
 * opportunity makes public (its poster, its id and its response key), with @noble's HKDF and
 * WebCrypto, not this package's own functions.
 */
async function parcelByHand(poster: string, opportunityId: Uint8Array, offer: Uint8Array, packed: Uint8Array): Promise<Uint8Array> {
  const curve = { name: "ECDH", namedCurve: "P-256" } as const;
  const mine = await crypto.subtle.generateKey(curve, true, ["deriveBits"]);
  const oneTime = compressPoint(new Uint8Array(await crypto.subtle.exportKey("raw", mine.publicKey)));
  const theirPublic = offer.subarray(1, 34);
  const ek = offer.subarray(34);
  const point = decompressPoint(theirPublic);
  if (!oneTime.ok || !point.ok) throw new Error("not a point");
  const theirs = await crypto.subtle.importKey("raw", point.value, curve, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, mine.privateKey, 256));
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(ek);
  const context = concatBytes(utf8(poster), opportunityId);
  const ikm = concatBytes(new Uint8Array([1]), u32be(32), shared, new Uint8Array([2]), u32be(32), sharedSecret);
  const info = concatBytes(new Uint8Array([1]), u32be(context.length), context, theirPublic, oneTime.value, sha256(ek), sha256(cipherText));
  const pair = hkdf(sha256, ikm, utf8(TAGS.HYBRID_OPPORTUNITY_PAIR), info, 32);
  const aesBytes = copyBytes(hkdf(sha256, pair, utf8(TAGS.OPPORTUNITY_KEY), new Uint8Array(0), 32));
  const aes = await crypto.subtle.importKey("raw", aesBytes, "AES-GCM", false, ["encrypt"]);
  const nonce = randomBytes(12);
  const aad = concatBytes(utf8(TAGS.ENVELOPE_AAD), new Uint8Array([0x00, ENVELOPE_VERSION]), taggedHash(TAGS.OPPORTUNITY_LOOKUP, utf8(poster)));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: aad }, aes, copyBytes(packed)));
  return concatBytes(new Uint8Array([1]), oneTime.value, cipherText, new Uint8Array([ENVELOPE_VERSION]), nonce, body);
}
const stored = (text: string) => concatBytes(new Uint8Array([0x00]), utf8(text));

describe("sealing and opening a response", () => {
  it("opens with the opportunity's key, and both sides hold the same pair key", async () => {
    const to = await made(id(1));
    const s = await sealed(to);
    expect(toHex(s.lookupId)).toBe(toHex(opportunityLookupId(POSTER)));
    const opened = await openResponse({ poster: POSTER, keys: [to.key], parcel: s.parcel });
    if (!opened.ok) throw new Error(opened.reason);
    expect(opened.value.response).toEqual(response);
    expect(opened.value.keyIndex).toBe(0);
    expect(toHex(opened.value.opportunityId)).toBe(toHex(id(1)));
    expect(toHex(opened.value.pairKey)).toBe(toHex(s.pairKey));
    expect(toHex(opened.value.oneTimePublicKey)).toBe(toHex(s.oneTimePublicKey));
    expect(s.parcel.length).toBeGreaterThan(RESPONSE_OVERHEAD);
  });

  it("finds the key that opens it among ten, and says which opportunity it answers", async () => {
    const ten = await Promise.all(Array.from({ length: 10 }, (_, i) => made(id(i + 1))));
    for (const which of [0, 6, 9]) {
      const opened = await openResponse({ poster: POSTER, keys: ten.map((t) => t.key), parcel: (await sealed(ten[which] as Made)).parcel });
      expect(opened.ok && opened.value.keyIndex).toBe(which);
      expect(opened.ok && toHex(opened.value.opportunityId)).toBe(toHex(id(which + 1)));
    }
  });

  it("opens a response sealed to a key that was later replaced, while the old key is held beside the new one", async () => {
    const old = await made(id(3));
    const replaced = await made(id(3));
    const parcel = (await sealed(old)).parcel;
    const opened = await openResponse({ poster: POSTER, keys: [replaced.key, old.key], parcel });
    expect(opened.ok && opened.value.keyIndex).toBe(1);
    expect(await openResponse({ poster: POSTER, keys: [replaced.key], parcel })).toEqual({ ok: false, reason: "not_authentic" });
  });

  it("does not open with another opportunity's key, nor with the right key held under another id", async () => {
    const to = await made(id(1));
    const parcel = (await sealed(to)).parcel;
    const other = await made(id(2));
    expect(await openResponse({ poster: POSTER, keys: [other.key], parcel })).toEqual({ ok: false, reason: "not_authentic" });
    const misfiled = { ...to.key, opportunityId: id(2) };
    expect(await openResponse({ poster: POSTER, keys: [misfiled], parcel })).toEqual({ ok: false, reason: "not_authentic" });
  });

  it("does not open as a response to another poster's opportunity with the same id and key", async () => {
    const to = await made(id(1));
    const parcel = (await sealed(to, OTHER_POSTER)).parcel;
    expect(await openResponse({ poster: POSTER, keys: [to.key], parcel })).toEqual({ ok: false, reason: "not_authentic" });
    expect((await openResponse({ poster: OTHER_POSTER, keys: [to.key], parcel })).ok).toBe(true);
  });

  it("opens a parcel built by hand from the written construction", async () => {
    const to = await made(id(4));
    const parcel = await parcelByHand(POSTER, id(4), to.offer, stored(JSON.stringify(response)));
    const opened = await openResponse({ poster: POSTER, keys: [to.key], parcel });
    expect(opened.ok && opened.value.response).toEqual(response);
  });

  it("refuses a changed answer, a changed envelope and a cut parcel", async () => {
    const to = await made(id(1));
    const parcel = (await sealed(to)).parcel;
    // A changed ciphertext: ML-KEM gives another shared secret, and the envelope does not open.
    for (const at of [40, 500, HYBRID_ANSWER_BYTES - 1, HYBRID_ANSWER_BYTES + 20, parcel.length - 1]) {
      const changed = Uint8Array.from(parcel);
      changed[at] = (changed[at] as number) ^ 0x01;
      expect((await openResponse({ poster: POSTER, keys: [to.key], parcel: changed })).ok, `byte ${at}`).toBe(false);
    }
    expect(await openResponse({ poster: POSTER, keys: [to.key], parcel: parcel.subarray(0, RESPONSE_OVERHEAD) })).toEqual({ ok: false, reason: "malformed" });
  });

  it("refuses an answer of another algorithm, and one whose P-256 key is not a point", async () => {
    const to = await made(id(1));
    const parcel = Uint8Array.from((await sealed(to)).parcel);
    const otherAlg = Uint8Array.from(parcel);
    otherAlg[0] = 9;
    expect(await openResponse({ poster: POSTER, keys: [to.key], parcel: otherAlg })).toEqual({ ok: false, reason: "unknown_algorithm" });
    const reserved = Uint8Array.from(parcel);
    reserved[0] = HYBRID_ALG.P256_ML_KEM_1024;
    expect((await openResponse({ poster: POSTER, keys: [to.key], parcel: reserved })).ok).toBe(false);
    const notAPoint = Uint8Array.from(parcel);
    notAPoint[1] = 0x04;
    expect(await openResponse({ poster: POSTER, keys: [to.key], parcel: notAPoint })).toEqual({ ok: false, reason: "bad_one_time_key" });
  });

  it("refuses what is not a parcel, and a parcel past the largest one can be, without throwing", async () => {
    const to = await made(id(1));
    for (const junk of [undefined, null, "text", 12, [1, 2, 3], new Uint8Array(0), randomBytes(200)]) {
      expect(await openResponse({ poster: POSTER, keys: [to.key], parcel: junk })).toEqual({ ok: false, reason: "malformed" });
    }
    expect(await openResponse({ poster: POSTER, keys: [to.key], parcel: new Uint8Array(MAX_RESPONSE_OVERHEAD + 65_566 + 1) })).toEqual({ ok: false, reason: "too_large" });
  });

  it("says no_key when it is given no key to try", async () => {
    const to = await made(id(1));
    expect(await openResponse({ poster: POSTER, keys: [], parcel: (await sealed(to)).parcel })).toEqual({ ok: false, reason: "no_key" });
  });

  it("refuses to seal to a key that is not an accepted hybrid offer: a P-256 key alone, an ML-KEM-1024 offer, junk", async () => {
    const to = await made(id(1));
    const p256Only = to.offer.subarray(1, 34);
    const kem1024 = concatBytes(new Uint8Array([HYBRID_ALG.P256_ML_KEM_1024]), to.offer.subarray(1, 34), randomBytes(1568));
    for (const responseKey of [p256Only, kem1024, to.offer.subarray(0, to.offer.length - 1), randomBytes(1218), "key", null]) {
      expect(await sealResponse({ poster: POSTER, opportunityId: id(1), responseKey, response })).toEqual({ ok: false, reason: "bad_response_key" });
    }
  });

  it("throws for the caller's own mistakes: a poster that is not an address's text, an id of no bytes or too many, a bad key pair", async () => {
    const to = await made(id(1));
    const parcel = (await sealed(to)).parcel;
    const badPosters = ["", POSTER.toUpperCase(), POSTER.slice(0, -1), `${POSTER}q`, `aleo1${"b".repeat(58)}`, `aleo2${"q".repeat(58)}`, 7];
    for (const poster of badPosters) {
      expect(await code(() => sealResponse({ poster: poster as string, opportunityId: id(1), responseKey: to.offer, response })), String(poster)).toBe("bad_opportunity");
      expect(await code(() => openResponse({ poster: poster as string, keys: [to.key], parcel }))).toBe("bad_opportunity");
      expect(await code(() => opportunityLookupId(poster as string))).toBe("bad_opportunity");
    }
    for (const bad of [new Uint8Array(0), new Uint8Array(MAX_OPPORTUNITY_ID_BYTES + 1), "id"]) {
      expect(await code(() => sealResponse({ poster: POSTER, opportunityId: bad as Uint8Array, responseKey: to.offer, response }))).toBe("bad_opportunity");
      expect(await code(() => openResponse({ poster: POSTER, keys: [{ ...to.key, opportunityId: bad as Uint8Array }], parcel }))).toBe("bad_opportunity");
    }
    expect(await code(() => openResponse({ poster: POSTER, keys: [{ ...to.key, pair: {} as KeyPair }], parcel }))).toBe("bad_key");
    expect(await code(() => openResponse({ poster: POSTER, keys: [{ ...to.key, kemSeed: new Uint8Array(3) }], parcel }))).toBe("bad_key");
    // Every key is checked before any is tried, so a bad seed after the key that opens is still refused.
    expect(await code(() => openResponse({ poster: POSTER, keys: [to.key, { ...to.key, opportunityId: id(3), kemSeed: new Uint8Array(3) }], parcel }))).toBe("bad_key");
    expect(await code(() => openResponse({ poster: POSTER, keys: [to.key, { ...to.key, opportunityId: id(3), kemSeed: "seed" as never }], parcel }))).toBe("bad_key");
    expect(await code(() => openResponse({ poster: POSTER, keys: "keys" as never, parcel }))).toBe("bad_key");
  });

  it("an id of 64 bytes and an address of 63 fit the hybrid key's context", async () => {
    expect(ADDRESS_TEXT_BYTES).toBe(63);
    const to = await made(new Uint8Array(MAX_OPPORTUNITY_ID_BYTES).fill(5));
    const opened = await openResponse({ poster: POSTER, keys: [to.key], parcel: (await sealed(to)).parcel });
    expect(opened.ok).toBe(true);
  });
});

describe("a response and an application stay apart", () => {
  it("an application parcel sealed to the same key does not open as a response", async () => {
    const to = await made(id(1));
    const application = await sealApplication({ postingId: id(1), hiringKey: to.offer, application: response });
    if (!application.ok) throw new Error(application.reason);
    expect(await openResponse({ poster: POSTER, keys: [to.key], parcel: application.value.parcel })).toEqual({ ok: false, reason: "not_authentic" });
  });

  it("a response does not open as an application to a posting with the same key and id", async () => {
    const to = await made(id(1));
    const parcel = (await sealed(to)).parcel;
    const opened = await openApplication({ postingId: id(1), hiring: to.key.pair, kemSeed: to.key.kemSeed, parcel });
    expect(opened).toEqual({ ok: false, reason: "not_authentic" });
  });

  it("the lookup ids and markers differ from an application's", () => {
    const secret = new Uint8Array(MARKER_SECRET_BYTES).fill(4);
    expect(toHex(respondedMarker(secret, POSTER, id(1)))).not.toBe(toHex(appliedMarker(secret, id(1))));
    expect(toHex(opportunityLookupId(POSTER))).not.toBe(toHex(taggedHash(TAGS.APPLICATION_LOOKUP, utf8(POSTER))));
  });
});

describe("the lookup id", () => {
  it("is the tagged hash of the poster's address text, the same for every opportunity of one poster", async () => {
    expect(toHex(opportunityLookupId(POSTER))).toBe(toHex(taggedHash(TAGS.OPPORTUNITY_LOOKUP, utf8(POSTER))));
    const a = await sealed(await made(id(1)));
    const b = await sealed(await made(id(2)));
    expect(toHex(a.lookupId)).toBe(toHex(b.lookupId));
  });

  it("differs for two posters, whatever ids they use", () => {
    expect(toHex(opportunityLookupId(POSTER))).not.toBe(toHex(opportunityLookupId(OTHER_POSTER)));
  });
});

describe("the responded marker", () => {
  const secret = new Uint8Array(MARKER_SECRET_BYTES).fill(9);

  it("is the same for one account and opportunity, and is the written construction", () => {
    expect(toHex(respondedMarker(secret, POSTER, id(1)))).toBe(toHex(respondedMarker(Uint8Array.from(secret), POSTER, id(1))));
    expect(toHex(respondedMarker(secret, POSTER, id(1)))).toBe(toHex(taggedHash(TAGS.RESPONDED_MARKER, secret, utf8(POSTER), id(1))));
  });

  it("differs across accounts (their secrets), across opportunities, and for two posters' opportunities with the same id", () => {
    const base = toHex(respondedMarker(secret, POSTER, id(1)));
    expect(toHex(respondedMarker(new Uint8Array(MARKER_SECRET_BYTES).fill(8), POSTER, id(1)))).not.toBe(base);
    expect(toHex(respondedMarker(secret, POSTER, id(2)))).not.toBe(base);
    expect(toHex(respondedMarker(secret, OTHER_POSTER, id(1)))).not.toBe(base);
  });

  it("refuses a secret of the wrong length, a bad poster and a bad id", async () => {
    expect(await code(() => respondedMarker(new Uint8Array(31), POSTER, id(1)))).toBe("bad_key");
    expect(await code(() => respondedMarker(secret, "aleo1", id(1)))).toBe("bad_opportunity");
    expect(await code(() => respondedMarker(secret, POSTER, new Uint8Array(0)))).toBe("bad_opportunity");
  });
});
