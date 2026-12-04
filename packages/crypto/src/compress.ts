// ---------------------------------------------------------------------------
// Packing a message before it is sealed, and unpacking it after it is
// opened. Text shrinks to about a third under deflate, and a sealed message
// has to fit in a record on chain, so the smaller form wins.
//
//   packed = 0x00 ‖ bytes                               as it is
//          = 0x01 ‖ u32be(len bytes) ‖ deflate-raw(bytes)  deflated, when that is shorter
//
// Unpacking never trusts the stream. The stated length is checked against
// the limit before a single byte is inflated, the output is read in pieces
// and dropped the moment it passes the stated length, and it must come to
// exactly that length in the end. Nothing partial is ever returned.
//
// The deflate stream must end at its last byte. Some platforms (Node) ignore
// bytes after the end of a stream and others (browsers) refuse them, so
// unpack refuses them itself and a packed value reads the same everywhere.
//
// How much a hostile body can make the platform inflate before it is
// stopped depends on how the body is fed. A browser may inflate everything
// it is handed in one write before the reader gets a say, so the body is
// handed over SLICE_BYTES at a time, and the next slice is held back until
// the output of the one before has been read. Deflate grows a byte to 1032
// bytes at the very most, so what is inflated never passes the stated
// length by more than one slice's worth: about 1 MB (1024 x 1032 bytes).
//
// Uses the platform's CompressionStream and DecompressionStream.
// ---------------------------------------------------------------------------

import { type Bytes, concatBytes, copyBytes, readU32be, u32be } from "./bytes";
import { type Result, fail, ok } from "./errors";

const FORMAT = "deflate-raw";
const STORED = 0x00;
const DEFLATED = 0x01;
/** The marker and the four length bytes in front of a deflated body. */
const DEFLATED_HEADER = 5;

export type UnpackFailure = "too_large" | "bad_content";

/** How much of the input the stream is handed at a time. See the note on unpacking above. */
export const SLICE_BYTES = 1024;

/** Everything the stream gives for `input`, or null once it gives more than `limit` bytes or fails. */
async function through(stream: CompressionStream | DecompressionStream, input: Uint8Array, limit: number): Promise<Bytes | null> {
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  let stopped = false;
  // The stream gets copies, and they are its to read until it has finished: a write can settle before its bytes are used.
  const slices: Uint8Array[] = [];
  // One slice at a time: the stream takes the next only when the output of the last has been read below.
  const fed = (async (): Promise<boolean> => {
    for (let at = 0; at < input.length && !stopped; at += SLICE_BYTES) {
      const slice = copyBytes(input.subarray(at, at + SLICE_BYTES));
      slices.push(slice);
      await writer.write(slice);
    }
    if (stopped) return false;
    await writer.close();
    return true;
  })().catch(() => false);
  const chunks: Uint8Array[] = [];
  let total = 0;
  let complete = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
      if (total > limit) return null;
    }
    if (!(await fed)) return null;
    complete = true;
    return concatBytes(...chunks);
  } catch {
    return null;
  } finally {
    if (complete) {
      // The stream has ended, so it has read every slice and they can be overwritten.
      for (const slice of slices) slice.fill(0);
    } else {
      // Stop feeding first, then drop what the stream still holds. The rest of the input is never handed over.
      // The slices already handed over are left alone: a stream that was stopped may still be reading them.
      stopped = true;
      void reader.cancel().catch(() => undefined);
    }
    for (const chunk of chunks) chunk.fill(0);
  }
}

/** The shorter of the bytes as they are and the bytes deflated, with its marker in front. */
export async function pack(bytes: Uint8Array): Promise<Bytes> {
  // Deflate never needs to grow past this to be worth keeping.
  const deflated = await through(new CompressionStream(FORMAT), bytes, bytes.length);
  if (deflated === null) return concatBytes(new Uint8Array([STORED]), bytes);
  try {
    if (DEFLATED_HEADER + deflated.length >= 1 + bytes.length) return concatBytes(new Uint8Array([STORED]), bytes);
    return concatBytes(new Uint8Array([DEFLATED]), u32be(bytes.length), deflated);
  } finally {
    deflated.fill(0);
  }
}

/** The bytes `pack` was given, refused when they would be longer than `maxBytes`. */
export async function unpack(packed: Uint8Array, maxBytes: number): Promise<Result<Bytes, UnpackFailure>> {
  if (packed.length < 1) return fail("bad_content");
  if (packed[0] === STORED) {
    if (packed.length - 1 > maxBytes) return fail("too_large");
    return ok(copyBytes(packed.subarray(1)));
  }
  if (packed[0] !== DEFLATED || packed.length < DEFLATED_HEADER) return fail("bad_content");
  const stated = readU32be(packed, 1);
  if (stated > maxBytes) return fail("too_large");
  const stream = packed.subarray(DEFLATED_HEADER);
  const inflated = await through(new DecompressionStream(FORMAT), stream, stated);
  if (inflated === null) return fail("bad_content");
  if (inflated.length !== stated) {
    inflated.fill(0);
    return fail("bad_content");
  }
  // The last byte of a deflate stream always holds part of its end, so a stream that ends there
  // fails without it. If the stream still inflates to the stated length and closes without its
  // last byte, it ended earlier and what follows is extra.
  if (stream.length > 1) {
    const shorter = await through(new DecompressionStream(FORMAT), stream.subarray(0, -1), stated);
    if (shorter !== null) {
      const ended = shorter.length === stated;
      shorter.fill(0);
      if (ended) {
        inflated.fill(0);
        return fail("bad_content");
      }
    }
  }
  return ok(inflated);
}
