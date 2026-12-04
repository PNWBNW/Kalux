// A name's key, computed here as the names program computes it in its circuit. The vectors are
// asserted by the programs' own Leo tests too (programs/kalux_names_v1/tests/
// test_kalux_names_v1_keys.leo, and the keys every names and jobs test checks by), so a change on
// either side fails one of the two.
import { sha3_256 } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bytesToBigintLE } from "../field";
import { leoSource } from "../test_support";
import { NAME_KEY_TAG, keyLiteral, nameInput, nameKey, nameMappingKey } from "./name_key";

/** [name, the name's field, its key], each also asserted in Leo. */
const VECTORS = [
  // Short: three characters.
  ["abc", 6513249n, 347245478966234107304975183624799480131000846743421429385827536751456574004n],
  ["ana", 6385249n, 149035079236213401058343755907464304628712979498220515738714704828461568890n],
  ["bea", 6382946n, 324185765183191368446148076538054147398865509453594045379850273163336482422n],
  // Digits.
  ["a1b", 6435169n, 24608241352846042569387224523539050582799498602674444415126060687341407943n],
  ["0-9", 3747120n, 214040788919572574623567414612557625146748442727777708700536402411968592183n],
  // Hyphens.
  ["a-1", 3222881n, 154679206762325039943682369285127873495408926610618294606152705234107483371n],
  ["acme-bakery", 146820244811142296272462689n, 356413739985471149949505508209818982480810304899275137548087515859798364736n],
  ["7-eleven-store-24", 17761380190626554071824249623570817559863n, 248093083525549397699280019096430763078575746072095722131979399021281710670n],
  ["kalux", 517366112619n, 76993510506104957914822134448200441275707179168022897948396624213565469632n],
  // 31 characters, the longest.
  ["x".repeat(31), 212853105215654770999211369501264536494981589458898095660767617661605017720n, 164896855619473139397950627859073771139928038759040443666983102106929910521n],
] as const;

describe("a name's key", () => {
  it("matches the vectors the Leo tests assert", () => {
    for (const [name, field, key] of VECTORS) {
      expect(nameInput(name), name).toEqual({ ok: true, value: `${field}field` });
      expect(nameKey(name), name).toEqual({ ok: true, value: key });
      expect(nameMappingKey(name), name).toEqual({ ok: true, value: `${key}field` });
    }
  });

  it("is the first 31 bytes of SHA3-256 over the tag and the name's 31 bytes, little-endian", () => {
    expect(NAME_KEY_TAG).toBe("KALUX::NAME_KEY::v1");
    const input = new Uint8Array(19 + 31);
    input.set(new TextEncoder().encode(NAME_KEY_TAG));
    input.set(new TextEncoder().encode("kalux"), 19);
    expect(nameKey("kalux")).toEqual({ ok: true, value: bytesToBigintLE(sha3_256(input).subarray(0, 31)) });
  });

  it("is below 2^248, and differs from the name's own field", () => {
    for (const [name, field, key] of VECTORS) {
      expect(key < 1n << 248n, name).toBe(true);
      expect(key, name).not.toBe(field);
    }
  });

  it("refuses what is not a name, and keyLiteral refuses what is not a key", () => {
    expect(nameKey("Kalux")).toEqual({ ok: false, reason: "bad_character" });
    expect(nameKey("ab")).toEqual({ ok: false, reason: "too_short" });
    expect(nameKey("a".repeat(32))).toEqual({ ok: false, reason: "too_long" });
    expect(keyLiteral(VECTORS[0][2])).toEqual({ ok: true, value: `${VECTORS[0][2]}field` });
    for (const bad of [0n, -1n, 1n << 248n, 5 as unknown as bigint]) expect(keyLiteral(bad)).toEqual({ ok: false, reason: "bad_key" });
  });

  it("uses the tag both programs carry, byte for byte", () => {
    const bytes = [...NAME_KEY_TAG].map((c) => `${c.charCodeAt(0)}u8`).join(", ");
    for (const program of ["kalux_names_v1", "kalux_jobs_v1"] as const) {
      const text = leoSource(program).replace(/\s+/g, " ");
      expect(text, program).toContain(`const NAME_KEY_TAG: [u8; 19] = [ ${bytes}, ];`);
      expect(text, program).toContain("SHA3_256::hash_to_bits_raw(input)");
    }
  });

  it("every vector is in the Leo tests", () => {
    const leo = ["test_kalux_names_v1_keys", "test_kalux_names_v1", "test_kalux_names_v1_state"].map((f) => leoTest(f)).join("\n");
    for (const [name, , key] of VECTORS) expect(leo, name).toContain(`${key}field`);
  });
});

function leoTest(file: string): string {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
  return readFileSync(join(root, "programs", "kalux_names_v1", "tests", `${file}.leo`), "utf8");
}
