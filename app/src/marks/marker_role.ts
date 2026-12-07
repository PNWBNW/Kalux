// Who may use "Check a business" (business-mark.md, slice M6): a marker the marks program trusts, read
// fresh from its `markers` mapping by the Shield account linked to this one, and the programs'
// admin for the admin's own part (`reserve_for`, `add_marker`, `retire_marker`).
//
// Nothing is read in a build whose table lacks the marks or names program: on the real build today
// the page says what opens when they are live, and nobody is told they are or are not a marker.

import { type ChainContext, type ChainMarker, MARKER_TRUSTED, isAddress, readMarker } from "@kalux/chain";
// The admin's address, as every program's @admin annotation names it (a public address, never a
// key). Kept in one place of the app; this is the only file of the marker's page that names it.
import { ADMIN_ACCOUNT } from "../credentials/admin";
import { marksLive } from "./live";

export { ADMIN_ACCOUNT };

/** Whether `account` is the programs' admin. Only the admin's part of the page asks. */
export const isAdminAccount = (account: string | null): boolean => account !== null && account === ADMIN_ACCOUNT;

/** A `markers` entry that is still trusted: never retired. */
export const isTrusted = (entry: ChainMarker | null): boolean => entry !== null && entry.voidFrom === MARKER_TRUSTED;

export type MarkerRole =
  /** The marks or names program is not in this build's table: nothing was read. */
  | { readonly kind: "not_live" }
  /** No Shield account is linked to this account. */
  | { readonly kind: "no_wallet" }
  /** A read failed: the page says it could not check, never that the account is no marker. */
  | { readonly kind: "failed" }
  | {
      readonly kind: "read";
      /** The Shield account linked to this one. */
      readonly account: string;
      /** Its `markers` entry, or null when the admin never added it. */
      readonly entry: ChainMarker | null;
      /** Added and never retired: "Check a business" opens. */
      readonly trusted: boolean;
      /** The programs' admin: the admin's part opens. */
      readonly admin: boolean;
      /** The latest block height, read with the entry. */
      readonly height: number;
    };

export type RoleReadOptions = { readonly signal?: AbortSignal };

/** The role of the Shield account `wallet` on the marks program, read fresh. */
export async function readMarkerRole(chain: ChainContext | null, wallet: string | null, options: RoleReadOptions = {}): Promise<MarkerRole> {
  if (!marksLive(chain)) return { kind: "not_live" };
  if (wallet === null || !isAddress(wallet)) return { kind: "no_wallet" };
  const read = { fresh: true, ...(options.signal ? { signal: options.signal } : {}) };
  const [entry, height] = await Promise.all([readMarker(chain, wallet, read), chain.explorer.latestHeight(read)]);
  if (!entry.ok) return entry.reason === "not_deployed" ? { kind: "not_live" } : { kind: "failed" };
  if (!height.ok) return { kind: "failed" };
  return { kind: "read", account: wallet, entry: entry.value, trusted: isTrusted(entry.value), admin: isAdminAccount(wallet), height: height.value };
}
