// ---------------------------------------------------------------------------
// Every domain tag this package uses, and the one way to hash under a tag.
//
// A tag names what a hash or a derived key is for. Two values made under
// different tags can never be confused with each other, and a value made by
// any other app, under any other tag, can never verify, open or collide
// here. Each tag reads KALUX::<PURPOSE>::v1, where <PURPOSE> is the tag's
// name in the table below. A change to how a value is built gets a new tag
// (v2), never a quiet change under the old one.
//
// No tag is written out anywhere else in the package: other modules name a
// tag as TAGS.<NAME> (a test reads the sources to hold that).
//
//   taggedHash(tag, f1, ..., fn) =
//     BLAKE3( utf8(tag) ‖ 0x00 ‖ u32be(len f1) ‖ f1 ‖ ... ‖ u32be(len fn) ‖ fn )
//
// 32 bytes. No tag holds a zero byte, so the 0x00 ends the tag, and every
// field carries its length, so no two different lists of fields give the
// same input.
// ---------------------------------------------------------------------------

import { blake3 } from "@noble/hashes/blake3.js";
import { type Bytes, concatBytes, copyBytes, isBytes, u32be, utf8 } from "./bytes";
import { CryptoError } from "./errors";

export const TAGS = {
  /** HKDF salt: the AES-256-GCM key one side of a conversation seals under. */
  ENVELOPE_KEY: "KALUX::ENVELOPE_KEY::v1",
  /** First bytes of an envelope's associated data. */
  ENVELOPE_AAD: "KALUX::ENVELOPE_AAD::v1",
  /** Where a message of a conversation is found. */
  LOOKUP: "KALUX::LOOKUP::v1",
  /** HKDF salt: the pair key of two accounts that talk. */
  CONVERSATION_PAIR: "KALUX::CONVERSATION_PAIR::v1",
  /** HKDF salt: the hybrid (P-256 and ML-KEM) pair key of two accounts that talk. */
  HYBRID_CONVERSATION_PAIR: "KALUX::HYBRID_CONVERSATION_PAIR::v1",
  /** HKDF salt: the hybrid (P-256 and ML-KEM) pair key of an application and a posting's hiring key. */
  HYBRID_APPLICATION_PAIR: "KALUX::HYBRID_APPLICATION_PAIR::v1",
  /** HKDF salt: the randomness of a responder's ML-KEM encapsulation, from its P-256 scalar and the offer. */
  HYBRID_ENCAPS: "KALUX::HYBRID_ENCAPS::v1",
  /** HKDF salt: the AES-256-GCM key an application is sealed under. */
  APPLICATION_KEY: "KALUX::APPLICATION_KEY::v1",
  /** Where every application to one posting is addressed. */
  APPLICATION_LOOKUP: "KALUX::APPLICATION_LOOKUP::v1",
  /** An applicant's own note that they applied to a posting. */
  APPLIED_MARKER: "KALUX::APPLIED_MARKER::v1",
  /** The salt of one fact, from the seed of its commitment. */
  FACT_SALT: "KALUX::FACT_SALT::v1",
  /** One salted fact. */
  FACT_LEAF: "KALUX::FACT_LEAF::v1",
  /** A leaf of a Merkle tree. */
  MERKLE_LEAF: "KALUX::MERKLE_LEAF::v1",
  /** An inner node of a Merkle tree. */
  MERKLE_NODE: "KALUX::MERKLE_NODE::v1",
  /** The root of a Merkle tree, with its leaf count. */
  MERKLE_ROOT: "KALUX::MERKLE_ROOT::v1",
  /** Prefix of a business mark's evidence commitment, hashed with SHA3-256 (not `taggedHash`): `@kalux/core`, business_mark.ts. */
  MARK_EVIDENCE: "KALUX::MARK_EVIDENCE::v1",
  /** A worker's holder commitment: the address text of their account and the lock of a secret only they hold. */
  CREDENTIAL_HOLDER: "KALUX::CREDENTIAL_HOLDER::v1",
  /** A credential's id: the issuer's address text, the holder commitment and the root of the facts. */
  CREDENTIAL_ID: "KALUX::CREDENTIAL_ID::v1",
  /** The lock of a holder commitment: a hash of the worker's secret alone, which is all of it the issuer is given. */
  CREDENTIAL_SECRET: "KALUX::CREDENTIAL_SECRET::v1",
  /** HKDF salt: the hybrid (P-256 and ML-KEM) pair key of a response and an opportunity's response key. */
  HYBRID_OPPORTUNITY_PAIR: "KALUX::HYBRID_OPPORTUNITY_PAIR::v1",
  /** HKDF salt: the AES-256-GCM key a response to an opportunity is sealed under. */
  OPPORTUNITY_KEY: "KALUX::OPPORTUNITY_KEY::v1",
  /** Where every response to one poster's opportunities is addressed. */
  OPPORTUNITY_LOOKUP: "KALUX::OPPORTUNITY_LOOKUP::v1",
  /** A responder's own note that it responded to an opportunity. */
  RESPONDED_MARKER: "KALUX::RESPONDED_MARKER::v1",
  /** Prefix of an offer's terms hash, hashed with SHA3-256 (not `taggedHash`): `@kalux/core`, terms.ts. */
  TERMS: "KALUX::TERMS::v1",
  /** The PBKDF2 salt of a hand-off export's key, before a zero byte and the file's salt (handoff_export.ts). */
  HANDOFF_EXPORT: "KALUX::HANDOFF_EXPORT::v1",
  /** Prefix of a hand-off export's locator, hashed with SHA3-256 (not `taggedHash`): handoff_export.ts. */
  HANDOFF_LOCATOR: "KALUX::HANDOFF_LOCATOR::v1",
} as const;

export type TagName = keyof typeof TAGS;
export type Tag = (typeof TAGS)[TagName];

/** The shape every tag has. */
export const TAG_SHAPE = /^KALUX::[A-Z][A-Z0-9_]*::v[1-9][0-9]*$/;

const KNOWN: ReadonlySet<string> = new Set(Object.values(TAGS));

/** A tag's UTF-8 bytes, for use as a KDF salt. Throws for a string that isn't one of this package's tags. */
export function tagBytes(tag: Tag): Bytes {
  if (typeof tag !== "string" || !KNOWN.has(tag)) throw new CryptoError("bad_tag", "That isn't one of this app's domain tags");
  return utf8(tag);
}

/** BLAKE3 over a tag and a list of fields (the construction is at the top of this file). 32 bytes. */
export function taggedHash(tag: Tag, ...fields: readonly Uint8Array[]): Bytes {
  const parts: Uint8Array[] = [tagBytes(tag), new Uint8Array([0x00])];
  for (const field of fields) {
    if (!isBytes(field)) throw new CryptoError("bad_bytes", "A hashed field must be bytes");
    parts.push(u32be(field.length), field);
  }
  const input = concatBytes(...parts);
  try {
    return copyBytes(blake3(input));
  } finally {
    // A field may be a key; don't leave a second copy of it behind.
    input.fill(0);
  }
}
