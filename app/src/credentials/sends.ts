// What this app keeps about a business's credentials beside core's `vouched` collection, in a
// vault collection of its own ("credential_sends"), sealed like every other:
//
//   sends       each issue or revoke handed to Shield and not yet seen on chain, one per
//               credential at a time, with how its last try ended;
//   deliveries  the `credential` message that carries each opening, by its message id, until it
//               is seen in the conversation (landed) or the business sends it again.
//
// Nothing here holds a seed or a fact: those stay in `vouched`, and the opening waiting to go is
// the messages outbox's. A send entry holds what is needed to send the same call again: the
// credential's ref (its id is in `vouched`), and for a revoke the reason.

import { type LocalId, type MessageId, isLocalId, isMessageId } from "@kalux/core";
import type { RevokeReason } from "@kalux/chain";
import type { OutboxProblem } from "../messages/outbox";

export const SENDS_COLLECTION = "credential_sends";
/** The most writes waiting at once. More than a business would ever have open. */
export const MAX_SENDS = 100;
/** The most deliveries followed at once: one per credential not yet seen delivered. */
export const MAX_DELIVERIES = 500;

export type SendAction = "issue" | "revoke";

/** "waiting": kept, not yet handed to Shield. "asking": handed to Shield, its end not yet known here. "failed": it ended without landing, or could not be told. */
export type SendStatus = "waiting" | "asking" | "failed";

export type CredentialSend = {
  readonly ref: LocalId;
  readonly action: SendAction;
  /** For a revoke: replaced or withdrawn. Null for an issue. */
  readonly why: RevokeReason | null;
  readonly status: SendStatus;
  readonly problem: OutboxProblem | null;
  /** When Shield was last asked, or when the entry was kept, by this device's clock. */
  readonly at: number;
};

export type Delivery = { readonly ref: LocalId; readonly messageId: MessageId };

export type Sends = { readonly v: 1; readonly sends: readonly CredentialSend[]; readonly deliveries: readonly Delivery[] };

export const EMPTY_SENDS: Sends = { v: 1, sends: [], deliveries: [] };

const ACTIONS: readonly SendAction[] = ["issue", "revoke"];
const STATUSES: readonly SendStatus[] = ["waiting", "asking", "failed"];
const WHYS: readonly RevokeReason[] = ["replaced", "withdrawn"];
const PROBLEMS: readonly OutboxProblem[] = ["declined", "not_allowed", "refused", "rejected", "wallet_failed", "uncertain"];
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysAre = (r: Record<string, unknown>, keys: string) => Object.keys(r).sort().join(",") === keys;
const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

function parseSend(raw: unknown): CredentialSend | null {
  if (!isObject(raw) || !keysAre(raw, "action,at,problem,ref,status,why")) return null;
  if (!isLocalId(raw.ref) || !ACTIONS.includes(raw.action as SendAction) || !STATUSES.includes(raw.status as SendStatus) || !isWhole(raw.at)) return null;
  if (!(raw.problem === null || PROBLEMS.includes(raw.problem as OutboxProblem))) return null;
  // A revoke names its reason; an issue none.
  if (raw.action === "revoke" ? !WHYS.includes(raw.why as RevokeReason) : raw.why !== null) return null;
  return { ref: raw.ref, action: raw.action as SendAction, why: raw.why as RevokeReason | null, status: raw.status as SendStatus, problem: raw.problem as OutboxProblem | null, at: raw.at };
}

function parseDelivery(raw: unknown): Delivery | null {
  if (!isObject(raw) || !keysAre(raw, "messageId,ref") || !isLocalId(raw.ref) || !isMessageId(raw.messageId)) return null;
  return { ref: raw.ref, messageId: raw.messageId };
}

function listOf<T>(raw: unknown, max: number, parse: (v: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw) || raw.length > max) return null;
  const out: T[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (!Object.hasOwn(raw, i)) return null;
    const v = parse(raw[i]);
    if (v === null) return null;
    out.push(v);
  }
  return out;
}

/** The collection read back from the vault, or null when it is damaged. A missing one is empty. */
export function parseSends(raw: unknown): Sends | null {
  if (raw === undefined) return EMPTY_SENDS;
  if (!isObject(raw) || !keysAre(raw, "deliveries,sends,v") || raw.v !== 1) return null;
  const sends = listOf(raw.sends, MAX_SENDS, parseSend);
  const deliveries = listOf(raw.deliveries, MAX_DELIVERIES, parseDelivery);
  if (!sends || !deliveries) return null;
  // One write per credential at a time, and one delivery followed per credential.
  if (new Set(sends.map((s) => s.ref)).size !== sends.length || new Set(deliveries.map((d) => d.ref)).size !== deliveries.length) return null;
  return { v: 1, sends, deliveries };
}

export const sendOf = (s: Sends, ref: LocalId): CredentialSend | undefined => s.sends.find((e) => e.ref === ref);
export const withSend = (s: Sends, e: CredentialSend): Sends => ({ ...s, sends: [...s.sends.filter((x) => x.ref !== e.ref), e] });
export const withoutSend = (s: Sends, ref: LocalId): Sends => ({ ...s, sends: s.sends.filter((x) => x.ref !== ref) });
export const deliveryOf = (s: Sends, ref: LocalId): Delivery | undefined => s.deliveries.find((d) => d.ref === ref);
export const withDelivery = (s: Sends, d: Delivery): Sends => ({ ...s, deliveries: [...s.deliveries.filter((x) => x.ref !== d.ref), d] });
export const withoutDelivery = (s: Sends, ref: LocalId): Sends => ({ ...s, deliveries: s.deliveries.filter((x) => x.ref !== ref) });
