import { describe, expect, it } from "vitest";
import { concatBytes, copyBytes, randomBytes, u32be } from "./bytes";
import { type FactRecord, encodeRecord } from "./canonical";
import { type DisclosedFact, type Disclosure, commitFacts, discloseFacts, newFactSeed, verifyDisclosure } from "./disclosure";
import { toHex } from "./encoding";
import { CryptoError } from "./errors";
import { TAGS, taggedHash } from "./tags";

const resume: FactRecord[] = [
  { kind: "job", fields: { employer: "Sample Bakery", title: "Baker", years: 4n } },
  { kind: "job", fields: { employer: "Sample Cafe", title: "Barista", years: 2n } },
  { kind: "licence", fields: { name: "Food handler", current: true } },
  { kind: "school", fields: { name: "Sample College", finished: 2019n } },
  { kind: "reference", fields: { name: "Sample Person", phone: "555-0100" } },
];
const seed = Uint8Array.from({ length: 32 }, (_, i) => 10 + i);
const { root } = commitFacts(resume, seed);
const bad = (run: () => unknown) => {
  try {
    run();
  } catch (e) {
    return e instanceof CryptoError ? e.code : `not a CryptoError: ${String(e)}`;
  }
  return "no error";
};
/** A copy of a disclosure with one fact changed. */
const withFact = (d: Disclosure, at: number, change: (fact: DisclosedFact) => Partial<DisclosedFact>): Disclosure => ({
  count: d.count,
  facts: d.facts.map((fact, i) => (i === at ? { ...fact, ...change(fact) } : fact)),
});
const flip = (bytes: Uint8Array, at: number) => {
  const out = copyBytes(bytes);
  out[at] = (out[at] ?? 0) ^ 1;
  return out;
};

describe("commitFacts", () => {
  it("gives the same root for the same facts and seed, and counts the facts", () => {
    expect(toHex(commitFacts(resume, seed).root)).toBe(toHex(root));
    expect(commitFacts(resume, seed).count).toBe(5);
    expect(root.length).toBe(32);
  });

  it("gives a different root when a fact changes, moves, or is left out", () => {
    const roots = new Set([toHex(root)]);
    roots.add(toHex(commitFacts([{ kind: "job", fields: { employer: "Sample Bakery", title: "Baker", years: 5n } }, ...resume.slice(1)], seed).root));
    roots.add(toHex(commitFacts([resume[1], resume[0], ...resume.slice(2)] as FactRecord[], seed).root));
    roots.add(toHex(commitFacts(resume.slice(0, 4), seed).root));
    expect(roots.size).toBe(4);
  });

  it("gives an unrelated root under a fresh seed: two commitments to one resume can't be matched", () => {
    const other = newFactSeed();
    expect(other.length).toBe(32);
    expect(toHex(newFactSeed())).not.toBe(toHex(other));
    expect(toHex(commitFacts(resume, other).root)).not.toBe(toHex(root));
    const a = discloseFacts(resume, seed, [0]);
    const b = discloseFacts(resume, other, [0]);
    expect(toHex(a.facts[0]?.salt as Uint8Array)).not.toBe(toHex(b.facts[0]?.salt as Uint8Array));
    const stepsA = new Set(a.facts[0]?.path.map(toHex));
    for (const step of b.facts[0]?.path ?? []) expect(stepsA.has(toHex(step))).toBe(false);
  });

  it("refuses no facts, a bad seed, and a fact that can't be encoded", () => {
    expect(bad(() => commitFacts([], seed))).toBe("bad_leaves");
    expect(bad(() => commitFacts(resume, new Uint8Array(31)))).toBe("bad_key");
    expect(bad(() => commitFacts(resume, "seed" as never))).toBe("bad_key");
    expect(bad(() => commitFacts([{ kind: "Job", fields: { a: "b" } }], seed))).toBe("bad_record");
  });
});

describe("discloseFacts and verifyDisclosure", () => {
  it("show the chosen facts and verify against the root", () => {
    const shown = discloseFacts(resume, seed, [0, 3]);
    const verified = verifyDisclosure(root, shown);
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    expect(verified.value.map((f) => f.index)).toEqual([0, 3]);
    expect({ ...verified.value[0]?.record.fields }).toEqual(resume[0]?.fields);
    expect(verified.value[1]?.record.kind).toBe("school");
    expect({ ...verified.value[1]?.record.fields }).toEqual(resume[3]?.fields);
  });

  it("verify every single fact, and all of them together, for lists of 1 to 9 facts", () => {
    for (let count = 1; count <= 9; count++) {
      const facts = Array.from({ length: count }, (_, i): FactRecord => ({ kind: "fact", fields: { n: BigInt(i) } }));
      const committed = commitFacts(facts, seed);
      for (let index = 0; index < count; index++) {
        const one = verifyDisclosure(committed.root, discloseFacts(facts, seed, [index]));
        expect(one.ok && one.value[0]?.record.fields.n, `fact ${index} of ${count}`).toBe(BigInt(index));
      }
      const all = verifyDisclosure(committed.root, discloseFacts(facts, seed, facts.map((_, i) => i)));
      expect(all.ok && all.value.length).toBe(count);
    }
  });

  it("fail for a changed fact: one bit of the record, or another well-formed record in its place", () => {
    const shown = discloseFacts(resume, seed, [0]);
    const record = shown.facts[0]?.record as Uint8Array;
    // The last byte is the low byte of "years": 4 becomes 5, still a canonical record.
    expect(verifyDisclosure(root, withFact(shown, 0, () => ({ record: flip(record, record.length - 1) })))).toEqual({ ok: false, reason: "not_in_root" });
    const better = encodeRecord({ kind: "job", fields: { employer: "Sample Bakery", title: "Head baker", years: 4n } });
    expect(verifyDisclosure(root, withFact(shown, 0, () => ({ record: better })))).toEqual({ ok: false, reason: "not_in_root" });
    // Another fact of the same resume doesn't pass at this place either.
    const other = discloseFacts(resume, seed, [1]).facts[0] as DisclosedFact;
    expect(verifyDisclosure(root, withFact(shown, 0, () => ({ record: other.record })))).toEqual({ ok: false, reason: "not_in_root" });
    expect(verifyDisclosure(root, withFact(shown, 0, () => ({ record: other.record, salt: other.salt })))).toEqual({ ok: false, reason: "not_in_root" });
  });

  it("fail for a changed salt", () => {
    const shown = discloseFacts(resume, seed, [2]);
    const salt = shown.facts[0]?.salt as Uint8Array;
    for (const at of [0, 15, 31]) {
      expect(verifyDisclosure(root, withFact(shown, 0, () => ({ salt: flip(salt, at) })))).toEqual({ ok: false, reason: "not_in_root" });
    }
    expect(verifyDisclosure(root, withFact(shown, 0, () => ({ salt: new Uint8Array(32) })))).toEqual({ ok: false, reason: "not_in_root" });
  });

  it("fail for a wrong root", () => {
    const shown = discloseFacts(resume, seed, [2]);
    expect(verifyDisclosure(flip(root, 0), shown)).toEqual({ ok: false, reason: "not_in_root" });
    expect(verifyDisclosure(randomBytes(32), shown)).toEqual({ ok: false, reason: "not_in_root" });
    expect(verifyDisclosure(commitFacts(resume, newFactSeed()).root, shown)).toEqual({ ok: false, reason: "not_in_root" });
    expect(verifyDisclosure(commitFacts(resume.slice(0, 4), seed).root, shown)).toEqual({ ok: false, reason: "not_in_root" });
  });

  it("fail for a wrong index, a wrong count, or a changed path", () => {
    const shown = discloseFacts(resume, seed, [2]);
    expect(verifyDisclosure(root, withFact(shown, 0, () => ({ index: 3 })))).toEqual({ ok: false, reason: "not_in_root" });
    expect(verifyDisclosure(root, { ...shown, count: 6 })).toEqual({ ok: false, reason: "not_in_root" });
    expect(verifyDisclosure(root, { ...shown, count: 4 })).toEqual({ ok: false, reason: "not_in_root" });
    const path = shown.facts[0]?.path as Uint8Array[];
    expect(verifyDisclosure(root, withFact(shown, 0, () => ({ path: [flip(path[0] as Uint8Array, 0), ...path.slice(1)] })))).toEqual({ ok: false, reason: "not_in_root" });
    expect(verifyDisclosure(root, withFact(shown, 0, () => ({ path: path.slice(1) })))).toEqual({ ok: false, reason: "not_in_root" });
  });

  it("fail for a leaf-as-node forgery: an inner node of the tree offered as a fact", () => {
    // The tree over five facts: ((L0 L1)(L2 L3)) L4. Offer the inner node (L0 L1) as "fact 0 of 3",
    // with the path that would lead from it to the root if a node could stand in for a leaf.
    const leafHash = (i: number) => {
      const shown = discloseFacts(resume, seed, [i]).facts[0] as DisclosedFact;
      return taggedHash(TAGS.MERKLE_LEAF, taggedHash(TAGS.FACT_LEAF, shown.salt, shown.record));
    };
    const l01 = taggedHash(TAGS.MERKLE_NODE, leafHash(0), leafHash(1));
    const l23 = taggedHash(TAGS.MERKLE_NODE, leafHash(2), leafHash(3));
    // The forger must name a salt and a record whose leaf is l01. They try the node's own two halves.
    const forged: Disclosure = { count: 3, facts: [{ index: 0, salt: leafHash(0), record: leafHash(1), path: [l23, leafHash(4)] }] };
    expect(verifyDisclosure(root, forged)).toEqual({ ok: false, reason: "bad_record" });
    // Even with a record that decodes, the leaf is hashed under the leaf tags and the count is in the root.
    const decodes = encodeRecord({ kind: "job", fields: { employer: "Anywhere", title: "Anything", years: 40n } });
    for (const count of [2, 3, 5]) {
      expect(verifyDisclosure(root, { count, facts: [{ index: 0, salt: leafHash(0), record: decodes, path: [l23, leafHash(4)] }] })).toEqual({
        ok: false,
        reason: "not_in_root",
      });
    }
    // The honest disclosure of fact 0 has exactly this shape of path and does verify.
    const honest = discloseFacts(resume, seed, [0]);
    expect(honest.facts[0]?.path.map(toHex)).toEqual([leafHash(1), l23, leafHash(4)].map(toHex));
    expect(verifyDisclosure(root, honest).ok).toBe(true);
  });

  it("fail whole when one of several facts is bad: nothing is returned for the good ones", () => {
    const shown = discloseFacts(resume, seed, [0, 1, 2]);
    const record = shown.facts[1]?.record as Uint8Array;
    const result = verifyDisclosure(root, withFact(shown, 1, () => ({ record: flip(record, record.length - 1) })));
    expect(result).toEqual({ ok: false, reason: "not_in_root" });
    expect("value" in result).toBe(false);
  });

  it("fail for a record that isn't canonical, even one that hashes to the committed leaf", () => {
    // Commit by hand to bytes that aren't a canonical record, then show them honestly.
    const junk = new TextEncoder().encode("not a record");
    const salt = randomBytes(32);
    const leafItem = taggedHash(TAGS.FACT_LEAF, salt, junk);
    const junkRoot = taggedHash(TAGS.MERKLE_ROOT, u32be(1), taggedHash(TAGS.MERKLE_LEAF, leafItem));
    expect(verifyDisclosure(junkRoot, { count: 1, facts: [{ index: 0, salt, record: junk, path: [] }] })).toEqual({ ok: false, reason: "bad_record" });
  });

  it("refuse what isn't a disclosure, without throwing", () => {
    const shown = discloseFacts(resume, seed, [1]);
    const fact = shown.facts[0] as DisclosedFact;
    const cases: unknown[] = [
      null,
      undefined,
      "disclosure",
      {},
      { count: 5 },
      { count: 5, facts: [] },
      { count: 5, facts: "facts" },
      { count: 0, facts: [fact] },
      { count: 1.5, facts: [fact] },
      { count: 65537, facts: [fact] },
      { count: 5, facts: [null] },
      { count: 5, facts: [{ ...fact, index: -1 }] },
      { count: 5, facts: [{ ...fact, index: 5 }] },
      { count: 5, facts: [{ ...fact, index: "1" }] },
      { count: 5, facts: [{ ...fact, salt: fact.salt.subarray(0, 31) }] },
      { count: 5, facts: [{ ...fact, salt: toHex(fact.salt) }] },
      { count: 5, facts: [{ ...fact, record: "record" }] },
      { count: 5, facts: [{ ...fact, path: null }] },
      { count: 5, facts: [fact, fact] }, // the same fact twice
      { count: 1, facts: [fact, fact] }, // more facts than the root covers
    ];
    for (const junk of cases) expect(verifyDisclosure(root, junk)).toEqual({ ok: false, reason: "malformed" });
    expect(verifyDisclosure(null, shown)).toEqual({ ok: false, reason: "malformed" });
    expect(verifyDisclosure(root.subarray(0, 31), shown)).toEqual({ ok: false, reason: "malformed" });
    expect(verifyDisclosure(root, { count: 5, facts: [{ ...fact, path: ["x"] }] })).toEqual({ ok: false, reason: "not_in_root" });
    // A disclosure that throws when read is still only a failure.
    const hostile = new Proxy({}, { get: () => { throw new Error("no"); } });
    expect(verifyDisclosure(root, hostile)).toEqual({ ok: false, reason: "malformed" });
  });

  it("refuse to disclose an index that isn't there, or the same one twice", () => {
    expect(bad(() => discloseFacts(resume, seed, [5]))).toBe("bad_index");
    expect(bad(() => discloseFacts(resume, seed, [-1]))).toBe("bad_index");
    expect(bad(() => discloseFacts(resume, seed, [1, 1]))).toBe("bad_index");
  });

  it("refuse a list of facts, or of indexes, with a hole in it", () => {
    const holedFacts = [...resume];
    delete holedFacts[2];
    expect(holedFacts.length).toBe(resume.length);
    expect(bad(() => commitFacts(holedFacts, seed))).toBe("bad_record");
    expect(bad(() => discloseFacts(holedFacts, seed, [0]))).toBe("bad_record");
    expect(bad(() => discloseFacts(resume, seed, [0, , 2] as never))).toBe("bad_index");
    expect(bad(() => discloseFacts(resume, seed, new Array(1)))).toBe("bad_index");
  });

  it("refuse a disclosure with a hole in its facts or in a path, without throwing", () => {
    const shown = discloseFacts(resume, seed, [0, 3]);
    expect(verifyDisclosure(root, shown).ok).toBe(true);
    const holedFacts = [...shown.facts];
    delete holedFacts[1];
    expect(verifyDisclosure(root, { count: shown.count, facts: holedFacts })).toEqual({ ok: false, reason: "malformed" });
    const fact = shown.facts[0] as DisclosedFact;
    for (let hole = 0; hole < fact.path.length; hole++) {
      const path = [...fact.path];
      delete path[hole];
      const holed = { count: shown.count, facts: [{ ...fact, path }] };
      expect(verifyDisclosure(root, holed)).toEqual({ ok: false, reason: "not_in_root" });
      expect(verifyDisclosure(root, structuredClone(holed))).toEqual({ ok: false, reason: "not_in_root" });
    }
  });
});

describe("what a disclosure keeps back", () => {
  const shown = discloseFacts(resume, seed, [0]);
  const everything = Buffer.concat([
    ...shown.facts.flatMap((f) => [Buffer.from(f.salt), Buffer.from(f.record), ...f.path.map((p) => Buffer.from(p))]),
  ]);

  it("holds none of the other facts' text, bytes or salts, and not the seed", () => {
    for (const hidden of ["Sample Cafe", "Barista", "Food handler", "Sample College", "Sample Person", "555-0100"]) {
      expect(everything.includes(Buffer.from(hidden))).toBe(false);
    }
    for (let i = 1; i < resume.length; i++) {
      const other = discloseFacts(resume, seed, [i]).facts[0] as DisclosedFact;
      expect(everything.includes(Buffer.from(other.salt))).toBe(false);
      expect(everything.includes(Buffer.from(other.record))).toBe(false);
    }
    expect(everything.includes(Buffer.from(seed))).toBe(false);
  });

  it("can't be used to guess a hidden fact, even one with only two possible values", () => {
    // Fact 1 sits next to fact 0, so its leaf hash is the first step of fact 0's path.
    const neighbour = shown.facts[0]?.path[0] as Uint8Array;
    const hidden = discloseFacts(resume, seed, [1]).facts[0] as DisclosedFact;
    const leafOf = (salt: Uint8Array, record: Uint8Array) => taggedHash(TAGS.MERKLE_LEAF, taggedHash(TAGS.FACT_LEAF, salt, record));
    // With its salt the leaf is reproduced...
    expect(toHex(leafOf(hidden.salt, hidden.record))).toBe(toHex(neighbour));
    // ...and with everything the verifier does have (the right record, the shown salt, no salt, the root), it is not.
    const guesses = [shown.facts[0]?.salt as Uint8Array, new Uint8Array(32), root, new Uint8Array(0)];
    for (const salt of guesses) expect(toHex(leafOf(salt, hidden.record))).not.toBe(toHex(neighbour));
  });

  it("gives each fact its own salt, none of them the seed or a plain hash of it", () => {
    const salts = resume.map((_, i) => toHex(discloseFacts(resume, seed, [i]).facts[0]?.salt as Uint8Array));
    expect(new Set(salts).size).toBe(resume.length);
    expect(salts.includes(toHex(seed))).toBe(false);
    for (let i = 0; i < resume.length; i++) {
      const bytes = encodeRecord(resume[i] as FactRecord);
      expect(salts[i]).toBe(toHex(taggedHash(TAGS.FACT_SALT, seed, u32be(i), bytes)));
      // Not a salt of the seed and the place alone: that one would also be the salt of any other fact put there.
      expect(salts[i]).not.toBe(toHex(taggedHash(TAGS.FACT_SALT, seed, u32be(i))));
    }
    expect(salts.includes(toHex(taggedHash(TAGS.FACT_SALT, concatBytes(seed))))).toBe(false);
  });

  it("gives two facts with the same content different leaves", () => {
    const twins: FactRecord[] = [
      { kind: "licence", fields: { current: true } },
      { kind: "licence", fields: { current: true } },
    ];
    const both = discloseFacts(twins, seed, [0, 1]);
    expect(toHex(both.facts[0]?.record as Uint8Array)).toBe(toHex(both.facts[1]?.record as Uint8Array));
    // Each one's path holds the other's leaf; if the leaves were equal the two paths would be too.
    expect(toHex(both.facts[0]?.path[0] as Uint8Array)).not.toBe(toHex(both.facts[1]?.path[0] as Uint8Array));
  });

  it("does show how many facts there are", () => {
    expect(shown.count).toBe(5);
  });
});

// A seed is meant for one list. These say what happens when one is used for
// a second list all the same.
describe("a seed used for two lists", () => {
  const leafHash = (salt: Uint8Array, record: Uint8Array) => toHex(taggedHash(TAGS.MERKLE_LEAF, taggedHash(TAGS.FACT_LEAF, salt, record)));
  const first: FactRecord[] = [
    { kind: "job", fields: { employer: "Sample Bakery" } },
    { kind: "licence", fields: { name: "Food handler" } },
  ];
  // The same seed, and the second fact replaced by a yes or no the holder means to keep back.
  const second: FactRecord[] = [
    { kind: "job", fields: { employer: "Sample Bakery" } },
    { kind: "record", fields: { convicted: true } },
  ];

  it("does not let someone who was shown a fact of the first guess the fact now in its place", () => {
    // Shown fact 1 of the first list, a verifier holds the salt that went with it.
    const learned = discloseFacts(first, seed, [1]).facts[0]?.salt as Uint8Array;
    // Shown only fact 0 of the second, the same verifier holds the hidden neighbour's leaf hash, as every proof carries it.
    const shown = discloseFacts(second, seed, [0]);
    expect(verifyDisclosure(commitFacts(second, seed).root, shown).ok).toBe(true);
    const hiddenLeaf = toHex(shown.facts[0]?.path[0] as Uint8Array);
    const guess = (convicted: boolean) => leafHash(learned, encodeRecord({ kind: "record", fields: { convicted } }));
    expect([true, false].filter((value) => guess(value) === hiddenLeaf)).toEqual([]);
    // The hidden fact's own salt is another one, and with it the leaf is reproduced.
    const own = discloseFacts(second, seed, [1]).facts[0] as DisclosedFact;
    expect(toHex(own.salt)).not.toBe(toHex(learned));
    expect(leafHash(own.salt, own.record)).toBe(hiddenLeaf);
  });

  it("gives a place a different salt for every fact put there, and the same fact a different salt in every place", () => {
    const candidates: FactRecord[] = [true, false].map((convicted) => ({ kind: "record", fields: { convicted } }));
    const salts = new Set<string>();
    for (const candidate of candidates) {
      for (const list of [[candidate, candidate], [first[0] as FactRecord, candidate]]) {
        for (const index of [0, 1]) salts.add(toHex(discloseFacts(list, seed, [index]).facts[0]?.salt as Uint8Array));
      }
    }
    // true and false, each at place 0 and at place 1, and the bakery job at place 0: five salts in all.
    expect(salts.size).toBe(5);
  });

  it("does let a fact that stayed the same in the same place be recognised: that is why a changed list needs a new seed", () => {
    const before = discloseFacts(first, seed, [0]).facts[0] as DisclosedFact;
    const after = discloseFacts(second, seed, [1]);
    // Fact 0 is unchanged and hidden the second time; its leaf hash is in the proof of fact 1, and it is the one seen before.
    expect(toHex(after.facts[0]?.path[0] as Uint8Array)).toBe(leafHash(before.salt, before.record));
    // Under a new seed it is not.
    const fresh = discloseFacts(second, newFactSeed(), [1]);
    expect(toHex(fresh.facts[0]?.path[0] as Uint8Array)).not.toBe(leafHash(before.salt, before.record));
  });
});
