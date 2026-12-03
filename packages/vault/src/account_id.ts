// Who an account is on this device: a username, a role and the id made from them.
//
// There is no server and no list of usernames. The vault id is a hash of the role and the
// username, so a person finds their account by typing the username again, and the id on disk
// says nothing a stranger can read. The username is also part of the unlock secret: the
// passphrase alone opens nothing, even with a copy of the stored data.
//
// One username holds a person's accounts (a worker and a customer) or a business, never a
// business with either. That rule is checked against this device only (roleConflict).

import { toHex, sha256, utf8 } from "./bytes";
import { VaultError } from "./errors";
import { ACCOUNT_ID_PREFIX } from "./format";

export const ROLES = ["worker", "business", "customer"] as const;
export type Role = (typeof ROLES)[number];

export const isRole = (value: unknown): value is Role => typeof value === "string" && (ROLES as readonly string[]).includes(value);

export const MIN_USERNAME_LENGTH = 3;
export const MAX_USERNAME_LENGTH = 32;
/** An email address is a valid username and may be this long. */
export const MAX_EMAIL_LENGTH = 254;

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
// Letters, marks (the signs many scripts write vowels and accents with), digits, dot, dash, underscore.
const USERNAME_SHAPE = /^[\p{L}\p{M}\p{N}._-]+$/u;
// Characters that draw nothing or change the direction of text (controls, format characters, line
// separators, and everything Unicode says to ignore when drawing, which takes in the fillers and
// every variation selector), and code points that are no character at all (private use,
// unassigned, half of a surrogate pair). With one of them a username would look like another
// and be a different account, or, for half a pair, hash the same as a different one.
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Co}\p{Cn}\p{Cs}]/u;

/**
 * The username as the account knows it, or null when it is not one. Trimmed, Unicode-normalised
 * (NFKC, so full-width and composed forms are one name) and lower-cased. A username is 3 to 32
 * letters, digits, dots, dashes or underscores; an email address is accepted too. Characters
 * that cannot be seen are refused. Letters of different scripts that look alike (a Latin and a
 * Cyrillic "a") stay different usernames.
 */
export function normalizeUsername(raw: string): string | null {
  if (typeof raw !== "string") return null;
  // Lower-casing can undo normalisation for a few letters, so it is normalised again after.
  const name = raw.normalize("NFKC").trim().toLowerCase().normalize("NFKC");
  if (UNSEEN.test(name)) return null;
  if (name.length <= MAX_EMAIL_LENGTH && EMAIL_SHAPE.test(name)) return name;
  const length = [...name].length;
  if (length < MIN_USERNAME_LENGTH || length > MAX_USERNAME_LENGTH || !USERNAME_SHAPE.test(name)) return null;
  return name;
}

export const isUsername = (raw: string): boolean => normalizeUsername(raw) !== null;

/**
 * The vault id of one account: the prefix, then the first 32 hex characters of
 * SHA-256("kalux:acct:v1:" + role + ":" + username). `username` is already normalised. Throws
 * BAD_VALUE for a role that is not one of the three: every call that makes, opens or stores an
 * account works out its id here first, so no account of another role can come to exist.
 */
export async function vaultIdFor(role: Role, username: string): Promise<string> {
  if (!isRole(role)) throw new VaultError("BAD_VALUE", "A role is worker, business or customer");
  const digest = await sha256(utf8(`${ACCOUNT_ID_PREFIX}${role}:${username}`));
  return `${ACCOUNT_ID_PREFIX}${toHex(digest).slice(0, 32)}`;
}

/**
 * What the data key's passphrase slot is wrapped with: the (already normalised) username and the
 * passphrase together, the passphrase Unicode-normalised so the same keys typed on another
 * keyboard give the same secret. Spaces inside a passphrase count; nothing is trimmed.
 */
export function unlockSecret(username: string, passphrase: string): string {
  return `kalux:secret:v1\n${username}\n${passphrase.normalize("NFKC")}`;
}

export type RoleConflict =
  /** This username already has an account of that role here. */
  | "EXISTS"
  /**
   * Something is stored here for that username and role that this version of the app cannot read:
   * damaged, or written by a newer version. See removeUnreadableAccount.
   */
  | "UNREADABLE"
  /** The username holds a person's account; a business needs a username of its own. */
  | "PERSON_USERNAME"
  /** The username holds a business; a person's account needs a different one. */
  | "BUSINESS_USERNAME";

/**
 * Why a username that already holds `held` on this device cannot take a new `role` account, or
 * null when it can. A device-local check: another device knows nothing of it.
 */
export function roleConflict(role: Role, held: readonly Role[]): Exclude<RoleConflict, "UNREADABLE"> | null {
  if (held.includes(role)) return "EXISTS";
  if (role === "business") return held.length > 0 ? "PERSON_USERNAME" : null;
  return held.includes("business") ? "BUSINESS_USERNAME" : null;
}

/** True when a new account of `role` may be created under a username that already holds `held` on this device. */
export const mayCreateRole = (role: Role, held: readonly Role[]): boolean => roleConflict(role, held) === null;
