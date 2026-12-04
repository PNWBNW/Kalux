// What this package may reach and say, checked by reading the source: its own, and the rest of
// the repository's for the one rule that crosses packages (only send*.ts asks a wallet to execute).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FUNCTIONS } from "@kalux/chain";
import * as api from "./index";

const SRC = dirname(fileURLToPath(import.meta.url));
const PACKAGE = dirname(SRC);
const ROOT = join(PACKAGE, "..", "..");
const THIS_FILE = "boundary.test.ts";
const README = join(PACKAGE, "README.md");

const read = (path: string) => readFileSync(path, "utf8");
const word = (...pieces: string[]) => pieces.join("");
const all = readdirSync(SRC).filter((n) => /\.tsx?$/.test(n)).sort();
const isTest = (n: string) => n.endsWith(".test.ts") || n === "test_support.ts";
const shipped = all.filter((n) => !isTest(n));
const tests = all.filter(isTest);
const imports = (text: string) => [...text.matchAll(/(?:from\s+|import\s*\(\s*|^import\s+)["']([^"']+)["']/gm)].map((m) => m[1]!);
/**
 * The code with its comments taken out, so a comment explaining what is not done does not count.
 * A line comment counts only at the start of a line or after whitespace, so a `//` inside a
 * string such as "x//y" does not hide the rest of its line.
 */
const codeOf = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1");
const commentsOf = (text: string) =>
  text
    .split("\n")
    .filter((line) => /^\s*(\/\/|\*|\/\*)/.test(line) || /\/\/ /.test(line))
    .join("\n");

/** Every source file of the app and the packages, outside node_modules and build output. */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next" || entry === "out" || entry.startsWith(".")) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry)) out.push(path);
  }
  return out;
}
const repoSources = () => [join(ROOT, "app"), ...readdirSync(join(ROOT, "packages")).map((p) => join(ROOT, "packages", p))].flatMap(sourceFiles);

describe("the one write path", () => {
  // A guard against mistakes, not a security boundary: code running in the same page can always
  // build a name at run time. It fails on the names themselves, wherever they appear in code (a
  // call, `.call`, `.bind`, destructuring, a string key), not only on call syntax.
  const executeNames = [word("execute", "Transaction"), word("request", "Transaction"), word("request", "Execution")];
  const neverNames = [word("execute", "Deployment"), word("request", "Deploy"), word("request", "TransactionHistory"), word("transition", "ViewKeys"), word("request", "BulkTransactions"), word("prepare", "ShieldedUsdcxMint")];
  const execute = new RegExp(`\\b(${executeNames.join("|")})\\b`);
  const never = new RegExp(`\\b(${neverNames.join("|")})\\b`);
  /** The shipped files allowed to name the execute call: the write path, the port's type, and the fake that stands in for Shield. */
  const mayName = ["packages/wallet/src/send.ts", "packages/wallet/src/port.ts", "packages/wallet/src/fake_wallet.ts"];
  const isTestFile = (rel: string) => /\.test\.tsx?$/.test(rel) || rel.endsWith("/test_support.ts");

  it("found the files it scans", () => {
    const files = repoSources().map((p) => relative(ROOT, p));
    expect(files).toContain("packages/wallet/src/send.ts");
    expect(files.some((f) => f.startsWith("app/"))).toBe(true);
    expect(files.some((f) => f.startsWith("packages/chain/"))).toBe(true);
  });

  it("the scan sees the indirect ways of reaching the call, not only a plain call", () => {
    const name = executeNames[0]!;
    for (const sample of [`port.${name}(x)`, `port.${name}.call(port, x)`, `port.${name}.bind(port)(x)`, `const { ${name} } = port; ${name}(x)`, `port["${name}"](x)`, `const f = port.${name};`]) {
      expect(execute.test(codeOf(sample)), sample).toBe(true);
    }
    expect(execute.test(codeOf(`// ${name} in a comment`))).toBe(false);
  });

  it("nothing outside send.ts, the port's type and the fake names the execute call", () => {
    const naming: string[] = [];
    for (const path of repoSources()) {
      const rel = relative(ROOT, path);
      if (isTestFile(rel)) continue;
      if (execute.test(codeOf(read(path)))) naming.push(rel);
    }
    expect(naming.filter((f) => !mayName.includes(f))).toEqual([]);
    expect(naming).toContain("packages/wallet/src/send.ts");
  });

  it("send.ts asks once, and the follow never sends", () => {
    expect(codeOf(read(join(SRC, "send.ts"))).match(new RegExp(`\\.${word("execute", "Transaction")}\\s*\\(`, "g"))).toHaveLength(1);
    expect(execute.test(codeOf(read(join(SRC, "send_follow.ts"))))).toBe(false);
  });

  it("nothing in the repository deploys, reads history, takes view keys, decrypts or mints through the wallet", () => {
    for (const path of repoSources()) {
      if (path.endsWith(THIS_FILE)) continue;
      const code = codeOf(read(path));
      expect(never.exec(code)?.[0] ?? null, relative(ROOT, path)).toBeNull();
      // WebCrypto's subtle.decrypt is the vault's and allowed; a wallet's decrypt is not.
      expect(new RegExp(`(?<!subtle(\\(\\))?)\\.${word("decr", "ypt")}\\s*\\(`).exec(code)?.[0] ?? null, relative(ROOT, path)).toBeNull();
    }
  });
});

describe("dependencies", () => {
  it("shipped files import only each other, chain, the pinned wallet packages and React", () => {
    for (const name of shipped) {
      for (const target of imports(read(join(SRC, name)))) {
        if (target.startsWith("./")) {
          expect(isTest(`${target.slice(2)}.ts`), `${name} imports test code`).toBe(false);
          continue;
        }
        expect(["@kalux/chain", "@provablehq/aleo-types", "@provablehq/aleo-wallet-standard", "@provablehq/aleo-wallet-adapter-shield", "react"], `${name} imports ${target}`).toContain(target);
      }
    }
  });

  it("declares only what it imports: no wallet package it does not use", () => {
    const manifest = JSON.parse(read(join(PACKAGE, "package.json"))) as { dependencies?: Record<string, string> };
    expect(Object.keys(manifest.dependencies ?? {}).sort()).toEqual(["@kalux/chain", "@provablehq/aleo-types", "@provablehq/aleo-wallet-adapter-shield", "@provablehq/aleo-wallet-standard", "react"]);
    const used = new Set(shipped.flatMap((name) => imports(read(join(SRC, name)))));
    for (const dependency of Object.keys(manifest.dependencies ?? {})) expect(used.has(dependency), dependency).toBe(true);
  });

  it("the tests import only the runner, Node, this package and chain", () => {
    for (const name of tests) {
      for (const target of imports(read(join(SRC, name)))) {
        if (target.startsWith("./")) continue;
        expect(["vitest", "node:fs", "node:path", "node:url", "@kalux/chain", "@provablehq/aleo-wallet-standard"], `${name} imports ${target}`).toContain(target);
      }
    }
  });
});

describe("storage, logging and the network", () => {
  const banned: [string, RegExp][] = [
    [word("local", "Storage"), new RegExp(word("local", "Storage"), "i")],
    [word("session", "Storage"), new RegExp(word("session", "Storage"), "i")],
    [word("indexed", "DB"), new RegExp(word("indexed", "DB"), "i")],
    [word("IDB", "Factory"), new RegExp(word("IDB", "Factory"))],
    [word("document.", "cookie"), new RegExp(word("document\\.", "cookie"))],
    [word("caches.", "open"), new RegExp(word("caches\\.", "open"))],
    [word("XMLHttp", "Request"), new RegExp(word("XMLHttp", "Request"), "i")],
    [word("Web", "Socket"), new RegExp(`new\\s+${word("Web", "Socket")}`)],
    [word("send", "Beacon"), new RegExp(word("send", "Beacon"), "i")],
  ];

  it("no file uses browser storage or another way out", () => {
    for (const name of all.filter((n) => n !== THIS_FILE)) {
      const code = codeOf(read(join(SRC, name)));
      for (const [what, pattern] of banned) expect(pattern.test(code), `${name} uses ${what}`).toBe(false);
    }
  });

  it("no file logs: no console at all, so no input, record or answer is printed", () => {
    for (const name of all.filter((n) => n !== THIS_FILE)) expect(new RegExp(`\\b${word("con", "sole")}\\s*\\.`).test(codeOf(read(join(SRC, name)))), name).toBe(false);
  });

  it("no shipped file calls fetch: chain's explorer client does the reading", () => {
    for (const name of shipped) expect(new RegExp(`(?<![A-Za-z.])${word("fet", "ch")}\\s*\\(`).test(codeOf(read(join(SRC, name)))), name).toBe(false);
  });

  it("web addresses are written in shield.ts only", () => {
    for (const name of shipped.filter((n) => n !== "shield.ts")) expect(/\b(https?|wss?):\/\//.test(codeOf(read(join(SRC, name)))), name).toBe(false);
  });
});

describe("program and function names (rule K-09: they come from @kalux/chain's tables)", () => {
  const functionNames = new Set(Object.values(FUNCTIONS).flatMap((table) => Object.keys(table)));

  it("no program is named in shipped code", () => {
    for (const name of shipped) expect(/kalux_[a-z]+_v\d+/.test(codeOf(read(join(SRC, name)))), name).toBe(false);
  });

  it("no .aleo id is written out, Aleo's own credits program included", () => {
    for (const name of shipped) expect([...codeOf(read(join(SRC, name))).matchAll(/["'`]([^"'`\s]*\.aleo)["'`]/g)].map((m) => m[1]), name).toEqual([]);
  });

  it("no function name is written as text in shipped code", () => {
    expect(functionNames.size).toBeGreaterThan(10);
    for (const name of shipped) {
      const found = [...codeOf(read(join(SRC, name))).matchAll(/["'`]([a-z_]+)["'`]/g)].map((m) => m[1]!).filter((s) => functionNames.has(s));
      expect(found, name).toEqual([]);
    }
  });

  it("the function table is not kept here", () => {
    expect(all).not.toContain("functions.ts");
  });

  it("the scan does not let a string with // in it hide the rest of its line", () => {
    const code = codeOf('export const a = "x//y", b = "register"; // "register" in a comment');
    expect([...code.matchAll(/["'`]([a-z_]+)["'`]/g)].map((m) => m[1]!).filter((s) => functionNames.has(s))).toEqual(["register"]);
    expect(codeOf("const a = 1; // register")).toBe("const a = 1; ");
    expect(codeOf('const u = "https://x"; const v = "//y";')).toBe('const u = "https://x"; const v = "//y";');
  });
});

describe("program and function names in the app (rule K-09, read from here beside the one write path)", () => {
  // The app builds every write from @kalux/chain's builders and tables. Its shipped code never
  // writes out a program id, a .aleo id or a function name as the function of a call. A function
  // name elsewhere in the app is allowed: "register" can be the name of a step on a page.
  const functionNames = new Set(Object.values(FUNCTIONS).flatMap((table) => Object.keys(table)));
  const appShipped = () =>
    repoSources()
      .map((path) => relative(ROOT, path))
      .filter((rel) => rel.startsWith("app/") && !/\.test\.tsx?$/.test(rel) && !rel.endsWith("/test_support.ts"));
  /** What the scan finds in one file's code, comments taken out. */
  const strays = (code: string) => [
    ...[...code.matchAll(/kalux_[a-z]+_v\d+/g)].map((m) => m[0]),
    ...[...code.matchAll(/["'`]([^"'`\s]*\.aleo)["'`]/g)].map((m) => m[1]!),
    ...[...code.matchAll(/\bfunction\s*:\s*["'`]([a-z_0-9]+)["'`]/g)].map((m) => m[1]!).filter((s) => functionNames.has(s)),
  ];

  it("found the app's shipped files", () => {
    expect(appShipped().length).toBeGreaterThan(5);
  });

  it("the scan sees each kind of stray name, and not a step called register", () => {
    const sample = [`const p = "${word("kalux_names", "_v1")}";`, `const c = "${word("credits", ".aleo")}";`, `const r = { function: "register", inputs: [] };`].join("\n");
    expect(strays(codeOf(sample))).toEqual([word("kalux_names", "_v1"), word("credits", ".aleo"), "register"]);
    expect(strays(codeOf(`const [step, setStep] = useState<"check" | "register">("check");`))).toEqual([]);
    expect(strays(codeOf(`// ${word("kalux_names", "_v1")} in a comment`))).toEqual([]);
  });

  it("no shipped app file names a program, writes a .aleo id or gives a call a function name as text", () => {
    for (const rel of appShipped()) expect(strays(codeOf(read(join(ROOT, rel)))), rel).toEqual([]);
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
  it("does not hand out the test helpers", () => {
    const names = Object.keys(api);
    for (const internal of ["virtualClock", "scriptedFetch", "drive", "testExplorer", "transactionId", "walletRefusal", "shortMessage"]) expect(names).not.toContain(internal);
    expect(read(join(SRC, "index.ts"))).not.toMatch(/test_support|export \* from/);
  });

  it("offers the provider, the write path, signing, records and the fake wallet", () => {
    for (const name of ["ShieldProvider", "useShield", "useWrite", "createConnection", "sendWrite", "followTransaction", "checkRequest", "walletIsAsking", "whenWalletAnswers", "FUNCTIONS", "signMessage", "readRecords", "createFakeShield"]) {
      expect(Object.keys(api), name).toContain(name);
    }
  });

  it("does not hand out the real adapter: only ShieldProvider makes it, and only sendWrite asks it to execute", () => {
    expect(Object.keys(api)).not.toContain("createShieldAdapter");
    expect(Object.keys(api)).not.toContain("ShieldWalletAdapter");
  });
});
