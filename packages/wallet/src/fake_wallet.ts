// A fake Shield for tests, this package's and the app's: the same members as the real adapter
// (ShieldPort), with every answer scripted and every request recorded. It never proves, signs
// or sends anything, and it touches no network and no storage.

import type { Account, Network as WalletNetwork, TransactionOptions, TransactionStatusResponse } from "@provablehq/aleo-types";
import { type ConnectOptions, type RecordStatusFilter, type WalletDecryptPermission, WalletReadyState } from "@provablehq/aleo-wallet-standard";
import type { ShieldEvent, ShieldPort } from "./port";

/** What the wallet answers to one request: a value, or an error with this message (and class name). */
export type Scripted<T> = { readonly value: T } | { readonly error: string; readonly name?: string } | "hang";

export type FakeScript = {
  readonly readyState?: WalletReadyState;
  /** The account a connect gives. */
  readonly address?: string;
  /** The network the wallet says it is on after a connect; the one asked for unless set. */
  readonly network?: "testnet" | "mainnet";
  /** How each connect ends, in order (the last repeats): approve, the person declines, or another failure. */
  readonly connect?: readonly ("approve" | "decline" | "fail")[];
  /** What each executeTransaction answers, in order (the last repeats). */
  readonly execute?: readonly Scripted<{ transactionId: string }>[];
  /** What transactionStatus answers per handle, in order (the last repeats). */
  readonly statuses?: Readonly<Record<string, readonly Scripted<TransactionStatusResponse>[]>>;
  /** What requestRecords answers per program id. */
  readonly records?: Readonly<Record<string, Scripted<unknown[]>>>;
  /** What signMessage answers. */
  readonly sign?: Scripted<Uint8Array>;
};

export type FakeCalls = {
  readonly connect: { network: string; permission: WalletDecryptPermission; programs: readonly string[] }[];
  readonly execute: TransactionOptions[];
  readonly status: string[];
  readonly sign: Uint8Array[];
  readonly records: { program: string; includePlaintext: boolean; status: RecordStatusFilter | undefined }[];
  disconnect: number;
};

export type FakeShield = ShieldPort & {
  readonly calls: FakeCalls;
  /** Shield appears in or leaves the page. */
  setReadyState(state: WalletReadyState): void;
  /** The wallet moves to another network on its own. */
  moveNetwork(network: "testnet" | "mainnet"): void;
  /** The wallet ends the connection on its own. */
  dropConnection(): void;
  /** The person picks another account in Shield. */
  changeAccount(): void;
};

const DEFAULT_ADDRESS = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";

function errorOf(s: { readonly error: string; readonly name?: string }): Error {
  const e = new Error(s.error);
  if (s.name) e.name = s.name;
  return e;
}

function answer<T>(s: Scripted<T> | undefined, missing: string): Promise<T> {
  if (s === undefined) return Promise.reject(new Error(missing));
  if (s === "hang") return new Promise<T>(() => undefined);
  if ("error" in s) return Promise.reject(errorOf(s));
  return Promise.resolve(s.value);
}

const pick = <T>(list: readonly T[] | undefined, n: number): T | undefined => (list && list.length > 0 ? list[Math.min(n, list.length - 1)] : undefined);

export function createFakeShield(script: FakeScript = {}): FakeShield {
  const listeners = new Map<string, Set<(...args: never[]) => void>>();
  const emit = (event: ShieldEvent, ...args: unknown[]) => {
    for (const fn of [...(listeners.get(event) ?? [])]) (fn as (...a: unknown[]) => void)(...args);
  };
  const calls: FakeCalls = { connect: [], execute: [], status: [], sign: [], records: [], disconnect: 0 };
  let readyState = script.readyState ?? WalletReadyState.INSTALLED;
  let account: Account | undefined;
  let network = (script.network ?? "testnet") as WalletNetwork;
  let executed = 0;
  const statusSeen = new Map<string, number>();

  const fake: FakeShield = {
    calls,
    get readyState() {
      return readyState;
    },
    get connected() {
      return account !== undefined;
    },
    get account() {
      return account;
    },
    get network() {
      return network;
    },
    async connect(asked: WalletNetwork, permission: WalletDecryptPermission, programs?: string[], _options?: ConnectOptions) {
      calls.connect.push({ network: String(asked), permission, programs: [...(programs ?? [])] });
      const how = pick(script.connect, calls.connect.length - 1) ?? "approve";
      if (how === "decline") throw Object.assign(new Error("User rejected the request"), { name: "WalletConnectionError" });
      if (how === "fail") throw Object.assign(new Error("Connection failed"), { name: "WalletConnectionError" });
      account = { address: script.address ?? DEFAULT_ADDRESS };
      network = (script.network ?? String(asked)) as WalletNetwork;
      emit("connect", account);
      return account;
    },
    async disconnect() {
      calls.disconnect++;
      const was = account !== undefined;
      account = undefined;
      if (was) emit("disconnect");
    },
    executeTransaction(options: TransactionOptions) {
      calls.execute.push(structuredClone(options));
      if (!account) return Promise.reject(Object.assign(new Error("Not connected"), { name: "WalletNotConnectedError" }));
      return answer(pick(script.execute, executed++), "No scripted answer to executeTransaction");
    },
    transactionStatus(handle: string) {
      calls.status.push(handle);
      const n = statusSeen.get(handle) ?? 0;
      statusSeen.set(handle, n + 1);
      return answer(pick(script.statuses?.[handle], n), "Unknown transaction");
    },
    signMessage(message: Uint8Array) {
      calls.sign.push(message.slice());
      return answer(script.sign, "No scripted signature");
    },
    requestRecords(program: string, includePlaintext: boolean, status?: RecordStatusFilter) {
      calls.records.push({ program, includePlaintext, status });
      return answer(script.records?.[program], `${program} is not in the allowed programs`);
    },
    on(event, listener) {
      const set = listeners.get(event) ?? new Set();
      set.add(listener as (...args: never[]) => void);
      listeners.set(event, set);
      return fake;
    },
    off(event, listener) {
      listeners.get(event)?.delete(listener as (...args: never[]) => void);
      return fake;
    },
    setReadyState(state) {
      readyState = state;
      emit("readyStateChange", state);
    },
    moveNetwork(to) {
      network = to as WalletNetwork;
      emit("networkChange", network);
    },
    dropConnection() {
      account = undefined;
      emit("disconnect");
    },
    changeAccount() {
      account = undefined;
      emit("accountChange");
    },
  };
  return fake;
}
