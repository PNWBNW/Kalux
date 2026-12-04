// What the composer shows as a person types: how many bytes of the limit the message uses, and
// whether it goes as one letter or as a page. Counted on the text as it will be kept (core's
// `cleanBlock`), in UTF-8 bytes, because the limit is in bytes: an accented letter takes two and
// many emoji take four.
//
// A sealed message of up to 992 bytes goes as one letter, and the program gives the sender a
// copy, which is how this account's other devices see it. A longer one goes as a page, and the
// program gives no copy of a page to its sender: the message reaches the other side, but this
// account's other devices never see it (README, Limits). Text is deflated before it is sealed when
// that is shorter, so the size is only known for sure once sealed; the composer counts the
// largest it can be, and says "letter" only when even that fits.

import { MAX_TEXT_BYTES, byteLength, cleanBlock } from "@kalux/core";
import { ENVELOPE_OVERHEAD, utf8 } from "@kalux/crypto";
import { LETTER_BYTES } from "@kalux/chain";

/** A message id as it is written in a message: 32 hex characters. */
const SAMPLE_ID = "0".repeat(32);

/** The largest envelope a text message of `text` seals into: the overhead, the packing's marker byte, and the message as JSON, not deflated. */
export function largestSealedSize(text: string): number {
  return ENVELOPE_OVERHEAD + 1 + utf8(JSON.stringify({ v: 1, id: SAMPLE_ID, kind: "text", body: { text } })).length;
}

export type Count = {
  /** UTF-8 bytes of the text as it will be kept. */
  readonly bytes: number;
  readonly limit: number;
  /** Bytes left; negative when over. */
  readonly left: number;
  readonly empty: boolean;
  readonly over: boolean;
  /** "letter" when it surely fits one letter (this account keeps a copy on chain); "maybe_page" when it may not. */
  readonly goes: "letter" | "maybe_page";
};

export function countText(typed: string): Count {
  const text = cleanBlock(typed);
  const bytes = byteLength(text);
  return {
    bytes,
    limit: MAX_TEXT_BYTES,
    left: MAX_TEXT_BYTES - bytes,
    empty: bytes === 0,
    over: bytes > MAX_TEXT_BYTES,
    goes: largestSealedSize(text) <= LETTER_BYTES ? "letter" : "maybe_page",
  };
}
