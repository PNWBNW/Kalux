// The recovery key as text.
import { describe, expect, it } from "vitest";
import { RECOVERY_SECRET_BYTES, formatRecoveryCode, looksLikeRecoveryCode, parseRecoveryCode } from "./recovery_code";

const SECRET = Uint8Array.from({ length: RECOVERY_SECRET_BYTES }, (_, i) => (i * 37 + 11) & 255);

describe("the recovery code", () => {
  it("is seven groups of four characters with no I, L, O or U", async () => {
    const code = await formatRecoveryCode(SECRET);
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
  });

  it("reads back to the same 16 bytes", async () => {
    for (let round = 0; round < 50; round++) {
      const secret = crypto.getRandomValues(new Uint8Array(RECOVERY_SECRET_BYTES));
      expect(await parseRecoveryCode(await formatRecoveryCode(secret))).toEqual(secret);
    }
  });

  it("forgives case, spaces, missing dashes and the letters people misread", async () => {
    const code = await formatRecoveryCode(SECRET);
    expect(await parseRecoveryCode(code.toLowerCase())).toEqual(SECRET);
    expect(await parseRecoveryCode(code.replaceAll("-", ""))).toEqual(SECRET);
    expect(await parseRecoveryCode(`  ${code.replaceAll("-", " ")}  `)).toEqual(SECRET);
    expect(await parseRecoveryCode(code.replaceAll("1", "l").replaceAll("0", "O"))).toEqual(SECRET);
    expect(await looksLikeRecoveryCode(code)).toBe(true);
  });

  it("catches a typo in any one place", async () => {
    const code = await formatRecoveryCode(SECRET);
    for (let i = 0; i < code.length; i++) {
      if (code[i] === "-") continue;
      const other = code[i] === "7" ? "8" : "7";
      const typo = code.slice(0, i) + other + code.slice(i + 1);
      // The check byte lets through one changed code in 256 at most; none of these.
      expect(await parseRecoveryCode(typo), typo).toBeNull();
    }
  });

  it("refuses anything that is not a code", async () => {
    const code = await formatRecoveryCode(SECRET);
    for (const typed of ["", "hello", code.slice(0, -1), `${code}7`, code.replace(/.$/, "U"), code.replace(/.$/, "!")]) {
      expect(await parseRecoveryCode(typed), typed).toBeNull();
      expect(await looksLikeRecoveryCode(typed), typed).toBe(false);
    }
    await expect(formatRecoveryCode(new Uint8Array(15))).rejects.toThrow();
  });
});
