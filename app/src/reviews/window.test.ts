// The pages' words take the last stretch from window.ts, which imports nothing, so loading them
// never brings in the reviews service or the wallet; service.ts hands on the same values.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as service from "./service";
import { ACCEPT_WINDOW_BLOCKS, beforeBound } from "./window";

const here = fileURLToPath(new URL(".", import.meta.url));
const read = (rel: string): string => readFileSync(join(here, rel), "utf8");
/** Every value import (not `import type`) of a source, by module path. */
const valueImports = (text: string): string[] =>
  [...text.matchAll(/^import\s+(?!type\s)[\s\S]*?\sfrom\s+"([^"]+)";/gm)].map((m) => m[1] ?? "");

describe("the last stretch before a bound (window.ts)", () => {
  it("imports nothing", () => {
    expect(read("window.ts")).not.toMatch(/^\s*import\s/m);
  });

  it("is what service.ts exports", () => {
    expect(service.ACCEPT_WINDOW_BLOCKS).toBe(ACCEPT_WINDOW_BLOCKS);
    expect(service.beforeBound).toBe(beforeBound);
    expect(ACCEPT_WINDOW_BLOCKS).toBe(1_200);
    expect(beforeBound(100, 100 + ACCEPT_WINDOW_BLOCKS + 1)).toBe(true);
    expect(beforeBound(100, 100 + ACCEPT_WINDOW_BLOCKS)).toBe(false);
  });

  it("is where the pages' words take it from, never from the service", () => {
    for (const rel of ["../components/reviews/copy.ts", "../components/reviews/review_copy.ts"]) {
      const imports = valueImports(read(rel));
      expect(imports, rel).toContain("../../reviews/window");
      expect(imports, rel).not.toContain("../../reviews/service");
    }
  });
});
