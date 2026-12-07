// The reader's check of a credential someone showed (work-history.md, section 4.4), in two steps:
// core's `checkCredentialPresentation` (pure: the format, the places, the root, the holder), then
// the chain reads this file makes, then core's `judgeCredential` and `credentialWords`.
//
// Before anything is read, chain's `isAddress` (which checks the address's checksum, where core
// checks only its shape) runs on the presentation's issuer and on its bound subject: an address
// that fails it is refused here, and nothing is read for it.
//
// The reads, all public mappings: kalux_credentials_v1's `credentials[{ issuer, id }]` (chain's
// `readCredential`), and kalux_names_v1's `owner_of`, `released`, `reserved` and `reserved_for`
// for the key of the name the presentation gives, and `account_kind` of the bound subject. One
// read that fails refuses nothing and reports nothing: the page says the network could not be
// read, and the reader may try again. No part of a report is made from a guess.
//
// Nothing is written, sent or kept: the check runs in the browser and its result lives on the page.

import {
  CREDENTIALS_PROGRAM,
  type ChainContext,
  NAMES_PROGRAM,
  isAddress,
  nameKey,
  programTable,
  readAccountKind,
  readCredential,
  readOwnerOf,
  readRelease,
  readReserved,
  readReservedFor,
} from "@kalux/chain";
import {
  CREDENTIAL_STATUS,
  type CheckedPresentation,
  type CredentialReport,
  type CredentialWords,
  type JudgeRefusal,
  type PresentationRefusal,
  type ReaderContext,
  checkCredentialPresentation,
  credentialWords,
  judgeCredential,
} from "@kalux/core";
import { ADMIN_ACCOUNT } from "./admin";

export type ReaderRefusal =
  | PresentationRefusal
  | JudgeRefusal
  /** The issuer, or the bound subject, is not an Aleo address (chain's checksum check). */
  | "bad_address";

/** Why nothing could be said either way. */
export type ReaderTrouble =
  /** The credentials or names program is not in this network's table: nothing to read yet. */
  | "not_live"
  /** A read failed: the explorer could not be reached, or answered with something the program cannot hold. */
  | "unreadable";

export type ReaderOutcome =
  | { readonly state: "checked"; readonly report: CredentialReport; readonly words: CredentialWords }
  | { readonly state: "refused"; readonly reason: ReaderRefusal }
  | { readonly state: "unknown"; readonly reason: ReaderTrouble };

const present = (chain: ChainContext, program: typeof CREDENTIALS_PROGRAM | typeof NAMES_PROGRAM): boolean =>
  (chain.table ?? programTable(chain.explorer.network))[program].present;

/** Whether the reader's check can read the chain: the credentials and names programs are in the table. */
export const readerOpen = (chain: ChainContext): boolean => present(chain, CREDENTIALS_PROGRAM) && present(chain, NAMES_PROGRAM);

/** This month as the reader's context takes it, "YYYY-MM", in UTC; null for a clock that is no time. */
export function monthOf(ms: number): string | null {
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  if (!Number.isFinite(y) || y < 1900 || y > 2100) return null;
  return `${y}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** The first step alone, with chain's address check: what can be said without reading the chain. */
export function checkPresentationText(text: string): { ok: true; value: CheckedPresentation } | { ok: false; reason: ReaderRefusal } {
  const checked = checkCredentialPresentation(typeof text === "string" ? text.trim() : text);
  if (!checked.ok) return checked;
  const c = checked.value;
  if (!isAddress(c.issuer) || (c.subject !== null && !isAddress(c.subject))) return { ok: false, reason: "bad_address" };
  return checked;
}

/**
 * The whole check of a presentation's text: refused, checked with its report and its words, or
 * unknown when the chain could not be read. `context.where` is "pasted" for the Check page and
 * the Show page's preview (a copy or a file).
 */
export async function checkPresentation(chain: ChainContext, text: string, context: ReaderContext): Promise<ReaderOutcome> {
  const first = checkPresentationText(text);
  if (!first.ok) return { state: "refused", reason: first.reason };
  const c = first.value;
  if (!readerOpen(chain)) return { state: "unknown", reason: "not_live" };
  const key = nameKey(c.issuerName);
  if (!key.ok) return { state: "refused", reason: "malformed" };
  const name = c.issuerName;
  const [entry, owner, release, reserved, reservedFor, kind] = await Promise.all([
    readCredential(chain, c.issuer, c.id),
    readOwnerOf(chain, name),
    readRelease(chain, name),
    readReserved(chain, name),
    readReservedFor(chain, name),
    c.subject === null ? Promise.resolve(null) : readAccountKind(chain, c.subject),
  ]);
  if (!entry.ok) return entry.reason === "not_deployed" ? { state: "unknown", reason: "not_live" } : { state: "unknown", reason: "unreadable" };
  for (const r of [owner, release, reserved, reservedFor, kind]) if (r !== null && !r.ok) return { state: "unknown", reason: r.reason === "not_deployed" ? "not_live" : "unreadable" };
  const e = entry.value;
  const value = <T>(r: { ok: true; value: T } | { ok: false } | null): T | null => (r !== null && r.ok ? r.value : null);
  const judged = judgeCredential(
    c,
    {
      entry: e === null ? null : { issuerKey: e.issuerKey, status: CREDENTIAL_STATUS[e.status], issuedAt: e.issuedAt, changedAt: e.changedAt },
      issuerNameKey: key.value,
      nameOwner: value(owner),
      releasedBy: value(release)?.by ?? null,
      reserved: value(reserved) === true,
      reservedFor: value(reservedFor),
      subjectIsBusiness: c.subject === null ? null : value(kind) === "business",
      admin: ADMIN_ACCOUNT,
    },
    context,
  );
  if (!judged.ok) return { state: "refused", reason: judged.reason };
  return { state: "checked", report: judged.value, words: credentialWords(judged.value) };
}
