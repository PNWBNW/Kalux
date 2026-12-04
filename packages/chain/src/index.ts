// Reading Aleo through the explorer, the program table for each network, and the codecs for what
// Kalux puts on chain. What each export is for is in ../README.md.

export { ChainError, type ChainErrorCode, type Fail, type Ok, type Result } from "./result";

// Networks and the program table
export { DEFAULT_NETWORK, EXPLORER_ORIGINS, NETWORKS, type Network, type NetworkName, pickNetwork } from "./networks";
export { type Deployment, PROGRAM_NAMES, type ProgramName, isProgramName } from "./program_names";
export { type ProgramEntry, type ProgramTable, buildProgramTable, deployedProgramId, isDeployed, programEntry, programTable } from "./program_table";

// The explorer client
export { type Clock, systemClock } from "./clock";
export {
  type Absent,
  DEFAULT_BASE_DELAY_MS,
  DEFAULT_BREAKER_COOLDOWN_MS,
  DEFAULT_BREAKER_THRESHOLD,
  DEFAULT_CACHE_MS,
  DEFAULT_MAX_ATTEMPTS,
  DEFAULT_MAX_CACHE_ENTRIES,
  DEFAULT_MAX_CONCURRENT,
  DEFAULT_MAX_DELAY_MS,
  DEFAULT_MAX_RETRY_AFTER_MS,
  DEFAULT_TIMEOUT_MS,
  type Explorer,
  type ExplorerOptions,
  type FetchLike,
  MAX_BODY_BYTES,
  type MappingValue,
  type ProgramEdition,
  type ProgramText,
  type ReadFailure,
  type ReadFailureReason,
  type ReadKind,
  type ReadOptions,
  type ReadResult,
  type TransactionStatus,
  createExplorer,
} from "./explorer";
export { type PathFailure, isIdentifier, isProgramId } from "./explorer_paths";
export { backoffDelay, parseRetryAfter } from "./backoff";

// The pinned-edition check
export { type EditionCheck, type EditionCheckFailure, type EditionProblem, checkEditions } from "./edition_check";
export { sha256Hex } from "./sha256";

// Paged lists in mappings
export { type GapReason, type ListSource, type MappingListSpec, type Page, type PageEntry, type PageFailure, type PageOptions, mappingListSource, readPage } from "./paged_list";

// Aleo values
export { ADDRESS_LENGTH, isAddress, isTransactionId } from "./address";
export { CHUNK_LIMIT, FIELD_BYTES, FIELD_MODULUS, SCALAR_MODULUS } from "./field";
export {
  type IntegerType,
  type Literal,
  type LiteralFailure,
  type LiteralType,
  type NumberType,
  SIGNED_TYPES,
  type SignedType,
  UNSIGNED_TYPES,
  type UnsignedType,
  formatLiteral,
  numberLiteral,
  parseLiteral,
  rangeOf,
} from "./literal";
export { type AleoValue, MAX_ARRAY_ITEMS, MAX_STRUCT_MEMBERS, MAX_VALUE_CHARS, MAX_VALUE_DEPTH, type ValueFailure, type Visibility, formatValue, parseValue } from "./value";
export { type ShapeFailure, addressOf, boolOf, member, numberOf, numbersOf, smallIntegerOf } from "./value_read";

// The encodings
export { MAX_NAME_LENGTH, MIN_NAME_LENGTH, type NameFailure, fieldToName, isValidName, nameProblem, nameToField } from "./name";
export { MAX_PACKED_BYTES, MAX_PACKED_FIELDS, type PackFailure, type Packed, type UnpackFailure, fieldsFor, packBytes, unpackBytes } from "./packing";
export { type PublicKeyFailure, fieldsToPublicKey, publicKeyToFields } from "./public_key";
export { fieldsToLookupId, lookupIdToFields, lookupIdToU128s, u128sToLookupId } from "./lookup_id";
