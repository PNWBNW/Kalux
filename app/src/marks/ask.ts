// Asking for a name or a mark (business-mark.md, slice M5): the token a business publishes at its
// domain, built from the connected account, the name and the network, and the request kept in the
// account's vault ("mark_asks", sealed like every other collection, rule K-07). Nothing here
// signs or sends anything: the business publishes the token itself, and a marker reads it from
// their own machine (business-mark.md, section 3).
//
//   name  "Ask for your name": a business that holds no name asks for a name on the business list,
//         which the admin keeps back for the business it names. A marker checks the token and
//         judges that the domain is the organisation's own (check 4); the admin then keeps the
//         name for this account (`reserve_for`), and the name step lets it through.
//   mark  "Get a mark": a business that holds its name asks for a mark on it.
//
// Before anything is kept, the request is held to the marking rule a marker's page applies before
// it writes (core's `planMark`, D16), so a business is never told to publish a token for a domain
// no marker may mark: the domain must be exactly a registrable domain under an ICANN-section public
// suffix, and neither the name nor the domain's first label may read like the app's own words or
// the business list, unless check 4 applies and both are exact forms of one organisation's line.
// No marker is chosen yet, so the rule runs with the zero address as the marker: the rule depends
// on who marks only in refusing a marker's own account, and no account is the zero address.

import { type ChainContext, ZERO_ADDRESS, isAddress, readNameInfo, readOwnerOf } from "@kalux/chain";
import {
  BUSINESS_SECTORS,
  MARK_CHECKS,
  type MarkDomainFailure,
  type MarkNetwork,
  type Name,
  businessMatch,
  isMarkNetwork,
  isName,
  markToken,
  normalizeName,
  parseMarkDomain,
  planMark,
  reservedMatch,
} from "@kalux/core";
import type { Role, VaultSession } from "@kalux/vault";
import { namesLive } from "./live";

/** The vault collection that keeps the requests. */
export const ASKS_COLLECTION = "mark_asks";
/** The most requests kept at once. */
export const MAX_ASKS = 10;

export type AskKind = "name" | "mark";

/** One request, as kept. The token line is built again from it (`askToken`), never stored. */
export type MarkAsk = {
  readonly kind: AskKind;
  readonly name: Name;
  /** The domain, lowercase ASCII, exactly as a mark would hold it. */
  readonly domain: string;
  /** The account the token names: the Shield account linked to this one. */
  readonly account: string;
  readonly network: MarkNetwork;
  /** True when a marker must also judge the domain to be the organisation's own (check 4) for the rule to allow the mark. */
  readonly official: boolean;
  /** When it was kept, by this device's clock (milliseconds). */
  readonly at: number;
};

export type Asks = { readonly v: 1; readonly asks: readonly MarkAsk[] };
export const EMPTY_ASKS: Asks = { v: 1, asks: [] };

const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysAre = (r: Record<string, unknown>, keys: string) => Object.keys(r).sort().join(",") === keys;

function isAsk(v: unknown): v is MarkAsk {
  if (!isRecordOf(v) || !keysAre(v, "account,at,domain,kind,name,network,official")) return false;
  return (
    (v.kind === "name" || v.kind === "mark") &&
    isName(v.name) &&
    parseMarkDomain(v.domain).ok &&
    typeof v.account === "string" &&
    isAddress(v.account) &&
    isMarkNetwork(v.network) &&
    typeof v.official === "boolean" &&
    typeof v.at === "number" &&
    Number.isSafeInteger(v.at) &&
    v.at >= 0
  );
}

const sameAsk = (a: Pick<MarkAsk, "kind" | "name" | "domain">, b: Pick<MarkAsk, "kind" | "name" | "domain">) => a.kind === b.kind && a.name === b.name && a.domain === b.domain;

/** The collection as read from the vault: EMPTY_ASKS when there is none, null when it is damaged. */
export function parseAsks(raw: unknown): Asks | null {
  if (raw === undefined) return EMPTY_ASKS;
  if (!isRecordOf(raw) || !keysAre(raw, "asks,v") || raw.v !== 1) return null;
  const { asks } = raw;
  if (!Array.isArray(asks) || asks.length > MAX_ASKS || !asks.every(isAsk)) return null;
  for (let i = 0; i < asks.length; i++) for (let j = i + 1; j < asks.length; j++) if (sameAsk(asks[i] as MarkAsk, asks[j] as MarkAsk)) return null;
  return { v: 1, asks };
}

/** The one token line the business publishes for a kept request (core's `markToken`). */
export function askToken(ask: MarkAsk): string {
  const t = markToken(ask.network, ask.name, ask.account);
  // A kept request was checked when it was kept and again when it was read (parseAsks).
  if (!t.ok) throw new Error(`a kept request does not make a token: ${t.reason}`);
  return t.value;
}

let forms: ReadonlySet<string> | null = null;

/**
 * Whether `name` is one of the forms an organisation's own line on the business list gives
 * ("paypal", "bank-of-america", "bofa"), not an impostor form the list keeps back around it
 * ("paypal-help"). Only such a name can be asked for: the marking rule lets a name on the list
 * through only beside a domain of the same line, with check 4.
 */
export function isOrganisationForm(name: string): boolean {
  forms ??= new Set(BUSINESS_SECTORS.flatMap((s) => s.organisations.flatMap((line) => line.split(" ").filter((f) => f.length > 0).map((f) => f.replace(/^~/, "")))));
  return forms.has(name);
}

// ---------------------------------------------------------------------------
// Checking a request before it is kept
// ---------------------------------------------------------------------------

export type AskRefusal =
  /** This account is not a business's. */
  | { readonly reason: "not_business" }
  /** No Shield account is linked to this account: the token names one. */
  | { readonly reason: "no_wallet" }
  /** "name": the name does not follow the rule. */
  | { readonly reason: "bad_name" }
  /** "name": one of the app's own words, kept for nobody. */
  | { readonly reason: "app_word"; readonly word: string }
  /** "name": not kept for a business: it can be registered on the name step as it is. */
  | { readonly reason: "not_kept" }
  /** "name": reads like a name on the business list without being it. */
  | { readonly reason: "look_alike"; readonly entry: string }
  /** "name": kept so nobody poses as a business ("paypal-help"), but no organisation's own name: nobody is given it. */
  | { readonly reason: "not_own_name" }
  /** "name": this account already holds a name (an account holds one). */
  | { readonly reason: "has_name"; readonly name: string }
  /** "mark": this account holds no name yet. */
  | { readonly reason: "no_name" }
  /** "mark": the name this account keeps is a look-alike of a listed one, or one of the app's words: no marker may mark it. */
  | { readonly reason: "name_refused" }
  | { readonly reason: "bad_domain"; readonly failure: MarkDomainFailure | "empty" }
  /** The public suffix rule (D16): a suffix the pinned list does not hold, a shared host's, a suffix itself, a subdomain. */
  | { readonly reason: "unlisted_suffix" | "private_suffix" | "is_suffix" | "subdomain" }
  /** The domain's first label reads like the app's own words. */
  | { readonly reason: "domain_app_word"; readonly word: string }
  /** The domain's first label reads like a name on the business list. */
  | { readonly reason: "domain_look_alike"; readonly entry: string }
  /** "name": the domain's first label is not a form on the line of the organisation the name is kept for. */
  | { readonly reason: "domain_not_listed" }
  /** "mark", read from the chain: this account does not hold the name now, or holds it as a person's name. */
  | { readonly reason: "name_not_held" }
  | { readonly reason: "unreadable" }
  | { readonly reason: "too_many" }
  | { readonly reason: "damaged" };

export type AskInput = {
  readonly kind: AskKind;
  /** "name": the name as typed. "mark": ignored; the account's own name is used. */
  readonly typedName: string;
  readonly typedDomain: string;
};

/** Who is asking, from the vault: the kind of account, its registered name, the linked Shield account. */
export type Asker = { readonly role: Role; readonly name: Name | null; readonly wallet: string | null };

/**
 * The domain as typed, made ready for the rule: spaces around it dropped and the letters A to Z
 * written lower case. Nothing else is changed: a domain in other letters is refused, never folded
 * (its xn-- form is what a mark holds).
 */
export const domainAsTyped = (typed: string): string => typed.trim().replace(/[A-Z]/g, (c) => c.toLowerCase());

/** The request a business would keep, or why it is refused. Reads nothing. */
export function planAsk(input: AskInput, asker: Asker, network: MarkNetwork, at: number): { ok: true; ask: MarkAsk } | { ok: false; refusal: AskRefusal } {
  const refuse = (refusal: AskRefusal) => ({ ok: false as const, refusal });
  if (asker.role !== "business") return refuse({ reason: "not_business" });
  if (asker.wallet === null || !isAddress(asker.wallet)) return refuse({ reason: "no_wallet" });
  let name: Name;
  if (input.kind === "name") {
    if (asker.name !== null) return refuse({ reason: "has_name", name: asker.name });
    const parsed = normalizeName(input.typedName);
    if (!parsed.ok) return refuse({ reason: "bad_name" });
    name = parsed.value;
    const word = reservedMatch(name);
    if (word !== null) return refuse({ reason: "app_word", word });
    const listed = businessMatch(name);
    if (listed === null) return refuse({ reason: "not_kept" });
    if (!listed.exact) return refuse({ reason: "look_alike", entry: listed.entry });
    if (!isOrganisationForm(name)) return refuse({ reason: "not_own_name" });
  } else {
    if (asker.name === null) return refuse({ reason: "no_name" });
    name = asker.name;
  }
  const domain = domainAsTyped(input.typedDomain);
  if (domain.length === 0) return refuse({ reason: "bad_domain", failure: "empty" });
  const parsed = parseMarkDomain(domain);
  if (!parsed.ok) return refuse({ reason: "bad_domain", failure: parsed.reason });

  const plan = (checks: number) => planMark({ name, account: asker.wallet, marker: ZERO_ADDRESS, domain, checks });
  // A name on the business list is marked only with check 4, and only with a domain of its own line.
  const official = input.kind === "name" || businessMatch(name)?.exact === true;
  const tried = plan(MARK_CHECKS.DOMAIN_FILE | (official ? MARK_CHECKS.OFFICIAL_DOMAIN : 0));
  if (!tried.ok) {
    const r = tried.reason;
    switch (r.reason) {
      case "bad_domain":
        return refuse({ reason: "bad_domain", failure: r.failure });
      case "unlisted_suffix":
      case "private_suffix":
      case "is_suffix":
      case "subdomain":
        return refuse({ reason: r.reason });
      case "app_word":
        return r.on === "domain" ? refuse({ reason: "domain_app_word", word: r.word }) : refuse({ reason: "name_refused" });
      case "look_alike":
        if (official) return refuse({ reason: "domain_not_listed" });
        return r.on === "domain" ? refuse({ reason: "domain_look_alike", entry: r.entry }) : refuse({ reason: "name_refused" });
      default:
        // bad_name, bad_account, own_account, bad_checks, unknown_check: none can follow from
        // what was checked above, so the request is refused as a domain the rule does not take.
        return refuse({ reason: "bad_domain", failure: "bad_characters" });
    }
  }
  return { ok: true, ask: { kind: input.kind, name, domain: tried.value.domain, account: asker.wallet, network, official, at } };
}

/**
 * For "Get a mark" while the names program can be read: this account must hold the name now, as a
 * business's. Read fresh. Null when it does, or when the program cannot be read in this build
 * (nothing is read then: the token is the same either way, and nothing is sent).
 */
export async function checkHeld(chain: ChainContext | null, ask: MarkAsk, options: { signal?: AbortSignal } = {}): Promise<AskRefusal | null> {
  if (ask.kind !== "mark" || !namesLive(chain)) return null;
  const read = options.signal ? { signal: options.signal, fresh: true } : { fresh: true };
  const [owner, info] = await Promise.all([readOwnerOf(chain, ask.name, read), readNameInfo(chain, ask.name, read)]);
  if (!owner.ok || !info.ok) {
    if ((!owner.ok && owner.reason === "not_deployed") || (!info.ok && info.reason === "not_deployed")) return null;
    return { reason: "unreadable" };
  }
  if (owner.value !== ask.account || info.value?.kind !== "business") return { reason: "name_not_held" };
  return null;
}

// ---------------------------------------------------------------------------
// The vault
// ---------------------------------------------------------------------------

type Session = Pick<VaultSession, "transaction">;

/** The kept requests, newest first; null when the collection is damaged. */
export async function loadAsks(session: Session): Promise<Asks | null> {
  const raw = await session.transaction((tx) => tx.read(ASKS_COLLECTION));
  const asks = parseAsks(raw);
  return asks === null ? null : { v: 1, asks: [...asks.asks].sort((a, b) => b.at - a.at) };
}

/**
 * Keeps a request, in one vault transaction. One for the same kind, name and domain takes the
 * place of the earlier one. Refused when the collection is damaged (nothing is written over it) or
 * already holds MAX_ASKS others.
 */
export async function keepAsk(session: Session, ask: MarkAsk): Promise<{ ok: true } | { ok: false; refusal: AskRefusal }> {
  return session.transaction(async (tx) => {
    const now = parseAsks(await tx.read(ASKS_COLLECTION));
    if (now === null) return { ok: false as const, refusal: { reason: "damaged" as const } };
    const others = now.asks.filter((a) => !sameAsk(a, ask));
    if (others.length >= MAX_ASKS) return { ok: false as const, refusal: { reason: "too_many" as const } };
    const next: Asks = { v: 1, asks: [...others, ask] };
    if (parseAsks(next) === null) return { ok: false as const, refusal: { reason: "damaged" as const } };
    tx.write(ASKS_COLLECTION, next);
    return { ok: true as const };
  });
}

/** Removes one kept request (the business no longer needs it). False when there was none, or the collection is damaged. */
export async function removeAsk(session: Session, ask: Pick<MarkAsk, "kind" | "name" | "domain">): Promise<boolean> {
  return session.transaction(async (tx) => {
    const now = parseAsks(await tx.read(ASKS_COLLECTION));
    if (now === null || !now.asks.some((a) => sameAsk(a, ask))) return false;
    tx.write(ASKS_COLLECTION, { v: 1, asks: now.asks.filter((a) => !sameAsk(a, ask)) });
    return true;
  });
}
