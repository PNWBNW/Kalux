// Credentials in a job application (work-history.md, slice C6), both sides.
//
// The applicant attaches presentations of credentials it keeps (the `credentials` collection the
// credentials slice writes), at most MAX_APPLICATION_CREDENTIALS of them, each with the fields it
// picks. Every one is bound: it names this account and the ask's secret, so the business can tell
// it was issued to the account that sent the application (the hello's sender). They are made from
// the vault by `../credentials/held.ts`'s `showHeld`, the same code as the Show page, and go in the
// application's body inside the sealed parcel. Nothing about them is sent anywhere else.
//
// The business runs the reader's check (`../credentials/reader.ts`, the Check page's code) on each,
// with `where: "application"` and the hello's sender as the account it must be bound to: one bound
// to another account, or not bound at all, is set apart, as a forged application is. One that
// fails is shown as failed and the rest of the application still reads.
//
// The count of 4 is a ceiling only: what really limits them is the one hello record the
// application goes in, which `room.ts` measures in bytes before anything is sealed.

import type { ChainContext } from "@kalux/chain";
import {
  type CredentialFacts,
  type CredentialKind,
  type LocalId,
  MAX_APPLICATION_CREDENTIALS,
  type ReaderContext,
  parseCredentialOpening,
  readCollection,
} from "@kalux/core";
import type { JsonObject } from "@kalux/crypto";
import type { VaultTransaction } from "@kalux/vault";
import type { Book } from "../messages/book";
import { isUnreadableRow } from "../messages/book";
import { showHeld } from "../credentials/held";
import { type ReaderOutcome, checkPresentation, readerOpen } from "../credentials/reader";
import { CREDENTIALS_COLLECTION } from "../credentials/service";
import type { ApplyDeps } from "./service";

/** A credential the applicant keeps, as the Apply panel lists it: no status (that needs the chain), no secret, no seed. */
export type KeptToAttach = {
  readonly ref: LocalId;
  readonly kind: CredentialKind;
  readonly issuer: string;
  readonly issuerName: string;
  readonly facts: CredentialFacts;
  readonly keptAt: number;
};

/** One credential to attach: the kept credential's reference and the places (1 to its kind's last) to show. Place 0 always goes. */
export type CredentialPick = { readonly ref: string; readonly chosen: readonly number[] };

/**
 * The kept credentials in the vault, newest first; an `asked` entry is not one. Null when the
 * collection does not read (core's reader refuses the whole collection when any kept entry's
 * opening does not parse) or its stored row will not open (the vault's DAMAGED or ROLLED_BACK),
 * so the page can say they did not read, never that none is kept.
 */
export async function readKeptToAttach(tx: Pick<VaultTransaction, "read">): Promise<KeptToAttach[] | null> {
  let raw: unknown;
  try {
    raw = await tx.read(CREDENTIALS_COLLECTION);
  } catch (error) {
    // A row that will not open reads as not read, as a value of the wrong shape does; any other error still throws.
    if (isUnreadableRow(error)) return null;
    throw error;
  }
  if (raw === undefined) return [];
  const r = readCollection(CREDENTIALS_COLLECTION, raw);
  if (!r.ok || r.value.kind !== "credentials") return null;
  const out: KeptToAttach[] = [];
  for (const e of r.value.value.entries) {
    if (e.state !== "kept") continue;
    const o = parseCredentialOpening(e.opening);
    // The collection's reader parsed this very opening already; were one to fail here, it alone is left out.
    if (!o.ok) continue;
    out.push({ ref: e.ref, kind: o.value.facts.kind, issuer: o.value.issuer, issuerName: o.value.issuerName, facts: o.value.facts, keptAt: e.keptAt });
    o.value.seed.fill(0);
    o.value.secret.fill(0);
  }
  return out.sort((a, b) => b.keptAt - a.keptAt);
}

export type AttachRefusal =
  /** More than MAX_APPLICATION_CREDENTIALS, even if they would fit. */
  | "too_many_credentials"
  /** The same credential picked twice. */
  | "credential_twice"
  /** A picked credential is no longer kept here (another tab changed the list): the page reads it again. */
  | "credential_changed"
  /** A picked credential shows nothing but its kind: pick at least one field, or leave it off. */
  | "credential_empty"
  /** The credentials did not read; nothing was written over them. */
  | "credentials_damaged";

/**
 * The bound presentations of the picked credentials, made from the vault, in the order picked, as
 * the JSON objects the application's body carries. Nothing is written or sent.
 */
export async function presentationsFor(
  deps: Pick<ApplyDeps, "session">,
  picks: readonly CredentialPick[],
): Promise<{ ok: true; credentials: JsonObject[] } | { ok: false; reason: AttachRefusal }> {
  if (picks.length > MAX_APPLICATION_CREDENTIALS) return { ok: false, reason: "too_many_credentials" };
  if (new Set(picks.map((p) => p.ref)).size !== picks.length) return { ok: false, reason: "credential_twice" };
  const out: JsonObject[] = [];
  for (const p of picks) {
    if (p.chosen.length === 0) return { ok: false, reason: "credential_empty" };
    const shown = await showHeld(deps, p.ref, p.chosen, true);
    if (!shown.ok) {
      if (shown.reason === "no_credential") return { ok: false, reason: "credential_changed" };
      if (shown.reason === "damaged") return { ok: false, reason: "credentials_damaged" };
      // A place the kind does not have: the picker offers only the kind's own.
      return { ok: false, reason: "credential_changed" };
    }
    out.push(JSON.parse(shown.text) as JsonObject);
  }
  return { ok: true, credentials: out };
}

/** The bytes of a presentation as the body carries it: its JSON text, ASCII only (base64url, names, numbers). */
export const presentationBytes = (p: JsonObject): number => JSON.stringify(p).length;

/**
 * The reader's check of each credential attached to one application received, in order: bound to
 * `sender` (the hello's sender, the conversation's other account) or set apart. A check that throws
 * says nothing either way, as a failed read does.
 */
export async function checkAttached(
  chain: ChainContext,
  credentials: readonly JsonObject[],
  sender: string | null,
  context: Pick<ReaderContext, "today" | "known">,
): Promise<ReaderOutcome[]> {
  return Promise.all(
    credentials.map(async (c) => {
      try {
        return await checkPresentation(chain, JSON.stringify(c), { where: "application", sender, today: context.today, known: context.known });
      } catch {
        return { state: "unknown", reason: readerOpen(chain) ? "unreadable" : "not_live" } as const;
      }
    }),
  );
}

/**
 * For each outcome, the place (1-based) of an earlier outcome that checked the same credential (the
 * same issuer and id), or null. This app never attaches one credential twice, but another app can:
 * a repeat is one vouch, so the page shows it once and says the others are the same.
 */
export function repeatsOf(outcomes: readonly ReaderOutcome[]): (number | null)[] {
  const seen = new Map<string, number>();
  return outcomes.map((o, i) => {
    if (o.state !== "checked") return null;
    const id = `${o.report.checked.issuer} ${o.report.checked.id.toString()}`;
    const first = seen.get(id);
    if (first !== undefined) return first;
    seen.set(id, i + 1);
    return null;
  });
}

/** The names of the accounts this account has conversations with: the reader's check warns of an issuer name near one of them. */
export function knownNamesIn(book: Book): string[] {
  const names = new Set<string>();
  for (const c of book.conversations.values()) if (c.them.name) names.add(c.them.name);
  return [...names];
}
