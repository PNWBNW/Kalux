// ---------------------------------------------------------------------------
// A Merkle tree over 32-byte items, with a proof that one item sits at one
// place under a root.
//
//   leaf(i)  = taggedHash(TAGS.MERKLE_LEAF, item(i))
//   node     = taggedHash(TAGS.MERKLE_NODE, left(32), right(32))
//   root     = taggedHash(TAGS.MERKLE_ROOT, u32be(count), top(32))
//
// Leaves are paired left to right, level by level. A node left without a
// partner at the end of a level moves up as it is: it is never paired with
// itself, so no list of items shares a root with a longer list that repeats
// its last item. `top` is the one node left at the end.
//
// Three things stop one node being passed off as another:
//   - a leaf and an inner node are hashed under different tags, so an inner
//     node (or a pair of nodes) can't be presented as an item;
//   - the root commits to the number of items, so a subtree can't pass for
//     the whole tree, nor the whole for a subtree;
//   - `verifyMerkleProof` takes the item's index and the count and walks the
//     one path those two allow. A proof of the wrong length, or a sibling on
//     the wrong side, fails.
//
// A proof is the sibling hashes from the leaf's level up, at most 16 of
// them. It shows the verifier only hashes of the other items.
// ---------------------------------------------------------------------------

import { type Bytes, equalBytes, isBytes, u32be } from "./bytes";
import { CryptoError } from "./errors";
import { TAGS, taggedHash } from "./tags";

export const HASH_BYTES = 32;
/** The most items one tree holds. */
export const MAX_LEAVES = 65536;
/** The longest proof a tree of MAX_LEAVES items has. */
export const MAX_PROOF_STEPS = 16;

const leafNode = (item: Uint8Array): Bytes => taggedHash(TAGS.MERKLE_LEAF, item);
const innerNode = (left: Uint8Array, right: Uint8Array): Bytes => taggedHash(TAGS.MERKLE_NODE, left, right);
const rootOf = (count: number, top: Uint8Array): Bytes => taggedHash(TAGS.MERKLE_ROOT, u32be(count), top);

const isHash = (value: unknown): value is Uint8Array => isBytes(value) && value.length === HASH_BYTES;

/** Every level of the tree, leaves first. */
function levels(items: readonly Uint8Array[]): Bytes[][] {
  if (!Array.isArray(items) || items.length < 1 || items.length > MAX_LEAVES) {
    throw new CryptoError("bad_leaves", `A tree has 1 to ${MAX_LEAVES} items`);
  }
  // By index, never with every or map: those skip the holes of a sparse list, and a hole is not an item.
  const leaves: Bytes[] = [];
  for (let i = 0; i < items.length; i++) {
    const item: unknown = items[i];
    if (!isHash(item)) throw new CryptoError("bad_leaves", `Every item of a tree is ${HASH_BYTES} bytes`);
    leaves.push(leafNode(item));
  }
  const out: Bytes[][] = [leaves];
  for (let level = leaves; level.length > 1; ) {
    const next: Bytes[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i] as Bytes;
      const right = level[i + 1];
      next.push(right === undefined ? left : innerNode(left, right));
    }
    out.push(next);
    level = next;
  }
  return out;
}

/** The root over `items`, in order. Throws a CryptoError for an empty list, too long a list, or an item that isn't 32 bytes. */
export function merkleRoot(items: readonly Uint8Array[]): Bytes {
  const all = levels(items);
  return rootOf(items.length, (all[all.length - 1] as Bytes[])[0] as Bytes);
}

/** The proof that `items[index]` is under `merkleRoot(items)`: sibling hashes, lowest level first. */
export function merkleProof(items: readonly Uint8Array[], index: number): Bytes[] {
  const all = levels(items);
  if (!Number.isInteger(index) || index < 0 || index >= items.length) throw new CryptoError("bad_index", "No such item");
  const path: Bytes[] = [];
  let at = index;
  for (const level of all.slice(0, -1)) {
    const sibling = level[at ^ 1];
    // The last node of an odd level has no sibling: it moves up, and the proof has no step for that level.
    if (sibling !== undefined) path.push(new Uint8Array(sibling));
    at >>>= 1;
  }
  return path;
}

/**
 * Whether `item` is item number `index` of the `count` items under `root`.
 * Never throws: anything of the wrong shape is simply not a proof.
 */
export function verifyMerkleProof(item: unknown, index: unknown, count: unknown, path: unknown, root: unknown): boolean {
  if (!isHash(item) || !isHash(root)) return false;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > MAX_LEAVES) return false;
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= count) return false;
  if (!Array.isArray(path) || path.length > MAX_PROOF_STEPS) return false;
  // `at` is the node's place in its level and `last` is the last place in that level.
  let at = index;
  let last = count - 1;
  let node = leafNode(item);
  // By index: a path with a hole in it (one can survive a structured clone) has a step that isn't a hash.
  for (let step = 0; step < path.length; step++) {
    const sibling: unknown = path[step];
    if (!isHash(sibling)) return false;
    if (last === 0) return false;
    if ((at & 1) === 1 || at === last) {
      // A right-hand node, or the unpaired last node: climb past the levels it moved up alone, then join the left sibling.
      while ((at & 1) === 0 && at !== 0) {
        at >>>= 1;
        last >>>= 1;
      }
      node = innerNode(sibling, node);
    } else {
      node = innerNode(node, sibling);
    }
    at >>>= 1;
    last >>>= 1;
  }
  return last === 0 && equalBytes(rootOf(count, node), root);
}
