// A fake Shield for tests, this package's and the app's: the same members as the real adapter
// (ShieldPort), with every answer scripted and every request recorded. It never proves, signs
// or sends anything, and it touches no network and no storage.
//
// It can hold records (`held` in the script, or `hold`). A held record is listed by
// requestRecords for its program to the account that owns it, and an executeTransaction whose
// inputs are held records' plaintexts spends each of them, once, and all of them or none (an offer
// and a slip, say, in one call): a second spend, a record held under another program than the one
// called, a record of another account and a record it does not hold are each refused with an
// error, before any scripted answer is used and before anything is spent. That is this fake's rule, made
// to match what the chain allows; what Shield itself answers in each case has not been seen.

import type { Account, Network as WalletNetwork, TransactionOptions, TransactionStatusResponse } from "@provablehq/aleo-types";
import { type ConnectOptions, type RecordStatusFilter, type WalletDecryptPermission, WalletReadyState } from "@provablehq/aleo-wallet-standard";
import type { ShieldEvent, ShieldPort } from "./port";

/** What the wallet answers to one request: a value, or an error with this message (and class name). */
export type Scripted<T> = { readonly value: T } | { readonly error: string; readonly name?: string } | "hang";

/** A record the fake wallet holds. */
export type FakeRecord = {
  /** The id of the program the record belongs to, as Shield is asked for it. */
  readonly program: string;
  /** The record's name in that program. */
  readonly recordName: string;
  /** The record's plaintext, as Shield hands it out. */
  readonly plaintext: string;
  /** The account that owns it. Left out, it is the account a connect gives. */
  readonly owner?: string;
  /** True when it is already spent. */
  readonly spent?: boolean;
};

/** A held record as the fake keeps it. */
export type HeldRecord = { readonly program: string; readonly recordName: string; readonly plaintext: string; readonly owner: string; readonly spent: boolean };

export type FakeScript = {
  readonly readyState?: WalletReadyState;
  /** The account a connect gives. */
  readonly address?: string;
  /** How each connect ends, in order (the last repeats): approve, the person declines, or another failure. */
  readonly connect?: readonly ("approve" | "decline" | "fail")[];
  /** What each executeTransaction answers, in order (the last repeats). */
  readonly execute?: readonly Scripted<{ transactionId: string }>[];
  /** What transactionStatus answers per handle, in order (the last repeats). */
  readonly statuses?: Readonly<Record<string, readonly Scripted<TransactionStatusResponse>[]>>;
  /** What requestRecords answers per program id. A program listed here is answered from here, whatever is held. */
  readonly records?: Readonly<Record<string, Scripted<unknown[]>>>;
  /** The records the wallet holds from the start. */
  readonly held?: readonly FakeRecord[];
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
  /** The wallet comes to hold a record (one a transaction made, say). */
  hold(record: FakeRecord): void;
  /** Every record held, spent ones included, in the order they came. */
  held(): readonly HeldRecord[];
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

/** A plaintext with its spaces and line breaks taken out, so one record is the same record however it is laid out. */
const squeeze = (text: string): string => text.replace(/\s+/g, "");

/** True for an input that is a record's plaintext, by the nonce member every record carries. */
const looksLikeRecord = (input: unknown): input is string => typeof input === "string" && /^\s*\{/.test(input) && /\b_nonce\s*:/.test(input);

const refusal = (message: string): Error => Object.assign(new Error(message), { name: "WalletTransactionError" });

const pick = <T>(list: readonly T[] | undefined, n: number): T | undefined => (list && list.length > 0 ? list[Math.min(n, list.length - 1)] : undefined);

export function createFakeShield(script: FakeScript = {}): FakeShield {
  const listeners = new Map<string, Set<(...args: never[]) => void>>();
  const emit = (event: ShieldEvent, ...args: unknown[]) => {
    for (const fn of [...(listeners.get(event) ?? [])]) (fn as (...a: unknown[]) => void)(...args);
  };
  const calls: FakeCalls = { connect: [], execute: [], status: [], sign: [], records: [], disconnect: 0 };
  let readyState = script.readyState ?? WalletReadyState.INSTALLED;
  let account: Account | undefined;
  // Like the pinned adapter, which reports the network the page asked for at connect: only
  // moveNetwork (Shield's own networkChange) makes it differ.
  let network = "testnet" as WalletNetwork;
  let executed = 0;
  const statusSeen = new Map<string, number>();
  const ownAddress = script.address ?? DEFAULT_ADDRESS;
  const held: { program: string; recordName: string; plaintext: string; owner: string; spent: boolean }[] = [];
  const hold = (r: FakeRecord) => {
    held.push({ program: r.program, recordName: r.recordName, plaintext: r.plaintext, owner: r.owner ?? ownAddress, spent: r.spent === true });
  };
  for (const r of script.held ?? []) hold(r);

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
      account = { address: ownAddress };
      network = asked;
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
      // A record among the inputs must be one this wallet holds, of the program called, owned by
      // the connected account and unspent. Nothing is spent and no scripted answer is used until
      // every record passes.
      const spending: (typeof held)[number][] = [];
      for (const input of options.inputs) {
        if (!looksLikeRecord(input)) continue;
        const wanted = squeeze(input);
        const mine = held.filter((r) => squeeze(r.plaintext) === wanted);
        if (mine.length === 0) return Promise.reject(refusal("The wallet does not hold this record"));
        const ofProgram = mine.filter((r) => r.program === options.program);
        if (ofProgram.length === 0) return Promise.reject(refusal("The record belongs to another program"));
        const owned = ofProgram.filter((r) => r.owner === account?.address);
        if (owned.length === 0) return Promise.reject(refusal("The record belongs to another account"));
        const unspent = owned.find((r) => !r.spent && !spending.includes(r));
        if (unspent === undefined) return Promise.reject(refusal("The record is already spent"));
        spending.push(unspent);
      }
      const scripted = pick(script.execute, executed++);
      // The record is spent when the wallet sends, which here is when it answers with a handle. A
      // call the person turns down, or one that fails, spends nothing.
      if (scripted !== undefined && scripted !== "hang" && "value" in scripted) for (const r of spending) r.spent = true;
      return answer(scripted, "No scripted answer to executeTransaction");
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
      const scripted = script.records?.[program];
      if (scripted === undefined && account && held.some((r) => r.program === program)) {
        const address = account.address;
        const listed = held
          .filter((r) => r.program === program && r.owner === address)
          .filter((r) => status === undefined || status === "all" || (status === "spent") === r.spent)
          .map((r) => (includePlaintext ? { programName: r.program, recordName: r.recordName, recordPlaintext: r.plaintext, spent: r.spent } : { programName: r.program, recordName: r.recordName, spent: r.spent }));
        return Promise.resolve(listed);
      }
      return answer(scripted, `${program} is not in the allowed programs`);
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
    hold,
    held() {
      return held.map((r) => Object.freeze({ ...r }));
    },
  };
  return fake;
}
