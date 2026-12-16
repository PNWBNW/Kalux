// The one path every on-chain write in this app goes through (rule K-09).
//
//   1. The request is copied once, at the start, into a frozen snapshot, and only the snapshot is
//      checked and sent: a caller that changes its request object while the checks wait changes
//      nothing here. The snapshot is checked on its own: a program this app knows, a function in
//      the function table of @kalux/chain and not one only the program's admin may run (unless
//      the caller says it is the admin), every program the call touches present in this
//      network's program table from @kalux/chain, each input a well-formed value of the right
//      shape (inputs.ts), a fee choice. A function may take up to two records of its own
//      program (MAX_RECORD_INPUTS); one listed with more is refused. Each record input is the
//      record as Shield's record reader listed it, checked on its own: Shield must say it is of
//      the program and the record name the function table gives, unspent, and its plaintext must
//      be well formed with the record's members (inputs.ts); two inputs may not be one record.
//      Only each plaintext is sent. The fee must be private: a public fee would name the account
//      spending the record, and nothing here ever falls back to one. A function the table marks
//      `privateFeeOnly` (the reviews program's `offer`) is held to a private fee the same way,
//      though it spends no record.
//   2. No other write is waiting on the same wallet, and the wallet is connected, on this app's
//      network. Each record's plaintext must name the connected account as its owner.
//   3. The pinned-edition check of @kalux/chain (checkEditions) reads every program the call
//      touches from the explorer, fresh, and compares its edition and the SHA-256 of its text with
//      the table. A difference, or a read that fails, refuses the write. The check runs before
//      Shield's prompt opens: an upgrade while the prompt is open, or while Shield proves and
//      sends, is not seen.
//   4. The wallet is checked again (the same account, still connected, same network), because
//      the edition check takes time.
//   5. Only then is Shield asked to prove, sign and send, with the program id from @kalux/chain's
//      own table (never from the caller). Shield asks the person, and nothing is signed unless
//      they approve. What its prompt shows is in ../README.md; it is not promised here.
//   6. The transaction is followed to a final status (send_follow.ts).
//
// When the call spends a record and Shield's error message may repeat it (any of them), the result
// carries fixed words in place of that message (messageFor), so a record's contents never reach a
// page.
//
// Steps 1 to 4 refuse with a typed reason and never ask the wallet. Every outcome is a typed
// result; the promise never rejects. Nothing here stores or logs the request, its inputs, or what
// the wallet answers.
//
// One wallet is asked one write at a time. While Shield has not answered a write, every other
// write to the same wallet is refused as "busy", from any page or component. A caller that stops
// waiting (its signal aborts) gets "unknown" back at once, but Shield's prompt may still be open,
// so the wallet stays busy until Shield itself answers.

import {
  type Clock,
  type EditionProblem,
  type Explorer,
  type FunctionName,
  type Network,
  type NetworkName,
  type ProgramName,
  checkEditions,
  deployedProgramId,
  functionSpec,
  isProgramName,
  isRecordShape,
  programTable,
} from "@kalux/chain";
import { type FeeChoice, isFeeChoice, privateFeeFor } from "./fee";
import { type InputProblem, type RecordInput, type ShieldRecord, checkInputs, mentionsRecord } from "./inputs";
import { type ShieldPort, addressOf, onNetwork } from "./port";
import { type FollowOptions, type FollowResult, followTransaction } from "./send_follow";
import { shortMessage, walletRefusal } from "./wallet_errors";

/**
 * One write: a function of one of this app's programs, its inputs, how the fee is paid, and every
 * program it touches. With no program named, it is any program's request, each with its own
 * function names.
 */
export type WriteRequest<P extends ProgramName = ProgramName> = P extends ProgramName ? ProgramRequest<P> : never;

type ProgramRequest<P extends ProgramName> = {
  readonly program: P;
  readonly function: FunctionName<P>;
  /**
   * Each input as an Aleo value in the one-line form @kalux/chain's formatValue writes. A record
   * input (two at most) is the record as Shield's record reader listed it (`spendableRecords`
   * picks them); its plaintext is what is sent, unchanged.
   */
  readonly inputs: readonly (string | ShieldRecord)[];
  /** How the fee is paid. A call that takes a record, or that the table marks `privateFeeOnly`, is sent with "private" only. */
  readonly fee: FeeChoice;
  /**
   * Every program the call touches: what it imports, calls or reads. The program itself and what
   * the function table lists for the function are added, so each is checked once.
   */
  readonly touches: readonly ProgramName[];
};

/** Why a write was refused before the wallet was asked. */
export type Refusal =
  | { readonly reason: "unknown_program"; readonly program: string }
  | { readonly reason: "unknown_function"; readonly function: string }
  | { readonly reason: "admin_only"; readonly function: string }
  | { readonly reason: "not_in_table"; readonly programs: readonly ProgramName[] }
  | { readonly reason: "wrong_input_count"; readonly expected: number; readonly found: number }
  | { readonly reason: "bad_input"; readonly index: number; readonly name: string; readonly problem: InputProblem }
  | { readonly reason: "bad_fee_choice" }
  /** The function table gives this function more than two record inputs, or a record of another program. */
  | { readonly reason: "bad_record_spec"; readonly function: string; readonly problem: "more_than_two_records" | "another_program" }
  /** The call takes a record, or the table marks it `privateFeeOnly`, and the fee choice was public. */
  | { readonly reason: "private_fee_only"; readonly function: string }
  /** A record's plaintext names another account than the connected one as its owner: the first such record. */
  | { readonly reason: "record_not_owned"; readonly index: number; readonly name: string }
  | { readonly reason: "not_connected" }
  | { readonly reason: "wrong_network"; readonly expected: string; readonly found: string }
  | { readonly reason: "edition_mismatch"; readonly problems: readonly EditionProblem[] }
  | { readonly reason: "edition_unreadable"; readonly problems: readonly EditionProblem[] }
  | { readonly reason: "account_changed" }
  | { readonly reason: "cancelled" }
  /** The wallet has not yet answered an earlier write (from this page or another component). */
  | { readonly reason: "busy" }
  | { readonly reason: "unexpected" };

export type RefusalReason = Refusal["reason"];

export type WriteResult =
  /** Nothing was sent and the wallet was not asked. */
  | ({ readonly outcome: "refused" } & Refusal)
  /** The wallet was asked and said no: the person declined, or Shield was not granted the program at connect. Nothing was sent. */
  | { readonly outcome: "not_sent"; readonly reason: "declined" | "program_not_allowed"; readonly message: string; readonly checked: readonly ProgramName[] }
  /** The wallet failed in another way. Whether anything was sent cannot be told. */
  | { readonly outcome: "wallet_error"; readonly message: string; readonly checked: readonly ProgramName[] }
  /** The wallet was asked and the page stopped waiting before it answered. It may still approve and send. */
  | { readonly outcome: "unknown"; readonly handle: null; readonly transactionId: null; readonly why: "cancelled"; readonly checked: readonly ProgramName[] }
  | (FollowResult & { readonly checked: readonly ProgramName[] });

export type WriteStage = "checking" | "asking_wallet" | "following";

export type WriteDeps = {
  readonly port: ShieldPort;
  /** The explorer client; its network is this app's network, and the program table is chain's for that network. */
  readonly explorer: Explorer;
  readonly clock?: Clock;
};

export type CheckOptions = {
  /**
   * The caller says the connected account is the program's admin. Without it, a function only the
   * admin may run is refused before the wallet is asked, since anyone else's call fails on chain
   * after its fee is paid. The program itself still decides on chain.
   */
  readonly allowAdmin?: boolean;
};

export type WriteOptions = FollowOptions &
  CheckOptions & {
    readonly onStage?: (stage: WriteStage) => void;
  };

/** The most record inputs one call may take: `accept_extended` spends an offer and a slip. */
export const MAX_RECORD_INPUTS = 2;

/** A request as it was when the write path copied it: frozen, read once, and the only thing checked and sent. A record input is its plaintext here. */
export type CheckedRequest = {
  readonly program: ProgramName;
  readonly function: string;
  readonly inputs: readonly string[];
  readonly fee: FeeChoice;
};

const refused = (refusal: Refusal): WriteResult => ({ outcome: "refused", ...refusal });

/** What a write's result says in place of a wallet message that may repeat the record it spends. */
export const RECORD_MESSAGE_WITHHELD = "Shield did not take the step, and its message repeated the record, so it is not shown here.";

/**
 * The wallet's message for the result: shortened to one line, and when the call spends a record
 * and the message may repeat any of them (mentionsRecord, read on the whole message), fixed words
 * instead.
 */
function messageFor(error: unknown, records: readonly RecordInput[]): string {
  if (records.length > 0) {
    const whole = error instanceof Error ? error.message : typeof error === "string" ? error : "";
    if (typeof whole !== "string" || records.some((r) => mentionsRecord(whole, r.plaintext))) return RECORD_MESSAGE_WITHHELD;
  }
  return shortMessage(error);
}

type Snapshot = { readonly program: unknown; readonly function: unknown; readonly inputs: unknown; readonly fee: unknown; readonly touches: unknown };

/** A record input's members, read once into a frozen copy; anything else as it is. */
function inputSnapshot(input: unknown): unknown {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return input;
  const r = input as Record<string, unknown>;
  const copy: Record<string, unknown> = {};
  for (const key of ["programName", "recordName", "recordPlaintext", "spent", "status"]) {
    const value = r[key];
    if (value !== undefined) copy[key] = value;
  }
  return Object.freeze(copy);
}

/** Reads each field of the request once and copies its lists and record inputs, so later changes to the caller's object reach nothing. */
function snapshotOf(request: unknown): Snapshot | null {
  if (typeof request !== "object" || request === null) return null;
  const r = request as Record<string, unknown>;
  const program = r.program;
  const fn = r.function;
  const inputs = r.inputs;
  const fee = r.fee;
  const touches = r.touches;
  return Object.freeze({
    program,
    function: fn,
    inputs: Array.isArray(inputs) ? Object.freeze(inputs.map(inputSnapshot)) : inputs,
    fee,
    touches: Array.isArray(touches) ? Object.freeze([...touches]) : touches,
  });
}

/**
 * The checks that need no network and no wallet, against @kalux/chain's program table for the
 * network. On success it gives the frozen copy of the request that was checked, which is what the
 * write path sends. Exported for the tests and the app's forms.
 */
export function checkRequest(
  request: WriteRequest,
  network: Network | NetworkName,
  options: CheckOptions = {},
): Refusal | { readonly reason: null; readonly programs: readonly ProgramName[]; readonly request: CheckedRequest; readonly records: readonly RecordInput[] } {
  const snap = snapshotOf(request);
  if (snap === null) return { reason: "unknown_program", program: "" };
  if (!isProgramName(snap.program)) return { reason: "unknown_program", program: String(snap.program) };
  const program = snap.program;
  if (typeof snap.function !== "string") return { reason: "unknown_function", function: String(snap.function) };
  const fn = snap.function;
  const spec = functionSpec(program, fn);
  if (!spec) return { reason: "unknown_function", function: fn };
  if (spec.admin && options.allowAdmin !== true) return { reason: "admin_only", function: fn };
  const recordShapes = spec.inputs.map(([, shape]) => shape).filter(isRecordShape);
  if (recordShapes.length > MAX_RECORD_INPUTS) return { reason: "bad_record_spec", function: fn, problem: "more_than_two_records" };
  if (recordShapes.some((shape) => shape.program !== program)) return { reason: "bad_record_spec", function: fn, problem: "another_program" };
  const touches = snap.touches;
  if (!Array.isArray(touches)) return { reason: "unknown_program", program: "" };
  for (const p of touches) if (!isProgramName(p)) return { reason: "unknown_program", program: String(p) };
  const programs = [...new Set<ProgramName>([program, ...spec.touches, ...(touches as ProgramName[])])];
  const table = programTable(network);
  const absent = programs.filter((p) => !table[p].present);
  if (absent.length > 0) return { reason: "not_in_table", programs: absent };
  const inputs = checkInputs(spec, snap.inputs, (p) => deployedProgramId(network, p));
  if (!inputs.ok) {
    return inputs.reason === "wrong_input_count"
      ? { reason: "wrong_input_count", expected: inputs.expected, found: inputs.found }
      : { reason: "bad_input", index: inputs.index, name: inputs.name, problem: inputs.problem };
  }
  if (!isFeeChoice(snap.fee)) return { reason: "bad_fee_choice" };
  // Spending a record with a public fee would name the spending account beside the call, and so
  // would a public fee on a function the table marks private fee only.
  if ((recordShapes.length > 0 || spec.privateFeeOnly === true) && snap.fee !== "private") return { reason: "private_fee_only", function: fn };
  // What is sent: each value as it was given, and in each record input's place its plaintext alone.
  const records = inputs.records ?? [];
  const texts = (snap.inputs as readonly unknown[]).map((given, i) => (records.find((r) => r.index === i)?.plaintext ?? given) as string);
  const checked: CheckedRequest = Object.freeze({ program, function: fn, inputs: Object.freeze(texts), fee: snap.fee });
  return { reason: null, programs, request: checked, records };
}

/**
 * The write each wallet is waiting on: settles when the wallet answers it, whether or not the
 * caller is still waiting. Kept per wallet object, in memory only.
 */
const asking = new WeakMap<object, Promise<void>>();

/**
 * Wallets a write has claimed but not yet asked: set before the write's first wait, so of two
 * writes started together the first one started gets the wallet and the second is refused busy.
 * Released once the write asks the wallet (then `asking` holds it) or stops before asking.
 */
const claimed = new WeakSet<object>();

/** True while the wallet has not answered a write this path asked it for. */
export const walletIsAsking = (port: ShieldPort): boolean => asking.has(port);

/** Resolves once the wallet has answered the write it was asked for, or at once when there is none. Never rejects. */
export const whenWalletAnswers = (port: ShieldPort): Promise<void> => asking.get(port) ?? Promise.resolve();

/** Asks the wallet, and marks it busy until its own answer settles. */
function askShield(port: ShieldPort, request: CheckedRequest, id: string): Promise<{ transactionId: string }> {
  let pending: Promise<{ transactionId: string }>;
  try {
    pending = Promise.resolve(
      port.executeTransaction({
        program: id,
        function: request.function,
        inputs: [...request.inputs],
        privateFee: privateFeeFor(request.fee),
      }),
    );
  } catch (error) {
    pending = Promise.reject(error);
  }
  const settled = pending.then(
    () => undefined,
    () => undefined,
  );
  asking.set(port, settled);
  void settled.then(() => {
    if (asking.get(port) === settled) asking.delete(port);
  });
  return pending;
}

function walletCheck(port: ShieldPort, deps: WriteDeps): Refusal | { readonly reason: null; readonly address: string } {
  const address = addressOf(port);
  if (address === null) return { reason: "not_connected" };
  const network = deps.explorer.network;
  if (!onNetwork(port, network)) return { reason: "wrong_network", expected: network.walletNetwork, found: String(port.network) };
  return { reason: null, address };
}

/** Resolves with the promise's outcome, or "cancelled" as soon as the signal aborts. */
function unlessCancelled<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<{ readonly done: true; readonly value: T } | { readonly done: false; readonly error: unknown } | "cancelled"> {
  const settled = promise.then(
    (value) => ({ done: true as const, value }),
    (error: unknown) => ({ done: false as const, error }),
  );
  if (!signal) return settled;
  if (signal.aborted) return Promise.resolve("cancelled");
  return new Promise((resolve) => {
    const onAbort = () => resolve("cancelled");
    signal.addEventListener("abort", onAbort, { once: true });
    void settled.then((r) => {
      signal.removeEventListener("abort", onAbort);
      resolve(r);
    });
  });
}

/**
 * Sends one write through Shield, after every check above. The one function in this app that
 * asks a wallet to execute anything. Never rejects.
 */
export async function sendWrite(deps: WriteDeps, request: WriteRequest, options: WriteOptions = {}): Promise<WriteResult> {
  const { signal, onStage } = options;
  const stage = (s: WriteStage) => {
    try {
      onStage?.(s);
    } catch {
      // a caller's display callback cannot stop the write path
    }
  };
  let checked: readonly ProgramName[] = [];
  let claim: object | null = null;
  const release = () => {
    if (claim !== null) claimed.delete(claim);
    claim = null;
  };
  try {
    stage("checking");
    const network = deps.explorer.network;
    const shape = checkRequest(request, network, options);
    if (shape.reason !== null) return refused(shape);
    const snap = shape.request;
    if (walletIsAsking(deps.port) || claimed.has(deps.port)) return refused({ reason: "busy" });
    claimed.add(deps.port);
    claim = deps.port;
    const before = walletCheck(deps.port, deps);
    if (before.reason !== null) return refused(before);
    // A record of another account cannot be spent from this one. The account is checked again
    // after the edition check (account_changed), so each owner stays the connected account.
    const theirs = shape.records.find((r) => r.owner !== before.address);
    if (theirs !== undefined) return refused({ reason: "record_not_owned", index: theirs.index, name: theirs.name });
    if (signal?.aborted) return refused({ reason: "cancelled" });

    const editions = await checkEditions(deps.explorer, shape.programs, signal ? { signal } : {});
    if (signal?.aborted) return refused({ reason: "cancelled" });
    if (!editions.ok) {
      if (editions.reason !== "refused") return refused({ reason: "unexpected" });
      const unreadable = editions.problems.every((p) => p.reason === "read_failed");
      return refused({ reason: unreadable ? "edition_unreadable" : "edition_mismatch", problems: editions.problems });
    }
    checked = editions.value;

    const after = walletCheck(deps.port, deps);
    if (after.reason !== null) return refused(after);
    if (after.address !== before.address) return refused({ reason: "account_changed" });
    // The id comes from chain's own table, the one the edition check read, never from the caller.
    const id = checked.includes(snap.program) ? deployedProgramId(network, snap.program) : null;
    if (id === null) return refused({ reason: "not_in_table", programs: [snap.program] });
    // Another write may have reached its wallet while this one's editions were read.
    if (walletIsAsking(deps.port)) return refused({ reason: "busy" });

    stage("asking_wallet");
    const asked = askShield(deps.port, snap, id);
    release();
    const answer = await unlessCancelled(asked, signal);
    if (answer === "cancelled") return { outcome: "unknown", handle: null, transactionId: null, why: "cancelled", checked };
    if (!answer.done) {
      const why = walletRefusal(answer.error);
      // Sorted by the error's name and words first; the message kept is never the record's text.
      const message = messageFor(answer.error, shape.records);
      if (why === "failed") return { outcome: "wallet_error", message, checked };
      return { outcome: "not_sent", reason: why, message, checked };
    }
    const handle = answer.value?.transactionId;
    if (typeof handle !== "string" || handle === "") return { outcome: "wallet_error", message: "The wallet gave no transaction handle", checked };

    stage("following");
    const followed = await followTransaction({ explorer: deps.explorer, port: deps.port, ...(deps.clock ? { clock: deps.clock } : {}) }, handle, options);
    return { ...followed, checked };
  } catch {
    return checked.length === 0 ? refused({ reason: "unexpected" }) : { outcome: "wallet_error", message: "Something went wrong after the check", checked };
  } finally {
    release();
  }
}
