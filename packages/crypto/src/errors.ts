// ---------------------------------------------------------------------------
// How this package reports failure.
//
// Two kinds, kept apart on purpose:
//
//   Result      for anything that arrives from outside: an envelope, a public
//               key, a parcel, a disclosure. The function never throws on
//               such input; it returns { ok: false, reason } and the caller
//               must look before using the value.
//   CryptoError for what the caller itself got wrong: a key of the wrong
//               length, a counter out of range, a message too long to seal.
//               It is thrown, and it carries a code a screen can switch on.
//
// Nothing here logs, and no message ever holds a key or a plaintext.
// ---------------------------------------------------------------------------

export type Ok<T> = { readonly ok: true; readonly value: T };
export type Fail<F extends string> = { readonly ok: false; readonly reason: F };
export type Result<T, F extends string> = Ok<T> | Fail<F>;

export const ok = <T>(value: T): Ok<T> => ({ ok: true, value });
export const fail = <F extends string>(reason: F): Fail<F> => ({ ok: false, reason });

export type CryptoErrorCode =
  | "bad_tag"
  | "bad_bytes"
  | "bad_key"
  | "bad_slot"
  | "bad_message"
  | "too_large"
  | "bad_posting_id"
  | "bad_opportunity"
  | "bad_record"
  | "bad_leaves"
  | "bad_index";

export class CryptoError extends Error {
  readonly code: CryptoErrorCode;
  constructor(code: CryptoErrorCode, message: string) {
    super(message);
    this.name = "CryptoError";
    this.code = code;
  }
}
