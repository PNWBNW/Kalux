// The hand-off's slice H10 (docs/architecture/HANDOFF.md, part 13): no page or document says that
// paying for the work happens somewhere, in Hewn or in any partner app, as a fact about today.
// Kalux moves no money (decision 17); accepting gives each side a hand-off record, and taking a
// hand-off to a partner app is being built. Run from the repository root:
// pnpm exec vitest run --dir scripts
//
// It reads every page source, README and document in the tree. Left out: tests (they quote the old
// sentences to show they are caught), the hand-off itself (part 12 quotes the sentence it takes
// out), and the reading notes on Hewn in docs/reference/ (they describe Hewn, not Kalux).

import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SKIP_DIRS = new Set(["node_modules", ".next", "out", "dist", "build", ".git", ".turbo", "coverage"]);
const SKIP_PATHS = ["docs/reference/", "docs/architecture/HANDOFF.md"];
const TEXT = /\.(md|ts|tsx|mjs|json|leo|py)$/;

/** Words that say paying for the work happens somewhere: "paying ... happens", "payment happens", "happens in Hewn". */
export const PAYS_TODAY = /\bpay(?:ing|ment)\b[^.;]*\bhappens\b|\bhappens in Hewn\b/i;

/** Every file of the tree this check reads, as a path from the root. */
function files(dir = ROOT) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const path = join(dir, e.name);
    const rel = relative(ROOT, path).split("\\").join("/");
    if (SKIP_PATHS.some((p) => rel === p || rel.startsWith(p))) continue;
    if (e.isDirectory()) out.push(...files(path));
    else if (TEXT.test(e.name) && !/\.test\.|_test\.|pnpm-lock/.test(e.name)) out.push(rel);
  }
  return out;
}

/** The lines of a text that say it, as "path:line". */
export const sayings = (path, text) =>
  text
    .split("\n")
    .map((line, i) => (PAYS_TODAY.test(line) ? `${path}:${i + 1}` : null))
    .filter((x) => x !== null);

describe("no page or document says paying happens anywhere today (slice H10)", () => {
  it("catches each sentence slice H10 took out, and not the words that replaced them", () => {
    const before = [
      "Kalux never moves the money for a job. Once the offer is accepted, paying for the work happens in Hewn, not here.",
      "  accepted, paying for the work happens in Hewn. No Kalux program or page has a payment path.",
      "Kalux moves no money: once an offer is accepted, paying for the work happens in Hewn (decision 17).",
      "You sent a job offer. It can be accepted for 14 days. Paying for the work happens in Hewn once it is accepted, not here.",
      "Once an offer is accepted, the payment happens in a partner app.",
    ];
    for (const s of before) expect(sayings("x", s), s).toEqual(["x:1"]);
    const after = [
      "Accepting gives each side a private hand-off record. Kalux moves no money. The agreement and the payment are for a partner app to make from that record; taking a hand-off to Hewn is being built.",
      "Kalux moves no money; making the agreement and paying, from that record, in a partner app is being built (decision 17).",
      "You sent a job offer. It can be accepted for 14 days. Accepting gives each side a private hand-off record; this app moves no money.",
      "no page, note or document says the work is paid for anywhere today",
    ];
    for (const s of after) expect(sayings("x", s), s).toEqual([]);
  });

  it("holds across the tree: pages, notes, READMEs and documents", () => {
    const read = files();
    // The check reads what it is about: the pages' words, the notes and the documents part 12 names.
    for (const f of [
      "README.md",
      "app/src/components/reviews/copy.ts",
      "app/src/reviews/service.ts",
      "app/src/reviews/README.md",
      "docs/product/PRIVACY_MODEL.md",
      "docs/product/PRODUCT.md",
      "docs/architecture/ARCHITECTURE.md",
      "docs/plan/PLAN.md",
      "programs/kalux_reviews_v1/program.json",
    ])
      expect(read, f).toContain(f);
    expect(read.some((f) => f.startsWith("docs/reference/"))).toBe(false);
    const found = read.flatMap((f) => sayings(f, readFileSync(join(ROOT, f), "utf8")));
    expect(found).toEqual([]);
  });
});
