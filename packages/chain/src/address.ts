// Aleo addresses and transaction ids in their text forms.

import { bech32mDecode } from "./bech32m";
import { FIELD_MODULUS, bytesToBigintLE } from "./field";

export const ADDRESS_PREFIX = "aleo";
export const TRANSACTION_PREFIX = "at";
/** `aleo1` and 58 characters. */
export const ADDRESS_LENGTH = 63;

/**
 * True when `text` is an Aleo address: `aleo1` and 58 lowercase bech32m characters, a valid
 * checksum, zero padding bits, and 32 bytes that read (little-endian) as a number below the field
 * modulus. It does not check that the number is the x coordinate of a point on the curve; the
 * network does that when the address is used.
 */
export function isAddress(text: unknown): text is string {
  if (typeof text !== "string") return false;
  const bytes = bech32mDecode(text, ADDRESS_PREFIX, 32);
  return bytes !== null && bytesToBigintLE(bytes) < FIELD_MODULUS;
}

/** True when `text` is a transaction id: `at1` and 58 lowercase bech32m characters with a valid checksum. */
export function isTransactionId(text: unknown): text is string {
  if (typeof text !== "string") return false;
  const bytes = bech32mDecode(text, TRANSACTION_PREFIX, 32);
  return bytes !== null && bytesToBigintLE(bytes) < FIELD_MODULUS;
}
