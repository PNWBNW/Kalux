// An accept that may still land (business-mark.md, slice M5). `accept_mark` names no last block, so
// once Shield has been asked, the transaction can reach a block at any later time, even after the
// page said the network had not answered. Before Shield is asked, the mark the page showed is kept
// in the account's vault ("mark_accepts", sealed like every other collection, rule K-07), so a lock
// and reopen, or another tab, still knows. While it is kept and the chain still reads that same mark
// as waiting, the page does not offer Accept again for MARK_ACCEPT_WAIT_MS after Shield was asked:
// a second accept would be refused by the program if the first lands, and its public fee would
// still be paid. After that wait Accept is offered again, with words saying the earlier one may
// still land (the chain can never say it will not). The entry goes when a read shows the mark
// accepted, changed, ended, expired or gone, or when Shield did not send the accept.

import { type ChainMark, acceptMarkInputs, isAddress } from "@kalux/chain";
import { type Name, isName } from "@kalux/core";
import type { VaultSession } from "@kalux/vault";
import type { OwnMark } from "./accept";

/** The vault collection that keeps the accept that may still land. */
export const ACCEPTS_COLLECTION = "mark_accepts";

/** How long after Shield was asked the page holds Accept back (this app's choice, as for postings). */
export const MARK_ACCEPT_WAIT_MS = 15 * 60_000;

/** The accept kept while it may still land: the name, the mark the page showed, and when Shield was asked. */
export type PendingAccept = { readonly name: Name; readonly mark: ChainMark; readonly at: number };

type Stored = {
  readonly v: 1;
  readonly name: string;
  readonly holder: string;
  readonly by: string;
  readonly checks: number;
  readonly domainLength: number;
  readonly domainFields: readonly string[];
  readonly evidence: string;
  readonly markedAt: number;
  readonly expiresAt: number;
  readonly at: number;
};

const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const KEYS = "at,by,checks,domainFields,domainLength,evidence,expiresAt,holder,markedAt,name,v";
const whole = (v: unknown, max: number): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= max;
const decimal = (v: unknown): v is string => typeof v === "string" && /^(0|[1-9][0-9]{0,77})$/.test(v);

function toStored(p: PendingAccept): Stored {
  const m = p.mark;
  return {
    v: 1,
    name: p.name,
    holder: m.holder,
    by: m.by,
    checks: m.checks,
    domainLength: m.domainLength,
    domainFields: m.domainFields.map(String),
    evidence: String(m.evidence),
    markedAt: m.markedAt,
    expiresAt: m.expiresAt,
    at: p.at,
  };
}

/**
 * The kept accept as read from the vault: null when there is none, "damaged" when what is there is
 * not one this app wrote (a waiting mark it could have sent, for a name, with its time).
 */
export function parsePending(raw: unknown): PendingAccept | null | "damaged" {
  if (raw === undefined || raw === null) return null;
  if (!isRecordOf(raw) || Object.keys(raw).sort().join(",") !== KEYS || raw.v !== 1) return "damaged";
  const r = raw;
  if (!isName(r.name) || typeof r.holder !== "string" || !isAddress(r.holder) || typeof r.by !== "string" || !isAddress(r.by)) return "damaged";
  if (!whole(r.checks, 255) || !whole(r.domainLength, 0xffff) || !whole(r.markedAt, 0xffff_ffff) || !whole(r.expiresAt, 0xffff_ffff) || !whole(r.at, Number.MAX_SAFE_INTEGER)) return "damaged";
  if (!Array.isArray(r.domainFields) || !r.domainFields.every(decimal) || !decimal(r.evidence)) return "damaged";
  const mark: ChainMark = {
    holder: r.holder,
    by: r.by,
    checks: r.checks,
    domainLength: r.domainLength,
    domainFields: r.domainFields.map((f) => BigInt(f)),
    evidence: BigInt(r.evidence),
    markedAt: r.markedAt,
    expiresAt: r.expiresAt,
    acceptedAt: 0,
    endedAt: 0,
    endedBy: null,
  };
  // Only a mark chain's builder would send an accept for was ever kept.
  if (!acceptMarkInputs(mark).ok) return "damaged";
  return { name: r.name, mark, at: r.at };
}

type Session = Pick<VaultSession, "transaction">;

/** The accept that may still land, null when there is none, "damaged" when the entry does not read. */
export async function loadPending(session: Session): Promise<PendingAccept | null | "damaged"> {
  return parsePending(await session.transaction((tx) => tx.read(ACCEPTS_COLLECTION)));
}

/** Keeps the accept about to be handed to Shield, in place of any earlier one. False when it was not kept. */
export async function keepPending(session: Session, pending: PendingAccept): Promise<boolean> {
  const stored = toStored(pending);
  if (parsePending(stored) === "damaged") return false;
  try {
    await session.transaction((tx) => tx.write(ACCEPTS_COLLECTION, stored));
    return true;
  } catch {
    return false;
  }
}

/**
 * Forgets the kept accept: it landed, or it surely did not and cannot. With `only`, forgets it only
 * while the entry is still that one (another tab may have kept a newer accept since it was read).
 */
export async function clearPending(session: Session, only?: PendingAccept): Promise<void> {
  await session.transaction(async (tx) => {
    const raw = await tx.read(ACCEPTS_COLLECTION);
    if (raw === undefined) return;
    if (only !== undefined) {
      const now = parsePending(raw);
      if (now === null || now === "damaged" || now.at !== only.at || now.name !== only.name || !sameWaiting(now.mark, only.mark)) return;
    }
    tx.remove(ACCEPTS_COLLECTION);
  });
}

/** Whether two marks are the same waiting mark: every member but the accept height, which only an accept sets. */
export function sameWaiting(a: ChainMark, b: ChainMark): boolean {
  return (
    a.holder === b.holder &&
    a.by === b.by &&
    a.checks === b.checks &&
    a.domainLength === b.domainLength &&
    a.domainFields.length === b.domainFields.length &&
    a.domainFields.every((f, i) => f === b.domainFields[i]) &&
    a.evidence === b.evidence &&
    a.markedAt === b.markedAt &&
    a.expiresAt === b.expiresAt &&
    a.endedAt === b.endedAt &&
    a.endedBy === b.endedBy
  );
}

/**
 * Where a kept accept stands against the mark as just read:
 *   - "none": nothing is kept (or the entry was cleared now: the mark read is not that one waiting);
 *   - "holding": the same mark still waits and Shield was asked less than MARK_ACCEPT_WAIT_MS ago;
 *     Accept is not offered;
 *   - "may_land": the same mark still waits and the wait is over; Accept is offered again, and
 *     the earlier accept may still land;
 *   - "damaged": the entry does not read, so the page cannot know whether an accept may still land;
 *     it says so as for "may_land", and a new accept writes over the entry.
 * A read that failed, or a build that cannot read marks, clears nothing.
 */
export type PendingStanding = { readonly kind: "none" } | { readonly kind: "holding" | "may_land"; readonly at: number } | { readonly kind: "damaged" };

export async function settlePending(session: Session, name: string | null, own: OwnMark, now: number): Promise<PendingStanding> {
  const pending = await loadPending(session);
  if (pending === null) return { kind: "none" };
  if (pending === "damaged") return { kind: "damaged" };
  const timed = (): PendingStanding => ({ kind: now - pending.at < MARK_ACCEPT_WAIT_MS ? "holding" : "may_land", at: pending.at });
  // Nothing was learned from the chain: keep it as it is.
  if (own.kind === "failed" || own.kind === "not_live") return timed();
  if (own.kind === "waiting" && pending.name === name && sameWaiting(pending.mark, own.mark)) return timed();
  // Accepted, changed, ended, expired, gone, or no longer this account's: it can no longer land as sent.
  await clearPending(session, pending);
  return { kind: "none" };
}
