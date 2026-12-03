import { deflateRawSync } from "node:zlib";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { eagerInflate } from "../test-support/eager_inflate";
import { concatBytes, copyBytes, randomBytes, u32be, utf8 } from "./bytes";
import { SLICE_BYTES } from "./compress";
import { toHex } from "./encoding";
import { ENVELOPE_OVERHEAD, ENVELOPE_VERSION, MAX_ENVELOPE_BYTES, MAX_MESSAGE_BYTES, MAX_MESSAGE_DEPTH, open, seal } from "./envelope";
import { CryptoError } from "./errors";
import { type Slot, lookupId } from "./lookup";
import { TAGS } from "./tags";

const pairKey = Uint8Array.from({ length: 32 }, (_, i) => i);
const slot: Slot = { writer: "low", counter: 3 };
const message = { type: "note", text: "Is Tuesday at ten still good?" };

/**
 * An envelope built by hand from the written construction, around any packed
 * bytes at all: what a holder of the pair key could send if their app were
 * hostile or broken. HKDF here is a second implementation, not the one the
 * package calls.
 */
async function byHand(key: Uint8Array, at: Slot, packed: Uint8Array, version = ENVELOPE_VERSION): Promise<Uint8Array> {
  const side = new Uint8Array([at.writer === "low" ? 0x01 : 0x02]);
  const aesBytes = copyBytes(hkdf(sha256, key, utf8(TAGS.ENVELOPE_KEY), side, 32));
  const aes = await crypto.subtle.importKey("raw", aesBytes, "AES-GCM", false, ["encrypt"]);
  const nonce = randomBytes(12);
  const aad = concatBytes(utf8(TAGS.ENVELOPE_AAD), new Uint8Array([0x00, version]), lookupId(key, at));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: aad }, aes, copyBytes(packed)));
  return concatBytes(new Uint8Array([version]), nonce, sealed);
}
const stored = (text: string) => concatBytes(new Uint8Array([0x00]), new TextEncoder().encode(text));
/** JSON text of an object holding lists inside lists, `depth` levels in all, the object counted. */
const nestedLists = (depth: number) => `{"a":${"[".repeat(depth - 1)}${"]".repeat(depth - 1)}}`;
/** JSON text of objects inside objects, `depth` levels in all. */
const nestedObjects = (depth: number) => `${'{"a":'.repeat(depth - 1)}{}${"}".repeat(depth - 1)}`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("seal and open", () => {
  it("round trips a message", async () => {
    const sealed = await seal(pairKey, slot, message);
    expect(await open(pairKey, slot, sealed.envelope)).toEqual({ ok: true, value: message });
  });

  it("round trips on both sides, at the first and the last counter, with nested and non-Latin content", async () => {
    const messages = [{}, { a: 1, b: [true, null, "x"], c: { d: -2.5 } }, { text: "名前 café 😀" }, { text: "line\nbreak \u0000 nul" }];
    for (const writer of ["low", "high"] as const) {
      for (const counter of [0, 1, 0xffffffff]) {
        for (const m of messages) {
          const sealed = await seal(pairKey, { writer, counter }, m);
          expect(await open(pairKey, { writer, counter }, sealed.envelope)).toEqual({ ok: true, value: m });
        }
      }
    }
  });

  it("returns the lookup id of the slot", async () => {
    const sealed = await seal(pairKey, slot, message);
    expect(toHex(sealed.lookupId)).toBe(toHex(lookupId(pairKey, slot)));
  });

  it("opens an envelope built by hand from the written construction", async () => {
    const text = JSON.stringify(message);
    expect(await open(pairKey, slot, await byHand(pairKey, slot, stored(text)))).toEqual({ ok: true, value: message });
    const long = { text: "the same words ".repeat(200) };
    const bytes = utf8(JSON.stringify(long));
    const packed = concatBytes(new Uint8Array([0x01]), u32be(bytes.length), new Uint8Array(deflateRawSync(bytes)));
    expect(await open(pairKey, slot, await byHand(pairKey, slot, packed))).toEqual({ ok: true, value: long });
  });

  it("seals the same message differently every time: a fresh nonce, a different ciphertext", async () => {
    const a = await seal(pairKey, slot, message);
    const b = await seal(pairKey, slot, message);
    expect(toHex(a.envelope)).not.toBe(toHex(b.envelope));
    expect(toHex(a.envelope.subarray(1, 13))).not.toBe(toHex(b.envelope.subarray(1, 13)));
    expect(toHex(a.envelope.subarray(13))).not.toBe(toHex(b.envelope.subarray(13)));
    const nonces = new Set<string>();
    for (let i = 0; i < 100; i++) nonces.add(toHex((await seal(pairKey, slot, message)).envelope.subarray(1, 13)));
    expect(nonces.size).toBe(100);
  });

  it("has the layout version, nonce, ciphertext with tag, and adds 29 bytes to a stored message", async () => {
    const sealed = await seal(pairKey, slot, message);
    expect(sealed.envelope[0]).toBe(0x01);
    expect(ENVELOPE_OVERHEAD).toBe(29);
    expect(sealed.envelope.length).toBe(ENVELOPE_OVERHEAD + 1 + utf8(JSON.stringify(message)).length);
  });

  it("shrinks a long message of plain text, and opens it again", async () => {
    const long = { text: "Thanks for getting back to me. ".repeat(100) };
    const sealed = await seal(pairKey, slot, long);
    expect(sealed.envelope.length).toBeLessThan(JSON.stringify(long).length / 5);
    expect(await open(pairKey, slot, sealed.envelope)).toEqual({ ok: true, value: long });
  });

  it("doesn't show the message in the envelope", async () => {
    const sealed = await seal(pairKey, slot, message);
    expect(Buffer.from(sealed.envelope).includes(Buffer.from("Tuesday"))).toBe(false);
  });
});

describe("open refuses", () => {
  it("a flipped bit anywhere: the version, the nonce, the ciphertext or the tag", async () => {
    const { envelope } = await seal(pairKey, slot, message);
    for (let bit = 0; bit < envelope.length * 8; bit++) {
      const changed = copyBytes(envelope);
      changed[bit >> 3] = (changed[bit >> 3] ?? 0) ^ (1 << (bit & 7));
      const result = await open(pairKey, slot, changed);
      const part = bit < 8 ? "unsupported_version" : "not_authentic";
      expect(result, `bit ${bit}`).toEqual({ ok: false, reason: part });
    }
  });

  it("each part changed on its own", async () => {
    const { envelope } = await seal(pairKey, slot, message);
    const withByte = (at: number) => {
      const changed = copyBytes(envelope);
      changed[at] = (changed[at] ?? 0) ^ 0x80;
      return changed;
    };
    expect(await open(pairKey, slot, withByte(0))).toEqual({ ok: false, reason: "unsupported_version" });
    expect(await open(pairKey, slot, withByte(1))).toEqual({ ok: false, reason: "not_authentic" }); // nonce, first byte
    expect(await open(pairKey, slot, withByte(12))).toEqual({ ok: false, reason: "not_authentic" }); // nonce, last byte
    expect(await open(pairKey, slot, withByte(13))).toEqual({ ok: false, reason: "not_authentic" }); // ciphertext
    expect(await open(pairKey, slot, withByte(envelope.length - 16))).toEqual({ ok: false, reason: "not_authentic" }); // tag, first byte
    expect(await open(pairKey, slot, withByte(envelope.length - 1))).toEqual({ ok: false, reason: "not_authentic" }); // tag, last byte
  });

  it("a cut-off or lengthened envelope", async () => {
    const { envelope } = await seal(pairKey, slot, message);
    expect(await open(pairKey, slot, envelope.subarray(0, envelope.length - 1))).toEqual({ ok: false, reason: "not_authentic" });
    expect(await open(pairKey, slot, concatBytes(envelope, new Uint8Array([0])))).toEqual({ ok: false, reason: "not_authentic" });
    expect(await open(pairKey, slot, envelope.subarray(0, ENVELOPE_OVERHEAD))).toEqual({ ok: false, reason: "malformed" });
    expect(await open(pairKey, slot, new Uint8Array(0))).toEqual({ ok: false, reason: "malformed" });
  });

  it("the wrong key, down to one bit", async () => {
    const { envelope } = await seal(pairKey, slot, message);
    expect(await open(randomBytes(32), slot, envelope)).toEqual({ ok: false, reason: "not_authentic" });
    const near = copyBytes(pairKey);
    near[0] = (near[0] ?? 0) ^ 1;
    expect(await open(near, slot, envelope)).toEqual({ ok: false, reason: "not_authentic" });
  });

  it("the wrong counter", async () => {
    const { envelope } = await seal(pairKey, slot, message);
    for (const counter of [0, 2, 4, 0xffffffff]) {
      expect(await open(pairKey, { writer: "low", counter }, envelope)).toEqual({ ok: false, reason: "not_authentic" });
    }
  });

  it("the wrong direction: a message can't be opened as one from the other side", async () => {
    const { envelope } = await seal(pairKey, slot, message);
    expect(await open(pairKey, { writer: "high", counter: slot.counter }, envelope)).toEqual({ ok: false, reason: "not_authentic" });
  });

  it("the right key for the side but another slot's lookup id, and the reverse", async () => {
    // Each of the two bindings holds on its own: the side is in the key, the whole slot is in the associated data.
    const otherCounter = await byHand(pairKey, { writer: "low", counter: 4 }, stored(JSON.stringify(message)));
    expect(await open(pairKey, slot, otherCounter)).toEqual({ ok: false, reason: "not_authentic" });
    const otherVersion = await byHand(pairKey, slot, stored(JSON.stringify(message)), 0x02);
    otherVersion[0] = 0x01;
    expect(await open(pairKey, slot, otherVersion)).toEqual({ ok: false, reason: "not_authentic" });
  });

  it("a version it doesn't know, even when everything else is right", async () => {
    const future = await byHand(pairKey, slot, stored(JSON.stringify(message)), 0x02);
    expect(await open(pairKey, slot, future)).toEqual({ ok: false, reason: "unsupported_version" });
    const zero = await byHand(pairKey, slot, stored(JSON.stringify(message)), 0x00);
    expect(await open(pairKey, slot, zero)).toEqual({ ok: false, reason: "unsupported_version" });
  });

  it("an envelope longer than any it makes, before trying to open it", async () => {
    const huge = new Uint8Array(MAX_ENVELOPE_BYTES + 1);
    huge[0] = 0x01;
    expect(await open(pairKey, slot, huge)).toEqual({ ok: false, reason: "too_large" });
  });

  it("a decompression bomb from a holder of the key: 50 MB of zeros in a 50 KB envelope", async () => {
    const size = 50 * 1024 * 1024;
    const body = new Uint8Array(deflateRawSync(new Uint8Array(size)));
    const honest = await byHand(pairKey, slot, concatBytes(new Uint8Array([0x01]), u32be(size), body));
    expect(honest.length).toBeLessThan(MAX_ENVELOPE_BYTES);
    expect(await open(pairKey, slot, honest)).toEqual({ ok: false, reason: "too_large" });
    const lying = await byHand(pairKey, slot, concatBytes(new Uint8Array([0x01]), u32be(MAX_MESSAGE_BYTES), body));
    expect(await open(pairKey, slot, lying)).toEqual({ ok: false, reason: "bad_content" });
  });

  it("that bomb without inflating it, on a stream that inflates like a browser's: the limit and one slice at most", async () => {
    // Node's own stream stops by itself; this one inflates every write to the end and counts (../test-support/eager_inflate.ts).
    const inflate = eagerInflate();
    vi.stubGlobal("DecompressionStream", inflate.Stream);
    const size = 50 * 1024 * 1024;
    const body = new Uint8Array(deflateRawSync(new Uint8Array(size)));
    const honest = await byHand(pairKey, slot, concatBytes(new Uint8Array([0x01]), u32be(size), body));
    expect(await open(pairKey, slot, honest)).toEqual({ ok: false, reason: "too_large" });
    await inflate.idle();
    expect(inflate.counts.produced).toBe(0);
    for (const stated of [2, 1000, MAX_MESSAGE_BYTES]) {
      const before = inflate.counts.produced;
      const lying = await byHand(pairKey, slot, concatBytes(new Uint8Array([0x01]), u32be(stated), body));
      expect(await open(pairKey, slot, lying)).toEqual({ ok: false, reason: "bad_content" });
      await inflate.idle();
      const produced = inflate.counts.produced - before;
      expect(produced).toBeGreaterThan(stated);
      // Deflate grows a byte to 1032 at the very most.
      expect(produced).toBeLessThanOrEqual(stated + SLICE_BYTES * 1032);
    }
    // And an honest message still opens on that stream.
    const long = { text: "Thanks for getting back to me. ".repeat(100) };
    expect(await open(pairKey, slot, (await seal(pairKey, slot, long)).envelope)).toEqual({ ok: true, value: long });
  });

  it("a deflated message one byte over the limit, and opens one exactly at it", async () => {
    const at = { text: "a".repeat(MAX_MESSAGE_BYTES - 11) };
    const atBytes = utf8(JSON.stringify(at));
    expect(atBytes.length).toBe(MAX_MESSAGE_BYTES);
    const pack = (bytes: Uint8Array) => concatBytes(new Uint8Array([0x01]), u32be(bytes.length), new Uint8Array(deflateRawSync(bytes)));
    expect(await open(pairKey, slot, await byHand(pairKey, slot, pack(atBytes)))).toEqual({ ok: true, value: at });
    const overBytes = utf8(JSON.stringify({ text: "a".repeat(MAX_MESSAGE_BYTES - 10) }));
    expect(overBytes.length).toBe(MAX_MESSAGE_BYTES + 1);
    expect(await open(pairKey, slot, await byHand(pairKey, slot, pack(overBytes)))).toEqual({ ok: false, reason: "too_large" });
  });

  it("authentic content that isn't a JSON object, and returns none of it", async () => {
    const cases: Uint8Array[] = [
      stored("not json"),
      stored('{"cut": '),
      stored("[1,2,3]"),
      stored('"text"'),
      stored("null"),
      stored("42"),
      stored(""),
      concatBytes(new Uint8Array([0x00, 0xff, 0xfe])), // not UTF-8
      concatBytes(new Uint8Array([0x02]), utf8("{}")), // unknown packing
      new Uint8Array([0x01, 0, 0, 0, 2, 0xff, 0xff]), // not a deflate stream
      utf8("{}"), // no marker at all
    ];
    for (const packed of cases) {
      const result = await open(pairKey, slot, await byHand(pairKey, slot, packed));
      expect(result).toEqual({ ok: false, reason: "bad_content" });
      expect("value" in result).toBe(false);
    }
  });

  it("a message nested deeper than the limit, and opens one exactly at it", async () => {
    for (const nested of [nestedLists, nestedObjects]) {
      const at = await open(pairKey, slot, await byHand(pairKey, slot, stored(nested(MAX_MESSAGE_DEPTH))));
      expect(at.ok).toBe(true);
      // What does open can be written out and copied by the caller's next step.
      if (at.ok) expect(JSON.stringify(structuredClone(at.value))).toBe(nested(MAX_MESSAGE_DEPTH));
      const over = await open(pairKey, slot, await byHand(pairKey, slot, stored(nested(MAX_MESSAGE_DEPTH + 1))));
      expect(over).toEqual({ ok: false, reason: "bad_content" });
    }
    // Deep in one branch only, beside shallow ones.
    const lopsided = `{"x":1,"list":[1,[2],${nestedLists(MAX_MESSAGE_DEPTH - 1)}],"y":{}}`;
    expect(await open(pairKey, slot, await byHand(pairKey, slot, stored(lopsided)))).toEqual({ ok: false, reason: "bad_content" });
  });

  it("a message nested as deep as 60 KB allows, which would open and then break whatever stored it", async () => {
    // JSON.parse reads this, and structuredClone then throws on the value (Node 22 and Chromium 153; in Node, JSON.stringify too).
    const text = nestedLists(30000);
    expect(utf8(text).length).toBeLessThan(MAX_MESSAGE_BYTES);
    const result = await open(pairKey, slot, await byHand(pairKey, slot, stored(text)));
    expect(result).toEqual({ ok: false, reason: "bad_content" });
    expect("value" in result).toBe(false);
    // Deflated, the same message is a few hundred bytes.
    const packed = concatBytes(new Uint8Array([0x01]), u32be(text.length), new Uint8Array(deflateRawSync(utf8(text))));
    expect(packed.length).toBeLessThan(400);
    expect(await open(pairKey, slot, await byHand(pairKey, slot, packed))).toEqual({ ok: false, reason: "bad_content" });
  });

  it("a message with a key named __proto__, at the top or anywhere inside", async () => {
    // Why: JSON.parse makes it an ordinary key, and Object.assign then changes the prototype of what it is merged into.
    const merged = Object.assign({}, JSON.parse('{"text":"hi","__proto__":{"isAdmin":true}}')) as { isAdmin?: boolean };
    expect(merged.isAdmin).toBe(true);
    const refused = [
      '{"text":"hi","__proto__":{"isAdmin":true}}',
      '{"__proto__":null}',
      '{"a":{"b":{"__proto__":1}}}',
      '{"a":[1,{"__proto__":[]}]}',
      '{"\u005f_proto__":1}', // the same key, spelled with an escape
    ];
    for (const text of refused) {
      const result = await open(pairKey, slot, await byHand(pairKey, slot, stored(text)));
      expect(result).toEqual({ ok: false, reason: "bad_content" });
    }
    // Other names that only look like it are ordinary keys, and so is the text as a value.
    const allowed = { constructor: 1, prototype: 2, proto: 3, __proto: 4, text: "__proto__", list: ["__proto__"] };
    expect(await open(pairKey, slot, await byHand(pairKey, slot, stored(JSON.stringify(allowed))))).toEqual({ ok: true, value: allowed });
  });

  it("anything that isn't an envelope, without throwing", async () => {
    for (const junk of [null, undefined, "0100", 5, {}, [1, 2, 3], new ArrayBuffer(40)]) {
      expect(await open(pairKey, slot, junk)).toEqual({ ok: false, reason: "malformed" });
    }
    for (let i = 0; i < 300; i++) {
      const noise = randomBytes(Math.floor(Math.random() * 200));
      if (noise.length > 0 && i % 2 === 0) noise[0] = 0x01;
      const result = await open(pairKey, slot, noise);
      expect(result.ok).toBe(false);
    }
  });

  it("a call with a bad key or slot, as a failure and not an error", async () => {
    const { envelope } = await seal(pairKey, slot, message);
    expect(await open(new Uint8Array(31), slot, envelope)).toEqual({ ok: false, reason: "bad_arguments" });
    expect(await open("key" as never, slot, envelope)).toEqual({ ok: false, reason: "bad_arguments" });
    expect(await open(pairKey, { writer: "low", counter: -1 }, envelope)).toEqual({ ok: false, reason: "bad_arguments" });
    expect(await open(pairKey, { writer: "middle" as never, counter: 0 }, envelope)).toEqual({ ok: false, reason: "bad_arguments" });
    expect(await open(pairKey, undefined as never, envelope)).toEqual({ ok: false, reason: "bad_arguments" });
  });
});

describe("seal refuses", () => {
  const code = async (run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (e) {
      return e instanceof CryptoError ? e.code : `not a CryptoError: ${String(e)}`;
    }
    return "sealed";
  };

  it("a message that isn't a JSON object", async () => {
    const circular: { self?: unknown } = {};
    circular.self = circular;
    for (const bad of [null, undefined, "text", 5, [1, 2], new Date(0), { n: 10n }, circular, () => ({})]) {
      expect(await code(() => seal(pairKey, slot, bad as never))).toBe("bad_message");
    }
  });

  it("nothing for half a surrogate pair: JSON writes it as an escape, and it comes back as it was", async () => {
    const odd = { text: "half \ud83d pair" };
    const sealed = await seal(pairKey, slot, odd);
    expect(await open(pairKey, slot, sealed.envelope)).toEqual({ ok: true, value: odd });
  });

  it("a message over the size limit, and seals one exactly at it", async () => {
    // {"text":"","pad":""} is 20 bytes; each é is two.
    const at = { text: "é".repeat(30000), pad: "x".repeat(MAX_MESSAGE_BYTES - 20 - 60000) };
    expect(utf8(JSON.stringify(at)).length).toBe(MAX_MESSAGE_BYTES);
    const sealed = await seal(pairKey, slot, at);
    expect(await open(pairKey, slot, sealed.envelope)).toEqual({ ok: true, value: at });
    expect(await code(() => seal(pairKey, slot, { ...at, pad: `${at.pad}x` }))).toBe("too_large");
  });

  it("nothing at the limit that would not fit the largest envelope: noise barely shrinks and still round trips", async () => {
    const noise = { b: Buffer.from(randomBytes(49143)).toString("base64") };
    expect(MAX_MESSAGE_BYTES - utf8(JSON.stringify(noise)).length).toBeLessThan(8);
    const sealed = await seal(pairKey, slot, noise);
    expect(sealed.envelope.length).toBeLessThanOrEqual(MAX_ENVELOPE_BYTES);
    expect(await open(pairKey, slot, sealed.envelope)).toEqual({ ok: true, value: noise });
  });

  it("a message nested deeper than open accepts, and seals one exactly at the limit", async () => {
    for (const nested of [nestedLists, nestedObjects]) {
      const at = JSON.parse(nested(MAX_MESSAGE_DEPTH)) as Record<string, unknown>;
      expect(await open(pairKey, slot, (await seal(pairKey, slot, at)).envelope)).toEqual({ ok: true, value: at });
      const over = JSON.parse(nested(MAX_MESSAGE_DEPTH + 1)) as Record<string, unknown>;
      expect(await code(() => seal(pairKey, slot, over))).toBe("bad_message");
    }
    expect(await code(() => seal(pairKey, slot, JSON.parse(nestedLists(30000)) as Record<string, unknown>))).toBe("bad_message");
  });

  it("a message with a key named __proto__, its own or one that a value writes for itself", async () => {
    expect(await code(() => seal(pairKey, slot, JSON.parse('{"text":"hi","__proto__":{"isAdmin":true}}') as Record<string, unknown>))).toBe("bad_message");
    expect(await code(() => seal(pairKey, slot, { a: [JSON.parse('{"__proto__":1}')] }))).toBe("bad_message");
    const writesItself = { toJSON: () => JSON.parse('{"__proto__":1}') as unknown };
    expect(await code(() => seal(pairKey, slot, { a: writesItself }))).toBe("bad_message");
    // Written in an object literal it is not a key at all: it sets the prototype, and nothing of it is sealed.
    const literal = { text: "hi", __proto__: { inherited: true } };
    expect(await open(pairKey, slot, (await seal(pairKey, slot, literal)).envelope)).toEqual({ ok: true, value: { text: "hi" } });
  });

  it("a bad key or slot", async () => {
    expect(await code(() => seal(new Uint8Array(16), slot, message))).toBe("bad_key");
    expect(await code(() => seal(pairKey, { writer: "low", counter: 1.5 }, message))).toBe("bad_slot");
    expect(await code(() => seal(pairKey, { writer: "x" as never, counter: 0 }, message))).toBe("bad_slot");
  });
});

describe("the keys seal and open work with", () => {
  it("are never made so that they could be read out", async () => {
    const derived = vi.spyOn(crypto.subtle, "deriveKey");
    const imported = vi.spyOn(crypto.subtle, "importKey");
    const sealed = await seal(pairKey, slot, message);
    expect(await open(pairKey, slot, sealed.envelope)).toEqual({ ok: true, value: message });
    // One AES-256-GCM key for the seal and one for the open, each from HKDF material imported for it.
    expect(derived.mock.calls.length).toBe(2);
    expect(imported.mock.calls.length).toBe(2);
    for (const call of derived.mock.calls) {
      expect(call[2]).toEqual({ name: "AES-GCM", length: 256 });
      expect(call[3]).toBe(false);
    }
    for (const call of imported.mock.calls) expect(call[3]).toBe(false);
    for (const result of derived.mock.results) {
      const key = (await result.value) as CryptoKey;
      expect(key.extractable).toBe(false);
      await expect(crypto.subtle.exportKey("raw", key)).rejects.toThrow();
    }
  });
});
