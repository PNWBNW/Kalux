// What this app keeps about a listing on its way to the chain, in a vault collection of its own
// ("listing_sends"), sealed like every other (rule K-07). A listing is public and the chain is its
// record once it lands; this entry exists only between "Publish" and the chain showing it.
//
// It holds what is needed to send the very same `publish` again: the listing id, the business
// name, whether it is taking clients and the packed body, exactly as handed to Shield. It is written
// before Shield is asked, so Try again (in this tab, after a reload, after a lock and reopen, or in
// another tab) sends that same id and never a second listing under a new one. Once one copy is in a
// block, the program refuses any other copy of that id ("the caller already used the id").
//
// One entry at a time: a new publish is refused while the kept one may still land.

import { LISTING_BODY_BYTES, isAddress, isListingId, isTransactionId } from "@kalux/chain";
import { type Name, isName } from "@kalux/core";
import { fromBase64Url } from "@kalux/crypto";
import type { OutboxProblem } from "../messages/outbox";
import type { LastTry } from "../post/sending";

export const LISTING_SENDS_COLLECTION = "listing_sends";

/**
 * Where the entry is. "asking": handed to Shield, or about to be, and no answer recorded yet (a page
 * that went away while Shield was asked leaves it so). "failed": the last try ended without the
 * listing on chain; `problem` says how, and `mayHaveLanded` whether it may still land.
 */
export type ListingSendStatus = "asking" | "failed";

export type ListingSend = {
  /** The listing id, in decimal. */
  readonly id: string;
  /** The Shield account that publishes it: the listing's key is (poster, id). */
  readonly poster: string;
  readonly business: Name;
  readonly takingClients: boolean;
  /** base64url of the packed body, as handed to Shield. */
  readonly body: string;
  readonly status: ListingSendStatus;
  readonly problem: OutboxProblem | null;
  /** The wallet's or the write path's word for how the last try ended, when it gave one. */
  readonly detail: string | null;
  /** Set once a try may have reached the chain, and never cleared. */
  readonly mayHaveLanded: boolean;
  /**
   * The latest try that ended with no final answer: when that end was recorded, and the transaction
   * id Shield gave for it, when it gave one. Kept through later tries that surely sent nothing or
   * surely ended, and replaced by a later try with no final answer. Try again looks it up, and sends
   * nothing again while it may still be on its way (publish.ts, `still_pending`).
   */
  readonly lastTry: LastTry | null;
  /** When it was kept, by this device's clock. */
  readonly at: number;
};

export type ListingSends = { readonly v: 1; readonly entry: ListingSend | null };

export const EMPTY_LISTING_SENDS: ListingSends = { v: 1, entry: null };

const STATUSES: readonly ListingSendStatus[] = ["asking", "failed"];
const PROBLEMS: readonly OutboxProblem[] = ["declined", "not_allowed", "refused", "rejected", "wallet_failed", "uncertain"];
const KEYS = "at,body,business,detail,id,lastTry,mayHaveLanded,poster,problem,status,takingClients";
/** An entry kept before `lastTry` existed reads with none. */
const KEYS_BEFORE_LAST_TRY = "at,body,business,detail,id,mayHaveLanded,poster,problem,status,takingClients";
const DECIMAL = /^[1-9][0-9]{0,79}$/;
const DETAIL = /^[a-z_]{1,40}$/;
const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysAre = (r: Record<string, unknown>, keys: string) => Object.keys(r).sort().join(",") === keys;
const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isLastTry = (v: unknown): v is LastTry => isRecordOf(v) && keysAre(v, "at,transactionId") && isWhole(v.at) && (v.transactionId === null || isTransactionId(v.transactionId));

/** The id of a kept entry, or null when it is not a listing id. */
export function keptListingId(text: string): bigint | null {
  if (!DECIMAL.test(text)) return null;
  const id = BigInt(text);
  return isListingId(id) ? id : null;
}

/** The kept body's bytes, or null when they are not a body the program takes. */
export function keptBody(text: string): Uint8Array | null {
  const bytes = fromBase64Url(text);
  return bytes !== null && bytes.length >= 1 && bytes.length <= LISTING_BODY_BYTES ? bytes : null;
}

function parseEntry(raw: unknown): ListingSend | null {
  if (!isRecordOf(raw) || !(keysAre(raw, KEYS) || keysAre(raw, KEYS_BEFORE_LAST_TRY))) return null;
  const lastTry = raw.lastTry === undefined ? null : raw.lastTry;
  if (!(lastTry === null || isLastTry(lastTry))) return null;
  if (typeof raw.id !== "string" || keptListingId(raw.id) === null) return null;
  if (!isAddress(raw.poster) || !isName(raw.business) || typeof raw.takingClients !== "boolean") return null;
  if (typeof raw.body !== "string" || keptBody(raw.body) === null) return null;
  if (!STATUSES.includes(raw.status as ListingSendStatus)) return null;
  if (!(raw.problem === null || PROBLEMS.includes(raw.problem as OutboxProblem))) return null;
  if (!(raw.detail === null || (typeof raw.detail === "string" && DETAIL.test(raw.detail)))) return null;
  if (typeof raw.mayHaveLanded !== "boolean" || !isWhole(raw.at)) return null;
  // An entry still asking has no outcome yet.
  if (raw.status === "asking" && raw.problem !== null) return null;
  return {
    id: raw.id,
    poster: raw.poster,
    business: raw.business,
    takingClients: raw.takingClients,
    body: raw.body,
    status: raw.status as ListingSendStatus,
    problem: raw.problem as OutboxProblem | null,
    detail: raw.detail as string | null,
    mayHaveLanded: raw.mayHaveLanded,
    lastTry: lastTry === null ? null : { at: lastTry.at, transactionId: lastTry.transactionId },
    at: raw.at,
  };
}

/** The collection read back from the vault: empty when there is none, null when it is damaged. */
export function parseListingSends(raw: unknown): ListingSends | null {
  if (raw === undefined) return EMPTY_LISTING_SENDS;
  if (!isRecordOf(raw) || !keysAre(raw, "entry,v") || raw.v !== 1) return null;
  if (raw.entry === null) return EMPTY_LISTING_SENDS;
  const entry = parseEntry(raw.entry);
  return entry === null ? null : { v: 1, entry };
}

/**
 * Whether the entry may be on chain, or may still get there. "asking" counts: Shield was asked, and
 * a page that went away before it answered leaves the entry so.
 */
export const mayStillLand = (e: Pick<ListingSend, "status" | "mayHaveLanded">): boolean => e.status === "asking" || e.mayHaveLanded;
