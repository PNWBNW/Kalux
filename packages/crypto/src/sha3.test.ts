import { describe, expect, it } from "vitest";
import { utf8 } from "./bytes";
import { toHex } from "./encoding";
import { CryptoError } from "./errors";
import { SHA3_256_BYTES, sha3_256 } from "./sha3";

describe("sha3_256", () => {
  it("gives FIPS 202's answers", () => {
    // The two short examples NIST publishes for SHA3-256.
    expect(toHex(sha3_256(new Uint8Array(0)))).toBe("a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a");
    expect(toHex(sha3_256(utf8("abc")))).toBe("3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532");
    expect(sha3_256(utf8("abc"))).toHaveLength(SHA3_256_BYTES);
  });

  it("returns a fresh copy and refuses anything that is not bytes", () => {
    const a = sha3_256(utf8("abc"));
    a.fill(0);
    expect(toHex(sha3_256(utf8("abc")))).toBe("3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532");
    expect(() => sha3_256("abc" as unknown as Uint8Array)).toThrow(CryptoError);
  });
});
