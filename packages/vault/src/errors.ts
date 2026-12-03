// The one error this package throws. Expected outcomes (a wrong passphrase, a weak one, a file
// from another account) are returned as typed results instead; an error means the stored data
// or the call itself is not what it should be.

export type VaultErrorCode =
  /** The session was locked. */
  | "LOCKED"
  /** A ciphertext did not authenticate or is not shaped as this app writes it. */
  | "DAMAGED"
  /** What is stored is not the latest this account wrote: an older head, or a collection the head does not name. */
  | "ROLLED_BACK"
  /** The account is no longer on this device. */
  | "MISSING"
  /** Another tab kept writing first; nothing of this write was saved. */
  | "BUSY"
  /** A collection name or key slot label this package does not accept. */
  | "BAD_NAME"
  /** A value this package cannot take: not JSON, key material of the wrong length, a role that is not one, a key that could be read out. */
  | "BAD_VALUE"
  /** A JSON collection read as bytes, or the reverse. */
  | "WRONG_KIND"
  /** More collections than one account may hold. */
  | "TOO_MANY"
  /** A transaction's work did not finish in time; nothing of it was saved. */
  | "TIMED_OUT";

export class VaultError extends Error {
  readonly code: VaultErrorCode;
  constructor(code: VaultErrorCode, message: string) {
    super(message);
    this.name = "VaultError";
    this.code = code;
  }
}
