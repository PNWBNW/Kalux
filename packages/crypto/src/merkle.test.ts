import { describe, expect, it } from "vitest";
import { concatBytes, copyBytes, randomBytes, u32be } from "./bytes";
import { toHex } from "./encoding";
import { CryptoError } from "./errors";
import { MAX_PROOF_STEPS, merkleProof, merkleRoot, verifyMerkleProof } from "./merkle";
import { TAGS, taggedHash } from "./tags";

const item = (n: number) => taggedHash(TAGS.FACT_LEAF, u32be(n));
const items = (count: number) => Array.from({ length: count }, (_, i) => item(i));
const leaf = (x: Uint8Array) => taggedHash(TAGS.MERKLE_LEAF, x);
const node = (l: Uint8Array, r: Uint8Array) => taggedHash(TAGS.MERKLE_NODE, l, r);
const root = (count: number, top: Uint8Array) => taggedHash(TAGS.MERKLE_ROOT, u32be(count), top);
const bad = (run: () => unknown) => {
  try {
    run();
  } catch (e) {
    return e instanceof CryptoError ? e.code : `not a CryptoError: ${String(e)}`;
  }
  return "no error";
};

describe("merkleRoot", () => {
  it("is built as written, for one, two, three and five items", () => {
    const [a, b, c, d, e] = items(5) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array];
    expect(toHex(merkleRoot([a]))).toBe(toHex(root(1, leaf(a))));
    expect(toHex(merkleRoot([a, b]))).toBe(toHex(root(2, node(leaf(a), leaf(b)))));
    // Three: the third leaf has no partner and moves up as it is.
    expect(toHex(merkleRoot([a, b, c]))).toBe(toHex(root(3, node(node(leaf(a), leaf(b)), leaf(c)))));
    // Five: the fifth leaf moves up twice.
    const left = node(node(leaf(a), leaf(b)), node(leaf(c), leaf(d)));
    expect(toHex(merkleRoot([a, b, c, d, e]))).toBe(toHex(root(5, node(left, leaf(e)))));
  });

  it("changes when any item changes, when two swap places, and when one is added or dropped", () => {
    const base = items(6);
    const roots = new Set([toHex(merkleRoot(base))]);
    for (let i = 0; i < base.length; i++) {
      const changed = [...base];
      changed[i] = item(100 + i);
      roots.add(toHex(merkleRoot(changed)));
    }
    roots.add(toHex(merkleRoot([base[1], base[0], ...base.slice(2)] as Uint8Array[])));
    roots.add(toHex(merkleRoot(base.slice(0, 5))));
    roots.add(toHex(merkleRoot([...base, item(6)])));
    expect(roots.size).toBe(1 + 6 + 3);
  });

  it("doesn't give a list the same root as the list with its last item repeated", () => {
    const [a, b, c] = items(3) as [Uint8Array, Uint8Array, Uint8Array];
    expect(toHex(merkleRoot([a, b, c]))).not.toBe(toHex(merkleRoot([a, b, c, c])));
    expect(toHex(merkleRoot([a]))).not.toBe(toHex(merkleRoot([a, a])));
  });

  it("is not the item itself, even for a single item", () => {
    const a = item(0);
    expect(toHex(merkleRoot([a]))).not.toBe(toHex(a));
    expect(toHex(merkleRoot([a]))).not.toBe(toHex(leaf(a)));
  });

  it("refuses no items, and an item that isn't 32 bytes", () => {
    expect(bad(() => merkleRoot([]))).toBe("bad_leaves");
    expect(bad(() => merkleRoot([new Uint8Array(31)]))).toBe("bad_leaves");
    expect(bad(() => merkleRoot([item(0), new Uint8Array(64)]))).toBe("bad_leaves");
    expect(bad(() => merkleRoot([item(0), "x" as never]))).toBe("bad_leaves");
    expect(bad(() => merkleRoot("items" as never))).toBe("bad_leaves");
  });

  it("refuses a list with a hole in it, wherever the hole is, and builds no proof from one", () => {
    const [a, b, c] = items(3) as [Uint8Array, Uint8Array, Uint8Array];
    const holed: Uint8Array[][] = [[a, , c] as never, [, b, c] as never, [a, b, ,] as never, new Array(3)];
    for (const list of holed) {
      expect(list.length).toBe(3);
      expect(bad(() => merkleRoot(list))).toBe("bad_leaves");
      expect(bad(() => merkleProof(list, 0))).toBe("bad_leaves");
    }
    // A hole is not "no partner": the list with the hole closed up has its own root.
    expect(bad(() => merkleRoot([a, c]))).toBe("no error");
  });
});

describe("merkleProof and verifyMerkleProof", () => {
  it("verify every item of every tree from 1 to 40 items", () => {
    for (let count = 1; count <= 40; count++) {
      const list = items(count);
      const top = merkleRoot(list);
      for (let index = 0; index < count; index++) {
        const path = merkleProof(list, index);
        expect(path.length).toBeLessThanOrEqual(Math.ceil(Math.log2(count)) || 0);
        expect(verifyMerkleProof(list[index], index, count, path, top), `item ${index} of ${count}`).toBe(true);
      }
    }
  });

  it("verify in larger trees, at the edges", () => {
    for (const count of [255, 256, 257, 1000]) {
      const list = items(count);
      const top = merkleRoot(list);
      for (const index of [0, 1, count - 2, count - 1, Math.floor(count / 2)]) {
        expect(verifyMerkleProof(list[index], index, count, merkleProof(list, index), top)).toBe(true);
      }
    }
  });

  it("fail for a changed item", () => {
    const list = items(7);
    const top = merkleRoot(list);
    const path = merkleProof(list, 3);
    expect(verifyMerkleProof(item(99), 3, 7, path, top)).toBe(false);
    const oneBit = copyBytes(list[3] as Uint8Array);
    oneBit[31] = (oneBit[31] ?? 0) ^ 1;
    expect(verifyMerkleProof(oneBit, 3, 7, path, top)).toBe(false);
  });

  it("fail for a wrong root", () => {
    const list = items(7);
    const path = merkleProof(list, 3);
    expect(verifyMerkleProof(list[3], 3, 7, path, merkleRoot(items(8)))).toBe(false);
    expect(verifyMerkleProof(list[3], 3, 7, path, randomBytes(32))).toBe(false);
    const oneBit = copyBytes(merkleRoot(list));
    oneBit[0] = (oneBit[0] ?? 0) ^ 0x80;
    expect(verifyMerkleProof(list[3], 3, 7, path, oneBit)).toBe(false);
  });

  it("fail for the right item at the wrong index, in every tree from 2 to 20 items", () => {
    for (let count = 2; count <= 20; count++) {
      const list = items(count);
      const top = merkleRoot(list);
      for (let index = 0; index < count; index++) {
        const path = merkleProof(list, index);
        for (let claimed = 0; claimed < count; claimed++) {
          if (claimed !== index) expect(verifyMerkleProof(list[index], claimed, count, path, top), `${index} as ${claimed} of ${count}`).toBe(false);
        }
      }
    }
  });

  it("fail for the wrong count, in every tree from 1 to 20 items", () => {
    for (let count = 1; count <= 20; count++) {
      const list = items(count);
      const top = merkleRoot(list);
      for (let index = 0; index < count; index++) {
        const path = merkleProof(list, index);
        for (const claimed of [count - 1, count + 1, count * 2, 65536]) {
          expect(verifyMerkleProof(list[index], index, claimed, path, top)).toBe(false);
        }
      }
    }
  });

  it("fail for a changed, missing, extra or reordered step", () => {
    const list = items(11);
    const top = merkleRoot(list);
    const path = merkleProof(list, 5);
    expect(path.length).toBe(4);
    for (let step = 0; step < path.length; step++) {
      const changed = path.map(copyBytes);
      (changed[step] as Uint8Array)[0] = ((changed[step] as Uint8Array)[0] ?? 0) ^ 1;
      expect(verifyMerkleProof(list[5], 5, 11, changed, top)).toBe(false);
      expect(verifyMerkleProof(list[5], 5, 11, [...path.slice(0, step), ...path.slice(step + 1)], top)).toBe(false);
    }
    expect(verifyMerkleProof(list[5], 5, 11, [...path, item(0)], top)).toBe(false);
    expect(verifyMerkleProof(list[5], 5, 11, [...path].reverse(), top)).toBe(false);
    expect(verifyMerkleProof(list[5], 5, 11, [], top)).toBe(false);
  });

  it("fail for a leaf-as-node forgery: an inner node passed off as an item of a smaller tree", () => {
    const [a, b, c, d] = items(4) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
    const top = merkleRoot([a, b, c, d]);
    const ab = node(leaf(a), leaf(b));
    const cd = node(leaf(c), leaf(d));
    // Without the leaf tag and the count in the root, "ab" would pass as item 0 of the two-item list [ab, cd].
    expect(verifyMerkleProof(ab, 0, 2, [cd], top)).toBe(false);
    expect(verifyMerkleProof(ab, 0, 4, [cd], top)).toBe(false);
    expect(verifyMerkleProof(cd, 1, 2, [ab], top)).toBe(false);
    expect(verifyMerkleProof(cd, 1, 4, [ab], top)).toBe(false);
    // Nor do the raw leaf hashes pass as items.
    expect(verifyMerkleProof(leaf(a), 0, 4, [leaf(b), cd], top)).toBe(false);
    // And the honest proof still does.
    expect(verifyMerkleProof(a, 0, 4, [leaf(b), cd], top)).toBe(true);
  });

  it("fail for a node-as-leaf forgery: two child hashes passed off as one 64-byte item", () => {
    const [a, b, c, d] = items(4) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
    const top = merkleRoot([a, b, c, d]);
    const cd = node(leaf(c), leaf(d));
    expect(verifyMerkleProof(concatBytes(leaf(a), leaf(b)), 0, 2, [cd], top)).toBe(false);
    expect(verifyMerkleProof(concatBytes(leaf(a), leaf(b)), 0, 4, [cd], top)).toBe(false);
  });

  it("fail for a subtree passed off as the whole tree, and for the bare top node as a root", () => {
    const eight = items(8);
    const four = eight.slice(0, 4);
    const [a, b, c, d] = four as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
    // The left half of the tree of eight is the tree of four, without its count.
    const bareTop = node(node(leaf(a), leaf(b)), node(leaf(c), leaf(d)));
    expect(toHex(merkleRoot(four))).not.toBe(toHex(bareTop));
    expect(verifyMerkleProof(a, 0, 4, merkleProof(four, 0), bareTop)).toBe(false);
    // A proof inside the tree of four doesn't verify against the root of eight, and the reverse.
    expect(verifyMerkleProof(a, 0, 4, merkleProof(four, 0), merkleRoot(eight))).toBe(false);
    expect(verifyMerkleProof(a, 0, 8, merkleProof(four, 0), merkleRoot(eight))).toBe(false);
    expect(verifyMerkleProof(a, 0, 8, merkleProof(eight, 0), merkleRoot(four))).toBe(false);
  });

  it("return false, never an error, for anything of the wrong shape", () => {
    const list = items(4);
    const top = merkleRoot(list);
    const path = merkleProof(list, 1);
    expect(verifyMerkleProof(list[1], 1, 4, path, top)).toBe(true);
    const cases: unknown[][] = [
      [null, 1, 4, path, top],
      ["item", 1, 4, path, top],
      [new Uint8Array(31), 1, 4, path, top],
      [list[1], -1, 4, path, top],
      [list[1], 4, 4, path, top],
      [list[1], 1.5, 4, path, top],
      [list[1], "1", 4, path, top],
      [list[1], 1, 0, path, top],
      [list[1], 1, 65537, path, top],
      [list[1], 1, Number.NaN, path, top],
      [list[1], 1, 4, null, top],
      [list[1], 1, 4, "path", top],
      [list[1], 1, 4, [path[0], new Uint8Array(31)], top],
      [list[1], 1, 4, [path[0], "x"], top],
      [list[1], 1, 4, Array.from({ length: MAX_PROOF_STEPS + 1 }, () => item(0)), top],
      [list[1], 1, 4, path, null],
      [list[1], 1, 4, path, new Uint8Array(33)],
    ];
    for (const [a, b, c, d, e] of cases) expect(verifyMerkleProof(a, b, c, d, e)).toBe(false);
  });

  it("return false, never an error, for a path with a hole in it", () => {
    // A hole survives a structured clone, so a path that came through postMessage or IndexedDB can have one.
    const two = items(2);
    expect(verifyMerkleProof(two[0], 0, 2, new Array(1), merkleRoot(two))).toBe(false);
    for (const count of [4, 5, 8, 9]) {
      const list = items(count);
      const top = merkleRoot(list);
      for (let index = 0; index < count; index++) {
        const path = merkleProof(list, index);
        expect(verifyMerkleProof(list[index], index, count, structuredClone(path), top)).toBe(true);
        for (let hole = 0; hole < path.length; hole++) {
          const holed = [...path];
          delete holed[hole];
          expect(holed.length).toBe(path.length);
          expect(verifyMerkleProof(list[index], index, count, holed, top)).toBe(false);
          expect(verifyMerkleProof(list[index], index, count, structuredClone(holed), top)).toBe(false);
        }
      }
    }
  });

  it("refuse to build a proof for an index that isn't there", () => {
    const list = items(4);
    for (const index of [-1, 4, 1.5, Number.NaN]) expect(bad(() => merkleProof(list, index))).toBe("bad_index");
  });

  it("show nothing but hashes of the other items", () => {
    const list = items(8);
    const path = merkleProof(list, 2);
    const shown = Buffer.concat(path);
    for (let i = 0; i < 8; i++) if (i !== 2) expect(shown.includes(Buffer.from(list[i] as Uint8Array))).toBe(false);
  });
});
