import { JOB_FIELD_MODULUS } from "@kalux/core";
import { describe, expect, it } from "vitest";
import { FIELD_MODULUS } from "./field";

describe("the field modulus", () => {
  // core keeps its own copy, for job ids read from the vault, because core never imports chain.
  it("is the same number in chain and in core", () => expect(FIELD_MODULUS).toBe(JOB_FIELD_MODULUS));
});
