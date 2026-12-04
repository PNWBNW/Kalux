import { deflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type EagerInflate, eagerInflate, newInflateCounts } from "../test-support/eager_inflate";
import { concatBytes, copyBytes, randomBytes, u32be, utf8 } from "./bytes";
import { SLICE_BYTES, pack, unpack } from "./compress";
import { toHex } from "./encoding";

const LIMIT = 64 * 1024;
const MB = 1024 * 1024;
/** Deflate grows one byte to 1032 at the very most, so this is the most one slice of a body can inflate to. */
const MOST_PER_SLICE = SLICE_BYTES * 1032;
const deflated = (bytes: Uint8Array) => new Uint8Array(deflateRawSync(bytes));
const stating = (stated: number, body: Uint8Array) => concatBytes(new Uint8Array([0x01]), u32be(stated), body);

describe("pack and unpack", () => {
  it("round trips short and long input", async () => {
    for (const input of [new Uint8Array(0), utf8("{}"), utf8("short"), utf8("the same words ".repeat(300)), randomBytes(5000)]) {
      const back = await unpack(await pack(input), LIMIT);
      expect(back.ok && [...back.value]).toEqual([...input]);
    }
  });

  it("stores what doesn't shrink, with the marker 0x00", async () => {
    const input = randomBytes(300);
    const packed = await pack(input);
    expect(packed[0]).toBe(0x00);
    expect(packed.length).toBe(input.length + 1);
    expect((await pack(new Uint8Array(0))).length).toBe(1);
  });

  it("deflates what does shrink, with the marker 0x01 and the length in front", async () => {
    const input = utf8("the same words ".repeat(300));
    const packed = await pack(input);
    expect(packed[0]).toBe(0x01);
    expect([...packed.subarray(1, 5)]).toEqual([...u32be(input.length)]);
    expect(packed.length).toBeLessThan(input.length / 10);
  });

  it("never returns a packed value longer than the stored form", async () => {
    for (let n = 0; n < 40; n++) {
      const input = utf8("ab".repeat(n));
      expect((await pack(input)).length).toBeLessThanOrEqual(input.length + 1);
    }
  });
});

describe("unpack refuses", () => {
  it("a bomb that states its real size: 50 MB of zeros in 50 KB", async () => {
    const size = 50 * 1024 * 1024;
    const body = deflated(new Uint8Array(size));
    expect(body.length).toBeLessThan(60 * 1024);
    const result = await unpack(concatBytes(new Uint8Array([0x01]), u32be(size), body), LIMIT);
    expect(result).toEqual({ ok: false, reason: "too_large" });
  });

  it("a bomb that lies about its size", async () => {
    const body = deflated(new Uint8Array(50 * MB));
    expect(await unpack(stating(100, body), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    expect(await unpack(stating(LIMIT, body), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
  });

  it("a stated length just over the limit, and accepts one exactly at it", async () => {
    const atLimit = new Uint8Array(LIMIT);
    const over = new Uint8Array(LIMIT + 1);
    const packedAt = concatBytes(new Uint8Array([0x01]), u32be(LIMIT), deflated(atLimit));
    const packedOver = concatBytes(new Uint8Array([0x01]), u32be(LIMIT + 1), deflated(over));
    const good = await unpack(packedAt, LIMIT);
    expect(good.ok && good.value.length).toBe(LIMIT);
    expect(await unpack(packedOver, LIMIT)).toEqual({ ok: false, reason: "too_large" });
  });

  it("stored bytes past the limit", async () => {
    expect(await unpack(concatBytes(new Uint8Array([0x00]), new Uint8Array(101)), 100)).toEqual({ ok: false, reason: "too_large" });
    const exact = await unpack(concatBytes(new Uint8Array([0x00]), new Uint8Array(100)), 100);
    expect(exact.ok && exact.value.length).toBe(100);
  });

  it("a stream that inflates to more or less than it states", async () => {
    const input = utf8("the same words ".repeat(100));
    const body = deflated(input);
    for (const stated of [input.length - 1, input.length + 1, 0]) {
      expect(await unpack(concatBytes(new Uint8Array([0x01]), u32be(stated), body), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    }
    const good = await unpack(concatBytes(new Uint8Array([0x01]), u32be(input.length), body), LIMIT);
    expect(good.ok).toBe(true);
  });

  it("a cut-off stream, a stream of noise, and no stream at all", async () => {
    const input = utf8("the same words ".repeat(100));
    const body = deflated(input);
    const head = concatBytes(new Uint8Array([0x01]), u32be(input.length));
    expect(await unpack(concatBytes(head, body.subarray(0, body.length - 3)), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    expect(await unpack(concatBytes(head, new Uint8Array([0xff, 0xff, 0xff, 0xff])), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    expect(await unpack(head, LIMIT)).toEqual({ ok: false, reason: "bad_content" });
  });

  it("a stream with all its data and no end: a block that isn't the last, and then nothing", async () => {
    const input = utf8("the same words ".repeat(100));
    const length = input.length;
    // One stored block, marked as not final, holding everything.
    const block = concatBytes(new Uint8Array([0x00, length & 255, length >> 8, ~length & 255, (~length >> 8) & 255]), input);
    expect(await unpack(stating(length, block), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    // The same block marked final is a whole stream.
    block[0] = 0x01;
    const whole = await unpack(stating(length, block), LIMIT);
    expect(whole.ok && toHex(whole.value)).toBe(toHex(input));
  });

  it("any byte after the end of the stream, though Node's own stream would ignore it", async () => {
    for (const input of [utf8("the same words ".repeat(100)), new Uint8Array(0), utf8("a"), randomBytes(3000)]) {
      const body = deflated(input);
      expect(await unpack(stating(input.length, body), LIMIT), "the stream alone").toMatchObject({ ok: true });
      for (const extra of [[0x00], [0xde, 0xad, 0xbe, 0xef], [...body]]) {
        expect(await unpack(stating(input.length, concatBytes(body, new Uint8Array(extra))), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
      }
      // Stated as longer, so that the extra bytes would have to count.
      expect(await unpack(stating(input.length + 4, concatBytes(body, new Uint8Array(4))), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    }
  });

  it("accepts every stream pack makes, to its last byte", async () => {
    for (let n = 0; n < 60; n++) {
      const input = utf8("word ".repeat(n * 7) + "x".repeat(n));
      const back = await unpack(await pack(input), LIMIT);
      expect(back.ok && toHex(back.value)).toBe(toHex(input));
    }
  });

  it("an unknown marker, a header cut short, and nothing", async () => {
    expect(await unpack(new Uint8Array([0x02, 1, 2, 3, 4, 5]), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    expect(await unpack(new Uint8Array([0x7b, 0x7d]), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    expect(await unpack(new Uint8Array([0x01, 0, 0]), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    expect(await unpack(new Uint8Array(0), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
  });
});

// The tests above run against Node's own stream, which stops inflating by
// itself when nobody reads. A browser's does not, so the limit is measured
// here against a stand-in that inflates every write to the end and counts
// the bytes (see ../test-support/eager_inflate.ts).
describe("how much a hostile body gets inflated, on a stream that inflates like a browser's", () => {
  let inflate: EagerInflate;
  const bomb = deflated(new Uint8Array(50 * MB));
  /** The counts, once everything handed to the stand-in has been inflated to its end. */
  const counted = async () => {
    await inflate.idle();
    return inflate.counts;
  };

  beforeEach(() => {
    inflate = eagerInflate();
    vi.stubGlobal("DecompressionStream", inflate.Stream);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("the stand-in really does inflate all of one write: 50 MB from one 50 KB chunk, after a single read", async () => {
    const stream = new DecompressionStream("deflate-raw");
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();
    const written = writer.write(copyBytes(bomb));
    const first = await reader.read();
    expect(first.value?.length).toBeLessThanOrEqual(LIMIT);
    await reader.cancel();
    await written.catch(() => undefined);
    expect((await counted()).produced).toBe(50 * MB);
  });

  it("a bomb stating 100 bytes: no more than one slice of it is inflated", async () => {
    expect(await unpack(stating(100, bomb), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    const counts = await counted();
    expect(counts.streams).toBe(1);
    expect(counts.produced).toBeGreaterThan(100);
    expect(counts.produced).toBeLessThanOrEqual(100 + MOST_PER_SLICE);
    expect(counts.writes).toBe(1);
  });

  it("a bomb stating the largest length allowed: no more than the limit and one slice", async () => {
    expect(await unpack(stating(LIMIT, bomb), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    const counts = await counted();
    expect(counts.produced).toBeGreaterThan(LIMIT);
    expect(counts.produced).toBeLessThanOrEqual(LIMIT + MOST_PER_SLICE);
    expect(counts.writes).toBeLessThanOrEqual(2);
  });

  it("a bomb that starts out like an honest message: the same bound", async () => {
    // 24 KB that only halves, so many slices go by before the zeros begin.
    const slow = concatBytes(utf8(toHex(randomBytes(12 * 1024))), new Uint8Array(30 * MB));
    const body = deflated(slow);
    expect(body.length).toBeLessThan(LIMIT);
    expect(await unpack(stating(LIMIT, body), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    const counts = await counted();
    expect(counts.writes).toBeGreaterThan(10);
    expect(counts.produced).toBeLessThanOrEqual(LIMIT + MOST_PER_SLICE);
  });

  it("a bomb that states its real size: nothing is inflated at all", async () => {
    expect(await unpack(stating(50 * MB, bomb), LIMIT)).toEqual({ ok: false, reason: "too_large" });
    expect(await counted()).toEqual(newInflateCounts());
  });

  it("the body goes in one slice at a time, however long it is", async () => {
    await unpack(stating(LIMIT, bomb), LIMIT);
    const honest = utf8(toHex(randomBytes(30 * 1024)));
    await unpack(await pack(honest), LIMIT);
    expect((await counted()).largestWrite).toBe(SLICE_BYTES);
  });

  it("honest bodies still come back whole, short and long, in one slice and in many", async () => {
    const inputs = [utf8("the same words ".repeat(300)), new Uint8Array(LIMIT), utf8(toHex(randomBytes(30 * 1024))), utf8("{}".repeat(40))];
    for (const input of inputs) {
      const packed = await pack(input);
      expect(packed[0]).toBe(0x01);
      const back = await unpack(packed, LIMIT);
      expect(back.ok && toHex(back.value)).toBe(toHex(input));
    }
    // Nothing honest is inflated past its own length, in either pass: the second, without the
    // stream's last byte, checks that nothing follows the end of the stream.
    const counts = await counted();
    const total = inputs.reduce((sum, input) => sum + input.length, 0);
    expect(counts.streams).toBe(2 * inputs.length);
    expect(counts.produced).toBeGreaterThan(total);
    expect(counts.produced).toBeLessThanOrEqual(2 * total);
    expect(counts.writes).toBeGreaterThan(inputs.length + 10);
  });

  it("a stream that is cut off, or says more or less than it holds, is refused here too", async () => {
    const input = utf8("the same words ".repeat(100));
    const body = deflated(input);
    expect(await unpack(stating(input.length, body.subarray(0, body.length - 3)), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    expect(await unpack(stating(input.length - 1, body), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    expect(await unpack(stating(input.length + 1, body), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    expect(await unpack(stating(input.length, new Uint8Array([0xff, 0xff, 0xff, 0xff])), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
  });
});
