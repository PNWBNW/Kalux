// Runs the TypeScript in this folder, and the packages it imports, under plain Node.
//
// The reservation scripts are written in TypeScript because what they read is: the reserved list
// (packages/core) and the name keys, the program table and the explorer client (packages/chain).
// Node runs TypeScript only with imports that end in ".ts" and only without the syntax it cannot
// erase; the packages are written for a bundler and have neither. So this file teaches the one
// Node process it runs in two things, and nothing else:
//
//   - an import of "./x" or "../x" with no extension, from a file of this repository, that has an
//     "x.ts" beside it, means that file;
//   - a ".ts" file of this repository is turned into JavaScript by Node's own
//     `stripTypeScriptTypes` in "transform" mode (types removed, the few other TypeScript-only
//     forms rewritten), with no type check: `pnpm typecheck` and `pnpm test` are the checks.
//
// Node prints one line on stderr saying `stripTypeScriptTypes` is experimental. That is true and
// is left to show. It needs Node 22.15 or newer and the packages installed
// (`pnpm install --frozen-lockfile`), since packages/chain imports @kalux/core and @kalux/crypto
// through node_modules.
//
// No key is read here and nothing is sent: this file touches no network at all.

import { existsSync, readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT_URL = new URL("../../", import.meta.url).href;

/** True for a file of this repository that is not an installed package. */
const isOurs = (url) => typeof url === "string" && url.startsWith(ROOT_URL) && !url.slice(ROOT_URL.length).includes("node_modules/");

let registered = false;

function register() {
  if (registered) return;
  const { registerHooks, stripTypeScriptTypes } = nodeModule;
  if (typeof registerHooks !== "function" || typeof stripTypeScriptTypes !== "function") {
    throw new Error(`These scripts need Node 22.15 or newer; this is ${process.version}.`);
  }
  registerHooks({
    resolve(specifier, context, next) {
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && isOurs(context.parentURL)) {
        const target = new URL(specifier, context.parentURL);
        if (!/\.[A-Za-z0-9]+$/.test(target.pathname) && existsSync(`${fileURLToPath(target)}.ts`)) {
          return { url: `${target.href}.ts`, format: "module", shortCircuit: true };
        }
      }
      return next(specifier, context);
    },
    load(url, context, next) {
      if (isOurs(url) && url.endsWith(".ts")) {
        const source = stripTypeScriptTypes(readFileSync(fileURLToPath(url), "utf8"), { mode: "transform", sourceUrl: url });
        return { format: "module", source, shortCircuit: true };
      }
      return next(url, context);
    },
  });
  registered = true;
}

/**
 * Runs one command of cli.ts with this process's arguments and the real files, clock and network
 * (node_io.ts), and ends the process with the code it answers: 0, 1 or 2 (README.md).
 */
export async function run(command) {
  let code = 2;
  try {
    register();
    const cli = await import(pathToFileURL(fileURLToPath(new URL("./cli.ts", import.meta.url))).href);
    const { nodeIo } = await import(pathToFileURL(fileURLToPath(new URL("./node_io.ts", import.meta.url))).href);
    const main = cli[command];
    if (typeof main !== "function") throw new Error(`cli.ts has no command ${command}`);
    code = await main(process.argv.slice(2), nodeIo());
  } catch (e) {
    process.stderr.write(`${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`);
    code = 2;
  }
  process.exitCode = code;
}
