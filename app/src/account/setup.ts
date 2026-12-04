// Where an account stands in its setup, and the moves between steps. Pure: it reads only what it
// is given (what the vault holds, and whether the names program is live on this network).
//
// The steps, in order:
//
//   door       which of the three the person is; it decides the vault role
//   account    a username and a passphrase make the encrypted account on this device
//   recovery   a recovery key made and saved, or skipped knowingly
//   wallet     a Shield account linked, of the right kind for the door
//   name       a name registered on the names program (a business also picks its field of work)
//   done       the person's own side of the app
//
// An account is finished when it has a linked wallet and a registered name. While the names
// program is not live there is no name to register and nothing for the wallet to sign, so the
// person may put both off ("later"). The account stays unfinished, the side says so, and as soon
// as the names program is live the deferral no longer counts: the shell sends the account back to
// setup until it is finished.

import { isAddress } from "@kalux/chain";
import { type FIXED_COLLECTIONS, FIELDS_OF_WORK, type FieldOfWork, type Name, NEW_SETUP, type RecoveryChoice, type SetupRecord, isName, readCollection } from "@kalux/core";
import type { Role } from "@kalux/vault";

// The setup record's shape, its first value and its check on the way out of the vault are core's
// (collections.ts), with every other collection's.
export { NEW_SETUP, type RecoveryChoice, type SetupRecord };

/** The vault collection that holds this record. */
export const SETUP_COLLECTION = "setup" satisfies (typeof FIXED_COLLECTIONS)[number];

/** The page setup lives on. The shell keeps an unfinished account here. */
export const SETUP_PATH = "/start/";

/** Why a stored setup record does not read: damaged, or written by a newer version of this app. */
export type SetupReadFailure = "damaged" | "newer_version";
export type SetupRead = { readonly ok: true; readonly value: SetupRecord } | { readonly ok: false; readonly reason: SetupReadFailure };

/**
 * The record read back from the vault through core's schema. A linked wallet must also pass
 * chain's full address check (its checksum), which core cannot make from below chain. A record
 * written by a newer version is reported as such, so the caller leaves it as it is.
 */
export function readSetupRecord(raw: unknown): SetupRead {
  const read = readCollection(SETUP_COLLECTION, raw);
  if (!read.ok) return { ok: false, reason: read.reason === "newer_version" ? "newer_version" : "damaged" };
  if (read.value.kind !== "setup") return { ok: false, reason: "damaged" };
  const setup = read.value.value;
  return setup.wallet === null || isAddress(setup.wallet) ? { ok: true, value: setup } : { ok: false, reason: "damaged" };
}

export type SetupStep = "door" | "account" | "recovery" | "wallet" | "name" | "done";

/** The steps a person goes through, for the progress list. The same for every door. */
export const SETUP_STEPS: readonly Exclude<SetupStep, "done">[] = ["door", "account", "recovery", "wallet", "name"];

/** What the setup step is worked out from. */
export type SetupFacts = {
  /** The door picked, or the open account's role. */
  readonly door: Role | null;
  /** The open account's setup record, or null when no account is open. */
  readonly setup: SetupRecord | null;
  /** The name and field of work the account's profile holds. */
  readonly profile: { readonly name: Name | null; readonly fieldOfWork: FieldOfWork } | null;
  /** Whether the names program is in the program table for this network. */
  readonly namesOpen: boolean;
};

/** A business must pick a field of work; a person's is none. */
function fieldDone(door: Role, fieldOfWork: FieldOfWork): boolean {
  return door === "business" ? fieldOfWork !== "none" && FIELDS_OF_WORK.isKey(fieldOfWork) : fieldOfWork === "none";
}

/** The step the person is on. */
export function setupStep(facts: SetupFacts): SetupStep {
  const { door, setup, profile, namesOpen } = facts;
  if (door === null) return "door";
  if (setup === null || profile === null) return "account";
  if (setup.recovery === null) return "recovery";
  if (setup.wallet === null && !(setup.walletLater && !namesOpen)) return "wallet";
  const named = profile.name !== null && isName(profile.name);
  if (!fieldDone(door, profile.fieldOfWork)) return "name";
  if (!named && !(setup.nameLater && !namesOpen)) return "name";
  return "done";
}

/** Whether the account still lacks a linked wallet or a name, whatever was put off. */
export function isUnfinished(facts: SetupFacts): boolean {
  return facts.setup === null || facts.profile === null || facts.setup.wallet === null || facts.profile.name === null;
}

/** Where the shell sends a page: to setup while the step is not "done", or null to stay. */
export function setupRedirect(step: SetupStep, pathname: string): string | null {
  if (step === "done") return null;
  return pathname === SETUP_PATH ? null : SETUP_PATH;
}

// The moves. Each takes the record as it is and gives the next one, or a reason it may not move.

export type Move = { readonly ok: true; readonly setup: SetupRecord } | { readonly ok: false; readonly reason: MoveRefusal };
export type MoveRefusal = "programs_live" | "already_chosen" | "bad_address" | "unreadable";

const moved = (setup: SetupRecord): Move => ({ ok: true, setup: Object.freeze(setup) });
const refused = (reason: MoveRefusal): Move => ({ ok: false, reason });

/** The recovery step's answer. Made once; after that the choice stands (a new key is made from the account page). */
export function chooseRecovery(setup: SetupRecord, choice: RecoveryChoice): Move {
  if (setup.recovery !== null) return refused("already_chosen");
  return moved({ ...setup, recovery: choice });
}

/** A Shield account linked. The caller has checked it is of the right kind for the door. */
export function linkWallet(setup: SetupRecord, address: string): Move {
  if (!isAddress(address)) return refused("bad_address");
  return moved({ ...setup, wallet: address, walletLater: false });
}

/** Link Shield later. Only while the names program is not live: once it is, an account needs a wallet. */
export function putOffWallet(setup: SetupRecord, namesOpen: boolean): Move {
  if (namesOpen) return refused("programs_live");
  return moved({ ...setup, walletLater: true });
}

/** Register a name later. Only while the names program is not live. */
export function putOffName(setup: SetupRecord, namesOpen: boolean): Move {
  if (namesOpen) return refused("programs_live");
  return moved({ ...setup, nameLater: true });
}

/** Back to setup from the side: what was put off counts no more. */
export function resumeSetup(setup: SetupRecord): Move {
  return moved({ ...setup, walletLater: false, nameLater: false });
}

/** The signed-in app's pages: the person's side and profile, the setup steps, and logging in. */
export type Place = "inside" | "setup" | "out";

/** Where each page lives. */
export const PLACE_PATHS = { side: "/side/", account: "/account/", login: "/login/", setup: SETUP_PATH } as const;

/**
 * Where the shell sends a page, or null to stay:
 *
 *   inside   the person's side and profile: a closed account goes to log in, and an unfinished
 *            one to setup while setup has a step it can take
 *   setup    the setup steps: a finished account goes to its side
 *   out      logging in: an open account goes on to its side or its setup
 *
 * While the account is still loading nothing moves. `path` ends with a slash.
 */
export function placeRedirect(place: Place, status: "loading" | "out" | "in", step: SetupStep, path: string): string | null {
  let to: string | null = null;
  if (status === "in") {
    if (place === "out") to = step === "done" ? PLACE_PATHS.side : PLACE_PATHS.setup;
    else if (place === "setup") to = step === "done" ? PLACE_PATHS.side : null;
    else to = setupRedirect(step, path);
  } else if (status === "out" && place === "inside") to = PLACE_PATHS.login;
  return to === path ? null : to;
}
