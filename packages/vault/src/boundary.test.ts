// What this package may reach, checked by reading its own source. The repository's boundary
// script checks some of this for every package; these checks are stricter and travel with the vault.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as api from "./index";

const SRC = dirname(fileURLToPath(import.meta.url));
const PACKAGE = dirname(SRC);
const THIS_FILE = "boundary.test.ts";

const read = (path: string) => readFileSync(path, "utf8");
const all = readdirSync(SRC).filter((name) => name.endsWith(".ts")).sort();
const isTest = (name: string) => name.endsWith(".test.ts") || name === "test_support.ts";
const shipped = all.filter((name) => !isTest(name));
const tests = all.filter(isTest);

const imports = (text: string) => [...text.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*|^import\s+)["']([^"']+)["']/gm)].map((m) => m[1]!);
const word = (...pieces: string[]) => pieces.join("");
/** The word list's own text: the 2,048 words between the backticks. */
const WORD_LIST = /WORDS: readonly string\[\] = `[^`]*`/;

describe("the files", () => {
  it("are all in src, with nothing hidden in a folder", () => {
    expect(readdirSync(SRC, { withFileTypes: true }).filter((entry) => entry.isDirectory())).toEqual([]);
    expect(shipped.length).toBeGreaterThan(15);
    expect(shipped).toContain("index.ts");
    expect(shipped).toContain("store_indexeddb.ts");
  });
});

describe("no runtime dependency", () => {
  it("is declared", () => {
    const manifest = JSON.parse(read(join(PACKAGE, "package.json"))) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; peerDependencies?: unknown };
    expect(manifest.dependencies ?? {}).toEqual({});
    expect(manifest.peerDependencies).toBeUndefined();
    expect(Object.keys(manifest.devDependencies ?? {})).toEqual(["fake-indexeddb"]);
  });

  it("is imported: shipped files import only each other", () => {
    for (const name of shipped) {
      for (const target of imports(read(join(SRC, name)))) {
        expect(target, `${name} imports ${target}`).toMatch(/^\.\/[a-z_]+$/);
        expect(all, `${name} imports ${target}`).toContain(`${target.slice(2)}.ts`);
        expect(isTest(`${target.slice(2)}.ts`), `${name} imports test code`).toBe(false);
      }
    }
  });

  it("is imported by the tests either, beyond the test runner, the pretend IndexedDB and Node", () => {
    for (const name of tests) {
      for (const target of imports(read(join(SRC, name)))) {
        if (target.startsWith("./")) continue;
        expect(["vitest", "fake-indexeddb", "node:fs", "node:path", "node:url", "node:crypto"], `${name} imports ${target}`).toContain(target);
      }
    }
  });
});

describe("no network and no other storage", () => {
  // Spelled in pieces so this file does not trip its own search.
  const banned: [string, RegExp][] = [
    [word("local", "Storage"), new RegExp(word("local", "Storage"), "i")],
    [word("session", "Storage"), new RegExp(word("session", "Storage"), "i")],
    [word("fet", "ch"), new RegExp(`\\b${word("fet", "ch")}\\b`)],
    [word("XMLHttp", "Request"), new RegExp(word("XMLHttp", "Request"), "i")],
    [word("Web", "Socket"), new RegExp(word("Web", "Socket"), "i")],
    [word("send", "Beacon"), new RegExp(word("send", "Beacon"), "i")],
    [word("Event", "Source"), new RegExp(word("Event", "Source"))],
    [word("Broadcast", "Channel"), new RegExp(word("Broadcast", "Channel"))],
    [word("service", "Worker"), new RegExp(word("service", "Worker"), "i")],
    [word("importScripts"), /importScripts/],
    [word("document.", "cookie"), new RegExp(word("document\\.", "cookie"))],
    [word("cookie", "Store"), new RegExp(word("cookie", "Store"))],
    [word("caches.", "open"), new RegExp(word("caches\\.", "open"))],
    ["a web address", /\b(?:https?|wss?):\/\//],
    [word("WebTrans", "port"), new RegExp(word("WebTrans", "port"))],
    [word("RTCPeer", "Connection"), new RegExp(word("RTCPeer", "Connection"))],
    ["eval", /\beval\s*\(|new\s+Function\s*\(/],
  ];

  it("in any shipped file, comments included", () => {
    for (const name of shipped) {
      // The word list is data: 2,048 everyday words, one of which is also the name of a browser function.
      const text = name === "passphrase_words.ts" ? read(join(SRC, name)).replace(WORD_LIST, "") : read(join(SRC, name));
      for (const [what, pattern] of banned) expect(pattern.test(text), `${name} mentions ${what}`).toBe(false);
    }
  });

  it("in any test file", () => {
    for (const name of tests.filter((n) => n !== THIS_FILE)) {
      const text = read(join(SRC, name));
      for (const [what, pattern] of banned) expect(pattern.test(text), `${name} mentions ${what}`).toBe(false);
    }
  });

  it("the word list really is the only place the function's name appears, and only as a word", () => {
    const text = read(join(SRC, "passphrase_words.ts"));
    expect(text).not.toMatch(new RegExp(`${word("fet", "ch")}\\s*\\(`));
    expect(text.replace(WORD_LIST, "")).not.toMatch(new RegExp(word("fet", "ch")));
  });

  it("the only global objects the shipped code names are the ones it is meant to use", () => {
    const seen = new Set<string>();
    for (const name of shipped) for (const m of read(join(SRC, name)).matchAll(/\b(?:globalThis|window|self|navigator|document)\.([A-Za-z]+)/g)) seen.add(m[0]);
    expect([...seen].sort()).toEqual(["globalThis.crypto", "globalThis.indexedDB", "globalThis.navigator", "navigator.locks", "navigator.storage"].filter((g) => seen.has(g)).sort());
    expect(seen.has("globalThis.indexedDB")).toBe(true);
  });
});

describe("IndexedDB", () => {
  it("is opened in one file only", () => {
    const users = shipped.filter((name) => /\bindexedDB\b|\bIDBFactory\b|\.open\s*\(\s*DB_NAME/.test(read(join(SRC, name)).replace(/^\s*(\/\/|\*|\/\*).*$/gm, "")));
    expect(users).toEqual(["store_indexeddb.ts"]);
  });

  it("is named kalux, and no other database name is written anywhere", () => {
    expect(api.DB_NAME).toBe("kalux");
    const opens = shipped.flatMap((name) => [...read(join(SRC, name)).matchAll(/\.open\s*\(([^,)]*)/g)].map((m) => `${name}: ${m[1]!.trim()}`));
    expect(opens).toEqual(["store_indexeddb.ts: DB_NAME"]);
  });
});

describe("this app's own names", () => {
  it("are the ones in use", () => {
    expect(api.VAULT_FORMAT).toBe("kalux-vault");
    expect(api.FORMAT_VERSION).toBe(1);
    expect(api.ACCOUNT_ID_PREFIX).toBe("kalux:acct:v1:");
    expect(api.ACCOUNT_FILE_EXTENSION).toBe(".kalux");
    expect(api.ACCOUNT_FILE_FORMAT).toBe("kalux-account");
    expect(api.KDF_ITERATIONS).toBe(600_000);
    expect(api.REMEMBER_MS).toBe(24 * 60 * 60 * 1000);
  });

  it("are the only ones: no name of the app this one was built beside is left in any file", () => {
    const other = new RegExp([word("p", "n", "w"), word("h", "e", "w", "n"), word("proven", " national"), word("quick", "books")].join("|"), "i");
    const files = [...all.map((name) => join(SRC, name)), join(PACKAGE, "README.md"), join(PACKAGE, "package.json"), join(PACKAGE, "tsconfig.json")];
    for (const path of files) {
      const lines = read(path).split("\n");
      lines.forEach((line, i) => expect(other.test(line), `${path}:${i + 1}`).toBe(false));
    }
  });

  it("and no comment tells the story of where the code came from", () => {
    const story = new RegExp([`\\b${word("ported", " from")}\\b`, `\\b${word("port", " of")}\\b`, word("copied", " from the"), word("used", " to be"), word("formerly")].join("|"), "i");
    for (const name of all.filter((n) => n !== THIS_FILE)) expect(story.test(read(join(SRC, name))), name).toBe(false);
    expect(story.test(read(join(PACKAGE, "README.md")))).toBe(false);
  });
});

describe("the writing", () => {
  it("uses no em dash or en dash", () => {
    const dashes = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);
    for (const name of all) {
      read(join(SRC, name))
        .split("\n")
        .forEach((line, i) => expect(dashes.test(line), `${name}:${i + 1}`).toBe(false));
    }
    read(join(PACKAGE, "README.md"))
      .split("\n")
      .forEach((line, i) => expect(dashes.test(line), `README.md:${i + 1}`).toBe(false));
  });
});

describe("the public API", () => {
  it("is everything index.ts exports, and nothing that hands out a key", () => {
    const names = Object.keys(api).sort();
    expect(names).toEqual(
      [
        ...["ACCOUNT_FILE_EXTENSION", "ACCOUNT_FILE_FORMAT", "ACCOUNT_ID_PREFIX", "CLOCK_SLACK_MS", "DB_NAME", "FORMAT_VERSION", "KDF_ITERATIONS", "KEY_MATERIAL_BYTES"],
        ...["MAX_COLLECTIONS", "MAX_EMAIL_LENGTH", "MAX_EXTERNAL_SLOTS", "MAX_USERNAME_LENGTH", "MIN_NEW_PASSPHRASE", "MIN_USERNAME_LENGTH", "REMEMBER_MS", "ROLES", "SUGGESTED_WORDS", "VAULT_FORMAT"],
        ...["IndexedDbStore", "MemoryStore", "VaultError", "createSerialiser", "vaultContext", "persistence", "requestPersistence"],
        ...["isCollectionName", "isRole", "isSlotLabel", "isUsername", "normalizeUsername", "vaultIdFor", "roleConflict", "mayCreateRole", "rolesHeld"],
        ...["checkNewPassphrase", "passphraseBits", "suggestPassphrase", "looksLikeRecoveryCode"],
        ...["createAccount", "unlockAccount", "unlockAll", "changePassphrase", "deleteAccount", "removeUnreadableAccount"],
        ...["addRecoveryKey", "removeRecoveryKey", "resetWithRecoveryKey", "addKeySlot", "removeKeySlot", "unlockWithKeySlot", "describeKeySlots"],
        ...["rememberSession", "resumeSession", "noteSeen", "forgetSession", "logOut", "exportAccount", "importAccount"],
      ].sort(),
    );
    for (const name of names) expect(name, name).not.toMatch(/sessionKey|dataKey|unwrap|rawKey|test|rounds/i);
  });

  it("has no way to choose the rounds of the passphrase's key: the tests' way is in one file, used by no shipped file, and not exported", () => {
    const door = word("contextWith", "TestRounds");
    const index = read(join(SRC, "index.ts"));
    expect(index).not.toContain(door);
    expect(index).not.toMatch(/kdfRounds|iterations/);
    expect(Object.keys(api)).not.toContain(door);
    expect(shipped.filter((name) => read(join(SRC, name)).includes(door))).toEqual(["context.ts"]);
    // Shipped code reads the rounds through one function and never from a property of the context.
    for (const name of shipped) expect(read(join(SRC, name)), name).not.toMatch(/ctx\.iterations|options\.iterations/);
    // The package offers one entry, so a file other than index.ts cannot be imported from outside.
    const manifest = JSON.parse(read(join(PACKAGE, "package.json"))) as { exports?: unknown };
    expect(manifest.exports).toEqual({ ".": "./src/index.ts" });
  });

  it("does not export the test helpers or the internals that touch keys", () => {
    const index = read(join(SRC, "index.ts"));
    for (const internal of ["test_support", "./sealed\";\nexport *", "key_slots", "./open", "./head", "./bytes"]) expect(index.includes(`"./${internal}"`) || index.includes(internal + '"'), internal).toBe(false);
    expect(index).not.toMatch(/export \* from/);
  });

  it("a session gives no way to its key", async () => {
    const { makeDevice, mustCreate } = await import("./test_support");
    const session = await mustCreate(makeDevice().ctx);
    const reachable = new Set<string>();
    for (let o: object | null = session; o && o !== Object.prototype; o = Object.getPrototypeOf(o) as object | null) for (const k of Reflect.ownKeys(o)) reachable.add(String(k));
    for (const name of reachable) expect(name).not.toMatch(/key/i);
    expect(Object.values(session).some((v) => v instanceof CryptoKey)).toBe(false);
    expect(JSON.stringify(session)).not.toMatch(/alg|AES/);
  });
});
