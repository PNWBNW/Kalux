// Kalux's own names for everything this package stores or binds, and the one place the
// associated data of a ciphertext is built.
//
// Every ciphertext is sealed with associated data made of these lines, joined by a newline:
//
//   kalux-vault
//   v1
//   <vault id>
//   <purpose>          head | data | slot
//   <name>             the collection (data) or the slot (slot); absent for the head
//
// None of the parts can hold a newline (each is checked against a strict pattern), so two
// different sets of parts never give the same bytes. A ciphertext made for one account, one
// collection, one slot or one format version does not open as another.

import { type Bytes, utf8 } from "./bytes";
import { VaultError } from "./errors";

/** The tag at the front of every ciphertext's associated data, and the format name of an account record. */
export const VAULT_FORMAT = "kalux-vault";
/** The version of the sealed format. It is part of the associated data, so a change makes old and new unmixable. */
export const FORMAT_VERSION = 1;
/** The IndexedDB database. */
export const DB_NAME = "kalux";
export const DB_VERSION = 1;
/** What every account id starts with, and the domain of the hash it ends with. */
export const ACCOUNT_ID_PREFIX = "kalux:acct:v1:";
/** The format name inside a saved-account file. */
export const ACCOUNT_FILE_FORMAT = "kalux-account";
export const ACCOUNT_FILE_VERSION = 1;
/** The extension of a saved-account file. */
export const ACCOUNT_FILE_EXTENSION = ".kalux";

/** The row every account's head is kept in. Collection rows have random ids. */
export const HEAD_ROW = "head";
/** The most collections one account may hold: the head lists them all and is sealed again on every write. */
export const MAX_COLLECTIONS = 2048;

const VAULT_ID = /^kalux:acct:v1:[0-9a-f]{32}$/;
const COLLECTION_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const SLOT_LABEL = /^[a-z0-9][a-z0-9-]{0,31}$/;
const ROW_ID = /^[0-9a-f]{32}$/;

export const isVaultId = (value: unknown): value is string => typeof value === "string" && VAULT_ID.test(value);
export const isCollectionName = (value: unknown): value is string => typeof value === "string" && COLLECTION_NAME.test(value);
// A label is used as a property name in the account record, so a name every object already has is not one.
export const isSlotLabel = (value: unknown): value is string => typeof value === "string" && SLOT_LABEL.test(value) && !(value in {});
/** A collection row's id: 32 hex characters, never "head". */
export const isRowId = (value: unknown): value is string => typeof value === "string" && ROW_ID.test(value);

export function assertCollectionName(name: string): void {
  if (!isCollectionName(name)) {
    throw new VaultError("BAD_NAME", "A collection name is 1 to 64 lower-case letters, digits, dots, dashes or underscores, starting with a letter or digit");
  }
}

export function assertSlotLabel(label: string): void {
  if (!isSlotLabel(label)) {
    throw new VaultError("BAD_NAME", "A key slot label is 1 to 32 lower-case letters, digits or dashes, starting with a letter or digit");
  }
}

/** The slots a copy of the data key can be wrapped in. An added slot is named "ext." and its label. */
export type SlotName = "passphrase" | "recovery" | `ext.${string}`;

export const externalSlotName = (label: string): SlotName => {
  assertSlotLabel(label);
  return `ext.${label}`;
};

function lines(vaultId: string, ...parts: string[]): Bytes {
  if (!isVaultId(vaultId)) throw new VaultError("DAMAGED", "That is not an account id of this app");
  return utf8([VAULT_FORMAT, `v${FORMAT_VERSION}`, vaultId, ...parts].join("\n"));
}

/** Associated data of an account's head. */
export const headAad = (vaultId: string): Bytes => lines(vaultId, "head");

/** Associated data of one collection's ciphertext. */
export function dataAad(vaultId: string, collection: string): Bytes {
  assertCollectionName(collection);
  return lines(vaultId, "data", collection);
}

/** Associated data of one wrapped copy of the data key. Also the HKDF info of a slot keyed by random material. */
export const slotAad = (vaultId: string, slot: SlotName): Bytes => lines(vaultId, "slot", slot);

/** The name every write of one account is serialised under, in this tab and across tabs. */
export const lockName = (vaultId: string): string => `${VAULT_FORMAT}:${vaultId}`;
