// ---------------------------------------------------------------------------
// Known answers. Every value here was computed once and is now fixed: a
// later change to how a hash, a key or an envelope is built makes one of
// these fail, and the change then needs a new tag or a new version byte
// rather than a quiet edit.
//
// The values were also computed outside this package, from the README's
// description alone, with other implementations (the reference BLAKE3, and
// OpenSSL for P-256, HKDF and AES-GCM), and they agree. The envelopes and
// the parcel below were sealed by that other code, so opening them shows
// the written construction is the one the code follows.
//
// The code that computed them is ../scripts/known_answers.py. Its header
// says how to run it; with --check it derives every value again and looks
// for each one in this file.
//
// The key pairs are test keys: their scalars are the byte runs 1..32,
// 33..64 and 101..132, and the two ends of the range, 1 and n - 1. They
// protect nothing.
// ---------------------------------------------------------------------------

import { describe, expect, it } from "vitest";
import { derivePairKey } from "./agreement";
import { applicationLookupId, appliedMarker, openApplication } from "./application";
import { utf8 } from "./bytes";
import { type FactRecord, encodeRecord } from "./canonical";
import { commitFacts, discloseFacts } from "./disclosure";
import { fromHex, toHex } from "./encoding";
import { open } from "./envelope";
import { importKeyPair } from "./keys";
import { lookupId } from "./lookup";
import { merkleRoot } from "./merkle";
import { TAGS, taggedHash } from "./tags";

const hex = (s: string) => fromHex(s) as Uint8Array<ArrayBuffer>;
const run = (from: number, length: number) => Uint8Array.from({ length }, (_, i) => from + i);
const pairKey = run(0, 32);

async function testKey(publicKey: string, scalarFrom: number) {
  const pair = await importKeyPair({ publicKey: hex(publicKey), scalar: run(scalarFrom, 32) });
  if (!pair.ok) throw new Error("the test key didn't load");
  return pair.value;
}
const PUBLIC_A = "02515c3d6eb9e396b904d3feca7f54fdcd0cc1e997bf375dca515ad0a6c3b4035f";
const PUBLIC_B = "02254ee6d1bad1c74ce2fd28ac529a166af4950a0e3da0bc53d96bf40dce38ebe7";
const PUBLIC_HIRING = "031f140146bfb1b251f84f4ddbe0d4cdcfd77afd984a9520e35794021f8312bb9e";

describe("known answers: the tagged hash", () => {
  it("with no fields", () => {
    expect(toHex(taggedHash(TAGS.LOOKUP))).toBe("525d643313d0af948a501bfa7eeaa519251349ba405cf4d2afa000ad02748661");
  });

  it("with two 32-byte fields", () => {
    expect(toHex(taggedHash(TAGS.MERKLE_NODE, run(0, 32), run(32, 32)))).toBe("f7a9c37d6540d02f3896d788584cfc321e8097f9f8a1a2a61ab7d39087772c93");
  });

  it("with one empty field", () => {
    expect(toHex(taggedHash(TAGS.FACT_LEAF, new Uint8Array(0)))).toBe("295e93984cab90c66c7c2d2311366d13d6be179555763249cd79f304a179d6de");
  });
});

describe("known answers: lookup ids", () => {
  it("for the pair key 00..1f", () => {
    expect(toHex(lookupId(pairKey, { writer: "low", counter: 0 }))).toBe("6146303d8e15860182f920af4e7d2a259544b61a7a9d6b3d81fe75e7ca2711ed");
    expect(toHex(lookupId(pairKey, { writer: "high", counter: 0 }))).toBe("89653e620d485c22223b8bb0546d65e35fc1c7fa33654877f6dd43f22e431e0f");
    expect(toHex(lookupId(pairKey, { writer: "low", counter: 1 }))).toBe("6911b1df66915d2535df06bf0df80767e67d75ead1a5e0b709fd4f394faebe7a");
    expect(toHex(lookupId(pairKey, { writer: "high", counter: 4294967295 }))).toBe("38d12e2c47783ea4dee3aa8e39d1ea5e29f6803da102ed83493fc58451ca88ac");
  });
});

describe("known answers: the pair key", () => {
  it("of two fixed key pairs, from either side, with and without a context", async () => {
    const a = await testKey(PUBLIC_A, 1);
    const b = await testKey(PUBLIC_B, 101);
    const plain = "490e83202b3f399e3f16122601f2fc820eb1dccc1cd8a4747d8eb1aba6d4c006";
    const withContext = "83e07bc7f24cd00da923171de9af45af759efbdec747615d3efb87012120f616";
    const fromA = await derivePairKey(a, b.publicKey, "conversation");
    const fromB = await derivePairKey(b, a.publicKey, "conversation");
    expect(fromA.ok && toHex(fromA.value)).toBe(plain);
    expect(fromB.ok && toHex(fromB.value)).toBe(plain);
    const context = await derivePairKey(b, a.publicKey, "conversation", utf8("posting-7"));
    expect(context.ok && toHex(context.value)).toBe(withContext);
  });
});

describe("known answers: the ends of a private key's range", () => {
  // n is the order of the curve's group. The scalar 1 makes the base point, and n - 1 its mirror image.
  const BASE_POINT = "036b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296";
  const MIRROR_IMAGE = "026b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296";
  const one = hex(`${"00".repeat(31)}01`);
  const orderLessOne = hex("ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632550");

  it("loads the scalar 1 with the base point, and n - 1 with its mirror image", async () => {
    expect((await importKeyPair({ publicKey: hex(BASE_POINT), scalar: one })).ok).toBe(true);
    expect((await importKeyPair({ publicKey: hex(MIRROR_IMAGE), scalar: orderLessOne })).ok).toBe(true);
  });

  it("refuses each of them with the other's point", async () => {
    expect(await importKeyPair({ publicKey: hex(MIRROR_IMAGE), scalar: one })).toEqual({ ok: false, reason: "bad_key_pair" });
    expect(await importKeyPair({ publicKey: hex(BASE_POINT), scalar: orderLessOne })).toEqual({ ok: false, reason: "bad_key_pair" });
  });
});

describe("known answers: the envelope", () => {
  it("opens a stored envelope sealed outside this package", async () => {
    const envelope = hex(
      "01c8c9cacbcccdcecfd0d1d2d3d5d6e74b650276e87a5215d1daa7f88d628423fa1b03d096fe07a1d56fcb8f3ec3b4e8d5dc9022556d6836f9828280e9a57c84315a8adbadb3",
    );
    expect(await open(pairKey, { writer: "low", counter: 7 }, envelope)).toEqual({ ok: true, value: { text: "Sealed outside the app.", n: 3 } });
    expect(await open(pairKey, { writer: "low", counter: 8 }, envelope)).toEqual({ ok: false, reason: "not_authentic" });
    expect(await open(pairKey, { writer: "high", counter: 7 }, envelope)).toEqual({ ok: false, reason: "not_authentic" });
  });

  it("opens a deflated envelope sealed outside this package", async () => {
    const envelope = hex(
      "01dcdddedfe0e1e2e3e4e5e6e7f5cf7b3e069668620501e1158dd08118fe12b494da1a4d8ee607e71594d3a33a7b76e13472957c9c350ff378508449a0ad083d",
    );
    expect(await open(pairKey, { writer: "high", counter: 2 }, envelope)).toEqual({ ok: true, value: { text: "again and again ".repeat(40) } });
  });
});

describe("known answers: the application exchange", () => {
  const postingId = utf8("posting-0001");

  it("the posting's lookup id and an applicant's marker", () => {
    expect(toHex(applicationLookupId(postingId))).toBe("2d9d7c9c60992cef66b6c601944e4d6286e880d2bd539b6cabfa96cf76f59048");
    expect(toHex(appliedMarker(run(64, 32), postingId))).toBe("3c59bc5aec2187ce27d4473c07d3badfae046816d8b807d51ebd715eb81e6c6b");
  });

  it("opens a parcel sealed outside this package, to the same pair key", async () => {
    const hiring = await testKey(PUBLIC_HIRING, 33);
    const parcel = hex(
      "026f164ae27af5f3d2610d3e972fc62a8a3f6897f200bbc67fd014cddd86da5e5c015a5b5c5d5e5f6061626364655866892d5894b60277feba7868cb5b0a66adbb74a4dd6c7156d6e9f2932b3a6dc89fa6e5672937e5f259f14dde35a67e04a31b0196487813ead19628c8acfc237e6b4a6612d6881d3139a366e2",
    );
    const opened = await openApplication({ postingId, hiring, parcel });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.value.application).toEqual({ name: "Sample Applicant", note: "Sealed outside the app." });
    expect(toHex(opened.value.pairKey)).toBe("b736e0fac2ab68f23dce83049e1e242e26f2807d3708bcb1b451b7aae7f5ba08");
    expect(toHex(opened.value.oneTimePublicKey)).toBe("026f164ae27af5f3d2610d3e972fc62a8a3f6897f200bbc67fd014cddd86da5e5c");
  });
});

describe("known answers: records, salts and roots", () => {
  const facts: FactRecord[] = [
    { kind: "job", fields: { title: "Baker", employer: "Sample Bakery", years: 4n } },
    { kind: "licence", fields: { name: "Food handler", current: true } },
    { kind: "school", fields: { name: "Sample College", finished: 2019n } },
  ];
  const seed = run(10, 32);

  it("a record's canonical bytes", () => {
    expect(toHex(encodeRecord(facts[0] as FactRecord))).toBe(
      "01000000036a6f620000000300000008656d706c6f796572010000000d53616d706c652042616b657279000000057469746c65010000000542616b657200000005796561727302000000080000000000000004",
    );
  });

  it("a fact's salt and the root over three facts", () => {
    expect(toHex(discloseFacts(facts, seed, [1]).facts[0]?.salt as Uint8Array)).toBe("b7b47dc078f3a647c7826d4a58f36277b32d39e44ef2954e1912879e2f7fe862");
    expect(toHex(commitFacts(facts, seed).root)).toBe("7e0b7edde52ae4b7e212a2c1fa0c4cbb638250b93b668f3a865241598fed814b");
  });

  it("the Merkle root over five items", () => {
    const items = [0, 1, 2, 3, 4].map((i) => new Uint8Array(32).fill(i));
    expect(toHex(merkleRoot(items))).toBe("2e9ee355ee9c64255afaef4323a520c78bb8c61f3460b0a972cdb68c43e3ec49");
  });
});
