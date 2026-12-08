// What this package may reach, checked by reading its own source. It is the lowest layer: it
// imports only its own files and the two hash and key libraries it declares, and it never touches
// the network, storage or the page. The repository's boundary script checks some of this for every
// package; these checks are stricter and travel with the package.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = dirname(fileURLToPath(import.meta.url));
const PACKAGE = dirname(SRC);
const THIS_FILE = "boundary.test.ts";

const read = (path: string) => readFileSync(path, "utf8");
const all = readdirSync(SRC).filter((name) => name.endsWith(".ts")).sort();
const isTest = (name: string) => name.endsWith(".test.ts");
const shipped = all.filter((name) => !isTest(name));
const tests = all.filter(isTest);
/** Builds a word from pieces, so this file does not hold the words it looks for. */
const word = (...pieces: string[]) => pieces.join("");

/**
 * Every module a text imports or re-exports from, in any quote, with or without a space before the
 * quote, and bare side-effect imports and calls. The first two are read only where a statement
 * starts (a line's start or after a ";"), so a string such as "does not import" is not read as one.
 */
function importsOf(text: string): string[] {
  const from = [...text.matchAll(/(?:^|;)\s*(?:import|export)\b[^;"'`]*?\bfrom\s*["'`]([^"'`]+)["'`]/gm)].map((m) => m[1] as string);
  const bare = [...text.matchAll(/(?:^|;)\s*import\s*["'`]([^"'`]+)["'`]/gm)].map((m) => m[1] as string);
  const called = [...text.matchAll(/\b(?:import|require)\s*\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1] as string);
  return [...from, ...bare, ...called];
}

/** The libraries the package declares, and the only modules outside it that shipped code may import. */
const LIBRARIES = ["@noble/hashes", "@noble/post-quantum"];
const LIBRARY_MODULE = /^@noble\/(hashes|post-quantum)\/[a-z0-9-]+\.js$/;
/** Dynamic loading of any kind, and Node's own modules: none of it in shipped code. */
const LOADING = /\bimport\s*\(|\brequire\s*\(|["'`]node:/;
/** globalThis named other than as globalThis.crypto. */
const ALIASED_GLOBAL = /\bglobalThis\b(?!\.crypto\b)/;

describe("the files", () => {
  it("are all in src, with nothing hidden in a folder", () => {
    expect(readdirSync(SRC, { withFileTypes: true }).filter((entry) => entry.isDirectory())).toEqual([]);
    expect(shipped.length).toBeGreaterThan(15);
    expect(shipped).toContain("index.ts");
    expect(tests).toContain(THIS_FILE);
  });
});

describe("what the package depends on", () => {
  it("is the two libraries it declares, and nothing else", () => {
    const manifest = JSON.parse(read(join(PACKAGE, "package.json"))) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; peerDependencies?: unknown };
    expect(Object.keys(manifest.dependencies ?? {}).sort()).toEqual(LIBRARIES);
    expect(manifest.peerDependencies).toBeUndefined();
    expect(manifest.devDependencies ?? {}).toEqual({});
  });

  it("is imported: shipped files import only each other and those two libraries", () => {
    for (const name of shipped) {
      for (const target of importsOf(read(join(SRC, name)))) {
        if (LIBRARY_MODULE.test(target)) continue;
        expect(target, `${name} imports ${target}`).toMatch(/^\.\/[a-z0-9_]+$/);
        expect(shipped, `${name} imports ${target}`).toContain(`${target.slice(2)}.ts`);
      }
    }
  });

  it("is loaded no other way: no import(), no require() and no node: module in shipped code", () => {
    for (const name of shipped) expect(read(join(SRC, name)).match(LOADING)?.[0], name).toBeUndefined();
  });

  it("is imported by the tests only beyond the test runner, Node and the package's own test support", () => {
    // This file's own planted samples are text, not imports: its imports are the lines before its first constant.
    const text = (name: string) => (name === THIS_FILE ? read(join(SRC, name)).split("\nconst ")[0]! : read(join(SRC, name)));
    for (const name of tests) {
      for (const target of importsOf(text(name))) {
        if (/^\.\/[a-z0-9_]+$/.test(target) || /^\.\.\/test-support\/[a-z0-9_]+$/.test(target) || LIBRARY_MODULE.test(target)) continue;
        expect(target === "vitest" || /^node:[a-z]+$/.test(target), `${name} imports ${target}`).toBe(true);
      }
    }
  });

  it("the import scan sees every way of writing an import", () => {
    const planted = [
      `import { readFileSync } from 'node:fs';`,
      `import x from "${word("../../", "chain/src/explorer")}";`,
      `import 'side-effect';`,
      `import "other";`,
      `export { a } from './ok';`,
      "const m = await import(`https://example.org/m.js`);",
      `const r = require("zlib");`,
      `import{a}from"${word("../../", "wallet/src/index")}";`,
      `import"${word("../../", "vault/src/vault")}";import"https://example.org/n.js";`,
      `import {\n  b,\n  c,\n} from "${word("../../", "core/src/index")}";`,
      "export*from`./tick`;",
      `throw new Error("That key does not import");`,
    ].join("\n");
    expect(importsOf(planted)).toEqual([
      "node:fs",
      "../../chain/src/explorer",
      "./ok",
      "../../wallet/src/index",
      "../../core/src/index",
      "./tick",
      "side-effect",
      "other",
      "../../vault/src/vault",
      "https://example.org/n.js",
      "https://example.org/m.js",
      "zlib",
    ]);
    expect(planted).toMatch(LOADING);
    expect("../../chain/src/explorer").not.toMatch(/^\.\/[a-z0-9_]+$/);
    expect("@noble/curves/p256.js").not.toMatch(LIBRARY_MODULE);
    expect("@noble/hashes/sha3.js").toMatch(LIBRARY_MODULE);
  });
});

describe("no network, no storage and no page", () => {
  // Spelled in pieces so this file does not trip its own search.
  const banned: [string, RegExp][] = [
    [word("local", "Storage"), new RegExp(word("local", "Storage"), "i")],
    [word("session", "Storage"), new RegExp(word("session", "Storage"), "i")],
    [word("indexed", "DB"), new RegExp(`\\b${word("indexed", "DB")}\\b|\\b${word("IDB", "Factory")}\\b`)],
    [word("fet", "ch"), new RegExp(`\\b${word("fet", "ch")}\\b`)],
    [word("XMLHttp", "Request"), new RegExp(word("XMLHttp", "Request"), "i")],
    [word("Web", "Socket"), new RegExp(word("Web", "Socket"), "i")],
    [word("send", "Beacon"), new RegExp(word("send", "Beacon"), "i")],
    [word("Event", "Source"), new RegExp(word("Event", "Source"))],
    [word("new ", "Image"), new RegExp(word("new\\s+", "Image\\b"))],
    [word("Broadcast", "Channel"), new RegExp(word("Broadcast", "Channel"))],
    [word("service", "Worker"), new RegExp(word("service", "Worker"), "i")],
    [word("import", "Scripts"), new RegExp(word("import", "Scripts"))],
    [word("document.", "cookie"), new RegExp(word("document\\.", "cookie"))],
    [word("cookie", "Store"), new RegExp(word("cookie", "Store"))],
    [word("caches.", "open"), new RegExp(word("caches\\.", "open"))],
    ["a web address", /\b(?:https?|wss?):\/\//],
    [word("WebTrans", "port"), new RegExp(word("WebTrans", "port"))],
    [word("RTCPeer", "Connection"), new RegExp(word("RTCPeer", "Connection"))],
    ["eval", /\beval\s*\(|new\s+Function\s*\(/],
    ["a media or worker load", new RegExp(`\\bnew\\s+(?:${word("Au", "dio")}|${word("Wor", "ker")}|${word("Shared", "Worker")})\\b|\\b${word("create", "Element")}\\b`)],
  ];

  it("in any shipped file, comments included", () => {
    for (const name of shipped) {
      const text = read(join(SRC, name));
      for (const [what, pattern] of banned) expect(pattern.test(text), `${name} mentions ${what}`).toBe(false);
    }
  });

  it("in any test file, or the tests' own support", () => {
    const support = readdirSync(join(PACKAGE, "test-support")).filter((n) => n.endsWith(".ts")).map((n) => join(PACKAGE, "test-support", n));
    for (const path of [...tests.filter((n) => n !== THIS_FILE).map((n) => join(SRC, n)), ...support]) {
      const text = read(path);
      for (const [what, pattern] of banned) expect(pattern.test(text), `${path} mentions ${what}`).toBe(false);
    }
  });

  it("the scan sees each of them in a planted file", () => {
    const planted = [
      `const s = new ${word("Event", "Source")}("/x");`,
      `const i = new ${word("Im", "age")}(); i.src = "/x";`,
      `${word("fet", "ch")}("/x");`,
      `${word("local", "Storage")}.getItem("a");`,
      `${word("indexed", "DB")}.open("x");`,
      `const m = await import("${word("https", "://")}example.org/m.js");`,
      `new ${word("Au", "dio")}("/x").play();`,
      `const w = new ${word("Wor", "ker")}("./w.js");`,
      `const s = new ${word("Shared", "Worker")}("./w.js");`,
      `const a = document.${word("create", "Element")}("a");`,
    ];
    for (const line of planted) expect(banned.some(([, pattern]) => pattern.test(line)), line).toBe(true);
  });

  it("the only global the shipped code names is the platform's crypto", () => {
    const seen = new Set<string>();
    for (const name of shipped) for (const m of read(join(SRC, name)).matchAll(/\b(?:globalThis|window|self|navigator|document)\s*(?:\.\s*[A-Za-z]+|\[)/g)) seen.add(m[0].replace(/\s+/g, ""));
    expect([...seen]).toEqual(["globalThis.crypto"]);
    for (const name of shipped) expect(read(join(SRC, name)).match(/\b(?:window|navigator|document|location|self)\b(?!-)/)?.[0], name).toBeUndefined();
    // globalThis itself only as globalThis.crypto: an alias (const g = globalThis) would hide what it reaches.
    for (const name of shipped) expect(read(join(SRC, name)).match(ALIASED_GLOBAL)?.[0], name).toBeUndefined();
    expect("const g = globalThis as unknown as Record<string, unknown>;").toMatch(ALIASED_GLOBAL);
    expect("const { subtle } = globalThis.crypto;").not.toMatch(ALIASED_GLOBAL);
  });
});

describe("the public API", () => {
  it("is index.ts, the one entry, and it exports no test support", () => {
    const manifest = JSON.parse(read(join(PACKAGE, "package.json"))) as { exports?: unknown };
    expect(manifest.exports).toEqual({ ".": "./src/index.ts" });
    const index = read(join(SRC, "index.ts"));
    expect(index).not.toMatch(/test-support|test_support|eager_inflate/);
    expect(index).not.toMatch(/export \* from/);
  });
});
