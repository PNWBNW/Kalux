// The one path every on-chain write in this app goes through (rule K-09).
//
//   1. The request is checked on its own: a program this app knows, a function in the program's
//      table (functions.ts), every program the call touches present in this network's program
//      table, each input a well-formed value of the right shape (inputs.ts), a fee choice.
//   2. The wallet must be connected, on this app's network.
//   3. The pinned-edition check of @kalux/chain (checkEditions) reads every program the call
//      touches from the explorer, fresh, and compares its edition and the SHA-256 of its text with
//      the table. A difference, or a read that fails, refuses the write.
//   4. The wallet is checked again (the same account, still connected, same network), because
//      the edition check takes time.
//   5. Only then is Shield asked to prove, sign and send. Shield shows the person the program,
//      the function and the fee, and nothing is signed unless they approve.
//   6. The transaction is followed to a final status (send_follow.ts).
//
// Steps 1 to 4 refuse with a typed reason and never ask the wallet. Every outcome is a typed
// result; the promise never rejects. Nothing here stores or logs the request, its inputs, or what
// the wallet answers.

import { type Clock, type EditionProblem, type Explorer, type ProgramName, type ProgramTable, checkEditions, isProgramName, programTable } from "@kalux/chain";
import { type FeeChoice, isFeeChoice, privateFeeFor } from "./fee";
import { type FunctionName, functionSpec } from "./functions";
import { type InputProblem, checkInputs } from "./inputs";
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
  /** Each input as an Aleo value in the one-line form @kalux/chain's formatValue writes. */
  readonly inputs: readonly string[];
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
  | { readonly reason: "not_in_table"; readonly programs: readonly ProgramName[] }
  | { readonly reason: "wrong_input_count"; readonly expected: number; readonly found: number }
  | { readonly reason: "bad_input"; readonly index: number; readonly name: string; readonly problem: InputProblem }
  | { readonly reason: "bad_fee_choice" }
  | { readonly reason: "not_connected" }
  | { readonly reason: "wrong_network"; readonly expected: string; readonly found: string }
  | { readonly reason: "edition_mismatch"; readonly problems: readonly EditionProblem[] }
  | { readonly reason: "edition_unreadable"; readonly problems: readonly EditionProblem[] }
  | { readonly reason: "account_changed" }
  | { readonly reason: "cancelled" }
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
  /** The explorer client; its network is this app's network. */
  readonly explorer: Explorer;
  /** The program table; this network's table from @kalux/chain unless a test gives another. */
  readonly table?: ProgramTable;
  readonly clock?: Clock;
};

export type WriteOptions = FollowOptions & {
  readonly onStage?: (stage: WriteStage) => void;
};

const refused = (refusal: Refusal): WriteResult => ({ outcome: "refused", ...refusal });

/** The checks that need no network and no wallet. Exported for the tests and the app's forms. */
export function checkRequest(request: WriteRequest, table: ProgramTable): Refusal | { readonly reason: null; readonly programs: readonly ProgramName[] } {
  if (typeof request !== "object" || request === null) return { reason: "unknown_program", program: "" };
  if (!isProgramName(request.program)) return { reason: "unknown_program", program: String(request.program) };
  const spec = functionSpec(request.program, request.function);
  if (!spec) return { reason: "unknown_function", function: String(request.function) };
  const touches: unknown = request.touches;
  if (!Array.isArray(touches)) return { reason: "unknown_program", program: "" };
  for (const p of touches) if (!isProgramName(p)) return { reason: "unknown_program", program: String(p) };
  const programs = [...new Set<ProgramName>([request.program, ...spec.touches, ...(touches as ProgramName[])])];
  const absent = programs.filter((p) => !table[p]?.present);
  if (absent.length > 0) return { reason: "not_in_table", programs: absent };
  const inputs = checkInputs(spec, request.inputs);
  if (!inputs.ok) {
    return inputs.reason === "wrong_input_count"
      ? { reason: "wrong_input_count", expected: inputs.expected, found: inputs.found }
      : { reason: "bad_input", index: inputs.index, name: inputs.name, problem: inputs.problem };
  }
  if (!isFeeChoice(request.fee)) return { reason: "bad_fee_choice" };
  return { reason: null, programs };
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
  try {
    stage("checking");
    const table = deps.table ?? programTable(deps.explorer.network);
    const shape = checkRequest(request, table);
    if (shape.reason !== null) return refused(shape);
    const before = walletCheck(deps.port, deps);
    if (before.reason !== null) return refused(before);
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
    const entry = table[request.program];
    if (!entry?.present) return refused({ reason: "not_in_table", programs: [request.program] });

    stage("asking_wallet");
    const answer = await unlessCancelled(
      deps.port.executeTransaction({
        program: entry.id,
        function: request.function,
        inputs: [...request.inputs],
        privateFee: privateFeeFor(request.fee),
      }),
      signal,
    );
    if (answer === "cancelled") return { outcome: "unknown", handle: null, transactionId: null, why: "cancelled", checked };
    if (!answer.done) {
      const why = walletRefusal(answer.error);
      const message = shortMessage(answer.error);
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
  }
}
