// "Stay logged in": the one case where a key is kept on the device unwrapped.
//
// It is a choice the person makes, never a default, because of what it is: until it ends the
// account is as good as unlocked on this device. What is kept is the session's data key as the
// browser's non-extractable CryptoKey. That stops a page's script from reading the key out; it
// is not encryption at rest. The browser writes the key's bytes into its own profile, so whoever
// can use this device, or copy its browser profile, can open the account while it is kept, and
// the bytes can stay on disk after Log out until the browser tidies its files.
//
// The session ends 24 hours after the login that opened it. Using it never moves the end:
// resuming keeps the original login time, and remembering a resumed session writes the same end
// again. Nothing runs while the app is closed, so an ended session waits in storage until the
// app is next opened, and is deleted then. The limit is this device's clock and no more; the
// last-used time kept beside the key catches a clock set back.
//
// The limit is kept by this code reading times that no key covers. Whoever can change this
// site's stored data can move the login time and the end time forward together and keep the
// session open for as long as they like; the check that the end is the login plus 24 hours
// catches an entry where only one of the two was changed, and nothing more. No check here could
// do better: whoever can change the entry can also use the key in it.
//
// One session is remembered per device. Remembering another replaces it.

import type { VaultContext } from "./context";
import { VaultError } from "./errors";
import { isVaultId } from "./format";
import { startSession } from "./open";
import { isSessionKey } from "./sealed";
import { type VaultSession, sessionKey } from "./session";
import type { RememberedSession } from "./store";

/** How long a remembered session lasts, counted from login. */
export const REMEMBER_MS = 24 * 60 * 60 * 1000;

/** How far behind the last time it was used, or the login, a clock may read before the session is refused: clocks get corrected by a little. */
export const CLOCK_SLACK_MS = 5 * 60 * 1000;

/**
 * Keeps this session's key on this device until 24 hours after its login. Refused when that
 * time has already passed. Call it only when the person has ticked "stay logged in" themselves.
 */
export async function rememberSession(ctx: VaultContext, session: VaultSession): Promise<{ ok: true; expiresAt: number } | { ok: false; reason: "LOGIN_TOO_OLD" }> {
  const key = sessionKey(session);
  if (!isSessionKey(key)) throw new VaultError("BAD_VALUE", "Only a key that cannot be read out can be remembered");
  const now = ctx.now();
  const expiresAt = session.loginAt + REMEMBER_MS;
  if (!(now < expiresAt)) return { ok: false, reason: "LOGIN_TOO_OLD" };
  await ctx.store.saveRemembered({ vaultId: session.id, key, loginAt: session.loginAt, expiresAt, seenAt: now });
  return { ok: true, expiresAt };
}

function usable(r: RememberedSession, now: number): boolean {
  return (
    isVaultId(r.vaultId) &&
    isSessionKey(r.key) &&
    Number.isFinite(r.loginAt) &&
    // The end is always the login plus the limit. An entry that says otherwise was not written by this app;
    // one whose two times were moved together still passes (the limit stated at the top of this file).
    r.expiresAt === r.loginAt + REMEMBER_MS &&
    now < r.expiresAt &&
    now >= r.loginAt - CLOCK_SLACK_MS &&
    typeof r.seenAt === "number" &&
    Number.isFinite(r.seenAt) &&
    now >= r.seenAt - CLOCK_SLACK_MS
  );
}

/**
 * Reopens the remembered session, if there is one and it has not ended. Anything wrong with the
 * entry (ended, an end that is not login plus 24 hours, no last-used time, a clock that reads
 * earlier than the login or the last use, a key that is extractable or of another kind, an
 * account that is gone or that the key does not open) deletes it and resolves null: logged out.
 * A session deleted while this was reopening it (Log out in another tab) stays deleted, and
 * null is returned for it too.
 */
export async function resumeSession(ctx: VaultContext): Promise<{ session: VaultSession; expiresAt: number } | null> {
  let remembered: RememberedSession | null;
  try {
    remembered = await ctx.store.loadRemembered();
  } catch {
    remembered = null;
  }
  if (!remembered) return null;
  const now = ctx.now();
  try {
    if (usable(remembered, now)) {
      const session = await startSession(ctx, remembered.vaultId, remembered.key, remembered.loginAt);
      if (session) {
        // Only the time is written. No session to write it to: it was deleted since the read above.
        if (await ctx.store.markRememberedSeen(now)) return { session, expiresAt: remembered.expiresAt };
        session.lock();
        return null;
      }
    }
  } catch {
    // an entry that cannot even be checked is forgotten below
  }
  await ctx.store.clearRemembered();
  return null;
}

/**
 * Notes that the remembered session is in use now, so a clock set back to before this moment
 * will not reopen it. For calling as the app goes to the background. Does nothing when nothing
 * is remembered, never moves the time back, and never touches the key or the end time.
 */
export async function noteSeen(ctx: VaultContext): Promise<void> {
  await ctx.store.markRememberedSeen(ctx.now());
}

/**
 * Forgets the remembered session on this device, then looks that it went: if it is still there,
 * or the store refused, the delete is tried once more. Resolves true once nothing is
 * remembered, and false when the session is still kept or the store cannot say, so the caller
 * can tell the person and not leave them thinking they are logged out. Never rejects.
 */
export async function forgetSession(ctx: VaultContext): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await ctx.store.clearRemembered();
      if ((await ctx.store.loadRemembered()) === null) return true;
    } catch {
      // tried once more, then reported
    }
  }
  return false;
}

/** Log out: locks the session and forgets the remembered one. Resolves what forgetSession resolves. */
export async function logOut(ctx: VaultContext, session: VaultSession): Promise<boolean> {
  session.lock();
  return forgetSession(ctx);
}
