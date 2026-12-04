// Accounts on this device: create, unlock, change the passphrase, delete.
//
// A failed unlock says NO_MATCH and nothing more: a wrong username, a wrong role, a wrong
// passphrase and no account at all are one answer, and each takes about as long as the others
// (a key derivation is run and thrown away when there was nothing to try). DAMAGED is said only
// after the secret has opened the key slot, so it tells a stranger nothing.
//
// NEWER_VERSION is held to the same rule. An account record a newer version of this app wrote
// cannot be read here, but if its passphrase slot keeps the shape this version reads, the secret
// is tried against it exactly as against a slot of this version: one key derivation, then the
// wrapped key's tag. Only when that opens is the answer NEWER_VERSION, so only someone who knows
// the passphrase learns that the account is there and that a newer version wrote it. A wrong
// passphrase gets NO_MATCH after the same one derivation as for an account of this version; a
// wrong username or role finds nothing and gets the decoy. The version number alone, which
// anyone can read from storage, is never used to answer the login form: that would tell whoever
// types a username that this device holds an account under it. A newer record whose slot this
// version cannot check, or whose slot has other rounds than this version's (its wait would differ
// from the decoy's), is answered as no account, with the decoy. A record of this version whose
// slot opens but whose head row a newer version wrote is NEWER_VERSION too, not DAMAGED.
//
// That is a property of the login form's answer and its timing, and of nothing else. Whether a
// username has an account on this device is not hidden from someone at the device: creating an
// account answers EXISTS, `rolesHeld` answers at once, the stored data shows the account ids,
// and unlockWithKeySlot runs no decoy. The decoy runs with the rounds of a new slot, so for an
// account whose slot was made with other rounds the two waits differ.

import { type Role, ROLES, type RoleConflict, normalizeUsername, roleConflict, unlockSecret, vaultIdFor } from "./account_id";
import { type VaultContext, kdfRounds } from "./context";
import { VaultError } from "./errors";
import { FORMAT_VERSION, HEAD_ROW, VAULT_FORMAT, lockName } from "./format";
import { sealHead } from "./head";
import { makePassphraseSlot, openPassphraseSlot, opensNewerPassphraseSlot } from "./key_slots";
import { startSession, storedHead } from "./open";
import { checkNewPassphrase } from "./passphrase";
import { type AccountRecord, type KeySlots, fromNewerVersion, newerPassphraseSlot, nextRev, parseAccountRecord, rowFromNewerVersion, storableRecord } from "./record";
import { decoyDerivation, newDataKey } from "./sealed";
import type { VaultSession } from "./session";

/** Who is asking: the username as typed, the kind of account, and the passphrase. */
export type Credentials = { username: string; role: Role; passphrase: string };

export type NoMatch = { ok: false; reason: "NO_MATCH" };
export type WeakPassphrase = { ok: false; reason: "WEAK_PASSPHRASE"; problems: string[] };

export type CreateResult =
  | { ok: true; session: VaultSession }
  | { ok: false; reason: "BAD_USERNAME" }
  | WeakPassphrase
  | { ok: false; reason: "ROLE_CONFLICT"; conflict: RoleConflict };

/**
 * The secret opened the account's passphrase slot, but a newer version of this app wrote the
 * account and this version cannot read it. Said only after the slot opened. Nothing was changed.
 */
export type NewerVersion = { ok: false; reason: "NEWER_VERSION" };

export type UnlockResult = { ok: true; session: VaultSession } | NoMatch | { ok: false; reason: "DAMAGED" } | NewerVersion;

/**
 * Every account the pair opens. `damaged` and `newer` name the roles whose slot the secret
 * opened but whose account could not be used: damaged, or written by a newer version. With none
 * opened, NEWER_VERSION comes before DAMAGED: it is the one with a way on that loses nothing.
 */
export type UnlockAllResult = { ok: true; sessions: VaultSession[]; damaged: Role[]; newer: Role[] } | NoMatch | { ok: false; reason: "DAMAGED" } | NewerVersion;

export const NO_MATCH: NoMatch = Object.freeze({ ok: false, reason: "NO_MATCH" });

/**
 * The roles a username already holds on this device. Device-local: another device knows nothing
 * of it. Anything stored under the account's id counts, readable or not, so the role rule errs
 * on the side of refusing.
 */
export async function rolesHeld(ctx: VaultContext, rawUsername: string): Promise<Role[]> {
  const username = normalizeUsername(rawUsername);
  if (!username) return [];
  const held: Role[] = [];
  for (const role of ROLES) {
    if ((await ctx.store.getAccount(await vaultIdFor(role, username))) !== null) held.push(role);
  }
  return held;
}

/** The vault id of each role's account under one username. */
export async function idsByRole(username: string): Promise<Record<Role, string>> {
  const [worker, business, customer] = await Promise.all([vaultIdFor("worker", username), vaultIdFor("business", username), vaultIdFor("customer", username)]);
  return { worker: worker!, business: business!, customer: customer! };
}

/** The ids of the accounts a new `role` account cannot share a username with: the store looks for them in the step that writes. */
export const ruledOutBy = (role: Role, ids: Record<Role, string>): string[] => ROLES.filter((other) => other !== role && roleConflict(role, [other]) !== null).map((other) => ids[other]);

/** Why `role` cannot be made when the accounts under `found` are stored, or null when it can. */
async function conflictOf(ctx: VaultContext, role: Role, ids: Record<Role, string>, found: readonly string[]): Promise<RoleConflict | null> {
  const conflict = roleConflict(
    role,
    ROLES.filter((held) => found.includes(ids[held])),
  );
  if (conflict !== "EXISTS") return conflict;
  const stored = await ctx.store.getAccount(ids[role]);
  return stored !== null && !parseAccountRecord(stored) ? "UNREADABLE" : "EXISTS";
}

/**
 * Makes a new, empty account and opens it. Refused when the username is not one, the passphrase
 * does not meet the rules, or the username already holds an account that rules this one out on
 * this device. That last check is made twice: early, to save the key derivation, and again by
 * the store in the one step that writes the account, so two accounts made at the same moment,
 * in one tab or two, cannot both pass it.
 */
export async function createAccount(ctx: VaultContext, credentials: Credentials): Promise<CreateResult> {
  const username = normalizeUsername(credentials.username);
  if (!username) return { ok: false, reason: "BAD_USERNAME" };
  const check = checkNewPassphrase(credentials.passphrase, username);
  if (!check.ok) return { ok: false, reason: "WEAK_PASSPHRASE", problems: check.problems };
  const role = credentials.role;
  const id = await vaultIdFor(role, username);
  const ids = await idsByRole(username);

  return ctx.serialise(lockName(id), async (): Promise<CreateResult> => {
    const held = await rolesHeld(ctx, username);
    const early = await conflictOf(
      ctx,
      role,
      ids,
      held.map((r) => ids[r]),
    );
    if (early) return { ok: false, reason: "ROLE_CONFLICT", conflict: early };

    // Made extractable so it can be wrapped, then dropped: the session's key is unwrapped from the slot, non-extractable.
    const fresh = await newDataKey();
    const record = storableRecord({
      format: VAULT_FORMAT,
      version: FORMAT_VERSION,
      id,
      rev: 0,
      slots: { passphrase: await makePassphraseSlot(id, fresh, unlockSecret(username, credentials.passphrase), kdfRounds(ctx)) },
    });
    const key = await openPassphraseSlot(record, unlockSecret(username, credentials.passphrase), false);
    if (!key) throw new VaultError("DAMAGED", "The new account's key did not open");
    const head = await sealHead(key, id, { seq: 1, username, role, collections: new Map() });
    const stopped = await ctx.store.createAccount(record, head, ruledOutBy(role, ids));
    if (stopped.length > 0) return { ok: false, reason: "ROLE_CONFLICT", conflict: (await conflictOf(ctx, role, ids, stopped)) ?? "EXISTS" };
    const session = await startSession(ctx, id, key, ctx.now());
    if (!session) throw new VaultError("DAMAGED", "The new account did not open");
    return { ok: true, session };
  });
}

type Attempt = { status: "absent" | "no-match" | "damaged" | "newer" } | { status: "open"; session: VaultSession };

/**
 * One try of the secret against one role's account. Exactly one key derivation runs when the
 * answer is not "absent", and none when it is (the caller then runs the decoy), whatever the
 * version that wrote the record.
 */
async function attempt(ctx: VaultContext, username: string, role: Role, passphrase: string): Promise<Attempt> {
  const id = await vaultIdFor(role, username);
  const stored = await ctx.store.getAccount(id);
  const record = parseAccountRecord(stored);
  if (!record) {
    const newer = newerPassphraseSlot(stored, id);
    // Only a slot at this version's rounds is tried. One at other rounds would take another time
    // than the decoy, so a wrong passphrase on it would show that an account is there.
    if (!newer || newer.slot.kdf.iterations !== kdfRounds(ctx)) return { status: "absent" };
    return (await opensNewerPassphraseSlot(id, newer.version, newer.slot, unlockSecret(username, passphrase))) ? { status: "newer" } : { status: "no-match" };
  }
  const key = await openPassphraseSlot(record, unlockSecret(username, passphrase), false);
  if (!key) return { status: "no-match" };
  const session = await startSession(ctx, id, key, ctx.now());
  if (session) return { status: "open", session };
  // The slot opened, so this is said to the passphrase only: a head a newer version wrote is not damage.
  const [head] = await ctx.store.getRows(id, [HEAD_ROW]);
  return rowFromNewerVersion(head) ? { status: "newer" } : { status: "damaged" };
}

/** Opens one account with its username, role and passphrase. */
export async function unlockAccount(ctx: VaultContext, credentials: Credentials): Promise<UnlockResult> {
  const username = normalizeUsername(credentials.username);
  const tried: Attempt = username ? await attempt(ctx, username, credentials.role, credentials.passphrase) : { status: "absent" };
  if (tried.status === "open") return { ok: true, session: tried.session };
  if (tried.status === "damaged") return { ok: false, reason: "DAMAGED" };
  if (tried.status === "newer") return { ok: false, reason: "NEWER_VERSION" };
  if (tried.status === "absent") await decoyDerivation(kdfRounds(ctx));
  return NO_MATCH;
}

/**
 * Opens every account on this device that a username and passphrase open: a person's worker and
 * customer accounts under one passphrase, or a business. One key derivation runs for each role
 * whether or not an account is there, so the wait is about the same however many there are.
 */
export async function unlockAll(ctx: VaultContext, credentials: { username: string; passphrase: string }): Promise<UnlockAllResult> {
  const username = normalizeUsername(credentials.username);
  const tries = await Promise.all(
    ROLES.map(async (role): Promise<[Role, Attempt]> => {
      const tried: Attempt = username ? await attempt(ctx, username, role, credentials.passphrase) : { status: "absent" };
      if (tried.status === "absent") await decoyDerivation(kdfRounds(ctx));
      return [role, tried];
    }),
  );
  const sessions = tries.flatMap(([, tried]) => (tried.status === "open" ? [tried.session] : []));
  const damaged = tries.flatMap(([role, tried]) => (tried.status === "damaged" ? [role] : []));
  const newer = tries.flatMap(([role, tried]) => (tried.status === "newer" ? [role] : []));
  if (sessions.length > 0) return { ok: true, sessions, damaged, newer };
  if (newer.length > 0) return { ok: false, reason: "NEWER_VERSION" };
  return damaged.length > 0 ? { ok: false, reason: "DAMAGED" } : NO_MATCH;
}

/**
 * Changes an account's key slots once the passphrase has opened it: `change` gets the record
 * and the data key (extractable, to wrap again) and returns the new slots. Before anything is
 * written, the key the passphrase gave must open the account's head, so a slot that holds some
 * other key is never copied over a slot that works, and the new record must read back as one.
 * Stored only if the record is still the one that was read. For this package's own modules.
 */
export async function changeSlots(
  ctx: VaultContext,
  credentials: Credentials,
  change: (record: AccountRecord, dataKey: CryptoKey, username: string) => Promise<KeySlots>,
): Promise<AccountRecord | NoMatch> {
  const username = normalizeUsername(credentials.username);
  if (!username) {
    await decoyDerivation(kdfRounds(ctx));
    return NO_MATCH;
  }
  const id = await vaultIdFor(credentials.role, username);
  return ctx.serialise(lockName(id), async () => {
    const record = parseAccountRecord(await ctx.store.getAccount(id));
    if (!record) {
      await decoyDerivation(kdfRounds(ctx));
      return NO_MATCH;
    }
    const dataKey = await openPassphraseSlot(record, unlockSecret(username, credentials.passphrase), true);
    if (!dataKey) return NO_MATCH;
    if (!(await storedHead(ctx, id, dataKey))) throw new VaultError("DAMAGED", "The passphrase's key does not open this account's data, so its keys were left as they are");
    const next = storableRecord({ ...record, rev: nextRev(record.rev), slots: await change(record, dataKey, username) });
    if (!(await ctx.store.putAccount(next, record.rev))) {
      throw new VaultError("BUSY", "The account's keys changed in another tab, so nothing was saved here. Try again.");
    }
    return next;
  });
}

/**
 * Replaces the passphrase: the data key is wrapped again under the new one. No data is sealed
 * again, sessions that are open stay open, and the old passphrase no longer opens what is
 * stored here.
 */
export async function changePassphrase(ctx: VaultContext, credentials: Credentials, newPassphrase: string): Promise<{ ok: true } | NoMatch | WeakPassphrase> {
  const check = checkNewPassphrase(newPassphrase, normalizeUsername(credentials.username) ?? "");
  if (!check.ok) return { ok: false, reason: "WEAK_PASSPHRASE", problems: check.problems };
  const changed = await changeSlots(ctx, credentials, async (record, dataKey, username) => ({
    ...record.slots,
    passphrase: await makePassphraseSlot(record.id, dataKey, unlockSecret(username, newPassphrase), Math.max(record.slots.passphrase.kdf.iterations, kdfRounds(ctx))),
  }));
  return "ok" in changed ? changed : { ok: true };
}

/**
 * Removes an account from this device: its key slots, its data and, if it is the remembered
 * one, the remembered session. Takes the passphrase, so a slip cannot do it. The browser may
 * keep the removed bytes on disk until it tidies its files.
 */
export async function deleteAccount(ctx: VaultContext, credentials: Credentials): Promise<{ ok: true } | NoMatch> {
  const username = normalizeUsername(credentials.username);
  if (!username) {
    await decoyDerivation(kdfRounds(ctx));
    return NO_MATCH;
  }
  const id = await vaultIdFor(credentials.role, username);
  return ctx.serialise(lockName(id), async () => {
    const record = parseAccountRecord(await ctx.store.getAccount(id));
    if (!record) {
      await decoyDerivation(kdfRounds(ctx));
      return NO_MATCH;
    }
    if (!(await openPassphraseSlot(record, unlockSecret(username, credentials.passphrase), false))) return NO_MATCH;
    await ctx.store.removeAccount(id);
    return { ok: true as const };
  });
}

export type RemoveUnreadableResult =
  | { ok: true }
  /** Nothing unreadable is stored for that username and role: no account, or one this app reads. */
  | { ok: false; reason: "NOTHING_UNREADABLE" }
  /** What is stored says a newer version of this app wrote it. It is left alone: that version can open it. */
  | { ok: false; reason: "NEWER_VERSION" };

/**
 * Removes what is stored for a username and role when its account record cannot be read by this
 * app: the way to start again when unlock says NO_MATCH and creating says UNREADABLE. It takes
 * no passphrase, because nothing in an unreadable record can check one, and so it removes
 * nothing a passphrase, a recovery key or an added slot could still open. The wrapped copies of
 * the data key were in that record: only a session still open, or remembered, can read the data
 * under it, and the remembered one is removed with the rest. A record that says a newer version
 * of this app wrote it is not removed. Opening a saved file of the account with `replace` is the
 * other way out, and the one that keeps the data.
 */
export async function removeUnreadableAccount(ctx: VaultContext, who: { username: string; role: Role }): Promise<RemoveUnreadableResult> {
  const username = normalizeUsername(who.username);
  if (!username) return { ok: false, reason: "NOTHING_UNREADABLE" };
  const id = await vaultIdFor(who.role, username);
  return ctx.serialise(lockName(id), async (): Promise<RemoveUnreadableResult> => {
    let newer = false;
    // Judged by the store in the step that removes, so an account put back meanwhile is not removed.
    const removed = await ctx.store.removeAccount(id, (stored) => {
      if (parseAccountRecord(stored)) return false;
      newer = fromNewerVersion(stored);
      return !newer;
    });
    if (removed) return { ok: true };
    return { ok: false, reason: newer ? "NEWER_VERSION" : "NOTHING_UNREADABLE" };
  });
}
