// What every call needs and a test wants to replace: the store, the clock and how writes are
// serialised.
//
// The cost of the passphrase's key derivation is not among them. An app cannot set it: every
// context it can make, or write out by hand, derives with KDF_ITERATIONS rounds.

import { type Serialise, tabSerialiser } from "./locks";
import { KDF_ITERATIONS, MAX_KDF_ITERATIONS } from "./sealed";
import type { VaultStore } from "./store";

export type VaultOptions = {
  store: VaultStore;
  /** The time now, in milliseconds. Defaults to the device's clock. */
  now?: () => number;
  /** How writes to one account are serialised. Defaults to one queue for this tab plus Web Locks across tabs. */
  serialise?: Serialise;
};

export type VaultContext = Readonly<Required<VaultOptions>>;

export function vaultContext(options: VaultOptions): VaultContext {
  return Object.freeze({
    store: options.store,
    now: options.now ?? (() => Date.now()),
    serialise: options.serialise ?? tabSerialiser,
  });
}

// The contexts this package's own tests made with fewer rounds, so a test run stays quick. The
// map is private to this file, and the one function that adds to it is not exported from
// index.ts, the only entry the package offers. A property on a context is never read for this.
const testRounds = new WeakMap<VaultContext, number>();

/** The PBKDF2 rounds for a new passphrase slot and for a decoy: KDF_ITERATIONS for every context an app can make. */
export const kdfRounds = (ctx: VaultContext): number => testRounds.get(ctx) ?? KDF_ITERATIONS;

/** A context with other rounds. For this package's tests only: index.ts does not export it, and no shipped file calls it. */
export function contextWithTestRounds(options: VaultOptions, iterations: number): VaultContext {
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_KDF_ITERATIONS) throw new RangeError("iterations is out of range");
  const ctx = vaultContext(options);
  testRounds.set(ctx, iterations);
  return ctx;
}
