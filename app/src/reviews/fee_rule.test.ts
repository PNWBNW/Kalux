// The private-fee rule, read from the sources: nothing in this folder or in the job offer pages
// asks for a public fee, and the one request the port builds carries a private fee for every
// function of the reviews program.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { REVIEWS_FUNCTIONS, REVIEWS_PROGRAM, type ReviewsCall } from "@kalux/chain";
import { OFFER_FEE, reviewsOutcomeOf, reviewsRequest } from "./port";

const here = fileURLToPath(new URL(".", import.meta.url));
const DIRS = [here, join(here, "../components/reviews")];

function sources(): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = [];
  for (const dir of DIRS) {
    for (const f of readdirSync(dir)) {
      if (!/\.tsx?$/.test(f) || f.includes(".test.") || f === "test_support.ts") continue;
      out.push({ file: join(dir, f), text: readFileSync(join(dir, f), "utf8") });
    }
  }
  return out;
}

describe("no public fee anywhere in the job offer sources", () => {
  it("reads every source file of app/src/reviews and app/src/components/reviews", () => {
    const files = sources();
    expect(files.some((f) => f.file.endsWith("reviews/service.ts"))).toBe(true);
    expect(files.some((f) => f.file.includes("components/reviews/"))).toBe(true);
    // The review sources (writing, replies, the profile's reads and the pages) are read too.
    for (const name of ["reviews/writing.ts", "reviews/profile.ts", "reviews/review_sends.ts", "components/reviews/review_model.tsx", "components/reviews/ReviewsPage.tsx", "components/reviews/ProfileReviews.tsx", "components/reviews/review_copy.ts"]) {
      expect(files.some((f) => f.file.endsWith(name)), name).toBe(true);
    }
    for (const { file, text } of files) {
      expect(text, file).not.toMatch(/fee\s*:\s*["'`]public["'`]/i);
      expect(text, file).not.toMatch(/FeeChoice\s*=\s*["'`]public["'`]/);
      expect(text, file).not.toMatch(/privateFee\s*:\s*false/);
      expect(text, file).not.toMatch(/fee[^\n]{0,60}["'`]public["'`]/i);
      expect(text, file).not.toMatch(/["'`]public["'`][^\n]{0,60}fee/i);
      // The logic never names the public choice at all.
      if (file.startsWith(here) && !file.includes("components")) expect(text, file).not.toMatch(/["'`]public["'`]/);
    }
  });

  it("the port asks for a private fee for every function of the program", () => {
    expect(OFFER_FEE).toBe("private");
    for (const fn of Object.keys(REVIEWS_FUNCTIONS)) {
      const call = { program: REVIEWS_PROGRAM, function: fn, inputs: [] } as unknown as ReviewsCall;
      expect(reviewsRequest(call)).toMatchObject({ program: REVIEWS_PROGRAM, function: fn, fee: "private", touches: [] });
    }
  });

  it("a lost answer keeps the transaction id Shield gave, and only a well formed one", () => {
    expect(reviewsOutcomeOf({ outcome: "unknown", transactionId: "not-an-id" } as never)).toMatchObject({ kind: "maybe", transactionId: null });
  });
});
