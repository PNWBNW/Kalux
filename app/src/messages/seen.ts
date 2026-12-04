// What this app keeps about hellos beside core's conversations, in a vault collection of its own
// ("letters_seen"), sealed like every other:
//
//   - For a conversation whose other side said hello first: their hybrid offer, until this side
//     answers it. Core keeps their hello message, which holds only the P-256 part.
//   - For a conversation this side answered: the answer it sent, so an answer sent again (after one
//     that did not land was given up) is the same answer, under the same pair key.
//   - The lookup ids of hello letters already dealt with, so a read does not decode them again.
//
// Both halves are public in kind (crypto's hybrid.ts); the secrets they go with (this side's P-256
// scalar, its ML-KEM seed, the pair key) are in the keys collection. Once the two are connected
// neither half is needed, and both are dropped.
//
// Version 1 of this collection kept other hellos under the same name, waiting to be told apart,
// because a hello then did not say who sent it. A signed hello does (incoming.ts), so version 2
// keeps none: a version 1 collection is read for its dealt-with ids only.

import { type LocalId, MAX_CONVERSATIONS, isLocalId } from "@kalux/core";
import { HYBRID_ANSWER_BYTES, HYBRID_OFFER_BYTES, fromBase64Url } from "@kalux/crypto";

export const SEEN_COLLECTION = "letters_seen";
/** The most lookup ids remembered as dealt with; past this the oldest are forgotten. */
export const MAX_HANDLED = 5_000;
/** The most halves kept at once, of each kind: one per conversation at most. */
export const MAX_HALVES = MAX_CONVERSATIONS;

export type Seen = {
  readonly v: 2;
  /** Their offers waiting for this side's answer, base64url, by conversation id. */
  readonly offers: Readonly<Record<string, string>>;
  /** This side's answers, base64url, by conversation id, until the two are connected. */
  readonly answers: Readonly<Record<string, string>>;
  /** Lookup ids (the first 16 bytes, as hex) of hello letters dealt with, oldest first. */
  readonly handled: readonly string[];
};

export const EMPTY_SEEN: Seen = { v: 2, offers: {}, answers: {}, handled: [] };

const HANDLED = /^[0-9a-f]{32}$/;

/** How a lookup id is remembered as dealt with. */
export const handledKey = (lid: string): string => lid.slice(0, 32);

const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function halves(raw: unknown, length: number): Record<string, string> | null {
  if (!isRecordOf(raw)) return null;
  const entries = Object.entries(raw);
  if (entries.length > MAX_HALVES) return null;
  const out: Record<string, string> = {};
  for (const [id, value] of entries) {
    if (!isLocalId(id) || typeof value !== "string" || fromBase64Url(value)?.length !== length) return null;
    out[id] = value;
  }
  return out;
}

function parseHandled(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_HANDLED) return null;
  const handled: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const h: unknown = Object.hasOwn(raw, i) ? raw[i] : undefined;
    if (typeof h !== "string" || !HANDLED.test(h)) return null;
    handled.push(h);
  }
  return handled;
}

/** The collection read back from the vault, or null when it is damaged. A missing one is empty. */
export function parseSeen(raw: unknown): Seen | null {
  if (raw === undefined) return EMPTY_SEEN;
  if (!isRecordOf(raw)) return null;
  const keys = Object.keys(raw).sort().join(",");
  if (raw.v === 1 && keys === "conversations,handled,v") {
    const handled = parseHandled(raw.handled);
    return handled ? { ...EMPTY_SEEN, handled } : null;
  }
  if (raw.v !== 2 || keys !== "answers,handled,offers,v") return null;
  const offers = halves(raw.offers, HYBRID_OFFER_BYTES);
  const answers = halves(raw.answers, HYBRID_ANSWER_BYTES);
  const handled = parseHandled(raw.handled);
  if (!offers || !answers || !handled) return null;
  return { v: 2, offers, answers, handled };
}

const without = (m: Readonly<Record<string, string>>, id: string): Record<string, string> => {
  const out = { ...m };
  delete out[id];
  return out;
};

export const offerOf = (seen: Seen, id: LocalId): Uint8Array | null => (Object.hasOwn(seen.offers, id) ? fromBase64Url(seen.offers[id]) : null);
export const answerOf = (seen: Seen, id: LocalId): Uint8Array | null => (Object.hasOwn(seen.answers, id) ? fromBase64Url(seen.answers[id]) : null);

export const withOffer = (seen: Seen, id: LocalId, offer: string): Seen => ({ ...seen, offers: { ...seen.offers, [id]: offer } });
export const withAnswer = (seen: Seen, id: LocalId, answer: string): Seen => ({ ...seen, answers: { ...seen.answers, [id]: answer } });

/** Both halves of a conversation dropped: it is connected, declined, or rebuilt. */
export function withoutHalves(seen: Seen, id: LocalId): Seen {
  if (!Object.hasOwn(seen.offers, id) && !Object.hasOwn(seen.answers, id)) return seen;
  return { ...seen, offers: without(seen.offers, id), answers: without(seen.answers, id) };
}

/** The lookup ids added to those dealt with, the oldest forgotten past MAX_HANDLED. */
export function withHandled(seen: Seen, lids: readonly string[]): Seen {
  if (lids.length === 0) return seen;
  const known = new Set(seen.handled);
  const added = lids.map(handledKey).filter((k) => !known.has(k) && (known.add(k), true));
  if (added.length === 0) return seen;
  const handled = [...seen.handled, ...added];
  return { ...seen, handled: handled.slice(Math.max(0, handled.length - MAX_HANDLED)) };
}
