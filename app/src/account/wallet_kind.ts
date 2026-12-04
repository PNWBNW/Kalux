// One kind of account per wallet: a business's wallet is never linked to a person's account, and
// the reverse. The names program fixes an account's kind at its first registration and keeps it
// after a release (`account_kind`), so that is what is read here, through @kalux/chain's binding.
//
// The program enforces the same rule on chain when a name is registered. This check comes earlier,
// at linking, so a person is told before they pay a fee for a call that would fail. While the
// names program is not live nothing can be read, and the answer says so: linking is allowed, and
// the rule is checked again before a name is registered.

import { type ChainContext, readAccountKind } from "@kalux/chain";
import type { AccountKind } from "@kalux/core";
import type { Role } from "@kalux/vault";
import { kindOfRole } from "./doors";
import { namesOpen } from "./names";

export type WalletKindCheck =
  /** The wallet has registered before, as the kind this door needs. */
  | { readonly state: "fits"; readonly kind: AccountKind }
  /** The wallet has never registered a name: any door may link it. */
  | { readonly state: "new" }
  /** The wallet belongs to the other kind of account. */
  | { readonly state: "other_kind"; readonly kind: AccountKind; readonly needed: AccountKind }
  /** The names program is not live, so nothing could be checked. */
  | { readonly state: "not_open" }
  | { readonly state: "unreadable"; readonly why: string };

export async function checkWalletKind(context: ChainContext, address: string, role: Role): Promise<WalletKindCheck> {
  if (!namesOpen(context)) return { state: "not_open" };
  const read = await readAccountKind(context, address, { fresh: true });
  if (!read.ok) return read.reason === "not_deployed" ? { state: "not_open" } : { state: "unreadable", why: read.reason };
  const needed = kindOfRole(role);
  if (read.value === null) return { state: "new" };
  return read.value === needed ? { state: "fits", kind: read.value } : { state: "other_kind", kind: read.value, needed };
}

/** Whether linking may go ahead on this answer. */
export const mayLink = (check: WalletKindCheck): boolean => check.state === "fits" || check.state === "new" || check.state === "not_open";
