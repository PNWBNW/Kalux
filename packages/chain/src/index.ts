// Reading Aleo through the explorer, the program table for each network, and the codecs for what
// Kalux puts on chain. What each export is for is in ../README.md.

export { ChainError, type ChainErrorCode, type Fail, type Ok, type Result } from "./result";

// Networks and the program table
export { DEFAULT_NETWORK, EXPLORER_ORIGINS, NETWORKS, type Network, type NetworkName, pickNetwork } from "./networks";
export { type Deployment, PROGRAM_NAMES, type ProgramName, isProgramName } from "./program_names";
export { CREDITS_PROGRAM_ID, type ProgramEntry, type ProgramTable, buildProgramTable, deployedProgramId, isDeployed, programEntry, programTable } from "./program_table";
export { FUNCTIONS, type FunctionName, type FunctionSpec, type InputEntry, type InputShape, RESERVE_BATCH, type InputSpec, functionNames, functionSpec, inputSpecs, leoType } from "./function_table";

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

// The program bindings: each function's inputs, the readers of public state, the letter records
export { JOBS_PROGRAM, LETTERS_PROGRAM, NAMES_PROGRAM } from "./program_names";
export { structKey } from "./explorer_paths";
export {
  type BadInput,
  type BadValue,
  type Call,
  type ChainContext,
  type MappingSpec,
  type NotDeployed,
  type ReaderFailure,
  type ReaderResult,
} from "./programs/binding";
export { NAME_KEY_TAG, keyLiteral, nameInput, nameKey, nameMappingKey } from "./programs/name_key";
export {
  BLOCKS_PER_DAY,
  KIND_BUSINESS,
  KIND_PERSON,
  NAME_INFO_STRUCT,
  NAMES_FUNCTIONS,
  NAMES_MAPPINGS,
  type NameInfo,
  type NamesCall,
  type NamesFunction,
  type NamesInputFailure,
  RELEASE_HOLD_BLOCKS,
  RELEASE_STRUCT,
  type Release,
  assertBusinessInputs,
  assertPersonInputs,
  claimReservedInputs,
  decodeNameInfo,
  decodeRelease,
  holdIsOver,
  openRegistrationInputs,
  readAccountKind,
  readNameInfo,
  readNameOf,
  readOwnerOf,
  readRegistrationOpen,
  readRelease,
  readReserved,
  readReservedFor,
  registerInputs,
  releaseInputs,
  reserveForInputs,
  reserveInputs,
  reserveManyInputs,
  unreserveInputs,
} from "./programs/names";
export {
  HELLO_BYTES,
  HELLO_FIELDS,
  HELLO_RECORD,
  type JoinFailure,
  LETTERS_FUNCTIONS,
  LETTER_BYTES,
  LETTER_FIELDS,
  LETTER_RECORD,
  type LetterPiece,
  type LettersCall,
  type LettersFunction,
  type LettersInputFailure,
  MAX_PAGED_BYTES,
  MAX_PAGES,
  PAGE_BYTES,
  PAGE_FIELDS,
  PAGE_RECORD,
  type RecordFailure,
  SEND_MANY_PLACES,
  ZERO_ADDRESS,
  decodeLetterRecord,
  helloInputs,
  joinPages,
  messageCalls,
  sendInputs,
  sendManyInputs,
  sendPageInputs,
  splitPages,
} from "./programs/letters";
export { BODY_BYTES, BODY_FIELDS, type ChainBody, type PackBodyFailure, type UnpackBodyFailure, preparePostingBody, readPostingBody } from "./programs/posting_body";
export {
  BODY_STRUCT,
  BUSINESS_SLOT_STRUCT,
  type ChainPosting,
  DEFAULT_OPEN_CAP,
  FACTS_STRUCT,
  HIRING_KEM_BYTES,
  HIRING_KEM_FIELDS,
  HIRING_KEM_STRUCT,
  JOBS_FUNCTIONS,
  JOBS_MAPPINGS,
  type JobSettings,
  type JobsCall,
  type JobsFunction,
  type JobsInputFailure,
  MAX_DAYS,
  MAX_OPEN_CAP,
  type NameCheck,
  type PostingKey,
  POSTING_KEY_STRUCT,
  POSTING_STRUCT,
  type PostingPageOptions,
  type PostingParts,
  type PostingReadOptions,
  STATUS_CLOSED,
  STATUS_OPEN,
  STATUS_REMOVED,
  businessSlotText,
  closeInputs,
  decodeBodyValue,
  decodeHiringKemValue,
  decodePostingKey,
  decodePostingValue,
  fieldToPostingId,
  hiringOfferOf,
  postInputs,
  postingIdToField,
  postingKeyText,
  postingStatusAt,
  readBoardCount,
  readBoardPage,
  readBusinessPostings,
  readJobSettings,
  readOpenCount,
  readPosting,
  removeInputs,
  setOpenCapInputs,
  setPostingFeeInputs,
  updateInputs,
} from "./programs/jobs";
