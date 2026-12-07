// What this package may reach and say, checked by reading its own source.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FUNCTIONS } from "./function_table";
import * as api from "./index";

const SRC = dirname(fileURLToPath(import.meta.url));
const PACKAGE = dirname(SRC);
const THIS_FILE = "boundary.test.ts";

const read = (path: string) => readFileSync(path, "utf8");
/** The one folder inside src: the bindings of each program. */
const FOLDERS = ["programs"];
const all = [
  ...readdirSync(SRC).filter((name) => name.endsWith(".ts")),
  ...FOLDERS.flatMap((folder) => readdirSync(join(SRC, folder)).filter((name) => name.endsWith(".ts")).map((name) => `${folder}/${name}`)),
].sort();
const isTest = (name: string) => name.endsWith(".test.ts") || name === "test_support.ts";
const shipped = all.filter((name) => !isTest(name));
const tests = all.filter(isTest);
const word = (...pieces: string[]) => pieces.join("");
const imports = (text: string) => [...text.matchAll(/(?:from\s+|import\s*\(\s*|^import\s+)["']([^"']+)["']/gm)].map((m) => m[1]!);
const commentsOf = (text: string) =>
  text
    .split("\n")
    .filter((line) => /^\s*(\/\/|\*|\/\*)/.test(line) || /\/\/ /.test(line))
    .join("\n");
const README = join(PACKAGE, "README.md");

/** The files that make up the program table and the function table: the only ones that may name a program. */
const TABLE_FILES = ["deployments.ts", "program_names.ts", "program_table.ts", "function_table.ts"];
/**
 * The code of a file with its comments taken out. A line comment counts only at the start of a
 * line or after whitespace, so a `//` inside a string such as "x//y" does not hide the rest of
 * its line.
 */
const codeOf = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1");

describe("the files", () => {
  it("are all in src or its one folder of bindings, with nothing hidden deeper", () => {
    expect(readdirSync(SRC, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)).toEqual(FOLDERS);
    for (const folder of FOLDERS) expect(readdirSync(join(SRC, folder), { withFileTypes: true }).filter((e) => e.isDirectory())).toEqual([]);
    expect(shipped).toContain("index.ts");
    expect(shipped).toContain("explorer.ts");
  });
});

describe("dependencies", () => {
  it("are the two allowed, and shipped files import only each other, @kalux/crypto and @kalux/core", () => {
    const manifest = JSON.parse(read(join(PACKAGE, "package.json"))) as { dependencies?: Record<string, string> };
    expect(Object.keys(manifest.dependencies ?? {}).sort()).toEqual(["@kalux/core", "@kalux/crypto"]);
    for (const name of shipped) {
      for (const target of imports(read(join(SRC, name)))) {
        if (target === "@kalux/crypto" || target === "@kalux/core") continue;
        expect(target, `${name} imports ${target}`).toMatch(/^\.\.?\/(programs\/)?[a-z_0-9]+$/);
        const resolved = join(dirname(join(SRC, name)), `${target}.ts`).slice(SRC.length + 1);
        expect(all, `${name} imports ${target}`).toContain(resolved);
        expect(isTest(resolved), `${name} imports test code`).toBe(false);
      }
    }
  });

  it("the tests import only the runner, Node, this package, @kalux/crypto and @kalux/core", () => {
    for (const name of tests) {
      for (const target of imports(read(join(SRC, name)))) {
        if (target.startsWith("./") || target.startsWith("../")) continue;
        expect(["vitest", "node:fs", "node:path", "node:url", "@kalux/crypto", "@kalux/core"], `${name} imports ${target}`).toContain(target);
      }
    }
  });
});

describe("storage and the network", () => {
  const banned: [string, RegExp][] = [
    [word("local", "Storage"), new RegExp(word("local", "Storage"), "i")],
    [word("session", "Storage"), new RegExp(word("session", "Storage"), "i")],
    [word("indexed", "DB"), new RegExp(word("indexed", "DB"), "i")],
    [word("IDB", "Factory"), new RegExp(word("IDB", "Factory"))],
    [word("document.", "cookie"), new RegExp(word("document\\.", "cookie"))],
    [word("caches.", "open"), new RegExp(word("caches\\.", "open"))],
    [word("XMLHttp", "Request"), new RegExp(word("XMLHttp", "Request"), "i")],
    [word("Web", "Socket"), new RegExp(word("Web", "Socket"), "i")],
    [word("send", "Beacon"), new RegExp(word("send", "Beacon"), "i")],
  ];

  it("no file uses browser storage or another way out", () => {
    for (const name of all.filter((n) => n !== THIS_FILE)) {
      const text = read(join(SRC, name));
      for (const [what, pattern] of banned) expect(pattern.test(text), `${name} mentions ${what}`).toBe(false);
    }
  });

  it("no shipped file calls the global fetch: the client is given one", () => {
    for (const name of shipped) {
      const text = read(join(SRC, name));
      expect(new RegExp(`(?<![A-Za-z])${word("fet", "ch")}\\s*\\(`).test(text), name).toBe(false);
      expect(new RegExp(`globalThis\\.${word("fet", "ch")}`).test(text), name).toBe(false);
    }
  });

  it("web addresses are written in networks.ts only", () => {
    for (const name of shipped.filter((n) => n !== "networks.ts")) expect(/\bhttps?:\/\//.test(read(join(SRC, name))), name).toBe(false);
  });
});

describe("program names", () => {
  it("appear in shipped code only in the program table's files", () => {
    for (const name of shipped.filter((n) => !TABLE_FILES.includes(n))) {
      const text = read(join(SRC, name));
      expect(/kalux_[a-z]+_v\d+/.test(text), name).toBe(false);
    }
  });

  it("and a .aleo id is put together only in program_table.ts, Aleo's own credits.aleo included", () => {
    for (const name of shipped.filter((n) => n !== "program_table.ts")) {
      const code = read(join(SRC, name)).split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
      expect(/["'`][^"'`]*\.aleo["'`]/.test(code), name).toBe(false);
    }
  });
});

describe("function names", () => {
  const names = new Set(Object.values(FUNCTIONS).flatMap((table) => Object.keys(table)));
  /** A binding's call helper, whose function parameter TypeScript checks against the function table. */
  const typedCall = /\bcall\(\s*"[a-z_]+"/g;
  /** The three bindings, each with the parameter type its call helper must declare. */
  const BINDINGS: Record<string, string> = { "programs/names.ts": "NamesFunction", "programs/letters.ts": "LettersFunction", "programs/jobs.ts": "JobsFunction", "programs/listings.ts": "ListingsFunction", "programs/requests.ts": "RequestsFunction", "programs/cards.ts": "CardsFunction" };
  BINDINGS["programs/reviews.ts"] = "ReviewsFunction";
  BINDINGS["programs/credentials.ts"] = "CredentialsFunction";
  BINDINGS["programs/marks.ts"] = "MarksFunction";
  BINDINGS["programs/opportunities.ts"] = "OpportunitiesFunction";
  /** A declaration of the name `call` as a const, let, var or function. */
  const callDeclarations = (code: string) => code.match(/\b(?:const|let|var)\s+call\b|\bfunction\s+call\b/g) ?? [];

  it("the table lists some", () => {
    expect(names.size).toBeGreaterThan(10);
    expect(names).toContain("register");
  });

  it("are written as text only in function_table.ts, or as the name a binding hands its typed call helper", () => {
    for (const name of shipped.filter((n) => n !== "function_table.ts")) {
      const code = name in BINDINGS ? codeOf(read(join(SRC, name))).replace(typedCall, "call(") : codeOf(read(join(SRC, name)));
      const found = [...code.matchAll(/["'`]([a-z_]+)["'`]/g)].map((m) => m[1]!).filter((s) => names.has(s));
      expect(found, name).toEqual([]);
    }
  });

  it("the typed call helper is used only in the bindings, each declaring it once with its table's function type", () => {
    for (const name of shipped.filter((n) => !(n in BINDINGS))) expect(new RegExp(typedCall.source).test(codeOf(read(join(SRC, name)))), name).toBe(false);
    for (const [name, type] of Object.entries(BINDINGS)) {
      expect(shipped, name).toContain(name);
      const code = codeOf(read(join(SRC, name)));
      expect(callDeclarations(code), name).toHaveLength(1);
      expect(new RegExp(`\\bconst call = \\(fn: ${type}, `).test(code), name).toBe(true);
    }
  });

  it("the scan does not let a string with // in it hide the rest of its line", () => {
    const code = codeOf('export const a = "x//y", b = "register"; // "register" in a comment');
    expect([...code.matchAll(/["'`]([a-z_]+)["'`]/g)].map((m) => m[1]!).filter((s) => names.has(s))).toEqual(["register"]);
    expect(codeOf("const a = 1; // register")).toBe("const a = 1; ");
    expect(codeOf('const u = "https://x"; const v = "//y";')).toBe('const u = "https://x"; const v = "//y";');
  });
});

describe("Aleo's credits program", () => {
  it("is named in program_table.ts only", () => {
    const credits = new RegExp(word("credits", "\\.aleo"));
    for (const name of shipped.filter((n) => n !== "program_table.ts")) expect(credits.test(read(join(SRC, name))), name).toBe(false);
  });
});

describe("this app's own names and words", () => {
  const files = () => [...all.map((n) => join(SRC, n)), README, join(PACKAGE, "package.json"), join(PACKAGE, "tsconfig.json")];

  it("no name of the app this one was built beside is left in any file", () => {
    const other = new RegExp([word("p", "n", "w"), word("h", "e", "w", "n"), word("proven", " national")].join("|"), "i");
    for (const path of files()) {
      read(path)
        .split("\n")
        .forEach((line, i) => expect(other.test(line), `${path}:${i + 1}`).toBe(false));
    }
  });

  it("no comment tells the story of where the code came from", () => {
    const story = new RegExp([`\\b${word("ported", " from")}\\b`, `\\b${word("port", " of")}\\b`, word("copied", " from"), word("used", " to be"), word("formerly")].join("|"), "i");
    for (const path of files().filter((p) => !p.endsWith(THIS_FILE))) expect(story.test(read(path)), path).toBe(false);
  });

  it("no word from fishing in a comment, a string or the README", () => {
    const fishing = new RegExp(`\\b(${[word("ho", "ok"), word("ba", "it"), word("lu", "re"), word("re", "el"), word("ca", "st"), word("ph", "ish"), word("tack", "le"), word("ca", "tch")].join("|")})(e[sd]|s|ing)?\\b`, "i");
    for (const name of all.filter((n) => n !== THIS_FILE)) {
      const text = read(join(SRC, name));
      const prose = [commentsOf(text), ...[...text.matchAll(/"([^"\n]*)"/g)].map((m) => m[1]!)].join("\n");
      expect(fishing.exec(prose)?.[0] ?? null, name).toBeNull();
    }
    expect(fishing.exec(read(README))?.[0] ?? null).toBeNull();
  });

  it("no em dash or en dash", () => {
    const dashes = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);
    for (const path of files()) {
      read(path)
        .split("\n")
        .forEach((line, i) => expect(dashes.test(line), `${path}:${i + 1}`).toBe(false));
    }
  });
});

describe("the public API", () => {
  it("does not hand out the test helpers or the internals", () => {
    const names = Object.keys(api);
    for (const internal of ["virtualClock", "scriptedFetch", "drive", "seeded", "createLimiter", "createReadCache", "bech32mDecode", "mappingPath"]) expect(names).not.toContain(internal);
    expect(read(join(SRC, "index.ts"))).not.toMatch(/test_support|export \* from/);
  });

  it("offers the reads, the check, the table and the codecs", () => {
    for (const name of ["createExplorer", "checkEditions", "isDeployed", "programTable", "pickNetwork", "readPage", "mappingListSource", "parseValue", "formatValue", "parseLiteral", "isAddress", "nameToField", "fieldToName", "packBytes", "unpackBytes", "publicKeyToFields", "fieldsToPublicKey", "lookupIdToFields", "fieldsToLookupId"]) {
      expect(names(api), name).toContain(name);
    }
  });
});

function names(o: object): string[] {
  return Object.keys(o);
}
