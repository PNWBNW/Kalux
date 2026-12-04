// Sorting what the wallet throws into the few cases the app acts on.
//
// The adapter wraps most of Shield's errors in its own classes but keeps Shield's message, and
// Shield's wording is not documented, so the sorting reads the error's class name first and then
// its message. Messages are kept short and are never logged here.

export type WalletRefusal = "declined" | "program_not_allowed" | "failed";

const MAX_MESSAGE = 200;

/** A short, single-line message from an error, for the app to show; never logged here. */
export function shortMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > MAX_MESSAGE ? `${line.slice(0, MAX_MESSAGE - 3)}...` : line;
}

const nameOf = (error: unknown): string => (error instanceof Error ? error.name : "");

/** Why the wallet did not do what it was asked: the person said no, the program was not granted at connect, or something else. */
export function walletRefusal(error: unknown): WalletRefusal {
  const name = nameOf(error);
  const message = shortMessage(error);
  if (/not in the allowed programs/i.test(message)) return "program_not_allowed";
  if (name === "WalletTransactionRejectedError" || /\b(reject|rejected|denied|declined?|cancell?ed)\b/i.test(message)) return "declined";
  return "failed";
}

/** A connect that this page itself cancelled (a second connect, or a disconnect while pairing). */
export const isCancelledConnect = (error: unknown): boolean => nameOf(error) === "WalletConnectionCancelledError";
