// A scan of this package's own source: what it must never reach for, and what it must never say.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = dirname(fileURLToPath(import.meta.url));
/** Builds a word from pieces, so this file does not hold the words it looks for. */
const word = (...pieces: string[]) => pieces.join("");
const all = readdirSync(SRC).filter((f) => f.endsWith(".ts"));
const isTest = (f: string) => f.endsWith(".test.ts") || f === "test_support.ts";
const source = all.filter((f) => !isTest(f));
const read = (f: string) => readFileSync(join(SRC, f), "utf8");

/** Every module a text imports or re-exports from, in either quote style, and bare side-effect imports. */
function importsOf(text: string): string[] {
  const from = [...text.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map((m) => m[1] as string);
  const bare = [...text.matchAll(/\bimport\s+["']([^"']+)["']/g)].map((m) => m[1] as string);
  return [...from, ...bare];
}

/** What the source must never reach for, by name. */
const FORBIDDEN: readonly (readonly [string, RegExp])[] = [
  ["the network", /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/],
  ["storage", /\b(localStorage|sessionStorage|indexedDB|IDBFactory|caches|document\.cookie)\b/],
  ["the page", /\b(window|document|navigator)\.[a-zA-Z]|\b(globalThis|self)\b/],
  ["the clock", /\b(Date\.now|new Date|performance\.now)\b|\bDate\s*\(/],
  ["randomness", /\b(Math\.random|getRandomValues|randomUUID)\b/],
  ["timers", /\b(setTimeout|setInterval|queueMicrotask)\b/],
  ["code from text", /\b(eval|Function)\s*\(/],
];
const pattern = (name: string): RegExp => (FORBIDDEN.find(([n]) => n === name) as readonly [string, RegExp])[1];

describe("the source", () => {
  it("has files to scan", () => {
    expect(source.length).toBeGreaterThan(15);
    expect(source).toContain("index.ts");
  });

  it.each(FORBIDDEN)("never touches %s", (_, re) => {
    for (const f of source) expect(read(f).match(re)?.[0], f).toBeUndefined();
  });

  it("imports only the crypto package and its own files", () => {
    for (const f of source) {
      for (const spec of importsOf(read(f))) expect(spec === "@kalux/crypto" || /^\.\/[a-z_]+$/.test(spec), `${f}: ${spec}`).toBe(true);
      expect(read(f), f).not.toMatch(/\bimport\s*\(|\brequire\s*\(|["'`]node:/);
    }
  });

  it("the import scan sees every way of writing an import", () => {
    const planted = [
      `import { readFileSync } from 'node:fs';`,
      `import x from "node:path";`,
      `import 'side-effect';`,
      `import "other";`,
      `export { a } from './ok';`,
      `export * from "../up";`,
    ].join("\n");
    expect(importsOf(planted)).toEqual(["node:fs", "node:path", "./ok", "../up", "side-effect", "other"]);
  });

  it("the clock and page scans see the forms written without new or a dot", () => {
    expect("export const when = Date();").toMatch(pattern("the clock"));
    expect("export const when = new Date();").toMatch(pattern("the clock"));
    expect('export const g = self["fet" + "ch"];').toMatch(pattern("the page"));
    expect("export const g = globalThis;").toMatch(pattern("the page"));
  });

  it("index.ts exports every module, and not the test helpers", () => {
    const index = read("index.ts");
    for (const f of source.filter((f) => f !== "index.ts")) expect(index, f).toContain(`from "./${f.replace(/\.ts$/, "")}"`);
    expect(index).not.toContain("test_support");
  });
});

describe("the words", () => {
  const everything = [...all.map((f) => [f, read(f)] as const), ["README.md", readFileSync(join(SRC, "..", "README.md"), "utf8")] as const];

  it("carry no other product's identifiers", () => {
    const other = new RegExp(word("p", "n", "w"), "i");
    const sibling = word("h", "e", "w", "n");
    // The sibling's name is allowed as a reserved word (quoted, and in a test showing the English
    // word is still fair in a business name), in this app's own web address, and as the name of
    // the first partner app in the partner table (partners.ts; docs/architecture/HANDOFF.md, part 9).
    const partner = `name: "${sibling[0]?.toUpperCase()}${sibling.slice(1)}"`;
    const allowed = new RegExp(`["\`]${sibling}["\`]|hand-${sibling}-tables|kalux\\.${sibling}accounting\\.com|${partner}`, "g");
    for (const [f, text] of everything) {
      expect(text.match(other)?.[0], f).toBeUndefined();
      expect(text.replace(allowed, "").match(new RegExp(sibling, "i"))?.[0], f).toBeUndefined();
    }
  });

  it("use no fishing words, and no long dashes", () => {
    // The language's own keyword after a try block is syntax, not a word.
    const syntax = new RegExp(`\\}\\s*${word("ca", "tch")}\\s*(\\{|\\()`, "g");
    const stems = [word("ca", "tch"), word("ca", "ught"), word("ho", "ok"), word("ba", "it"), word("lu", "re"), word("re", "el"), word("ca", "st"), word("ph", "ish")];
    const banned = new RegExp(`\\b(${stems.join("|")})(e?s|ed|ing)?\\b`, "i");
    const dashes = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);
    for (const [f, text] of everything) {
      expect(text.replace(syntax, "").match(banned)?.[0], f).toBeUndefined();
      expect(text.match(dashes)?.[0], f).toBeUndefined();
    }
  });
});
