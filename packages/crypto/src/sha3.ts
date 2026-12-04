// SHA3-256 (FIPS 202) of a byte string, 32 bytes.
//
// Not for this package's own constructions, which hash with BLAKE3 under a tag (tags.ts). It is
// here for values that must equal a hash an Aleo program computes in its circuit: SHA3-256 is one
// of the hashes Leo offers (`SHA3_256::hash_to_bits_raw`) and one the browser can compute with
// what this package already depends on. `@kalux/chain` builds a name's key with it.

import { sha3_256 as nobleSha3 } from "@noble/hashes/sha3.js";
import { type Bytes, copyBytes, isBytes } from "./bytes";
import { CryptoError } from "./errors";

export const SHA3_256_BYTES = 32;

/** SHA3-256 of `bytes`. Throws only for something that is not bytes. */
export function sha3_256(bytes: Uint8Array): Bytes {
  if (!isBytes(bytes)) throw new CryptoError("bad_bytes", "SHA3-256 takes bytes");
  return copyBytes(nobleSha3(bytes));
}
