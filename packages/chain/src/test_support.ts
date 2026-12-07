// Test helpers: a virtual clock, a scripted fetch and a seeded random source. Used by the tests
// only; nothing shipped imports this file and index.ts does not export it.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import type { Clock } from "./clock";
import { createExplorer, type Explorer, type ExplorerOptions } from "./explorer";
import { NETWORKS } from "./networks";
import type { ProgramName } from "./program_names";
import { buildProgramTable } from "./program_table";
import { type FunctionSpec, inputSpecs } from "./function_table";
import type { MappingSpec } from "./programs/binding";
import { type AleoValue, parseValue } from "./value";

/** A clock whose time moves only when a test moves it. */
export function virtualClock(start = Date.UTC(2026, 11, 3, 12, 0, 0)) {
  let now = start;
  let seq = 0;
  const timers: { at: number; seq: number; resolve: () => void }[] = [];
  const clock: Clock = {
    now: () => now,
    sleep(ms, signal) {
      return new Promise<void>((resolve) => {
        if (signal?.aborted) return resolve();
        const timer = { at: now + Math.max(0, ms), seq: seq++, resolve };
        timers.push(timer);
        signal?.addEventListener(
          "abort",
          () => {
            const i = timers.indexOf(timer);
            if (i !== -1) timers.splice(i, 1);
            resolve();
          },
          { once: true },
        );
      });
    },
  };
  /** Fires the earliest timer, moving time to it. False when there is none. */
  const fireNext = (): boolean => {
    if (timers.length === 0) return false;
    timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
    const t = timers.shift()!;
    now = Math.max(now, t.at);
    t.resolve();
    return true;
  };
  /** Moves time forward by `ms`, firing every timer due on the way. */
  const advance = async (ms: number): Promise<void> => {
    const target = now + ms;
    for (;;) {
      await flush();
      timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
      const t = timers[0];
      if (!t || t.at > target) break;
      timers.shift();
      now = t.at;
      t.resolve();
    }
    now = target;
    await flush();
  };
  return { clock, fireNext, advance, get now() { return now; }, get timers() { return timers.length; } };
}

export type VirtualClock = ReturnType<typeof virtualClock>;

/** Lets every pending promise callback run. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise<void>((r) => setImmediate(r));
}

/** Runs the virtual clock until `promise` settles, firing timers one at a time. */
export async function drive<T>(promise: Promise<T>, vc: VirtualClock): Promise<T> {
  let settled = false;
  let value: T | undefined;
  let error: unknown;
  let failed = false;
  promise.then(
    (v) => {
      settled = true;
      value = v;
    },
    (e: unknown) => {
      settled = true;
      failed = true;
      error = e;
    },
  );
  for (let i = 0; i < 10_000; i++) {
    await flush();
    if (settled) break;
    if (!vc.fireNext()) {
      // Nothing on the virtual clock: give work outside it (WebCrypto runs on another thread)
      // real time before deciding the promise is stuck: up to 3 s, which a loaded CI runner needs, and under vitest's 5 s test limit so a stuck promise fails with this error rather than a bare timeout
      // (200 short waits proved too few there).
      const until = Date.now() + 3_000;
      while (!settled && Date.now() < until) await new Promise<void>((r) => setTimeout(r, 2));
      await flush();
      if (settled) break;
      throw new Error("drive: nothing left to run and the promise has not settled");
    }
  }
  if (failed) throw error;
  return value as T;
}

export type Reply =
  | { readonly status: number; readonly body?: string; readonly headers?: Record<string, string> }
  | "network_error"
  | "hang";

export const json = (value: unknown, status = 200, headers: Record<string, string> = {}): Reply => ({ status, body: JSON.stringify(value), headers });
export const status = (code: number, headers: Record<string, string> = {}): Reply => ({ status: code, body: JSON.stringify({ statusCode: code, message: "x" }), headers });

export type Call = { readonly url: string; readonly init: RequestInit; readonly at: number };

/**
 * A fetch that answers from a script: `route(url)` gives the replies for that address in order
 * (the last one repeats). "hang" never answers until the request's signal aborts.
 */
export function scriptedFetch(vc: VirtualClock, route: (url: string) => readonly Reply[]) {
  const calls: Call[] = [];
  const served = new Map<string, number>();
  let open = 0;
  let maxOpen = 0;
  const fetchFn = (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init, at: vc.now });
    const replies = route(url);
    const n = served.get(url) ?? 0;
    served.set(url, n + 1);
    const reply = replies[Math.min(n, replies.length - 1)];
    open++;
    maxOpen = Math.max(maxOpen, open);
    const finish = <T>(p: Promise<T>) => p.finally(() => open--);
    if (reply === undefined || reply === "network_error") return finish(Promise.reject(new TypeError("network error")));
    if (reply === "hang") {
      return finish(
        new Promise<Response>((_, reject) => {
          const signal = init.signal;
          if (signal?.aborted) reject(new DOMException("aborted", "AbortError"));
          signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
        }),
      );
    }
    const body = reply.status === 204 || reply.status === 304 ? null : (reply.body ?? "");
    return finish(Promise.resolve(new Response(body, { status: reply.status, headers: reply.headers ?? {} })));
  };
  return { fetch: fetchFn, calls, get open() { return open; }, get maxOpen() { return maxOpen; } };
}

/** A seeded random source in [0, 1) (mulberry32), so random tests repeat exactly. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random bytes from a seeded source. */
export function seededBytes(random: () => number, length: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) out[i] = Math.floor(random() * 256);
  return out;
}

export const BASE = NETWORKS.testnet.explorerBase;

/** An explorer client on the virtual clock with a scripted fetch, jitter fixed at one half. */
export function testExplorer(route: (url: string) => readonly Reply[], options: Partial<ExplorerOptions> = {}): { explorer: Explorer; vc: VirtualClock; net: ReturnType<typeof scriptedFetch> } {
  const vc = virtualClock();
  const net = scriptedFetch(vc, route);
  const explorer = createExplorer({ network: NETWORKS.testnet, fetch: net.fetch, clock: vc.clock, random: () => 0.5, ...options });
  return { explorer, vc, net };
}

// The programs' Leo source, read by the binding tests to compare their tables with it.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const leoSource = (program: string) => readFileSync(join(ROOT, "programs", program, "src", "main.leo"), "utf8");

/** The functions inside `program ... { }` (not the helpers outside it, not `final fn`), with their inputs. */
export function leoFunctions(text: string): Record<string, { name: string; type: string; visibility: "public" | "private" }[]> {
  const body = text.slice(text.indexOf("\nprogram "));
  const out: Record<string, { name: string; type: string; visibility: "public" | "private" }[]> = {};
  for (const m of body.matchAll(/^ {4}fn (\w+)\(([^)]*)\)/gm)) {
    out[m[1]!] = m[2]!
      .split(",")
      .map((p) => p.trim())
      .filter((p) => p !== "")
      .map((p) => {
        const pm = /^(public |private )?(\w+): (.+)$/.exec(p)!;
        return { name: pm[2]!, type: pm[3]!.trim(), visibility: pm[1] === "public " ? "public" : "private" };
      });
  }
  return out;
}

export function leoMappings(text: string): Record<string, MappingSpec> {
  const out: Record<string, MappingSpec> = {};
  for (const m of text.matchAll(/mapping (\w+): (.+?) => (.+?);/g)) out[m[1]!] = { key: m[2]!.trim(), value: m[3]!.trim() };
  return out;
}

/** The members of each struct and record, in order, with their types. */
export function leoStructs(text: string): Record<string, [string, string][]> {
  const out: Record<string, [string, string][]> = {};
  for (const m of text.matchAll(/(?:struct|record) (\w+) \{([^}]*)\}/g)) {
    out[m[1]!] = m[2]!
      .split("\n")
      .map((l) => l.replace(/\/\/.*$/, "").trim())
      .flatMap((l) => l.split(","))
      .map((l) => l.trim())
      .filter((l) => l !== "")
      .map((l) => {
        const [n, t] = l.split(":").map((s) => s.trim());
        return [n!, t!] as [string, string];
      });
  }
  return out;
}



/** True when `value` is a value of Leo type `type`, structs looked up in `structs`. */
export function ofType(value: AleoValue, type: string, structs: Record<string, [string, string][]>): boolean {
  const array = /^\[(.+); (\d+)\]$/.exec(type);
  if (array) return value.kind === "array" && value.items.length === Number(array[2]) && value.items.every((v) => ofType(v, array[1]!, structs));
  const struct = structs[type];
  if (struct) return value.kind === "struct" && value.members.length === struct.length && struct.every(([n, t], i) => value.members[i]![0] === n && ofType(value.members[i]![1], t, structs));
  return value.kind === "literal" && value.literal.type === type && value.visibility === undefined;
}

/** Fails unless the inputs are exactly the function's, in number, order and type. */
export function expectConforms(spec: FunctionSpec, inputs: readonly string[], structs: Record<string, [string, string][]>) {
  expect(inputs.length).toBe(spec.inputs.length);
  inputSpecs(spec).forEach((input, i) => {
    const v = parseValue(inputs[i]!);
    expect(v.ok, `${input.name}: ${inputs[i]}`).toBe(true);
    if (v.ok) expect(ofType(v.value, input.type, structs), `${input.name} is a ${input.type}: ${inputs[i]}`).toBe(true);
  });
}


/** A testnet program table in which the names, letters and jobs programs are deployed (their pins are made up). */
export const DEPLOYED_TABLE = buildProgramTable("testnet", {
  kalux_names_v1: { edition: 0, sha256: "1".repeat(64) },
  kalux_letters_v1: { edition: 0, sha256: "2".repeat(64) },
  kalux_jobs_v1: { edition: 0, sha256: "3".repeat(64) },
} satisfies Partial<Record<ProgramName, { edition: number; sha256: string }>>);
