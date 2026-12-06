// A business posts, edits and closes a job: each as one function over the vault, the jobs port
// (the wallet's one write path) and chain's readers. Every change to what the account keeps is one
// vault transaction: read, decide, write. Waiting on the explorer or Shield happens between
// transactions, never inside one.
//
// Posting. The form's posting is checked by core; the chain is read for what only the chain knows
// and the program would refuse after the fee is paid: the business name must be held by this
// account and be a business's, the posting fee setting must be 0, and the account must be below
// the cap of open postings (counting its posts still on their way). Then a fresh posting id and a
// fresh hybrid hiring key are made: a P-256 pair (its public key goes in the body and in
// `hiring_key`) and a 64-byte ML-KEM-768 seed (its encapsulation key goes in `hiring_kem`,
// algorithm 1). Both private halves, the posting's line in core's `postings` and the send entry are
// written in one vault transaction BEFORE Shield is asked, so an application sealed to the key can
// always be opened, even when the page goes away while Shield is asking.
//
// A failed send. Nothing is on chain, and the posting is not shown on the board. The entry stays,
// with its id, its key and why it failed: Try again sends the same posting under the same id and
// key. Discarding it deletes the seeds, the posting's line and the entry, in one transaction,
// unless the send may have landed (Shield did not say, or the page went away while it asked): then
// the chain is read, and the entry is kept as given up, with the seeds and the line, since a
// posting on chain may receive applications.
//
// Never landed. Every post names the last block it may land in (`valid_until`, POST_WINDOW_BLOCKS
// after the height read before Shield is asked; kalux_jobs_v1 refuses it in a later block), and
// the entry keeps the highest of these (`landBy`) before Shield is asked. Once the chain is
// SETTLED_BLOCKS past that block and the posting is not there, no try of it can land: a given-up
// post can then be cleared, seeds, line and entry (`clearGivenUp`), and Try again may send at once.
//
// Editing keeps the hiring key. The program lets `update` replace both halves, but this app always
// sends the same key again (rebuilt from the kept public key and seed), so applications sealed
// before and after an edit open with the same seeds, and no old seed has to be kept apart. A device
// without the key cannot edit.
//
// Closing is public and permanent: the program has no way to open a closed posting again. The
// hiring key and the posting's line stay in the vault, so applications that arrived before the
// close, or that another app sends after it, can still be opened and read.

import {
  type JobPosting,
  type Keys,
  type LocalId,
  MAX_MY_POSTINGS,
  type MyPosting,
  type MyPostings,
  type PostingId,
  emptyKeys,
  encodePostingBody,
  localIdFrom,
  postingIdFrom,
  readCollection,
} from "@kalux/core";
import {
  BLOCKS_PER_DAY,
  type ChainBody,
  type ChainContext,
  type ChainPosting,
  JOBS_PROGRAM,
  type JobsCall,
  NAMES_PROGRAM,
  closeInputs,
  postInputs,
  preparePostingBody,
  programTable,
  readJobSettings,
  readOpenCount,
  readPosting,
  updateInputs,
} from "@kalux/chain";
import { KEM_SEED_BYTES, exportKeyPair, fromBase64Url, fromHex, generateKeyPair, hybridOffer, toBase64Url } from "@kalux/crypto";
import type { VaultSession, VaultTransaction } from "@kalux/vault";
import type { HoldLock } from "../locks/hold";
import type { Me, NameLookup } from "../messages/incoming";
import type { OutboxProblem } from "../messages/outbox";
import type { JobsPort, SendOutcome, SendStage } from "./jobs_port";
import { type LastTry, MAX_SENDS, MAX_TX_IDS, SENDS_COLLECTION, type SendAction, type SendEntry, type Sends, parseSends, postingOut, postsOnTheirWay, sendFor, withSend, withoutSend } from "./sending";

export const KEYS_COLLECTION = "keys";
export const POSTINGS_COLLECTION = "postings";
/** The days a posting stays open when the form does not say: the most the program allows. */
export const DEFAULT_DAYS = 30;
export const MAX_DAYS = 30;
/**
 * How long after Shield was asked, or answered without saying how a try ended, Try again waits
 * before it may sign the same change again, unless the chain says how that try ended first. This
 * app's own choice, not a property of the network: a transaction Shield sent may still be on its way
 * to a block, and a second copy of it costs a second fee.
 */
export const RESEND_WAIT_MS = 15 * 60_000;
/**
 * How many blocks after the height read before Shield is asked a post may land: its `valid_until`.
 * About an hour at the program's 3 seconds a block (more if blocks come more slowly). A post that
 * Shield takes longer than that to send is refused on chain, and its fee is still paid. This app's
 * choice.
 */
export const POST_WINDOW_BLOCKS = 1_200;
/**
 * How far past a post's last block the chain must be before its absence counts as never landed:
 * room for an explorer whose mappings trail the height it reports. This app's choice.
 */
export const SETTLED_BLOCKS = 100;

export type PostDeps = {
  readonly session: Pick<VaultSession, "transaction">;
  readonly me: Me;
  /** Where the jobs and names programs are read from (and whether they are in the table). */
  readonly chain: ChainContext;
  readonly jobs: JobsPort;
  readonly lookup: NameLookup;
  readonly now: () => number;
  /** Random bytes from the platform's cryptographic source. */
  readonly random: (length: number) => Uint8Array;
  /**
   * Keeps two tabs from sending, discarding or clearing the same posting's change at once
   * (`../locks/hold.ts`). Without one (some tests) only the check in the transaction that marks the
   * entry "asking" stops a second tab.
   */
  readonly lock?: HoldLock;
};

/** Why nothing was sent. Each is decided before Shield is asked. */
export type PostRefusal =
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
  | "bad_posting"
  | "location_required"
  | "body_too_long"
  | "bad_days"
  | "pending"
  | "in_progress"
  | "no_posting"
  | "not_yours"
  | "not_open"
  | "expired"
  | "removed"
  | "no_key"
  | "damaged"
  | "no_entry"
  | "still_pending"
  | "given_up"
  | "may_still_land"
  | "unbounded"
  | "not_given_up"
  | "too_many_tries";

export type Done =
  | { readonly ok: true; readonly postingId: PostingId; readonly outcome: SendOutcome; readonly entry: SendEntry | null }
  | { readonly ok: false; readonly reason: PostRefusal };

// ---- The working copy --------------------------------------------------------------------------

export type Store = { readonly keys: Keys; readonly postings: MyPostings; readonly sends: Sends };
type StoreRead = { readonly ok: true; readonly store: Store } | { readonly ok: false; readonly reason: "damaged" };

async function readStore(tx: Pick<VaultTransaction, "read">): Promise<StoreRead> {
  let keys = emptyKeys();
  const rawKeys = await tx.read(KEYS_COLLECTION);
  if (rawKeys !== undefined) {
    const r = readCollection(KEYS_COLLECTION, rawKeys);
    if (!r.ok || r.value.kind !== "keys") return { ok: false, reason: "damaged" };
    keys = r.value.value;
  }
  let postings: MyPostings = { v: 1, entries: [] };
  const rawPostings = await tx.read(POSTINGS_COLLECTION);
  if (rawPostings !== undefined) {
    const r = readCollection(POSTINGS_COLLECTION, rawPostings);
    if (!r.ok || r.value.kind !== "postings") return { ok: false, reason: "damaged" };
    postings = r.value.value;
  }
  const sends = parseSends(await tx.read(SENDS_COLLECTION));
  if (sends === null) return { ok: false, reason: "damaged" };
  return { ok: true, store: { keys, postings, sends } };
}

function writeStore(tx: Pick<VaultTransaction, "write">, before: Store, after: Store): void {
  if (after.keys !== before.keys) tx.write(KEYS_COLLECTION, after.keys);
  if (after.postings !== before.postings) tx.write(POSTINGS_COLLECTION, after.postings);
  if (after.sends !== before.sends) tx.write(SENDS_COLLECTION, after.sends);
}

type Work<T> = { readonly store: Store; readonly value: T } | { readonly refused: PostRefusal };

async function change<T>(session: PostDeps["session"], fn: (store: Store) => Work<T> | Promise<Work<T>>): Promise<{ ok: true; value: T } | { ok: false; reason: PostRefusal }> {
  return session.transaction(async (tx) => {
    const read = await readStore(tx);
    if (!read.ok) return { ok: false as const, reason: read.reason };
    const out = await fn(read.store);
    if ("refused" in out) return { ok: false as const, reason: out.refused };
    writeStore(tx, read.store, out.store);
    return { ok: true as const, value: out.value };
  });
}

/** What the posting pages show of the vault, read once. Nothing is written. */
export async function loadPostData(session: PostDeps["session"]): Promise<StoreRead> {
  return session.transaction((tx) => readStore(tx));
}

/** Whether this account keeps both halves of a posting's hiring key. */
export const hasKey = (keys: Keys, postingId: PostingId): boolean => postingId in keys.hiring && postingId in keys.kemHiring;

const newLocalId = (random: PostDeps["random"]): LocalId => {
  for (;;) {
    const id = localIdFrom(random(16));
    if (id.ok) return id.value;
  }
};

const newPostingId = (random: PostDeps["random"]): PostingId => {
  for (;;) {
    const id = postingIdFrom(random(31));
    if (id.ok) return id.value;
  }
};

const programsLive = (chain: ChainContext): boolean => {
  const table = chain.table ?? programTable(chain.explorer.network);
  return table[JOBS_PROGRAM].present && table[NAMES_PROGRAM].present;
};

// ---- What the chain says before anything is signed ------------------------------------------------

export type NameStanding = "held" | "name_not_held" | "person_name" | "name_unchecked";

/** Whether this account's business name is held by it, on chain, as a business's name. */
export async function nameStanding(deps: Pick<PostDeps, "me" | "lookup">): Promise<NameStanding> {
  let owner: Awaited<ReturnType<NameLookup>>;
  try {
    owner = await deps.lookup(deps.me.name);
  } catch {
    return "name_unchecked";
  }
  if (owner === "unreadable") return "name_unchecked";
  if (owner === null || owner.address !== deps.me.address) return "name_not_held";
  return owner.kind === "business" ? "held" : "person_name";
}

export type Standing = {
  /** The cap of open postings one account may hold. */
  readonly openCap: number;
  /** Open postings on chain (expired ones count until they are closed). */
  readonly openOnChain: number;
  /** Posts kept here that may still land. */
  readonly onTheirWay: number;
  /** The posting fee setting; posting runs only while it is 0. */
  readonly postingFee: bigint;
  readonly name: NameStanding;
};

/** The cap, the count against it, the fee setting and the name, read from the chain. */
export async function readStanding(deps: Pick<PostDeps, "me" | "lookup" | "chain" | "session">, except?: PostingId): Promise<{ ok: true; standing: Standing } | { ok: false; reason: "not_live" | "chain_unreadable" | "damaged" }> {
  if (!programsLive(deps.chain)) return { ok: false, reason: "not_live" };
  const [settings, open, name, data] = await Promise.all([readJobSettings(deps.chain), readOpenCount(deps.chain, deps.me.address), nameStanding(deps), loadPostData(deps.session)]);
  if (!data.ok) return { ok: false, reason: "damaged" };
  if (!settings.ok || !open.ok) return { ok: false, reason: settings.ok || settings.reason !== "not_deployed" ? "chain_unreadable" : "not_live" };
  return {
    ok: true,
    standing: { openCap: settings.value.openCap, openOnChain: open.value, onTheirWay: postsOnTheirWay(data.store.sends, except), postingFee: settings.value.postingFee, name },
  };
}

/** Why a new posting may not be sent now, from the standing; null when it may. */
export function postBlocked(standing: Standing): PostRefusal | null {
  if (standing.name !== "held") return standing.name;
  if (standing.postingFee !== 0n) return "fee_not_zero";
  if (standing.openOnChain + standing.onTheirWay >= standing.openCap) return "over_cap";
  return null;
}

function whoRefusal(me: Me): PostRefusal | null {
  if (me.kind !== "business") return "not_a_business";
  if (!me.name) return "no_name";
  return null;
}

// ---- The calls --------------------------------------------------------------------------------

/** A posting P-256 key used only to measure a body before its real key is made: P-256's base point. */
const MEASURE_KEY = fromHex("036b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296") as Uint8Array;

/** The posting's body, packed as the program holds it, under `hiringKey`. */
async function bodyFor(posting: JobPosting, hiringKey: Uint8Array): Promise<{ ok: true; body: ChainBody } | { ok: false; reason: "bad_posting" | "body_too_long" }> {
  const bytes = encodePostingBody({ hiringKey, title: posting.title, location: posting.location, description: posting.description });
  if (!bytes.ok) return { ok: false, reason: "bad_posting" };
  const body = await preparePostingBody(bytes.value);
  return body.ok ? { ok: true, body: body.value } : { ok: false, reason: body.reason === "body_too_long" ? "body_too_long" : "bad_posting" };
}

/** How many of the program's 1,488 bytes the posting's body takes once packed (its real hiring key is the same size). */
export async function measureBody(posting: JobPosting): Promise<{ ok: true; bytes: number } | { ok: false; reason: "bad_posting" | "body_too_long" }> {
  const made = await bodyFor(posting, MEASURE_KEY);
  return made.ok ? { ok: true, bytes: made.body.length } : made;
}

const callRefusal = (reason: string): PostRefusal =>
  reason === "location_required" ? "location_required" : reason === "body_too_long" ? "body_too_long" : reason === "bad_days" ? "bad_days" : reason === "bad_name" ? "no_name" : "bad_posting";

/** The whole hybrid hiring key kept for a posting, rebuilt from its public key and seed. */
function keptOffer(keys: Keys, postingId: PostingId): { publicKey: Uint8Array; offer: Uint8Array } | null {
  const pair = keys.hiring[postingId];
  const seedText = keys.kemHiring[postingId];
  if (!pair || !seedText) return null;
  const publicKey = fromBase64Url(pair.publicKey);
  const seed = fromBase64Url(seedText);
  if (!publicKey || !seed || seed.length !== KEM_SEED_BYTES) return null;
  try {
    return { publicKey, offer: hybridOffer(publicKey, seed) };
  } catch {
    return null;
  } finally {
    seed.fill(0);
  }
}

/**
 * The call an entry sends: built again from what is kept, so every try sends the same posting under
 * the same key. A post lands no later than `validUntil`.
 */
async function callFor(entry: SendEntry, keys: Keys, validUntil: number): Promise<{ ok: true; call: JobsCall } | { ok: false; reason: PostRefusal }> {
  if (entry.action === "close") {
    const c = closeInputs(entry.postingId);
    return c.ok ? { ok: true, call: c.value } : { ok: false, reason: "bad_posting" };
  }
  const kept = keptOffer(keys, entry.postingId);
  if (kept === null || entry.posting === null || entry.days === null) return { ok: false, reason: "no_key" };
  const made = await bodyFor(entry.posting, kept.publicKey);
  if (!made.ok) return made;
  const c =
    entry.action === "post"
      ? postInputs(entry.postingId, entry.business, entry.posting, made.body, kept.offer, entry.days, validUntil)
      : updateInputs(entry.postingId, entry.posting, made.body, kept.offer, entry.days);
  return c.ok ? { ok: true, call: c.value } : { ok: false, reason: callRefusal(c.reason) };
}

// ---- Posting ----------------------------------------------------------------------------------

/**
 * Posts a new job. Refused before anything is made or kept: the account is not a business or has no
 * name; the programs are not live; the form's posting does not check, or does not fit; the chain
 * says the name is not this account's business name, the fee setting is not 0, or the account is at
 * its cap. Otherwise the id and the hybrid hiring key are made, kept with the posting, and only then
 * is Shield asked.
 */
export async function postJob(deps: PostDeps, posting: JobPosting, days: number, onStage?: (stage: SendStage) => void): Promise<Done> {
  const who = whoRefusal(deps.me);
  if (who) return { ok: false, reason: who };
  if (!Number.isSafeInteger(days) || days < 1 || days > MAX_DAYS) return { ok: false, reason: "bad_days" };
  if (!programsLive(deps.chain)) return { ok: false, reason: "not_live" };
  const measured = await measureBody(posting);
  if (!measured.ok) return { ok: false, reason: measured.reason };
  const standing = await readStanding(deps);
  if (!standing.ok) return { ok: false, reason: standing.reason };
  const blocked = postBlocked(standing.standing);
  if (blocked) return { ok: false, reason: blocked };

  // The hybrid hiring key: a P-256 pair that can be saved, and an ML-KEM-768 seed.
  const pair = await generateKeyPair("storable");
  const saved = await exportKeyPair(pair);
  const seed = deps.random(KEM_SEED_BYTES);
  try {
    const postingId = newPostingId(deps.random);
    const offer = hybridOffer(saved.publicKey, seed);
    const made = await bodyFor(posting, saved.publicKey);
    if (!made.ok) return made;
    // Checked here with no bound; each try is sent with its own (deliver).
    const call = postInputs(postingId, deps.me.name, posting, made.body, offer, days, 0);
    if (!call.ok) return { ok: false, reason: callRefusal(call.reason) };
    const entry: SendEntry = { postingId, action: "post", business: deps.me.name, posting: postingOut(posting), days, status: "waiting", problem: null, detail: null, mayHaveLanded: false, lastTry: null, baseUpdatedAt: null, landBy: null, txIds: [], at: deps.now() };
    const kept = await change(deps.session, (store) => {
      if (store.sends.entries.length >= MAX_SENDS || store.postings.entries.length >= MAX_MY_POSTINGS || Object.keys(store.keys.hiring).length >= MAX_MY_POSTINGS) return { refused: "full" };
      // A post made in another tab meanwhile may have reached the cap.
      if (standing.standing.openOnChain + postsOnTheirWay(store.sends) >= standing.standing.openCap) return { refused: "over_cap" };
      if (postingId in store.keys.hiring || store.postings.entries.some((p) => p.postingId === postingId)) return { refused: "full" };
      const keys: Keys = {
        ...store.keys,
        hiring: { ...store.keys.hiring, [postingId]: { publicKey: toBase64Url(saved.publicKey), scalar: toBase64Url(saved.scalar) } },
        kemHiring: { ...store.keys.kemHiring, [postingId]: toBase64Url(seed) },
      };
      const line: MyPosting = { ref: newLocalId(deps.random), postingId, title: posting.title, createdAt: deps.now() };
      const postings: MyPostings = { v: 1, entries: [...store.postings.entries, line] };
      return { store: { keys, postings, sends: withSend(store.sends, entry) }, value: null };
    });
    if (!kept.ok) return kept;
    return deliver(deps, postingId, onStage, { checked: true });
  } finally {
    saved.scalar.fill(0);
    seed.fill(0);
  }
}

// ---- Editing and closing ---------------------------------------------------------------------------

/** This account's posting as the chain has it now, checked for a change: it must be this account's and open. */
async function ownPostingNow(deps: PostDeps, postingId: PostingId, forUpdate: boolean): Promise<{ ok: true; posting: ChainPosting } | { ok: false; reason: PostRefusal }> {
  const read = await readPosting(deps.chain, deps.me.address, postingId);
  if (!read.ok) return { ok: false, reason: read.reason === "not_deployed" ? "not_live" : "chain_unreadable" };
  const p = read.value;
  if (p === null) return { ok: false, reason: "no_posting" };
  if (p.key.poster !== deps.me.address) return { ok: false, reason: "not_yours" };
  if (p.stored === "removed") return { ok: false, reason: "removed" };
  if (p.stored !== "open") return { ok: false, reason: "not_open" };
  // `update` refuses an expired posting; `close` takes one.
  if (forUpdate && p.status === "expired") return { ok: false, reason: "expired" };
  return { ok: true, posting: p };
}

/**
 * Changes an open posting: new words, facts and days, the same hiring key. Refused before Shield is
 * asked: no such posting of this account, not open, expired, its name no longer this account's
 * business name, no hiring key on this device, a change already on its way.
 */
export async function editJob(deps: PostDeps, postingId: PostingId, posting: JobPosting, days: number, onStage?: (stage: SendStage) => void): Promise<Done> {
  const who = whoRefusal(deps.me);
  if (who) return { ok: false, reason: who };
  if (!Number.isSafeInteger(days) || days < 1 || days > MAX_DAYS) return { ok: false, reason: "bad_days" };
  if (!programsLive(deps.chain)) return { ok: false, reason: "not_live" };
  const measured = await measureBody(posting);
  if (!measured.ok) return { ok: false, reason: measured.reason };
  const now = await ownPostingNow(deps, postingId, true);
  if (!now.ok) return now;
  const name = await nameStanding(deps);
  if (name !== "held") return { ok: false, reason: name };
  // The program checks the poster still holds the name the posting carries, which may differ from the one this account holds now.
  if (now.posting.business !== deps.me.name) return { ok: false, reason: "name_not_held" };
  // The height the edit is kept against: the edit is on chain only once the posting's updated_at moves past it.
  const baseUpdatedAt = now.posting.updatedAt;
  const kept = await change(deps.session, async (store) => {
    if (sendFor(store.sends, postingId)) return { refused: "pending" };
    if (store.sends.entries.length >= MAX_SENDS) return { refused: "full" };
    if (!hasKey(store.keys, postingId)) return { refused: "no_key" };
    const entry: SendEntry = { postingId, action: "update", business: deps.me.name, posting: postingOut(posting), days, status: "waiting", problem: null, detail: null, mayHaveLanded: false, lastTry: null, baseUpdatedAt, landBy: null, txIds: [], at: deps.now() };
    const call = await callFor(entry, store.keys, 0);
    if (!call.ok) return { refused: call.reason };
    return { store: { ...store, sends: withSend(store.sends, entry) }, value: null };
  });
  if (!kept.ok) return kept;
  return deliver(deps, postingId, onStage, { checked: true });
}

/**
 * Closes a posting for good. Refused before Shield is asked: no such posting of this account, it is
 * not open (an expired one can be closed), a change already on its way. The hiring key and the
 * posting's line stay, so applications to it can still be read.
 */
export async function closeJob(deps: PostDeps, postingId: PostingId, onStage?: (stage: SendStage) => void): Promise<Done> {
  const who = whoRefusal(deps.me);
  if (who) return { ok: false, reason: who };
  if (!programsLive(deps.chain)) return { ok: false, reason: "not_live" };
  const now = await ownPostingNow(deps, postingId, false);
  if (!now.ok) return now;
  const kept = await change(deps.session, (store) => {
    if (sendFor(store.sends, postingId)) return { refused: "pending" };
    if (store.sends.entries.length >= MAX_SENDS) return { refused: "full" };
    const entry: SendEntry = { postingId, action: "close", business: deps.me.name, posting: null, days: null, status: "waiting", problem: null, detail: null, mayHaveLanded: false, lastTry: null, baseUpdatedAt: null, landBy: null, txIds: [], at: deps.now() };
    return { store: { ...store, sends: withSend(store.sends, entry) }, value: null };
  });
  if (!kept.ok) return kept;
  return deliver(deps, postingId, onStage, { checked: true });
}

// ---- Sending, trying again, giving up ------------------------------------------------------------

/** The lock a posting's sending and discarding hold, named for the posting. */
export const lockName = (postingId: PostingId): string => `kalux-post-${postingId}`;

async function held<T extends { ok: boolean }>(deps: Pick<PostDeps, "lock">, postingId: PostingId, run: () => Promise<T>): Promise<T | { ok: false; reason: "in_progress" }> {
  if (!deps.lock) return run();
  const h = await deps.lock(lockName(postingId), run);
  return h.held ? h.value : { ok: false, reason: "in_progress" };
}

const sameText = (a: JobPosting, b: JobPosting) =>
  a.title === b.title &&
  a.location === b.location &&
  a.description === b.description &&
  a.fieldOfWork === b.fieldOfWork &&
  a.jobKind === b.jobKind &&
  a.placeType === b.placeType &&
  a.pay.type === b.pay.type &&
  a.pay.currency === b.pay.currency &&
  a.pay.minCents === b.pay.minCents &&
  a.pay.maxCents === b.pay.maxCents;

/**
 * Whether an entry's change is already on chain: a post whose posting exists; an edit whose posting
 * was changed after the edit was kept (its updated_at moved) and reads as the edit, words, facts,
 * pay and days; a close whose posting is no longer open. Null when the chain could not be read.
 *
 * An edit is not told by its words alone: a renewal keeps the words and changes only the days, so
 * the words match before it lands. A posting no longer open does not have the edit either: the
 * pre-send check then says why it cannot be sent.
 */
export async function landed(deps: Pick<PostDeps, "chain" | "me">, entry: SendEntry): Promise<boolean | null> {
  const read = await readPosting(deps.chain, deps.me.address, entry.postingId);
  if (!read.ok) return null;
  const p = read.value;
  if (entry.action === "post") return p !== null;
  if (p === null) return false;
  if (entry.action === "close") return p.stored !== "open";
  if (p.stored !== "open" || entry.baseUpdatedAt === null || p.updatedAt === entry.baseUpdatedAt) return false;
  if (entry.posting === null || entry.days === null || p.expiresAt - p.updatedAt !== entry.days * BLOCKS_PER_DAY) return false;
  const { title, location, description, fieldOfWork, jobKind, placeType, pay } = p.posting;
  return sameText(entry.posting, { title, location, description, fieldOfWork, jobKind, placeType, pay });
}

export type TryState = "accepted" | "rejected" | "on_its_way" | "over";

/**
 * Where an earlier try that may still land stands. With its transaction id, the explorer says
 * whether it is in a block, accepted or rejected. Not in a block (or no id): "on_its_way" until
 * RESEND_WAIT_MS after the try, then "over". Null when the explorer could not be read.
 */
export async function tryState(deps: Pick<PostDeps, "chain" | "now">, lastTry: LastTry): Promise<TryState | null> {
  if (lastTry.transactionId !== null) {
    const read = await deps.chain.explorer.transactionStatus(lastTry.transactionId, { fresh: true });
    if (!read.ok) return null;
    if (read.value.present) return read.value.status === "accepted" ? "accepted" : "rejected";
  }
  return deps.now() - lastTry.at < RESEND_WAIT_MS ? "on_its_way" : "over";
}

/**
 * Where a post that may have been sent stands, from the chain alone:
 *   - "landed": the posting is on chain;
 *   - "never": the chain is more than SETTLED_BLOCKS past `landBy`, the last block any of its tries
 *     may land in, the posting is not there (read after that height, fresh, twice), and no
 *     transaction id kept for it reads as accepted; or no try of it was ever handed to Shield: no
 *     try of it can land now or later;
 *   - "may_land": not on chain yet, and a try may still land; `after` is the first height at which
 *     the chain can say "never";
 *   - "unbounded": a try was handed to Shield with no `landBy` kept (an entry kept before the bound
 *     existed): the chain can show it landed, never that it will not.
 * Null when the explorer could not be read.
 */
export type PostFate = { readonly kind: "landed" } | { readonly kind: "never" } | { readonly kind: "may_land"; readonly after: number } | { readonly kind: "unbounded" };

/** Whether a try of the entry was ever handed to Shield (and so may be on its way). */
const handed = (entry: SendEntry): boolean => entry.mayHaveLanded || entry.status === "asking" || entry.status === "given_up" || entry.lastTry !== null || entry.landBy !== null;

export async function postFate(deps: Pick<PostDeps, "chain" | "me">, entry: SendEntry): Promise<PostFate | null> {
  const fate = await fateFromPosting(deps, entry);
  if (fate === null || fate.kind !== "never" || !handed(entry)) return fate;
  // "never" lets the hiring key be deleted, and it cannot be made again. So one absent read is not
  // taken alone: every transaction id Shield gave for a try is looked up, and one the explorer shows
  // accepted means the post landed, whatever the posting read said. Then the height and the posting
  // are read a second time, and both reads must say "never".
  const ids = new Set(entry.txIds);
  if (entry.lastTry?.transactionId) ids.add(entry.lastTry.transactionId);
  for (const id of ids) {
    const tx = await deps.chain.explorer.transactionStatus(id, { fresh: true });
    if (!tx.ok) return null;
    if (tx.value.present && tx.value.status === "accepted") return { kind: "landed" };
  }
  return fateFromPosting(deps, entry);
}

/** One reading of postFate from the posting alone. */
async function fateFromPosting(deps: Pick<PostDeps, "chain" | "me">, entry: SendEntry): Promise<PostFate | null> {
  // The height first: the posting is then read as the chain holds it at that height or later.
  const height = await deps.chain.explorer.latestHeight({ fresh: true });
  if (!height.ok) return null;
  const read = await readPosting(deps.chain, deps.me.address, entry.postingId, { fresh: true, height: height.value });
  if (!read.ok) return null;
  if (read.value !== null) return { kind: "landed" };
  if (!handed(entry)) return { kind: "never" };
  if (entry.landBy === null) return { kind: "unbounded" };
  const after = entry.landBy + SETTLED_BLOCKS;
  return height.value > after ? { kind: "never" } : { kind: "may_land", after: after + 1 };
}

/** Whether an entry is still where a try read it: another tab that marked it "asking", or ended a try, since changed it. */
const sameTry = (a: SendEntry, b: SendEntry): boolean =>
  a.action === b.action &&
  a.status === b.status &&
  a.problem === b.problem &&
  a.mayHaveLanded === b.mayHaveLanded &&
  a.landBy === b.landBy &&
  a.txIds.length === b.txIds.length &&
  (a.lastTry === null ? b.lastTry === null : b.lastTry !== null && a.lastTry.at === b.lastTry.at && a.lastTry.transactionId === b.lastTry.transactionId);

/** The entry gone, and for an edit that landed the posting's line renamed. */
function finish(store: Store, entry: SendEntry): Store {
  let postings = store.postings;
  if (entry.action === "update" && entry.posting !== null) {
    const title = entry.posting.title;
    postings = { v: 1, entries: postings.entries.map((p) => (p.postingId === entry.postingId ? { ...p, title } : p)) };
  }
  return { ...store, postings, sends: withoutSend(store.sends, entry.postingId) };
}

/** What only the chain can say, checked again before each try: the name, the fee, the cap, the posting's state. */
async function stillAllowed(deps: PostDeps, entry: SendEntry): Promise<PostRefusal | null> {
  if (entry.action === "post") {
    const standing = await readStanding(deps, entry.postingId);
    if (!standing.ok) return standing.reason;
    return postBlocked(standing.standing);
  }
  const now = await ownPostingNow(deps, entry.postingId, entry.action === "update");
  if (!now.ok) return now.reason;
  if (entry.action === "update") {
    const name = await nameStanding(deps);
    if (name !== "held") return name;
    if (now.posting.business !== deps.me.name) return "name_not_held";
  }
  return null;
}

type DeliverOptions = { readonly checked?: boolean };

/**
 * Hands an entry's call to the jobs port and records how it ended. A first try comes straight from
 * postJob, editJob or closeJob, which have just read the chain; a later try (Try again) reads it
 * again, and when an earlier try may have landed, first looks for it on chain and, by its
 * transaction id when Shield gave one, in the explorer. While that try may still reach a block it
 * refuses (`still_pending`) and signs nothing, until RESEND_WAIT_MS after Shield was asked; after
 * that a second copy can be sent, and if the first still lands, its fee is paid twice.
 */
export async function deliver(deps: PostDeps, postingId: PostingId, onStage?: (stage: SendStage) => void, options: DeliverOptions = {}): Promise<Done> {
  return held(deps, postingId, () => deliverHeld(deps, postingId, onStage, options));
}

async function deliverHeld(deps: PostDeps, postingId: PostingId, onStage: ((stage: SendStage) => void) | undefined, options: DeliverOptions): Promise<Done> {
  const first = await loadPostData(deps.session);
  if (!first.ok) return first;
  const entry = sendFor(first.store.sends, postingId);
  if (!entry) return { ok: false, reason: "no_entry" };
  // A given-up post is never sent again: it is cleared, or it lands.
  if (entry.status === "given_up") return { ok: false, reason: "given_up" };
  if (!programsLive(deps.chain)) return { ok: false, reason: "not_live" };

  // An earlier try may be on chain already: then it is finished, and nothing is sent.
  if (entry.mayHaveLanded || entry.status === "asking" || entry.lastTry !== null) {
    let on: boolean | null;
    // For a post with its last block kept, the chain can also say that no try of it can land.
    let never = false;
    if (entry.action === "post" && entry.landBy !== null) {
      const fate = await postFate(deps, entry);
      on = fate === null ? null : fate.kind === "landed";
      never = fate?.kind === "never";
    } else on = await landed(deps, entry);
    if (on === null) return { ok: false, reason: "chain_unreadable" };
    // Not on chain yet: the last try may still be on its way to a block. Its transaction is looked
    // up when Shield gave its id; while it may still land, nothing is signed again.
    const state = on || never || entry.lastTry === null ? null : await tryState(deps, entry.lastTry);
    if (!on && !never && entry.lastTry !== null && state === null) return { ok: false, reason: "chain_unreadable" };
    if (state === "on_its_way") return { ok: false, reason: "still_pending" };
    if (on || state === "accepted") {
      const done = await change(deps.session, (store) => {
        const now = sendFor(store.sends, postingId);
        return { store: now ? finish(store, now) : store, value: null };
      });
      return done.ok ? { ok: true, postingId, outcome: { kind: "on_chain" }, entry: null } : done;
    }
  }
  if (!options.checked) {
    const refusal = await stillAllowed(deps, entry);
    if (refusal) {
      await record(deps, postingId, { kind: "not_sent", problem: "refused", detail: refusal });
      return { ok: false, reason: refusal };
    }
  }

  // A post names the last block it may land in, counted from the height now.
  let validUntil = 0;
  if (entry.action === "post") {
    const height = await deps.chain.explorer.latestHeight({ fresh: true });
    if (!height.ok) return { ok: false, reason: "chain_unreadable" };
    validUntil = Math.min(height.value + POST_WINDOW_BLOCKS, 0xffff_ffff);
  }

  const ready = await change<JobsCall>(deps.session, async (store) => {
    const now = sendFor(store.sends, postingId);
    if (!now) return { refused: "no_entry" };
    // Another tab marked it "asking", or ended a try, after this one read it: that tab is sending it.
    if (!sameTry(now, entry)) return { refused: "in_progress" };
    // Every id is looked up before a post is cleared, so there is room for each try's.
    if (now.txIds.length >= MAX_TX_IDS) return { refused: "too_many_tries" };
    const call = await callFor(now, store.keys, validUntil);
    if (!call.ok) return { refused: call.reason };
    // From here Shield may be asked: if the page goes away before its answer, the entry says so, and
    // when, and for a post the last block this try may land in.
    const landBy = now.action === "post" ? Math.max(now.landBy ?? 0, validUntil) : null;
    const asking: SendEntry = { ...now, status: "asking", problem: null, detail: null, lastTry: { at: deps.now(), transactionId: null }, landBy };
    return { store: { ...store, sends: withSend(store.sends, asking) }, value: call.call };
  });
  if (!ready.ok) return ready;
  let outcome: SendOutcome;
  try {
    outcome = await deps.jobs.send(ready.value, (stage) => {
      try {
        onStage?.(stage);
      } catch {
        // a display callback cannot stop a send
      }
    });
  } catch {
    outcome = { kind: "maybe", detail: "unexpected", transactionId: null };
  }
  // Shield has been asked: whatever the vault says now, the outcome is what the page shows. When the
  // vault cannot take the record (locked after Log out, busy), the entry stays "asking", with when
  // it was asked, and is looked for on chain the next time a page reads it.
  let after: Awaited<ReturnType<typeof record>>;
  try {
    after = await record(deps, postingId, outcome);
  } catch {
    return { ok: true, postingId, outcome, entry: null };
  }
  if (!after.ok) return { ok: true, postingId, outcome, entry: null };
  return { ok: true, postingId, outcome, entry: after.value };
}

/**
 * Writes how a try ended: on chain, the entry is finished; otherwise it stays, failed, with why. A
 * post's transaction id, when Shield gave one, joins the ids kept for it. A post given up (in another
 * tab) while this try was with Shield stays given up: it is never sent again.
 */
async function record(deps: Pick<PostDeps, "session" | "now">, postingId: PostingId, outcome: SendOutcome) {
  return change<SendEntry | null>(deps.session, (store) => {
    const now = sendFor(store.sends, postingId);
    if (!now) return { store, value: null };
    if (outcome.kind === "on_chain") return { store: finish(store, now), value: null };
    const problem: OutboxProblem = outcome.kind === "not_sent" ? outcome.problem : "uncertain";
    const detail = outcome.kind === "not_sent" && problem === "refused" && /^[a-z_]{1,40}$/.test(outcome.detail) ? outcome.detail : null;
    // Once a try may have landed it stays so: a later try that surely failed does not undo it. A try
    // that may still land is kept as the last try, with its transaction id when Shield gave one.
    const id = outcome.kind === "maybe" ? (outcome.transactionId ?? null) : null;
    const lastTry: LastTry | null = outcome.kind === "maybe" ? { at: deps.now(), transactionId: id } : null;
    const txIds = now.action === "post" && id !== null && !now.txIds.includes(id) && now.txIds.length < MAX_TX_IDS ? [...now.txIds, id] : now.txIds;
    if (now.status === "given_up") {
      const kept: SendEntry = { ...now, mayHaveLanded: true, lastTry: lastTry ?? now.lastTry, txIds };
      return { store: { ...store, sends: withSend(store.sends, kept) }, value: kept };
    }
    const failed: SendEntry = { ...now, status: "failed", problem, detail, mayHaveLanded: now.mayHaveLanded || outcome.kind === "maybe", lastTry, txIds };
    return { store: { ...store, sends: withSend(store.sends, failed) }, value: failed };
  });
}

/**
 * Gives up a change that has not landed. A post that surely was not sent is taken away whole: its
 * seeds, its line and its entry, so nothing half-made is left. One that may have landed is looked
 * for on chain first: on chain, it is finished (it is a posting now); shown never to land
 * (`postFate`), it is taken away whole too; otherwise (it may still land, or the chain could not be
 * read) its entry is kept as given up, with its seeds and line, since it may still land and
 * receive applications, and is cleared later with `clearGivenUp`. An edit or a close leaves the
 * posting as the chain has it. `kept` is true when the seeds and line stay.
 */
export async function discard(deps: PostDeps, postingId: PostingId): Promise<{ ok: true; kept: boolean } | { ok: false; reason: PostRefusal }> {
  return held(deps, postingId, async () => {
    const first = await loadPostData(deps.session);
    if (!first.ok) return first;
    const entry = sendFor(first.store.sends, postingId);
    if (!entry) return { ok: true as const, kept: false };
    if (entry.status === "given_up") return { ok: true as const, kept: true };
    const maybe = entry.mayHaveLanded || entry.status === "asking";
    let on: boolean | null = false;
    let never = !maybe;
    if (maybe && entry.action === "post") {
      const fate = await postFate(deps, entry);
      on = fate === null ? null : fate.kind === "landed";
      never = fate?.kind === "never";
    } else if (maybe) on = await landed(deps, entry);
    const done = await change<boolean>(deps.session, (store) => {
      const now = sendFor(store.sends, postingId);
      if (!now) return { store, value: false };
      // Another tab started a try after this one read the entry: nothing is given up under it.
      if (!sameTry(now, entry)) return { refused: "in_progress" };
      if (on === true) return { store: finish(store, now), value: now.action === "post" };
      if (now.action !== "post") return { store: { ...store, sends: withoutSend(store.sends, postingId) }, value: false };
      if (!never) return { store: { ...store, sends: withSend(store.sends, { ...now, status: "given_up", mayHaveLanded: true }) }, value: true };
      return { store: withoutPost(store, postingId), value: false };
    });
    return done.ok ? { ok: true as const, kept: done.value } : done;
  });
}

/** A post taken away whole: its seeds, its line and its entry. Only for a post that never landed: its key was never on chain, so nothing was sealed to it. */
function withoutPost(store: Store, postingId: PostingId): Store {
  const hiring = { ...store.keys.hiring };
  const kemHiring = { ...store.keys.kemHiring };
  delete hiring[postingId];
  delete kemHiring[postingId];
  return {
    keys: { ...store.keys, hiring, kemHiring },
    postings: { v: 1, entries: store.postings.entries.filter((p) => p.postingId !== postingId) },
    sends: withoutSend(store.sends, postingId),
  };
}

export type Cleared =
  | { readonly ok: true; readonly result: "cleared" | "landed" }
  | { readonly ok: false; readonly reason: PostRefusal; readonly after?: number };

/**
 * Clears a given-up post once the chain shows it never landed (`postFate` says "never"): its
 * seeds, its line and its entry go, in one transaction. Refused while any try of it may still land
 * (`may_still_land`, with the height from which it can be cleared), when no last block was kept
 * for it (`unbounded`), or when the chain cannot be read. If it landed after all, it is finished
 * instead and kept: it is a posting, and its seeds open its applications.
 */
export async function clearGivenUp(deps: PostDeps, postingId: PostingId): Promise<Cleared> {
  return held(deps, postingId, async (): Promise<Cleared> => {
    const first = await loadPostData(deps.session);
    if (!first.ok) return first;
    const entry = sendFor(first.store.sends, postingId);
    if (!entry) return { ok: false, reason: "no_entry" };
    if (entry.action !== "post" || entry.status !== "given_up") return { ok: false, reason: "not_given_up" };
    if (!programsLive(deps.chain)) return { ok: false, reason: "not_live" };
    const fate = await postFate(deps, entry);
    if (fate === null) return { ok: false, reason: "chain_unreadable" };
    if (fate.kind === "may_land") return { ok: false, reason: "may_still_land", after: fate.after };
    if (fate.kind === "unbounded") return { ok: false, reason: "unbounded" };
    const done = await change<"cleared" | "landed">(deps.session, (store) => {
      const now = sendFor(store.sends, postingId);
      if (!now) return { refused: "no_entry" };
      if (!sameTry(now, entry)) return { refused: "in_progress" };
      if (fate.kind === "landed") return { store: finish(store, now), value: "landed" };
      return { store: withoutPost(store, postingId), value: "cleared" };
    });
    return done.ok ? { ok: true, result: done.value } : done;
  });
}

/**
 * Looks on chain for every change that may have landed while no page was watching (sent from a tab
 * that closed, or Shield did not say), and finishes those that did. Each is skipped while another
 * tab holds its lock. Reads only; sends nothing.
 */
export async function settle(deps: PostDeps): Promise<{ finished: number }> {
  const first = await loadPostData(deps.session);
  if (!first.ok || !programsLive(deps.chain)) return { finished: 0 };
  let finished = 0;
  for (const entry of first.store.sends.entries) {
    if (!(entry.mayHaveLanded || entry.status === "asking" || entry.status === "waiting")) continue;
    const r = await held(deps, entry.postingId, async () => {
      const on = await landed(deps, entry);
      if (on !== true) return { ok: true as const, done: false };
      const done = await change(deps.session, (store) => {
        const now = sendFor(store.sends, entry.postingId);
        return { store: now ? finish(store, now) : store, value: null };
      });
      return { ok: true as const, done: done.ok };
    });
    if (r.ok && "done" in r && r.done) finished++;
  }
  return { finished };
}

/** The action an entry is, for the pages. */
export const actionOf = (entry: SendEntry): SendAction => entry.action;
