// For the directory's tests only; nothing shipped imports this file.
//
// A fake Shield whose executeTransaction also runs the call on the fake directory chain, as a node
// would, and records whether it was accepted, so a test can send a write through the wallet's real
// write path (pinned-edition check, Shield, following the transaction) and read the result back.

import { isTransactionId } from "@kalux/chain";
import { type FakeShield, type ShieldPort, createFakeShield, sendWrite } from "@kalux/wallet";
import type { FakeDirectory } from "../components/directory/sample_directory";
import type { VaultSession, VaultTransaction } from "@kalux/vault";
import type { PublishDeps } from "./publish";

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const GENERATOR = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function polymod(values: readonly number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = (((chk & 0x1ffffff) << 5) ^ v) >>> 0;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk = (chk ^ (GENERATOR[i] as number)) >>> 0;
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

/** Shield connected as `address`, whose sends land on `chain` (accepted, or rejected when the program would refuse them). */
export async function shieldOver(chain: FakeDirectory, address: string, script: { decline?: boolean } = {}): Promise<{ fake: FakeShield; port: ShieldPort; rejected: string[] }> {
  const ids = Array.from({ length: 64 }, (_, i) => transactionId(i + 1));
  const fake = createFakeShield({
    address,
    execute: script.decline ? [{ error: "User rejected the transaction", name: "WalletTransactionError" }] : ids.map((transactionId) => ({ value: { transactionId } })),
  });
  await fake.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, []);
  const rejected: string[] = [];
  const port = new Proxy(fake, {
    get(target, prop, receiver) {
      if (prop !== "executeTransaction") return Reflect.get(target, prop, receiver);
      return async (options: { program: string; function: string; inputs: string[] }) => {
        const answer = await target.executeTransaction(options as never);
        const applied = chain.apply(address, options.program, options.function, options.inputs);
        if (!applied.ok) rejected.push(applied.reason);
        chain.transactions.set(answer.transactionId, applied.ok ? "accepted" : "rejected");
        return answer;
      };
    },
  }) as ShieldPort;
  return { fake, port, rejected };
}

/**
 * A vault session over a map in memory, enough for the kept publish: a transaction reads, then its
 * writes are stored together when it returns. Tests that lock and reopen use a real vault instead.
 */
export function memorySession(): Pick<VaultSession, "transaction"> & { readonly data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  let queue: Promise<unknown> = Promise.resolve();
  return {
    data,
    transaction<T>(work: (tx: VaultTransaction) => T | Promise<T>): Promise<T> {
      const run = queue.then(async () => {
        const writes = new Map<string, unknown>();
        const value = await work({
          read: async (name: string) => structuredClone(writes.has(name) ? writes.get(name) : data.get(name)),
          write: (name: string, v: unknown) => void writes.set(name, structuredClone(v)),
          list: () => [...new Set([...data.keys(), ...writes.keys()])],
        } as never);
        for (const [name, v] of writes) data.set(name, v);
        return value as T;
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
}

/** The write deps a page would hold: the chain context, the wallet's one write path over `port`, the signer, and a vault for the kept publish. */
export function writeDeps(chain: FakeDirectory, port: ShieldPort, signer: string | null, session: Pick<VaultSession, "transaction"> = memorySession()): PublishDeps {
  const context = chain.context();
  return { chain: context, send: (request) => sendWrite({ port, explorer: context.explorer }, request), signer, session, now: () => 1_800_000_000_000 };
}
