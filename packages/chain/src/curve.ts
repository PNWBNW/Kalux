// The curve an Aleo address is a point on: the twisted Edwards curve over BLS12-377's scalar field,
// a * x^2 + y^2 = 1 + d * x^2 * y^2 with a = -1 and d = 3021. It has 4r points, r the scalar
// modulus, and an address is the x coordinate of a point in the subgroup of order r.
//
// `isSubgroupX` answers whether an x coordinate belongs to such a point, by the same test the
// network's own parser uses: recover y from x, take the smaller root, and compute the quartic
// character ((x - i) * (1 + y))^2 * (1 - d * x^2) raised to (p - 1) / 4, where i^2 = -1. The point
// or its partner (x, -y) is in the subgroup exactly when that is 1 or -1. The constants and the
// test are cited in ../README.md.

import { FIELD_MODULUS } from "./field";

const P = FIELD_MODULUS;
/** The curve's d. Its a is -1. */
export const EDWARDS_D = 3021n;
/** A square root of -1 in the field (i). */
export const SQRT_MINUS_ONE = 880904806456922042258150504921383618666682042621506879489n;

const mod = (a: bigint): bigint => {
  const r = a % P;
  return r < 0n ? r + P : r;
};

/** base^exp mod P, for exp >= 0. */
export function powMod(base: bigint, exp: bigint): bigint {
  let result = 1n;
  let b = mod(base);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % P;
    b = (b * b) % P;
    e >>= 1n;
  }
  return result;
}

/** P - 1 = Q * 2^S with Q odd. */
const [Q, S] = (() => {
  let q = P - 1n;
  let s = 0n;
  while ((q & 1n) === 0n) {
    q >>= 1n;
    s++;
  }
  return [q, s] as const;
})();

let nonResidue: bigint | undefined;
/** The smallest quadratic non-residue, found once. */
function findNonResidue(): bigint {
  if (nonResidue === undefined) {
    let z = 2n;
    while (powMod(z, (P - 1n) / 2n) !== P - 1n) z++;
    nonResidue = z;
  }
  return nonResidue;
}

/** A square root of `a` (Tonelli-Shanks), or null when `a` is not a square. */
export function sqrtMod(a: bigint): bigint | null {
  const n = mod(a);
  if (n === 0n) return 0n;
  if (powMod(n, (P - 1n) / 2n) !== 1n) return null;
  let m = S;
  let c = powMod(findNonResidue(), Q);
  let t = powMod(n, Q);
  let r = powMod(n, (Q + 1n) / 2n);
  while (t !== 1n) {
    let i = 0n;
    let t2 = t;
    while (t2 !== 1n) {
      t2 = (t2 * t2) % P;
      i++;
    }
    const b = powMod(c, 1n << (m - i - 1n));
    m = i;
    c = (b * b) % P;
    t = (t * c) % P;
    r = (r * b) % P;
  }
  return r;
}

/**
 * True when `x` (already below the field modulus) is the x coordinate of a point in the curve's
 * subgroup of order r. False for an x with no point on the curve, and for one whose points lie
 * outside the subgroup.
 */
export function isSubgroupX(x: bigint): boolean {
  if (x < 0n || x >= P) return false;
  const x2 = (x * x) % P;
  // y^2 = (a * x^2 - 1) / (d * x^2 - 1), with a = -1.
  const denominator = mod(EDWARDS_D * x2 - 1n);
  if (denominator === 0n) return false;
  const y2 = mod((P - x2 - 1n) * powMod(denominator, P - 2n));
  const root = sqrtMod(y2);
  if (root === null) return false;
  const y = root < P - root ? root : mod(P - root);
  const numerator = mod((x - SQRT_MINUS_ONE) * (1n + y));
  const character = powMod(mod(numerator * numerator * mod(1n - EDWARDS_D * x2)), (P - 1n) / 4n);
  return character === 1n || character === P - 1n;
}
