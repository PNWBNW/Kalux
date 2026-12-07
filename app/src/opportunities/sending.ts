// What this app keeps about a business's opportunities beside core's collections, in a vault
// collection of its own ("opportunity_sends"), sealed like every other: each post, edit or close
// handed to Shield and not yet seen on chain. One entry per opportunity at a time.
//
// The entry holds what is needed to send the same call again: the opportunity as the form gave it,
// the days and which of the opportunity's kept response keys the call carries (`keyIndex`), or
// nothing of these for a close. The response key itself is never kept here: its private halves (the
// P-256 pair and the ML-KEM-768 seed) go in core's `keys` collection under the opportunity id
// (`opportunity` and `kemOpportunity`, every key the opportunity ever had, oldest first), and the
// opportunity's line in core's `opportunities` collection, before anything is sent.
//
// Unlike a job posting, every opportunities call names the last block it may land in
// (`valid_until`): a post, an edit and a close alike. So `landBy` is kept for each of them.

import { isTransactionId } from "@kalux/chain";
import { MAX_RESPONSE_KEYS, type Name, type Opportunity, type OpportunityId, isName, isOpportunityId, validateOpportunity } from "@kalux/core";
import type { OutboxProblem } from "../messages/outbox";
import { type LastTry, MAX_TX_IDS } from "../post/sending";

export { MAX_TX_IDS, type LastTry };

export const SENDS_COLLECTION = "opportunity_sends";
/** The most entries waiting at once. A business has at most 10 opportunities open by default. */
export const MAX_SENDS = 50;

export type SendAction = "post" | "update" | "close";

/**
 * Where an entry is. "waiting": kept, not yet handed to Shield, or handed and the page was closed.
 * "given_up": a post the business gave up that may still land; nothing sends it again, and its key
 * and line stay until the chain shows it landed or never landed (`clearGivenUp`).
 */
export type SendStatus = "waiting" | "asking" | "failed" | "given_up";

export type SendEntry = {
  readonly opportunityId: OpportunityId;
  readonly action: SendAction;
  /** The business name the opportunity goes under (a post's input; kept for the others to show). */
  readonly business: Name;
  /** The opportunity as it will read on the board; null for a close. */
  readonly opportunity: Opportunity | null;
  /** How many days it stays open from the block it lands in; null for a close. */
  readonly days: number | null;
  /**
   * Which of the opportunity's kept response keys the call carries (0 for the one it was posted
   * with); null for a close. Every try sends that same key.
   */
  readonly keyIndex: number | null;
  readonly status: SendStatus;
  readonly problem: OutboxProblem | null;
  /** The refusal, in this app's words, when the problem is "refused". */
  readonly detail: string | null;
  /** Set once an attempt may have reached the chain, and never cleared. */
  readonly mayHaveLanded: boolean;
  /** The last try that may still be on its way to a block; Try again does not sign while it may. */
  readonly lastTry: LastTry | null;
  /** For an edit: the opportunity's `updated_at` as the chain showed it when the edit was kept. Null for a post or a close. */
  readonly baseUpdatedAt: number | null;
  /** The highest `valid_until` of every try handed to Shield: the last block any of them may land in. Null when none was handed. */
  readonly landBy: number | null;
  /** For a post: the transaction id of every try Shield gave one for, oldest first. Always empty for an edit or a close. */
  readonly txIds: readonly string[];
  /** When it was kept, by this device's clock. */
  readonly at: number;
};

export type Sends = { readonly v: 1; readonly entries: readonly SendEntry[] };

export const EMPTY_SENDS: Sends = { v: 1, entries: [] };

const ACTIONS: readonly SendAction[] = ["post", "update", "close"];
const STATUSES: readonly SendStatus[] = ["waiting", "asking", "failed", "given_up"];
const KEYS = "action,at,baseUpdatedAt,business,days,detail,keyIndex,landBy,lastTry,mayHaveLanded,opportunity,opportunityId,problem,status,txIds";
const MAX_HEIGHT = 0xffff_ffff;
const PROBLEMS: readonly OutboxProblem[] = ["declined", "not_allowed", "refused", "rejected", "wallet_failed", "uncertain"];
const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysAre = (r: Record<string, unknown>, keys: string) => Object.keys(r).sort().join(",") === keys;
const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const DETAIL = /^[a-z_]{1,40}$/;

/** An opportunity in the plain shape kept in the vault. */
export const opportunityOut = (o: Opportunity): Opportunity => ({
  title: o.title,
  area: o.area,
  description: o.description,
  fieldOfWork: o.fieldOfWork,
  kind: o.kind,
  direction: o.direction,
  place: o.place,
  value: { type: o.value.type, currency: o.value.currency, min: o.value.min, max: o.value.max },
});

/** An opportunity as kept, read back through core's check, so only one the form takes is ever sent again. */
export function opportunityBack(raw: unknown): Opportunity | null {
  if (!isRecordOf(raw) || !keysAre(raw, "area,description,direction,fieldOfWork,kind,place,title,value")) return null;
  const value = raw.value;
  if (!isRecordOf(value) || !keysAre(value, "currency,max,min,type")) return null;
  const notShown = value.type === "not-shown";
  const checked = validateOpportunity({
    ...raw,
    valueType: value.type,
    currency: notShown ? undefined : value.currency,
    valueMin: notShown ? undefined : value.min,
    valueMax: notShown ? undefined : value.max,
  });
  if (!checked.ok) return null;
  const o = checked.value;
  // The kept form must be exactly the cleaned one: nothing the check would have changed.
  if (o.title !== raw.title || o.area !== raw.area || o.description !== raw.description || o.value.currency !== value.currency || o.value.min !== value.min || o.value.max !== value.max) return null;
  return o;
}

function parseLastTry(raw: unknown): LastTry | null | undefined {
  if (raw === null) return null;
  if (!isRecordOf(raw) || !keysAre(raw, "at,transactionId") || !isWhole(raw.at)) return undefined;
  if (!(raw.transactionId === null || isTransactionId(raw.transactionId))) return undefined;
  return { at: raw.at, transactionId: raw.transactionId };
}

function parseTxIds(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_TX_IDS) return null;
  const ids: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const id: unknown = raw[i];
    if (!Object.hasOwn(raw, i) || !isTransactionId(id) || ids.includes(id)) return null;
    ids.push(id);
  }
  return ids;
}

function parseEntry(raw: unknown): SendEntry | null {
  if (!isRecordOf(raw) || !keysAre(raw, KEYS)) return null;
  if (!isOpportunityId(raw.opportunityId) || !ACTIONS.includes(raw.action as SendAction) || !isName(raw.business)) return null;
  const action = raw.action as SendAction;
  let opportunity: Opportunity | null = null;
  if (action === "close") {
    if (raw.opportunity !== null || raw.days !== null || raw.keyIndex !== null) return null;
  } else {
    opportunity = opportunityBack(raw.opportunity);
    if (opportunity === null || !isWhole(raw.days) || raw.days < 1 || raw.days > 30) return null;
    if (!isWhole(raw.keyIndex) || raw.keyIndex >= MAX_RESPONSE_KEYS) return null;
    // A post carries the key it is made with, the first.
    if (action === "post" && raw.keyIndex !== 0) return null;
  }
  if (!STATUSES.includes(raw.status as SendStatus) || !(raw.problem === null || PROBLEMS.includes(raw.problem as OutboxProblem))) return null;
  if (!(raw.detail === null || (typeof raw.detail === "string" && DETAIL.test(raw.detail)))) return null;
  if (typeof raw.mayHaveLanded !== "boolean" || !isWhole(raw.at)) return null;
  if (action === "update" ? !isWhole(raw.baseUpdatedAt) : raw.baseUpdatedAt !== null) return null;
  const lastTry = parseLastTry(raw.lastTry);
  if (lastTry === undefined) return null;
  const txIds = parseTxIds(raw.txIds);
  if (txIds === null || (action !== "post" && txIds.length > 0)) return null;
  if (!(raw.landBy === null || (isWhole(raw.landBy) && raw.landBy <= MAX_HEIGHT))) return null;
  if (raw.status === "given_up" && action !== "post") return null;
  return {
    opportunityId: raw.opportunityId,
    action,
    business: raw.business,
    opportunity,
    days: action === "close" ? null : (raw.days as number),
    keyIndex: action === "close" ? null : (raw.keyIndex as number),
    status: raw.status as SendStatus,
    problem: raw.problem as OutboxProblem | null,
    detail: raw.detail as string | null,
    mayHaveLanded: raw.mayHaveLanded,
    lastTry,
    baseUpdatedAt: action === "update" ? (raw.baseUpdatedAt as number) : null,
    landBy: raw.landBy as number | null,
    txIds,
    at: raw.at,
  };
}

/** The collection read back from the vault, or null when it is damaged. A missing one is empty. */
export function parseSends(raw: unknown): Sends | null {
  if (raw === undefined) return EMPTY_SENDS;
  if (!isRecordOf(raw) || !keysAre(raw, "entries,v") || raw.v !== 1 || !Array.isArray(raw.entries) || raw.entries.length > MAX_SENDS) return null;
  const entries: SendEntry[] = [];
  for (let i = 0; i < raw.entries.length; i++) {
    if (!Object.hasOwn(raw.entries, i)) return null;
    const e = parseEntry(raw.entries[i]);
    if (!e || entries.some((x) => x.opportunityId === e.opportunityId)) return null;
    entries.push(e);
  }
  return { v: 1, entries };
}

export const sendFor = (sends: Sends, id: OpportunityId): SendEntry | undefined => sends.entries.find((e) => e.opportunityId === id);

export const withSend = (sends: Sends, entry: SendEntry): Sends => ({ v: 1, entries: [...sends.entries.filter((e) => e.opportunityId !== entry.opportunityId), entry] });

export const withoutSend = (sends: Sends, id: OpportunityId): Sends => ({ v: 1, entries: sends.entries.filter((e) => e.opportunityId !== id) });

/** Posts that may still land and so count toward the cap of open opportunities: every post entry except one that surely failed. */
export const postsOnTheirWay = (sends: Sends, except?: OpportunityId): number =>
  sends.entries.filter((e) => e.action === "post" && e.opportunityId !== except && (e.status !== "failed" || e.mayHaveLanded)).length;
