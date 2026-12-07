// The two commands of this folder, as functions of their arguments and an `Io` (files, output,
// the clock and a fetch). The .mjs files beside this one hand them the real ones (node_io.ts);
// the tests hand them files in memory and a scripted explorer.
//
//   reservationBatches   writes or checks the batch file and its manifest. No network.
//   checkReserved        reads the chain for the keys of chosen batches. Reads only.
//
// Neither takes a key, and neither sends a transaction: the batch file is input for the admin's
// workflow, which is not in this folder yet.
//
// Exit codes, both commands: 0 all is as it should be; 1 it is not (a file that fails its check,
// keys missing on chain); 2 the command could not tell (bad arguments, a file it cannot read, an
// explorer it cannot read). A caller must treat 2 as "not checked", never as 0.

import { type Clock, type FetchLike, NETWORKS, type NetworkName, createExplorer } from "../../packages/chain/src/index";
import { BATCH_FILE_NAME, type Batch, type BatchFile, MANIFEST_NAME, appWordCount, buildReservationBatchFile, describeProblem, isSha256Hex, verifyBatchFile } from "./batch_file";
import { DEFAULT_PAGE_BATCHES, DEFAULT_ROUNDS, type KeyAt, type Report, checkReserved } from "./reserved_check";

export type Io = {
  /** A file's text, or null when it cannot be read. */
  readonly readFile: (path: string) => Promise<string | null>;
  /** Writes a file, making its folder when it is not there. */
  readonly writeFile: (path: string, text: string) => Promise<void>;
  /** One line to standard output. */
  readonly out: (line: string) => void;
  /** One line to standard error. */
  readonly err: (line: string) => void;
  readonly fetch: FetchLike;
  readonly clock: Clock;
  readonly random?: () => number;
};

export const EXIT_OK = 0;
export const EXIT_NO = 1;
export const EXIT_UNKNOWN = 2;

export const BATCHES_USAGE = [
  "Writes the reservation batches: the keys of every name the admin reserves, 16 a line.",
  "",
  "  node scripts/deploy/reservation_batches.mjs                      print the counts and the SHA-256, write nothing",
  "  node scripts/deploy/reservation_batches.mjs --out <folder>       write the batch file and its manifest there",
  "  node scripts/deploy/reservation_batches.mjs --verify <file>      check a batch file written earlier",
  "",
  "  --expect <sha256>     fail unless the batch file's SHA-256 is this one",
  "  --manifest <file>     with --verify: the manifest to check against (default: the one beside the file, if any)",
  "",
  "Takes no key and uses no network.",
];

export const CHECK_USAGE = [
  "Reads the chain for the keys of the reservation batches and reports the ones still missing.",
  "",
  "  node scripts/deploy/check_reserved.mjs [options]",
  "",
  "  --file <file>         the batch file to check (default: the one this checkout writes)",
  "  --manifest <file>     its manifest, for names in the report (default: the one beside --file, if any)",
  "  --expect <sha256>     fail unless the batch file's SHA-256 is this one; without it, a --file",
  "                        must be the one this checkout writes",
  "  --batches <list>      all (default), or numbers and ranges: 1-200,305",
  "  --network <name>      testnet (default) or mainnet",
  `  --page <n>            batches read at a time (default ${DEFAULT_PAGE_BATCHES})`,
  `  --rounds <n>          times a page's failed reads are asked in all (default ${DEFAULT_ROUNDS})`,
  "  --report <file>       also write the result as JSON",
  "",
  "Takes no key and sends nothing: every request is a read of public data from the explorer.",
  "Exit code 0: every key read, none missing and none held by an account. 1: keys missing or held. 2: could not check.",
];

type Flags = Map<string, string>;

/** `--name value` pairs. Refuses an unknown flag, a flag given twice, a flag with no value, and anything else. */
function readFlags(argv: readonly string[], known: readonly string[]): Flags | string {
  const flags: Flags = new Map();
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i]!;
    const value = argv[i + 1];
    if (!flag.startsWith("--") || !known.includes(flag.slice(2))) return `Unknown argument: ${flag}`;
    if (value === undefined || value.startsWith("--")) return `${flag} needs a value`;
    if (flags.has(flag.slice(2))) return `${flag} is given twice`;
    flags.set(flag.slice(2), value);
  }
  return flags;
}

const wantsHelp = (argv: readonly string[]): boolean => argv.includes("--help") || argv.includes("-h");

/** The folder a path is in, and a path beside it. Paths are the caller's own; "/" is the one separator read. */
const beside = (path: string, name: string): string => {
  const cut = path.lastIndexOf("/");
  return cut === -1 ? name : `${path.slice(0, cut + 1)}${name}`;
};
const inFolder = (folder: string, name: string): string => (folder.endsWith("/") ? `${folder}${name}` : `${folder}/${name}`);

/** "854 of 16 and a last one of 14", or "855 of 16" when the last is full. */
function shape(batches: readonly Batch[]): string {
  const last = batches[batches.length - 1]!;
  const size = batches[0]!.keys.length;
  if (batches.length === 1) return `one of ${last.keys.length}`;
  return last.keys.length === size ? `${batches.length} of ${size}` : `${batches.length - 1} of ${size} and a last one of ${last.keys.length}`;
}

export async function reservationBatches(argv: readonly string[], io: Io): Promise<number> {
  if (wantsHelp(argv)) {
    BATCHES_USAGE.forEach(io.out);
    return EXIT_OK;
  }
  const flags = readFlags(argv, ["out", "verify", "expect", "manifest"]);
  if (typeof flags === "string") return usage(io, flags, BATCHES_USAGE);
  const out = flags.get("out");
  const verify = flags.get("verify");
  const expect = flags.get("expect");
  if (out !== undefined && verify !== undefined) return usage(io, "Give --out or --verify, not both", BATCHES_USAGE);
  if (flags.has("manifest") && verify === undefined) return usage(io, "--manifest goes with --verify", BATCHES_USAGE);
  if (expect !== undefined && !isSha256Hex(expect)) return usage(io, "--expect must be 64 lowercase hex characters", BATCHES_USAGE);

  const built = await buildReservationBatchFile();
  if (!built.ok) {
    io.err(describeProblem(built.reason));
    return EXIT_UNKNOWN;
  }
  const file = built.value;

  if (verify !== undefined) {
    const text = await io.readFile(verify);
    if (text === null) {
      io.err(`Cannot read ${verify}`);
      return EXIT_UNKNOWN;
    }
    const manifestPath = flags.get("manifest") ?? beside(verify, MANIFEST_NAME);
    const manifest = await io.readFile(manifestPath);
    if (manifest === null && flags.has("manifest")) {
      io.err(`Cannot read ${manifestPath}`);
      return EXIT_UNKNOWN;
    }
    const checked = await verifyBatchFile(text, { ...(manifest === null ? {} : { manifest }), ...(expect === undefined ? {} : { expect }) });
    if (!checked.ok) {
      io.out(`not verified: ${describeProblem(checked.reason)}`);
      return EXIT_NO;
    }
    if (checked.value.text !== file.text) {
      io.out(`not verified: the file is well formed, but it is not the one this checkout writes (SHA-256 ${file.sha256}); its own is ${checked.value.sha256}.`);
      return EXIT_NO;
    }
    io.out(`names: ${checked.value.keys}`);
    io.out(`batches: ${checked.value.batches.length} (${shape(checked.value.batches)})`);
    io.out(`sha256: ${checked.value.sha256}`);
    io.out(manifest === null ? "manifest: none read" : "manifest: agrees with the file");
    io.out("verified: this is the batch file this checkout writes");
    return EXIT_OK;
  }

  if (expect !== undefined && expect !== file.sha256) {
    io.out(`not written: ${describeProblem({ problem: "sha256_differs", expected: expect, found: file.sha256 })}`);
    return EXIT_NO;
  }
  io.out(`names: ${file.keys} (the app's own words first: ${appWordCount()})`);
  io.out(`batches: ${file.batches.length} (${shape(file.batches)})`);
  io.out(`sha256: ${file.sha256}`);
  io.out(`manifest sha256: ${file.manifestSha256}`);
  if (out === undefined) {
    io.out("nothing written: give --out <folder> to write the batch file and its manifest");
    return EXIT_OK;
  }
  const filePath = inFolder(out, BATCH_FILE_NAME);
  const manifestPath = inFolder(out, MANIFEST_NAME);
  await io.writeFile(filePath, file.text);
  await io.writeFile(manifestPath, file.manifest);
  io.out(`file: ${filePath}`);
  io.out(`manifest: ${manifestPath}`);
  return EXIT_OK;
}

function usage(io: Io, problem: string, lines: readonly string[]): number {
  io.err(problem);
  io.err("");
  lines.forEach(io.err);
  return EXIT_UNKNOWN;
}

/** "all", or numbers and ranges from 1 to `count`: "1-200,305". The numbers come back once each, in order. */
export function chooseBatches(list: string, count: number): number[] | null {
  if (list === "all") return Array.from({ length: count }, (_, i) => i + 1);
  const chosen = new Set<number>();
  for (const part of list.split(",")) {
    const m = /^([1-9][0-9]{0,6})(?:-([1-9][0-9]{0,6}))?$/.exec(part);
    if (!m) return null;
    const from = Number(m[1]);
    const to = m[2] === undefined ? from : Number(m[2]);
    if (from > to || to > count) return null;
    for (let n = from; n <= to; n++) chosen.add(n);
  }
  return [...chosen].sort((a, b) => a - b);
}

/** Numbers in order as ranges, in the form `--batches` takes: [1, 2, 3, 7] is "1-3,7". */
export function ranges(numbers: readonly number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < numbers.length; ) {
    let j = i;
    while (j + 1 < numbers.length && numbers[j + 1] === numbers[j]! + 1) j++;
    parts.push(i === j ? `${numbers[i]}` : `${numbers[i]}-${numbers[j]}`);
    i = j + 1;
  }
  return parts.join(",");
}

const wholeFlag = (flags: Flags, name: string, min: number, max: number): number | undefined | null => {
  const text = flags.get(name);
  if (text === undefined) return undefined;
  if (!/^[1-9][0-9]{0,3}$/.test(text)) return null;
  const n = Number(text);
  return n >= min && n <= max ? n : null;
};

/** How many batches the output names one by one before it points to the report. */
const LISTED = 20;

export async function checkReservedCommand(argv: readonly string[], io: Io): Promise<number> {
  if (wantsHelp(argv)) {
    CHECK_USAGE.forEach(io.out);
    return EXIT_OK;
  }
  const flags = readFlags(argv, ["file", "manifest", "expect", "batches", "network", "page", "rounds", "report"]);
  if (typeof flags === "string") return usage(io, flags, CHECK_USAGE);
  const expect = flags.get("expect");
  if (expect !== undefined && !isSha256Hex(expect)) return usage(io, "--expect must be 64 lowercase hex characters", CHECK_USAGE);
  const networkName = flags.get("network") ?? "testnet";
  if (networkName !== "testnet" && networkName !== "mainnet") return usage(io, "--network must be testnet or mainnet", CHECK_USAGE);
  const page = wholeFlag(flags, "page", 1, 64);
  const rounds = wholeFlag(flags, "rounds", 1, 10);
  if (page === null) return usage(io, "--page must be a whole number from 1 to 64", CHECK_USAGE);
  if (rounds === null) return usage(io, "--rounds must be a whole number from 1 to 10", CHECK_USAGE);
  if (flags.has("manifest") && !flags.has("file")) return usage(io, "--manifest goes with --file", CHECK_USAGE);

  // The batches: a file written earlier, checked before it is used, or the ones this checkout writes.
  let file: BatchFile;
  const path = flags.get("file");
  if (path === undefined) {
    const built = await buildReservationBatchFile();
    if (!built.ok) return couldNotCheck(io, describeProblem(built.reason));
    if (expect !== undefined && expect !== built.value.sha256) return couldNotCheck(io, describeProblem({ problem: "sha256_differs", expected: expect, found: built.value.sha256 }));
    file = built.value;
  } else {
    const text = await io.readFile(path);
    if (text === null) return couldNotCheck(io, `Cannot read ${path}`);
    const manifestPath = flags.get("manifest") ?? beside(path, MANIFEST_NAME);
    const manifest = await io.readFile(manifestPath);
    if (manifest === null && flags.has("manifest")) return couldNotCheck(io, `Cannot read ${manifestPath}`);
    const checked = await verifyBatchFile(text, { ...(manifest === null ? {} : { manifest }), ...(expect === undefined ? {} : { expect }) });
    if (!checked.ok) return couldNotCheck(io, describeProblem(checked.reason));
    // Without --expect, only the file this checkout writes is checked: a well-formed file that is
    // cut short, stale or made by hand would otherwise read as done for whatever it holds.
    if (expect === undefined) {
      const built = await buildReservationBatchFile();
      if (!built.ok) return couldNotCheck(io, describeProblem(built.reason));
      if (checked.value.text !== built.value.text) {
        return couldNotCheck(io, `The batch file is not the one this checkout writes (SHA-256 ${built.value.sha256}); its own is ${checked.value.sha256}. Give --expect <sha256> to check it anyway.`);
      }
    }
    file = checked.value;
  }

  const numbers = chooseBatches(flags.get("batches") ?? "all", file.batches.length);
  if (numbers === null || numbers.length === 0) return usage(io, `--batches must be all, or numbers and ranges from 1 to ${file.batches.length}, such as 1-200,305`, CHECK_USAGE);
  const batches = numbers.map((n) => file.batches[n - 1]!);

  const network = NETWORKS[networkName satisfies NetworkName];
  const explorer = createExplorer({ network, fetch: io.fetch, clock: io.clock, ...(io.random ? { random: io.random } : {}), cacheMs: { mapping: 0 } });
  io.out(`network: ${network.name}`);
  io.out(`batch file sha256: ${file.sha256}`);
  io.out(`batches: ${ranges(numbers)} (${numbers.length} of ${file.batches.length})`);

  const report = await checkReserved({
    explorer,
    batches,
    clock: io.clock,
    ...(page === undefined ? {} : { pageBatches: page }),
    ...(rounds === undefined ? {} : { rounds }),
    onPage: (p) => io.err(`read batches ${p.firstBatch} to ${p.lastBatch} (page ${p.page} of ${p.pages}): ${p.read} keys read, ${p.missing} missing`),
  });

  io.out(`keys read: ${report.read} of ${report.keys}`);
  io.out(`reserved: ${report.reserved} of ${report.keys}`);
  io.out(`kept for one account: ${report.kept.length}`);
  io.out(`held by an account: ${report.held.length}`);
  io.out(`missing: ${report.missing.length}`);
  listKeys(io, "kept for one account", report.kept);
  listKeys(io, "held by an account", report.held);
  listKeys(io, "missing", report.missing);
  if (report.held.length > 0) io.out("held by an account, not by the reservation: look before opening registration");
  if (report.resend.length > 0) io.out(`resend: ${ranges(report.resend)}`);
  if (report.stopped !== null) {
    const s = report.stopped;
    io.out(`stopped at batch ${s.batch}: ${s.keys} keys could not be read (${s.reason}${s.status === undefined ? "" : `, HTTP ${s.status}`})`);
    if (s.status === 404) io.out("the explorer has no such mapping there: the names program may not be deployed on this network");
    io.out(`not read: ${ranges(report.notRead)}`);
  }
  io.out(`verdict: ${VERDICT_WORDS[report.verdict]}`);

  const reportPath = flags.get("report");
  if (reportPath !== undefined) await io.writeFile(reportPath, reportText(report, network.name, file));
  return report.verdict === "done" ? EXIT_OK : report.verdict === "missing" ? EXIT_NO : EXIT_UNKNOWN;
}

const VERDICT_WORDS = { done: "done", missing: "missing", could_not_check: "could not check" } as const;

function couldNotCheck(io: Io, why: string): number {
  io.err(why);
  io.out(`verdict: ${VERDICT_WORDS.could_not_check}`);
  return EXIT_UNKNOWN;
}

/** One line per batch with such a key, the first `LISTED` batches only. */
function listKeys(io: Io, what: string, keys: readonly KeyAt[]): void {
  const byBatch = new Map<number, KeyAt[]>();
  for (const at of keys) byBatch.set(at.batch, [...(byBatch.get(at.batch) ?? []), at]);
  const rows = [...byBatch.entries()];
  for (const [batch, list] of rows.slice(0, LISTED)) {
    const names = list.every((at) => at.name !== null) ? ` (${list.map((at) => at.name).join(", ")})` : "";
    io.out(`${what} in batch ${batch}: ${list.length === 1 ? "slot" : "slots"} ${list.map((at) => at.slot).join(", ")}${names}`);
  }
  if (rows.length > LISTED) io.out(`${what} in ${rows.length - LISTED} more batches: see --report`);
}

/** The result as JSON, the same bytes for the same result. */
export function reportText(report: Report, network: string, file: BatchFile): string {
  const key = (at: KeyAt) => ({ batch: at.batch, slot: at.slot, key: `${at.key}field`, name: at.name });
  return `${JSON.stringify(
    {
      verdict: report.verdict,
      network,
      sha256: file.sha256,
      batches_in_file: file.batches.length,
      chosen: ranges(report.chosen),
      keys: report.keys,
      read: report.read,
      reserved: report.reserved,
      kept: report.kept.map(key),
      held: report.held.map(key),
      missing: report.missing.map(key),
      resend: report.resend,
      stopped: report.stopped,
      not_read: report.notRead,
    },
    null,
    2,
  )}\n`;
}
