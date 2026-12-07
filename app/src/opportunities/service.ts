// A business posts, edits and closes an opportunity: each as one function over the vault, the
// opportunities port (the wallet's one write path) and chain's readers. Every change to what the
// account keeps is one vault transaction: read, decide, write. Waiting on the explorer or Shield
// happens between transactions, never inside one. It follows app/src/post, the job postings, step
// for step; what differs is said where it differs.
//
// Posting. The form's opportunity is checked by core and its words packed by core's body codec; the
// chain is read for what only the chain knows and the program would refuse after the fee is paid:
// the business name must be held by this account and be a business's, the opportunity fee setting
// must be 0, and the account must be below the cap of open opportunities (counting its posts still
// on their way). Then a fresh opportunity id and a fresh hybrid response key are made: a P-256 pair
// and a 64-byte ML-KEM-768 seed. Both private halves, the opportunity's line in core's
// `opportunities` collection and the send entry are written in one vault transaction BEFORE Shield
// is asked, so a response sealed to the key can always be opened, even when the page goes away
// while Shield is asking.
//
// Editing may replace the response key (the design's O-13). Without "new key" an edit sends the key
// the chain holds now, found among the kept ones. With it, a new key is made and kept beside the old
// ones, in the same transaction as the send entry and before Shield is asked; old keys are kept for
// good, so responses sealed to them still open. The vault keeps at most 16 keys per opportunity
// (core's MAX_RESPONSE_KEYS): a 17th is refused (`too_many_keys`) before anything is made.
//
// Every call names the last block it may land in (`valid_until`, POST_WINDOW_BLOCKS after the
// height read before Shield is asked), as app/src/post sets it for a post; the opportunities program
// takes it on `update` and `close` too. The entry keeps the highest (`landBy`) before Shield is
// asked. Once the chain is SETTLED_BLOCKS past it and the change is not there, no try of it can
// land: a given-up post can then be cleared, and Try again may send at once.
//
// Closing is public and permanent. The response keys and the line stay in the vault, so responses
// that arrive before or after the close can still be opened.

import {
  type Keys,
  MAX_MY_OPPORTUNITIES,
  MAX_RESPONSE_KEYS,
  type Opportunities,
  type Opportunity,
  type OpportunityId,
  type PostedOpportunity,
  EMPTY_OPPORTUNITIES,
  emptyKeys,
  opportunityFactCodes,
  opportunityFieldCode,
  opportunityIdFrom,
  packOpportunityBody,
  parseOpportunityFacts,
  parseOpportunityField,
  readCollection,
  readOpportunityBody,
} from "@kalux/core";
import {
  type ChainContext,
  type ChainOpportunity,
  NAMES_PROGRAM,
  OPPORTUNITIES_PROGRAM,
  OPPORTUNITY_BLOCKS_PER_DAY,
  type OpportunitiesCall,
  closeOpportunityInputs,
  fieldToPostingId,
  isTransactionId,
  postOpportunityInputs,
  postingIdToField,
  programTable,
  readOpportunity,
  readOpportunityOpenCount,
  readOpportunitySettings,
  updateOpportunityInputs,
} from "@kalux/chain";
import { KEM_SEED_BYTES, exportKeyPair, fromBase64Url, generateKeyPair, hybridOffer, toBase64Url } from "@kalux/crypto";
import type { VaultSession, VaultTransaction } from "@kalux/vault";
import type { HoldLock } from "../locks/hold";
import type { Me, NameLookup } from "../messages/incoming";
import type { OutboxProblem } from "../messages/outbox";
import { type NameStanding, POST_WINDOW_BLOCKS, RESEND_WAIT_MS, SETTLED_BLOCKS, nameStanding, tryState } from "../post/service";
import type { OpportunitiesPort, SendOutcome, SendStage } from "./port";
import { type LastTry, MAX_SENDS, MAX_TX_IDS, SENDS_COLLECTION, type SendEntry, type Sends, opportunityOut, parseSends, postsOnTheirWay, sendFor, withSend, withoutSend } from "./sending";

export { POST_WINDOW_BLOCKS, RESEND_WAIT_MS, SETTLED_BLOCKS, nameStanding, type NameStanding };

export const KEYS_COLLECTION = "keys";
export const OPPORTUNITIES_COLLECTION = "opportunities";
export const MAX_DAYS = 30;

export type OpportunityDeps = {
  readonly session: Pick<VaultSession, "transaction">;
  readonly me: Me;
  /** Where the opportunities and names programs are read from (and whether they are in the table). */
  readonly chain: ChainContext;
  readonly port: OpportunitiesPort;
  readonly lookup: NameLookup;
  readonly now: () => number;
  /** Random bytes from the platform's cryptographic source. */
  readonly random: (length: number) => Uint8Array;
  /** Keeps two tabs from sending, discarding or clearing the same opportunity's change at once. */
  readonly lock?: HoldLock;
};

/** Why nothing was sent. Each is decided before Shield is asked. */
export type OpportunityRefusal =
  | "not_live"
  | "not_a_business"
  | "no_name"
  | "name_not_held"
  | "person_name"
  | "name_unchecked"
  | "fee_not_zero"
  | "over_cap"
  | "chain_unreadable"
  | "full"
  | "bad_opportunity"
  | "body_too_long"
  | "bad_days"
  | "pending"
  | "in_progress"
  | "no_opportunity"
  | "not_yours"
  | "not_open"
  | "expired"
  | "removed"
  | "no_key"
  | "too_many_keys"
  | "damaged"
  | "no_entry"
  | "still_pending"
  | "given_up"
  | "may_still_land"
  | "unbounded"
  | "not_given_up"
  | "too_many_tries";

export type Done =
  | { readonly ok: true; readonly opportunityId: OpportunityId; readonly outcome: SendOutcome; readonly entry: SendEntry | null }
  | { readonly ok: false; readonly reason: OpportunityRefusal };

// ---- The working copy --------------------------------------------------------------------------

export type Store = { readonly keys: Keys; readonly opportunities: Opportunities; readonly sends: Sends };
type StoreRead = { readonly ok: true; readonly store: Store } | { readonly ok: false; readonly reason: "damaged" };

async function readStore(tx: Pick<VaultTransaction, "read">): Promise<StoreRead> {
  let keys = emptyKeys();
  const rawKeys = await tx.read(KEYS_COLLECTION);
  if (rawKeys !== undefined) {
    const r = readCollection(KEYS_COLLECTION, rawKeys);
    if (!r.ok || r.value.kind !== "keys") return { ok: false, reason: "damaged" };
    keys = r.value.value;
  }
  let opportunities: Opportunities = EMPTY_OPPORTUNITIES;
  const rawOpportunities = await tx.read(OPPORTUNITIES_COLLECTION);
  if (rawOpportunities !== undefined) {
    const r = readCollection(OPPORTUNITIES_COLLECTION, rawOpportunities);
    if (!r.ok || r.value.kind !== "opportunities") return { ok: false, reason: "damaged" };
    opportunities = r.value.value;
  }
  const sends = parseSends(await tx.read(SENDS_COLLECTION));
  if (sends === null) return { ok: false, reason: "damaged" };
  return { ok: true, store: { keys, opportunities, sends } };
}

function writeStore(tx: Pick<VaultTransaction, "write">, before: Store, after: Store): void {
  if (after.keys !== before.keys) tx.write(KEYS_COLLECTION, after.keys);
  if (after.opportunities !== before.opportunities) tx.write(OPPORTUNITIES_COLLECTION, after.opportunities);
  if (after.sends !== before.sends) tx.write(SENDS_COLLECTION, after.sends);
}

type Work<T> = { readonly store: Store; readonly value: T } | { readonly refused: OpportunityRefusal };

async function change<T>(session: OpportunityDeps["session"], fn: (store: Store) => Work<T> | Promise<Work<T>>): Promise<{ ok: true; value: T } | { ok: false; reason: OpportunityRefusal }> {
  return session.transaction(async (tx) => {
    const read = await readStore(tx);
    if (!read.ok) return { ok: false as const, reason: read.reason };
    const out = await fn(read.store);
    if ("refused" in out) return { ok: false as const, reason: out.refused };
    writeStore(tx, read.store, out.store);
    return { ok: true as const, value: out.value };
  });
}

/** What the opportunity pages show of the vault, read once. Nothing is written. */
export async function loadOpportunityData(session: OpportunityDeps["session"]): Promise<StoreRead> {
  return session.transaction((tx) => readStore(tx));
}

// ---- Response keys ----------------------------------------------------------------------------------

/** How many response keys this account keeps for an opportunity (0 when none). */
export const keyCount = (keys: Keys, id: OpportunityId): number => Math.min(keys.opportunity[id]?.length ?? 0, keys.kemOpportunity[id]?.length ?? 0);

/** Whether this account keeps at least one response key for an opportunity. */
export const hasKey = (keys: Keys, id: OpportunityId): boolean => keyCount(keys, id) > 0;

/** The whole hybrid response key kept at `index`, rebuilt from its public key and seed. */
export function keptOffer(keys: Keys, id: OpportunityId, index: number): Uint8Array | null {
  const pair = keys.opportunity[id]?.[index];
  const seedText = keys.kemOpportunity[id]?.[index];
  if (!pair || !seedText) return null;
  const publicKey = fromBase64Url(pair.publicKey);
  const seed = fromBase64Url(seedText);
  if (!publicKey || !seed || seed.length !== KEM_SEED_BYTES) return null;
  try {
    return hybridOffer(publicKey, seed);
  } catch {
    return null;
  } finally {
    seed.fill(0);
  }
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Which kept key is the one `offer` is, or null when this account keeps none that is. */
export function keyIndexOf(keys: Keys, id: OpportunityId, offer: Uint8Array): number | null {
  for (let i = 0; i < keyCount(keys, id); i++) {
    const kept = keptOffer(keys, id, i);
    if (kept && sameBytes(kept, offer)) return i;
  }
  return null;
}

type NewKey = { readonly stored: { publicKey: string; scalar: string }; readonly seed: string };

/** A fresh response key: a P-256 pair that can be saved and an ML-KEM-768 seed, as the vault keeps them. */
async function newResponseKey(random: OpportunityDeps["random"]): Promise<NewKey> {
  const pair = await generateKeyPair("storable");
  const saved = await exportKeyPair(pair);
  const seed = random(KEM_SEED_BYTES);
  const out = { stored: { publicKey: toBase64Url(saved.publicKey), scalar: toBase64Url(saved.scalar) }, seed: toBase64Url(seed) };
  saved.scalar.fill(0);
  seed.fill(0);
  return out;
}

/** The keys with `key` added at the end of the opportunity's list. */
function withKey(keys: Keys, id: OpportunityId, key: NewKey): Keys {
  return {
    ...keys,
    opportunity: { ...keys.opportunity, [id]: [...(keys.opportunity[id] ?? []), key.stored] },
    kemOpportunity: { ...keys.kemOpportunity, [id]: [...(keys.kemOpportunity[id] ?? []), key.seed] },
  };
}

// ---- Small helpers ------------------------------------------------------------------------------

const newOpportunityId = (random: OpportunityDeps["random"]): OpportunityId => {
  for (;;) {
    const id = opportunityIdFrom(random(31));
    if (id.ok) return id.value;
  }
};

/** The id as the program's field. */
export const chainId = (id: OpportunityId): bigint => postingIdToField(id);
/** The id of an opportunity read from the chain, as this app writes ids; null for one it never makes. */
export const idOfChain = (o: Pick<ChainOpportunity, "key">): OpportunityId | null => fieldToPostingId(o.key.id);

/** Whether the opportunities program and the names program it checks are both in the table. */
export function programsLive(chain: ChainContext): boolean {
  const table = chain.table ?? programTable(chain.explorer.network);
  return table[OPPORTUNITIES_PROGRAM].present && table[NAMES_PROGRAM].present;
}

/** An opportunity read from the chain as core's opportunity: its words, facts and field. Null when any part does not read. */
export async function opportunityOf(o: ChainOpportunity): Promise<Opportunity | null> {
  const text = await readOpportunityBody(o.body);
  const facts = parseOpportunityFacts(o.facts);
  const field = parseOpportunityField(o.fieldOfWork);
  if (!text.ok || !facts.ok || field === null) return null;
  return { ...text.value, ...facts.value, fieldOfWork: field };
}

const sameOpportunity = (a: Opportunity, b: Opportunity): boolean =>
  a.title === b.title &&
  a.area === b.area &&
  a.description === b.description &&
  a.fieldOfWork === b.fieldOfWork &&
  a.kind === b.kind &&
  a.direction === b.direction &&
  a.place === b.place &&
  a.value.type === b.value.type &&
  a.value.currency === b.value.currency &&
  a.value.min === b.value.min &&
  a.value.max === b.value.max;

// ---- What the chain says before anything is signed ------------------------------------------------

export type Standing = {
  /** The cap of open opportunities one account may hold. */
  readonly openCap: number;
  /** Open opportunities on chain (expired ones count until they are closed). */
  readonly openOnChain: number;
  /** Posts kept here that may still land. */
  readonly onTheirWay: number;
  /** The opportunity fee setting; posting runs only while it is 0. */
  readonly opportunityFee: bigint;
  readonly name: NameStanding;
};

/** The cap, the count against it, the fee setting and the name, read from the chain. */
export async function readStanding(
  deps: Pick<OpportunityDeps, "me" | "lookup" | "chain" | "session">,
  except?: OpportunityId,
): Promise<{ ok: true; standing: Standing } | { ok: false; reason: "not_live" | "chain_unreadable" | "damaged" }> {
  if (!programsLive(deps.chain)) return { ok: false, reason: "not_live" };
  const [settings, open, name, data] = await Promise.all([readOpportunitySettings(deps.chain), readOpportunityOpenCount(deps.chain, deps.me.address), nameStanding(deps), loadOpportunityData(deps.session)]);
  if (!data.ok) return { ok: false, reason: "damaged" };
  if (!settings.ok || !open.ok) return { ok: false, reason: settings.ok || settings.reason !== "not_deployed" ? "chain_unreadable" : "not_live" };
  return {
    ok: true,
    standing: { openCap: settings.value.openCap, openOnChain: open.value, onTheirWay: postsOnTheirWay(data.store.sends, except), opportunityFee: settings.value.opportunityFee, name },
  };
}

/** Why a new opportunity may not be sent now, from the standing; null when it may. */
export function postBlocked(standing: Standing): OpportunityRefusal | null {
  if (standing.name !== "held") return standing.name;
  if (standing.opportunityFee !== 0n) return "fee_not_zero";
  if (standing.openOnChain + standing.onTheirWay >= standing.openCap) return "over_cap";
  return null;
}

/** A person's account never posts, and a business needs its registered name. */
function whoRefusal(me: Me): OpportunityRefusal | null {
  if (me.kind !== "business") return "not_a_business";
  if (!me.name) return "no_name";
  return null;
}

// ---- The calls --------------------------------------------------------------------------------

/** How many of the program's 1,488 bytes the opportunity's words take once packed. */
export async function measureBody(o: Opportunity): Promise<{ ok: true; bytes: number } | { ok: false; reason: "bad_opportunity" | "body_too_long" }> {
  const body = await packOpportunityBody({ title: o.title, area: o.area, description: o.description });
  return body.ok ? { ok: true, bytes: body.value.length } : { ok: false, reason: body.reason === "too_long" ? "body_too_long" : "bad_opportunity" };
}

const callRefusal = (reason: string): OpportunityRefusal =>
  reason === "body_too_long" ? "body_too_long" : reason === "bad_days" ? "bad_days" : reason === "bad_name" ? "no_name" : "bad_opportunity";

/** The call an entry sends: built again from what is kept, so every try sends the same opportunity under the same key. */
async function callFor(entry: SendEntry, keys: Keys, validUntil: number): Promise<{ ok: true; call: OpportunitiesCall } | { ok: false; reason: OpportunityRefusal }> {
  const id = chainId(entry.opportunityId);
  if (entry.action === "close") {
    const c = closeOpportunityInputs(id, validUntil);
    return c.ok ? { ok: true, call: c.value } : { ok: false, reason: "bad_opportunity" };
  }
  const o = entry.opportunity;
  if (o === null || entry.days === null || entry.keyIndex === null) return { ok: false, reason: "no_key" };
  const offer = keptOffer(keys, entry.opportunityId, entry.keyIndex);
  if (offer === null) return { ok: false, reason: "no_key" };
  const body = await packOpportunityBody({ title: o.title, area: o.area, description: o.description });
  if (!body.ok) return { ok: false, reason: body.reason === "too_long" ? "body_too_long" : "bad_opportunity" };
  const facts = opportunityFactCodes(o);
  const c =
    entry.action === "post"
      ? postOpportunityInputs({ id, business: entry.business, fieldOfWork: opportunityFieldCode(o.fieldOfWork), facts, responseOffer: offer, days: entry.days, body: body.value, validUntil })
      : updateOpportunityInputs({ id, facts, responseOffer: offer, days: entry.days, body: body.value, validUntil });
  return c.ok ? { ok: true, call: c.value } : { ok: false, reason: callRefusal(c.reason) };
}

const daysOk = (days: number) => Number.isSafeInteger(days) && days >= 1 && days <= MAX_DAYS;

// ---- Posting ----------------------------------------------------------------------------------

/**
 * Posts a new opportunity. Refused before anything is made or kept: the account is a person's or
 * has no name; the programs are not live; the opportunity does not fit; the chain says the name is
 * not this account's business name, the fee setting is not 0, or the account is at its cap.
 * Otherwise the id and the hybrid response key are made, kept with the opportunity's line and the
 * send entry in one transaction, and only then is Shield asked.
 */
export async function postOpportunity(deps: OpportunityDeps, opportunity: Opportunity, days: number, onStage?: (stage: SendStage) => void): Promise<Done> {
  const who = whoRefusal(deps.me);
  if (who) return { ok: false, reason: who };
  if (!daysOk(days)) return { ok: false, reason: "bad_days" };
  if (!programsLive(deps.chain)) return { ok: false, reason: "not_live" };
  const measured = await measureBody(opportunity);
  if (!measured.ok) return { ok: false, reason: measured.reason };
  const standing = await readStanding(deps);
  if (!standing.ok) return { ok: false, reason: standing.reason };
  const blocked = postBlocked(standing.standing);
  if (blocked) return { ok: false, reason: blocked };

  const key = await newResponseKey(deps.random);
  const opportunityId = newOpportunityId(deps.random);
  const entry: SendEntry = {
    opportunityId,
    action: "post",
    business: deps.me.name,
    opportunity: opportunityOut(opportunity),
    days,
    keyIndex: 0,
    status: "waiting",
    problem: null,
    detail: null,
    mayHaveLanded: false,
    lastTry: null,
    baseUpdatedAt: null,
    landBy: null,
    txIds: [],
    at: deps.now(),
  };
  const kept = await change(deps.session, async (store) => {
    if (store.sends.entries.length >= MAX_SENDS || store.opportunities.posted.length >= MAX_MY_OPPORTUNITIES || Object.keys(store.keys.opportunity).length >= MAX_MY_OPPORTUNITIES) return { refused: "full" };
    // A post made in another tab meanwhile may have reached the cap.
    if (standing.standing.openOnChain + postsOnTheirWay(store.sends) >= standing.standing.openCap) return { refused: "over_cap" };
    if (opportunityId in store.keys.opportunity || store.opportunities.posted.some((p) => p.opportunityId === opportunityId)) return { refused: "full" };
    const keys = withKey(store.keys, opportunityId, key);
    // Checked here with no bound; each try is sent with its own (deliver).
    const call = await callFor(entry, keys, 0);
    if (!call.ok) return { refused: call.reason };
    const line: PostedOpportunity = { opportunityId, title: opportunity.title, createdAt: deps.now() };
    const opportunities: Opportunities = { ...store.opportunities, posted: [...store.opportunities.posted, line] };
    return { store: { keys, opportunities, sends: withSend(store.sends, entry) }, value: null };
  });
  if (!kept.ok) return kept;
  return firstTry(deps, opportunityId, onStage);
}

// ---- Editing and closing ---------------------------------------------------------------------------

/** This account's opportunity as the chain has it now, checked for a change: it must be this account's and open. */
async function ownNow(deps: OpportunityDeps, id: OpportunityId, forUpdate: boolean): Promise<{ ok: true; opportunity: ChainOpportunity } | { ok: false; reason: OpportunityRefusal }> {
  const read = await readOpportunity(deps.chain, deps.me.address, chainId(id));
  if (!read.ok) return { ok: false, reason: read.reason === "not_deployed" ? "not_live" : "chain_unreadable" };
  const o = read.value;
  if (o === null) return { ok: false, reason: "no_opportunity" };
  if (o.key.poster !== deps.me.address) return { ok: false, reason: "not_yours" };
  if (o.stored === "removed") return { ok: false, reason: "removed" };
  if (o.stored !== "open") return { ok: false, reason: "not_open" };
  // `update` refuses an expired opportunity; `close` takes one.
  if (forUpdate && o.status === "expired") return { ok: false, reason: "expired" };
  return { ok: true, opportunity: o };
}

export type EditOptions = {
  /** Make a new response key and send it, keeping every earlier one. */
  readonly newKey?: boolean;
};

/**
 * Changes an open opportunity: new words, facts and days, and the same response key or a new one.
 * The field of work stays as posted (`update` has no field input). Refused before Shield is asked:
 * no such opportunity of this account, not open, expired, its name no longer this account's
 * business name, a change already on its way; without a new key, no kept key is the one on chain;
 * with one, the opportunity already has the 16 keys the vault keeps.
 */
export async function editOpportunity(deps: OpportunityDeps, id: OpportunityId, opportunity: Opportunity, days: number, options: EditOptions = {}, onStage?: (stage: SendStage) => void): Promise<Done> {
  const who = whoRefusal(deps.me);
  if (who) return { ok: false, reason: who };
  if (!daysOk(days)) return { ok: false, reason: "bad_days" };
  if (!programsLive(deps.chain)) return { ok: false, reason: "not_live" };
  const measured = await measureBody(opportunity);
  if (!measured.ok) return { ok: false, reason: measured.reason };
  const now = await ownNow(deps, id, true);
  if (!now.ok) return now;
  const name = await nameStanding(deps);
  if (name !== "held") return { ok: false, reason: name };
  // The program checks the poster still holds the name the opportunity carries, which may differ from the one this account holds now.
  if (now.opportunity.business !== deps.me.name) return { ok: false, reason: "name_not_held" };
  const field = parseOpportunityField(now.opportunity.fieldOfWork);
  if (field === null) return { ok: false, reason: "bad_opportunity" };
  const baseUpdatedAt = now.opportunity.updatedAt;
  const onChainOffer = now.opportunity.responseOffer;
  const key = options.newKey ? await newResponseKey(deps.random) : null;
  const kept = await change(deps.session, async (store) => {
    if (sendFor(store.sends, id)) return { refused: "pending" };
    if (store.sends.entries.length >= MAX_SENDS) return { refused: "full" };
    let keys = store.keys;
    let keyIndex: number | null;
    if (key) {
      if (keyCount(keys, id) >= MAX_RESPONSE_KEYS) return { refused: "too_many_keys" };
      keyIndex = keyCount(keys, id);
      keys = withKey(keys, id, key);
    } else keyIndex = keyIndexOf(keys, id, onChainOffer);
    if (keyIndex === null) return { refused: "no_key" };
    const entry: SendEntry = {
      opportunityId: id,
      action: "update",
      business: deps.me.name,
      opportunity: opportunityOut({ ...opportunity, fieldOfWork: field }),
      days,
      keyIndex,
      status: "waiting",
      problem: null,
      detail: null,
      mayHaveLanded: false,
      lastTry: null,
      baseUpdatedAt,
      landBy: null,
      txIds: [],
      at: deps.now(),
    };
    const call = await callFor(entry, keys, 0);
    if (!call.ok) return { refused: call.reason };
    return { store: { ...store, keys, sends: withSend(store.sends, entry) }, value: null };
  });
  if (!kept.ok) return kept;
  return firstTry(deps, id, onStage);
}

/**
 * Closes an opportunity for good. Refused before Shield is asked: no such opportunity of this
 * account, it is not open (an expired one can be closed), a change already on its way. The keys and
 * the line stay, so responses to it can still be read.
 */
export async function closeOpportunity(deps: OpportunityDeps, id: OpportunityId, onStage?: (stage: SendStage) => void): Promise<Done> {
  const who = whoRefusal(deps.me);
  if (who) return { ok: false, reason: who };
  if (!programsLive(deps.chain)) return { ok: false, reason: "not_live" };
  const now = await ownNow(deps, id, false);
  if (!now.ok) return now;
  const kept = await change(deps.session, (store) => {
    if (sendFor(store.sends, id)) return { refused: "pending" };
    if (store.sends.entries.length >= MAX_SENDS) return { refused: "full" };
    const entry: SendEntry = {
      opportunityId: id,
      action: "close",
      business: deps.me.name,
      opportunity: null,
      days: null,
      keyIndex: null,
      status: "waiting",
      problem: null,
      detail: null,
      mayHaveLanded: false,
      lastTry: null,
      baseUpdatedAt: null,
      landBy: null,
      txIds: [],
      at: deps.now(),
    };
    return { store: { ...store, sends: withSend(store.sends, entry) }, value: null };
  });
  if (!kept.ok) return kept;
  return firstTry(deps, id, onStage);
}

// ---- Sending, trying again, giving up ------------------------------------------------------------

/** The lock an opportunity's sending and discarding hold, named for the opportunity. */
export const lockName = (id: OpportunityId): string => `kalux-opportunity-${id}`;

async function held<T extends { ok: boolean }>(deps: Pick<OpportunityDeps, "lock">, id: OpportunityId, run: () => Promise<T>): Promise<T | { ok: false; reason: "in_progress" }> {
  if (!deps.lock) return run();
  const h = await deps.lock(lockName(id), run);
  return h.held ? h.value : { ok: false, reason: "in_progress" };
}

/**
 * Whether an entry's change is on chain in `o` (the opportunity read, or null): a post whose
 * opportunity exists; an edit whose opportunity was changed after the edit was kept and reads as the
 * edit (words, facts, field, days and the key it carries); a close whose opportunity is no longer open.
 */
async function landedIn(keys: Keys | null, entry: SendEntry, o: ChainOpportunity | null): Promise<boolean> {
  if (entry.action === "post") return o !== null;
  if (o === null) return false;
  if (entry.action === "close") return o.stored !== "open";
  if (o.stored !== "open" || entry.baseUpdatedAt === null || o.updatedAt === entry.baseUpdatedAt) return false;
  if (entry.opportunity === null || entry.days === null || entry.keyIndex === null) return false;
  if (o.expiresAt - o.updatedAt !== entry.days * OPPORTUNITY_BLOCKS_PER_DAY) return false;
  if (keys) {
    const offer = keptOffer(keys, entry.opportunityId, entry.keyIndex);
    if (offer === null || !sameBytes(offer, o.responseOffer)) return false;
  }
  const read = await opportunityOf(o);
  return read !== null && sameOpportunity(read, entry.opportunity);
}

/** Whether an entry's change is already on chain. Null when the chain could not be read. */
export async function landed(deps: Pick<OpportunityDeps, "chain" | "me" | "session">, entry: SendEntry): Promise<boolean | null> {
  const read = await readOpportunity(deps.chain, deps.me.address, chainId(entry.opportunityId), { fresh: true });
  if (!read.ok) return null;
  const data = await loadOpportunityData(deps.session);
  return landedIn(data.ok ? data.store.keys : null, entry, read.value);
}

/**
 * Where a change that may have been sent stands, from the chain alone: "landed"; "never" (the chain
 * is more than SETTLED_BLOCKS past `landBy`, the change is not there, and for a post no transaction
 * id kept for it reads as accepted and a second reading agrees; or no try was ever handed to
 * Shield); "may_land" with the first height at which it can say "never"; "unbounded" when a try was
 * handed with no `landBy` kept. Null when the explorer could not be read.
 */
export type ChangeFate = { readonly kind: "landed" } | { readonly kind: "never" } | { readonly kind: "may_land"; readonly after: number } | { readonly kind: "unbounded" };

/** Whether a try of the entry was ever handed to Shield (and so may be on its way). */
const handed = (entry: SendEntry): boolean => entry.mayHaveLanded || entry.status === "asking" || entry.status === "given_up" || entry.lastTry !== null || entry.landBy !== null;

export async function changeFate(deps: Pick<OpportunityDeps, "chain" | "me" | "session">, entry: SendEntry): Promise<ChangeFate | null> {
  const fate = await fateOnce(deps, entry);
  if (fate === null || fate.kind !== "never" || !handed(entry) || entry.action !== "post") return fate;
  // "never" lets a post's response key be deleted, and it cannot be made again. So one absent read
  // is not taken alone: every transaction id Shield gave is looked up, then the chain read again.
  const ids = new Set(entry.txIds);
  if (entry.lastTry?.transactionId) ids.add(entry.lastTry.transactionId);
  for (const id of ids) {
    const tx = await deps.chain.explorer.transactionStatus(id, { fresh: true });
    if (!tx.ok) return null;
    if (tx.value.present && tx.value.status === "accepted") return { kind: "landed" };
  }
  return fateOnce(deps, entry);
}

async function fateOnce(deps: Pick<OpportunityDeps, "chain" | "me" | "session">, entry: SendEntry): Promise<ChangeFate | null> {
  const height = await deps.chain.explorer.latestHeight({ fresh: true });
  if (!height.ok) return null;
  const read = await readOpportunity(deps.chain, deps.me.address, chainId(entry.opportunityId), { fresh: true, height: height.value });
  if (!read.ok) return null;
  const data = await loadOpportunityData(deps.session);
  if (await landedIn(data.ok ? data.store.keys : null, entry, read.value)) return { kind: "landed" };
  if (!handed(entry)) return { kind: "never" };
  if (entry.landBy === null) return { kind: "unbounded" };
  const after = entry.landBy + SETTLED_BLOCKS;
  return height.value > after ? { kind: "never" } : { kind: "may_land", after: after + 1 };
}

/** Whether an entry is still where a try read it. */
const sameTry = (a: SendEntry, b: SendEntry): boolean =>
  a.action === b.action &&
  a.status === b.status &&
  a.problem === b.problem &&
  a.mayHaveLanded === b.mayHaveLanded &&
  a.landBy === b.landBy &&
  a.keyIndex === b.keyIndex &&
  a.txIds.length === b.txIds.length &&
  (a.lastTry === null ? b.lastTry === null : b.lastTry !== null && a.lastTry.at === b.lastTry.at && a.lastTry.transactionId === b.lastTry.transactionId);

/** The entry gone, and for an edit that landed the opportunity's line renamed. */
function finish(store: Store, entry: SendEntry): Store {
  let opportunities = store.opportunities;
  if (entry.action === "update" && entry.opportunity !== null) {
    const title = entry.opportunity.title;
    opportunities = { ...opportunities, posted: opportunities.posted.map((p) => (p.opportunityId === entry.opportunityId ? { ...p, title } : p)) };
  }
  return { ...store, opportunities, sends: withoutSend(store.sends, entry.opportunityId) };
}

/** What only the chain can say, checked again before each try. */
async function stillAllowed(deps: OpportunityDeps, entry: SendEntry): Promise<OpportunityRefusal | null> {
  if (entry.action === "post") {
    const standing = await readStanding(deps, entry.opportunityId);
    if (!standing.ok) return standing.reason;
    return postBlocked(standing.standing);
  }
  const now = await ownNow(deps, entry.opportunityId, entry.action === "update");
  if (!now.ok) return now.reason;
  if (entry.action === "update") {
    const name = await nameStanding(deps);
    if (name !== "held") return name;
    if (now.opportunity.business !== deps.me.name) return "name_not_held";
  }
  return null;
}

type DeliverOptions = { readonly checked?: boolean };

/**
 * The first try of an entry just kept. Once the entry is kept it is the change: the page shows it
 * under On their way, with Try again and Give up, and the form is not offered again, so a second
 * press never makes a second id and key. So a refusal from deliver (the height not read, say) is
 * written to the entry when no try of it was handed to Shield, and comes back as the entry's
 * outcome, not as a refusal of the form. Only an entry that is gone (`no_entry`) or a vault that does
 * not read (`damaged`) comes back as a refusal.
 */
async function firstTry(deps: OpportunityDeps, id: OpportunityId, onStage?: (stage: SendStage) => void): Promise<Done> {
  const done = await deliver(deps, id, onStage, { checked: true });
  if (done.ok || done.reason === "no_entry" || done.reason === "damaged") return done;
  const outcome: SendOutcome = { kind: "not_sent", problem: "refused", detail: done.reason };
  let entry: SendEntry | null = null;
  try {
    const marked = await change<SendEntry | null>(deps.session, (store) => {
      const now = sendFor(store.sends, id);
      // Another tab may have handed it to Shield meanwhile: then it is left as that tab has it.
      if (!now || now.status !== "waiting" || handed(now)) return { store, value: now ?? null };
      const failed: SendEntry = { ...now, status: "failed", problem: "refused", detail: done.reason };
      return { store: { ...store, sends: withSend(store.sends, failed) }, value: failed };
    });
    if (marked.ok) entry = marked.value;
  } catch {
    // the entry stays waiting; it is shown under On their way all the same
  }
  return { ok: true, opportunityId: id, outcome, entry };
}

/**
 * Hands an entry's call to the port and records how it ended. A first try comes straight from
 * postOpportunity, editOpportunity or closeOpportunity, which have just read the chain; a later try
 * (Try again) reads it again, and when an earlier try may have landed, first looks for it on chain
 * and by its transaction id. While that try may still reach a block it refuses (`still_pending`)
 * and signs nothing, until RESEND_WAIT_MS after Shield was asked or until the chain is past its last block.
 */
export async function deliver(deps: OpportunityDeps, id: OpportunityId, onStage?: (stage: SendStage) => void, options: DeliverOptions = {}): Promise<Done> {
  return held(deps, id, () => deliverHeld(deps, id, onStage, options));
}

async function deliverHeld(deps: OpportunityDeps, id: OpportunityId, onStage: ((stage: SendStage) => void) | undefined, options: DeliverOptions): Promise<Done> {
  const first = await loadOpportunityData(deps.session);
  if (!first.ok) return first;
  const entry = sendFor(first.store.sends, id);
  if (!entry) return { ok: false, reason: "no_entry" };
  if (entry.status === "given_up") return { ok: false, reason: "given_up" };
  if (!programsLive(deps.chain)) return { ok: false, reason: "not_live" };

  // An earlier try may be on chain already: then it is finished, and nothing is sent.
  if (entry.mayHaveLanded || entry.status === "asking" || entry.lastTry !== null) {
    const fate = await changeFate(deps, entry);
    if (fate === null) return { ok: false, reason: "chain_unreadable" };
    const on = fate.kind === "landed";
    const never = fate.kind === "never";
    const state = on || never || entry.lastTry === null ? null : await tryState(deps, entry.lastTry);
    if (!on && !never && entry.lastTry !== null && state === null) return { ok: false, reason: "chain_unreadable" };
    if (state === "on_its_way") return { ok: false, reason: "still_pending" };
    if (on || state === "accepted") {
      const done = await change(deps.session, (store) => {
        const now = sendFor(store.sends, id);
        return { store: now ? finish(store, now) : store, value: null };
      });
      return done.ok ? { ok: true, opportunityId: id, outcome: { kind: "on_chain" }, entry: null } : done;
    }
  }
  if (!options.checked) {
    const refusal = await stillAllowed(deps, entry);
    if (refusal) {
      await record(deps, id, { kind: "not_sent", problem: "refused", detail: refusal });
      return { ok: false, reason: refusal };
    }
  }

  // Every call names the last block it may land in, counted from the height now.
  const height = await deps.chain.explorer.latestHeight({ fresh: true });
  if (!height.ok) return { ok: false, reason: "chain_unreadable" };
  const validUntil = Math.min(height.value + POST_WINDOW_BLOCKS, 0xffff_ffff);

  const ready = await change<OpportunitiesCall>(deps.session, async (store) => {
    const now = sendFor(store.sends, id);
    if (!now) return { refused: "no_entry" };
    if (!sameTry(now, entry)) return { refused: "in_progress" };
    if (now.txIds.length >= MAX_TX_IDS) return { refused: "too_many_tries" };
    const call = await callFor(now, store.keys, validUntil);
    if (!call.ok) return { refused: call.reason };
    const landBy = Math.max(now.landBy ?? 0, validUntil);
    const asking: SendEntry = { ...now, status: "asking", problem: null, detail: null, lastTry: { at: deps.now(), transactionId: null }, landBy };
    return { store: { ...store, sends: withSend(store.sends, asking) }, value: call.call };
  });
  if (!ready.ok) return ready;
  let outcome: SendOutcome;
  try {
    outcome = await deps.port.send(ready.value, (stage) => {
      try {
        onStage?.(stage);
      } catch {
        // a display callback cannot stop a send
      }
    });
  } catch {
    outcome = { kind: "maybe", detail: "unexpected", transactionId: null };
  }
  let after: Awaited<ReturnType<typeof record>>;
  try {
    after = await record(deps, id, outcome);
  } catch {
    return { ok: true, opportunityId: id, outcome, entry: null };
  }
  if (!after.ok) return { ok: true, opportunityId: id, outcome, entry: null };
  return { ok: true, opportunityId: id, outcome, entry: after.value };
}

/** Writes how a try ended: on chain, the entry is finished; otherwise it stays, failed, with why. */
async function record(deps: Pick<OpportunityDeps, "session" | "now">, id: OpportunityId, outcome: SendOutcome) {
  return change<SendEntry | null>(deps.session, (store) => {
    const now = sendFor(store.sends, id);
    if (!now) return { store, value: null };
    if (outcome.kind === "on_chain") return { store: finish(store, now), value: null };
    const problem: OutboxProblem = outcome.kind === "not_sent" ? outcome.problem : "uncertain";
    const detail = outcome.kind === "not_sent" && problem === "refused" && /^[a-z_]{1,40}$/.test(outcome.detail) ? outcome.detail : null;
    // Only an id that reads as one is kept: the collection is read back strictly, and one bad id would make all of it unreadable.
    const txId = outcome.kind === "maybe" && isTransactionId(outcome.transactionId) ? outcome.transactionId : null;
    const lastTry: LastTry | null = outcome.kind === "maybe" ? { at: deps.now(), transactionId: txId } : null;
    const txIds = now.action === "post" && txId !== null && !now.txIds.includes(txId) && now.txIds.length < MAX_TX_IDS ? [...now.txIds, txId] : now.txIds;
    if (now.status === "given_up") {
      const keptEntry: SendEntry = { ...now, mayHaveLanded: true, lastTry: lastTry ?? now.lastTry, txIds };
      return { store: { ...store, sends: withSend(store.sends, keptEntry) }, value: keptEntry };
    }
    const failed: SendEntry = { ...now, status: "failed", problem, detail, mayHaveLanded: now.mayHaveLanded || outcome.kind === "maybe", lastTry, txIds };
    return { store: { ...store, sends: withSend(store.sends, failed) }, value: failed };
  });
}

/**
 * Gives up a change that has not landed. A post that surely was not sent is taken away whole: its
 * keys, its line and its entry. One that may have landed is looked for on chain first: on chain, it
 * is finished; shown never to land, taken away whole too; otherwise kept as given up, with its key
 * and line, and cleared later with `clearGivenUp`. An edit or a close surely not sent is taken away
 * at once, leaving the opportunity as the chain has it. One that may have been sent is kept until
 * the chain shows it landed (then it is finished) or never landed (then it is taken away): until
 * then it is refused (`may_still_land`, with the height from which it can be given up; `unbounded`
 * with no last block kept; `chain_unreadable`), since a given-up edit could still land over a newer
 * one and a given-up close could still close the opportunity for good. A key an edit made stays
 * kept, with the others. `kept` is true when a post's key and line stay.
 */
export async function discard(deps: OpportunityDeps, id: OpportunityId): Promise<{ ok: true; kept: boolean } | { ok: false; reason: OpportunityRefusal; after?: number }> {
  return held(deps, id, async (): Promise<{ ok: true; kept: boolean } | { ok: false; reason: OpportunityRefusal; after?: number }> => {
    const first = await loadOpportunityData(deps.session);
    if (!first.ok) return first;
    const entry = sendFor(first.store.sends, id);
    if (!entry) return { ok: true as const, kept: false };
    if (entry.status === "given_up") return { ok: true as const, kept: true };
    const maybe = entry.mayHaveLanded || entry.status === "asking";
    let on: boolean | null = false;
    let never = !maybe;
    if (maybe) {
      const fate = await changeFate(deps, entry);
      on = fate === null ? null : fate.kind === "landed";
      never = fate?.kind === "never";
      if (entry.action !== "post" && !on && !never) {
        if (fate === null) return { ok: false, reason: "chain_unreadable" };
        if (fate.kind === "may_land") return { ok: false, reason: "may_still_land", after: fate.after };
        return { ok: false, reason: "unbounded" };
      }
    }
    const done = await change<boolean>(deps.session, (store) => {
      const now = sendFor(store.sends, id);
      if (!now) return { store, value: false };
      if (!sameTry(now, entry)) return { refused: "in_progress" };
      if (on === true) return { store: finish(store, now), value: now.action === "post" };
      // Here an edit or a close was surely not sent, or the chain shows it never landed.
      if (now.action !== "post") return { store: { ...store, sends: withoutSend(store.sends, id) }, value: false };
      if (!never) return { store: { ...store, sends: withSend(store.sends, { ...now, status: "given_up", mayHaveLanded: true }) }, value: true };
      return { store: withoutPost(store, id), value: false };
    });
    return done.ok ? { ok: true as const, kept: done.value } : done;
  });
}

/** A post taken away whole: its keys, its line and its entry. Only for a post that never landed: its key was never on chain, so nothing was sealed to it. */
function withoutPost(store: Store, id: OpportunityId): Store {
  const opportunity = { ...store.keys.opportunity };
  const kemOpportunity = { ...store.keys.kemOpportunity };
  delete opportunity[id];
  delete kemOpportunity[id];
  return {
    keys: { ...store.keys, opportunity, kemOpportunity },
    opportunities: { ...store.opportunities, posted: store.opportunities.posted.filter((p) => p.opportunityId !== id) },
    sends: withoutSend(store.sends, id),
  };
}

export type Cleared = { readonly ok: true; readonly result: "cleared" | "landed" } | { readonly ok: false; readonly reason: OpportunityRefusal; readonly after?: number };

/**
 * Clears a given-up post once the chain shows it never landed: its keys, line and entry go, in one
 * transaction. Refused while any try may still land (`may_still_land`, with the height from which it
 * can be cleared), with no last block kept (`unbounded`), or when the chain cannot be read. If it
 * landed after all, it is finished instead and kept.
 */
export async function clearGivenUp(deps: OpportunityDeps, id: OpportunityId): Promise<Cleared> {
  return held(deps, id, async (): Promise<Cleared> => {
    const first = await loadOpportunityData(deps.session);
    if (!first.ok) return first;
    const entry = sendFor(first.store.sends, id);
    if (!entry) return { ok: false, reason: "no_entry" };
    if (entry.action !== "post" || entry.status !== "given_up") return { ok: false, reason: "not_given_up" };
    if (!programsLive(deps.chain)) return { ok: false, reason: "not_live" };
    const fate = await changeFate(deps, entry);
    if (fate === null) return { ok: false, reason: "chain_unreadable" };
    if (fate.kind === "may_land") return { ok: false, reason: "may_still_land", after: fate.after };
    if (fate.kind === "unbounded") return { ok: false, reason: "unbounded" };
    const done = await change<"cleared" | "landed">(deps.session, (store) => {
      const now = sendFor(store.sends, id);
      if (!now) return { refused: "no_entry" };
      if (!sameTry(now, entry)) return { refused: "in_progress" };
      if (fate.kind === "landed") return { store: finish(store, now), value: "landed" };
      return { store: withoutPost(store, id), value: "cleared" };
    });
    return done.ok ? { ok: true, result: done.value } : done;
  });
}

/**
 * Looks on chain for every change that may have landed while no page was watching, and finishes
 * those that did. Each is skipped while another tab holds its lock. Reads only; sends nothing.
 */
export async function settle(deps: OpportunityDeps): Promise<{ finished: number }> {
  const first = await loadOpportunityData(deps.session);
  if (!first.ok || !programsLive(deps.chain)) return { finished: 0 };
  let finished = 0;
  for (const entry of first.store.sends.entries) {
    if (!(entry.mayHaveLanded || entry.status === "asking" || entry.status === "waiting")) continue;
    const r = await held(deps, entry.opportunityId, async () => {
      const on = await landed(deps, entry);
      if (on !== true) return { ok: true as const, done: false };
      const done = await change(deps.session, (store) => {
        const now = sendFor(store.sends, entry.opportunityId);
        return { store: now ? finish(store, now) : store, value: null };
      });
      return { ok: true as const, done: done.ok };
    });
    if (r.ok && "done" in r && r.done) finished++;
  }
  return { finished };
}
