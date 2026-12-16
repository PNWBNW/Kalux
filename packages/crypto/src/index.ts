// Hashes, key agreement and the sealed envelope. No network, no storage.
// What each export is for, and how each value is built, is in ../README.md.

export { type Fail, type Ok, type Result, CryptoError, type CryptoErrorCode } from "./errors";

// Small utilities
export { type Bytes, compareBytes, concatBytes, equalBytes, randomBytes, utf8, utf8ToText } from "./bytes";
export { MAX_ENCODED_CHARS, fromBase64Url, fromHex, toBase64Url, toHex } from "./encoding";

// Domain tags and tagged hashing
export { TAGS, TAG_SHAPE, type Tag, type TagName, taggedHash } from "./tags";

// SHA3-256, for values an Aleo program also computes
export { SHA3_256_BYTES, sha3_256 } from "./sha3";

// Lookup ids
export { LOOKUP_ID_BYTES, MAX_COUNTER, PAIR_KEY_BYTES, type Side, type Slot, lookupId, otherSide } from "./lookup";

// The envelope
export {
  ENVELOPE_OVERHEAD,
  ENVELOPE_VERSION,
  GCM_TAG_BYTES,
  type JsonObject,
  MAX_ENVELOPE_BYTES,
  MAX_MESSAGE_BYTES,
  MAX_MESSAGE_DEPTH,
  NONCE_BYTES,
  type OpenFailure,
  type Sealed,
  open,
  seal,
} from "./envelope";

// Packing: the shorter of stored and deflated, unpacked within a limit
export { type UnpackFailure, pack, unpack } from "./compress";

// Key agreement
export { PUBLIC_KEY_BYTES, type PointFailure, isPublicKey, parsePublicKey } from "./point";
export { type KeyPair, type KeyPairKind, PRIVATE_SCALAR_BYTES, type SavedKeyPair, exportKeyPair, generateKeyPair, importKeyPair } from "./keys";
// derivePairKey (P-256 alone) stays inside the package: every conversation and application key is hybrid.
export { type AgreementFailure, MAX_CONTEXT_BYTES, type PairPurpose, sideOf } from "./agreement";

// The hybrid pair key: P-256 and ML-KEM together
export {
  HYBRID_ALG,
  HYBRID_ANSWER_BYTES,
  HYBRID_DEFAULT_ALG,
  HYBRID_OFFER_BYTES,
  type AnsweredOffer,
  type HybridAlg,
  type HybridFailure,
  type HybridPurpose,
  KEM_SEED_BYTES,
  MAX_HYBRID_BYTES,
  MAX_HYBRID_CONTEXT_BYTES,
  OFFER_TAG_BYTES,
  type ParsedAnswer,
  type ParsedOffer,
  answerOffer,
  answerOfferDerived,
  completeOffer,
  hybridOffer,
  hybridOfferBytes,
  newKemSeed,
  offerTag,
  parseAnswer,
  parseOffer,
} from "./hybrid";

// The application exchange
export {
  APPLICATION_OVERHEAD,
  MAX_APPLICATION_OVERHEAD,
  MARKER_SECRET_BYTES,
  MAX_POSTING_ID_BYTES,
  type OpenApplicationFailure,
  type OpenedApplication,
  type SealApplicationFailure,
  type SealedApplication,
  applicationLookupId,
  appliedMarker,
  openApplication,
  sealApplication,
} from "./application";

// Responding to an opportunity
export {
  ADDRESS_TEXT_BYTES,
  type HeldResponseKey,
  MAX_OPPORTUNITY_ID_BYTES,
  MAX_RESPONSE_OVERHEAD,
  type OpenResponseFailure,
  type OpenedResponse,
  RESPONSE_OVERHEAD,
  type SealResponseFailure,
  type SealedResponse,
  openResponse,
  opportunityLookupId,
  respondedMarker,
  sealResponse,
} from "./opportunity";

// The hand-off export: an accepted offer's terms, sealed for a partner app
export {
  HANDOFF_CODE_ALPHABET,
  HANDOFF_CODE_LENGTH,
  HANDOFF_EXPORT_HEADER_BYTES,
  HANDOFF_EXPORT_ROUNDS,
  HANDOFF_EXPORT_SIZES,
  HANDOFF_EXPORT_VERSION,
  HANDOFF_FILE_NONCE_BYTES,
  HANDOFF_FILE_SALT_BYTES,
  HANDOFF_LOCATOR_BYTES,
  HANDOFF_PADDED_SIZES,
  HANDOFF_TEXT_PREFIX,
  MAX_HANDOFF_TERMS_BYTES,
  type OpenHandoffFailure,
  canonicalHandoffCode,
  handoffExportText,
  handoffLocator,
  newHandoffCode,
  openHandoffExport,
  readHandoffExportText,
  sealHandoffExport,
  showHandoffCode,
} from "./handoff_export";
// handoffKeyBytes and sealHandoffExportWith stay inside the package: only the test vector names a code, salt or nonce.

// Canonical records, Merkle trees and selective disclosure
export { type FactRecord, type FactValue, MAX_RECORD_BYTES, MAX_RECORD_FIELDS, MAX_VALUE_BYTES, decodeRecord, encodeRecord } from "./canonical";
export { HASH_BYTES, MAX_LEAVES, MAX_PROOF_STEPS, merkleProof, merkleRoot, verifyMerkleProof } from "./merkle";
export {
  type DisclosedFact,
  type Disclosure,
  type DisclosureFailure,
  FACT_SALT_BYTES,
  FACT_SEED_BYTES,
  type FactCommitment,
  type VerifiedFact,
  commitFacts,
  discloseFacts,
  newFactSeed,
  verifyDisclosure,
} from "./disclosure";
