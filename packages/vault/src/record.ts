// The shapes that reach storage, and the checks that anything read back still has them.
//
// An account is kept as:
//   - one account record: the key slots (wrapped copies of the data key) and nothing of the data;
//   - one head row: the sealed list of the account's collections;
//   - one row per collection: its sealed contents.
//
// Nothing read from storage or from a file is trusted until it passes these checks; the
// ciphertexts inside are then proved by opening them.

import { type Bytes, copyOfBytes, fromBase64, toBase64 } from "./bytes";
import { VaultError } from "./errors";
import { FORMAT_VERSION, HEAD_ROW, VAULT_FORMAT, isRowId, isSlotLabel, isVaultId } from "./format";
import { DATA_KEY_BYTES, MAX_KDF_ITERATIONS, NONCE_BYTES, SALT_BYTES, type SealedBytes, TAG_BYTES } from "./sealed";

/** A wrapped copy of the data key, as base64. */
export type WrappedKey = { nonce: string; data: string };

/** The slot the unlock secret (username and passphrase) opens. */
export type PassphraseSlot = {
  kdf: { name: "PBKDF2-SHA256"; iterations: number; salt: string };
  wrapped: WrappedKey;
};

/** A slot opened by random key material: the recovery key, or material added from elsewhere. */
export type MaterialSlot = {
  kdf: { name: "HKDF-SHA256"; salt: string };
  wrapped: WrappedKey;
  /** When it was made, in milliseconds. */
  createdAt: number;
};

export type KeySlots = {
  passphrase: PassphraseSlot;
  recovery?: MaterialSlot;
  /** Slots added from other key material, by label. */
  external?: Record<string, MaterialSlot>;
};

export type AccountRecord = {
  format: typeof VAULT_FORMAT;
  version: typeof FORMAT_VERSION;
  id: string;
  /**
   * Changes on every change to the slots, so two changes cannot overwrite each other. It is a
   * counter kept on one device and nothing more: no key covers it, and a saved-account file's
   * value is never used.
   */
  rev: number;
  slots: KeySlots;
};

/** The highest revision a record may carry. Far more changes than a device will ever make, and far inside what a number holds exactly. */
export const MAX_REV = 2 ** 40;

/** The revision after `rev`. At the limit it starts again from 0: all it must do is differ from the one read. */
export const nextRev = (rev: number): number => (rev >= MAX_REV ? 0 : rev + 1);

/** One sealed row: the head, or one collection. */
export type BlobRow = { row: string; v: typeof FORMAT_VERSION; nonce: Bytes; data: Bytes };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const bytesOfLength = (value: unknown, length: number): boolean => fromBase64(value)?.length === length;

function isWrappedKey(value: unknown): value is WrappedKey {
  return isObject(value) && bytesOfLength(value.nonce, NONCE_BYTES) && bytesOfLength(value.data, DATA_KEY_BYTES + TAG_BYTES);
}

function isPassphraseSlot(value: unknown): value is PassphraseSlot {
  if (!isObject(value) || !isObject(value.kdf)) return false;
  const { name, iterations, salt } = value.kdf;
  return (
    name === "PBKDF2-SHA256" &&
    typeof iterations === "number" &&
    Number.isInteger(iterations) &&
    iterations >= 1 &&
    iterations <= MAX_KDF_ITERATIONS &&
    bytesOfLength(salt, SALT_BYTES) &&
    isWrappedKey(value.wrapped)
  );
}

function isMaterialSlot(value: unknown): value is MaterialSlot {
  if (!isObject(value) || !isObject(value.kdf)) return false;
  return value.kdf.name === "HKDF-SHA256" && bytesOfLength(value.kdf.salt, SALT_BYTES) && isWrappedKey(value.wrapped) && Number.isFinite(value.createdAt);
}

/** The value as an account record of this app, or null. A copy: the stored object is never handed on. */
export function parseAccountRecord(value: unknown): AccountRecord | null {
  if (!isObject(value) || value.format !== VAULT_FORMAT || value.version !== FORMAT_VERSION) return null;
  if (!isVaultId(value.id) || typeof value.rev !== "number" || !Number.isInteger(value.rev) || value.rev < 0 || value.rev > MAX_REV) return null;
  const slots = value.slots;
  if (!isObject(slots) || !isPassphraseSlot(slots.passphrase)) return null;
  if (slots.recovery !== undefined && !isMaterialSlot(slots.recovery)) return null;
  const external: Record<string, MaterialSlot> = {};
  if (slots.external !== undefined) {
    if (!isObject(slots.external)) return null;
    for (const [label, slot] of Object.entries(slots.external)) {
      if (!isSlotLabel(label) || !isMaterialSlot(slot)) return null;
      external[label] = copySlot(slot);
    }
  }
  const p = slots.passphrase;
  return {
    format: VAULT_FORMAT,
    version: FORMAT_VERSION,
    id: value.id,
    rev: value.rev,
    slots: {
      passphrase: { kdf: { name: "PBKDF2-SHA256", iterations: p.kdf.iterations, salt: p.kdf.salt }, wrapped: { nonce: p.wrapped.nonce, data: p.wrapped.data } },
      ...(slots.recovery === undefined ? {} : { recovery: copySlot(slots.recovery) }),
      ...(Object.keys(external).length === 0 ? {} : { external }),
    },
  };
}

/**
 * The record as it will be read back, or a thrown DAMAGED when it would not be. Every record is
 * passed through this on its way to the store, so nothing is stored that could not be opened
 * again.
 */
export function storableRecord(record: AccountRecord): AccountRecord {
  const checked = parseAccountRecord(record);
  if (!checked) throw new VaultError("DAMAGED", "The account's keys were not saved, because the new record would not open again");
  return checked;
}

/** True when the value says it is an account record of this app in a later format than this version reads. */
export function fromNewerVersion(value: unknown): boolean {
  return isObject(value) && value.format === VAULT_FORMAT && typeof value.version === "number" && Number.isInteger(value.version) && value.version > FORMAT_VERSION;
}

/**
 * True when the value is a stored row that says a later format than this version reads wrote it:
 * its `v` is a whole number above this one's. A newer version may write its rows in its own format
 * and leave the account record as it was, so a row of that kind marks the account as a newer
 * version's as surely as the record's own version does.
 */
export function rowFromNewerVersion(value: unknown): boolean {
  return isObject(value) && typeof value.v === "number" && Number.isInteger(value.v) && value.v > FORMAT_VERSION;
}

/**
 * What this version can check a passphrase against in a record a newer version wrote, or null.
 * Only a record that says it is a later version of this app's format, stored under `vaultId` and
 * naming that id, whose passphrase slot still has the shape this version reads (PBKDF2-SHA256, a
 * salt, a round count up to the cap, a wrapped key). Everything else in the record is ignored: this
 * version cannot read it and does not try. A newer record without such a slot gives null, and is
 * then answered as no account.
 */
export function newerPassphraseSlot(value: unknown, vaultId: string): { version: number; slot: PassphraseSlot } | null {
  if (!fromNewerVersion(value) || !isObject(value) || value.id !== vaultId || !isVaultId(value.id)) return null;
  const version = value.version as number;
  if (!Number.isSafeInteger(version) || !isObject(value.slots) || !isPassphraseSlot(value.slots.passphrase)) return null;
  const p = value.slots.passphrase;
  return { version, slot: { kdf: { name: "PBKDF2-SHA256", iterations: p.kdf.iterations, salt: p.kdf.salt }, wrapped: { nonce: p.wrapped.nonce, data: p.wrapped.data } } };
}

const copySlot = (s: MaterialSlot): MaterialSlot => ({
  kdf: { name: "HKDF-SHA256", salt: s.kdf.salt },
  wrapped: { nonce: s.wrapped.nonce, data: s.wrapped.data },
  createdAt: s.createdAt,
});

export const wrappedToBytes = (wrapped: WrappedKey): SealedBytes => ({ nonce: fromBase64(wrapped.nonce)!, data: fromBase64(wrapped.data)! });
export const wrappedFromBytes = (sealed: SealedBytes): WrappedKey => ({ nonce: toBase64(sealed.nonce), data: toBase64(sealed.data) });

const isRowName = (value: unknown): value is string => value === HEAD_ROW || isRowId(value);

/** The value as a sealed row with its bytes copied, or null. */
export function parseBlobRow(value: unknown): BlobRow | null {
  if (!isObject(value) || !isRowName(value.row) || value.v !== FORMAT_VERSION) return null;
  const nonce = copyOfBytes(value.nonce);
  const data = copyOfBytes(value.data);
  if (!nonce || !data || nonce.length !== NONCE_BYTES || data.length < TAG_BYTES) return null;
  return { row: value.row, v: FORMAT_VERSION, nonce, data };
}

/** A sealed row as it is written into a saved-account file: the bytes as base64. */
export type FileRow = { row: string; v: typeof FORMAT_VERSION; nonce: string; data: string };

export const rowToFile = (row: BlobRow): FileRow => ({ row: row.row, v: row.v, nonce: toBase64(row.nonce), data: toBase64(row.data) });

export function rowFromFile(value: unknown): BlobRow | null {
  if (!isObject(value)) return null;
  return parseBlobRow({ row: value.row, v: value.v, nonce: fromBase64(value.nonce), data: fromBase64(value.data) });
}
