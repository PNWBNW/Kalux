// What the person is shown when their account opened but this app cannot use what is stored in
// it (session_control.ts, SessionProblem), and the ways on from there. Pure: the screen is
// components/app/AccountProblem.tsx, the words components/app/problem_copy.ts.
//
// The case that matters most is newer_version: the account's profile or setup record was written
// by a newer version of this app (core's schema, a version number above the one this app knows).
// Nothing is lost. store.ts reads it and writes nothing over it, and setup refuses every move
// while it does not read (saveMove, "unreadable"), so the newer version can still open it. This
// page must say exactly that, and must not send the person to a saved-account file, which is the
// way back from a damaged account and not from a newer one.

import type { SessionProblem } from "./session_control";

/** A problem met with the account open: the ones the setup page shows instead of a step. */
export type OpenProblem = Exclude<SessionProblem, "still_remembered">;

/** What the person can do next. "back" returns to the login form; it is offered only there. */
export type ProblemAction = "reload" | "log_out" | "back";

export type ProblemScreen = {
  readonly problem: OpenProblem;
  /** True when nothing stored was changed or will be: the account is left exactly as it was. */
  readonly leftAsItIs: boolean;
  /** The ways on, the main one first. */
  readonly actions: readonly ProblemAction[];
};

/** The screen for a problem met while the account is open, or null when there is none to show. */
export function problemScreen(problem: SessionProblem | null): ProblemScreen | null {
  switch (problem) {
    case "newer_version":
      // Reloading fetches this site's pages again, which is how an older copy kept by the
      // browser is replaced by the version that wrote the account, when this site serves it.
      return { problem, leftAsItIs: true, actions: ["reload", "log_out"] };
    case "damaged":
    case "wrong_kind":
      return { problem, leftAsItIs: true, actions: ["log_out"] };
    case "storage":
      return { problem, leftAsItIs: false, actions: ["reload", "log_out"] };
    default:
      return null;
  }
}

/**
 * A problem met at login, before any account is open: the passphrase opened the account's key
 * slot, but a newer version of this app saved the account and this version cannot open it.
 */
export type LoginProblem = "newer_version";

export type LoginProblemScreen = {
  readonly problem: LoginProblem;
  /** Met on the login page: no account is open, so there is nothing to log out of. */
  readonly atLogin: true;
  /** Nothing stored was changed, and nothing will be: there is no way here to remove or replace it. */
  readonly leftAsItIs: true;
  readonly actions: readonly ProblemAction[];
};

/** The screen for a problem met at login. Reload to get the version that saved it, or go back to the form. */
export function loginProblemScreen(problem: LoginProblem): LoginProblemScreen {
  return { problem, atLogin: true, leftAsItIs: true, actions: ["reload", "back"] };
}
