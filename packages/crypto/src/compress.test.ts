import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { concatBytes, randomBytes, u32be, utf8 } from "./bytes";
import { pack, unpack } from "./compress";

const LIMIT = 64 * 1024;
const deflated = (bytes: Uint8Array) => new Uint8Array(deflateRawSync(bytes));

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

  it("a bomb that lies about its size, without inflating it", async () => {
    const body = deflated(new Uint8Array(50 * 1024 * 1024));
    const before = process.memoryUsage().arrayBuffers;
    const result = await unpack(concatBytes(new Uint8Array([0x01]), u32be(100), body), LIMIT);
    expect(result).toEqual({ ok: false, reason: "bad_content" });
    // The 50 MB never existed: what was read stopped just past the 100 bytes stated.
    expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(8 * 1024 * 1024);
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

  it("an unknown marker, a header cut short, and nothing", async () => {
    expect(await unpack(new Uint8Array([0x02, 1, 2, 3, 4, 5]), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    expect(await unpack(new Uint8Array([0x7b, 0x7d]), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    expect(await unpack(new Uint8Array([0x01, 0, 0]), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
    expect(await unpack(new Uint8Array(0), LIMIT)).toEqual({ ok: false, reason: "bad_content" });
  });
});
