// Every test that reads the exported site (app/out) must run in CI's step after the build, where
// the site is there. That step does not list the files: it finds them with one grep pattern
// (.github/workflows/ci.yml, "The tests that read the exported site"). A test that names the
// site some other way would pass before the build without looking and never run after it.
//
// This test finds every test file that names the export folder, by a wider rule than CI's, and
// fails when CI's pattern misses one, or when the step's floor on how many it finds is above the
// number there are. It also checks that the step still runs what it finds, after the build, and
// fails on a failed or skipped test. A file that names the site only through a constant
// (const OUT = "out"; join(root, OUT)) is not found by either rule.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const appRoot = fileURLToPath(new URL("..", import.meta.url));
const repoRoot = join(appRoot, "..");
const SELF = "src/exported_site_ci.test.ts";

const BUILD_STEP = "- name: Build the static site";
const SITE_STEP = "- name: The tests that read the exported site";
const workflow = (): string => readFileSync(join(repoRoot, ".github/workflows/ci.yml"), "utf8");

/** CI's step, as written in the workflow. */
function ciStep(): string {
  const yml = workflow();
  const start = yml.indexOf(SITE_STEP);
  if (start < 0) throw new Error("ci.yml has no step for the tests that read the exported site");
  const next = yml.indexOf("\n      - name:", start + 1);
  return yml.slice(start, next < 0 ? undefined : next);
}

/** The pattern CI's grep -E takes, out of its double quotes, as a JavaScript expression. */
function ciPattern(step: string): RegExp {
  const m = /grep -rlE "((?:[^"\\]|\\.)*)" app\/src/.exec(step);
  if (!m) throw new Error("the step's grep pattern was not found");
  // Inside bash's double quotes a backslash is dropped only before " \ $ and `.
  const ere = (m[1] as string).replace(/\\(["\\$`])/g, "$1");
  return new RegExp(ere);
}

/** The step's floor: it fails when it finds fewer files than this. */
function ciFloor(step: string): number {
  const m = /if \[ "\$count" -lt (\d+) \]/.exec(step);
  if (!m) throw new Error("the step's floor was not found");
  return Number(m[1]);
}

/**
 * Whether a test's source names the export folder: "out" joined or resolved onto a path, a
 * relative URL or path that ends in out/, or a path written as app/out. Wider than CI's pattern on
 * purpose; "out" as a plain word (an account's status "out", a variable named out) is not a path.
 */
const Q = "[\"'`]";
const NAMES_THE_SITE = [
  new RegExp(`\\b(?:join|resolve)\\(.*,\\s*${Q}out\\/?${Q}`),
  new RegExp(`${Q}(?:\\.{1,2}\\/)+(?:[\\w-]+\\/)*out\\/?${Q}`),
  new RegExp(`${Q}(?:\\.{1,2}\\/)+(?:[\\w-]+\\/)*out\\/`),
  new RegExp(`${Q}(?:[\\w-]+\\/)*app\\/out\\b`),
];
const namesTheSite = (source: string): boolean => NAMES_THE_SITE.some((r) => r.test(source));

function testFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return testFiles(path);
    return /\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("CI runs every test that reads the exported site, after the build", () => {
  const step = ciStep();
  const pattern = ciPattern(step);
  const files = testFiles(join(appRoot, "src"))
    .map((p) => ({ file: relative(appRoot, p), source: readFileSync(p, "utf8") }))
    .filter((f) => f.file !== SELF);
  const reading = files.filter((f) => namesTheSite(f.source)).map((f) => f.file).sort();
  const found = files.filter((f) => pattern.test(f.source)).map((f) => f.file).sort();

  it("finds the ones it knows, held_pages among them", () => {
    for (const f of ["src/components/credentials/held_pages.test.tsx", "src/components/names/names.test.tsx", "src/components/marks/marks.test.tsx", "src/components/reviews/reviews_pages.test.tsx"]) expect(reading, f).toContain(f);
    expect(reading.length).toBeGreaterThanOrEqual(15);
  });

  it("CI's pattern finds exactly the tests that read the site", () => {
    expect(found).toEqual(reading);
  });

  it("the step's floor is no more than the number there are, and not far below it", () => {
    const floor = ciFloor(step);
    expect(floor).toBeLessThanOrEqual(reading.length);
    expect(floor).toBeGreaterThanOrEqual(reading.length - 3);
  });

  it("runs the files it finds, after the build, and fails on a failure or a skip", () => {
    // The pattern and the floor above say which files; this says the step still runs them.
    expect(step).toMatch(/^\s+set -o pipefail$/m);
    expect(step).toMatch(/^\s+NO_COLOR=1 pnpm --filter @kalux\/app exec vitest run \$files 2>&1 \| tee "\$RUNNER_TEMP\/exported-site-tests\.txt"$/m);
    expect(step).toMatch(/^\s+if skipped "\$RUNNER_TEMP\/exported-site-tests\.txt"; then .*exit 1; fi$/m);
    expect(step).toMatch(/^\s+test -f app\/out\/index\.html \|\| \{ .*exit 1; \}$/m);
    // Nothing turns the step off or lets it fail quietly.
    expect(step).not.toMatch(/^\s+(?:if|continue-on-error):/m);
    const yml = workflow();
    expect(yml.indexOf(BUILD_STEP)).toBeGreaterThan(0);
    expect(yml.indexOf(BUILD_STEP)).toBeLessThan(yml.indexOf(SITE_STEP));
  });

  it("would fail on a test that names the site another way", () => {
    const other = ["const site = path.join(root, 'out');", 'const site = join(dirname(fileURLToPath(import.meta.url)), "../..", "out");', 'const site = resolve(here, "../../..", "out");', 'readdirSync("../../app/out")', "const site = new URL(`../../../out/`, import.meta.url);"];
    for (const source of other) {
      expect(namesTheSite(source), source).toBe(true);
      expect(pattern.test(source), source).toBe(false);
    }
    // And the forms CI finds are ones the wider rule finds too.
    const same = ["const out = " + "join(appRoot, " + '"out");', "new URL(" + '"../../../out/", import.meta.url)'];
    for (const source of same) expect([namesTheSite(source), pattern.test(source)], source).toEqual([true, true]);
  });

  it("leaves out a status or a variable named out", () => {
    for (const source of ['status: "out"', 'placeRedirect("out", "in", step, login)', "const out = await send();", "logOut()", 'expect(x).toBe("out")']) expect(namesTheSite(source), source).toBe(false);
  });
});
