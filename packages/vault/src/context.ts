// What every call needs and a test wants to replace: the store, the clock, the cost of the
// passphrase's key derivation, and how writes are serialised.

import { type Serialise, tabSerialiser } from "./locks";
import { KDF_ITERATIONS, MAX_KDF_ITERATIONS } from "./sealed";
import type { VaultStore } from "./store";

export type VaultOptions = {
  store: VaultStore;
  /** The time now, in milliseconds. Defaults to the device's clock. */
  now?: () => number;
  /** PBKDF2 rounds for new passphrase slots. Leave it alone outside tests: the default is 600,000. */
  iterations?: number;
  /** How writes to one account are serialised. Defaults to one queue for this tab plus Web Locks across tabs. */
  serialise?: Serialise;
};

export type VaultContext = Readonly<Required<VaultOptions>>;

export function vaultContext(options: VaultOptions): VaultContext {
  const iterations = options.iterations ?? KDF_ITERATIONS;
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_KDF_ITERATIONS) throw new RangeError("iterations is out of range");
  return Object.freeze({
    store: options.store,
    now: options.now ?? (() => Date.now()),
    iterations,
    serialise: options.serialise ?? tabSerialiser,
  });
}
