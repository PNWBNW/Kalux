// The marker's evidence records (business-mark.md, section 3, "The evidence and where it lives"):
// each check a marker records before it signs a mark, kept in the marker's own vault (the
// collection "mark_evidence", sealed like every other collection, rule K-07), never on a server and
// never on chain. On chain the mark carries only the salted commitment (core's
// `evidenceCommitment`): the first 31 bytes of SHA3-256 over the tag KALUX::MARK_EVIDENCE::v1, a
// 32-byte random salt and the record's canonical bytes.
//
// A record may hold personal data (a contact's name, a sole trader's register entry), so it stays
// private (K-01). It is kept before Shield is asked: once the mark may land, the record behind its
// commitment exists on this device. It goes again only when Shield surely did not send the mark,
// or when the marker removes it once no standing mark rests on it (D19: kept while the mark stands
// and one year after).
//
// Every entry read back is checked again in full: the record by core's `checkMarkEvidence`, the
// salt's length, the days, and the commitment computed again from the salt and the record. An entry
// that does not hold together makes the whole collection read as damaged, and nothing is written
// over it.

import { MARK_MAX_DAYS } from "@kalux/chain";
import { EVIDENCE_SALT_BYTES, type MarkEvidence, checkMarkEvidence, evidenceCommitment } from "@kalux/core";
import { fromBase64Url, toBase64Url } from "@kalux/crypto";
import type { VaultSession } from "@kalux/vault";

/** The vault collection that keeps the records. */
export const EVIDENCE_COLLECTION = "mark_evidence";
/** The most records kept at once. */
export const MAX_EVIDENCE = 100;

/** One record as kept: the record, its salt, its commitment, the days the mark was asked for, and when it was kept. */
export type KeptEvidence = {
  readonly record: MarkEvidence;
  readonly salt: Uint8Array;
  readonly commitment: bigint;
  readonly days: number;
  /** When it was kept, by this device's clock (milliseconds). */
  readonly at: number;
};

type StoredEntry = { readonly record: MarkEvidence; readonly salt: string; readonly commitment: string; readonly days: number; readonly at: number };
type Stored = { readonly v: 1; readonly entries: readonly StoredEntry[] };

const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysAre = (r: Record<string, unknown>, keys: string) => Object.keys(r).sort().join(",") === keys;
const whole = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const decimal = (v: unknown): v is string => typeof v === "string" && /^[1-9][0-9]{0,77}$/.test(v);

function entryOf(v: unknown): KeptEvidence | null {
  if (!isRecordOf(v) || !keysAre(v, "at,commitment,days,record,salt")) return null;
  const record = checkMarkEvidence(v.record);
  if (!record.ok) return null;
  const salt = fromBase64Url(v.salt);
  if (salt === null || salt.length !== EVIDENCE_SALT_BYTES) return null;
  if (!decimal(v.commitment) || !whole(v.days, 1, MARK_MAX_DAYS) || !whole(v.at, 0, Number.MAX_SAFE_INTEGER)) return null;
  const again = evidenceCommitment(salt, record.value);
  if (!again.ok || again.value !== BigInt(v.commitment)) return null;
  return { record: record.value, salt, commitment: again.value, days: v.days, at: v.at };
}

const toStored = (e: KeptEvidence): StoredEntry => ({ record: e.record, salt: toBase64Url(e.salt), commitment: String(e.commitment), days: e.days, at: e.at });

/** The records as read from the vault, oldest first: [] when there are none, null when the collection is damaged. */
export function parseEvidence(raw: unknown): KeptEvidence[] | null {
  if (raw === undefined) return [];
  if (!isRecordOf(raw) || !keysAre(raw, "entries,v") || raw.v !== 1 || !Array.isArray(raw.entries) || raw.entries.length > MAX_EVIDENCE) return null;
  const out: KeptEvidence[] = [];
  for (const v of raw.entries as unknown[]) {
    const e = entryOf(v);
    if (e === null) return null;
    if (out.some((o) => o.commitment === e.commitment)) return null;
    out.push(e);
  }
  return out;
}

/**
 * A new entry for a record: a fresh 32-byte salt from `random` and the commitment over it. Null when
 * core refuses the record or the salt (the page never gets here with one it refuses).
 */
export function newEvidence(record: MarkEvidence, days: number, at: number, random: (n: number) => Uint8Array): KeptEvidence | null {
  const salt = random(EVIDENCE_SALT_BYTES);
  const commitment = evidenceCommitment(salt, record);
  if (!commitment.ok || !whole(days, 1, MARK_MAX_DAYS)) return null;
  const checked = checkMarkEvidence(record);
  if (!checked.ok) return null;
  return { record: checked.value, salt: Uint8Array.from(salt), commitment: commitment.value, days, at };
}

type Session = Pick<VaultSession, "transaction">;

/** The kept records, newest first; null when the collection is damaged. */
export async function loadEvidence(session: Session): Promise<KeptEvidence[] | null> {
  const kept = parseEvidence(await session.transaction((tx) => tx.read(EVIDENCE_COLLECTION)));
  return kept === null ? null : [...kept].sort((a, b) => b.at - a.at);
}

export type KeepEvidenceResult = { readonly ok: true } | { readonly ok: false; readonly reason: "damaged" | "too_many" | "not_kept" };

/** Keeps a record, in one vault transaction. Refused when the collection is damaged (nothing is written over it) or full. */
export async function keepEvidence(session: Session, entry: KeptEvidence): Promise<KeepEvidenceResult> {
  try {
    return await session.transaction(async (tx) => {
      const now = parseEvidence(await tx.read(EVIDENCE_COLLECTION));
      if (now === null) return { ok: false as const, reason: "damaged" as const };
      if (now.length >= MAX_EVIDENCE) return { ok: false as const, reason: "too_many" as const };
      const next: Stored = { v: 1, entries: [...now.map(toStored), toStored(entry)] };
      if (parseEvidence(JSON.parse(JSON.stringify(next))) === null) return { ok: false as const, reason: "not_kept" as const };
      tx.write(EVIDENCE_COLLECTION, next);
      return { ok: true as const };
    });
  } catch {
    return { ok: false, reason: "not_kept" };
  }
}

/** Removes the record with this commitment. False when there was none, or the collection is damaged. */
export async function removeEvidence(session: Session, commitment: bigint): Promise<boolean> {
  return session.transaction(async (tx) => {
    const now = parseEvidence(await tx.read(EVIDENCE_COLLECTION));
    if (now === null || !now.some((e) => e.commitment === commitment)) return false;
    tx.write(EVIDENCE_COLLECTION, { v: 1, entries: now.filter((e) => e.commitment !== commitment).map(toStored) } satisfies Stored);
    return true;
  });
}
