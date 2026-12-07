// What this app keeps about private opportunities, in a vault collection of its own
// ("opportunity_private"), sealed like every other (rule K-07). Each entry is one opportunity sent
// privately: its words and facts as the business wrote them, and, for each business it goes to,
// the conversation it goes in, how far it got and the id of the message that carries its words
// once that message is made. The entry is written before any hello is handed to Shield, and the
// words' message id in the same vault transaction that queues the message, before Shield is asked
// to send it. Nothing here goes on chain; the board and the opportunities program are not used.

import { type LocalId, type Name, type Opportunity, isLocalId, isMessageId, isName, validateOpportunity } from "@kalux/core";
import { fromBase64Url } from "@kalux/crypto";

export const PRIVATE_COLLECTION = "opportunity_private";
/** The most private opportunities kept. */
export const MAX_PRIVATE = 100;
/** The most businesses one private opportunity goes to. */
export const MAX_PRIVATE_TO = 10;

/**
 * Where one business's copy is:
 *   start     picked and kept; no hello handed to Shield yet, or the last try did not say
 *   hello     this account's hello is on chain; the words wait for the business to answer it
 *   sent      the words are on chain in the conversation, sealed under the pair key
 *   failed    the last send did not land (`problem` says why); "Send again" tries it again
 *   refused   it cannot go to this name (`problem` says why); nothing was sent to it
 *   given_up  the business gave it up; nothing more is sent to this name for this opportunity
 */
export type PrivateState = "start" | "hello" | "sent" | "failed" | "refused" | "given_up";

export type PrivateTo = {
  readonly name: Name;
  readonly conversationId: LocalId | null;
  readonly state: PrivateState;
  /** The id of the message that carries the words, once it is made (in the outbox, or on chain). */
  readonly words: string | null;
  readonly problem: string | null;
};

export type PrivateOpportunity = {
  /** base64url of 16 random bytes: this app's own id, never sent. */
  readonly id: string;
  readonly opportunity: Opportunity;
  readonly to: readonly PrivateTo[];
  readonly at: number;
};

export type PrivateKept = { readonly v: 1; readonly sent: readonly PrivateOpportunity[] };

export const EMPTY_PRIVATE: PrivateKept = { v: 1, sent: [] };

const STATES: readonly PrivateState[] = ["start", "hello", "sent", "failed", "refused", "given_up"];

const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysAre = (r: Record<string, unknown>, keys: string) => Object.keys(r).sort().join(",") === keys;
const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** Whether `v` is an opportunity exactly as core's check makes it (so a stored one reads back the same). */
export function isOpportunity(v: unknown): v is Opportunity {
  if (!isRecordOf(v) || !keysAre(v, "area,description,direction,fieldOfWork,kind,place,title,value")) return false;
  const value = v.value;
  if (!isRecordOf(value) || !keysAre(value, "currency,max,min,type")) return false;
  const shown = value.type !== "not-shown";
  const checked = validateOpportunity({
    title: v.title,
    area: v.area,
    description: v.description,
    fieldOfWork: v.fieldOfWork,
    kind: v.kind,
    direction: v.direction,
    place: v.place,
    valueType: value.type,
    currency: shown ? value.currency : undefined,
    valueMin: shown ? value.min : undefined,
    valueMax: shown ? value.max : undefined,
  });
  if (!checked.ok) return false;
  const o = checked.value;
  return (
    o.title === v.title &&
    o.area === v.area &&
    o.description === v.description &&
    o.value.type === value.type &&
    o.value.currency === value.currency &&
    o.value.min === value.min &&
    o.value.max === value.max
  );
}

function isTo(r: unknown): r is PrivateTo {
  if (!isRecordOf(r) || !keysAre(r, "conversationId,name,problem,state,words")) return false;
  return (
    isName(r.name) &&
    (r.conversationId === null || isLocalId(r.conversationId)) &&
    STATES.includes(r.state as PrivateState) &&
    (r.words === null || isMessageId(r.words)) &&
    (r.problem === null || (typeof r.problem === "string" && r.problem.length > 0 && r.problem.length <= 40))
  );
}

function isPrivate(r: unknown): r is PrivateOpportunity {
  if (!isRecordOf(r) || !keysAre(r, "at,id,opportunity,to")) return false;
  const id = fromBase64Url(r.id);
  if (id === null || id.length !== 16 || !isOpportunity(r.opportunity) || !isWhole(r.at)) return false;
  if (!Array.isArray(r.to) || r.to.length < 1 || r.to.length > MAX_PRIVATE_TO || !r.to.every(isTo)) return false;
  return new Set(r.to.map((t) => t.name)).size === r.to.length;
}

/** The collection as read from the vault: EMPTY_PRIVATE when there is none, null when it is damaged. */
export function parsePrivate(raw: unknown): PrivateKept | null {
  if (raw === undefined) return EMPTY_PRIVATE;
  if (!isRecordOf(raw) || !keysAre(raw, "sent,v") || raw.v !== 1) return null;
  const sent = raw.sent;
  if (!Array.isArray(sent) || sent.length > MAX_PRIVATE || !sent.every(isPrivate)) return null;
  if (new Set(sent.map((p) => p.id)).size !== sent.length) return null;
  return { v: 1, sent };
}

export const withPrivate = (k: PrivateKept, p: PrivateOpportunity): PrivateKept => ({ v: 1, sent: [...k.sent.filter((x) => x.id !== p.id), p] });
