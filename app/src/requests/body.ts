// A request's body as the requests program holds it: at most 1,488 bytes. What goes in is core's
// request text (title, area, description: `encodeRequestText`), packed smaller first with crypto's
// `pack`, as a posting's body is:
//
//   packed = 0x00 ‖ text                                stored as it is, or
//          = 0x01 ‖ u32be(len text) ‖ deflate-raw(text)  deflated, when that is shorter
//
// The longest text core allows (1,747 bytes) fits only when it deflates to 1,482 bytes or fewer;
// ordinary words do, and a request that does not is refused before anything is signed. Unpacking
// is crypto's `unpack`, which refuses a stated length past core's largest text before inflating.
// The field of work is not in the body: it is the program's own input.

import { REQUEST_BODY_BYTES } from "@kalux/chain";
import { MAX_REQUEST_TEXT_BYTES, type RequestText, type RequestTextFailure, decodeRequestText, encodeRequestText } from "@kalux/core";
import { pack, unpack } from "@kalux/crypto";

export type PackFailure = "bad_text" | "too_long";

/** The body bytes for `post`, or why not: words the form would not take, or too long once packed. */
export async function packRequestBody(text: RequestText): Promise<{ ok: true; value: Uint8Array } | { ok: false; reason: PackFailure }> {
  const bytes = encodeRequestText(text);
  if (!bytes.ok) return bytes;
  const packed = await pack(bytes.value);
  return packed.length > REQUEST_BODY_BYTES ? { ok: false, reason: "too_long" } : { ok: true, value: packed };
}

/** A request's words from its body as read off chain. Never throws. */
export async function readRequestBody(body: Uint8Array): Promise<{ ok: true; value: RequestText } | { ok: false; reason: RequestTextFailure | "bad_packing" }> {
  try {
    const bytes = await unpack(body, MAX_REQUEST_TEXT_BYTES);
    if (!bytes.ok) return { ok: false, reason: bytes.reason === "too_large" ? "too_large" : "bad_packing" };
    return decodeRequestText(bytes.value);
  } catch {
    return { ok: false, reason: "bad_packing" };
  }
}
