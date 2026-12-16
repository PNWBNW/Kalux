// The Shield wallet: connecting, and the one path every on-chain write is signed through (rule
// K-09). What each export is for is in ../README.md.

// Connecting
export { type Connection, type ConnectionOptions, type ConnectionSnapshot, DEFAULT_LOOK_FOR_MS, type DecryptChoice, type ShieldState, type ShieldStatus, createConnection, grantedPrograms } from "./connection";
// The real adapter is made inside ShieldProvider and is not handed out: the only way to ask it
// for a write is sendWrite.
export { SHIELD_RELAY_URL, SHIELD_SITE_URL, type ShieldAdapterOptions, type ShieldRoute, isPhone, shieldRoute } from "./shield";
export { type ShieldPort, addressOf, onNetwork, walletNetworkOf } from "./port";

// The one write path
export { type CheckOptions, type CheckedRequest, type Refusal, type RefusalReason, type WriteDeps, type WriteOptions, type WriteRequest, type WriteResult, type WriteStage, MAX_RECORD_INPUTS, RECORD_MESSAGE_WITHHELD, checkRequest, sendWrite, walletIsAsking, whenWalletAnswers } from "./send";
export { DEFAULT_FIRST_DELAY_MS, DEFAULT_MAX_DELAY_MS, DEFAULT_TIME_LIMIT_MS, DEFAULT_WALLET_TIMEOUT_MS, type FollowDeps, type FollowOptions, type FollowResult, type UnknownWhy, followTransaction } from "./send_follow";
// The function table lives in @kalux/chain (rule K-09); handed on here so a caller of the write path needs one import.
export { FUNCTIONS, type FunctionName, type FunctionSpec, type InputShape, type RecordShape, functionNames, functionSpec, isRecordShape } from "@kalux/chain";
export { type InputCheck, type InputProblem, type RecordInput, type RecordProblem, type RecordTextCheck, type ShieldRecord, checkInputs, checkRecordInput, checkRecordText, fitsShape, mentionsRecord, recordTextLimit } from "./inputs";
export { RECORD_REFUSAL_WORDS, recordRefusalWords } from "./record_words";
export { FEE_CHOICES, type FeeChoice, isFeeChoice } from "./fee";

// Signing a message, reading records
export { type SignResult, signMessage } from "./sign";
export { type RecordStatus, type RecordsOptions, type RecordsResult, readRecords, spendableRecords } from "./records";

// React
export { ShieldProvider, type ShieldProviderProps, type UseShield, type UseWrite, type UseWriteStage, useShield, useWrite } from "./provider";

// The fake wallet, for tests
export { type FakeCalls, type FakeRecord, type FakeScript, type FakeShield, type HeldRecord, type Scripted, createFakeShield } from "./fake_wallet";
