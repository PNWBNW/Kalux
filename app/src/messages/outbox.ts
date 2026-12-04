// What this device has sealed and handed to Shield but not yet seen land: the outbox, a vault
// collection of this app's own ("outbox"), sealed like every other.
//
// A message is sealed once. Sealing again makes other bytes (every seal has its own nonce), and a
// letter on chain can never be taken back, so a retry resends the bytes kept here, never a new
// seal (the chain package's `messageCalls` says why). An entry stays until its letter is on chain;
// a message is added to its conversation only then. While an entry waits, its counter is taken:
// the next message of the conversation goes after it.
//
// An entry the person gives up on is kept as "given_up" when it may have landed (Shield was asked
// and the answer is unknown), so its counter is never used twice, and dropped when nothing was
// sent. A given-up entry goes once the conversation has moved past its counter.

import { type LocalId, type Message, type MessageId, isLocalId, isMessageId, parseMessage } from "@kalux/core";
import { fromBase64Url } from "@kalux/crypto";

export const OUTBOX_COLLECTION = "outbox";
/** The most entries kept. A new send is refused past this (none of this many can be waiting at once in practice). */
export const MAX_OUTBOX = 200;

export type OutboxKind = "hello" | "message";

/** Where an entry is. "waiting": sealed, not yet handed to Shield, or handed and the page was closed. */
export type OutboxStatus = "waiting" | "asking" | "sent" | "failed" | "given_up";

/** Why the last try did not land. "uncertain" ones may still land. */
export type OutboxProblem =
  | "declined"
  | "not_allowed"
  | "refused"
  | "rejected"
  | "wallet_failed"
  | "uncertain";

export type OutboxEntry = {
  readonly id: MessageId;
  readonly conversationId: LocalId;
  readonly kind: OutboxKind;
  /** The writer's counter of a message; null for a hello. */
  readonly counter: number | null;
  readonly message: Message;
  /** The recipient's address. */
  readonly to: string;
  /** base64url of the 32-byte lookup id. */
  readonly lookupId: string;
  /** base64url of the bytes that go on chain: the envelope, or the hello letter. */
  readonly sealed: string;
  /** How many of the calls have landed (pages are one call each). */
  readonly done: number;
  readonly status: OutboxStatus;
  readonly problem: OutboxProblem | null;
  /** When it was sealed, by this device's clock. */
  readonly at: number;
};

export type Outbox = { readonly v: 1; readonly entries: readonly OutboxEntry[] };

export const EMPTY_OUTBOX: Outbox = { v: 1, entries: [] };

const STATUSES: readonly OutboxStatus[] = ["waiting", "asking", "sent", "failed", "given_up"];
const PROBLEMS: readonly OutboxProblem[] = ["declined", "not_allowed", "refused", "rejected", "wallet_failed", "uncertain"];
const ADDRESS = /^aleo1[02-9ac-hj-np-z]{58}$/;
const isB64 = (v: unknown, length?: number): v is string => {
  const b = fromBase64Url(v);
  return b !== null && b.length > 0 && (length === undefined || b.length === length);
};
const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

function parseEntry(raw: unknown): OutboxEntry | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const keys = "at,conversationId,counter,done,id,kind,lookupId,message,problem,sealed,status,to";
  if (Object.keys(r).sort().join(",") !== keys) return null;
  if (!isMessageId(r.id) || !isLocalId(r.conversationId) || (r.kind !== "hello" && r.kind !== "message")) return null;
  if (!(r.counter === null || isWhole(r.counter)) || (r.kind === "hello") !== (r.counter === null)) return null;
  const message = parseMessage(r.message);
  if (!message.ok || message.value.id !== r.id || (message.value.kind === "hello") !== (r.kind === "hello")) return null;
  if (typeof r.to !== "string" || !ADDRESS.test(r.to) || !isB64(r.lookupId, 32) || !isB64(r.sealed)) return null;
  if (!isWhole(r.done) || !isWhole(r.at) || !STATUSES.includes(r.status as OutboxStatus)) return null;
  if (!(r.problem === null || PROBLEMS.includes(r.problem as OutboxProblem))) return null;
  return {
    id: r.id,
    conversationId: r.conversationId,
    kind: r.kind,
    counter: r.counter as number | null,
    message: message.value,
    to: r.to,
    lookupId: r.lookupId,
    sealed: r.sealed,
    done: r.done,
    status: r.status as OutboxStatus,
    problem: r.problem as OutboxProblem | null,
    at: r.at,
  };
}

/** The outbox read back from the vault, or null when it is damaged. A missing one is empty. */
export function parseOutbox(raw: unknown): Outbox | null {
  if (raw === undefined) return EMPTY_OUTBOX;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (Object.keys(r).sort().join(",") !== "entries,v" || r.v !== 1 || !Array.isArray(r.entries) || r.entries.length > MAX_OUTBOX) return null;
  const entries: OutboxEntry[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < r.entries.length; i++) {
    if (!Object.hasOwn(r.entries, i)) return null;
    const e = parseEntry(r.entries[i]);
    if (!e || ids.has(e.id)) return null;
    ids.add(e.id);
    entries.push(e);
  }
  return { v: 1, entries };
}

export const entriesOf = (outbox: Outbox, conversationId: LocalId): OutboxEntry[] => outbox.entries.filter((e) => e.conversationId === conversationId);

/** The counter the next message of a conversation takes: past the conversation's own and past every entry still holding one. */
export function nextCounter(nextOut: number, outbox: Outbox, conversationId: LocalId): number {
  let next = nextOut;
  for (const e of entriesOf(outbox, conversationId)) if (e.counter !== null && e.counter + 1 > next) next = e.counter + 1;
  return next;
}

export const withEntry = (outbox: Outbox, entry: OutboxEntry): Outbox => ({ v: 1, entries: [...outbox.entries.filter((e) => e.id !== entry.id), entry] });

export const withoutEntry = (outbox: Outbox, id: string): Outbox => ({ v: 1, entries: outbox.entries.filter((e) => e.id !== id) });

/** Drops given-up entries of a conversation that has moved past their counters. */
export function tidy(outbox: Outbox, conversationId: LocalId, nextOut: number): Outbox {
  return { v: 1, entries: outbox.entries.filter((e) => !(e.conversationId === conversationId && e.status === "given_up" && e.counter !== null && e.counter < nextOut)) };
}
