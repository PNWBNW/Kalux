// What the login page does with the vault's answer to a username and passphrase. Pure: the page
// is components/app/LoginPage.tsx, the words components/app/copy.ts and problem_copy.ts.
//
// The vault gives one answer, NO_MATCH, for a wrong username, a wrong passphrase and no account,
// so the page can say only "do not open an account on this device" then. NEWER_VERSION comes only
// after the passphrase opened the account's key slot (packages/vault, accounts.ts), so showing the
// newer-version screen for it tells nothing to someone who does not know the passphrase.

import type { Role, UnlockAllResult, VaultSession } from "@kalux/vault";

export type LoginOutcome =
  /** One account opened, and nothing else under the username needs saying: log in to it. */
  | { readonly kind: "open"; readonly session: VaultSession }
  /** Pick which account to open. `newer` names the ones a newer version saved, which cannot be picked here. */
  | { readonly kind: "choose"; readonly sessions: readonly VaultSession[]; readonly newer: readonly Role[] }
  /** The passphrase opened an account a newer version of this app saved: the newer-version screen. */
  | { readonly kind: "newer_version" }
  /** A line on the form. */
  | { readonly kind: "error"; readonly error: "noMatch" | "damaged" };

export function loginOutcome(result: UnlockAllResult): LoginOutcome {
  if (!result.ok) {
    if (result.reason === "NEWER_VERSION") return { kind: "newer_version" };
    return { kind: "error", error: result.reason === "DAMAGED" ? "damaged" : "noMatch" };
  }
  const [only] = result.sessions;
  if (result.sessions.length === 1 && only && result.newer.length === 0) return { kind: "open", session: only };
  return { kind: "choose", sessions: result.sessions, newer: result.newer };
}
