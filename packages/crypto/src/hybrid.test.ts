import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { describe, expect, it } from "vitest";
import { sharedSecret } from "./agreement";
import { concatBytes, copyBytes, u32be, utf8 } from "./bytes";
import { toHex } from "./encoding";
import {
  HYBRID_ALG,
  HYBRID_ANSWER_BYTES,
  HYBRID_OFFER_BYTES,
  KEM_SEED_BYTES,
  MAX_HYBRID_BYTES,
  OFFER_TAG_BYTES,
  type HybridPurpose,
  answerOffer,
  answerOfferDerived,
  answerWith,
  completeOffer,
  hybridOffer,
  hybridOfferBytes,
  newKemSeed,
  offerTag,
  parseAnswer,
  parseOffer,
} from "./hybrid";
import { type KeyPair, exportKeyPair, generateKeyPair } from "./keys";
import { TAGS } from "./tags";

type Side = { pair: KeyPair; kemSeed: Uint8Array; offer: Uint8Array };

async function initiator(): Promise<Side> {
  const pair = await generateKeyPair("storable");
  const kemSeed = newKemSeed();
  return { pair, kemSeed, offer: hybridOffer(pair.publicKey, kemSeed) };
}

async function talk(purpose: HybridPurpose = "conversation", context?: Uint8Array) {
  const a = await initiator();
  const b = await generateKeyPair("storable");
  const answered = await answerOffer({ mine: b, offer: a.offer, purpose, context });
  if (!answered.ok) throw new Error(answered.reason);
  const completed = await completeOffer({ mine: a.pair, kemSeed: a.kemSeed, answer: answered.value.answer, purpose, context });
  if (!completed.ok) throw new Error(completed.reason);
  return { a, b, answer: answered.value.answer, responderKey: answered.value.pairKey, initiatorKey: completed.value };
}

/** The pair key computed by hand from the README, with noble's HKDF instead of WebCrypto's. */
async function byHand(input: {
  purpose: HybridPurpose;
  context: Uint8Array;
  initiator: KeyPair;
  responder: KeyPair;
  kemSeed: Uint8Array;
  ct: Uint8Array;
}) {
  const { publicKey: ek, secretKey } = ml_kem768.keygen(copyBytes(input.kemSeed));
  const kem = ml_kem768.decapsulate(input.ct, secretKey);
  const ecdh = await sharedSecret(input.initiator, input.responder.publicKey);
  if (!ecdh.ok) throw new Error("setup");
  const ikm = concatBytes(Uint8Array.of(1), u32be(32), ecdh.value, Uint8Array.of(2), u32be(32), kem);
  const info = concatBytes(
    Uint8Array.of(1),
    u32be(input.context.length),
    input.context,
    input.initiator.publicKey,
    input.responder.publicKey,
    sha256(ek),
    sha256(input.ct),
  );
  const tag = input.purpose === "conversation" ? TAGS.HYBRID_CONVERSATION_PAIR : TAGS.HYBRID_APPLICATION_PAIR;
  return hkdf(sha256, ikm, utf8(tag), info, 32);
}

describe("the hybrid pair key", () => {
  it("is the same on both sides, 32 bytes, and fresh for every exchange", async () => {
    const first = await talk();
    expect(first.initiatorKey.length).toBe(32);
    expect(toHex(first.initiatorKey)).toBe(toHex(first.responderKey));
    const second = await talk();
    expect(toHex(second.initiatorKey)).not.toBe(toHex(first.initiatorKey));
  });

  it("is the construction the README writes down", async () => {
    const context = utf8("posting-7");
    const run = await talk("application", context);
    const ct = run.answer.subarray(1 + 33);
    const expected = await byHand({ purpose: "application", context, initiator: run.a.pair, responder: run.b, kemSeed: run.a.kemSeed, ct });
    expect(toHex(run.initiatorKey)).toBe(toHex(expected));
  });

  it("lays out the offer and the answer as alg ‖ P-256 ‖ the ML-KEM-768 part", async () => {
    const run = await talk();
    expect(run.a.offer.length).toBe(HYBRID_OFFER_BYTES);
    expect(HYBRID_OFFER_BYTES).toBe(1 + 33 + 1184);
    expect(run.answer.length).toBe(HYBRID_ANSWER_BYTES);
    expect(HYBRID_ANSWER_BYTES).toBe(1 + 33 + 1088);
    expect(run.a.offer[0]).toBe(HYBRID_ALG.P256_ML_KEM_768);
    expect(run.answer[0]).toBe(HYBRID_ALG.P256_ML_KEM_768);
    expect(toHex(run.a.offer.subarray(1, 34))).toBe(toHex(run.a.pair.publicKey));
    expect(toHex(run.answer.subarray(1, 34))).toBe(toHex(run.b.publicKey));
    expect(toHex(run.a.offer.subarray(34))).toBe(toHex(ml_kem768.keygen(copyBytes(run.a.kemSeed)).publicKey));
  });

  it("leaves room for ML-KEM-1024 in every size limit", () => {
    expect(MAX_HYBRID_BYTES).toBe(1 + 33 + 1568);
    expect(hybridOfferBytes(HYBRID_ALG.P256_ML_KEM_1024)).toBe(MAX_HYBRID_BYTES);
    expect(hybridOfferBytes(HYBRID_ALG.P256_ML_KEM_768)).toBe(HYBRID_OFFER_BYTES);
    expect(hybridOfferBytes(3)).toBeNull();
    expect(KEM_SEED_BYTES).toBe(64);
  });

  it("changes with each input of the transcript: purpose, context, either P-256 key, the encapsulation key, the ciphertext", async () => {
    const a = await initiator();
    const b = await generateKeyPair("storable");
    const randomness = new Uint8Array(32).fill(7);
    const base = await answerWith({ mine: b, offer: a.offer, purpose: "conversation" }, randomness);
    if (!base.ok) throw new Error(base.reason);
    const keyOf = async (input: Parameters<typeof completeOffer>[0]) => {
      const done = await completeOffer(input);
      return done.ok ? toHex(done.value) : done.reason;
    };
    const baseInput = { mine: a.pair, kemSeed: a.kemSeed, answer: base.value.answer, purpose: "conversation" as HybridPurpose };
    expect(await keyOf(baseInput)).toBe(toHex(base.value.pairKey));
    const variants: string[] = [
      // Another purpose.
      await keyOf({ ...baseInput, purpose: "application" }),
      // A context.
      await keyOf({ ...baseInput, context: utf8("x") }),
      // Another ML-KEM seed: another encapsulation key in the transcript, another decapsulation.
      await keyOf({ ...baseInput, kemSeed: newKemSeed() }),
    ];
    // The responder's P-256 key swapped for another in the answer.
    const other = await generateKeyPair("session");
    variants.push(await keyOf({ ...baseInput, answer: concatBytes(base.value.answer.subarray(0, 1), other.publicKey, base.value.answer.subarray(34)) }));
    // The ciphertext changed: implicit rejection, so another key.
    const changed = copyBytes(base.value.answer);
    changed[500] = (changed[500] ?? 0) ^ 1;
    variants.push(await keyOf({ ...baseInput, answer: changed }));
    // The initiator's P-256 key: the same answer completed by another P-256 pair with the same seed.
    variants.push(await keyOf({ ...baseInput, mine: await generateKeyPair("storable") }));
    for (const v of variants) {
      expect(v).toMatch(/^[0-9a-f]{64}$/);
      expect(v).not.toBe(toHex(base.value.pairKey));
    }
    expect(new Set(variants).size).toBe(variants.length);

    // On the responder's side, the same randomness to another encapsulation key gives another key.
    const otherOffer = hybridOffer(a.pair.publicKey, newKemSeed());
    const again = await answerWith({ mine: b, offer: otherOffer, purpose: "conversation" }, randomness);
    expect(again.ok && toHex(again.value.pairKey)).not.toBe(toHex(base.value.pairKey));
  });

  it("needs both secrets: the right ECDH with the wrong ML-KEM secret, or the reverse, gives another key", async () => {
    const run = await talk();
    const ct = run.answer.subarray(34);
    const right = await byHand({ purpose: "conversation", context: new Uint8Array(0), initiator: run.a.pair, responder: run.b, kemSeed: run.a.kemSeed, ct });
    expect(toHex(right)).toBe(toHex(run.initiatorKey));
    const wrongKem = await byHand({ purpose: "conversation", context: new Uint8Array(0), initiator: run.a.pair, responder: run.b, kemSeed: newKemSeed(), ct });
    expect(toHex(wrongKem)).not.toBe(toHex(run.initiatorKey));
    const stranger = await generateKeyPair("storable");
    const wrongEcdh = await completeOffer({ mine: stranger, kemSeed: run.a.kemSeed, answer: run.answer, purpose: "conversation" });
    expect(wrongEcdh.ok && toHex(wrongEcdh.value)).not.toBe(toHex(run.initiatorKey));
  });
});

describe("what is refused", () => {
  it("an offer or answer of an unknown algorithm, or the reserved one (ML-KEM-1024)", async () => {
    const run = await talk();
    for (const id of [0, 3, 4, 0x80, 255]) {
      const offer = copyBytes(run.a.offer);
      offer[0] = id;
      expect(parseOffer(offer)).toEqual({ ok: false, reason: "unknown_algorithm" });
      const answer = copyBytes(run.answer);
      answer[0] = id;
      expect(parseAnswer(answer)).toEqual({ ok: false, reason: "unknown_algorithm" });
      expect(await completeOffer({ mine: run.a.pair, kemSeed: run.a.kemSeed, answer, purpose: "conversation" })).toEqual({ ok: false, reason: "unknown_algorithm" });
    }
    const reserved = copyBytes(run.a.offer);
    reserved[0] = 2;
    expect(parseOffer(reserved)).toEqual({ ok: false, reason: "reserved_algorithm" });
    // Even at the length ML-KEM-1024 would have.
    const reservedFull = concatBytes(Uint8Array.of(2), run.a.pair.publicKey, new Uint8Array(1568));
    expect(parseOffer(reservedFull)).toEqual({ ok: false, reason: "reserved_algorithm" });
    expect(await answerOffer({ mine: run.b, offer: reservedFull, purpose: "conversation" })).toEqual({ ok: false, reason: "reserved_algorithm" });
    expect(() => hybridOffer(run.a.pair.publicKey, run.a.kemSeed, 2)).toThrow();
    await expect(completeOffer({ mine: run.a.pair, kemSeed: run.a.kemSeed, answer: run.answer, purpose: "conversation", alg: 2 })).rejects.toThrow();
  });

  it("a downgrade: an offer or answer that is a P-256 key alone, or has its ML-KEM part cut", async () => {
    const run = await talk();
    const p256Only = [run.a.pair.publicKey, concatBytes(Uint8Array.of(1), run.a.pair.publicKey)];
    for (const offer of p256Only) {
      expect((await answerOffer({ mine: run.b, offer, purpose: "conversation" })).ok).toBe(false);
    }
    expect(parseOffer(concatBytes(Uint8Array.of(1), run.a.pair.publicKey))).toEqual({ ok: false, reason: "bad_length" });
    for (const answer of [run.b.publicKey, concatBytes(Uint8Array.of(1), run.b.publicKey)]) {
      expect((await completeOffer({ mine: run.a.pair, kemSeed: run.a.kemSeed, answer, purpose: "conversation" })).ok).toBe(false);
    }
  });

  it("any length other than the algorithm's", async () => {
    const run = await talk();
    for (const cut of [1, 2, 33, 34, 35, HYBRID_OFFER_BYTES - 1]) {
      expect(parseOffer(run.a.offer.subarray(0, cut)), `offer cut to ${cut}`).toEqual({ ok: false, reason: "bad_length" });
    }
    expect(parseOffer(concatBytes(run.a.offer, new Uint8Array(1)))).toEqual({ ok: false, reason: "bad_length" });
    for (const cut of [1, 34, HYBRID_ANSWER_BYTES - 1]) {
      expect(parseAnswer(run.answer.subarray(0, cut)), `answer cut to ${cut}`).toEqual({ ok: false, reason: "bad_length" });
    }
    expect(parseAnswer(concatBytes(run.answer, new Uint8Array(1)))).toEqual({ ok: false, reason: "bad_length" });
    // An offer is not an answer, nor the reverse.
    expect(parseAnswer(run.a.offer)).toEqual({ ok: false, reason: "bad_length" });
    expect(parseOffer(run.answer)).toEqual({ ok: false, reason: "bad_length" });
  });

  it("anything that isn't bytes, or is empty", () => {
    for (const junk of [null, undefined, "01", 1, {}, [1, 2], new Uint8Array(0)]) {
      expect(parseOffer(junk)).toEqual({ ok: false, reason: "malformed" });
      expect(parseAnswer(junk)).toEqual({ ok: false, reason: "malformed" });
    }
  });

  it("a P-256 part that isn't a point, or isn't compressed", async () => {
    const run = await talk();
    const notPoint = copyBytes(run.a.offer);
    notPoint.fill(0xff, 2, 34);
    expect(parseOffer(notPoint)).toEqual({ ok: false, reason: "bad_point" });
    const badPrefix = copyBytes(run.a.offer);
    badPrefix[1] = 0x04;
    expect(parseOffer(badPrefix)).toEqual({ ok: false, reason: "bad_point" });
    const answer = copyBytes(run.answer);
    answer[1] = 0x05;
    expect(parseAnswer(answer)).toEqual({ ok: false, reason: "bad_point" });
  });

  it("an encapsulation key that fails FIPS 203's modulus check", async () => {
    const run = await talk();
    const bad = copyBytes(run.a.offer);
    // The first coefficient set to 0xfff (4095), above q = 3329.
    bad[34] = 0xff;
    bad[35] = (bad[35] ?? 0) | 0x0f;
    expect(parseOffer(bad)).toEqual({ ok: false, reason: "bad_kem_key" });
    expect(await answerOffer({ mine: run.b, offer: bad, purpose: "conversation" })).toEqual({ ok: false, reason: "bad_kem_key" });
  });

  it("an answer that carries the initiator's own P-256 key, or an offer that carries the responder's", async () => {
    const run = await talk();
    const mirrored = concatBytes(Uint8Array.of(1), run.a.pair.publicKey, run.answer.subarray(34));
    expect(await completeOffer({ mine: run.a.pair, kemSeed: run.a.kemSeed, answer: mirrored, purpose: "conversation" })).toEqual({ ok: false, reason: "own_key" });
    expect(await answerOffer({ mine: run.a.pair, offer: run.a.offer, purpose: "conversation" })).toEqual({ ok: false, reason: "own_key" });
  });

  it("a tampered ciphertext is not refused by name: it gives another key, so the first message fails to open", async () => {
    const run = await talk();
    for (const at of [34, 600, HYBRID_ANSWER_BYTES - 1]) {
      const changed = copyBytes(run.answer);
      changed[at] = (changed[at] ?? 0) ^ 0x40;
      const done = await completeOffer({ mine: run.a.pair, kemSeed: run.a.kemSeed, answer: changed, purpose: "conversation" });
      expect(done.ok).toBe(true);
      expect(done.ok && toHex(done.value)).not.toBe(toHex(run.initiatorKey));
    }
  });

  it("throws for the caller's own mistakes: a seed of the wrong length, a context too long, an unknown purpose", async () => {
    const run = await talk();
    expect(() => hybridOffer(run.a.pair.publicKey, new Uint8Array(32))).toThrow();
    expect(() => hybridOffer(new Uint8Array(33), run.a.kemSeed)).toThrow();
    await expect(answerOffer({ mine: run.b, offer: run.a.offer, purpose: "conversation", context: new Uint8Array(129) })).rejects.toThrow();
    await expect(answerOffer({ mine: run.b, offer: run.a.offer, purpose: "other" as never })).rejects.toThrow();
    await expect(completeOffer({ mine: run.a.pair, kemSeed: new Uint8Array(63), answer: run.answer, purpose: "conversation" })).rejects.toThrow();
  });
});

describe("the derived answer", () => {
  it("is the same answer and pair key every time for one saved pair and one offer, and completes to the same key", async () => {
    const a = await initiator();
    const b = await exportKeyPair(await generateKeyPair("storable"));
    const one = await answerOfferDerived({ mine: b, offer: a.offer, purpose: "conversation", context: utf8("ana\u0000ben") });
    const two = await answerOfferDerived({ mine: b, offer: a.offer, purpose: "conversation", context: utf8("ana\u0000ben") });
    if (!one.ok || !two.ok) throw new Error("refused");
    expect(toHex(two.value.answer)).toBe(toHex(one.value.answer));
    expect(toHex(two.value.pairKey)).toBe(toHex(one.value.pairKey));
    const completed = await completeOffer({ mine: a.pair, kemSeed: a.kemSeed, answer: one.value.answer, purpose: "conversation", context: utf8("ana\u0000ben") });
    expect(completed.ok && toHex(completed.value)).toBe(toHex(one.value.pairKey));
  });

  it("uses m = HKDF(scalar, HYBRID_ENCAPS, SHA-256(offer)) as the encapsulation's randomness", async () => {
    const a = await initiator();
    const pair = await generateKeyPair("storable");
    const b = await exportKeyPair(pair);
    const m = hkdf(sha256, b.scalar, utf8(TAGS.HYBRID_ENCAPS), sha256(a.offer), 32);
    const derived = await answerOfferDerived({ mine: b, offer: a.offer, purpose: "application" });
    const given = await answerWith({ mine: pair, offer: a.offer, purpose: "application" }, m);
    expect(derived.ok && given.ok && toHex(derived.value.answer) === toHex(given.value.answer)).toBe(true);
  });

  it("differs for another offer or another responder, and the randomness is not the plain one", async () => {
    const a = await initiator();
    const other = await initiator();
    const b = await exportKeyPair(await generateKeyPair("storable"));
    const c = await exportKeyPair(await generateKeyPair("storable"));
    const ab = await answerOfferDerived({ mine: b, offer: a.offer, purpose: "conversation" });
    const ob = await answerOfferDerived({ mine: b, offer: other.offer, purpose: "conversation" });
    const ac = await answerOfferDerived({ mine: c, offer: a.offer, purpose: "conversation" });
    if (!ab.ok || !ob.ok || !ac.ok) throw new Error("refused");
    const cts = [ab, ob, ac].map((x) => toHex(x.value.answer.subarray(34)));
    expect(new Set(cts).size).toBe(3);
  });

  it("refuses what answerOffer refuses, and throws for a saved pair that is not one", async () => {
    const a = await initiator();
    const b = await exportKeyPair(await generateKeyPair("storable"));
    expect(await answerOfferDerived({ mine: b, offer: a.offer.subarray(0, 34), purpose: "conversation" })).toEqual({ ok: false, reason: "bad_length" });
    expect(await answerOfferDerived({ mine: b, offer: "offer", purpose: "conversation" })).toEqual({ ok: false, reason: "malformed" });
    const own = hybridOffer(b.publicKey, newKemSeed());
    expect(await answerOfferDerived({ mine: b, offer: own, purpose: "conversation" })).toEqual({ ok: false, reason: "own_key" });
    await expect(answerOfferDerived({ mine: { publicKey: b.publicKey, scalar: b.scalar.subarray(0, 31) }, offer: a.offer, purpose: "conversation" })).rejects.toThrow();
    const wrong = { publicKey: a.pair.publicKey, scalar: b.scalar };
    await expect(answerOfferDerived({ mine: wrong, offer: a.offer, purpose: "conversation" })).rejects.toThrow();
  });
});

describe("the offer tag", () => {
  it("is the first 16 bytes of SHA-256 of the offer, and differs between offers", async () => {
    const a = await initiator();
    const b = await initiator();
    expect(OFFER_TAG_BYTES).toBe(16);
    expect(toHex(offerTag(a.offer))).toBe(toHex(sha256(a.offer).slice(0, 16)));
    expect(toHex(offerTag(a.offer))).not.toBe(toHex(offerTag(b.offer)));
    expect(() => offerTag(new Uint8Array(0))).toThrow();
  });
});
