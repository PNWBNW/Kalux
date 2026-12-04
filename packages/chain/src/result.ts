// How this package reports failure.
//
// Anything that arrives from outside (an explorer answer, a field read from a
// mapping, a name someone typed) is answered with a Result: { ok: true, value }
// or { ok: false, reason }. The caller looks before using the value. The shape
// is the same one @kalux/crypto uses.
//
// ChainError is thrown only for a mistake in this app's own code or settings,
// such as a program table filled in half way or an unknown network setting.

import type { Fail, Ok, Result } from "@kalux/crypto";

export type { Fail, Ok, Result };

export const ok = <T>(value: T): Ok<T> => ({ ok: true, value });
export const fail = <F extends string>(reason: F): Fail<F> => ({ ok: false, reason });

export type ChainErrorCode = "unknown_network" | "bad_program_table" | "bad_option";

export class ChainError extends Error {
  readonly code: ChainErrorCode;
  constructor(code: ChainErrorCode, message: string) {
    super(message);
    this.name = "ChainError";
    this.code = code;
  }
}
