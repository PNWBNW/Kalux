// Names read from the chain, checked before any page shows them as names.
//
// The account flow refuses a name the app keeps back as the person types it (names.ts,
// checkTypedName): one of the app's own words, a name that reads like one (`kalux-pro`,
// `verified-plumber`, `kaiux`), or a name kept for a business, or an impostor form of one. The
// names program holds only the exact forms on its reserved list, so anyone calling it directly can
// still register a name of that family. Every page that shows a name it read from the chain (a
// posting, a listing, a profile, a card, an answer to a request, a conversation) asks this module
// first, so such a name is never shown as if the app trusted it.
//
// One exception: a name the admin kept for one account with `reserve_for`, held by that account.
// The names program keeps `reserved_for[key]` after that account registers the name, so a name is
// exempt when `reserved_for` and `owner_of` both name the account shown beside it. Only a refused
// name is ever looked up; every other name is decided here without a read.
//
// What is decided is kept in this tab's memory, by name and account, so a list and the page it
// opens decide the same. Until a refused name's exemption has been read, it counts as refused: a
// page never shows a name as trusted because a read failed or has not finished.

import { type ChainContext, isAddress, readOwnerOf, readReservedFor } from "@kalux/chain";
import { type NameRefusal, nameRefusal, normalizeName } from "@kalux/core";

/**
 * How a page may show a name read from the chain:
 *   trusted  the app refuses nothing in it: shown as a name
 *   kept     refused, but held by the account the admin kept it for: shown as a name
 *   refused  refused (or its exemption not read yet): not shown as a name; the account is shown in its place
 */
export type NameTrust = "trusted" | "kept" | "refused";

/** What a page shows in a name's place. */
export type ShownName =
  | { readonly kind: "name"; readonly name: string; readonly trust: "trusted" | "kept" }
  | { readonly kind: "account"; readonly account: string | null; readonly refusal: NameRefusal };

/** A name that is not a valid name at all reads as one of the app's own words would: refused. */
const NOT_A_NAME: NameRefusal = { reason: "app", word: "", exact: false };

const REFUSALS = new Map<string, NameRefusal | null>();
const REFUSALS_KEPT = 4096;

/**
 * Why the app refuses `name` as it would at setup (core's `nameRefusal`: its own words, then the
 * names kept for businesses), or null. The name is normalised first, as setup does; a string that
 * is not a valid name is refused. Remembered, so a long list asks core once per name.
 */
export function refusalOf(name: string): NameRefusal | null {
  const known = REFUSALS.get(name);
  if (known !== undefined) return known;
  const parsed = normalizeName(name);
  const refusal = !parsed.ok || parsed.value !== name ? NOT_A_NAME : nameRefusal(parsed.value);
  if (REFUSALS.size >= REFUSALS_KEPT) REFUSALS.clear();
  REFUSALS.set(name, refusal);
  return refusal;
}

const pairKey = (name: string, account: string): string => `${name} ${account}`;

/** Exemptions read so far: true when the name is held by the account it was kept for. */
const EXEMPT = new Map<string, boolean>();

/** How a name read from the chain may be shown beside `account`, from what is known now. Never reads. */
export function trustOf(name: string, account: string | null): NameTrust {
  if (refusalOf(name) === null) return "trusted";
  if (account === null) return "refused";
  return EXEMPT.get(pairKey(name, account)) === true ? "kept" : "refused";
}

/** What a page shows for a name read from the chain, beside the account it belongs to. Never reads. */
export function shownName(name: string, account: string | null): ShownName {
  const refusal = refusalOf(name);
  if (refusal === null) return { kind: "name", name, trust: "trusted" };
  if (account !== null && EXEMPT.get(pairKey(name, account)) === true) return { kind: "name", name, trust: "kept" };
  return { kind: "account", account, refusal };
}

/** Whether the exemption of `name` beside `account` was read already (whatever it said). */
export const exemptionKnown = (name: string, account: string): boolean => EXEMPT.has(pairKey(name, account));

/**
 * What a check may be told: `signal` stops it; `fresh` reads again what this tab already decided
 * (the admin may since have run `unreserve`, or the name may have moved), as reading a list again does.
 */
export type CheckOptions = { readonly signal?: AbortSignal; readonly fresh?: boolean };

/**
 * Reads whether a refused name is held by the account the admin kept it for, and remembers it.
 * A name the app does not refuse is never read. A read that fails is not remembered (and a fresh
 * read that fails forgets what was known), so it is asked again next time; until then the name
 * counts as refused.
 */
export async function checkChainName(chain: ChainContext, name: string, account: string | null, options: CheckOptions = {}): Promise<NameTrust> {
  if (refusalOf(name) === null) return "trusted";
  if (account === null || !isAddress(account)) return "refused";
  const key = pairKey(name, account);
  const known = EXEMPT.get(key);
  if (known !== undefined && options.fresh !== true) return known ? "kept" : "refused";
  const read = { ...(options.signal ? { signal: options.signal } : {}), ...(options.fresh === true ? { fresh: true } : {}) };
  const [keptFor, owner] = await Promise.all([readReservedFor(chain, name, read), readOwnerOf(chain, name, read)]);
  if (!keptFor.ok || !owner.ok) {
    EXEMPT.delete(key);
    return "refused";
  }
  const exempt = keptFor.value === account && owner.value === account;
  EXEMPT.set(key, exempt);
  return exempt ? "kept" : "refused";
}

/** `checkChainName` for every pair, each refused pair read once, a few at a time. */
export async function checkChainNames(chain: ChainContext, pairs: readonly { readonly name: string; readonly account: string | null }[], options: CheckOptions = {}): Promise<void> {
  const todo = new Map<string, { name: string; account: string }>();
  for (const p of pairs) if (p.account !== null && refusalOf(p.name) !== null && (options.fresh === true || !EXEMPT.has(pairKey(p.name, p.account)))) todo.set(pairKey(p.name, p.account), { name: p.name, account: p.account });
  const queue = [...todo.values()];
  const worker = async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      if (options.signal?.aborted) return;
      await checkChainName(chain, next.name, next.account, options);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}

/** Forgets every exemption read: a test's fresh start. Reading a list again uses `fresh` instead. */
export function forgetNameChecks(): void {
  EXEMPT.clear();
}
