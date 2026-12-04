// The three doors: the first question the app asks. The door a person picks decides the role of
// the account the vault makes (worker, business or customer), and through it the kind of account
// the names program records (a worker and a customer are both persons).

import type { AccountKind } from "@kalux/core";
import { ROLES, type Role } from "@kalux/vault";

/** The doors in the order they are always shown, equal in weight. */
export const DOOR_ORDER: readonly Role[] = ["worker", "business", "customer"];

/** The kind of account the names program keeps for a role. */
export function kindOfRole(role: Role): AccountKind {
  return role === "business" ? "business" : "person";
}

/** Whether a role may be linked to a wallet that the names program already records as `kind`. */
export function roleFitsKind(role: Role, kind: AccountKind): boolean {
  return kindOfRole(role) === kind;
}

/** A door from a value read off a page (a query or a stored choice): only the three roles pass. */
export function doorFrom(value: unknown): Role | null {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value) ? (value as Role) : null;
}
