// A business responds to another business's opportunity: one function over the vault, the letters
// port (the wallet's one write path, with a private fee) and chain's readers. It follows
// app/src/apply, an application to a job, step for step; what differs is said where it differs.
//
// The response is core's `opportunity_response` message (the opportunity's poster and id, the
// responder's registered business name, a note of up to 2,000 bytes, and optionally one of its own
// listings), sealed by crypto's `sealResponse` to the opportunity's hybrid response key (P-256 and
// ML-KEM-768, published with the opportunity) and sent as one record of the letters program's signed
// `hello` function to the poster's account, under the poster's lookup id (crypto's
// `opportunityLookupId`, the design's O-10: one id per poster). Shield asks the business to sign it,
// and the letters program writes its account into the record as the sender. Only the poster can
// open the words; the poster's app checks that the sender holds the name the response carries.
//
// Refused before anything is sealed or signed, each with nothing sent and nothing paid:
//
//   not_a_business       a person's account (the vault knows its own kind; an account's kind is for good)
//   no_name              no registered name yet
//   own_opportunity      the account's own opportunity
//   closed, expired,     the opportunity as the chain has it now (read again just before sealing),
//   removed              or one this app's hide list names (./hide_list.ts), read as removed
//   no_opportunity       the chain holds no such opportunity
//   name_not_held,       the poster no longer holds the business name, or it could not be checked
//   name_unchecked
//   response_key_not_supported  a response key this app cannot seal to yet (ML-KEM-1024)
//   too_long             a note over core's 2,000 bytes, or a response that would not fit one hello record
//   bad_note             a note or listing id core does not take
//   already_responded    this account responded to it before, or has a response to it on its way
//                        (core's responded marker, written when the response is sealed, before
//                        Shield is asked)
//   no_private_fee       the wallet says it cannot pay a private fee. A public fee would name the
//                        responder beside the poster, so nothing ever falls back to one
//   not_live             the opportunities, names or letters program is not in chain's table
//   opportunity_unchecked the chain could not be read just before sealing
//
// What the chain does NOT stop (rule K-04): responding once is this app's rule, kept in this vault.
// Another device without this vault, another app or a second account can respond again; the
// letters program takes any letter from anyone. The cost of the signature: the poster keeps a record
// that proves which account sent the response, so it cannot be denied.

import {
  type ChainContext,
  type ChainOpportunity,
  HELLO_BYTES,
  LETTERS_PROGRAM,
  NAMES_PROGRAM,
  type NameCheck,
  OPPORTUNITIES_PROGRAM,
  type OpportunityStatus,
  RESPONSE_ALGS_SEALABLE,
  helloInputs,
  programTable,
  readOpportunity,
} from "@kalux/chain";
import {
  EMPTY_OPPORTUNITIES,
  type Keys,
  type LocalId,
  MAX_CONVERSATIONS,
  MAX_NOTE_BYTES,
  MAX_SENT_RESPONSES,
  type Message,
  type Name,
  type Opportunities,
  type OpportunityId,
  cleanBlock,
  emptyKeys,
  hasResponded,
  localIdFrom,
  makeMessage,
  messageIdFrom,
  opportunityIdBytes,
  readCollection,
} from "@kalux/core";
import { MARKER_SECRET_BYTES, RESPONSE_OVERHEAD, equalBytes, fromBase64Url, parseOffer, respondedMarker, sealResponse, sideOf, toBase64Url, toHex, utf8 } from "@kalux/crypto";
import type { VaultSession, VaultTransaction } from "@kalux/vault";
import type { HoldLock } from "../locks/hold";
import { type Me, gather } from "../messages/incoming";
import type { LettersPort, SendOutcome, SendStage } from "../messages/letters";
import type { OutboxProblem } from "../messages/outbox";
import { HIDE_LIST, type HideList } from "./hide_list";
import { shownStatus } from "./board";
import { EMPTY_RESPONDING, MAX_RESPONDING, RESPONDING_COLLECTION, type Responding, type RespondingEntry, entryFor, keptTitle, parseResponding, withEntry, withLanded, withoutEntry } from "./responding";
import { chainId } from "./service";

export const KEYS_COLLECTION = "keys";
export const OPPORTUNITIES_COLLECTION = "opportunities";

/** Whether the wallet can pay a fee privately: "unknown" when that cannot be told before Shield is asked. */
export type PrivateFeeAbility = "available" | "unavailable" | "unknown";

export type RespondDeps = {
  readonly session: Pick<VaultSession, "transaction">;
  readonly me: Me;
  readonly chain: ChainContext;
  /** The letters port: every call through it asks for a private fee (../messages/letters.ts). */
  readonly letters: LettersPort;
  readonly now: () => number;
  readonly random: (length: number) => Uint8Array;
  /** Asked before every send. "unavailable" refuses; nothing ever asks for a public fee. */
  readonly privateFee: () => Promise<PrivateFeeAbility>;
  /** The hide list to read opportunities against; this app's own (HIDE_LIST) when not given. */
  readonly hide?: HideList;
  /** Keeps two tabs from sending, or giving up, the same response at once (../locks/hold.ts). */
  readonly lock?: HoldLock;
};

/** What the responder's side needs to know of an opportunity, as chain's reader gave it. */
export type OpportunityToRespond = {
  readonly poster: string;
  readonly opportunityId: OpportunityId;
  readonly business: string;
  readonly title: string;
  /** The whole hybrid response key (chain's `responseOffer`). */
  readonly responseOffer: Uint8Array;
  readonly responseAlg: number;
  readonly status: OpportunityStatus;
  readonly businessName: NameCheck;
};

/** An opportunity read from the chain, as a response is drafted to it, with the hide list applied. */
export function toRespond(o: ChainOpportunity, opportunityId: OpportunityId, title: string, hide: HideList = HIDE_LIST): OpportunityToRespond {
  return { poster: o.key.poster, opportunityId, business: o.business, title, responseOffer: o.responseOffer, responseAlg: o.responseAlg, status: shownStatus(o, hide), businessName: o.businessName };
}

/** Whether the three programs a response needs are in the table: opportunities and names to read it, letters to send it. */
export function respondLive(chain: ChainContext): boolean {
  const table = chain.table ?? programTable(chain.explorer.network);
  return table[OPPORTUNITIES_PROGRAM].present && table[NAMES_PROGRAM].present && table[LETTERS_PROGRAM].present;
}

// ---- The working copy --------------------------------------------------------------------------

type Store = { readonly keys: Keys; readonly opportunities: Opportunities; readonly responding: Responding };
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
  const responding = parseResponding(await tx.read(RESPONDING_COLLECTION));
  if (responding === null) return { ok: false, reason: "damaged" };
  return { ok: true, store: { keys, opportunities, responding } };
}

function writeStore(tx: Pick<VaultTransaction, "write">, before: Store, after: Store): void {
  if (after.keys !== before.keys) tx.write(KEYS_COLLECTION, after.keys);
  if (after.opportunities !== before.opportunities) tx.write(OPPORTUNITIES_COLLECTION, after.opportunities);
  if (after.responding !== before.responding) tx.write(RESPONDING_COLLECTION, after.responding);
}

type Work<T> = { readonly store: Store; readonly value: T } | { readonly refused: string };

async function change<T>(session: RespondDeps["session"], fn: (store: Store) => Promise<Work<T>>): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
  return session.transaction(async (tx) => {
    const read = await readStore(tx);
    if (!read.ok) return { ok: false as const, reason: read.reason };
    const out = await fn(read.store);
    if ("refused" in out) return { ok: false as const, reason: out.refused };
    writeStore(tx, read.store, out.store);
    return { ok: true as const, value: out.value };
  });
}

export type RespondingData = Store;

/** What the response pages show of the vault, read once. Nothing is written. */
export async function loadResponding(session: RespondDeps["session"]): Promise<StoreRead> {
  return session.transaction((tx) => readStore(tx));
}

const newLocalId = (random: RespondDeps["random"]): LocalId => {
  for (;;) {
    const id = localIdFrom(random(16));
    if (id.ok) return id.value;
  }
};

const newMessageId = (random: RespondDeps["random"]) => {
  for (;;) {
    const id = messageIdFrom(random(16));
    if (id.ok) return id.value;
  }
};

/** A placeholder id, only for checking a draft: the message sent takes a random one. */
const DRAFT_ID = newMessageId(() => Uint8Array.from({ length: 16 }, (_, i) => i + 1));

// ---- What will be sent ------------------------------------------------------------------------

export type DraftRefusal =
  | "not_a_business"
  | "no_name"
  | "own_opportunity"
  | "closed"
  | "expired"
  | "removed"
  | "name_not_held"
  | "name_unchecked"
  | "response_key_not_supported"
  | "too_long"
  | "bad_note";

export type RespondRefusal =
  | DraftRefusal
  | "no_private_fee"
  | "not_live"
  | "no_opportunity"
  | "opportunity_unchecked"
  | "already_responded"
  | "bad_response_key"
  | "full"
  | "damaged"
  | "in_progress"
  | "no_entry"
  | "given_up";

/** What the responder writes: a note, and optionally the id (decimal text) of one of its own listings. */
export type ResponseInput = { readonly note: string; readonly listing: string | null };

export type Draft = {
  readonly body: Message<"opportunity_response">["body"];
  /** The most bytes the sealed parcel can take (before compression). At most one hello record. */
  readonly largest: number;
  /** Always one signed hello. */
  readonly calls: 1;
};

/** The largest parcel a response seals into: the hybrid answer, the envelope's overhead, the packing's marker and the JSON. */
export const largestParcel = (message: Message<"opportunity_response">): number => RESPONSE_OVERHEAD + 1 + utf8(JSON.stringify(message)).length;

const bodyOf = (o: OpportunityToRespond, name: Name, input: ResponseInput): Message<"opportunity_response">["body"] => ({
  poster: o.poster,
  opportunityId: o.opportunityId,
  name,
  note: cleanBlock(input.note),
  listing: input.listing,
});

/** Why the opportunity, as read, may not be responded to by `me`; null when it may. */
export function opportunityRefusal(me: Me, o: OpportunityToRespond): DraftRefusal | null {
  if (me.kind !== "business") return "not_a_business";
  if (!me.name) return "no_name";
  if (o.poster === me.address) return "own_opportunity";
  if (o.status !== "open") return o.status;
  if (o.businessName === "not_held") return "name_not_held";
  if (o.businessName === "unchecked") return "name_unchecked";
  if (!RESPONSE_ALGS_SEALABLE.includes(o.responseAlg)) return "response_key_not_supported";
  return null;
}

/**
 * Exactly what a response to `o` would carry, or why it may not be sent. Nothing is sealed or kept.
 * The page shows this before the business asks Shield to send it.
 */
export function draftResponse(me: Me, o: OpportunityToRespond, input: ResponseInput): { ok: true; draft: Draft } | { ok: false; reason: DraftRefusal } {
  const refused = opportunityRefusal(me, o);
  if (refused) return { ok: false, reason: refused };
  if (utf8(cleanBlock(input.note)).length > MAX_NOTE_BYTES) return { ok: false, reason: "too_long" };
  const made = makeMessage(DRAFT_ID, "opportunity_response", bodyOf(o, me.name, input));
  if (!made.ok) return { ok: false, reason: made.reason === "too_large" ? "too_long" : "bad_note" };
  const largest = largestParcel(made.value);
  if (largest > HELLO_BYTES) return { ok: false, reason: "too_long" };
  return { ok: true, draft: { body: made.value.body, largest, calls: 1 } };
}

// ---- Responding ---------------------------------------------------------------------------------

export type Delivery =
  | { readonly ok: true; readonly outcome: SendOutcome; readonly entry: RespondingEntry | null }
  | { readonly ok: false; readonly reason: RespondRefusal | string };

const markerOf = (secret: string, poster: string, id: OpportunityId): string | null => {
  const bytes = fromBase64Url(secret);
  if (!bytes || bytes.length !== MARKER_SECRET_BYTES) return null;
  try {
    return toBase64Url(respondedMarker(bytes, poster, opportunityIdBytes(id)));
  } catch {
    return null;
  } finally {
    bytes.fill(0);
  }
};

/** Whether this account has responded to an opportunity, or has a response to it on its way. */
export function respondedTo(store: Pick<Store, "keys" | "opportunities" | "responding">, poster: string, id: OpportunityId): boolean {
  if (store.opportunities.responded.some((r) => r.poster === poster && r.opportunityId === id)) return true;
  if (store.responding.entries.some((e) => e.poster === poster && e.opportunityId === id)) return true;
  const secret = store.keys.markerSecret;
  const marker = secret ? markerOf(secret, poster, id) : null;
  return marker !== null && hasResponded(store.opportunities, marker);
}

/** The fee rule, in one place: a private fee or nothing. */
async function privateFeeOrRefuse(deps: Pick<RespondDeps, "privateFee">): Promise<"no_private_fee" | null> {
  let ability: PrivateFeeAbility;
  try {
    ability = await deps.privateFee();
  } catch {
    ability = "unknown";
  }
  return ability === "unavailable" ? "no_private_fee" : null;
}

/** The opportunity as the chain has it now, with the hide list applied; why not, when it cannot be read or is not there. */
export async function opportunityNow(deps: Pick<RespondDeps, "chain" | "hide">, shown: Pick<OpportunityToRespond, "poster" | "opportunityId" | "title">): Promise<{ ok: true; value: OpportunityToRespond } | { ok: false; reason: "not_live" | "no_opportunity" | "opportunity_unchecked" }> {
  let read: Awaited<ReturnType<typeof readOpportunity>>;
  try {
    read = await readOpportunity(deps.chain, shown.poster, chainId(shown.opportunityId), { fresh: true });
  } catch {
    return { ok: false, reason: "opportunity_unchecked" };
  }
  if (!read.ok) return { ok: false, reason: read.reason === "not_deployed" ? "not_live" : "opportunity_unchecked" };
  if (read.value === null) return { ok: false, reason: "no_opportunity" };
  return { ok: true, value: toRespond(read.value, shown.opportunityId, shown.title, deps.hide ?? HIDE_LIST) };
}

/**
 * Seals a response to `shown`, keeps it (and the responded marker) in the vault, then hands it to
 * Shield. Every refusal in the header of this file is made before anything is sealed or asked.
 */
export async function respond(deps: RespondDeps, shown: OpportunityToRespond, input: ResponseInput, onStage?: (stage: SendStage) => void): Promise<Delivery> {
  const first = draftResponse(deps.me, shown, input);
  if (!first.ok) return first;
  if (!respondLive(deps.chain)) return { ok: false, reason: "not_live" };
  const fee = await privateFeeOrRefuse(deps);
  if (fee) return { ok: false, reason: fee };
  // The page may have been open a while: the opportunity may have closed, ended, moved or changed its key.
  const now = await opportunityNow(deps, shown);
  if (!now.ok) return now;
  const o = now.value;
  const drafted = draftResponse(deps.me, o, input);
  if (!drafted.ok) return drafted;
  const offer = parseOffer(o.responseOffer);
  if (!offer.ok) return { ok: false, reason: "bad_response_key" };
  const queued = await change<LocalId>(deps.session, async (store) => {
    if (respondedTo(store, o.poster, o.opportunityId)) return { refused: "already_responded" };
    if (store.opportunities.responded.length >= MAX_SENT_RESPONSES || store.opportunities.markers.length >= MAX_SENT_RESPONSES) return { refused: "full" };
    if (store.responding.entries.length >= MAX_RESPONDING || Object.keys(store.keys.pairs).length >= MAX_CONVERSATIONS) return { refused: "full" };
    let keys = store.keys;
    if (keys.markerSecret === null) keys = { ...keys, markerSecret: toBase64Url(deps.random(MARKER_SECRET_BYTES)) };
    const marker = markerOf(keys.markerSecret as string, o.poster, o.opportunityId);
    if (marker === null) return { refused: "damaged" };
    const message = makeMessage(newMessageId(deps.random), "opportunity_response", drafted.draft.body);
    if (!message.ok) return { refused: "bad_note" };
    const sealed = await sealResponse({ poster: o.poster, opportunityId: opportunityIdBytes(o.opportunityId), responseKey: o.responseOffer, response: message.value as unknown as Record<string, unknown> });
    if (!sealed.ok) return { refused: "bad_response_key" };
    const { lookupId, parcel, pairKey, oneTimePublicKey } = sealed.value;
    try {
      const call = helloInputs(o.poster, lookupId, parcel);
      if (!call.ok) return { refused: call.reason === "too_long" ? "too_long" : call.reason };
      const conversationId = newLocalId(deps.random);
      const entry: RespondingEntry = {
        conversationId,
        poster: o.poster,
        opportunityId: o.opportunityId,
        business: o.business as Name,
        title: keptTitle(o.title),
        message: message.value as Message<"opportunity_response">,
        lookupId: toBase64Url(lookupId),
        sealed: toBase64Url(parcel),
        mySide: sideOf(oneTimePublicKey, offer.value.p256),
        status: "waiting",
        problem: null,
        detail: null,
        mayHaveLanded: false,
        at: deps.now(),
      };
      keys = { ...keys, pairs: { ...keys.pairs, [conversationId]: toBase64Url(pairKey) } };
      const opportunities = { ...store.opportunities, markers: [...store.opportunities.markers, marker] };
      return { store: { keys, opportunities, responding: withEntry(store.responding, entry) }, value: conversationId };
    } finally {
      pairKey.fill(0);
    }
  });
  if (!queued.ok) return queued;
  return deliverResponse(deps, queued.value, onStage, { checked: true });
}

/** The lock a response's sending and giving up hold, named for its conversation. */
export const lockName = (conversationId: LocalId): string => `kalux-respond-${conversationId}`;

const sameTry = (a: RespondingEntry, b: RespondingEntry) => a.status === b.status && a.problem === b.problem && a.mayHaveLanded === b.mayHaveLanded;

export type DeliverOptions = {
  /** The opportunity and the fee were checked just now (respond's first try): not read again. */
  readonly checked?: boolean;
};

/**
 * Hands a kept response to the letters port and records how it ended. Try again sends the same
 * sealed bytes, never a new seal, after asking the wallet about a private fee and reading the
 * opportunity again: one that has closed, ended, been removed or moved since is refused before
 * Shield is asked, and the entry stays for the business to give up.
 */
export async function deliverResponse(deps: RespondDeps, conversationId: LocalId, onStage?: (stage: SendStage) => void, options: DeliverOptions = {}): Promise<Delivery> {
  if (!deps.lock) return deliverHeld(deps, conversationId, onStage, options);
  const held = await deps.lock(lockName(conversationId), () => deliverHeld(deps, conversationId, onStage, options));
  return held.held ? held.value : { ok: false, reason: "in_progress" };
}

async function refuseTry(deps: RespondDeps, conversationId: LocalId, reason: string): Promise<Delivery> {
  await change(deps.session, async (store) => {
    const now = entryFor(store.responding, conversationId);
    if (!now || now.status === "given_up") return { store, value: null };
    return { store: { ...store, responding: withEntry(store.responding, { ...now, status: "failed", problem: "refused", detail: reason }) }, value: null };
  });
  return { ok: false, reason };
}

async function deliverHeld(deps: RespondDeps, conversationId: LocalId, onStage: ((stage: SendStage) => void) | undefined, options: DeliverOptions): Promise<Delivery> {
  const first = await loadResponding(deps.session);
  if (!first.ok) return first;
  const seen = entryFor(first.store.responding, conversationId);
  if (!seen) return { ok: false, reason: "no_entry" };
  if (seen.status === "given_up") return { ok: false, reason: "given_up" };
  // A try that may have landed is looked for first among this account's own records: the letters
  // program's hello hands the signer the same record. One found is recorded as landed and never
  // sent a second time. When the records cannot be read, Try again goes on as before.
  if (seen.mayHaveLanded || seen.status === "asking" || seen.problem === "uncertain") {
    if (await ownCopyLanded(deps, seen)) {
      const landed = await change<null>(deps.session, async (store) => {
        const now = entryFor(store.responding, conversationId);
        if (!now || now.status === "given_up") return { refused: "no_entry" };
        return { store: recordLanded(store, now, deps.now()), value: null };
      });
      if (!landed.ok) return landed;
      return { ok: true, outcome: { kind: "on_chain" }, entry: null };
    }
  }
  if (!options.checked) {
    if (!respondLive(deps.chain)) return { ok: false, reason: "not_live" };
    const fee = await privateFeeOrRefuse(deps);
    if (fee) return refuseTry(deps, conversationId, fee);
    const now = await opportunityNow(deps, seen);
    if (!now.ok) return refuseTry(deps, conversationId, now.reason);
    const refused = opportunityRefusal(deps.me, now.value);
    if (refused) return refuseTry(deps, conversationId, refused);
  }
  const ready = await change<RespondingEntry>(deps.session, async (store) => {
    const entry = entryFor(store.responding, conversationId);
    if (!entry || entry.status === "given_up") return { refused: "no_entry" };
    // Another tab marked it "asking" (or ended a try) after this one read it: that tab is sending it.
    if (!sameTry(entry, seen)) return { refused: "in_progress" };
    // An entry left "asking" was handed to Shield by a page that went away: that try may have landed.
    const asking: RespondingEntry = { ...entry, status: "asking", problem: null, detail: null, mayHaveLanded: entry.mayHaveLanded || entry.status === "asking" };
    return { store: { ...store, responding: withEntry(store.responding, asking) }, value: asking };
  });
  if (!ready.ok) return ready;
  const entry = ready.value;
  const lookupId = fromBase64Url(entry.lookupId);
  const sealed = fromBase64Url(entry.sealed);
  if (!lookupId || !sealed) return { ok: false, reason: "damaged" };
  const call = helloInputs(entry.poster, lookupId, sealed);
  if (!call.ok) return { ok: false, reason: call.reason };

  const outcome = await deps.letters.send(call.value, (stage) => {
    try {
      onStage?.(stage);
    } catch {
      // a display callback cannot stop a send
    }
  });
  const finished = await change<RespondingEntry | null>(deps.session, async (store) => {
    const now = entryFor(store.responding, conversationId);
    if (!now) return { store, value: null };
    if (outcome.kind !== "on_chain") {
      const mayHaveLanded = now.mayHaveLanded || outcome.kind === "maybe";
      if (now.status === "given_up") {
        const kept: RespondingEntry = { ...now, mayHaveLanded };
        return { store: { ...store, responding: withEntry(store.responding, kept) }, value: kept };
      }
      const problem: OutboxProblem = outcome.kind === "not_sent" ? outcome.problem : "uncertain";
      const failed: RespondingEntry = { ...now, status: "failed", problem, detail: null, mayHaveLanded };
      return { store: { ...store, responding: withEntry(store.responding, failed) }, value: failed };
    }
    return { store: recordLanded(store, now, deps.now()), value: null };
  });
  if (!finished.ok) return finished;
  return { ok: true, outcome, entry: finished.value };
}

/** Whether this account holds its own copy of the response: a hello it signed, with the entry's lookup id and sealed bytes. */
async function ownCopyLanded(deps: Pick<RespondDeps, "letters" | "me">, entry: RespondingEntry): Promise<boolean> {
  const lookupId = fromBase64Url(entry.lookupId);
  const sealed = fromBase64Url(entry.sealed);
  if (!lookupId || !sealed) return false;
  try {
    const read = await deps.letters.records();
    if (!read.ok) return false;
    const gathered = await gather(read.records, deps.me);
    return (gathered.hellos.get(toHex(lookupId)) ?? []).some((c) => c.from === deps.me.address && equalBytes(c.bytes, sealed));
  } catch {
    return false;
  }
}

/** A landed response: core's record of it, and its words beside it. */
function recordLanded(store: Store, entry: RespondingEntry, now: number): Store {
  const responded = store.opportunities.responded.some((r) => r.poster === entry.poster && r.opportunityId === entry.opportunityId)
    ? store.opportunities.responded
    : [...store.opportunities.responded, { poster: entry.poster, opportunityId: entry.opportunityId, conversationId: entry.conversationId, sentAt: now }];
  return { ...store, opportunities: { ...store.opportunities, responded }, responding: withLanded(store.responding, entry, now) };
}

/**
 * Gives up a response that did not land. One that surely was not sent (Shield declined, or this app
 * or Shield stopped it before anything landed) is taken away with its marker and pair key, so the
 * business may respond again. One that may have landed is kept as given up, with its marker: this
 * app never sends a second one.
 */
export async function giveUpResponse(deps: Pick<RespondDeps, "session" | "lock">, conversationId: LocalId): Promise<{ ok: true; kept: boolean } | { ok: false; reason: string }> {
  if (!deps.lock) return giveUpHeld(deps, conversationId);
  const held = await deps.lock(lockName(conversationId), () => giveUpHeld(deps, conversationId));
  return held.held ? held.value : { ok: false, reason: "in_progress" };
}

async function giveUpHeld(deps: Pick<RespondDeps, "session">, conversationId: LocalId): Promise<{ ok: true; kept: boolean } | { ok: false; reason: string }> {
  const done = await change<boolean>(deps.session, async (store) => {
    const entry = entryFor(store.responding, conversationId);
    if (!entry) return { refused: "no_entry" };
    const maybe = entry.mayHaveLanded || entry.problem === "uncertain" || entry.status === "asking";
    if (maybe) return { store: { ...store, responding: withEntry(store.responding, { ...entry, status: "given_up" }) }, value: true };
    const secret = store.keys.markerSecret;
    const marker = secret ? markerOf(secret, entry.poster, entry.opportunityId) : null;
    const pairs = { ...store.keys.pairs };
    delete pairs[conversationId];
    const opportunities = { ...store.opportunities, markers: store.opportunities.markers.filter((m) => m !== marker) };
    return { store: { keys: { ...store.keys, pairs }, opportunities, responding: withoutEntry(store.responding, conversationId) }, value: false };
  });
  return done.ok ? { ok: true, kept: done.value } : done;
}

export { EMPTY_RESPONDING };
