// Key slots: the wrapped copies of an account's data key.
//
//   passphrase   wrapped under PBKDF2-SHA256(unlock secret, random salt, the record's rounds)
//   recovery     wrapped under HKDF-SHA256(the recovery key's 16 bytes, random salt, info)
//   ext.<label>  wrapped under HKDF-SHA256(32 bytes of key material from elsewhere, random salt, info)
//
// Every wrap is AES-256-GCM with a fresh nonce, bound to the vault id and the slot's name. The
// HKDF info is that same binding. A slot only ever holds the one data key: changing a passphrase
// or adding a slot wraps the key again and seals no data again.

import { type Bytes, fromBase64, randomBytes, toBase64 } from "./bytes";
import { FORMAT_VERSION, type SlotName, passphraseSlotAadAt, slotAad } from "./format";
import { type AccountRecord, type MaterialSlot, type PassphraseSlot, wrappedFromBytes, wrappedToBytes } from "./record";
import { SALT_BYTES, materialKey, passphraseKey, unwrapDataKey, wrapDataKey } from "./sealed";

/** The data key out of the passphrase slot, or null when the secret does not open it. */
export async function openPassphraseSlot(record: AccountRecord, secret: string, extractable: boolean): Promise<CryptoKey | null> {
  const slot = record.slots.passphrase;
  const salt = fromBase64(slot.kdf.salt);
  if (!salt) return null;
  const wrapping = await passphraseKey(secret, salt, slot.kdf.iterations);
  return unwrapDataKey(wrapping, wrappedToBytes(slot.wrapped), slotAad(record.id, "passphrase"), extractable);
}

/**
 * True when the unlock secret opens the passphrase slot of a record a newer format version wrote.
 * One key derivation, at the slot's own rounds (the caller tries only a slot at this version's
 * rounds, so the wait is the decoy's), as for a slot of this version; then the wrapped
 * key is tried under that version's associated data and under this version's (a newer version
 * may have kept the slot as it was). AES-GCM checks the tag, so true means the secret is right.
 * The key that comes out is dropped: this version cannot read what it seals.
 */
export async function opensNewerPassphraseSlot(vaultId: string, version: number, slot: PassphraseSlot, secret: string): Promise<boolean> {
  const salt = fromBase64(slot.kdf.salt);
  if (!salt) return false;
  const wrapping = await passphraseKey(secret, salt, slot.kdf.iterations);
  const wrapped = wrappedToBytes(slot.wrapped);
  for (const aad of [passphraseSlotAadAt(version, vaultId), passphraseSlotAadAt(FORMAT_VERSION, vaultId)]) {
    if (await unwrapDataKey(wrapping, wrapped, aad, false)) return true;
  }
  return false;
}

export async function makePassphraseSlot(vaultId: string, dataKey: CryptoKey, secret: string, iterations: number): Promise<PassphraseSlot> {
  const salt = randomBytes(SALT_BYTES);
  const wrapping = await passphraseKey(secret, salt, iterations);
  const wrapped = await wrapDataKey(wrapping, dataKey, slotAad(vaultId, "passphrase"));
  return { kdf: { name: "PBKDF2-SHA256", iterations, salt: toBase64(salt) }, wrapped: wrappedFromBytes(wrapped) };
}

/** The data key out of a slot keyed by random material, or null when the material is not that slot's. */
export async function openMaterialSlot(vaultId: string, slot: MaterialSlot, name: SlotName, material: Bytes, extractable: boolean): Promise<CryptoKey | null> {
  const salt = fromBase64(slot.kdf.salt);
  if (!salt) return null;
  const aad = slotAad(vaultId, name);
  return unwrapDataKey(await materialKey(material, salt, aad), wrappedToBytes(slot.wrapped), aad, extractable);
}

export async function makeMaterialSlot(vaultId: string, dataKey: CryptoKey, name: SlotName, material: Bytes, now: number): Promise<MaterialSlot> {
  const salt = randomBytes(SALT_BYTES);
  const aad = slotAad(vaultId, name);
  const wrapped = await wrapDataKey(await materialKey(material, salt, aad), dataKey, aad);
  return { kdf: { name: "HKDF-SHA256", salt: toBase64(salt) }, wrapped: wrappedFromBytes(wrapped), createdAt: now };
}
