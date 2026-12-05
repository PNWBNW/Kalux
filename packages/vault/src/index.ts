// @kalux/vault: the encrypted account store in the browser (IndexedDB). No network.
// The README says what is hashed, wrapped and bound, and what this does not protect against.

export { DB_NAME, VAULT_FORMAT, FORMAT_VERSION, ACCOUNT_ID_PREFIX, ACCOUNT_FILE_EXTENSION, ACCOUNT_FILE_FORMAT, MAX_COLLECTIONS, isCollectionName, isSlotLabel } from "./format";
export { KDF_ITERATIONS } from "./sealed";
export { VaultError, type VaultErrorCode } from "./errors";

export {
  ROLES,
  type Role,
  type RoleConflict,
  MIN_USERNAME_LENGTH,
  MAX_USERNAME_LENGTH,
  MAX_EMAIL_LENGTH,
  isRole,
  isUsername,
  normalizeUsername,
  vaultIdFor,
  roleConflict,
  mayCreateRole,
} from "./account_id";

export { MIN_NEW_PASSPHRASE, SUGGESTED_WORDS, type PassphraseCheck, type Strength, checkNewPassphrase, passphraseBits, suggestPassphrase } from "./passphrase";

export { type VaultOptions, type VaultContext, vaultContext } from "./context";
export { type Serialise, type LockManagerLike, createSerialiser } from "./locks";
export type { VaultStore, RememberedSession } from "./store";
export type { AccountRecord, BlobRow, KeySlots, MaterialSlot, PassphraseSlot, WrappedKey } from "./record";
export { IndexedDbStore } from "./store_indexeddb";
export { MemoryStore } from "./store_memory";

export type { VaultSession, VaultTransaction } from "./session";
export {
  type Credentials,
  type CreateResult,
  type UnlockResult,
  type UnlockAllResult,
  type NoMatch,
  type NewerVersion,
  type WeakPassphrase,
  createAccount,
  unlockAccount,
  unlockAll,
  changePassphrase,
  deleteAccount,
  rolesHeld,
  type RemoveUnreadableResult,
  removeUnreadableAccount,
} from "./accounts";

export { KEY_MATERIAL_BYTES, MAX_EXTERNAL_SLOTS, addRecoveryKey, removeRecoveryKey, resetWithRecoveryKey, addKeySlot, removeKeySlot, unlockWithKeySlot, describeKeySlots } from "./slots";
export { looksLikeRecoveryCode } from "./recovery_code";

export { REMEMBER_MS, CLOCK_SLACK_MS, rememberSession, resumeSession, noteSeen, forgetSession, logOut } from "./remember";

export { type ImportResult, type FileSecret, exportAccount, importAccount } from "./account_file";

export { type Persistence, type StorageManagerLike, persistence, requestPersistence } from "./persistence";
