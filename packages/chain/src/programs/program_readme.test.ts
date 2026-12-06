// The README of kalux_names_v1 and of kalux_jobs_v1 against the files beside it: the test counts
// it states and the line it gives for the admin address. Both went stale once when the programs
// changed (found in review, 2026-12-06), so a change to the tests or to main.leo without the
// README fails here.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { JOBS_PROGRAM, NAMES_PROGRAM } from "../program_names";

const PROGRAMS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "programs");
/** The folders `programs/run_tests.py` runs tests from. */
const TEST_FOLDERS = ["tests", "admin_tests", "signer_tests", "hello_tests"];

const folderOf = (program: string) => join(PROGRAMS_DIR, program.replace(/\.aleo$/, ""));
const count = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].length;

/** Every test file of a program, by its path from the program's folder, with its counts. */
function testFiles(program: string): Record<string, { tests: number; mustFail: number }> {
  const out: Record<string, { tests: number; mustFail: number }> = {};
  for (const folder of TEST_FOLDERS) {
    let names: string[];
    try {
      names = readdirSync(join(folderOf(program), folder));
    } catch {
      continue;
    }
    for (const name of names.filter((n) => n.endsWith(".leo")).sort()) {
      const text = readFileSync(join(folderOf(program), folder, name), "utf8");
      out[`${folder}/${name}`] = { tests: count(text, /^\s*@test\b/gm), mustFail: count(text, /^\s*@should_fail\b/gm) };
    }
  }
  return out;
}

describe.each([NAMES_PROGRAM, JOBS_PROGRAM])("%s: its README against its files", (program) => {
  const readme = readFileSync(join(folderOf(program), "README.md"), "utf8");
  const source = readFileSync(join(folderOf(program), "src", "main.leo"), "utf8");
  const files = testFiles(program);

  it("states the number of tests, and how many must work and must fail", () => {
    const tests = Object.values(files).reduce((n, f) => n + f.tests, 0);
    const mustFail = Object.values(files).reduce((n, f) => n + f.mustFail, 0);
    expect(tests).toBeGreaterThan(0);
    const stated = /(\d+) tests in all: (\d+) must work, (\d+) must fail\./.exec(readme);
    expect(stated?.slice(1).map(Number)).toEqual([tests, tests - mustFail, mustFail]);
  });

  it("has a row for every test file, and no row for a file that is gone", () => {
    const rows = [...readme.matchAll(/^\| `((?:tests|admin_tests|signer_tests|hello_tests)\/[\w.]+)` \|/gm)].map((m) => m[1]!);
    expect([...rows].sort()).toEqual(Object.keys(files).sort());
  });

  it("gives the line of the one @admin annotation", () => {
    const lines = source.split("\n");
    const at = lines.flatMap((line, i) => (/^\s*@admin\(address = "aleo1[a-z0-9]+"\)/.test(line) ? [i + 1] : []));
    expect(at).toHaveLength(1);
    const stated = /annotation on line (\d+) of `src\/main\.leo`/.exec(readme.replace(/\s+/g, " "));
    expect(Number(stated?.[1])).toBe(at[0]);
  });
});
