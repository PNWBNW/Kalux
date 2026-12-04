// What this app keeps about hellos beside core's conversations, in a vault collection of its own
// ("letters_seen"), sealed like every other:
//
//   - For each conversation started by a hello: whether the other side is confirmed, and the
//     other hellos under the same name still waiting to be told apart.
//   - The lookup ids of hello letters already dealt with, so a read does not decode them again.
//
// Why "confirmed". Records do not name their sender, so a hello can claim any registered name.
// Core keeps the first hello it is given for a conversation; this app does not let that hello own
// the name. Other hellos under the same name are kept here (at most MAX_CANDIDATES in all, with the
// one core holds), and an answer names every one of them (hello_letter.ts, the answer tag). The
// conversation is confirmed when one of these holds:
//
//   - This side said hello first, and their hello carries the answer tag of this side's key.
//     This side's hello went only to the account that holds the name, so only someone who read it
//     could write that tag.
//   - A message from the other side opened under the pair key. The pair key needs the private
//     half of their hello's key and this side's public key, which travelled only in this side's
//     answer, to the name's owner.
//
// Until then the pages say the hello is not confirmed, and this side cannot write.

import { type Conversation, type LocalId, type Message, isLocalId, parseMessage } from "@kalux/core";

export const SEEN_COLLECTION = "letters_seen";
/** The most hellos under one name kept at once, the one core holds included. */
export const MAX_CANDIDATES = 4;
/** The most hellos kept here for one conversation (core holds one more). */
export const MAX_OTHERS = MAX_CANDIDATES - 1;
/** The most lookup ids remembered as dealt with; past this the oldest are forgotten. */
export const MAX_HANDLED = 5_000;

export type OtherHello = {
  /** The lookup id the hello letter came under, as hex. */
  readonly lid: string;
  readonly hello: Message<"hello">;
  /** Whether an answer of this side's has named it. */
  readonly answered: boolean;
};

export type ConversationSeen = { readonly confirmed: boolean; readonly others: readonly OtherHello[] };

export type Seen = {
  readonly v: 1;
  readonly conversations: Readonly<Record<string, ConversationSeen>>;
  /** Lookup ids (the first 16 bytes, as hex) of hello letters dealt with, oldest first. */
  readonly handled: readonly string[];
};

export const EMPTY_SEEN: Seen = { v: 1, conversations: {}, handled: [] };
const NOTHING: ConversationSeen = { confirmed: false, others: [] };

const LID = /^[0-9a-f]{64}$/;
const HANDLED = /^[0-9a-f]{32}$/;

/** How a lookup id is remembered as dealt with. */
export const handledKey = (lid: string): string => lid.slice(0, 32);

const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function parseOther(raw: unknown): OtherHello | null {
  if (!isRecordOf(raw) || Object.keys(raw).sort().join(",") !== "answered,hello,lid" || typeof raw.lid !== "string" || !LID.test(raw.lid)) return null;
  if (typeof raw.answered !== "boolean") return null;
  const hello = parseMessage(raw.hello);
  if (!hello.ok || hello.value.kind !== "hello") return null;
  return { lid: raw.lid, hello: hello.value as Message<"hello">, answered: raw.answered };
}

function parseConversationSeen(raw: unknown): ConversationSeen | null {
  if (!isRecordOf(raw) || Object.keys(raw).sort().join(",") !== "confirmed,others" || typeof raw.confirmed !== "boolean") return null;
  if (!Array.isArray(raw.others) || raw.others.length > MAX_OTHERS) return null;
  const others: OtherHello[] = [];
  for (let i = 0; i < raw.others.length; i++) {
    const o = Object.hasOwn(raw.others, i) ? parseOther(raw.others[i]) : null;
    if (!o) return null;
    others.push(o);
  }
  return { confirmed: raw.confirmed, others };
}

/** The collection read back from the vault, or null when it is damaged. A missing one is empty. */
export function parseSeen(raw: unknown): Seen | null {
  if (raw === undefined) return EMPTY_SEEN;
  if (!isRecordOf(raw) || Object.keys(raw).sort().join(",") !== "conversations,handled,v" || raw.v !== 1) return null;
  if (!isRecordOf(raw.conversations) || !Array.isArray(raw.handled) || raw.handled.length > MAX_HANDLED) return null;
  const conversations: Record<string, ConversationSeen> = {};
  for (const [id, value] of Object.entries(raw.conversations)) {
    const parsed = parseConversationSeen(value);
    if (!isLocalId(id) || !parsed) return null;
    conversations[id] = parsed;
  }
  const handled: string[] = [];
  for (let i = 0; i < raw.handled.length; i++) {
    const h: unknown = Object.hasOwn(raw.handled, i) ? raw.handled[i] : undefined;
    if (typeof h !== "string" || !HANDLED.test(h)) return null;
    handled.push(h);
  }
  return { v: 1, conversations, handled };
}

export const seenOf = (seen: Seen, id: LocalId): ConversationSeen => seen.conversations[id] ?? NOTHING;

export const withSeen = (seen: Seen, id: LocalId, value: ConversationSeen): Seen => ({ ...seen, conversations: { ...seen.conversations, [id]: value } });

/** The lookup ids added to those dealt with, the oldest forgotten past MAX_HANDLED. */
export function withHandled(seen: Seen, lids: readonly string[]): Seen {
  if (lids.length === 0) return seen;
  const known = new Set(seen.handled);
  const added = lids.map(handledKey).filter((k) => !known.has(k) && (known.add(k), true));
  if (added.length === 0) return seen;
  const handled = [...seen.handled, ...added];
  return { ...seen, handled: handled.slice(Math.max(0, handled.length - MAX_HANDLED)) };
}

/**
 * Whether the other side of a conversation is confirmed (see the top of this file). An
 * application's conversation: on the applicant's side it is, since it was sealed to the posting's
 * hiring key, which only the business holds. On the business's side it never is: anyone can apply
 * under any registered name, and whoever wrote the application holds the conversation's key, so a
 * message under it proves nothing about who holds the name. A check by the name's own account is
 * not built yet.
 */
export function isConfirmed(c: Conversation, seen: Seen): boolean {
  if (c.link === "application") return c.application?.role !== "business";
  if (c.link !== "hello") return true;
  if (seenOf(seen, c.id).confirmed) return true;
  return c.messages.some((m) => !m.mine && m.counter !== null);
}
