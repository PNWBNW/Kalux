// The hand-off export (docs/architecture/HANDOFF.md, part 7). The fixture is written by
// ../scripts/handoff_export_vectors.py from part 7 alone, with Python's SHA3-256, PBKDF2 and the
// `cryptography` package's AES-GCM: every file below was sealed by that other code, so a file this
// module seals byte for byte the same, and opens, shows it follows the written construction.
//
// Every refusal is paired with a twin that differs only in the faulty input and is taken, so each
// must-fail case fails for the reason it names. Each key derivation is 600,000 rounds (about 85 ms
// here), so the slow cases carry their own time limit.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256 } from "@noble/hashes/sha2.js";
import { describe, expect, it } from "vitest";
import { type Bytes, concatBytes, utf8 } from "./bytes";
import { fromHex, toBase64Url, toHex } from "./encoding";
import { CryptoError } from "./errors";
import {
  HANDOFF_CODE_ALPHABET,
  HANDOFF_CODE_LENGTH,
  HANDOFF_EXPORT_HEADER_BYTES,
  HANDOFF_EXPORT_ROUNDS,
  HANDOFF_EXPORT_SIZES,
  HANDOFF_PADDED_SIZES,
  HANDOFF_TEXT_PREFIX,
  MAX_HANDOFF_TERMS_BYTES,
  canonicalHandoffCode,
  handoffExportText,
  handoffKeyBytes,
  handoffLocator,
  newHandoffCode,
  openHandoffExport,
  readHandoffExportText,
  sealHandoffExport,
  sealHandoffExportWith,
  showHandoffCode,
} from "./handoff_export";
import { sha3_256 } from "./sha3";
import { TAGS } from "./tags";

const SRC = dirname(fileURLToPath(import.meta.url));
const SLOW = 60_000;

type Part = { hex: string } | { repeat: string; count: number };
type Fixture = {
  vector: {
    handoff: string;
    handoff_le: string;
    code_shown: string;
    code: string;
    file_salt: string;
    file_nonce: string;
    terms: string;
    terms_hash: string;
    locator: string;
    key: string;
    head: string;
    sealed_start: string;
    tag: string;
    file_length: number;
    file_sha256: string;
    text: string;
    text_sha256: string;
  };
  boundaries: { terms_length: number; kind: number; parts: Part[]; terms_hash: string; file_nonce: string; file_length: number; file_sha256: string; text: string }[];
  bad_padding: { name: string; file_nonce: string; file_length: number; file_sha256: string; text: string }[];
};
const FIXTURE = JSON.parse(readFileSync(join(SRC, "handoff_export.vectors.json"), "utf8")) as Fixture;
const V = FIXTURE.vector;

const bytesOf = (hex: string): Bytes => {
  const b = fromHex(hex);
  if (b === null) throw new Error("not hex");
  return b;
};
const fileOf = (text: string): Bytes => {
  const b = readHandoffExportText(text);
  if (b === null) throw new Error("not an export's text");
  return b;
};
const build = (parts: Part[]): Bytes => concatBytes(...parts.map((p) => ("hex" in p ? bytesOf(p.hex) : utf8(p.repeat.repeat(p.count)))));
/** Core's terms hash, written out from part 4: the first 31 bytes of SHA3-256(tag ‖ terms), little-endian. */
const termsHash = (terms: Uint8Array): bigint => {
  const d = sha3_256(concatBytes(utf8(TAGS.TERMS), terms));
  let n = 0n;
  for (let i = 30; i >= 0; i--) n = (n << 8n) | BigInt(d[i] as number);
  return n;
};
const sha = (b: Uint8Array) => toHex(sha256(b));

const HANDOFF = BigInt(V.handoff);
const CODE = V.code;
const SALT = bytesOf(V.file_salt);
const NONCE = bytesOf(V.file_nonce);
const TERMS = bytesOf(V.terms);
const FILE = fileOf(V.text);
const FIELD_MODULUS = 8444461749428370424248824938781546531375899335154063827935233455917409239041n;

/** A file sealed under the vector's key around a padded plaintext the test writes itself: for padding no honest writer makes. */
async function sealPadded(padded: Bytes, nonceByte: number): Promise<Bytes> {
  const nonce = new Uint8Array(12).fill(nonceByte);
  const head = concatBytes(FILE.subarray(0, 33), nonce);
  const raw = await handoffKeyBytes(HANDOFF, CODE, SALT);
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  return concatBytes(head, new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: head }, key, padded)));
}
const padTo = (terms: Uint8Array, size: number, stated = terms.length): Bytes => {
  const out = new Uint8Array(size);
  out[0] = stated >> 8;
  out[1] = stated & 0xff;
  out.set(terms, 2);
  return out;
};

describe("the constants of part 7", () => {
  it("are the specification's: four sizes, a 45-byte head, 600,000 rounds, sixteen characters", () => {
    expect(HANDOFF_PADDED_SIZES).toEqual([1024, 4096, 8192, 20480]);
    expect(HANDOFF_EXPORT_SIZES).toEqual([1085, 4157, 8253, 20541]);
    expect(HANDOFF_EXPORT_HEADER_BYTES).toBe(45);
    expect(HANDOFF_EXPORT_ROUNDS).toBe(600_000);
    expect(MAX_HANDOFF_TERMS_BYTES).toBe(20_478);
    // Part 14, question 6: Joshua may put ten back. This number and the vector are all that change.
    expect(HANDOFF_CODE_LENGTH).toBe(16);
    expect(HANDOFF_CODE_ALPHABET).toHaveLength(32);
    // The text form's lengths, as part 7 gives them.
    expect(HANDOFF_EXPORT_SIZES.map((n) => HANDOFF_TEXT_PREFIX.length + Math.ceil((n * 4) / 3))).toEqual([1461, 5557, 11018, 27402]);
  });

  it("the alphabet is the recovery key's, and the rounds the vault's", () => {
    const vault = join(SRC, "..", "..", "vault", "src");
    expect(readFileSync(join(vault, "recovery_code.ts"), "utf8")).toContain(`const ALPHABET = "${HANDOFF_CODE_ALPHABET}";`);
    expect(readFileSync(join(vault, "sealed.ts"), "utf8")).toContain("export const KDF_ITERATIONS = 600_000;");
  });

  it("the sizes an export is held to cannot be changed by a caller", () => {
    expect(Object.isFrozen(HANDOFF_PADDED_SIZES)).toBe(true);
    expect(Object.isFrozen(HANDOFF_EXPORT_SIZES)).toBe(true);
    expect(() => (HANDOFF_EXPORT_SIZES as number[]).push(2000)).toThrow(TypeError);
  });

  it("sealing and opening derive the key straight into a key that cannot be read out; the key's bytes are for the vector only", () => {
    const source = readFileSync(join(SRC, "handoff_export.ts"), "utf8");
    // handoffKeyBytes appears once, where it is defined, and nothing in the module calls it.
    expect(source.match(/handoffKeyBytes\(/g)).toHaveLength(1);
    expect(source).toMatch(/deriveKey\(\{ name: "PBKDF2"[^;]*false, \["encrypt", "decrypt"\]\)/);
    // And the package does not export it, nor the sealer that takes a chosen code, salt and nonce.
    const index = readFileSync(join(SRC, "index.ts"), "utf8");
    const block = index.slice(index.indexOf("// The hand-off export"), index.indexOf('} from "./handoff_export";'));
    expect(block).not.toMatch(/\bhandoffKeyBytes\b|\bsealHandoffExportWith\b/);
  });

  it("the three tags are in the registry (tags.test.ts holds each to the shape of its name)", () => {
    expect(Object.keys(TAGS)).toEqual(expect.arrayContaining(["TERMS", "HANDOFF_EXPORT", "HANDOFF_LOCATOR"]));
  });
});

describe("the vector of part 7", () => {
  it("reproduces the hand-off value's bytes, the locator and the key", async () => {
    expect(toHex(handoffLocator(HANDOFF, SALT))).toBe(V.locator);
    expect(toHex(await handoffKeyBytes(HANDOFF, CODE, SALT))).toBe(V.key);
    expect(V.locator).toBe("e700e92f7e022504");
    expect(V.key).toBe("00237e6093542336ca6566e92c9acc6819218c4d56ac22f9b625c4a309a66a94");
    expect(V.handoff_le).toBe("52967f41f1279cb2668ea2174fe97fbd64409da0747d4be2c2300726f7b55303");
  });

  it("seals the same file byte for byte, and the same text", async () => {
    const file = await sealHandoffExportWith(HANDOFF, CODE, SALT, NONCE, TERMS);
    expect(file.length).toBe(1085);
    expect(toHex(file)).toBe(toHex(FILE));
    expect(toHex(file.subarray(0, 45))).toBe(V.head);
    expect(toHex(file.subarray(45, 77))).toBe(V.sealed_start);
    expect(toHex(file.subarray(file.length - 16))).toBe(V.tag);
    expect(sha(file)).toBe("35aa87c81443ff452eae6fe9a90ec32a48e312e3e778f043534d04db06e5d196");
    const text = handoffExportText(file);
    expect(text).toBe(V.text);
    expect(text).toHaveLength(1461);
    expect(sha(utf8(text))).toBe("f1a7c4f30f2f8a0b7df80afdb07b08667b474d9c7f509a682ef7b78963a0920f");
  });

  it("is the kind 2 vector of part 4, with its terms hash", () => {
    expect(TERMS.length).toBe(127);
    expect(TERMS[1]).toBe(2);
    expect(termsHash(TERMS)).toBe(BigInt(V.terms_hash));
  });

  it("is what part 7 prints", () => {
    const flat = readFileSync(join(SRC, "..", "..", "..", "docs", "architecture", "HANDOFF.md"), "utf8").replace(/\s+/g, "");
    for (const v of [V.handoff, V.handoff_le, `locator:${V.locator}`, `key:${V.key}`, V.head, V.sealed_start, `tag:${V.tag}`, V.file_sha256, V.text_sha256, `Code\`${V.code_shown}\``])
      expect(flat, v).toContain(v);
  });

  it("opens with the code as shown, in lower case and with spaces, and gives the terms back", { timeout: SLOW }, async () => {
    for (const typed of [V.code, V.code_shown, "7k3m-9qwx-yz8p-2r4t", " 7K3M 9QWX YZ8P 2R4T ", "7K3M-9QWX\nYZ8P-2R4T"]) {
      const opened = await openHandoffExport(HANDOFF, typed, FILE);
      expect(opened.ok, typed).toBe(true);
      if (opened.ok) expect(toHex(opened.value)).toBe(V.terms);
    }
  });
});

describe("refused: the code", () => {
  it("a wrong code does not open the file; the right one does", { timeout: SLOW }, async () => {
    expect(await openHandoffExport(HANDOFF, "7K3M-9QWX-YZ8P-2R40", FILE)).toEqual({ ok: false, reason: "does_not_open" });
    expect((await openHandoffExport(HANDOFF, "7K3M-9QWX-YZ8P-2R4T", FILE)).ok).toBe(true);
  });

  it("a code with a U, or of 15 or 17 characters, is not a code", async () => {
    for (const typed of ["7K3M-9QWX-YZ8P-2R4U", "7K3M-9QWX-YZ8P-2R4", "7K3M-9QWX-YZ8P-2R4T7", "", "7K3M_9QWX_YZ8P_2R4T", "７K3M-9QWX-YZ8P-2R4T"])
      expect(await openHandoffExport(HANDOFF, typed, FILE), typed).toEqual({ ok: false, reason: "not_a_code" });
    expect(await openHandoffExport(HANDOFF, 7 as unknown as string, FILE)).toEqual({ ok: false, reason: "not_a_code" });
    expect(await openHandoffExport(HANDOFF, "7".repeat(300), FILE)).toEqual({ ok: false, reason: "not_a_code" });
  });

  it("is made canonical as the recovery key is read: I and L as 1, O as 0, case, spaces and dashes forgiven", { timeout: SLOW }, async () => {
    expect(canonicalHandoffCode("oil0-1abc-defg-hjkm")).toBe("0110" + "1ABC" + "DEFG" + "HJKM");
    expect(canonicalHandoffCode("7K3M-9QWX-YZ8P-2R4U")).toBeNull();
    const code = "0110" + "1ABC" + "DEFG" + "HJKM";
    const file = await sealHandoffExportWith(HANDOFF, code, SALT, new Uint8Array(12).fill(0x30), TERMS);
    expect((await openHandoffExport(HANDOFF, "OIL0 1abc defg hjkm", file)).ok).toBe(true);
    expect(await openHandoffExport(HANDOFF, "OIL0 1abc defg hjkn", file)).toEqual({ ok: false, reason: "does_not_open" });
  });

  it("is shown once in groups of four, and only a canonical code is shown", () => {
    expect(showHandoffCode(CODE)).toBe(V.code_shown);
    expect(() => showHandoffCode("7k3m9qwxyz8p2r4t")).toThrow(CryptoError);
    expect(() => showHandoffCode(V.code_shown)).toThrow(CryptoError);
  });

  it("a fresh code is sixteen characters of the alphabet, canonical, every character drawn", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const code = newHandoffCode();
      expect(code).toHaveLength(HANDOFF_CODE_LENGTH);
      expect(canonicalHandoffCode(code)).toBe(code);
      for (const c of code) seen.add(c);
    }
    expect([...seen].sort().join("")).toBe(HANDOFF_CODE_ALPHABET);
  });
});

describe("refused: the hand-off value", () => {
  it("another hand-off value fails at the locator; the right one opens", { timeout: SLOW }, async () => {
    for (const other of [HANDOFF + 1n, HANDOFF - 1n, 0n, FIELD_MODULUS - 1n])
      expect(await openHandoffExport(other, CODE, FILE), String(other)).toEqual({ ok: false, reason: "other_handoff" });
    expect((await openHandoffExport(HANDOFF, CODE, FILE)).ok).toBe(true);
  });

  it("a value that is not a field element is not a hand-off value", async () => {
    for (const bad of [-1n, FIELD_MODULUS, 1n << 256n, 5 as unknown as bigint, null as unknown as bigint])
      expect(await openHandoffExport(bad, CODE, FILE)).toEqual({ ok: false, reason: "bad_arguments" });
    expect(() => handoffLocator(FIELD_MODULUS, SALT)).toThrow(CryptoError);
    expect(() => handoffLocator(HANDOFF, SALT.subarray(1))).toThrow(CryptoError);
  });
});

describe("refused: a changed byte", () => {
  const flipped = (at: number) => {
    const f = FILE.slice();
    f[at] = (f[at] as number) ^ 0x01;
    return f;
  };

  it("in the magic or the version: not an export", async () => {
    for (let at = 0; at < 9; at++) expect(await openHandoffExport(HANDOFF, CODE, flipped(at)), `byte ${at}`).toEqual({ ok: false, reason: "bad_header" });
    const v2 = FILE.slice();
    v2[8] = 2;
    expect(await openHandoffExport(HANDOFF, CODE, v2)).toEqual({ ok: false, reason: "bad_header" });
  });

  it("in the locator or the file salt: fails at the locator", async () => {
    for (let at = 9; at < 33; at++) expect(await openHandoffExport(HANDOFF, CODE, flipped(at)), `byte ${at}`).toEqual({ ok: false, reason: "other_handoff" });
  });

  it("in the nonce, the sealed part or the tag: fails to open", { timeout: SLOW }, async () => {
    for (const at of [33, 38, 44, 45, 100, 1068, 1069, 1084])
      expect(await openHandoffExport(HANDOFF, CODE, flipped(at)), `byte ${at}`).toEqual({ ok: false, reason: "does_not_open" });
  });

  it("the unchanged file opens", { timeout: SLOW }, async () => {
    expect((await openHandoffExport(HANDOFF, CODE, FILE.slice())).ok).toBe(true);
  });
});

describe("refused: a size that is not one of the four", () => {
  it("one byte short, one byte long, and any other size", async () => {
    const sizes = [0, 1, 44, 45, 61, 1024, 1084, 1086, 2000, 4156, 4158, 8252, 8254, 20540, 20542, 40000];
    for (const n of sizes) {
      const f = new Uint8Array(n);
      f.set(FILE.subarray(0, Math.min(n, FILE.length)));
      expect(await openHandoffExport(HANDOFF, CODE, f), `${n} bytes`).toEqual({ ok: false, reason: "bad_size" });
    }
    expect(await openHandoffExport(HANDOFF, CODE, FILE.subarray(0, FILE.length - 1))).toEqual({ ok: false, reason: "bad_size" });
    expect(await openHandoffExport(HANDOFF, CODE, "file" as unknown as Uint8Array)).toEqual({ ok: false, reason: "bad_size" });
  });
});

describe("the padding at its boundaries", () => {
  it.each(FIXTURE.boundaries.map((b) => [b.terms_length, b.file_length, b] as const))(
    "terms of %i bytes give a file of %i bytes, sealed the same and opened again",
    { timeout: SLOW },
    async (length, fileLength, b) => {
      const terms = build(b.parts);
      expect(terms.length).toBe(length);
      expect(terms[1]).toBe(b.kind);
      expect(termsHash(terms)).toBe(BigInt(b.terms_hash));
      const file = await sealHandoffExportWith(HANDOFF, CODE, SALT, bytesOf(b.file_nonce), terms);
      expect(file.length).toBe(fileLength);
      expect(sha(file)).toBe(b.file_sha256);
      expect(handoffExportText(file)).toBe(b.text);
      const opened = await openHandoffExport(HANDOFF, CODE, fileOf(b.text));
      expect(opened.ok).toBe(true);
      if (opened.ok) expect(toHex(opened.value)).toBe(toHex(terms));
    },
  );

  it("covers part 7's pairs: 1,022 and 1,023; 4,094 and 4,095; 8,190 and 8,191; the longest, 20,182", () => {
    expect(FIXTURE.boundaries.map((b) => [b.terms_length, b.file_length])).toEqual([
      [1022, 1085],
      [1023, 4157],
      [4094, 4157],
      [4095, 8253],
      [8190, 8253],
      [8191, 20541],
      [20182, 20541],
    ]);
    // Each file has a nonce of its own.
    expect(new Set([V.file_nonce, ...FIXTURE.boundaries.map((b) => b.file_nonce), ...FIXTURE.bad_padding.map((b) => b.file_nonce)]).size).toBe(11);
  });
});

describe("refused: bad padding, though sealed under the right key", () => {
  it.each(FIXTURE.bad_padding.map((b) => [b.name, b] as const))("%s", { timeout: SLOW }, async (_, b) => {
    const file = fileOf(b.text);
    expect(file.length).toBe(b.file_length);
    expect(sha(file)).toBe(b.file_sha256);
    expect(await openHandoffExport(HANDOFF, CODE, file)).toEqual({ ok: false, reason: "bad_padding" });
  });

  it("the twins written the same way, with the padding right, open", { timeout: SLOW }, async () => {
    const t1022 = build(FIXTURE.boundaries[0]!.parts);
    const right1022 = await sealPadded(padTo(t1022, 1024), 0x40);
    const rightVector = await sealPadded(padTo(TERMS, 1024), 0x41);
    for (const f of [right1022, rightVector]) expect((await openHandoffExport(HANDOFF, CODE, f)).ok).toBe(true);
  });

  it("and more: a first byte of padding that is not 0; a length that fits no size; a length that fits a smaller size", { timeout: SLOW }, async () => {
    const dirtyFirst = padTo(TERMS, 1024);
    dirtyFirst[2 + TERMS.length] = 0x80;
    const cases: [string, Bytes][] = [
      ["a first byte of padding of 80", await sealPadded(dirtyFirst, 0x50)],
      ["a length of 20,479 in the largest size", await sealPadded(padTo(new Uint8Array(20_478).fill(0x78), 20_480, 20_479), 0x51)],
      ["a length of 65,535", await sealPadded(padTo(TERMS, 1024, 0xffff), 0x52)],
      ["terms of 127 bytes padded to 4,096", await sealPadded(padTo(TERMS, 4096), 0x53)],
      ["terms of 127 bytes padded to 20,480", await sealPadded(padTo(TERMS, 20_480), 0x54)],
      ["a length of 0 with the terms left in the padding", await sealPadded(padTo(TERMS, 1024, 0), 0x55)],
    ];
    for (const [name, f] of cases) expect(await openHandoffExport(HANDOFF, CODE, f), name).toEqual({ ok: false, reason: "bad_padding" });
    // The largest terms there can be, 20,478 bytes, fill the largest size exactly and open.
    const fullest = new Uint8Array(20_478).fill(0x78);
    const opened = await openHandoffExport(HANDOFF, CODE, await sealPadded(padTo(fullest, 20_480), 0x56));
    expect(opened.ok && opened.value.length === 20_478).toBe(true);
  });
});

describe("sealing", () => {
  it("draws a new code, salt and nonce each time, and the file opens with the code it returns", { timeout: SLOW }, async () => {
    const a = await sealHandoffExport(HANDOFF, TERMS);
    const b = await sealHandoffExport(HANDOFF, TERMS);
    expect(a.code).not.toBe(b.code);
    expect(toHex(a.file.subarray(9, 17))).not.toBe(toHex(b.file.subarray(9, 17)));
    expect(toHex(a.file.subarray(17, 45))).not.toBe(toHex(b.file.subarray(17, 45)));
    for (const s of [a, b]) {
      expect(s.file.length).toBe(1085);
      const opened = await openHandoffExport(HANDOFF, showHandoffCode(s.code), s.file);
      expect(opened.ok && toHex(opened.value) === V.terms).toBe(true);
    }
    // One export's code does not open the other.
    expect(await openHandoffExport(HANDOFF, a.code, b.file)).toEqual({ ok: false, reason: "does_not_open" });
  });

  it("refuses no terms, terms past 20,478 bytes, a value outside the field and a code that is not canonical", { timeout: SLOW }, async () => {
    const thrown = async (f: () => Promise<unknown>) => {
      try {
        await f();
      } catch (e) {
        return e instanceof CryptoError ? e.code : "other";
      }
      return "none";
    };
    expect(await thrown(() => sealHandoffExport(HANDOFF, new Uint8Array(0)))).toBe("bad_bytes");
    expect(await thrown(() => sealHandoffExport(HANDOFF, new Uint8Array(20_479)))).toBe("too_large");
    expect(await thrown(() => sealHandoffExport(FIELD_MODULUS, TERMS))).toBe("bad_bytes");
    expect(await thrown(() => sealHandoffExportWith(HANDOFF, "7k3m9qwxyz8p2r4t", SALT, NONCE, TERMS))).toBe("bad_bytes");
    expect(await thrown(() => sealHandoffExportWith(HANDOFF, CODE, SALT, NONCE.subarray(1), TERMS))).toBe("bad_bytes");
    // The twins: one byte of terms, and 20,478, are sealed.
    expect((await sealHandoffExport(HANDOFF, new Uint8Array(1))).file.length).toBe(1085);
    expect((await sealHandoffExport(HANDOFF, new Uint8Array(20_478))).file.length).toBe(20_541);
  });

  it("leaves the caller's terms as they were", { timeout: SLOW }, async () => {
    const terms = TERMS.slice();
    await sealHandoffExport(HANDOFF, terms);
    expect(toHex(terms)).toBe(V.terms);
  });
});

describe("the text form", () => {
  it("drops white space and line breaks before reading", () => {
    const body = V.text.slice(HANDOFF_TEXT_PREFIX.length);
    const wrapped = `  ${HANDOFF_TEXT_PREFIX}\n${body.match(/.{1,76}/g)!.join("\r\n")}\n\t`;
    expect(toHex(fileOf(wrapped))).toBe(toHex(FILE));
  });

  it("refuses another prefix, padding characters and what is not base64url; the twin is read", () => {
    const body = toBase64Url(FILE);
    expect(readHandoffExportText(HANDOFF_TEXT_PREFIX + body)).not.toBeNull();
    for (const bad of [body, `KALUX-HANDOFF:${body}`, `kalux-handoff ${body}x`, `kalux:${body}`, `${HANDOFF_TEXT_PREFIX}${body}=`, `${HANDOFF_TEXT_PREFIX}${body.slice(0, -1)}+`, `${HANDOFF_TEXT_PREFIX}${body}AA`, 7])
      expect(readHandoffExportText(bad)).toBeNull();
  });

  it("a text of the wrong size reads, and is refused by its size", async () => {
    const short = readHandoffExportText(HANDOFF_TEXT_PREFIX + toBase64Url(FILE.subarray(0, 1084)));
    expect(short).not.toBeNull();
    expect(await openHandoffExport(HANDOFF, CODE, short!)).toEqual({ ok: false, reason: "bad_size" });
    expect(() => handoffExportText(FILE.subarray(0, 1084))).toThrow(CryptoError);
  });
});
