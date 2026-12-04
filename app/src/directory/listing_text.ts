// A listing's words as the listings program holds them. Core writes the body (headline, area,
// description; `encodeListingBody`), crypto's `pack` makes it smaller, and the result must fit the
// program's body of 1,488 bytes; chain's builder then cuts it into fields. Reading goes back the
// same way and refuses anything crypto's unpack or core's body decoder refuses. Either packing is
// accepted, even the stored form of words that would deflate shorter: deflate's output differs
// between implementations, so insisting on this browser's own would refuse honest listings.
//
//   packed = 0x00 ‖ body                                stored as it is, or
//          = 0x01 ‖ u32be(len body) ‖ deflate-raw(body)  deflated, when that is shorter
//
// The largest body core allows is 1,747 bytes, so a listing near every limit fits only when it
// deflates; ordinary text does, and one that does not is refused before anything is signed.

import { LISTING_BODY_BYTES } from "@kalux/chain";
import { type ListingBody, MAX_LISTING_BODY_BYTES, decodeListingBody, encodeListingBody } from "@kalux/core";
import { pack, unpack } from "@kalux/crypto";

export type PackedText = { readonly ok: true; readonly bytes: Uint8Array } | { readonly ok: false; readonly reason: "bad_text" | "too_long" };

/** The bytes `publish` and `update` take for these words, or why they cannot go. */
export async function packListingText(text: ListingBody): Promise<PackedText> {
  const body = encodeListingBody(text);
  if (!body.ok) return { ok: false, reason: "bad_text" };
  const packed = await pack(body.value);
  return packed.length > LISTING_BODY_BYTES ? { ok: false, reason: "too_long" } : { ok: true, bytes: packed };
}

export type ReadText = { readonly ok: true; readonly text: ListingBody } | { readonly ok: false; readonly reason: string };

/** The words of a listing read off chain (chain's `ChainListing.body`). Never throws. */
export async function readListingText(packed: Uint8Array): Promise<ReadText> {
  try {
    const bytes = await unpack(packed, MAX_LISTING_BODY_BYTES);
    if (!bytes.ok) return { ok: false, reason: "bad_packing" };
    const body = decodeListingBody(bytes.value);
    return body.ok ? { ok: true, text: body.value } : { ok: false, reason: body.reason };
  } catch {
    return { ok: false, reason: "bad_packing" };
  }
}
