// Accounts on this device: create, unlock, change the passphrase, delete.
//
// A failed unlock says NO_MATCH and nothing more: a wrong username, a wrong role, a wrong
// passphrase and no account at all are one answer, and each takes about as long as the others
// (a key derivation is run and thrown away when there was nothing to try). DAMAGED is said only
// after the secret has opened the key slot, so it tells a stranger nothing.

import { type Role, ROLES, type RoleConflict, normalizeUsername, roleConflict, unlockSecret, vaultIdFor } from "./account_id";
import type { VaultContext } from "./context";
import { VaultError } from "./errors";
import { FORMAT_VERSION, VAULT_FORMAT, lockName } from "./format";
import { sealHead } from "./head";
import { makePassphraseSlot, openPassphraseSlot } from "./key_slots";
import { startSession } from "./open";
import { checkNewPassphrase } from "./passphrase";
import { type AccountRecord, type KeySlots, parseAccountRecord } from "./record";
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

export type UnlockResult = { ok: true; session: VaultSession } | NoMatch | { ok: false; reason: "DAMAGED" };

export type UnlockAllResult = { ok: true; sessions: VaultSession[]; damaged: Role[] } | NoMatch | { ok: false; reason: "DAMAGED" };

export const NO_MATCH: NoMatch = Object.freeze({ ok: false, reason: "NO_MATCH" });

/** The roles a username already holds on this device. Device-local: another device knows nothing of it. */
export async function rolesHeld(ctx: VaultContext, rawUsername: string): Promise<Role[]> {
  const username = normalizeUsername(rawUsername);
  if (!username) return [];
  const held: Role[] = [];
  for (const role of ROLES) {
    if ((await ctx.store.getAccount(await vaultIdFor(role, username))) !== null) held.push(role);
  }
  return held;
}

/**
 * Makes a new, empty account and opens it. Refused when the username is not one, the passphrase
 * does not meet the rules, or the username already holds an account that rules this one out on
 * this device.
 */
export async function createAccount(ctx: VaultContext, credentials: Credentials): Promise<CreateResult> {
  const username = normalizeUsername(credentials.username);
  if (!username) return { ok: false, reason: "BAD_USERNAME" };
  const check = checkNewPassphrase(credentials.passphrase, username);
  if (!check.ok) return { ok: false, reason: "WEAK_PASSPHRASE", problems: check.problems };
  const role = credentials.role;
  const id = await vaultIdFor(role, username);

  return ctx.serialise(lockName(id), async (): Promise<CreateResult> => {
    const conflict = roleConflict(role, await rolesHeld(ctx, username));
    if (conflict) return { ok: false, reason: "ROLE_CONFLICT", conflict };

    // Made extractable so it can be wrapped, then dropped: the session's key is unwrapped from the slot, non-extractable.
    const fresh = await newDataKey();
    const record: AccountRecord = {
      format: VAULT_FORMAT,
      version: FORMAT_VERSION,
      id,
      rev: 0,
      slots: { passphrase: await makePassphraseSlot(id, fresh, unlockSecret(username, credentials.passphrase), ctx.iterations) },
    };
    const key = await openPassphraseSlot(record, unlockSecret(username, credentials.passphrase), false);
    if (!key) throw new VaultError("DAMAGED", "The new account's key did not open");
    const head = await sealHead(key, id, { seq: 1, username, role, collections: new Map() });
    if (!(await ctx.store.createAccount(record, head))) return { ok: false, reason: "ROLE_CONFLICT", conflict: "EXISTS" };
    const session = await startSession(ctx, id, key, ctx.now());
    if (!session) throw new VaultError("DAMAGED", "The new account did not open");
    return { ok: true, session };
  });
}

type Attempt = { status: "absent" | "no-match" | "damaged" } | { status: "open"; session: VaultSession };

async function attempt(ctx: VaultContext, username: string, role: Role, passphrase: string): Promise<Attempt> {
  const id = await vaultIdFor(role, username);
  const record = parseAccountRecord(await ctx.store.getAccount(id));
  if (!record) return { status: "absent" };
  const key = await openPassphraseSlot(record, unlockSecret(username, passphrase), false);
  if (!key) return { status: "no-match" };
  const session = await startSession(ctx, id, key, ctx.now());
  return session ? { status: "open", session } : { status: "damaged" };
}

/** Opens one account with its username, role and passphrase. */
export async function unlockAccount(ctx: VaultContext, credentials: Credentials): Promise<UnlockResult> {
  const username = normalizeUsername(credentials.username);
  const tried: Attempt = username ? await attempt(ctx, username, credentials.role, credentials.passphrase) : { status: "absent" };
  if (tried.status === "open") return { ok: true, session: tried.session };
  if (tried.status === "damaged") return { ok: false, reason: "DAMAGED" };
  if (tried.status === "absent") await decoyDerivation(ctx.iterations);
  return NO_MATCH;
}

/**
 * Opens every account on this device that a username and passphrase open: a person's worker and
 * customer accounts under one passphrase, or a business. One key derivation runs for each role
 * whether or not an account is there, so the wait does not say how many there are.
 */
export async function unlockAll(ctx: VaultContext, credentials: { username: string; passphrase: string }): Promise<UnlockAllResult> {
  const username = normalizeUsername(credentials.username);
  const tries = await Promise.all(
    ROLES.map(async (role): Promise<[Role, Attempt]> => {
      const tried: Attempt = username ? await attempt(ctx, username, role, credentials.passphrase) : { status: "absent" };
      if (tried.status === "absent") await decoyDerivation(ctx.iterations);
      return [role, tried];
    }),
  );
  const sessions = tries.flatMap(([, tried]) => (tried.status === "open" ? [tried.session] : []));
  const damaged = tries.flatMap(([role, tried]) => (tried.status === "damaged" ? [role] : []));
  if (sessions.length > 0) return { ok: true, sessions, damaged };
  return damaged.length > 0 ? { ok: false, reason: "DAMAGED" } : NO_MATCH;
}

/**
 * Changes an account's key slots once the passphrase has opened it: `change` gets the record
 * and the data key (extractable, to wrap again) and returns the new slots. Stored only if the
 * record is still the one that was read. For this package's own modules.
 */
export async function changeSlots(
  ctx: VaultContext,
  credentials: Credentials,
  change: (record: AccountRecord, dataKey: CryptoKey, username: string) => Promise<KeySlots>,
): Promise<AccountRecord | NoMatch> {
  const username = normalizeUsername(credentials.username);
  if (!username) {
    await decoyDerivation(ctx.iterations);
    return NO_MATCH;
  }
  const id = await vaultIdFor(credentials.role, username);
  return ctx.serialise(lockName(id), async () => {
    const record = parseAccountRecord(await ctx.store.getAccount(id));
    if (!record) {
      await decoyDerivation(ctx.iterations);
      return NO_MATCH;
    }
    const dataKey = await openPassphraseSlot(record, unlockSecret(username, credentials.passphrase), true);
    if (!dataKey) return NO_MATCH;
    const next: AccountRecord = { ...record, rev: record.rev + 1, slots: await change(record, dataKey, username) };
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
    passphrase: await makePassphraseSlot(record.id, dataKey, unlockSecret(username, newPassphrase), Math.max(record.slots.passphrase.kdf.iterations, ctx.iterations)),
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
    await decoyDerivation(ctx.iterations);
    return NO_MATCH;
  }
  const id = await vaultIdFor(credentials.role, username);
  return ctx.serialise(lockName(id), async () => {
    const record = parseAccountRecord(await ctx.store.getAccount(id));
    if (!record) {
      await decoyDerivation(ctx.iterations);
      return NO_MATCH;
    }
    if (!(await openPassphraseSlot(record, unlockSecret(username, credentials.passphrase), false))) return NO_MATCH;
    await ctx.store.removeAccount(id);
    return { ok: true as const };
  });
}
