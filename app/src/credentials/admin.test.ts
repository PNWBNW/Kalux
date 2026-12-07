import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isAddress } from "@kalux/chain";
import { ADMIN_ACCOUNT } from "./admin";

describe("the admin account", () => {
  it("is the address programs/run_tests.py checks every @admin annotation against, and a valid address", () => {
    const text = readFileSync(fileURLToPath(new URL("../../../programs/run_tests.py", import.meta.url)), "utf8");
    const m = /^ADMIN_ADDRESS = "(aleo1[a-z0-9]+)"$/m.exec(text);
    expect(m?.[1]).toBe(ADMIN_ACCOUNT);
    expect(isAddress(ADMIN_ACCOUNT)).toBe(true);
  });
});
