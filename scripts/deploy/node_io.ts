// The real files, output, clock and network for the two commands (cli.ts).
//
// The only file of this folder that touches the disk or names the global fetch. The fetch is
// handed to packages/chain's explorer client, which makes GET requests of public data and nothing
// else; only the checker uses it.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { systemClock } from "../../packages/chain/src/index";
import type { Io } from "./cli";

export function nodeIo(): Io {
  return {
    readFile: async (path) => {
      try {
        return await readFile(path, "utf8");
      } catch {
        return null;
      }
    },
    writeFile: async (path, text) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, text, "utf8");
    },
    out: (line) => void process.stdout.write(`${line}\n`),
    err: (line) => void process.stderr.write(`${line}\n`),
    fetch: (url, init) => globalThis.fetch(url, init),
    clock: systemClock,
  };
}
