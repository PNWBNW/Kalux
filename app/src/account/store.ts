// What this app keeps in an account's vault at setup, and the vault calls the account pages make.
// Two collections: `profile` (core's schema: the kind of account, the registered name once there
// is one, the field of work) and `setup` (core's schema too: where the account stands in its
// steps; the moves are in setup.ts). Both are sealed in the vault like every other collection;
// nothing here touches the network.

import { type FieldOfWork, type Name, type Profile, isName, readCollection } from "@kalux/core";
import { type CreateResult, type Role, type VaultContext, type VaultSession, createAccount, rememberSession } from "@kalux/vault";
import { kindOfRole } from "./doors";
import { type Move, NEW_SETUP, SETUP_COLLECTION, type SetupRecord, readSetupRecord } from "./setup";

export const PROFILE_COLLECTION = "profile";

export type AccountState = { readonly profile: Profile; readonly setup: SetupRecord };

export function newProfile(role: Role): Profile {
  return { v: 1, accountKind: kindOfRole(role), name: null, fieldOfWork: "none", area: "", about: "" };
}

/**
 * Keeps the open key on this device until 24 hours after the session's login ("stay logged in",
 * which the person ticks; it is never ticked for them). Resolves when that ends, or null when
 * nothing was kept: the login is already too old, or the browser's storage refused.
 */
export async function keepLoggedIn(ctx: VaultContext, session: VaultSession): Promise<number | null> {
  try {
    const kept = await rememberSession(ctx, session);
    return kept.ok ? kept.expiresAt : null;
  } catch {
    return null;
  }
}

export type MakeResult = Exclude<CreateResult, { ok: true }> | (Extract<CreateResult, { ok: true }> & { readonly rememberedUntil: number | null });

/**
 * Makes the account and writes its first profile and setup record in one change. With
 * `stayLoggedIn` the open key is kept on this device for at most 24 hours (keepLoggedIn); the
 * result says until when, or null when nothing was kept. The account is made either way.
 */
export async function makeAccount(
  ctx: VaultContext,
  request: { username: string; role: Role; passphrase: string; stayLoggedIn: boolean },
): Promise<MakeResult> {
  const made = await createAccount(ctx, { username: request.username, role: request.role, passphrase: request.passphrase });
  if (!made.ok) return made;
  await made.session.transaction(async (tx) => {
    tx.write(PROFILE_COLLECTION, newProfile(request.role));
    tx.write(SETUP_COLLECTION, NEW_SETUP);
  });
  const rememberedUntil = request.stayLoggedIn ? await keepLoggedIn(ctx, made.session) : null;
  return { ...made, rememberedUntil };
}

export type StateRead =
  | { readonly ok: true; readonly state: AccountState }
  | { readonly ok: false; readonly reason: "damaged" | "newer_version" | "wrong_kind" };

/**
 * The account's profile and setup record. An account with neither (made by another version, or
 * opened from a saved file made before setup existed) starts both afresh. A value that does not
 * read (damaged, or written by a newer version of this app), or a profile of the other kind of
 * account, is reported and never written over.
 */
export async function readAccountState(session: VaultSession): Promise<StateRead> {
  const rawProfile = await session.read(PROFILE_COLLECTION);
  const rawSetup = await session.read(SETUP_COLLECTION);
  let profile: Profile;
  if (rawProfile === undefined) profile = newProfile(session.role);
  else {
    const read = readCollection(PROFILE_COLLECTION, rawProfile);
    if (!read.ok) return { ok: false, reason: read.reason === "newer_version" ? "newer_version" : "damaged" };
    if (read.value.kind !== "profile") return { ok: false, reason: "damaged" };
    profile = read.value.value;
  }
  if (profile.accountKind !== kindOfRole(session.role)) return { ok: false, reason: "wrong_kind" };
  const setupRead = rawSetup === undefined ? ({ ok: true, value: NEW_SETUP } as const) : readSetupRecord(rawSetup);
  if (!setupRead.ok) return { ok: false, reason: setupRead.reason };
  const setup = setupRead.value;
  if (rawProfile === undefined || rawSetup === undefined) {
    await session.transaction(async (tx) => {
      if ((await tx.read(PROFILE_COLLECTION)) === undefined) tx.write(PROFILE_COLLECTION, profile);
      if ((await tx.read(SETUP_COLLECTION)) === undefined) tx.write(SETUP_COLLECTION, setup);
    });
  }
  return { ok: true, state: { profile, setup } };
}

/**
 * Applies a setup move to what is stored now, and stores the result. Answers the move's refusal,
 * if any, with nothing written. A stored record that does not read (damaged, or written by a newer
 * version of this app) is refused as "unreadable" and left as it is.
 */
export async function saveMove(session: VaultSession, move: (setup: SetupRecord) => Move): Promise<Move> {
  let result: Move = { ok: false, reason: "already_chosen" };
  await session.transaction(async (tx) => {
    const raw = await tx.read(SETUP_COLLECTION);
    const read = raw === undefined ? ({ ok: true, value: NEW_SETUP } as const) : readSetupRecord(raw);
    if (!read.ok) {
      result = { ok: false, reason: "unreadable" };
      return;
    }
    const now = read.value;
    result = move(now);
    if (result.ok) tx.write(SETUP_COLLECTION, result.setup);
  });
  return result;
}

async function changeProfile(session: VaultSession, change: (profile: Profile) => Profile): Promise<Profile> {
  let next = newProfile(session.role);
  await session.transaction(async (tx) => {
    const raw = await tx.read(PROFILE_COLLECTION);
    const read = raw === undefined ? null : readCollection(PROFILE_COLLECTION, raw);
    const now = read && read.ok && read.value.kind === "profile" ? read.value.value : newProfile(session.role);
    next = change(now);
    tx.write(PROFILE_COLLECTION, next);
  });
  return next;
}

/** A business's field of work. A person's stays "none". */
export function saveFieldOfWork(session: VaultSession, fieldOfWork: FieldOfWork): Promise<Profile> {
  const field = session.role === "business" ? fieldOfWork : "none";
  return changeProfile(session, (p) => ({ ...p, fieldOfWork: field }));
}

/** The registered name. Call only after the chain confirms the account holds it (names.ts, confirmRegistered). */
export function saveName(session: VaultSession, name: Name): Promise<Profile> {
  if (!isName(name)) throw new Error("not a name");
  return changeProfile(session, (p) => ({ ...p, name }));
}
