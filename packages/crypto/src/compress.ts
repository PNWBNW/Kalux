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
// exactly that length in the end. So a small packed value can't be made to
// fill memory (a decompression bomb), and nothing partial is ever returned.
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

/** Everything the stream gives for `input`, or null once it gives more than `limit` bytes or fails. */
async function through(stream: CompressionStream | DecompressionStream, input: Uint8Array, limit: number): Promise<Bytes | null> {
  const writer = stream.writable.getWriter();
  // Written without waiting: the stream takes input only as fast as its output is read below.
  const written = writer.write(copyBytes(input)).then(() => writer.close()).then(
    () => true,
    () => false,
  );
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) {
        // Stop here. The rest of the output is never produced, and the write above is left to fail on its own.
        void reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  if (!(await written)) return null;
  return concatBytes(...chunks);
}

/** The shorter of the bytes as they are and the bytes deflated, with its marker in front. */
export async function pack(bytes: Uint8Array): Promise<Bytes> {
  const stored = concatBytes(new Uint8Array([STORED]), bytes);
  // Deflate never needs to grow past this to be worth keeping.
  const deflated = await through(new CompressionStream(FORMAT), bytes, bytes.length);
  if (deflated === null || DEFLATED_HEADER + deflated.length >= stored.length) return stored;
  return concatBytes(new Uint8Array([DEFLATED]), u32be(bytes.length), deflated);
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
  const inflated = await through(new DecompressionStream(FORMAT), packed.subarray(DEFLATED_HEADER), stated);
  if (inflated === null || inflated.length !== stated) return fail("bad_content");
  return ok(inflated);
}
