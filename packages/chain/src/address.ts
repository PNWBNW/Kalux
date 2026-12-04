// Aleo addresses and transaction ids in their text forms.

import { bech32mDecode } from "./bech32m";
import { isSubgroupX } from "./curve";
import { FIELD_MODULUS, bytesToBigintLE } from "./field";

export const ADDRESS_PREFIX = "aleo";
export const TRANSACTION_PREFIX = "at";
/** `aleo1` and 58 characters. */
export const ADDRESS_LENGTH = 63;

/**
 * True when `text` is an Aleo address: `aleo1` and 58 lowercase bech32m characters, a valid
 * checksum, zero padding bits, and 32 bytes that read (little-endian) as the x coordinate of a
 * point in the curve's prime-order subgroup (curve.ts), the same test the network's own parser
 * applies. It says nothing about whether anyone holds the key to the address.
 */
export function isAddress(text: unknown): text is string {
  if (typeof text !== "string") return false;
  const bytes = bech32mDecode(text, ADDRESS_PREFIX, 32);
  if (bytes === null) return false;
  const x = bytesToBigintLE(bytes);
  return x < FIELD_MODULUS && isSubgroupX(x);
}

/** True when `text` is a transaction id: `at1` and 58 lowercase bech32m characters with a valid checksum. */
export function isTransactionId(text: unknown): text is string {
  if (typeof text !== "string") return false;
  const bytes = bech32mDecode(text, TRANSACTION_PREFIX, 32);
  return bytes !== null && bytesToBigintLE(bytes) < FIELD_MODULUS;
}
