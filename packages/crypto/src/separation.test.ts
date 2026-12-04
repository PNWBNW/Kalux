// ---------------------------------------------------------------------------
// Kalux stands apart from Hewn, its sibling app. The two share an author and
// some ideas, so this file checks that they share no values: something
// sealed, hashed or agreed the way Hewn does it, with the very same keys and
// inputs, does not open, verify or collide here.
//
// Hewn's constructions are written out below from its public source, with
// its tags, so the test stands on its own. This is the one file in the
// package where another app's tags appear, and they appear only to be shown
// not to work.
// ---------------------------------------------------------------------------

import { blake3 } from "@noble/hashes/blake3.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { describe, expect, it } from "vitest";
import { derivePairKey, sharedSecret } from "./agreement";
import { applicationLookupId, openApplication } from "./application";
import { compareBytes, concatBytes, copyBytes, randomBytes, u32be } from "./bytes";
import { type FactRecord, encodeRecord } from "./canonical";
import { commitFacts, discloseFacts, verifyDisclosure } from "./disclosure";
import { toHex } from "./encoding";
import { open } from "./envelope";
import { CryptoError } from "./errors";
import { newKemSeed } from "./hybrid";
import { generateKeyPair } from "./keys";
import { lookupId } from "./lookup";
import { merkleRoot, verifyMerkleProof } from "./merkle";
import { decompressPoint } from "./point";
import { TAGS, TAG_SHAPE, type Tag, taggedHash } from "./tags";

const ascii = (s: string) => new TextEncoder().encode(s);
const key = Uint8Array.from({ length: 32 }, (_, i) => 3 * i + 1);

/** Hewn's field hash: BLAKE3(domain ‖ 0x00 ‖ for each field: u32 length ‖ bytes). The same shape as this app's; only the tag differs. */
function hewnHash(domain: string, ...fields: Uint8Array[]): Uint8Array {
  const parts: Uint8Array[] = [ascii(domain), new Uint8Array([0])];
  for (const f of fields) parts.push(u32be(f.length), f);
  return blake3(concatBytes(...parts));
}

/** Hewn's sealed envelope for one kind and sequence number, and the lookup it travels under. */
async function hewnSeal(partiesKey: Uint8Array, kind: string, seq: number, payload: Uint8Array) {
  const lookup = toHex(blake3(concatBytes(ascii("PNW::MAILBOX::LOOKUP::v1"), new Uint8Array([0]), partiesKey, ascii(kind), u32be(seq))));
  const aesBytes = copyBytes(hkdf(sha256, partiesKey, ascii("PNW::MAILBOX::v1"), ascii(kind), 32));
  const aes = await crypto.subtle.importKey("raw", aesBytes, "AES-GCM", false, ["encrypt"]);
  const iv = randomBytes(12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: ascii(lookup) }, aes, copyBytes(payload)));
  return { lookup, envelope: concatBytes(new Uint8Array([0x01]), iv, sealed) };
}

const HEWN_TAGS = [
  "PNW::MAILBOX::v1",
  "PNW::MAILBOX::LOOKUP::v1",
  "PNW::COWORKER::v1",
  "PNW::CLIENT::v1",
  "PNW::APPLICATION::v1",
  "PNW::HELLO::v1",
  "PNW::LEAF",
  "PNW::MERKLE_NODE",
  "HEWN::LEAF::v1",
  "HEWN::NODE::v1",
  "HEWN::EMPTY::v1",
  "HEWN::PERIOD::v1",
];

describe("Hewn's tags", () => {
  it("are not in this app's table, and none fits its shape", () => {
    const own = new Set<string>(Object.values(TAGS));
    for (const tag of HEWN_TAGS) {
      expect(own.has(tag)).toBe(false);
      expect(TAG_SHAPE.test(tag)).toBe(false);
    }
  });

  it("can't be hashed under here", () => {
    for (const tag of HEWN_TAGS) {
      let code = "hashed";
      try {
        taggedHash(tag as Tag, key);
      } catch (e) {
        code = e instanceof CryptoError ? e.code : "another error";
      }
      expect(code, tag).toBe("bad_tag");
    }
  });
});

describe("a message sealed by Hewn", () => {
  it("doesn't open here under the same key, on either side, at any counter tried", async () => {
    const payload = ascii(JSON.stringify({ id: "m1", type: "message", text: "Sealed the Hewn way." }));
    for (const kind of ["cl_b", "cl_c", "cw_a", "cw_b"]) {
      for (const seq of [0, 1, 2]) {
        const { envelope } = await hewnSeal(key, kind, seq, payload);
        for (const writer of ["low", "high"] as const) {
          for (const counter of [0, 1, 2]) {
            expect(await open(key, { writer, counter }, envelope)).toEqual({ ok: false, reason: "not_authentic" });
          }
        }
      }
    }
  });

  it("travels under a lookup that is never one of this app's, for the same key and counter", () => {
    const ours = new Set<string>();
    for (const writer of ["low", "high"] as const) for (let counter = 0; counter < 200; counter++) ours.add(toHex(lookupId(key, { writer, counter })));
    for (const kind of ["cl_b", "cl_c", "cw_a", "cw_b"]) {
      for (let seq = 0; seq < 200; seq++) {
        const theirs = toHex(blake3(concatBytes(ascii("PNW::MAILBOX::LOOKUP::v1"), new Uint8Array([0]), key, ascii(kind), u32be(seq))));
        expect(ours.has(theirs)).toBe(false);
      }
    }
  });
});

describe("a pair key agreed by Hewn", () => {
  it("is not the pair key the same two key pairs agree here", async () => {
    const a = await generateKeyPair("session");
    const b = await generateKeyPair("session");
    const shared = await sharedSecret(a, b.publicKey);
    const fullA = decompressPoint(a.publicKey);
    const fullB = decompressPoint(b.publicKey);
    if (!shared.ok || !fullA.ok || !fullB.ok) throw new Error("setup");
    // Hewn: HKDF over the same ECDH secret, its own salt, the two 65-byte keys as info, lower first.
    const [lo, hi] = compareBytes(fullA.value, fullB.value) < 0 ? [fullA.value, fullB.value] : [fullB.value, fullA.value];
    const ours = await derivePairKey(a, b.publicKey, "conversation");
    expect(ours.ok).toBe(true);
    for (const salt of ["PNW::COWORKER::v1", "PNW::CLIENT::v1"]) {
      const theirs = hkdf(sha256, shared.value, ascii(salt), concatBytes(lo, hi), 32);
      expect(ours.ok && toHex(ours.value)).not.toBe(toHex(theirs));
    }
  });
});

describe("an application sealed by Hewn", () => {
  it("doesn't open here with the same hiring key and posting id", async () => {
    const hiring = await generateKeyPair("storable");
    const oneTime = await generateKeyPair("session");
    const postingId = ascii("1234567");
    const shared = await sharedSecret(oneTime, hiring.publicKey);
    const fullOneTime = decompressPoint(oneTime.publicKey);
    const fullHiring = decompressPoint(hiring.publicKey);
    if (!shared.ok || !fullOneTime.ok || !fullHiring.ok) throw new Error("setup");
    const partiesKey = hkdf(sha256, shared.value, ascii("PNW::APPLICATION::v1"), concatBytes(postingId, fullOneTime.value, fullHiring.value), 32);
    const { envelope } = await hewnSeal(partiesKey, "application", 0, ascii(JSON.stringify({ type: "application" })));
    // As Hewn lays it out (the 65-byte key in front), and re-laid the way this app would expect (the 33-byte key in front).
    const asSent = concatBytes(fullOneTime.value, envelope);
    const relaid = concatBytes(oneTime.publicKey, envelope);
    // Hewn's has no algorithm byte and no ML-KEM part, so neither is even read as an answer here.
    const kemSeed = newKemSeed();
    expect((await openApplication({ postingId, hiring, kemSeed, parcel: asSent })).ok).toBe(false);
    expect((await openApplication({ postingId, hiring, kemSeed, parcel: relaid })).ok).toBe(false);
  });

  it("is addressed to a lookup that isn't this app's for the same posting id", () => {
    const postingId = ascii("1234567");
    const theirs = sha256(concatBytes(ascii("PNW::APPLICATION::v1"), postingId));
    expect(toHex(applicationLookupId(postingId))).not.toBe(toHex(theirs));
  });
});

describe("a leaf, a proof and a root made by Hewn", () => {
  const salt = Uint8Array.from({ length: 32 }, (_, i) => 255 - i);
  const record = encodeRecord({ kind: "job", fields: { employer: "Sample Bakery", years: 4n } });

  it("give a leaf that is no hash of this app's over the same salt and data", () => {
    const theirs = toHex(hewnHash("HEWN::LEAF::v1", salt, record));
    const older = toHex(blake3(concatBytes(ascii("PNW::LEAF"), record)));
    for (const tag of Object.values(TAGS)) {
      expect(toHex(taggedHash(tag, salt, record))).not.toBe(theirs);
      expect(toHex(taggedHash(tag, record))).not.toBe(older);
    }
  });

  it("don't verify here: a two-leaf Hewn tree, its proof and its root", () => {
    const leaves = [hewnHash("HEWN::LEAF::v1", salt, record), hewnHash("HEWN::LEAF::v1", salt, ascii("another entry"))] as const;
    const hewnRoot = hewnHash("HEWN::NODE::v1", leaves[0], leaves[1]);
    // In Hewn: node(leaf, sibling) === root. Here, the same leaf, sibling and root prove nothing.
    expect(verifyMerkleProof(leaves[0], 0, 2, [leaves[1]], hewnRoot)).toBe(false);
    expect(verifyMerkleProof(leaves[1], 1, 2, [leaves[0]], hewnRoot)).toBe(false);
    expect(toHex(merkleRoot([...leaves]))).not.toBe(toHex(hewnRoot));
    // The older Hewn tree (no separator, last leaf repeated) doesn't either.
    const olderRoot = blake3(concatBytes(ascii("PNW::MERKLE_NODE"), leaves[0], leaves[1]));
    expect(verifyMerkleProof(leaves[0], 0, 2, [leaves[1]], olderRoot)).toBe(false);
  });

  it("don't verify as a disclosure: the right record and salt against a root Hewn's way", () => {
    const seed = Uint8Array.from({ length: 32 }, (_, i) => i);
    const facts: FactRecord[] = [
      { kind: "job", fields: { employer: "Sample Bakery", years: 4n } },
      { kind: "licence", fields: { current: true } },
    ];
    const shown = discloseFacts(facts, seed, [0, 1]);
    expect(verifyDisclosure(commitFacts(facts, seed).root, shown).ok).toBe(true);
    // The same two facts and salts, hashed with Hewn's tags into Hewn's tree.
    const [f0, f1] = shown.facts;
    if (!f0 || !f1) throw new Error("setup");
    const l0 = hewnHash("HEWN::LEAF::v1", f0.salt, f0.record);
    const l1 = hewnHash("HEWN::LEAF::v1", f1.salt, f1.record);
    const hewnRoot = hewnHash("HEWN::NODE::v1", l0, l1);
    expect(verifyDisclosure(hewnRoot, shown)).toEqual({ ok: false, reason: "not_in_root" });
    expect(verifyDisclosure(hewnRoot, { count: 2, facts: [{ ...f0, path: [l1] }] })).toEqual({ ok: false, reason: "not_in_root" });
  });
});
