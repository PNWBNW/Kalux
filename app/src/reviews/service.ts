// Job offers, both sides, over the vault, chain's readers and bindings, the messages flow and the
// reviews port (the wallet's one write path and record reader). Every change to what the account
// keeps is one vault transaction: read, decide, write. Waiting on Shield or the explorer happens
// between transactions, and nothing random is drawn inside one (a transaction may run more than
// once).
//
// The business sends an offer from a connected conversation (docs/architecture/HANDOFF.md, parts 2
// and 5). Its caller gives the days to the deadline (a whole number, 1 to 365), the kind, the terms
// bytes (core's terms.ts, part 4) and the partner id; the terms must read strictly, be of that kind
// and hash to a field that is not 0, and the partner must be 0 or an id in core's partner table.
// Before anything is made it checks: the account is a business (in the vault and on chain,
// `account_kind`), it holds its name now (`name_of` is the key of the name the vault keeps), the
// program takes offers (its fee setting is 0), the partner list read on chain for every id in core's
// table whatever is picked (part 9: the read never says which partner, or whether one), the partner
// picked is 0 or active there, the conversation is connected and names the other side's account,
// and the kind fits that account (1 or 2 for a person's, 3 for a business's): the kind its hello
// carried, which the messages flow checked on chain when it took the hello, or, when the
// conversation holds no hello of theirs, read on chain now. Then it reads the height, sets
// `accept_by` to the first whole day `days` ahead (core's acceptByFor), makes a nonce (31 random
// bytes) and `about` (about.ts, from the conversation's pair key), and keeps all of it, with the
// kind, the partner and the terms bytes, in core's `jobs` collection, with an entry in this folder's
// own `job_offer_sends`, in the same vault transaction as the `offer` message that carries the
// terms waits in the outbox. Only then is Shield asked: first for the message (one approval, or one
// a page for a long letter), then, once it is on chain, for `offer`, always with a private fee
// (port.ts). An offer never reaches the chain before its words. Try again sends the words first
// when they have not landed, then the same nonce and deadline, so a second copy that lands is the
// same offer id; it first asks the records and the explorer whether an earlier try landed, as
// app/src/post does.
//
// The business reads its records to follow its offers (checkOffersSent): an OfferCopy is matched to
// a kept offer by `to` and `about` alone, never by its deadline, which `extend` changes (an offer
// extended on another device is still found, and is not sent again); the offer id is kept once
// read, and later copies and the JobAccepted are matched by it. A later deadline on a copy is kept
// as the offer's, the earlier one beside it. Extending is extend.ts.
//
// The account an offer was made to (a person's for a job or customer work, a business's for
// business to business) asks Shield for its records of the reviews program and runs the acceptor's
// check of docs/architecture/HANDOFF.md, part 5, on each offer: its unspent JobOffer records are
// grouped by offer id (one offer can land twice) and judged as one, never by the first copy Shield
// lists. Check 1 ties a group to the conversation whose pair key its `about` checks against; one
// that checks against none is junk and is ignored. Then, in order: the business holds the
// conversation's name now and is a business on chain; the kind and `ext` are ones this app knows;
// the kind fits this account; the partner is 0, or in core's table and active on chain (the list
// read for every id of the table); an `offer` message from the other side in that conversation
// reads strictly and hashes to the record's terms; and the deadline (check 7, deadline.ts) among
// every copy and slip. An offer whose id already has a ReviewTicket, or whose job is kept, is a
// second copy and nothing is signed for it (check 8). Each failure is a state with its own words.
// Accepting keeps an entry in `job_offer_sends` first, then sends `accept`, or `accept_extended`
// with the slip check 7 chose, with a private fee, a fresh salt and the onward account (this
// account unless the person names another; never the business), `valid_until` always
// ACCEPT_WINDOW_BLOCKS past the height read and refused, not shortened, unless below the deadline
// it uses. Once the ticket is read the job is kept in core's `jobs` by its job id, with the kind,
// the partner, the terms bytes, the slip, the onward account and, when this account holds the
// Accepted record, the hand-off value. An unspent ticket with no acceptance entry here (a device
// restored from a file saved before accepting) is kept too, from the ticket's own job, business and
// deadline (`restorable`).

import {
  type ChainContext,
  EXTENSION_RECORD,
  JOB_OFFER_RECORD,
  type JobOfferAnyKind,
  type ListedRecord,
  NAMES_PROGRAM,
  OFFER_COPY_RECORD,
  REVIEWS_PROGRAM,
  REVIEW_TICKET_RECORD,
  ZERO_ADDRESS,
  acceptExtendedInputs,
  acceptInputs,
  decodeAcceptedRecord,
  decodeExtensionRecord,
  decodeJobAcceptedRecord,
  decodeJobOfferAnyKind,
  decodeJobOfferRecord,
  decodeOfferCopyRecord,
  decodeReviewTicketRecord,
  isAddress,
  nameKey,
  offerInputs,
  programTable,
  readAccountKind,
  readNameOf,
  readPartners,
  readReviewSettings,
} from "@kalux/chain";
import {
  type AccountKind,
  type Conversation,
  EMPTY_JOBS,
  JOBS_VERSION,
  type Jobs,
  type LocalId,
  MAX_EARLIER_DEADLINES,
  MAX_OFFERED_JOBS,
  MAX_RECEIVED_JOBS,
  type Message,
  type MessageId,
  NO_PARTNER,
  type Name,
  type OfferedJob,
  type PartnerApp,
  type PostingId,
  type ReceivedJob,
  type Terms,
  type TermsKind,
  acceptByFor,
  decodeTerms,
  isAcceptBy,
  isOfferDayCount,
  localIdFrom,
  offerBody,
  offerTerms,
  parseJobs,
  partnerApp,
  partnerIdsToRead,
  readCollection,
  termsHash,
  theirHello,
} from "@kalux/core";
import { fromBase64Url, toBase64Url } from "@kalux/crypto";
import type { VaultSession, VaultTransaction } from "@kalux/vault";
import { spendableRecords } from "@kalux/wallet";
import type { HoldLock } from "../locks/hold";
import { keepAppNote } from "../messages/app_note";
import { readBook } from "../messages/book";
import { pairKeyOf } from "../messages/keys";
import type { SendOutcome as LetterOutcome } from "../messages/letters";
import type { OutboxProblem } from "../messages/outbox";
import { type Delivery, type Deps as MessagesDeps, deliver, giveUp as giveUpMessage, loadBook, refresh as refreshMessages, sendMessage } from "../messages/service";
import { aboutFor, aboutMatches } from "./about";
import { chooseDeadline } from "./deadline";
import {
  type AcceptSend,
  EMPTY_SENDS,
  MAX_ACCEPT_SENDS,
  MAX_OFFER_SENDS,
  MAX_TX_IDS,
  type OfferSend,
  type OfferStage,
  SENDS_COLLECTION,
  type Sends,
  acceptSendOf,
  extendSendOf,
  offerSendOf,
  parseSends,
  withAcceptSend,
  withOfferSend,
  withTxId,
  withoutAcceptSend,
  withoutExtendSend,
  withoutOfferSend,
} from "./kept";
import type { ReviewsPort, SendOutcome, SendStage } from "./port";
import { ACCEPT_WINDOW_BLOCKS, beforeBound } from "./window";

export const JOBS_COLLECTION = "jobs";

/**
 * How long after Shield was asked, or answered without saying how a try ended, Try again waits
 * before it may sign the same call again, unless the chain says how that try ended first. This
 * app's choice: a second copy costs a second fee.
 */
export const RESEND_WAIT_MS = 15 * 60_000;
// ACCEPT_WINDOW_BLOCKS and beforeBound live in window.ts (no imports, so the pages' words load
// without this service); re-exported here for everything else.
export { ACCEPT_WINDOW_BLOCKS, beforeBound };
/** How far past the last block a try may land in the chain must be before that try counts as never landed. This app's choice. */
export const SETTLED_BLOCKS = 100;

/** The lock an offer's sends hold (send again, give up), named for its local reference. */
export const offerLock = (ref: string): string => `kalux-offer-${ref}`;
/** The lock an acceptance holds, named for the offer id. */
export const acceptLock = (offerId: string): string => `kalux-accept-${offerId}`;

export type OffersMe = { readonly address: string; readonly name: Name | null; readonly kind: AccountKind };

export type OffersDeps = {
  readonly session: Pick<VaultSession, "transaction">;
  readonly chain: ChainContext;
  readonly port: ReviewsPort;
  readonly me: OffersMe;
  readonly now: () => number;
  /** Random bytes from the platform's cryptographic source. */
  readonly random: (length: number) => Uint8Array;
  /** Keeps two tabs from sending the same offer or acceptance at once (`../locks/hold.ts`). */
  readonly lock?: HoldLock;
};

/** What sending an offer needs beyond the rest: the messages flow, for the `offer` message that carries the terms before the offer. Its `me` is this account. */
export type SendDeps = OffersDeps & { readonly messages: MessagesDeps };

/** Why nothing was sent. Each is decided before Shield is asked. */
export type OfferRefusal =
  | "not_live"
  | "chain_unreadable"
  | "records_unreadable"
  | "damaged"
  | "not_a_business"
  | "no_name"
  | "name_not_held"
  | "person_account"
  | "offers_closed"
  | "no_conversation"
  | "not_connected"
  | "to_self"
  | "bad_days"
  | "bad_terms"
  | "bad_partner"
  | "partner_retired"
  | "partner_not_listed"
  | "wrong_kind"
  | "kind_unknown"
  | "message_refused"
  | "message_not_sent"
  | "bad_input"
  | "full"
  | "in_progress"
  | "no_entry"
  | "still_pending"
  | "given_up"
  | "may_still_land"
  | "past_accept_by"
  | "too_many_tries";

/** Why an offer cannot be accepted, decided before Shield is asked: each failed check of part 5 (OfferState), and these. */
export type AcceptRefusal =
  | "not_live"
  | "chain_unreadable"
  | "records_unreadable"
  | "damaged"
  | "no_offer"
  | "no_conversation"
  | Exclude<OfferState, "open" | "accepting" | "unchecked">
  | "already_accepted"
  /** The account named for the hand-off is not an address (a typo fails its checksum). */
  | "bad_onward"
  /** The account named for the hand-off is the zero address, which no one holds: both acceptances refuse it. */
  | "onward_zero"
  /** The account named for the hand-off is the business that made the offer: both acceptances refuse it. */
  | "onward_business"
  /** Another account was named for an offer that names no partner app: there is no hand-off to take, so it is always this account. */
  | "onward_no_partner"
  /** Another onward account than the one an earlier try, which may still land, named. */
  | "onward_changed"
  | "bad_input"
  | "full"
  | "in_progress"
  | "still_pending"
  | "may_still_land"
  | "no_entry"
  | "too_many_tries";

/** How sending an offer ended: `stage` says which send the outcome is of, the `offer` message (the words) or the offer itself. */
export type OfferDone = { readonly ok: true; readonly ref: LocalId; readonly stage: OfferStage; readonly outcome: SendOutcome } | { readonly ok: false; readonly reason: OfferRefusal };
export type AcceptDone = { readonly ok: true; readonly offerId: string; readonly outcome: SendOutcome } | { readonly ok: false; readonly reason: AcceptRefusal };

/** The lines this app keeps in a conversation once an offer is on chain. Plain words, no product name. */
export const NOTE_OFFER_SENT = (days: number): string => `You sent a job offer. It can be accepted for ${days} days. Accepting gives each side a private hand-off record; this app moves no money.`;
export const NOTE_OFFER_ACCEPTED = "You accepted the job offer. Accepting gives each side a private hand-off record; this app moves no money.";

export async function held<T, R extends string>(deps: Pick<OffersDeps, "lock">, name: string, run: () => Promise<T>): Promise<T | { ok: false; reason: R | "in_progress" }> {
  if (!deps.lock) return run();
  const h = await deps.lock(name, run);
  return h.held ? h.value : { ok: false, reason: "in_progress" };
}

// ---- The working copy --------------------------------------------------------------------------

export type Store = { readonly jobs: Jobs; readonly sends: Sends };

async function readStore(tx: Pick<VaultTransaction, "read">): Promise<Store | null> {
  const raw = await tx.read(JOBS_COLLECTION);
  let jobs: Jobs = EMPTY_JOBS;
  if (raw !== undefined) {
    const r = readCollection(JOBS_COLLECTION, raw);
    if (!r.ok || r.value.kind !== "jobs") return null;
    jobs = r.value.value;
  }
  const sends = parseSends(await tx.read(SENDS_COLLECTION));
  return sends === null ? null : { jobs, sends };
}

export type Work<T, R> = { readonly store: Store; readonly value: T; readonly note?: { readonly conversationId: LocalId; readonly text: string; readonly random16: Uint8Array } } | { readonly refused: R };

/** Whether a working copy reads back as both collections: what is written must parse the next time it is read. */
function storeReads(store: Store): boolean {
  if (parseSends(store.sends) === null) return false;
  const jobs = readCollection(JOBS_COLLECTION, store.jobs);
  return jobs.ok && jobs.value.kind === "jobs";
}

/**
 * One vault transaction over the working copy: read, decide, write. A result that would not read
 * back (a value no input should be able to make, but one that would lock every later look out of
 * job offers) is refused as "damaged" and nothing is written. Exported for its test only.
 */
export async function change<T, R extends string>(session: OffersDeps["session"], at: number, fn: (store: Store) => Work<T, R>): Promise<{ ok: true; value: T } | { ok: false; reason: R | "damaged" }> {
  return session.transaction((tx) => changeIn(tx, at, fn));
}

/** `change` inside a vault transaction another folder holds: the messages flow's, so the offer and the message that carries its terms are written together, or neither is. */
async function changeIn<T, R extends string>(tx: VaultTransaction, at: number, fn: (store: Store) => Work<T, R>): Promise<{ ok: true; value: T } | { ok: false; reason: R | "damaged" }> {
  const read = await readStore(tx);
  if (!read) return { ok: false as const, reason: "damaged" as const };
  const out = fn(read);
  if ("refused" in out) return { ok: false as const, reason: out.refused };
  if ((out.store.jobs !== read.jobs || out.store.sends !== read.sends) && !storeReads(out.store)) return { ok: false as const, reason: "damaged" as const };
  if (out.store.jobs !== read.jobs) tx.write(JOBS_COLLECTION, out.store.jobs);
  if (out.store.sends !== read.sends) tx.write(SENDS_COLLECTION, out.store.sends);
  if (out.note) await keepAppNote(tx, out.note.conversationId, out.note.text, out.note.random16, at);
  return { ok: true as const, value: out.value };
}

/** Everything kept about job offers, read once. Null when either collection is damaged. */
export async function loadStore(session: OffersDeps["session"]): Promise<Store | null> {
  return session.transaction((tx) => readStore(tx));
}

/** Whether the reviews and names programs are in this network's table: until they are, nothing here is offered. */
export function offersOpen(chain: ChainContext): boolean {
  const table = chain.table ?? programTable(chain.explorer.network);
  return table[REVIEWS_PROGRAM].present && table[NAMES_PROGRAM].present;
}

export const withOffered = (jobs: Jobs, o: OfferedJob): Jobs => ({ ...jobs, offered: [...jobs.offered.filter((x) => x.ref !== o.ref), o] });
const withoutOffered = (jobs: Jobs, ref: LocalId): Jobs => ({ ...jobs, offered: jobs.offered.filter((x) => x.ref !== ref) });
const withReceived = (jobs: Jobs, r: ReceivedJob): Jobs => ({ ...jobs, received: [...jobs.received.filter((x) => x.job !== r.job), r] });

/** 31 random bytes, not all zero: a nonce or a salt. */
export function fieldBytes(random: OffersDeps["random"]): Uint8Array | null {
  for (let i = 0; i < 4; i++) {
    const b = random(31);
    if (b.length === 31 && b.some((x) => x !== 0)) return b;
  }
  return null;
}

export async function height(chain: ChainContext): Promise<number | null> {
  const h = await chain.explorer.latestHeight({ fresh: true });
  return h.ok ? h.value : null;
}

// ---- The business: standing ----------------------------------------------------------------------

/** What only the chain can say, checked before every offer and every try: the account, its name, the fee setting. */
async function businessStanding(deps: Pick<OffersDeps, "chain" | "me">): Promise<OfferRefusal | null> {
  if (deps.me.kind !== "business") return "not_a_business";
  if (deps.me.name === null) return "no_name";
  if (!offersOpen(deps.chain)) return "not_live";
  const key = nameKey(deps.me.name);
  if (!key.ok) return "no_name";
  const [settings, nameOf, kind] = await Promise.all([
    readReviewSettings(deps.chain, { fresh: true }),
    readNameOf(deps.chain, deps.me.address, { fresh: true }),
    readAccountKind(deps.chain, deps.me.address, { fresh: true }),
  ]);
  for (const r of [settings, nameOf, kind]) if (!r.ok) return r.reason === "not_deployed" ? "not_live" : "chain_unreadable";
  if (!settings.ok || !nameOf.ok || !kind.ok) return "chain_unreadable";
  if (kind.value === "person") return "person_account";
  if (nameOf.value !== key.value || kind.value !== "business") return "name_not_held";
  if (!settings.value.offersAllowed) return "offers_closed";
  return null;
}

/** The connected conversation an offer goes in: the customer's account, the posting it answers (null outside one), and the kind of account their hello carried, when the conversation holds one. The pair key is the caller's to wipe. */
async function offerConversation(
  session: OffersDeps["session"],
  conversationId: string,
  me: string,
): Promise<{ ok: true; customer: string; pairKey: Uint8Array; id: LocalId; postingId: PostingId | null; keptKind: AccountKind | null } | { ok: false; reason: OfferRefusal }> {
  return session.transaction(async (tx) => {
    const read = await readBook(tx);
    if (!read.ok) return { ok: false as const, reason: "damaged" as const };
    const c = [...read.book.conversations.values()].find((x) => x.id === conversationId);
    if (!c) return { ok: false as const, reason: "no_conversation" as const };
    if (c.hello.status !== "connected" || c.them.address === null) return { ok: false as const, reason: "not_connected" as const };
    if (c.them.address === me) return { ok: false as const, reason: "to_self" as const };
    const pairKey = pairKeyOf(read.book.keys, c);
    if (!pairKey) return { ok: false as const, reason: "not_connected" as const };
    // Their hello's kind of account was checked on chain when the messages flow took the hello (incoming.ts), and a kind never changes.
    const keptKind = theirHello(c)?.body.accountKind ?? null;
    return { ok: true as const, customer: c.them.address, pairKey, id: c.id, postingId: c.application?.postingId ?? null, keptKind };
  });
}

// ---- The business: the partner list and the kind ----------------------------------------------

/** A partner app of core's table with its status on chain. */
export type ListedPartner = PartnerApp & { readonly status: "active" | "retired" | "never_added" };

/**
 * `partners` read on chain for every id in core's table, in the table's order, whatever partner an
 * offer names or whether it names one (HANDOFF.md, part 9). Fresh: a partner retired a moment ago
 * is not offered. Never an id the table does not hold.
 */
export async function readOfferPartners(chain: ChainContext): Promise<{ ok: true; partners: readonly ListedPartner[] } | { ok: false; reason: "not_live" | "chain_unreadable" }> {
  const ids = partnerIdsToRead();
  if (ids.length === 0) return { ok: true, partners: [] };
  const read = await readPartners(chain, ids, { fresh: true });
  if (!read.ok) return { ok: false, reason: read.reason === "not_deployed" ? "not_live" : "chain_unreadable" };
  const partners: ListedPartner[] = [];
  for (const id of ids) {
    const app = partnerApp(id);
    const status = read.value.find((p) => p.id === id)?.status;
    if (!app || !status) return { ok: false, reason: "chain_unreadable" };
    partners.push({ ...app, status });
  }
  return { ok: true, partners };
}

/** Whether an offer may name this partner now: 0 always; another id only when it is active on chain. Every id of the table is read first, whatever is picked. */
async function partnerStanding(chain: ChainContext, partner: number): Promise<OfferRefusal | null> {
  const read = await readOfferPartners(chain);
  if (!read.ok) return read.reason;
  if (partner === NO_PARTNER) return null;
  const status = read.partners.find((p) => p.id === partner)?.status;
  if (status === undefined) return "bad_partner";
  return status === "active" ? null : status === "retired" ? "partner_retired" : "partner_not_listed";
}

/** The kinds of offer an account of this kind may be sent (HANDOFF.md, part 5, check 4): a job or customer work to a person's account, business to business to a business's. */
export const kindsFor = (account: AccountKind): readonly TermsKind[] => (account === "business" ? [3] : [1, 2]);

/** The other side's kind of account: the one its hello carried, kept with the conversation; otherwise read on chain now. Exported for its test only. */
export async function theirKind(chain: ChainContext, kept: AccountKind | null, account: string): Promise<{ ok: true; kind: AccountKind } | { ok: false; reason: OfferRefusal }> {
  if (kept !== null) return { ok: true, kind: kept };
  const read = await readAccountKind(chain, account, { fresh: true });
  if (!read.ok) return { ok: false, reason: read.reason === "not_deployed" ? "not_live" : "chain_unreadable" };
  return read.value === null ? { ok: false, reason: "kind_unknown" } : { ok: true, kind: read.value };
}

// ---- The business: sending -----------------------------------------------------------------------

/** What the caller of sendOffer gives: the days to the deadline, the kind, the terms bytes and the partner id. */
export type OfferInput = {
  /** A whole number of days, 1 to 365. */
  readonly days: number;
  /** 1 a job, 2 customer work, 3 business to business: the kind the terms are of. */
  readonly kind: TermsKind;
  /** The terms, as core's encodeTerms writes them, with the salt the caller drew. */
  readonly terms: Uint8Array;
  /** 0 for no partner app, or an id in core's partner table that is active on chain. */
  readonly partner: number;
};

/**
 * The terms hash of an offer's terms bytes, after reading them strictly as `kind`; null when they
 * do not read, are of another kind, or hash to 0 (the program refuses it: the caller draws another
 * salt).
 */
export function termsHashOf(kind: TermsKind, terms: Uint8Array): bigint | null {
  const read = decodeTerms(terms);
  if (!read.ok || read.value.kind !== kind) return null;
  const hash = termsHash(terms);
  return hash === 0n ? null : hash;
}

/** Whether an offer may name this partner id: 0, or an id in core's partner table. */
const isOfferedPartner = (partner: unknown): partner is number => partner === NO_PARTNER || partnerApp(partner) !== undefined;

/** A messages outcome as a reviews one: a letter's "maybe" carries no transaction id here. */
const fromLetter = (o: LetterOutcome): SendOutcome => (o.kind === "maybe" ? { kind: "maybe", detail: o.detail, transactionId: null } : o);

/**
 * The refusals of the messages flow, and of this folder's vault write beside the message
 * (`offers_full`, `offers_damaged`), that have one of this folder's words; any other is the
 * message refused before Shield (core's rules for the conversation, or a full outbox).
 */
const MESSAGE_REFUSALS: Readonly<Record<string, OfferRefusal>> = {
  offers_full: "full",
  offers_damaged: "damaged",
  damaged: "damaged",
  no_conversation: "no_conversation",
  in_progress: "in_progress",
  not_connected: "not_connected",
  no_keys: "not_connected",
};
const messageRefusal = (reason: string): OfferRefusal => MESSAGE_REFUSALS[reason] ?? "message_refused";

/**
 * Sends a job offer in a connected conversation, `days` (1 to 365) ahead, with the kind, terms
 * and partner its caller gives. Refuses before anything is made: see OfferRefusal. The nonce,
 * `about`, the deadline, the kind, the partner and the terms bytes are in the vault, with an entry
 * marked "asking", in the same vault transaction as the `offer` message that carries the terms,
 * before Shield is asked. Shield is asked for the message first; the offer goes only once the
 * message is on chain.
 */
export async function sendOffer(deps: SendDeps, conversationId: string, input: OfferInput, onStage?: (stage: SendStage) => void): Promise<OfferDone> {
  const { days, kind, partner } = input;
  if (!isOfferDayCount(days)) return { ok: false, reason: "bad_days" };
  if (!(input.terms instanceof Uint8Array)) return { ok: false, reason: "bad_terms" };
  // A copy, so a caller that changes or wipes its array after the call changes nothing kept or sent.
  const termsBytes = input.terms.slice();
  const terms = termsHashOf(kind, termsBytes);
  if (terms === null) return { ok: false, reason: "bad_terms" };
  if (!isOfferedPartner(partner)) return { ok: false, reason: "bad_partner" };
  const standing = await businessStanding(deps);
  if (standing) return { ok: false, reason: standing };
  const listed = await partnerStanding(deps.chain, partner);
  if (listed) return { ok: false, reason: listed };
  const conv = await offerConversation(deps.session, conversationId, deps.me.address);
  if (!conv.ok) return conv;
  const wipe = () => conv.pairKey.fill(0);
  const theirs = await theirKind(deps.chain, conv.keptKind, conv.customer);
  if (!theirs.ok) {
    wipe();
    return theirs;
  }
  if (!kindsFor(theirs.kind).includes(kind)) {
    wipe();
    return { ok: false, reason: "wrong_kind" };
  }
  const body = offerBody(conv.postingId, termsBytes);
  if (!body.ok) {
    wipe();
    return { ok: false, reason: "bad_terms" };
  }
  const h = await height(deps.chain);
  if (h === null) {
    wipe();
    return { ok: false, reason: "chain_unreadable" };
  }
  const acceptBy = acceptByFor(h, days);
  const nonce = fieldBytes(deps.random);
  const r16 = deps.random(16);
  const about = r16.length === 16 ? await aboutFor(conv.pairKey, r16) : null;
  wipe();
  const ref = localIdFrom(deps.random(16));
  if (acceptBy === null) return { ok: false, reason: "bad_days" };
  if (!nonce || !about || !ref.ok) return { ok: false, reason: "bad_input" };
  const call = offerInputs({ business: deps.me.address, to: conv.customer, nonce, acceptBy, about, kind, terms, partner });
  if (!call.ok) return { ok: false, reason: call.reason === "to_self" ? "to_self" : "bad_input" };

  const at = deps.now();
  const offered: OfferedJob = {
    ref: ref.value,
    conversationId: conv.id,
    customer: conv.customer,
    nonce: toBase64Url(nonce),
    about: toBase64Url(about),
    kind,
    partner,
    terms: toBase64Url(termsBytes),
    days,
    acceptBy,
    earlier: [],
    offerId: null,
    job: null,
    accepted: false,
    onward: null,
    handoff: null,
    at,
  };
  // One send of this offer at a time, from the first vault write on: the reference is new, so the lock is free.
  return held(deps, offerLock(ref.value), async (): Promise<OfferDone> => {
    let kept = false;
    const delivery = await sendMessage(
      deps.messages,
      conv.id,
      "offer",
      body.value,
      async (tx, message) => {
        const entry: OfferSend = { ref: ref.value, stage: "message", message: message.id as MessageId, status: "asking", problem: null, mayHaveLanded: false, lastTry: null, txIds: [] };
        const r = await changeIn<null, OfferRefusal>(tx, at, (s) => {
          if (s.jobs.offered.length >= MAX_OFFERED_JOBS || s.sends.offers.length >= MAX_OFFER_SENDS) return { refused: "full" };
          return { store: { jobs: withOffered(s.jobs, offered), sends: withOfferSend(s.sends, entry) }, value: null };
        });
        kept = r.ok;
        return r.ok ? null : r.reason === "full" ? "offers_full" : "offers_damaged";
      },
      onStage,
    );
    if (!kept) return { ok: false, reason: delivery.ok ? "bad_input" : messageRefusal(delivery.reason) };
    return afterWords(deps, offered, delivery, call.value, onStage);
  });
}

/**
 * After the `offer` message's try: on chain, the entry moves to the offer and Shield is asked for
 * it; otherwise the entry keeps why the words did not go, and nothing of the offer is sent.
 */
async function afterWords(deps: SendDeps, offered: OfferedJob, delivery: Delivery, call: Parameters<ReviewsPort["send"]>[0], onStage?: (stage: SendStage) => void): Promise<OfferDone> {
  const at = deps.now();
  if (!delivery.ok || delivery.outcome.kind !== "on_chain") {
    const outcome = delivery.ok ? fromLetter(delivery.outcome) : null;
    await change<null, never>(deps.session, at, (s) => {
      const now = offerSendOf(s.sends, offered.ref);
      if (!now) return { store: s, value: null };
      const problem: OutboxProblem | null = outcome === null ? null : outcome.kind === "not_sent" ? outcome.problem : outcome.kind === "maybe" ? "uncertain" : null;
      return { store: { ...s, sends: withOfferSend(s.sends, { ...now, stage: "message", status: "failed", problem }) }, value: null };
    });
    return outcome === null ? { ok: false, reason: "message_not_sent" } : { ok: true, ref: offered.ref, stage: "message", outcome };
  }
  const asking = await change<OfferSend, OfferRefusal>(deps.session, at, (s) => {
    const now = offerSendOf(s.sends, offered.ref);
    if (!now) return { refused: "no_entry" };
    const next: OfferSend = { ...now, stage: "offer", status: "asking", problem: null, lastTry: { at, transactionId: null } };
    return { store: { ...s, sends: withOfferSend(s.sends, next) }, value: next };
  });
  if (!asking.ok) return asking;
  return handOffer(deps, offered, call, onStage);
}

/** Hands the call to Shield and keeps how it ended. */
async function handOffer(deps: OffersDeps, offered: OfferedJob, call: Parameters<ReviewsPort["send"]>[0], onStage?: (stage: SendStage) => void): Promise<OfferDone> {
  const outcome = await deps.port.send(call, onStage);
  const at = deps.now();
  const random16 = deps.random(16);
  await change<null, never>(deps.session, at, (s) => {
    const now = offerSendOf(s.sends, offered.ref);
    if (!now) return { store: s, value: null };
    if (outcome.kind === "on_chain") return finishOffer(s, offered, random16);
    const next: OfferSend =
      outcome.kind === "not_sent"
        ? { ...now, status: "failed", problem: outcome.problem, lastTry: now.mayHaveLanded ? now.lastTry : null }
        : { ...now, status: "failed", problem: "uncertain", mayHaveLanded: true, lastTry: { at: now.lastTry?.at ?? at, transactionId: outcome.transactionId }, txIds: withTxId(now.txIds, outcome.transactionId) };
    return { store: { ...s, sends: withOfferSend(s.sends, next) }, value: null };
  });
  return { ok: true, ref: offered.ref, stage: "offer", outcome };
}

/** An offer on chain: its entry gone, and a line in its conversation. */
function finishOffer(s: Store, offered: OfferedJob, random16: Uint8Array): Work<null, never> {
  return { store: { ...s, sends: withoutOfferSend(s.sends, offered.ref) }, value: null, note: { conversationId: offered.conversationId, text: NOTE_OFFER_SENT(offered.days), random16 } };
}

/** The same offer again, from what is kept: the same nonce, `about`, deadline, kind, partner and terms, so the same offer id. */
const offerCallOf = (deps: OffersDeps, o: OfferedJob) => {
  const nonce = fromBase64Url(o.nonce);
  const about = fromBase64Url(o.about);
  const bytes = fromBase64Url(o.terms);
  if (!nonce || !about || !bytes) return null;
  const terms = termsHashOf(o.kind, bytes);
  if (terms === null) return null;
  const call = offerInputs({ business: deps.me.address, to: o.customer, nonce, acceptBy: o.acceptBy, about, kind: o.kind, terms, partner: o.partner });
  return call.ok ? call.value : null;
};

/** An OfferCopy this business holds: `record` and `unspent` say whether `extend` can spend it (a copy `extend` spent still shows the offer landed). */
export type HeldCopy = { readonly to: string; readonly offerId: string; readonly acceptBy: number; readonly about: string; readonly record: ListedRecord; readonly unspent: boolean };
/** A JobAccepted this business holds: its offer accepted, with the job id, the onward account and the hand-off value. */
export type HeldAcceptance = { readonly offerId: string; readonly job: string; readonly onward: string; readonly handoff: string };

/** The OfferCopy and JobAccepted records this business holds, decoded, owned by it. Exported for extend.ts. */
export async function readCopies(deps: Pick<OffersDeps, "port" | "me" | "chain">): Promise<{ ok: true; copies: HeldCopy[]; accepted: HeldAcceptance[] } | { ok: false }> {
  const read = await deps.port.records();
  if (!read.ok) return { ok: false };
  const me = deps.me.address;
  // Shield may list one record twice: each plaintext is one copy. A copy Shield can spend is passed on as spendableRecords gives it.
  const spendable = new Map(spendableRecords(read.records, OFFER_COPY_RECORD, me, deps.chain.explorer.network).map((r) => [r.recordPlaintext.replace(/\s+/g, ""), r as unknown as ListedRecord]));
  const seen = new Set<string>();
  const copies: HeldCopy[] = [];
  const accepted: HeldAcceptance[] = [];
  for (const raw of read.records) {
    const text = (raw as { recordPlaintext?: unknown } | null)?.recordPlaintext;
    const key = typeof text === "string" ? text.replace(/\s+/g, "") : null;
    const c = decodeOfferCopyRecord(raw);
    if (c.ok && c.value.owner === me && key !== null && !seen.has(key)) {
      seen.add(key);
      const usable = spendable.get(key);
      copies.push({ to: c.value.to, offerId: c.value.offerId.toString(), acceptBy: c.value.acceptBy, about: toBase64Url(c.value.about), record: usable ?? (raw as ListedRecord), unspent: usable !== undefined });
    }
    const a = decodeJobAcceptedRecord(raw);
    if (a.ok && a.value.owner === me && !accepted.some((x) => x.job === a.value.job.toString())) accepted.push({ offerId: a.value.offerId.toString(), job: a.value.job.toString(), onward: a.value.onward, handoff: a.value.handoff.toString() });
  }
  return { ok: true, copies, accepted };
}

/**
 * The copies of a kept offer (HANDOFF.md, part 12, "The app"): by the offer id once it is kept;
 * before that by `to` and `about` alone, never by the deadline, which `extend` changes. Exported
 * for extend.ts.
 */
export function copiesOf<C extends { readonly to: string; readonly offerId: string; readonly about: string }>(copies: readonly C[], o: OfferedJob): C[] {
  return o.offerId !== null ? copies.filter((c) => c.offerId === o.offerId) : copies.filter((c) => c.to === o.customer && c.about === o.about);
}

/**
 * A kept offer brought up to what its copies and JobAccepted say: the offer id once read (when its
 * copies name one); a later deadline from a copy (an extension, from this device or another) as
 * its deadline, the one before kept beside it; and, once a JobAccepted with the offer id is read,
 * accepted, with the job id, the onward account and the hand-off value. `usedJobs` keeps one job id
 * to one offer. Exported for extend.ts.
 */
export function offerFromChain(o: OfferedJob, copies: readonly HeldCopy[], accepted: readonly HeldAcceptance[], usedJobs: Set<string>): OfferedJob {
  const mine = copiesOf(copies, o);
  let next = o;
  const ids = new Set(mine.map((c) => c.offerId));
  if (next.offerId === null && ids.size === 1) next = { ...next, offerId: [...ids][0] as string };
  const latest = Math.max(0, ...mine.filter((c) => isAcceptBy(c.acceptBy)).map((c) => c.acceptBy));
  if (latest > next.acceptBy) next = { ...next, earlier: [...next.earlier, next.acceptBy].slice(-MAX_EARLIER_DEADLINES), acceptBy: latest };
  if (!next.accepted && next.offerId !== null) {
    const a = accepted.find((x) => x.offerId === next.offerId && !usedJobs.has(x.job));
    if (a) {
      usedJobs.add(a.job);
      next = { ...next, job: a.job, accepted: true, onward: a.onward, handoff: a.handoff };
    }
  }
  return next;
}

/** Whether any try Shield gave an id for reads as accepted on chain. Null when the explorer could not be read. */
export async function anyAccepted(chain: ChainContext, ids: readonly string[]): Promise<boolean | null> {
  for (const id of ids) {
    const tx = await chain.explorer.transactionStatus(id, { fresh: true });
    if (!tx.ok) return null;
    if (tx.value.present && tx.value.status === "accepted") return true;
  }
  return false;
}

type TryState = "accepted" | "rejected" | "on_its_way" | "over";

/** Where an earlier try stands: by its transaction id when Shield gave one, else by the time since Shield was asked. */
export async function tryState(deps: Pick<OffersDeps, "chain" | "now">, lastTry: { at: number; transactionId: string | null }): Promise<TryState | null> {
  if (lastTry.transactionId !== null) {
    const read = await deps.chain.explorer.transactionStatus(lastTry.transactionId, { fresh: true });
    if (!read.ok) return null;
    if (read.value.present) return read.value.status === "accepted" ? "accepted" : "rejected";
  }
  return deps.now() - lastTry.at < RESEND_WAIT_MS ? "on_its_way" : "over";
}

/** Whether a try of the offer itself (not its words) was ever handed to Shield, and so may be on its way. */
const handed = (e: OfferSend): boolean => e.mayHaveLanded || e.status === "given_up" || e.lastTry !== null || (e.status === "asking" && e.stage === "offer");

/** Where an offer's words stand on this device: on chain (in the conversation), waiting in the outbox under this id, or neither (given up there, or never made). */
async function wordsOf(deps: SendDeps, offered: OfferedJob, entry: OfferSend): Promise<"landed" | "waiting" | "none" | "damaged"> {
  if (entry.stage === "offer") return "landed";
  const read = await loadBook(deps.messages.session);
  if (!read.ok) return "damaged";
  if (entry.message === null) return "none";
  const c = read.book.conversations.get(offered.conversationId);
  if (c?.messages.some((m) => m.mine && m.message.id === entry.message)) return "landed";
  const waiting = read.book.outbox.entries.find((e) => e.id === entry.message);
  return waiting && waiting.status !== "given_up" ? "waiting" : "none";
}

/**
 * The words of a failed offer, sent again before the offer: the same outbox entry when it waits
 * there (the same sealed bytes), or a new `offer` message with the same terms when it is gone (given
 * up on the messages page). Null once the words are on chain; otherwise how this try ended.
 */
async function wordsAgain(deps: SendDeps, offered: OfferedJob, entry: OfferSend, onStage?: (stage: SendStage) => void): Promise<OfferDone | null> {
  const state = await wordsOf(deps, offered, entry);
  if (state === "landed") return null;
  if (state === "damaged") return { ok: false, reason: "damaged" };
  let delivery: Delivery;
  if (state === "waiting" && entry.message !== null) delivery = await deliver(deps.messages, entry.message, onStage);
  else {
    const bytes = fromBase64Url(offered.terms);
    const book = await loadBook(deps.messages.session);
    const c = book.ok ? book.book.conversations.get(offered.conversationId) : undefined;
    if (!bytes || !c) return { ok: false, reason: book.ok ? "no_conversation" : "damaged" };
    const body = offerBody(c.application?.postingId ?? null, bytes);
    if (!body.ok) return { ok: false, reason: "bad_terms" };
    let kept = false;
    delivery = await sendMessage(
      deps.messages,
      c.id,
      "offer",
      body.value,
      async (tx, message: Message) => {
        const r = await changeIn<null, OfferRefusal>(tx, deps.now(), (s) => {
          const now = offerSendOf(s.sends, offered.ref);
          if (!now) return { refused: "no_entry" };
          return { store: { ...s, sends: withOfferSend(s.sends, { ...now, message: message.id as MessageId }) }, value: null };
        });
        kept = r.ok;
        return r.ok ? null : "offers_damaged";
      },
      onStage,
    );
    if (!kept) return { ok: false, reason: delivery.ok ? "bad_input" : messageRefusal(delivery.reason) };
  }
  if (delivery.ok && delivery.outcome.kind === "on_chain") return null;
  const outcome = delivery.ok ? fromLetter(delivery.outcome) : null;
  await change<null, never>(deps.session, deps.now(), (s) => {
    const now = offerSendOf(s.sends, offered.ref);
    if (!now) return { store: s, value: null };
    const problem: OutboxProblem | null = outcome === null ? null : outcome.kind === "not_sent" ? outcome.problem : outcome.kind === "maybe" ? "uncertain" : null;
    return { store: { ...s, sends: withOfferSend(s.sends, { ...now, stage: "message", status: "failed", problem }) }, value: null };
  });
  return outcome === null ? { ok: false, reason: "message_not_sent" } : { ok: true, ref: offered.ref, stage: "message", outcome };
}

/**
 * Sends a failed offer again: its words first when they are not on chain, then the offer with the
 * same nonce, `about` and deadline, so the same offer id. When an earlier try of the offer may have
 * landed, the business's records and the explorer are asked first: an offer found on chain is
 * finished and nothing is sent; one that may still be on its way is left (`still_pending`) until
 * RESEND_WAIT_MS after Shield was asked. The partner is read on chain again first, with every id
 * of the table: a partner retired since is refused, and the offer can then only be given up.
 */
export async function retryOffer(deps: SendDeps, ref: LocalId, onStage?: (stage: SendStage) => void): Promise<OfferDone> {
  return held(deps, offerLock(ref), async (): Promise<OfferDone> => {
    const store = await loadStore(deps.session);
    if (!store) return { ok: false, reason: "damaged" };
    const entry = offerSendOf(store.sends, ref);
    const offered = store.jobs.offered.find((o) => o.ref === ref);
    if (!entry || !offered) return { ok: false, reason: "no_entry" };
    if (entry.status === "given_up") return { ok: false, reason: "given_up" };
    if (entry.txIds.length >= MAX_TX_IDS) return { ok: false, reason: "too_many_tries" };
    const standing = await businessStanding(deps);
    if (standing) return { ok: false, reason: standing };
    if (handed(entry)) {
      const copies = await readCopies(deps);
      if (!copies.ok) return { ok: false, reason: "records_unreadable" };
      const accepted = copiesOf(copies.copies, offered).length > 0 ? true : await anyAccepted(deps.chain, entry.txIds);
      if (accepted === null) return { ok: false, reason: "chain_unreadable" };
      if (accepted) return finishedOffer(deps, offered);
      if (entry.lastTry !== null) {
        const t = await tryState(deps, entry.lastTry);
        if (t === null) return { ok: false, reason: "chain_unreadable" };
        if (t === "accepted") return finishedOffer(deps, offered);
        if (t === "on_its_way") return { ok: false, reason: "still_pending" };
      }
    }
    const listed = await partnerStanding(deps.chain, offered.partner);
    if (listed) return { ok: false, reason: listed };
    const h = await height(deps.chain);
    if (h === null) return { ok: false, reason: "chain_unreadable" };
    if (!beforeBound(h, offered.acceptBy)) return { ok: false, reason: "past_accept_by" };
    const call = offerCallOf(deps, offered);
    if (!call) return { ok: false, reason: "bad_input" };
    const words = await wordsAgain(deps, offered, entry, onStage);
    if (words !== null) return words;
    const at = deps.now();
    const asking = await change<OfferSend, OfferRefusal>(deps.session, at, (s) => {
      const now = offerSendOf(s.sends, ref);
      if (!now) return { refused: "no_entry" };
      if (now.status === "given_up" || now.txIds.length !== entry.txIds.length || now.lastTry?.at !== entry.lastTry?.at) return { refused: "in_progress" };
      const next: OfferSend = { ...now, stage: "offer", status: "asking", problem: null, mayHaveLanded: now.mayHaveLanded, lastTry: { at, transactionId: null } };
      return { store: { ...s, sends: withOfferSend(s.sends, next) }, value: next };
    });
    if (!asking.ok) return asking;
    return handOffer(deps, offered, call, onStage);
  });
}

async function finishedOffer(deps: OffersDeps, offered: OfferedJob): Promise<OfferDone> {
  const random16 = deps.random(16);
  await change<null, never>(deps.session, deps.now(), (s) => (offerSendOf(s.sends, offered.ref) ? finishOffer(s, offered, random16) : { store: s, value: null }));
  return { ok: true, ref: offered.ref, stage: "offer", outcome: { kind: "on_chain" } };
}

export type GiveUp = { readonly ok: true; readonly result: "removed" | "landed" | "given_up" } | { readonly ok: false; readonly reason: OfferRefusal };

/**
 * Gives up an offer that did not go: one whose offer was surely never sent is forgotten (its nonce
 * too), and its words, when they still wait in the outbox, are given up there, so they never go
 * without the offer; one found on chain is finished; one whose deadline is SETTLED_BLOCKS behind
 * the chain is forgotten (whatever lands of it cannot be accepted any more); any other is marked
 * given up, never sent again, and kept until it lands or its deadline passes.
 */
export async function giveUpOffer(deps: SendDeps, ref: LocalId): Promise<GiveUp> {
  return held(deps, offerLock(ref), async (): Promise<GiveUp> => {
    const store = await loadStore(deps.session);
    if (!store) return { ok: false, reason: "damaged" };
    const entry = offerSendOf(store.sends, ref);
    const offered = store.jobs.offered.find((o) => o.ref === ref);
    if (!entry || !offered) return { ok: false, reason: "no_entry" };
    const forget = async (): Promise<GiveUp> => {
      if (entry.stage === "message" && entry.message !== null && (await wordsOf(deps, offered, entry)) === "waiting") {
        const words = await giveUpMessage(deps.messages, entry.message);
        if (!words.ok) return { ok: false, reason: messageRefusal(words.reason) };
      }
      const r = await change<null, OfferRefusal>(deps.session, deps.now(), (s) => {
        const now = offerSendOf(s.sends, ref);
        if (!now) return { refused: "no_entry" };
        // A try of the offer itself on its way from another tab; the words alone never are (this lock is held while they go).
        if (now.status === "asking" && now.stage === "offer") return { refused: "in_progress" };
        return { store: { jobs: withoutOffered(s.jobs, ref), sends: withoutOfferSend(s.sends, ref) }, value: null };
      });
      return r.ok ? { ok: true, result: "removed" } : r;
    };
    if (entry.status === "asking" && entry.lastTry !== null && deps.now() - entry.lastTry.at < RESEND_WAIT_MS) return { ok: false, reason: "still_pending" };
    if (!handed(entry) || (entry.status === "failed" && !entry.mayHaveLanded)) return forget();
    const copies = await readCopies(deps);
    if (!copies.ok) return { ok: false, reason: "records_unreadable" };
    const accepted = copiesOf(copies.copies, offered).length > 0 ? true : await anyAccepted(deps.chain, entry.txIds);
    if (accepted === null) return { ok: false, reason: "chain_unreadable" };
    if (accepted) {
      await finishedOffer(deps, offered);
      return { ok: true, result: "landed" };
    }
    const h = await height(deps.chain);
    if (h === null) return { ok: false, reason: "chain_unreadable" };
    if (h > offered.acceptBy + SETTLED_BLOCKS) {
      const r = await change<null, OfferRefusal>(deps.session, deps.now(), (s) => ({ store: { jobs: withoutOffered(s.jobs, ref), sends: withoutOfferSend(s.sends, ref) }, value: null }));
      return r.ok ? { ok: true, result: "removed" } : r;
    }
    const r = await change<null, OfferRefusal>(deps.session, deps.now(), (s) => {
      const now = offerSendOf(s.sends, ref);
      if (!now) return { refused: "no_entry" };
      return { store: { ...s, sends: withOfferSend(s.sends, { ...now, status: "given_up", mayHaveLanded: true }) }, value: null };
    });
    return r.ok ? { ok: true, result: "given_up" } : r;
  });
}

export type SentCheck =
  | {
      readonly ok: true;
      readonly landed: number;
      readonly accepted: number;
      /** Offers with two or more unspent copies: the offer reached the chain twice (part 5, "A second copy"). */
      readonly twice: readonly LocalId[];
    }
  | { readonly ok: false; readonly reason: OfferRefusal };

/**
 * Reads the business's records (Shield asks the person first) and brings the kept offers up to date:
 * an offer whose copy is on chain is finished, and keeps its offer id; a later deadline on a copy
 * (an extension, from here or another device) becomes its deadline, and an extension kept here that
 * it covers is finished; one whose JobAccepted is in is marked accepted, with its job id, onward
 * account and hand-off value; a given-up offer whose deadline is behind the chain is forgotten.
 * Offers with two unspent copies are named in `twice`.
 */
export async function checkOffersSent(deps: OffersDeps): Promise<SentCheck> {
  if (!offersOpen(deps.chain)) return { ok: false, reason: "not_live" };
  const read = await readCopies(deps);
  if (!read.ok) return { ok: false, reason: "records_unreadable" };
  const h = await height(deps.chain);
  const random16 = deps.random(16);
  const r = await change<{ landed: number; accepted: number; twice: LocalId[] }, never>(deps.session, deps.now(), (s) => {
    let jobs = s.jobs;
    let sends = s.sends;
    let landed = 0;
    let accepted = 0;
    const twice: LocalId[] = [];
    let note: { conversationId: LocalId; text: string; random16: Uint8Array } | undefined;
    const usedJobs = new Set(jobs.offered.flatMap((o) => (o.job === null ? [] : [o.job])));
    for (const o of s.jobs.offered) {
      const mine = copiesOf(read.copies, o);
      const entry = offerSendOf(sends, o.ref);
      if (mine.length > 0 && entry) {
        sends = withoutOfferSend(sends, o.ref);
        landed++;
        if (!note) note = { conversationId: o.conversationId, text: NOTE_OFFER_SENT(o.days), random16 };
      }
      if (mine.length > 0) {
        const next = offerFromChain(o, read.copies, read.accepted, usedJobs);
        if (next.accepted && !o.accepted) accepted++;
        if (next !== o) jobs = withOffered(jobs, next);
        const ext = extendSendOf(sends, o.ref);
        if (ext && next.acceptBy >= ext.acceptBy) sends = withoutExtendSend(sends, o.ref);
        if (mine.filter((c) => c.unspent).length >= 2) twice.push(o.ref);
      }
      if (mine.length === 0 && entry?.status === "given_up" && h !== null && h > o.acceptBy + SETTLED_BLOCKS) {
        sends = withoutOfferSend(sends, o.ref);
        jobs = withoutOffered(jobs, o.ref);
      }
    }
    const store = jobs === s.jobs && sends === s.sends ? s : { jobs, sends };
    const value = { landed, accepted, twice };
    return note ? { store, value, note } : { store, value };
  });
  return r.ok ? { ok: true, ...r.value } : { ok: false, reason: r.reason };
}

// ---- The customer --------------------------------------------------------------------------------

/**
 * Where an offer found in the records stands, for the account it was made to: `open` when every
 * check of docs/architecture/HANDOFF.md, part 5, passed and it may be accepted; otherwise the first
 * check that failed, in the order of part 5, each with its own words on the page:
 *   second_copy       check 8: its offer id already has a ReviewTicket here, spent or not, or a job
 *                     kept here from the same business and `about`: the same offer landed twice;
 *                     nothing is signed for it. Checked first: it is never shown as open;
 *   accepting         an acceptance was handed to Shield and may have landed, or did, and its ticket is not read yet;
 *   not_this_business check 2: the account it came from is not the conversation's, or does not hold the conversation's name now;
 *   person_account    check 2: it came from a person's account, which is never reviewed;
 *   unknown_kind      check 3: its kind is not 1, 2 or 3, or its `ext` is not 0;
 *   kind_mismatch     check 4: its kind does not fit this account (1 or 2 for a person's, 3 for a business's);
 *   partner_gone      check 5: the partner app it names is in the app's table and retired on chain;
 *   partner_unlisted  check 5: in the app's table and never added on chain;
 *   partner_unknown   check 5: not in the app's table;
 *   no_terms          check 6: no `offer` message from the other side in its conversation reads strictly, carries its kind and hashes to its terms;
 *   bad_offer         check 7: no copy's own deadline counts (a whole day this app could set, less than 366 days ahead);
 *   past_accept_by    check 7: the deadline that counts leaves ACCEPT_WINDOW_BLOCKS or fewer (beforeBound), or has passed;
 *   unchecked         the chain (the business's name and kind, the partner list, the height) could not be read, so it cannot be accepted now.
 */
export type OfferState =
  | "open"
  | "second_copy"
  | "accepting"
  | "not_this_business"
  | "person_account"
  | "unknown_kind"
  | "kind_mismatch"
  | "partner_gone"
  | "partner_unlisted"
  | "partner_unknown"
  | "no_terms"
  | "bad_offer"
  | "past_accept_by"
  | "unchecked";

/** A record as listed, with the deadline it carries. */
export type ListedDeadline = { readonly record: ListedRecord; readonly acceptBy: number };

export type FoundOffer = {
  /** The offer id, as the decimal text of its field. */
  readonly offerId: string;
  readonly conversationId: LocalId;
  /** The account the offer came from (the record's `business`). */
  readonly account: string;
  /** The deadline check 7 gives (a slip's when `extended`); when no copy's own counts, the latest copy's. */
  readonly acceptBy: number;
  readonly about: string;
  readonly state: OfferState;
  /** The record's kind, as it holds it: check 3 says whether it is one this app knows. */
  readonly kind: number;
  /** The partner id the record names: 0 for none. */
  readonly partner: number;
  /** The terms the `offer` message carried, read strictly, once check 6 found the message whose bytes hash to the record's terms; null before that or without it. */
  readonly terms: Terms | null;
  /** base64url of those terms bytes, as `terms` is. */
  readonly termsBytes: string | null;
  /** The deadline is a slip's: the acceptance is `accept_extended`. */
  readonly extended: boolean;
  /** How many unspent copies of this offer this account holds: one, unless it landed twice. */
  readonly copies: number;
  /** The copy an acceptance spends, as listed (the one check 7 gives); null when there is none to send. */
  readonly record: ListedRecord | null;
  /** The slip it spends with it, as listed, or null for `accept`. */
  readonly slip: ListedRecord | null;
  /** Every unspent copy and slip of the offer, as listed, for a try sent again while an earlier one may still land. */
  readonly listed?: { readonly copies: readonly ListedDeadline[]; readonly slips: readonly ListedDeadline[] };
};

/** An `offer` message whose terms hash to no JobOffer of this account: shown with no terms and no button (part 5, "Words without an offer"). */
export type LooseWords = { readonly conversationId: LocalId; readonly messageId: string };

export type FoundOffers = {
  readonly ok: true;
  readonly offers: readonly FoundOffer[];
  /** Offers whose `about` ties to no conversation of this account: junk, not shown. */
  readonly ignored: number;
  /** The height the checks were made at, or null when it could not be read. */
  readonly height: number | null;
  /** The words of offers that have not arrived (or never will). */
  readonly words: readonly LooseWords[];
};

/** Whether a kept acceptance is with Shield, may have reached the chain, or did: until its ticket is read, nothing is signed for it again without asking the chain. */
const mayStillLand = (a: AcceptSend): boolean => a.status !== "failed" || a.mayHaveLanded;

const refusalOf = (state: OfferState): AcceptRefusal | null => (state === "open" ? null : state === "accepting" ? "in_progress" : state === "unchecked" ? "chain_unreadable" : state);

/** The words of an offer the other side sent in a conversation, read strictly, with the hash of their bytes. */
type TheirWords = { readonly id: string; readonly bytes: Uint8Array; readonly terms: Terms; readonly hash: bigint };

type Tie = { readonly id: LocalId; readonly address: string | null; readonly name: Name | null; readonly pairKey: Uint8Array; readonly words: readonly TheirWords[] };

/** The `offer` messages the other side sent in a conversation, each read strictly (core's `offerTerms`: part 4's format rule, not the writing rule). */
function theirWords(c: Conversation): TheirWords[] {
  const out: TheirWords[] = [];
  for (const m of c.messages) {
    if (m.mine || m.message.kind !== "offer") continue;
    const read = offerTerms(m.message as Message<"offer">);
    if (read.ok) out.push({ id: m.message.id, bytes: read.value.bytes, terms: read.value.terms, hash: termsHash(read.value.bytes) });
  }
  return out;
}

/** The connected conversations of this account, with their pair keys (the caller wipes them) and the offer words the other side sent. */
async function ties(session: OffersDeps["session"]): Promise<Tie[] | null> {
  return session.transaction(async (tx) => {
    const read = await readBook(tx);
    if (!read.ok) return null;
    const out: Tie[] = [];
    for (const c of read.book.conversations.values()) {
      if (c.hello.status !== "connected") continue;
      const pairKey = pairKeyOf(read.book.keys, c);
      if (pairKey) out.push({ id: c.id, address: c.them.address, name: c.them.name, pairKey, words: theirWords(c) });
    }
    return out;
  });
}

/** Check 2: the business of one offer against its conversation, read fresh from the chain. */
async function checkBusiness(chain: ChainContext, business: string, tie: Tie): Promise<OfferState | null> {
  if (tie.address !== business || tie.name === null) return "not_this_business";
  const key = nameKey(tie.name);
  if (!key.ok) return "not_this_business";
  const [nameOf, kind] = await Promise.all([readNameOf(chain, business, { fresh: true }), readAccountKind(chain, business, { fresh: true })]);
  if (!nameOf.ok || !kind.ok) return "unchecked";
  if (kind.value === "person") return "person_account";
  if (kind.value !== "business" || nameOf.value !== key.value) return "not_this_business";
  return null;
}

/** Check 5: the partner an offer names, against the list read on chain for every id of core's table. */
function partnerCheck(partner: number, read: Awaited<ReturnType<typeof readOfferPartners>>): OfferState | null {
  if (!read.ok) return "unchecked";
  if (partner === NO_PARTNER) return null;
  if (partnerApp(partner) === undefined) return "partner_unknown";
  const status = read.partners.find((p) => p.id === partner)?.status;
  return status === "active" ? null : status === "retired" ? "partner_gone" : status === "never_added" ? "partner_unlisted" : "unchecked";
}

/** A record's `_nonce`, as its text gives it: what tells two copies of one offer apart. */
export const nonceOf = (record: ListedRecord): string | null => /_nonce:\s*([0-9]+group)/.exec(record.recordPlaintext)?.[1] ?? null;

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

type Copy = { readonly offer: JobOfferAnyKind; readonly record: ListedRecord };

/**
 * Finds the job offers sent to this account: asks Shield for the records (the person approves),
 * groups the unspent JobOffer records by offer id (copies of one offer: the same offer can land
 * twice), ties each group to a conversation by its `about`, ignores the rest, and runs the
 * acceptor's check on each tied group (HANDOFF.md, part 5). The order Shield lists records in
 * never decides: a group is judged by its deadlines (check 7), not by its first copy.
 * Acceptances that landed while no page was open are kept here too (their tickets read).
 * `retrying` names an offer whose kept acceptance surely never landed or is over: it is checked as
 * a new one, so it can be sent again.
 *
 * Check 6 reads the `offer` messages the conversations hold, so with the messages flow given (a
 * page's deps), the letters are read first (Shield asks for those records too), and a failed read
 * leaves the conversations as they were. `words: false` skips it: an acceptance and its follow-ups
 * use the words already read.
 */
export async function findOffers(
  deps: OffersDeps & { readonly messages?: MessagesDeps },
  options: { readonly retrying?: string; readonly words?: boolean } = {},
): Promise<FoundOffers | { readonly ok: false; readonly reason: AcceptRefusal }> {
  if (!offersOpen(deps.chain)) return { ok: false, reason: "not_live" };
  if (options.words !== false && deps.messages) {
    try {
      await refreshMessages(deps.messages);
    } catch {
      // The conversations stay as they were; check 6 reads what they hold.
    }
  }
  const read = await deps.port.records();
  if (!read.ok) return { ok: false, reason: "records_unreadable" };
  const first = await loadStore(deps.session);
  if (!first) return { ok: false, reason: "damaged" };
  const conversations = await ties(deps.session);
  if (!conversations) return { ok: false, reason: "damaged" };
  const me = deps.me.address;
  const network = deps.chain.explorer.network;
  try {
    const tickets = new Map<string, { job: string; business: string; acceptBy: number }>();
    const handoffs = new Map<string, string>();
    // Every JobOffer this account holds, spent or not: words whose hash is none of theirs are words without an offer.
    const offerTermsHeld = new Set<string>();
    for (const raw of read.records) {
      const t = decodeReviewTicketRecord(raw);
      if (t.ok && t.value.owner === me && !tickets.has(t.value.offerId.toString())) tickets.set(t.value.offerId.toString(), { job: t.value.job.toString(), business: t.value.business, acceptBy: t.value.acceptBy });
      const a = decodeAcceptedRecord(raw);
      if (a.ok && a.value.owner === me) handoffs.set(a.value.offerId.toString(), a.value.handoff.toString());
      const o = decodeJobOfferAnyKind(raw);
      if (o.ok && o.value.owner === me) offerTermsHeld.add(o.value.terms.toString());
    }
    await keepTickets(deps, tickets, handoffs, await restorable(deps, read.records, conversations, first));
    const store = (await loadStore(deps.session)) ?? first;

    const h = await height(deps.chain);
    const groups = new Map<string, Copy[]>();
    for (const record of spendableRecords(read.records, JOB_OFFER_RECORD, me, network)) {
      const decoded = decodeJobOfferAnyKind(record);
      if (!decoded.ok || decoded.value.owner !== me) continue;
      const id = decoded.value.offerId.toString();
      groups.set(id, [...(groups.get(id) ?? []), { offer: decoded.value, record: record as unknown as ListedRecord }]);
    }
    const slips: { value: { business: string; offerId: bigint; acceptBy: number }; record: ListedRecord }[] = [];
    for (const record of spendableRecords(read.records, EXTENSION_RECORD, me, network)) {
      const d = decodeExtensionRecord(record);
      if (d.ok && d.value.owner === me) slips.push({ value: d.value, record: record as unknown as ListedRecord });
    }
    // The partner list, read once for every id of core's table whatever the offers name (part 9), and only when an offer reaches check 5.
    let partners: Awaited<ReturnType<typeof readOfferPartners>> | null = null;
    const partnerList = async () => (partners ??= await readOfferPartners(deps.chain));

    const offers: FoundOffer[] = [];
    const seen = new Set<string>();
    let ignored = 0;
    for (const [offerId, group] of groups) {
      const head = group[0] as Copy;
      // Copies of one offer say the same thing but their deadline: the program hashes everything else into the offer id. Any other is left out.
      const o = head.offer;
      const copies = group.filter((c) => c.offer.business === o.business && sameBytes(c.offer.about, o.about) && c.offer.kind === o.kind && c.offer.terms === o.terms && c.offer.partner === o.partner && c.offer.ext === o.ext);
      // Check 1: the `about` ties the offer to one of this account's conversations.
      let tie: Tie | null = null;
      for (const c of conversations) {
        if (await aboutMatches(c.pairKey, o.about)) {
          tie = c;
          break;
        }
      }
      if (!tie) {
        ignored++;
        continue;
      }
      seen.add(offerId);
      const about = toBase64Url(o.about);
      const mySlips = slips.filter((s) => s.value.offerId === o.offerId && s.value.business === o.business);
      const listed = { copies: copies.map((c) => ({ record: c.record, acceptBy: c.offer.acceptBy })), slips: mySlips.map((s) => ({ record: s.record, acceptBy: s.value.acceptBy })) };
      const latestCopy = Math.max(...copies.map((c) => c.offer.acceptBy));
      const base = { offerId, conversationId: tie.id, account: o.business, about, kind: o.kind, partner: o.partner, copies: copies.length, listed };
      const shut = (state: OfferState, acceptBy = latestCopy): FoundOffer => ({ ...base, acceptBy, state, terms: null, termsBytes: null, extended: false, record: null, slip: null });

      const kept = acceptSendOf(store.sends, offerId);
      // Check 8 first: a second copy of an accepted offer is never shown as open, nor as anything else that could be signed.
      if (tickets.has(offerId) || store.jobs.received.some((r) => r.business === o.business && r.about === about)) {
        offers.push(shut("second_copy"));
        continue;
      }
      if (kept && mayStillLand(kept) && options.retrying !== offerId) {
        offers.push(shut("accepting", kept.slip ?? kept.acceptBy));
        continue;
      }
      const business = await checkBusiness(deps.chain, o.business, tie);
      if (business !== null) {
        offers.push(shut(business));
        continue;
      }
      if ((o.kind !== 1 && o.kind !== 2 && o.kind !== 3) || o.ext !== 0n) {
        offers.push(shut("unknown_kind"));
        continue;
      }
      if (!kindsFor(deps.me.kind).includes(o.kind)) {
        offers.push(shut("kind_mismatch"));
        continue;
      }
      const partner = partnerCheck(o.partner, await partnerList());
      if (partner !== null) {
        offers.push(shut(partner));
        continue;
      }
      // Check 6: the words this offer's terms hash is of, sent by the other side in its conversation, carrying its kind at offset 1.
      const words = tie.words.find((w) => w.bytes[1] === o.kind && w.hash === o.terms);
      if (!words) {
        offers.push(shut("no_terms"));
        continue;
      }
      if (h === null) {
        offers.push(shut("unchecked"));
        continue;
      }
      const choice = chooseDeadline(
        copies.map((c) => c.offer.acceptBy),
        mySlips.map((s) => s.value.acceptBy),
        h,
      );
      if (!choice.ok) {
        offers.push(shut(choice.reason, choice.deadline ?? latestCopy));
        continue;
      }
      const slip = choice.slip === null ? null : (mySlips[choice.slip] as (typeof mySlips)[number]);
      offers.push({
        ...base,
        acceptBy: choice.deadline,
        state: "open",
        terms: words.terms,
        termsBytes: toBase64Url(words.bytes),
        extended: slip !== null,
        record: (copies[choice.copy] as Copy).record,
        slip: slip?.record ?? null,
      });
    }
    // Pending acceptances whose offer is no longer listed as unspent: shown as being accepted.
    for (const a of store.sends.accepts) {
      if (seen.has(a.offerId) || tickets.has(a.offerId)) continue;
      offers.push({
        offerId: a.offerId,
        conversationId: a.conversationId,
        account: a.from,
        acceptBy: a.slip ?? a.acceptBy,
        about: a.about,
        state: "accepting",
        kind: a.kind,
        partner: a.partner,
        terms: null,
        termsBytes: null,
        extended: a.slip !== null,
        copies: 0,
        record: null,
        slip: null,
      });
    }
    // Words without an offer: the other side's `offer` messages whose terms hash to no JobOffer of this account, nor to a job kept here.
    const keptTerms = new Set(
      store.jobs.received.flatMap((r) => {
        const b = r.terms === null ? null : fromBase64Url(r.terms);
        return b ? [termsHash(b).toString()] : [];
      }),
    );
    const words: LooseWords[] = conversations.flatMap((c) => c.words.filter((w) => !offerTermsHeld.has(w.hash.toString()) && !keptTerms.has(w.hash.toString())).map((w) => ({ conversationId: c.id, messageId: w.id })));
    return { ok: true, offers, ignored, height: h, words };
  } finally {
    for (const c of conversations) c.pairKey.fill(0);
  }
}

/**
 * An accepted job as kept on this side, from a ticket alone: the members of the hand-off are not
 * in a ticket, so they are left empty (a device restored from a file saved before accepting).
 */
const receivedOf = (job: string, conversationId: LocalId, business: string, about: string, acceptBy: number): Omit<ReceivedJob, "at"> => ({
  job,
  conversationId,
  business,
  about,
  acceptBy,
  stage: "accepted",
  kind: null,
  partner: null,
  terms: null,
  slip: null,
  onward: null,
  handoff: null,
});

/** A received job made from an unspent ticket alone, and the offer id the ticket names. */
type FromTicket = { readonly offerId: string; readonly job: ReceivedJob };

/**
 * The jobs of this account's unspent ReviewTickets that are not kept here: what a device restored
 * from a saved-account file made before accepting needs, since the acceptance entry, and so the
 * job, was kept only on the device that accepted. The job, the business and accept_by come from
 * the ticket. Its conversation is the one the accepted offer's `about` checks against, when Shield
 * still lists that (spent) JobOffer; otherwise the connected conversation with the ticket's
 * business account, with an `about` made here under that conversation's pair key (the offer's own
 * is not in the ticket). A ticket whose business has no connected conversation here is not kept:
 * a received job is always tied to one. Every check and every random draw happens here, before the
 * vault transaction.
 */
async function restorable(deps: OffersDeps, records: readonly unknown[], conversations: readonly Tie[], store: Store): Promise<FromTicket[]> {
  const out: FromTicket[] = [];
  const at = deps.now();
  for (const raw of spendableRecords(records, REVIEW_TICKET_RECORD, deps.me.address, deps.chain.explorer.network)) {
    const t = decodeReviewTicketRecord(raw);
    if (!t.ok || t.value.owner !== deps.me.address) continue;
    const ticket = t.value;
    const job = ticket.job.toString();
    const offerId = ticket.offerId.toString();
    if (store.jobs.received.some((r) => r.job === job) || out.some((x) => x.job.job === job)) continue;
    // An acceptance kept here keeps its job, with the hand-off's members, once its ticket is read (keepTickets).
    if (store.sends.accepts.some((a) => a.offerId === offerId)) continue;
    let tie: { conversationId: LocalId; about: Uint8Array } | null = null;
    for (const rawOffer of records) {
      const o = decodeJobOfferRecord(rawOffer);
      if (!o.ok || o.value.owner !== deps.me.address || o.value.offerId !== ticket.offerId || o.value.business !== ticket.business) continue;
      for (const c of conversations) {
        if (await aboutMatches(c.pairKey, o.value.about)) {
          tie = { conversationId: c.id, about: o.value.about };
          break;
        }
      }
      if (tie) break;
    }
    if (!tie) {
      const c = conversations.find((x) => x.address === ticket.business);
      if (c) tie = { conversationId: c.id, about: await aboutFor(c.pairKey, deps.random(16)) };
    }
    if (!tie) continue;
    const received: ReceivedJob = { ...receivedOf(job, tie.conversationId, ticket.business, toBase64Url(tie.about), ticket.acceptBy), at };
    // Only a job that reads back as core's: one that would not would lock every later look out.
    if (!parseJobs({ v: JOBS_VERSION, offered: [], received: [received] }).ok) continue;
    out.push({ offerId, job: received });
  }
  return out;
}

/**
 * Keeps the job of every acceptance whose ticket is in: its entry gone, the job in core's `jobs`
 * with the hand-off's members (the kind, the partner, the terms bytes, the slip used, the onward
 * account and, when this account is the onward account and Shield lists its Accepted record, the
 * hand-off value), a line in the conversation. Its deadline is the ticket's: the one the acceptance
 * used. A hand-off value read later is kept then. Then the jobs of unspent tickets with no
 * acceptance entry here (`restorable`), with no line: the acceptance was made on another device.
 */
async function keepTickets(deps: OffersDeps, tickets: ReadonlyMap<string, { job: string; business: string; acceptBy: number }>, handoffs: ReadonlyMap<string, string>, fromTickets: readonly FromTicket[] = []): Promise<void> {
  const random16 = deps.random(16);
  const at = deps.now();
  const me = deps.me.address;
  const offerOfJob = new Map([...tickets].map(([offerId, t]) => [t.job, offerId]));
  await change<null, never>(deps.session, at, (s) => {
    let jobs = s.jobs;
    let sends = s.sends;
    let note: { conversationId: LocalId; text: string; random16: Uint8Array } | undefined;
    for (const a of s.sends.accepts) {
      const t = tickets.get(a.offerId);
      if (!t) continue;
      sends = withoutAcceptSend(sends, a.offerId);
      if (!jobs.received.some((r) => r.job === t.job) && jobs.received.length < MAX_RECEIVED_JOBS) {
        const handoff = a.onward === me ? (handoffs.get(a.offerId) ?? null) : null;
        const received: ReceivedJob = { ...receivedOf(t.job, a.conversationId, a.from, a.about, t.acceptBy), kind: a.kind, partner: a.partner, terms: a.terms, slip: a.slip, onward: a.onward, handoff, at };
        jobs = withReceived(jobs, received);
        note ??= { conversationId: a.conversationId, text: NOTE_OFFER_ACCEPTED, random16 };
      }
    }
    for (const r of jobs.received) {
      if (r.handoff !== null || r.onward !== me) continue;
      const offerId = offerOfJob.get(r.job);
      const handoff = offerId === undefined ? undefined : handoffs.get(offerId);
      if (handoff !== undefined) jobs = withReceived(jobs, { ...r, handoff });
    }
    for (const r of fromTickets) {
      if (s.sends.accepts.some((a) => a.offerId === r.offerId)) continue;
      if (jobs.received.some((x) => x.job === r.job.job) || jobs.received.length >= MAX_RECEIVED_JOBS) continue;
      jobs = withReceived(jobs, r.job);
    }
    const store = jobs === s.jobs && sends === s.sends ? s : { jobs, sends };
    return note ? { store, value: null, note } : { store, value: null };
  });
}

/** Whether an account may be named to take the hand-off of an offer from `business`: an address, not the zero address, not the business (both acceptances refuse those). */
export function onwardRefusal(onward: unknown, business: string): "bad_onward" | "onward_zero" | "onward_business" | null {
  if (typeof onward !== "string" || !isAddress(onward)) return "bad_onward";
  if (onward === ZERO_ADDRESS) return "onward_zero";
  return onward === business ? "onward_business" : null;
}

/**
 * Accepts an offer: every check of part 5 is made again first (findOffers, fresh), and an earlier
 * try that may have landed is looked for. `onward` is the account that takes the hand-off record
 * (Accepted): this account when null, and always this account when the offer names no partner
 * app; never the zero address or the business, refused before Shield is asked. The acceptance is
 * `accept` with the copy check 7 gives, or `accept_extended` with that slip and the copy whose own
 * deadline is the latest that counts. `valid_until` is the height read plus ACCEPT_WINDOW_BLOCKS,
 * and the acceptance is refused, never shortened, unless that is below the deadline it uses. While
 * an earlier try may still land, a try sends the same copy, the same slip and the same onward
 * account, with a fresh `valid_until`. The entry is kept before Shield is asked. A refused
 * acceptance (`not_sent` with problem "rejected") means the offer can no longer be accepted: the
 * page says not to start work.
 */
export async function acceptOffer(deps: OffersDeps, offerId: string, onward: string | null = null, onStage?: (stage: SendStage) => void): Promise<AcceptDone> {
  return held(deps, acceptLock(offerId), async (): Promise<AcceptDone> => {
    const store = await loadStore(deps.session);
    if (!store) return { ok: false, reason: "damaged" };
    const prior = acceptSendOf(store.sends, offerId);
    if (prior) {
      // An acceptance on chain is never signed again, however long Shield's list takes to show its ticket.
      if (prior.status === "landed") return landedAccept(deps, offerId);
      if (prior.txIds.length >= MAX_TX_IDS) return { ok: false, reason: "too_many_tries" };
      if (prior.status === "asking" && prior.lastTry !== null && deps.now() - prior.lastTry.at < RESEND_WAIT_MS) return { ok: false, reason: "still_pending" };
      if (prior.mayHaveLanded) {
        const accepted = await anyAccepted(deps.chain, prior.txIds);
        if (accepted === null) return { ok: false, reason: "chain_unreadable" };
        if (accepted) return landedAccept(deps, offerId);
        if (prior.lastTry !== null) {
          const t = await tryState(deps, prior.lastTry);
          if (t === null) return { ok: false, reason: "chain_unreadable" };
          if (t === "accepted") return landedAccept(deps, offerId);
          if (t === "on_its_way") return { ok: false, reason: "still_pending" };
        }
      }
    }
    const found = await findOffers(deps, prior ? { retrying: offerId, words: false } : { words: false });
    if (!found.ok) return found;
    const offer = found.offers.find((o) => o.offerId === offerId);
    if (!offer) return { ok: false, reason: "no_offer" };
    if (offer.state === "accepting" && !offer.record) return { ok: false, reason: "may_still_land" };
    const refused = refusalOf(offer.state);
    if (refused) return { ok: false, reason: refused };
    if (!offer.record || found.height === null || offer.termsBytes === null || (offer.kind !== 1 && offer.kind !== 2 && offer.kind !== 3)) return { ok: false, reason: "chain_unreadable" };
    // The onward account, before anything: this account unless another is named, and this account only when the offer names no partner app.
    const to = onward ?? deps.me.address;
    if (offer.partner === NO_PARTNER && to !== deps.me.address) return { ok: false, reason: "onward_no_partner" };
    const bad = onwardRefusal(to, offer.account);
    if (bad) return { ok: false, reason: bad };
    let copy: ListedDeadline = { record: offer.record, acceptBy: offer.listed?.copies.find((c) => c.record === offer.record)?.acceptBy ?? offer.acceptBy };
    let slip: ListedDeadline | null = offer.slip === null ? null : { record: offer.slip, acceptBy: offer.acceptBy };
    // While an earlier try may still land, the same copy, slip and onward account: two copies spent apart could both land.
    if (prior && prior.mayHaveLanded && !(prior.landBy !== null && found.height > prior.landBy + SETTLED_BLOCKS)) {
      if (to !== prior.onward) return { ok: false, reason: "onward_changed" };
      const same = offer.listed?.copies.find((c) => nonceOf(c.record) === prior.copy);
      const sameSlip = prior.slip === null ? null : offer.listed?.slips.find((s) => s.acceptBy === prior.slip);
      if (!same || (prior.slip !== null && !sameSlip)) return { ok: false, reason: "may_still_land" };
      copy = same;
      slip = sameSlip ?? null;
    }
    const deadline = slip?.acceptBy ?? copy.acceptBy;
    // Never the deadline itself, and never shortened to fit under it: refused instead.
    if (!beforeBound(found.height, deadline)) return { ok: false, reason: "past_accept_by" };
    const copyNonce = nonceOf(copy.record);
    const salt = fieldBytes(deps.random);
    if (!salt || copyNonce === null) return { ok: false, reason: "bad_input" };
    const validUntil = found.height + ACCEPT_WINDOW_BLOCKS;
    const call = slip === null ? acceptInputs(copy.record, salt, to, validUntil) : acceptExtendedInputs(copy.record, slip.record, salt, to, validUntil);
    if (!call.ok) {
      const why = call.reason;
      return { ok: false, reason: why === "past_accept_by" || why === "onward_business" ? why : why === "zero_address" ? "onward_zero" : why === "bad_address" ? "bad_onward" : "bad_input" };
    }
    const kind = offer.kind as TermsKind;
    const at = deps.now();
    const asking = await change<AcceptSend, AcceptRefusal>(deps.session, at, (s) => {
      const now = acceptSendOf(s.sends, offerId);
      if (now?.status === "landed") return { refused: "already_accepted" };
      if (now && now.status === "asking" && now.lastTry !== null && at - now.lastTry.at < RESEND_WAIT_MS) return { refused: "in_progress" };
      if (!now && s.sends.accepts.length >= MAX_ACCEPT_SENDS) return { refused: "full" };
      const entry: AcceptSend = {
        offerId,
        conversationId: offer.conversationId,
        from: offer.account,
        about: offer.about,
        acceptBy: copy.acceptBy,
        copy: copyNonce,
        slip: slip?.acceptBy ?? null,
        onward: to,
        kind,
        partner: offer.partner,
        terms: offer.termsBytes as string,
        status: "asking",
        problem: null,
        mayHaveLanded: now?.mayHaveLanded ?? false,
        lastTry: { at, transactionId: null },
        landBy: Math.max(now?.landBy ?? 0, validUntil),
        txIds: now?.txIds ?? [],
      };
      return { store: { ...s, sends: withAcceptSend(s.sends, entry) }, value: entry };
    });
    if (!asking.ok) return asking;
    const outcome = await deps.port.send(call.value, onStage);
    const after = deps.now();
    await change<null, never>(deps.session, after, (s) => {
      const now = acceptSendOf(s.sends, offerId);
      if (!now) return { store: s, value: null };
      const next: AcceptSend =
        outcome.kind === "on_chain"
          ? { ...now, status: "landed", problem: null, mayHaveLanded: true }
          : outcome.kind === "not_sent"
            ? { ...now, status: "failed", problem: outcome.problem as OutboxProblem, lastTry: now.mayHaveLanded ? now.lastTry : null }
            : { ...now, status: "failed", problem: "uncertain", mayHaveLanded: true, lastTry: { at: now.lastTry?.at ?? after, transactionId: outcome.transactionId }, txIds: withTxId(now.txIds, outcome.transactionId) };
      return { store: { ...s, sends: withAcceptSend(s.sends, next) }, value: null };
    });
    if (outcome.kind === "on_chain") {
      // The ticket is read now when Shield already lists it; otherwise the next look keeps the job.
      await findOffers(deps, { words: false });
    }
    return { ok: true, offerId, outcome };
  });
}

/**
 * An acceptance the chain has (Shield said so, or the explorer reads a try of it as accepted): its
 * entry is marked landed and nothing is signed. The ticket is read now when Shield already lists
 * it; otherwise the next look keeps the job.
 */
async function landedAccept(deps: OffersDeps, offerId: string): Promise<AcceptDone> {
  const marked = await change<null, never>(deps.session, deps.now(), (s) => {
    const now = acceptSendOf(s.sends, offerId);
    if (!now || now.status === "landed") return { store: s, value: null };
    return { store: { ...s, sends: withAcceptSend(s.sends, { ...now, status: "landed", problem: null, mayHaveLanded: true }) }, value: null };
  });
  if (!marked.ok) return marked;
  await findOffers(deps, { words: false });
  return { ok: true, offerId, outcome: { kind: "on_chain" } };
}

export type AcceptGiveUp = { readonly ok: true; readonly result: "removed" | "landed" } | { readonly ok: false; readonly reason: AcceptRefusal };

/**
 * Gives up an acceptance that did not go. One that surely never reached the chain is forgotten.
 * One that may have: its ticket is looked for, and it is forgotten only once the chain is
 * SETTLED_BLOCKS past the last block any try could land in, with no try read as accepted.
 */
export async function giveUpAccept(deps: OffersDeps, offerId: string): Promise<AcceptGiveUp> {
  return held(deps, acceptLock(offerId), async (): Promise<AcceptGiveUp> => {
    const store = await loadStore(deps.session);
    if (!store) return { ok: false, reason: "damaged" };
    const entry = acceptSendOf(store.sends, offerId);
    if (!entry) return { ok: false, reason: "no_entry" };
    const forget = async (): Promise<AcceptGiveUp> => {
      const r = await change<null, AcceptRefusal>(deps.session, deps.now(), (s) => ({ store: { ...s, sends: withoutAcceptSend(s.sends, offerId) }, value: null }));
      return r.ok ? { ok: true, result: "removed" } : r;
    };
    if (entry.status === "asking" && entry.lastTry !== null && deps.now() - entry.lastTry.at < RESEND_WAIT_MS) return { ok: false, reason: "still_pending" };
    if (!entry.mayHaveLanded && entry.status === "failed") return forget();
    const found = await findOffers(deps, { words: false });
    if (!found.ok) return found;
    const still = (await loadStore(deps.session))?.sends.accepts.find((a) => a.offerId === offerId);
    if (!still) return { ok: true, result: "landed" };
    // On chain: kept until its ticket is read, so the job is kept with it.
    if (still.status === "landed") return { ok: false, reason: "already_accepted" };
    const accepted = await anyAccepted(deps.chain, entry.txIds);
    if (accepted === null || found.height === null) return { ok: false, reason: "chain_unreadable" };
    if (accepted) return { ok: false, reason: "may_still_land" };
    if (entry.landBy === null || found.height <= entry.landBy + SETTLED_BLOCKS) return { ok: false, reason: "may_still_land" };
    return forget();
  });
}
