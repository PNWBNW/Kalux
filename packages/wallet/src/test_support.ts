// Test helpers: a virtual clock, a scripted fetch, transaction ids and an explorer on them. Used
// by the tests only; nothing shipped imports this file and index.ts does not export it.

import { type Clock, type Explorer, NETWORKS, type Network, createExplorer, isTransactionId } from "@kalux/chain";

/** A clock whose time moves only when a test moves it. */
export function virtualClock(start = Date.UTC(2026, 11, 4, 12, 0, 0)) {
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
  const fireNext = (): boolean => {
    if (timers.length === 0) return false;
    timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
    const t = timers.shift()!;
    now = Math.max(now, t.at);
    t.resolve();
    return true;
  };
  return { clock, fireNext, get now() { return now; }, get timers() { return timers.length; } };
}

export type VirtualClock = ReturnType<typeof virtualClock>;

export async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise<void>((r) => setImmediate(r));
}

/** Runs the virtual clock until `promise` settles, firing timers one at a time. */
export async function drive<T>(promise: Promise<T>, vc: VirtualClock, maxSteps = 10_000): Promise<T> {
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
  for (let i = 0; i < maxSteps; i++) {
    await flush();
    if (settled) break;
    if (!vc.fireNext()) {
      // WebCrypto (the edition check's SHA-256) runs outside the virtual clock, so give it real
      // time: up to 5 s, which a loaded CI runner needs (200 short waits proved too few there).
      const until = Date.now() + 3_000;
      while (!settled && Date.now() < until) await new Promise<void>((r) => setTimeout(r, 2));
      await flush();
      if (settled) break;
      throw new Error("drive: nothing left to run and the promise has not settled");
    }
  }
  if (!settled) throw new Error("drive: too many steps");
  if (failed) throw error;
  return value as T;
}

export type Reply = { readonly status: number; readonly body?: string } | "network_error";

export const json = (value: unknown, status = 200): Reply => ({ status, body: JSON.stringify(value) });
export const status = (code: number): Reply => ({ status: code, body: JSON.stringify({ message: "x" }) });

/** A fetch answering from a script: `route(url)` gives the replies for that address in order (the last repeats). */
export function scriptedFetch(route: (url: string) => readonly Reply[]) {
  const calls: string[] = [];
  const served = new Map<string, number>();
  const fetchFn = (url: string, _init: RequestInit): Promise<Response> => {
    calls.push(url);
    const replies = route(url);
    const n = served.get(url) ?? 0;
    served.set(url, n + 1);
    const reply = replies[Math.min(n, replies.length - 1)];
    if (reply === undefined || reply === "network_error") return Promise.reject(new TypeError("network error"));
    return Promise.resolve(new Response(reply.body ?? "", { status: reply.status }));
  };
  return { fetch: fetchFn, calls };
}

/** An explorer client on the virtual clock with a scripted fetch, jitter fixed at one half, and few retries. */
export function testExplorer(route: (url: string) => readonly Reply[], network: Network = NETWORKS.testnet): { explorer: Explorer; vc: VirtualClock; net: ReturnType<typeof scriptedFetch> } {
  const vc = virtualClock();
  const net = scriptedFetch(route);
  const explorer = createExplorer({ network, fetch: net.fetch, clock: vc.clock, random: () => 0.5, maxAttempts: 2, breakerThreshold: 1_000 });
  return { explorer, vc, net };
}

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const GENERATOR = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function polymod(values: readonly number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = (((chk & 0x1ffffff) << 5) ^ v) >>> 0;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk = (chk ^ GENERATOR[i]!) >>> 0;
  }
  return chk;
}

/** A well-formed transaction id (`at1...`) made from one seed byte. Not a real transaction. */
export function transactionId(seed: number): string {
  const bytes = new Uint8Array(32);
  bytes[0] = seed & 0xff;
  const data: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      data.push((acc >>> bits) & 31);
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) data.push((acc << (5 - bits)) & 31);
  const prefix = [..."at"];
  const expanded = [...prefix.map((c) => c.charCodeAt(0) >>> 5), 0, ...prefix.map((c) => c.charCodeAt(0) & 31)];
  const mod = polymod([...expanded, ...data, 0, 0, 0, 0, 0, 0]) ^ 0x2bc830a3;
  const checksum = [0, 1, 2, 3, 4, 5].map((i) => (mod >>> (5 * (5 - i))) & 31);
  const id = `at1${[...data, ...checksum].map((v) => CHARSET[v]).join("")}`;
  if (!isTransactionId(id)) throw new Error("test transaction id is not well formed");
  return id;
}
