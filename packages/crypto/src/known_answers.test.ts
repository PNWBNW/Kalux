// ---------------------------------------------------------------------------
// Known answers. Every value here was computed once and is now fixed: a
// later change to how a hash, a key or an envelope is built makes one of
// these fail, and the change then needs a new tag or a new version byte
// rather than a quiet edit.
//
// The values were also computed outside this package, from the README's
// description alone, with other implementations (the reference BLAKE3, and
// OpenSSL for P-256, HKDF and AES-GCM, kyber-py for ML-KEM-768), and they agree. The envelopes and
// the parcels below were sealed by that other code, so opening them shows
// the written construction is the one the code follows.
//
// The code that computed them is ../scripts/known_answers.py. Its header
// says how to run it; with --check it derives every value again and looks
// for each one in this file.
//
// The key pairs are test keys: their ML-KEM seeds are the byte runs
// 120..183 and 190..253, and their scalars are the byte runs 1..32,
// 33..64 and 101..132, and the two ends of the range, 1 and n - 1. They
// protect nothing.
// ---------------------------------------------------------------------------

import { sha256 } from "@noble/hashes/sha2.js";
import { describe, expect, it } from "vitest";
import { derivePairKey } from "./agreement";
import { applicationLookupId, appliedMarker, openApplication } from "./application";
import { utf8 } from "./bytes";
import { type FactRecord, encodeRecord } from "./canonical";
import { commitFacts, discloseFacts } from "./disclosure";
import { fromHex, toHex } from "./encoding";
import { open } from "./envelope";
import { answerOfferDerived, answerWith, completeOffer, hybridOffer, offerTag } from "./hybrid";
import { importKeyPair } from "./keys";
import { lookupId } from "./lookup";
import { merkleRoot } from "./merkle";
import { openResponse, opportunityLookupId, respondedMarker } from "./opportunity";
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

  it("opens a hybrid parcel sealed outside this package, to the same pair key", async () => {
    const hiring = await testKey(PUBLIC_HIRING, 33);
    const kemSeed = run(190, 64);
    expect(toHex(sha256(hybridOffer(hiring.publicKey, kemSeed)))).toBe("127b8127beee92cb0f41f6a71d1a74e0f5e992da7f6e37bf1fbd6f29e70c2c69");
    const parcel = hex(
      `
      01026f164ae27af5f3d2610d3e972fc62a8a3f6897f200bbc67fd014cddd86da5e5caffa9c1228496df77044f59f665f308816a4ec3469e03715944e
      4bf095331e6ca7b3e33979cc0a0649555db4a78ef75a4ae166c77e2d4353df937c315bba69d65ac728ada4f5ea3262b9b11c4cec8b349fa9ee75fcda
      1cae14843f167cb41b58c665ee9faff2287d7e527417148ed5eebddb5f7ed05654b53370108ef9dc2f6116bef5627f1fcfc326b963efa36b8b23cfe5
      af9607c2eea6d9fe311e59e92a52a0f99bdca943f19d16a6cbb0287ecddb784f580d6a7400f7bee4cd8e397a314dcd957d8bc2490263c1fa71704fcb
      c61f01d7cb5f4ea1fa088e3515c346e634f51bbea5ab9d9d1b745264e922b84fb31ff4e5fd3dccebd483f7f7d424c803eabed96d3dffadf4703000a3
      345fffd6f04048b4f41f079473d9619f95435b12497fd7c1a91a1c79e96d46fa8296806271e005d2b782868e1521e800f7caaa714d2ef45679207a25
      0e4b879d65df60404aee5fbc853ded5165b542405f1a8e722a6f0b4f50cd17597ba16ad95fe99041c80db3869275b659d4c85d90de98c8048270c66d
      2e4ef7f723a107ebe870f5cbdb754964ed0ba72a119257b97edd2460d92e7c405ef25d9a98204801d046626f4d6d5f995425cc4860429b13d28d213b
      ce660e42c60cad0079ac741339e566c446c485080e9492a0716bf8e319954cb77a0f90cd9b917e8150939dfe769ae931ba184005498bff273e7383a5
      b8bb96f0e04de340776790097cc684b7f06ea7d5a1c8b44fd7253507e8fb548ca45f2623ee748a3b230b5eb0b8de0be3a7a8f561988e780ae7f12710
      6c7481d0033e2200e0338e151a46d0b62b47f0844deb4e13580d7f169d91302d9950d65362a595263ba47f0dcb384f2ef3094b6159b4870b14445eaa
      8b33ad0abc579e4748bc649b60767b23abab8a52ac4558d2c4d5d3ff2e30178a4c44fa877f9cc901251b12a0143218127e5da04ac2d416597757eeae
      d079c0d1d57a441b18441fb0020c45bd3239915bb06aaeaf69297a022047f7ef8bf80b81431fcdf9775095dacfb6da328a3151244772869b15860b10
      c1264040f9d1a5fbe73f37fb74f698a073f62335b058c78662d39f35531c94a5ffcaabac07290eb0195cda1d17a310f5909566a0e864b65fd73a729c
      c7772259b12a9b496f233df74696dd2ffa4d2e6b19727f7d7c51decd6bf370e7ca041946685047a36f975761458ccb897b942bab73205eb87d8cf1c4
      82821fa5f7c9a8728a5b9960ff1a88deb1dbec34b74498a3b9f0845905b343ea293e20e0b584b3d35c6042756ffba7d47119a07b5396e347827e817c
      7900a908bd050aec29cff9d95fc19a75e9c856e5666c63a7baf1c31ffa69cfb7e9c955417e7e02e13d766d92a3a3af1c89a1dcc71fb45d831432719e
      f1475f3e95e411e630484794575dfe7946bdd2efd1c6485ab88eb4691e86794929d36a0b1c80066bafaf2c25eb23e00ed29e76d65ceac394a185a1ec
      1669a19aed32c9b39a2d28dd19ee63b5241c83ba2e61583ed49963d2a4d9b83d8fb39b9a187f080d965b015a5b5c5d5e5f60616263646596be14f21e
      ea07d4867838b3fcb51a20ed63d87d31f51fd17c5110f6210876e05c5829d93887a5df028b883f109d353ed8543dfdeecb7f177076c8a6ed8de028e9
      9c6aa0d62b8090264f6567a9
      `.replace(/\s/g, ""),
    );
    const opened = await openApplication({ postingId, hiring, kemSeed, parcel });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.value.application).toEqual({ name: "Sample Applicant", note: "Sealed outside the app." });
    expect(toHex(opened.value.pairKey)).toBe("beb4013a1f3ea91a49335e4e347f878381c30eeb3b47a92f302c47b671b35f2a");
    expect(toHex(opened.value.oneTimePublicKey)).toBe("026f164ae27af5f3d2610d3e972fc62a8a3f6897f200bbc67fd014cddd86da5e5c");
    // The same parcel under the old construction's posting id, or with another ML-KEM seed, does not open.
    expect((await openApplication({ postingId: utf8("posting-0002"), hiring, kemSeed, parcel })).ok).toBe(false);
    expect((await openApplication({ postingId, hiring, kemSeed: run(191, 64), parcel })).ok).toBe(false);
  });
});

describe("known answers: responding to an opportunity", () => {
  // An address's text in shape only: aleo1, then the bech32 alphabet twice, cut to 58 characters.
  const poster = `aleo1${"qpzry9x8gf2tvdw0s3jn54khce6mua7l".repeat(2).slice(0, 58)}`;
  const opportunityId = run(1, 31);

  it("the poster's lookup id and a responder's marker", () => {
    expect(toHex(opportunityLookupId(poster))).toBe("fbb0a9188a8b062b678ca6b30878ae5927bb470f3e8276a9c6f31eec21e7064b");
    expect(toHex(respondedMarker(run(64, 32), poster, opportunityId))).toBe("68ffa8ac8c3f54a5e22ece7a2e2d52ea7900c291dda3960a136e3a2076f9a725");
  });

  it("opens a response sealed outside this package, to the same pair key, and only under its poster and id", async () => {
    // The hiring key's pair and seed stand in for the opportunity's response key.
    const pair = await testKey(PUBLIC_HIRING, 33);
    const kemSeed = run(190, 64);
    const parcel = hex(
      `
      01026f164ae27af5f3d2610d3e972fc62a8a3f6897f200bbc67fd014cddd86da5e5c1dde2a250323b83bb4fe5178cfdc4c23973a09363c8cb2fc6952
      080113bc12753ba0a0eda55ac29d23b3123b562f0064320c1e5943f6d80a0447562d9d8f074cea1bb535a095b3ae24987a1f7d57a66e1cfe8c70bae6
      2799c1b46b457f7247ba97305fda9e1d789b816ed67a985987379c0a5cc4934a3cc87130b2ed20ece16ad2dc03ad66361cca7a39e54d3fd338932c78
      da32df177064ae3f96a640daa25f8138808af785aeb20bae9ab3614e5b01c53a864bb841762c9bff996e83ecbf6854ce2a773025d151a376cba03c9b
      6eda9002b8bd95c90e86ac805e9f8bd843a9eddbed2b2dfec1f526c316dbbdfd8458d07093b822e9e066c76e0c5c7457a595ac927d04ab1a45185164
      52428cc76dc34ba4beb0f70298f2e69d1c7b6ac8ed8cd36544baf9409e6052724e0279a72069805818b4c509936821bbdbca4ff7115278cc2790ebef
      349c1f0f9473f6b3a4ad7af10a5164b241b2d9cd88ad99766890f4ddb601a43bbe09e9baba74784c8a344f38220a3cb8cef6384bcd56c91b2a779485
      77b84beb8021dd7832f79105479c0743bee187a46b336d9a0f9bc4a1ae65146a443c69fd4c89e63ff89be7dc132b8851605436d4673ac3c379dfabee
      faad275bb76940bdf4c739756fc8ee7159bf9058b2547490a53f44b003aa79c16c8db3c74344b0d0d623679e50c9cf0e5748673cbab68f556ed7ee45
      7b073a9a74386fd238a6a67e8a8ce9c5e2d2a153d5d3da3a802d0a73fb6341180d425411dedc124c6651f88609266e72b5c18fa0ea4a4a283d1653a1
      69ea5942e7cb2143b6e8698f44057006dd3bd6ec0e5a6b0dd4c33647f10817bf19301b84deaa7ae9b62e968166b2792631602c524bc29015fe83fae6
      c1ffcb9273530d8ff0634831e7ee68d0c9673880ce17f1080ff91ed9d30c01636d7d7481e2ffa6e0e9b429a815a181b9b40c715e65a60df98a717ba0
      5cac210937b991c3bba4aff537fe05bfc93ed1bffc5595b866ade39471127e1c83198d219ec928e324282481c01b575edc749a4f2799d3b7968b56c3
      fe602dcd49af9fdbb85b61d192565843b78813f560c95c65f06ebac4a3ee689ce3be38688c1b7f91344f9523188445b893586848abed38164a6555ea
      7bc0bb51ed4d4b86955deecc1496c16de84fcca29911e1b0002178d1012873c59e22f5ed7354cc5846abfeab82b821a47e2be0ea09c574f2778e7f48
      994a380912244b94e548312a0b95b24b061a6a3cdaaba37e64bb42ee0e68ef37c2a3f24583d12b2ad3a7d8af30a32e6dbddcce6fb145669823e68b42
      fbc007ac8dd5787e3eca32c19136360436d6a79fa4b919ccdc9afb0ab6f379158f81ada8da015cf4a3d806cced2a936eb94e6dadd0be86fe89fc3564
      eaa466caff8fcdce04ad52a198f581b8fc38763d4563c195897e00eb0992678a77f8a7888dfc57bc37bf808ce8c38f4ba6d9b7213244422fcda3ff1a
      fa39b746557d249dcd73823a6c5d3eeed4242dabc1835017777773b0753f6636561b5f62c352566e233c016465666768696a6b6c6d6e6f6b597f6d98
      f771d82c581e3074ba9f7159fdb0f5ccb89de88733381ec20cbb2f83e280ac57e76c8bb5055b0757de62c5a00ee059c8de4ca8adcec256ecbb5cd998
      0b3e5811c1ff0c82
      `.replace(/\s/g, ""),
    );
    const key = { opportunityId, pair, kemSeed };
    const opened = await openResponse({ poster, keys: [key], parcel });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.value.response).toEqual({ name: "sample-works", note: "Sealed outside the app." });
    expect(toHex(opened.value.pairKey)).toBe("e63559fd413df08a2f5daa40106177e9fd218e8be0605e7e081bf201a661a4aa");
    expect(toHex(opened.value.oneTimePublicKey)).toBe("026f164ae27af5f3d2610d3e972fc62a8a3f6897f200bbc67fd014cddd86da5e5c");
    // Another id, another poster, or the posting's application exchange with the same keys: it does not open.
    expect((await openResponse({ poster, keys: [{ ...key, opportunityId: run(2, 31) }], parcel })).ok).toBe(false);
    expect((await openResponse({ poster: `aleo1${"q".repeat(58)}`, keys: [key], parcel })).ok).toBe(false);
    expect((await openApplication({ postingId: opportunityId, hiring: pair, kemSeed, parcel })).ok).toBe(false);
  });
});

describe("known answers: the hybrid pair key", () => {
  it("agrees with ML-KEM-768 and P-256 computed outside this package, from fixed seeds", async () => {
    const a = await testKey(PUBLIC_A, 1);
    const b = await testKey(PUBLIC_B, 101);
    const kemSeed = run(120, 64);
    const offer = hybridOffer(a.publicKey, kemSeed);
    expect(toHex(sha256(offer))).toBe("1efb302ae8059334a49bffab3b6caaf60373035c0974d3c27c229bbdc92ee197");
    const answered = await answerWith({ mine: b, offer, purpose: "conversation" }, run(60, 32));
    if (!answered.ok) throw new Error(answered.reason);
    expect(toHex(sha256(answered.value.answer))).toBe("d1c8a2cec10c4dd82599aeccd8d28fc860b45840d1c7a661d962714faa0b4817");
    expect(toHex(answered.value.pairKey)).toBe("636cde84dfda2e869b8c36403a5421f0e5b5d8808766c40f619e27b841cb7c4b");
    const completed = await completeOffer({ mine: a, kemSeed, answer: answered.value.answer, purpose: "conversation" });
    expect(completed.ok && toHex(completed.value)).toBe("636cde84dfda2e869b8c36403a5421f0e5b5d8808766c40f619e27b841cb7c4b");
  });
});

describe("known answers: the derived encapsulation", () => {
  it("makes the randomness, the answer and the pair key computed outside this package, and makes them again", async () => {
    const a = await testKey(PUBLIC_A, 1);
    const kemSeed = run(120, 64);
    const offer = hybridOffer(a.publicKey, kemSeed);
    expect(toHex(offerTag(offer))).toBe("1efb302ae8059334a49bffab3b6caaf6");
    const savedB = { publicKey: hex(PUBLIC_B), scalar: run(101, 32) };
    // m = HKDF(B's scalar, HYBRID_ENCAPS, SHA-256(offer)), given to the plain path, gives the same answer.
    const m = hex("df1feadad2935c37e3f0adc7265725186c4a084d2a92201ae58091966854b4cd");
    const given = await answerWith({ mine: await testKey(PUBLIC_B, 101), offer, purpose: "conversation" }, m);
    for (let i = 0; i < 2; i++) {
      const derived = await answerOfferDerived({ mine: savedB, offer, purpose: "conversation" });
      if (!derived.ok || !given.ok) throw new Error("refused");
      expect(toHex(sha256(derived.value.answer))).toBe("670fd51a3da5810c75edb102e8bd9e84dbea9337413cc9d089148307c115d85f");
      expect(toHex(derived.value.pairKey)).toBe("588406b74bfe1e980eba4d51a7828b3fe7ca512670d98b6b24f2670ef93c15af");
      expect(toHex(derived.value.answer)).toBe(toHex(given.value.answer));
    }
    const answer = await answerOfferDerived({ mine: savedB, offer, purpose: "conversation" });
    const completed = answer.ok && (await completeOffer({ mine: a, kemSeed, answer: answer.value.answer, purpose: "conversation" }));
    expect(completed && completed.ok && toHex(completed.value)).toBe("588406b74bfe1e980eba4d51a7828b3fe7ca512670d98b6b24f2670ef93c15af");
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
