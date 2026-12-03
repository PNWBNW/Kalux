// ---------------------------------------------------------------------------
// For tests only. A stand-in for DecompressionStream that inflates the way
// Chromium's does, and counts what it inflates.
//
// Node's own DecompressionStream stops inflating part way through a chunk
// when nobody is reading. Chromium's does not: it inflates the whole of each
// written chunk and queues all the output before the reader can say stop. A
// test of the decompression limit that runs only against Node's stream
// passes whether or not the package limits anything.
//
// This stand-in behaves like the browser. Each write is inflated to the end
// with node:zlib, every byte of output is counted and queued at once, and
// the next write is taken only when the queue has been read, as the Streams
// standard has it. `counts.produced` is then the number of bytes a hostile
// body made the platform inflate, which is the thing the limit is about.
//
// One difference from the browser: node:zlib inflates on another thread, so
// a write is still being inflated after the code under test has walked away
// from the stream. Wait for `idle()` before reading the counts.
// ---------------------------------------------------------------------------

import { createInflateRaw } from "node:zlib";

export type InflateCounts = {
  /** How many streams were made. */
  streams: number;
  /** How many chunks were written to them. */
  writes: number;
  /** The most bytes one write handed over. */
  largestWrite: number;
  /** How many bytes came out of the inflater, whether or not anyone read them. */
  produced: number;
};

export const newInflateCounts = (): InflateCounts => ({ streams: 0, writes: 0, largestWrite: 0, produced: 0 });

export type EagerInflate = {
  /** The class to put in place of globalThis.DecompressionStream. Only "deflate-raw" is known. */
  readonly Stream: typeof DecompressionStream;
  readonly counts: InflateCounts;
  /** Settles once every write handed to any of the streams has been inflated to its end, read or not. */
  readonly idle: () => Promise<void>;
};

export function eagerInflate(): EagerInflate {
  const counts = newInflateCounts();
  const working = new Set<Promise<void>>();
  const idle = async (): Promise<void> => {
    while (working.size > 0) await Promise.all([...working]);
  };
  class EagerDecompressionStream {
    readonly readable: ReadableStream<Uint8Array>;
    readonly writable: WritableStream<Uint8Array>;

    constructor(format: string) {
      if (format !== "deflate-raw") throw new TypeError("The stand-in inflates deflate-raw only");
      counts.streams++;
      const inflater = createInflateRaw();
      // The inflater reports a bad stream as an event, with a write or the end still waiting on it.
      let failure: Error | undefined;
      let waiting: ((error: Error) => void) | undefined;
      inflater.on("error", (error) => {
        failure = error;
        waiting?.(error);
      });
      const step = (run: (done: () => void) => void): Promise<void> => {
        const settled = new Promise<void>((resolve, reject) => {
          if (failure !== undefined) return reject(failure);
          waiting = reject;
          run(resolve);
        });
        // Kept until it settles, whether or not the stream's owner is still waiting for it.
        const tracked = settled.then(
          () => undefined,
          () => undefined,
        );
        working.add(tracked);
        void tracked.then(() => working.delete(tracked));
        return settled;
      };
      const pair = new TransformStream<Uint8Array, Uint8Array>({
        start(controller) {
          // A listener for "data" keeps the inflater running to the end of what it was given.
          inflater.on("data", (piece: Uint8Array) => {
            counts.produced += piece.length;
            try {
              controller.enqueue(new Uint8Array(piece));
            } catch {
              // The reader has gone. The bytes were still inflated, and still count.
            }
          });
        },
        transform(chunk) {
          counts.writes++;
          counts.largestWrite = Math.max(counts.largestWrite, chunk.length);
          return step((done) => inflater.write(chunk, (error) => (error ? undefined : done())));
        },
        flush() {
          return step((done) => {
            inflater.once("end", done);
            inflater.end();
          });
        },
      });
      this.readable = pair.readable;
      this.writable = pair.writable;
    }
  }
  return { Stream: EagerDecompressionStream as unknown as typeof DecompressionStream, counts, idle };
}
