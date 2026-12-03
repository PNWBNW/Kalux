// ---------------------------------------------------------------------------
// Where the next message of a conversation will be found.
//
// A message travels as a private record, and the record carries a lookup id
// so the reader's app can pick "message n from the other side" out of
// everything its wallet returns. The id is a hash of the pair key, of who
// wrote the message and of a counter:
//
//   lookupId = taggedHash(TAGS.LOOKUP, pairKey(32), side(1), u32be(counter))
//
//   side = 0x01 when the writer holds the lower public key of the two,
//          0x02 when the writer holds the higher (see `sideOf`)
//
// Only the two holders of the pair key can compute it. To anyone else it is
// 32 bytes that say nothing about the pair, the writer or the counter, and
// two ids can't be tied to each other. The two sides count separately and
// their ids never meet, because the side is hashed in.
// ---------------------------------------------------------------------------

import { type Bytes, isBytes, u32be } from "./bytes";
import { CryptoError } from "./errors";
import { TAGS, taggedHash } from "./tags";

export const PAIR_KEY_BYTES = 32;
export const LOOKUP_ID_BYTES = 32;
/** The last counter a side can use: 4294967295. */
export const MAX_COUNTER = 0xffff_ffff;

/** Which of the two parties wrote a message: the holder of the lower public key, or of the higher. */
export type Side = "low" | "high";

/** One place in a conversation: the writer's side and that side's counter, from 0. */
export type Slot = { readonly writer: Side; readonly counter: number };

export const otherSide = (side: Side): Side => (side === "low" ? "high" : "low");

export function checkPairKey(pairKey: unknown): Uint8Array {
  if (!isBytes(pairKey) || pairKey.length !== PAIR_KEY_BYTES) {
    throw new CryptoError("bad_key", `A pair key is ${PAIR_KEY_BYTES} bytes`);
  }
  return pairKey;
}

/** The one byte a side is hashed as. */
export function sideByte(side: Side): Bytes {
  if (side === "low") return new Uint8Array([0x01]);
  if (side === "high") return new Uint8Array([0x02]);
  throw new CryptoError("bad_slot", "A side is low or high");
}

export function checkSlot(slot: Slot): Slot {
  if (typeof slot !== "object" || slot === null) throw new CryptoError("bad_slot", "A slot is a writer's side and a counter");
  sideByte(slot.writer);
  if (!Number.isInteger(slot.counter) || slot.counter < 0 || slot.counter > MAX_COUNTER) {
    throw new CryptoError("bad_slot", `A counter is a whole number from 0 to ${MAX_COUNTER}`);
  }
  return slot;
}

/** The lookup id of one slot of the conversation under `pairKey`. 32 bytes. */
export function lookupId(pairKey: Uint8Array, slot: Slot): Bytes {
  checkSlot(slot);
  return taggedHash(TAGS.LOOKUP, checkPairKey(pairKey), sideByte(slot.writer), u32be(slot.counter));
}
