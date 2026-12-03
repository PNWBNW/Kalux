// ---------------------------------------------------------------------------
// Selective disclosure: commit to a list of facts with one root, later show
// some of the facts to someone who holds the root, and keep the rest.
//
//   bytes(i) = encodeRecord(fact i)                           canonical.ts
//   salt(i)  = taggedHash(TAGS.FACT_SALT, seed(32), u32be(i), bytes(i))
//   leaf(i)  = taggedHash(TAGS.FACT_LEAF, salt(i), bytes(i))
//   root     = merkleRoot(leaf(0), ..., leaf(n - 1))          merkle.ts
//
// `seed` is 32 random bytes, made once for one list of facts and kept by
// the holder with the facts. To show fact i the holder gives its index, its
// salt, its canonical bytes and its Merkle proof. The verifier rebuilds the
// leaf from the salt and the bytes (it is never handed a leaf hash to
// trust) and walks the proof to the root.
//
// What a disclosure shows about the facts it leaves out: how many there are
// (the count is in the root), and hashes that cover them. A salt is made
// from the seed, the place and the fact itself, so the salt handed over
// with one fact is the salt of that fact at that place and of nothing else:
// it says nothing about the seed, or about the salt of any other fact, at
// that place or another, under this root or another root made with the same
// seed. So a hidden fact can't be guessed and checked, however few values
// it could take.
//
// One seed is for one list. Using a seed again for a changed list does not
// open the hidden facts, but a fact that stayed the same at the same place
// keeps its salt and its leaf hash, so someone who was shown it under the
// first root can recognise it under the second, shown or hidden. Make a new
// seed (`newFactSeed`) whenever the list changes.
//
// What a root does and does not prove. It proves the facts were fixed when
// the root was made. It does not prove any fact is true: that comes from
// whoever vouches for the root. And it is the same root, and the same leaf
// hashes, for everyone it is shown to, so two verifiers can tell they saw
// the same commitment. A fresh seed gives a fresh, unlinkable root over the
// same facts.
// ---------------------------------------------------------------------------

import { type Bytes, isBytes, randomBytes, u32be } from "./bytes";
import { type FactRecord, decodeRecord, encodeRecord } from "./canonical";
import { CryptoError, type Result, fail, ok } from "./errors";
import { HASH_BYTES, MAX_LEAVES, merkleProof, merkleRoot, verifyMerkleProof } from "./merkle";
import { TAGS, taggedHash } from "./tags";

export const FACT_SEED_BYTES = 32;
export const FACT_SALT_BYTES = 32;

export type FactCommitment = { readonly root: Bytes; readonly count: number };

/** One fact shown: where it sits, its salt, its canonical bytes and its path to the root. */
export type DisclosedFact = { readonly index: number; readonly salt: Uint8Array; readonly record: Uint8Array; readonly path: readonly Uint8Array[] };

/** Some of the facts under one root. `count` is how many facts the root covers in all. */
export type Disclosure = { readonly count: number; readonly facts: readonly DisclosedFact[] };

export type VerifiedFact = { readonly index: number; readonly record: FactRecord };

export type DisclosureFailure =
  /** Not a disclosure: a missing part, a wrong length, an index out of range or given twice. */
  | "malformed"
  /** A fact's bytes aren't a canonical record. */
  | "bad_record"
  /** A fact, its salt or its path doesn't lead to the root. */
  | "not_in_root";

/** A fresh seed for one list of facts. Secret: with it, every hidden fact can be guessed and checked. Not to be used for a second list. */
export const newFactSeed = (): Bytes => randomBytes(FACT_SEED_BYTES);

function checkSeed(seed: unknown): Uint8Array {
  if (!isBytes(seed) || seed.length !== FACT_SEED_BYTES) throw new CryptoError("bad_key", `A fact seed is ${FACT_SEED_BYTES} bytes`);
  return seed;
}

const saltOf = (seed: Uint8Array, index: number, record: Uint8Array): Bytes => taggedHash(TAGS.FACT_SALT, seed, u32be(index), record);
const leafOf = (salt: Uint8Array, record: Uint8Array): Bytes => taggedHash(TAGS.FACT_LEAF, salt, record);

function leaves(facts: readonly FactRecord[], seed: Uint8Array): { encoded: Bytes[]; salts: Bytes[]; hashes: Bytes[] } {
  checkSeed(seed);
  if (!Array.isArray(facts) || facts.length < 1 || facts.length > MAX_LEAVES) {
    throw new CryptoError("bad_leaves", `A commitment covers 1 to ${MAX_LEAVES} facts`);
  }
  const encoded: Bytes[] = [];
  const salts: Bytes[] = [];
  const hashes: Bytes[] = [];
  // By index, not with map, which would skip a hole in the list and leave one in the tree.
  for (let i = 0; i < facts.length; i++) {
    const bytes = encodeRecord(facts[i] as FactRecord);
    const salt = saltOf(seed, i, bytes);
    encoded.push(bytes);
    salts.push(salt);
    hashes.push(leafOf(salt, bytes));
  }
  return { encoded, salts, hashes };
}

/** The root over `facts`, in order, under `seed`. The same facts and seed always give the same root. Use a seed for one list only. */
export function commitFacts(facts: readonly FactRecord[], seed: Uint8Array): FactCommitment {
  return { root: merkleRoot(leaves(facts, seed).hashes), count: facts.length };
}

/** What to hand over to show the facts at `indexes`, and nothing else. The holder needs the full list and the seed. */
export function discloseFacts(facts: readonly FactRecord[], seed: Uint8Array, indexes: readonly number[]): Disclosure {
  const { encoded, salts, hashes } = leaves(facts, seed);
  if (!Array.isArray(indexes) || new Set(indexes).size !== indexes.length) throw new CryptoError("bad_index", "Each fact is shown once");
  const shown: DisclosedFact[] = [];
  for (let i = 0; i < indexes.length; i++) {
    const index = indexes[i] as number;
    // Throws for anything that isn't the place of a fact, a hole in the list included.
    const path = merkleProof(hashes, index);
    shown.push({ index, salt: salts[index] as Bytes, record: encoded[index] as Bytes, path });
  }
  return { count: facts.length, facts: shown };
}

/**
 * Checks a disclosure against a root the verifier already holds, and
 * returns the facts it shows. All of them must check out: one bad fact
 * fails the whole disclosure, and nothing is returned for it. Never throws.
 */
export function verifyDisclosure(root: unknown, disclosure: unknown): Result<VerifiedFact[], DisclosureFailure> {
  try {
    if (!isBytes(root) || root.length !== HASH_BYTES) return fail("malformed");
    if (typeof disclosure !== "object" || disclosure === null) return fail("malformed");
    const { count, facts } = disclosure as Partial<Disclosure>;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > MAX_LEAVES) return fail("malformed");
    if (!Array.isArray(facts) || facts.length < 1 || facts.length > count) return fail("malformed");
    const seen = new Set<number>();
    const verified: VerifiedFact[] = [];
    for (const fact of facts as readonly Partial<DisclosedFact>[]) {
      if (typeof fact !== "object" || fact === null) return fail("malformed");
      const { index, salt, record, path } = fact;
      if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= count || seen.has(index)) return fail("malformed");
      if (!isBytes(salt) || salt.length !== FACT_SALT_BYTES || !isBytes(record) || !Array.isArray(path)) return fail("malformed");
      seen.add(index);
      const decoded = decodeRecord(record);
      if (decoded === null) return fail("bad_record");
      if (!verifyMerkleProof(leafOf(salt, record), index, count, path, root)) return fail("not_in_root");
      verified.push({ index, record: decoded });
    }
    return ok(verified);
  } catch {
    return fail("malformed");
  }
}
