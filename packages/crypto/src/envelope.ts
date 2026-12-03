// ---------------------------------------------------------------------------
// The sealed envelope: one message between the two holders of a pair key.
//
//   key      = HKDF-SHA256(ikm = pairKey, salt = utf8(TAGS.ENVELOPE_KEY),
//                          info = side(1))            -> AES-256-GCM
//   lookupId = see lookup.ts
//   aad      = utf8(TAGS.ENVELOPE_AAD) ‖ 0x00 ‖ version(1) ‖ lookupId(32)
//   packed   = see compress.ts, over the UTF-8 of JSON.stringify(message)
//   envelope = version(1) ‖ nonce(12) ‖ AES-256-GCM(key, nonce, packed, aad)
//
// The version is 0x01. The nonce is 12 fresh random bytes for every seal.
// The ciphertext ends with GCM's 16-byte tag. Each side seals under its own
// key, and the slot is in the associated data, so a message can't be opened
// as one from the other side or from another place in the conversation.
//
// `open` never throws. It returns the whole message or a reason, never a
// part of a message: nothing is unpacked until the tag has checked out,
// nothing is inflated past the size limit, and what comes out must be a
// JSON object.
//
// The key is a WebCrypto key that can't be exported. The pair key itself is
// plain bytes (the vault has to store it); this module copies nothing of it
// beyond the call.
// ---------------------------------------------------------------------------

import { type Bytes, concatBytes, copyBytes, isBytes, randomBytes, utf8, utf8ToText } from "./bytes";
import { pack, unpack } from "./compress";
import { CryptoError, type Result, fail, ok } from "./errors";
import { hkdfAesKey } from "./kdf";
import { LOOKUP_ID_BYTES, type Slot, checkPairKey, checkSlot, lookupId, sideByte } from "./lookup";
import { TAGS, tagBytes } from "./tags";

export const ENVELOPE_VERSION = 0x01;
export const NONCE_BYTES = 12;
export const GCM_TAG_BYTES = 16;
/** The version byte, the nonce and the tag: what an envelope adds to the packed message. */
export const ENVELOPE_OVERHEAD = 1 + NONCE_BYTES + GCM_TAG_BYTES;
/** The longest message, as UTF-8 JSON, that can be sealed, and the most `open` will ever inflate. */
export const MAX_MESSAGE_BYTES = 64 * 1024;
/** The longest envelope `open` looks at: a message of the full size, stored, with its marker. */
export const MAX_ENVELOPE_BYTES = ENVELOPE_OVERHEAD + 1 + MAX_MESSAGE_BYTES;

/** A message: a JSON object. What its fields mean is for the caller to check. */
export type JsonObject = { [key: string]: unknown };

export type Sealed = { readonly lookupId: Bytes; readonly envelope: Bytes };

export type OpenFailure =
  /** The call itself was wrong: a pair key of the wrong length, or a slot that isn't one. */
  | "bad_arguments"
  /** Not bytes, or too short to be an envelope. */
  | "malformed"
  /** Longer than any envelope this code makes, or stating a message past the size limit. */
  | "too_large"
  /** A version this code doesn't know. */
  | "unsupported_version"
  /** The wrong key, the wrong slot, or a byte changed on the way. */
  | "not_authentic"
  /** Sealed by a holder of the key, but not a packed JSON object. */
  | "bad_content";

const subtle = (): SubtleCrypto => globalThis.crypto.subtle;

function associatedData(id: Uint8Array): Bytes {
  return concatBytes(tagBytes(TAGS.ENVELOPE_AAD), new Uint8Array([0x00, ENVELOPE_VERSION]), id);
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The message as UTF-8 JSON, or a CryptoError when it isn't a JSON object or is too long. */
function encodeMessage(message: JsonObject): Bytes {
  if (!isJsonObject(message)) throw new CryptoError("bad_message", "A message is a JSON object");
  let text: string | undefined;
  try {
    text = JSON.stringify(message);
  } catch {
    text = undefined;
  }
  // A value with its own toJSON (a Date, say) can write itself as something other than an object.
  if (typeof text !== "string" || !text.startsWith("{")) throw new CryptoError("bad_message", "The message can't be written as a JSON object");
  let bytes: Bytes;
  try {
    bytes = utf8(text);
  } catch {
    throw new CryptoError("bad_message", "The message holds text that isn't well-formed Unicode");
  }
  if (bytes.length > MAX_MESSAGE_BYTES) throw new CryptoError("too_large", `A message can be ${MAX_MESSAGE_BYTES} bytes at most`);
  return bytes;
}

/** Seals a message under a ready key, bound to a lookup id. Shared by conversations and applications. */
export async function sealUnder(key: CryptoKey, id: Uint8Array, message: JsonObject): Promise<Bytes> {
  if (!isBytes(id) || id.length !== LOOKUP_ID_BYTES) throw new CryptoError("bad_slot", `A lookup id is ${LOOKUP_ID_BYTES} bytes`);
  const plain = encodeMessage(message);
  const packed = await pack(plain);
  const nonce = randomBytes(NONCE_BYTES);
  try {
    const sealed = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv: nonce, additionalData: associatedData(id), tagLength: GCM_TAG_BYTES * 8 }, key, packed));
    return concatBytes(new Uint8Array([ENVELOPE_VERSION]), nonce, sealed);
  } finally {
    plain.fill(0);
    packed.fill(0);
  }
}

/** Opens an envelope under a ready key and lookup id. Never throws. */
export async function openUnder(key: CryptoKey, id: Uint8Array, envelope: unknown): Promise<Result<JsonObject, OpenFailure>> {
  if (!isBytes(id) || id.length !== LOOKUP_ID_BYTES) return fail("bad_arguments");
  // Not even an empty packed message fits in less than this.
  if (!isBytes(envelope) || envelope.length < ENVELOPE_OVERHEAD + 1) return fail("malformed");
  if (envelope.length > MAX_ENVELOPE_BYTES) return fail("too_large");
  if (envelope[0] !== ENVELOPE_VERSION) return fail("unsupported_version");
  const nonce = copyBytes(envelope.subarray(1, 1 + NONCE_BYTES));
  const sealed = copyBytes(envelope.subarray(1 + NONCE_BYTES));
  let packed: Bytes;
  try {
    packed = new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: nonce, additionalData: associatedData(id), tagLength: GCM_TAG_BYTES * 8 }, key, sealed));
  } catch {
    return fail("not_authentic");
  }
  try {
    const plain = await unpack(packed, MAX_MESSAGE_BYTES);
    if (!plain.ok) return fail(plain.reason);
    try {
      const text = utf8ToText(plain.value);
      if (text === null) return fail("bad_content");
      let message: unknown;
      try {
        message = JSON.parse(text);
      } catch {
        return fail("bad_content");
      }
      return isJsonObject(message) ? ok(message) : fail("bad_content");
    } finally {
      plain.value.fill(0);
    }
  } catch {
    return fail("bad_content");
  } finally {
    packed.fill(0);
  }
}

/** The key one side of a conversation seals under. Not extractable. */
function envelopeKey(pairKey: Uint8Array, slot: Slot): Promise<CryptoKey> {
  return hkdfAesKey(pairKey, TAGS.ENVELOPE_KEY, sideByte(slot.writer));
}

/**
 * Seals `message` as the one at `slot` of the conversation under `pairKey`.
 * Returns the envelope and the lookup id it is to be sent under. Throws a
 * CryptoError for a bad key or slot, a message that isn't a JSON object, or
 * one longer than MAX_MESSAGE_BYTES.
 */
export async function seal(pairKey: Uint8Array, slot: Slot, message: JsonObject): Promise<Sealed> {
  const id = lookupId(pairKey, slot);
  const key = await envelopeKey(pairKey, slot);
  return { lookupId: id, envelope: await sealUnder(key, id, message) };
}

/**
 * Opens an envelope as the message at `slot` of the conversation under
 * `pairKey`: `slot.writer` is the side that wrote it, so a reader passes the
 * other party's side. Never throws; see OpenFailure for the reasons.
 */
export async function open(pairKey: Uint8Array, slot: Slot, envelope: unknown): Promise<Result<JsonObject, OpenFailure>> {
  let id: Bytes;
  let key: CryptoKey;
  try {
    checkPairKey(pairKey);
    checkSlot(slot);
    id = lookupId(pairKey, slot);
    key = await envelopeKey(pairKey, slot);
  } catch {
    return fail("bad_arguments");
  }
  try {
    return await openUnder(key, id, envelope);
  } catch {
    return fail("malformed");
  }
}
