// Responses received: the poster's side of responding. Every hello record under this account's
// opportunity lookup id (crypto's `opportunityLookupId`, one per poster, the design's O-10) is
// opened with crypto's `openResponse`, trying every response key this account keeps for every one of
// its opportunities, the replaced ones too (the design's O-13), so a response sealed to a key an edit
// replaced still opens. The key that opens it says which opportunity it answers.
//
// Each response is then checked once and its verdict kept in the vault, never checked again:
//
//   admitted   the record's sender (`from`, which the letters program sets to the signer) is a
//              valid address by chain's `isAddress`, and holds the business name the response
//              carries now (`owner_of`, and `info` says a business); or does not hold it any more
//              but is the account that released it last (`released[key].by`) and its account kind,
//              fixed for good, is business: "sent under a name this account has since given up"
//              (the design's O-14: kept, with the note, never as forged). Each becomes a connected
//              conversation in messages, under the pair key the response made, with the response as
//              its first message, and core's `opportunities.received` gets its record (the account,
//              the name, the block height the name was checked at).
//   marked     an admitted response from an account or name that already responded to the same
//              opportunity (kept beside the first); one from a business registered in another field
//              than the opportunity's, when the opportunity names one (the design's O-4: a filter,
//              not a gate). A response sent under a name given up is not compared: the chain no longer
//              says which field that name had.
//   set aside  a parcel no key opens, or that opens to something that is not a response to this
//              poster (junk, a job application under the lookup id); a response naming another
//              opportunity than the one whose key opened it; a sender that is not an address; a
//              name this app keeps back (`account/chain_names.ts`); this account's own name or
//              account; a person's name; a sender that does not hold the name and never did as far
//              as the chain shows (forged).
//
// The verdicts are in the vault (this file's collection, `opportunity_received`, beside core's
// `opportunities.received` and the conversations), so they survive a lock, and a second device with
// a saved copy of the vault keeps them as they were. A device without that copy decides afresh,
// from what the chain says then: the rule above keeps a real response from a name given up apart
// from a forged one. `released` keeps only the last release, so if a later owner also released the
// name, the chain no longer shows the first release, and such a response reads as forged there.
//
// Opening and the name reads happen before the vault transaction (a read of the explorer can take
// longer than a transaction may); the lists are checked again and written inside it.
//
// The responder's side of the same conversation is made here too (`startSentConversations`): a
// response that landed (./respond.ts) kept its words and this side of the pair key; the
// conversation is made from them, with the response as this side's first message.
//
// Core's conversations start with a hello or an application. A response is neither, so its
// conversation is one of kind "hello", already connected (the response's exchange made the pair
// key), holding the response as its first message, read back through core's `parseConversation`
// before it is kept. The messages pages show it like any connected conversation.

import {
  type ChainContext,
  type ChainOpportunity,
  LETTERS_PROGRAM,
  isAddress,
  programTable,
  readAccountKind,
  readNameInfo,
  readOpportunity,
  readOwnerOf,
  readRelease,
  readReservedFor,
} from "@kalux/chain";
import {
  CONNECTED,
  type Conversation,
  EMPTY_INCOMING,
  EMPTY_OPPORTUNITIES,
  type AdmittedResponse,
  type Keys,
  type LocalId,
  MAX_RECEIVED_RESPONSES,
  type Message,
  type Name,
  type Opportunities,
  type OpportunityId,
  isLocalId,
  isOpportunityId,
  localIdFrom,
  opportunityIdBytes,
  parseConversation,
  parseMessage,
  readCollection,
  respondsTo,
} from "@kalux/core";
import { type HeldResponseKey, KEM_SEED_BYTES, concatBytes, fromBase64Url, importKeyPair, openResponse, opportunityLookupId, sideOf, toBase64Url, toHex, utf8 } from "@kalux/crypto";
import type { VaultSession, VaultTransaction } from "@kalux/vault";
import { refusalOf } from "../account/chain_names";
import { type Book, hasRoom, putConversation, readBook, writeBook } from "../messages/book";
import { type Me, gather } from "../messages/incoming";
import type { LettersPort } from "../messages/letters";
import { RESPONDING_COLLECTION, parseResponding } from "./responding";
import { chainId, programsLive } from "./service";

export const RECEIVED_COLLECTION = "opportunity_received";
const OPPORTUNITIES_COLLECTION = "opportunities";

/** The most set-aside parcels remembered; past it the oldest is dropped (and would be opened and set aside again). */
export const MAX_SET_ASIDE = 1_000;
/** The most senders whose names are read from the chain in one read. */
export const MAX_SENDERS_PER_READ = 8;

/** Why a parcel was set aside. Each is kept with the parcel's key, so it is not opened again. */
export const SET_ASIDE_REASONS = ["junk", "other_opportunity", "duplicate", "bad_sender", "own_name", "refused_name", "person_name", "forged"] as const;
export type SetAsideReason = (typeof SET_ASIDE_REASONS)[number];

/** How the sender stood with the name when the response was admitted. */
export type Standing = "held" | "given_up";

/** What this app keeps about one admitted response, beside core's record of it. */
export type ReceivedEntry = {
  readonly conversationId: LocalId;
  readonly opportunityId: OpportunityId;
  /** The SHA-256 (hex) of the sender's address, a zero byte and the parcel: the same parcel from the same sender is this one. */
  readonly key: string;
  /** The responder's one-time P-256 key (base64url): a second parcel carrying it is the same response. */
  readonly oneTime: string;
  readonly standing: Standing;
  /** The responder's field code when it was checked; null when it was not known (a name given up). */
  readonly field: number | null;
  /** The opportunity's field code (0 for any field); null when the opportunity could not be found on chain. */
  readonly opportunityField: number | null;
  /** The earlier response to the same opportunity from the same account or name, when this is a second one. */
  readonly repeatOf: LocalId | null;
  readonly at: number;
};

export type SetAsideEntry = {
  readonly key: string;
  readonly reason: SetAsideReason;
  /** The opportunity whose key opened it, when one did. */
  readonly opportunityId: OpportunityId | null;
  readonly at: number;
};

export type Received = { readonly v: 1; readonly entries: readonly ReceivedEntry[]; readonly setAside: readonly SetAsideEntry[] };

export const EMPTY_RECEIVED: Received = { v: 1, entries: [], setAside: [] };

// ---- The collection ----------------------------------------------------------------------------

const HEX64 = /^[0-9a-f]{64}$/;
const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysAre = (r: Record<string, unknown>, keys: string) => Object.keys(r).sort().join(",") === keys;
const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isCode = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 255;

function parseEntry(raw: unknown): ReceivedEntry | null {
  if (!isRecordOf(raw) || !keysAre(raw, "at,conversationId,field,key,oneTime,opportunityField,opportunityId,repeatOf,standing")) return null;
  if (!isLocalId(raw.conversationId) || !isOpportunityId(raw.opportunityId) || typeof raw.key !== "string" || !HEX64.test(raw.key)) return null;
  if (fromBase64Url(raw.oneTime)?.length !== 33 || (raw.standing !== "held" && raw.standing !== "given_up")) return null;
  if (!(raw.field === null || isCode(raw.field)) || !(raw.opportunityField === null || isCode(raw.opportunityField))) return null;
  if (!(raw.repeatOf === null || isLocalId(raw.repeatOf)) || !isWhole(raw.at)) return null;
  return {
    conversationId: raw.conversationId,
    opportunityId: raw.opportunityId,
    key: raw.key,
    oneTime: raw.oneTime as string,
    standing: raw.standing,
    field: raw.field as number | null,
    opportunityField: raw.opportunityField as number | null,
    repeatOf: raw.repeatOf as LocalId | null,
    at: raw.at,
  };
}

function parseSetAside(raw: unknown): SetAsideEntry | null {
  if (!isRecordOf(raw) || !keysAre(raw, "at,key,opportunityId,reason")) return null;
  if (typeof raw.key !== "string" || !HEX64.test(raw.key) || !(SET_ASIDE_REASONS as readonly unknown[]).includes(raw.reason)) return null;
  if (!(raw.opportunityId === null || isOpportunityId(raw.opportunityId)) || !isWhole(raw.at)) return null;
  return { key: raw.key, reason: raw.reason as SetAsideReason, opportunityId: raw.opportunityId as OpportunityId | null, at: raw.at };
}

/** The collection read back from the vault, or null when it is damaged. A missing one is empty. */
export function parseReceived(raw: unknown): Received | null {
  if (raw === undefined) return EMPTY_RECEIVED;
  if (!isRecordOf(raw) || !keysAre(raw, "entries,setAside,v") || raw.v !== 1) return null;
  if (!Array.isArray(raw.entries) || raw.entries.length > MAX_RECEIVED_RESPONSES || !Array.isArray(raw.setAside) || raw.setAside.length > MAX_SET_ASIDE) return null;
  const entries: ReceivedEntry[] = [];
  const keys = new Set<string>();
  for (let i = 0; i < raw.entries.length; i++) {
    if (!Object.hasOwn(raw.entries, i)) return null;
    const e = parseEntry(raw.entries[i]);
    if (!e || keys.has(e.key) || entries.some((x) => x.conversationId === e.conversationId)) return null;
    keys.add(e.key);
    entries.push(e);
  }
  const setAside: SetAsideEntry[] = [];
  for (let i = 0; i < raw.setAside.length; i++) {
    if (!Object.hasOwn(raw.setAside, i)) return null;
    const s = parseSetAside(raw.setAside[i]);
    if (!s || keys.has(s.key)) return null;
    keys.add(s.key);
    setAside.push(s);
  }
  return { v: 1, entries, setAside };
}

/** The set-aside list with one more, the oldest dropped past MAX_SET_ASIDE. */
const withSetAside = (r: Received, s: SetAsideEntry): Received => ({ ...r, setAside: [...r.setAside, s].slice(-MAX_SET_ASIDE) });

/** Whether a parcel was decided before (admitted or set aside): its stored verdict stands. */
export const decided = (r: Received, key: string): boolean => r.entries.some((e) => e.key === key) || r.setAside.some((s) => s.key === key);

// ---- The working copy --------------------------------------------------------------------------

type Store = { readonly book: Book; readonly opportunities: Opportunities; readonly received: Received };
type StoreRead = { readonly ok: true; readonly store: Store } | { readonly ok: false; readonly reason: string };

async function readStore(tx: Pick<VaultTransaction, "read">): Promise<StoreRead> {
  const book = await readBook(tx);
  if (!book.ok) return { ok: false, reason: book.reason };
  let opportunities: Opportunities = EMPTY_OPPORTUNITIES;
  const raw = await tx.read(OPPORTUNITIES_COLLECTION);
  if (raw !== undefined) {
    const r = readCollection(OPPORTUNITIES_COLLECTION, raw);
    if (!r.ok || r.value.kind !== "opportunities") return { ok: false, reason: "opportunities_damaged" };
    opportunities = r.value.value;
  }
  const received = parseReceived(await tx.read(RECEIVED_COLLECTION));
  if (received === null) return { ok: false, reason: "received_damaged" };
  return { ok: true, store: { book: book.book, opportunities, received } };
}

function writeStore(tx: Pick<VaultTransaction, "write" | "list">, before: Store, after: Store): void {
  writeBook(tx, before.book, after.book);
  if (after.opportunities !== before.opportunities) tx.write(OPPORTUNITIES_COLLECTION, after.opportunities);
  if (after.received !== before.received) tx.write(RECEIVED_COLLECTION, after.received);
}

export type ReceivedData = Store;

/** What the responses pages show of the vault, read once. Nothing is written. */
export async function loadReceived(session: Pick<VaultSession, "transaction">): Promise<StoreRead> {
  return session.transaction((tx) => readStore(tx));
}

// ---- Deps and report ---------------------------------------------------------------------------

export type ReceiveDeps = {
  readonly session: Pick<VaultSession, "transaction">;
  readonly me: Me;
  readonly chain: ChainContext;
  /** The letters port: only its record reader is used here. Nothing is sent. */
  readonly letters: Pick<LettersPort, "records">;
  readonly now: () => number;
  readonly random: (length: number) => Uint8Array;
};

/** Whether the programs needed to read responses are in chain's table: letters for the records, names for the checks, opportunities for the field. */
export function receiveLive(chain: ChainContext): boolean {
  const table = chain.table ?? programTable(chain.explorer.network);
  return programsLive(chain) && table[LETTERS_PROGRAM].present;
}

export type ReceiveReport = {
  /** Responses admitted and made into conversations in this read. */
  added: number;
  /** Of those, a second response from an account or name that responded to the same opportunity before. */
  repeats: number;
  /** Of those, from a business registered in another field than the opportunity's. */
  outsideField: number;
  /** Of those, sent under a name the sender has since given up. */
  givenUp: number;
  /** A response already admitted, carried again in another parcel (the same one-time key): set aside as "duplicate". */
  duplicates: number;
  /** Parcels set aside in this read, by reason. */
  setAside: Record<SetAsideReason, number>;
  /** Left for a later read: senders not read this time, a read that failed, or no room. */
  deferred: number;
  /** Parcels decided in an earlier read: their stored verdict stands, not checked again. */
  kept: number;
  /** Whether this account keeps no response key at all on this device. */
  noKeys: boolean;
  /** Conversations made for this account's own responses that landed. */
  started: number;
};

const emptyCounts = (): Record<SetAsideReason, number> => Object.fromEntries(SET_ASIDE_REASONS.map((r) => [r, 0])) as Record<SetAsideReason, number>;

export const emptyReceiveReport = (): ReceiveReport => ({ added: 0, repeats: 0, outsideField: 0, givenUp: 0, duplicates: 0, setAside: emptyCounts(), deferred: 0, kept: 0, noKeys: false, started: 0 });

/** What a page has dealt with while it is open: parcel keys not opened again. Kept by the caller in memory. */
export type Known = { readonly parcels: Set<string> };
export const newKnown = (): Known => ({ parcels: new Set() });

// ---- The sender check ----------------------------------------------------------------------------

/** The verdict on one sender and the name its response carries, from the chain as it reads now. */
export type SenderVerdict =
  | { readonly kind: "admit"; readonly standing: Standing; readonly field: number | null; readonly checkedAt: number }
  | { readonly kind: "set_aside"; readonly reason: SetAsideReason }
  | { readonly kind: "defer" };

/**
 * Checks `from` against `name` on the names program, at `height`. Every read goes through chain's
 * bindings. A read that fails defers; nothing is decided on a read that did not answer.
 */
export async function checkSender(chain: ChainContext, me: Pick<Me, "address" | "name">, name: Name, from: string, height: number): Promise<SenderVerdict> {
  if (!isAddress(from)) return { kind: "set_aside", reason: "bad_sender" };
  if (name === me.name || from === me.address) return { kind: "set_aside", reason: "own_name" };
  // A name this app keeps back is refused unless the admin kept it for exactly this account. Read
  // here rather than through `checkChainName`, which counts a failed read as refused: a read that
  // fails waits for the next check instead of setting a real response aside for good.
  if (refusalOf(name) !== null) {
    const [keptFor, holder] = await Promise.all([readReservedFor(chain, name, { fresh: true }), readOwnerOf(chain, name, { fresh: true })]);
    if (!keptFor.ok || !holder.ok) return { kind: "defer" };
    if (keptFor.value !== from || holder.value !== from) return { kind: "set_aside", reason: "refused_name" };
  }
  const owner = await readOwnerOf(chain, name, { fresh: true });
  if (!owner.ok) return { kind: "defer" };
  if (owner.value === from) {
    const info = await readNameInfo(chain, name, { fresh: true });
    if (!info.ok || info.value === null) return { kind: "defer" };
    if (info.value.kind !== "business") return { kind: "set_aside", reason: "person_name" };
    return { kind: "admit", standing: "held", field: info.value.fieldOfWorkCode, checkedAt: height };
  }
  // Not the owner now. Given up, or never held: the last release says which, as far as the chain shows.
  const release = await readRelease(chain, name, { fresh: true });
  if (!release.ok) return { kind: "defer" };
  if (release.value === null || release.value.by !== from) return { kind: "set_aside", reason: "forged" };
  const kind = await readAccountKind(chain, from, { fresh: true });
  if (!kind.ok || kind.value === null) return { kind: "defer" };
  if (kind.value !== "business") return { kind: "set_aside", reason: "person_name" };
  // `from` held it until it released it: that height is the last at which the chain shows it held.
  return { kind: "admit", standing: "given_up", field: null, checkedAt: release.value.height };
}

// ---- Reading ------------------------------------------------------------------------------------

type Held = { readonly id: OpportunityId; readonly index: number; readonly publicKey: Uint8Array };

type Opened = {
  readonly key: string;
  readonly from: string;
  readonly opportunityId: OpportunityId;
  readonly message: Message<"opportunity_response">;
  readonly pairKey: Uint8Array;
  readonly oneTime: string;
  readonly side: "low" | "high";
};

const bytesKey = async (b: Uint8Array): Promise<string> => toHex(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", new Uint8Array(b))));

/** Every response key kept on this device, as crypto's `openResponse` takes them. The seeds are the caller's to wipe. */
async function heldKeys(keys: Keys): Promise<{ held: HeldResponseKey[]; about: Held[] }> {
  const held: HeldResponseKey[] = [];
  const about: Held[] = [];
  for (const id of Object.keys(keys.opportunity)) {
    if (!isOpportunityId(id)) continue;
    const pairs = keys.opportunity[id] ?? [];
    const seeds = keys.kemOpportunity[id] ?? [];
    // Newest first: a response is most likely sealed to the key the opportunity carries now.
    for (let i = Math.min(pairs.length, seeds.length) - 1; i >= 0; i--) {
      const stored = pairs[i];
      const publicKey = fromBase64Url(stored?.publicKey);
      const scalar = fromBase64Url(stored?.scalar);
      const seed = fromBase64Url(seeds[i]);
      if (!publicKey || !scalar || !seed || seed.length !== KEM_SEED_BYTES) {
        scalar?.fill(0);
        seed?.fill(0);
        continue;
      }
      try {
        const pair = await importKeyPair({ publicKey, scalar });
        if (!pair.ok) {
          seed.fill(0);
          continue;
        }
        held.push({ opportunityId: opportunityIdBytes(id), pair: pair.value, kemSeed: seed });
        about.push({ id, index: i, publicKey });
      } finally {
        scalar.fill(0);
      }
    }
  }
  return { held, about };
}

const newLocalId = (random: ReceiveDeps["random"]): LocalId => {
  for (;;) {
    const id = localIdFrom(random(16));
    if (id.ok) return id.value;
  }
};

/** A connected conversation that starts with a response: the poster's (theirs) or the responder's (mine). */
export function responseConversation(input: {
  readonly id: LocalId;
  readonly them: { readonly name: Name; readonly address: string };
  readonly mySide: "low" | "high";
  readonly message: Message<"opportunity_response">;
  readonly mine: boolean;
  readonly at: number;
}): Conversation | null {
  const made = parseConversation({
    v: 1,
    id: input.id,
    link: "hello",
    them: { name: input.them.name, address: input.them.address },
    keys: { mySide: input.mySide, pairKeyRef: input.id },
    nextOut: 0,
    incoming: EMPTY_INCOMING,
    hello: CONNECTED,
    application: null,
    messages: [{ message: input.message, mine: input.mine, counter: null, at: input.at }],
  });
  return made.ok ? made.value : null;
}

/** The opportunities' fields, read once each; undefined for one whose read failed. */
async function fieldsOf(chain: ChainContext, poster: string, ids: readonly OpportunityId[]): Promise<Map<OpportunityId, number | null | undefined>> {
  const out = new Map<OpportunityId, number | null | undefined>();
  for (const id of ids) {
    let read: Awaited<ReturnType<typeof readOpportunity>>;
    try {
      read = await readOpportunity(chain, poster, chainId(id));
    } catch {
      out.set(id, undefined);
      continue;
    }
    out.set(id, !read.ok ? undefined : read.value === null ? null : (read.value as ChainOpportunity).fieldOfWork);
  }
  return out;
}

/**
 * Reads every letter record this account holds and takes in the responses to its opportunities.
 * Nothing is sent, signed or paid. Refused only when the vault does not read; every parcel that
 * cannot be decided now is left for a later read.
 */
export async function receiveResponses(deps: ReceiveDeps, known: Known = newKnown()): Promise<{ ok: true; report: ReceiveReport } | { ok: false; reason: string }> {
  const report = emptyReceiveReport();
  if (deps.me.kind !== "business") return { ok: true, report };
  if (!receiveLive(deps.chain)) return { ok: false, reason: "not_live" };
  const started = await startSentConversations(deps);
  if (!started.ok) return started;
  report.started = started.started;
  const read = await deps.letters.records();
  if (!read.ok) return { ok: false, reason: read.reason };
  const first = await loadReceived(deps.session);
  if (!first.ok) return first;
  const gathered = await gather(read.records, deps.me);
  const found = gathered.hellos.get(toHex(opportunityLookupId(deps.me.address))) ?? [];
  const { held, about } = await heldKeys(first.store.book.keys);
  report.noKeys = held.length === 0;
  const opened: Opened[] = [];
  const setAside: { key: string; reason: SetAsideReason; opportunityId: OpportunityId | null }[] = [];

  try {
    for (const cand of found) {
      const key = await bytesKey(concatBytes(utf8(cand.from), Uint8Array.of(0), cand.bytes));
      if (known.parcels.has(key)) continue;
      if (decided(first.store.received, key)) {
        report.kept++;
        known.parcels.add(key);
        continue;
      }
      if (held.length === 0) {
        report.deferred++;
        continue;
      }
      let o: Awaited<ReturnType<typeof openResponse>>;
      try {
        o = await openResponse({ poster: deps.me.address, keys: held, parcel: cand.bytes });
      } catch {
        // A key of this account's that does not read: nothing is decided about the parcel.
        report.deferred++;
        continue;
      }
      if (!o.ok) {
        setAside.push({ key, reason: "junk", opportunityId: null });
        continue;
      }
      const which = about[o.value.keyIndex] as Held;
      const parsed = parseMessage(o.value.response);
      if (!parsed.ok || parsed.value.kind !== "opportunity_response") {
        o.value.pairKey.fill(0);
        setAside.push({ key, reason: "junk", opportunityId: which.id });
        continue;
      }
      if (!respondsTo(parsed.value, deps.me.address, which.id)) {
        o.value.pairKey.fill(0);
        setAside.push({ key, reason: "other_opportunity", opportunityId: which.id });
        continue;
      }
      let side: "low" | "high";
      try {
        side = sideOf(which.publicKey, o.value.oneTimePublicKey);
      } catch {
        o.value.pairKey.fill(0);
        setAside.push({ key, reason: "junk", opportunityId: which.id });
        continue;
      }
      opened.push({ key, from: cand.from, opportunityId: which.id, message: parsed.value as Message<"opportunity_response">, pairKey: o.value.pairKey, oneTime: toBase64Url(o.value.oneTimePublicKey), side });
    }
  } finally {
    for (const k of held) k.kemSeed.fill(0);
  }

  try {
    // The chain's height once, for the block the names are checked at.
    const height = opened.length === 0 ? null : await deps.chain.explorer.latestHeight({ fresh: true });
    const heightNow = height !== null && height.ok ? height.value : null;

    // Each sender and name read once, at most MAX_SENDERS_PER_READ in one read, in the order the records came.
    const verdicts = new Map<string, SenderVerdict>();
    const pair = (o: Opened) => `${o.message.body.name} ${o.from}`;
    for (const o of opened) {
      if (verdicts.has(pair(o)) || verdicts.size >= MAX_SENDERS_PER_READ) continue;
      if (heightNow === null) {
        verdicts.set(pair(o), { kind: "defer" });
        continue;
      }
      try {
        verdicts.set(pair(o), await checkSender(deps.chain, deps.me, o.message.body.name, o.from, heightNow));
      } catch {
        verdicts.set(pair(o), { kind: "defer" });
      }
    }
    const admitting = [...new Set(opened.filter((o) => verdicts.get(pair(o))?.kind === "admit").map((o) => o.opportunityId))];
    const fields = await fieldsOf(deps.chain, deps.me.address, admitting);

    const dealt: string[] = [];
    const done = await deps.session.transaction(async (tx) => {
      const before = await readStore(tx);
      if (!before.ok) return before;
      let { book, opportunities, received } = before.store;
      const at = deps.now();
      for (const s of setAside) {
        if (decided(received, s.key)) continue;
        received = withSetAside(received, { ...s, at });
        report.setAside[s.reason]++;
        dealt.push(s.key);
      }
      for (const o of opened) {
        if (decided(received, o.key)) {
          report.kept++;
          dealt.push(o.key);
          continue;
        }
        const verdict = verdicts.get(pair(o));
        if (!verdict || verdict.kind === "defer") {
          report.deferred++;
          continue;
        }
        if (verdict.kind === "set_aside") {
          received = withSetAside(received, { key: o.key, reason: verdict.reason, opportunityId: o.opportunityId, at });
          report.setAside[verdict.reason]++;
          dealt.push(o.key);
          continue;
        }
        const field = fields.get(o.opportunityId);
        if (field === undefined) {
          report.deferred++;
          continue;
        }
        // The same response handed in again under another parcel: its one-time key is already kept.
        if (received.entries.some((e) => e.opportunityId === o.opportunityId && e.oneTime === o.oneTime)) {
          received = withSetAside(received, { key: o.key, reason: "duplicate", opportunityId: o.opportunityId, at });
          report.setAside.duplicate++;
          report.duplicates++;
          dealt.push(o.key);
          continue;
        }
        if (!hasRoom(book) || received.entries.length >= MAX_RECEIVED_RESPONSES || opportunities.received.length >= MAX_RECEIVED_RESPONSES) {
          report.deferred++;
          continue;
        }
        const id = newLocalId(deps.random);
        const name = o.message.body.name;
        const conversation = responseConversation({ id, them: { name, address: o.from }, mySide: o.side, message: o.message, mine: false, at });
        if (!conversation) {
          report.deferred++;
          continue;
        }
        const earlier = opportunities.received.find((r) => r.opportunityId === o.opportunityId && (r.from === o.from || r.name === name));
        const record: AdmittedResponse = { conversationId: id, opportunityId: o.opportunityId, from: o.from, name, checkedAt: verdict.checkedAt };
        const entry: ReceivedEntry = {
          conversationId: id,
          opportunityId: o.opportunityId,
          key: o.key,
          oneTime: o.oneTime,
          standing: verdict.standing,
          field: verdict.field,
          opportunityField: field,
          repeatOf: earlier ? earlier.conversationId : null,
          at,
        };
        book = { ...book, keys: { ...book.keys, pairs: { ...book.keys.pairs, [id]: toBase64Url(o.pairKey) } } };
        book = putConversation(book, conversation, 1, at);
        opportunities = { ...opportunities, received: [...opportunities.received, record] };
        received = { ...received, entries: [...received.entries, entry] };
        report.added++;
        if (entry.repeatOf !== null) report.repeats++;
        if (outsideField(entry)) report.outsideField++;
        if (entry.standing === "given_up") report.givenUp++;
        dealt.push(o.key);
      }
      writeStore(tx, before.store, { book, opportunities, received });
      return { ok: true as const };
    });
    if (!done.ok) return done;
    for (const k of dealt) known.parcels.add(k);
    return { ok: true, report };
  } finally {
    for (const o of opened) o.pairKey.fill(0);
  }
}

/** Whether a response came from a business registered in another field than the opportunity names. Null when not compared. */
export function outsideField(entry: Pick<ReceivedEntry, "field" | "opportunityField">): boolean | null {
  if (entry.opportunityField === null || entry.field === null) return null;
  if (entry.opportunityField === 0) return false;
  return entry.field !== entry.opportunityField;
}

/**
 * Makes the conversation for each of this account's own responses that landed and has none yet:
 * the response as this side's first message, under the pair key kept when it was sealed. One whose
 * pair key is not on this device is left (a second device without the saved copy). Nothing is sent.
 */
export async function startSentConversations(deps: Pick<ReceiveDeps, "session">): Promise<{ ok: true; started: number } | { ok: false; reason: string }> {
  return deps.session.transaction(async (tx) => {
    const book = await readBook(tx);
    if (!book.ok) return { ok: false as const, reason: book.reason };
    const responding = parseResponding(await tx.read(RESPONDING_COLLECTION));
    if (responding === null) return { ok: false as const, reason: "responding_damaged" };
    let after = book.book;
    let started = 0;
    for (const l of responding.landed) {
      if (after.conversations.has(l.conversationId) || after.index.entries.some((e) => e.id === l.conversationId)) continue;
      if (!after.keys.pairs[l.conversationId] || !hasRoom(after)) continue;
      const c = responseConversation({ id: l.conversationId, them: { name: l.business, address: l.poster }, mySide: l.mySide, message: l.message, mine: true, at: l.at });
      if (!c) continue;
      after = putConversation(after, c, 0, l.at);
      started++;
    }
    if (started > 0) writeBook(tx, book.book, after);
    return { ok: true as const, started };
  });
}

// ---- What the pages show ------------------------------------------------------------------------

export type ResponseRow = {
  readonly conversationId: LocalId;
  readonly opportunityId: OpportunityId;
  readonly title: string | null;
  readonly name: Name;
  readonly from: string;
  readonly note: string | null;
  readonly listing: string | null;
  readonly standing: Standing;
  /** The block height the name was checked at (for a name given up, the height of its release). */
  readonly checkedAt: number;
  readonly repeat: boolean;
  /** True: from another field; false: the same field, or the opportunity is open to any; null: not compared. */
  readonly outside: boolean | null;
  readonly at: number;
  readonly unread: number;
};

/** The responses kept, newest first; only those to `opportunityId` when it is given. */
export function responseRows(data: ReceivedData, opportunityId: OpportunityId | null = null): ResponseRow[] {
  const titles = new Map(data.opportunities.posted.map((p) => [p.opportunityId, p.title]));
  const rows: ResponseRow[] = [];
  for (const r of data.opportunities.received) {
    if (opportunityId !== null && r.opportunityId !== opportunityId) continue;
    const entry = data.received.entries.find((e) => e.conversationId === r.conversationId);
    // No stored verdict, no row: the page would otherwise state a chain reading nothing backs.
    if (!entry) continue;
    const c = data.book.conversations.get(r.conversationId);
    const first = c?.messages.find((m) => !m.mine && m.message.kind === "opportunity_response")?.message;
    const body = first && first.kind === "opportunity_response" ? first.body : null;
    rows.push({
      conversationId: r.conversationId,
      opportunityId: r.opportunityId,
      title: titles.get(r.opportunityId) ?? null,
      name: r.name,
      from: r.from,
      note: body ? body.note : null,
      listing: body ? body.listing : null,
      standing: entry.standing,
      checkedAt: r.checkedAt,
      repeat: entry.repeatOf !== null,
      outside: outsideField(entry),
      at: entry.at,
      unread: data.book.index.entries.find((e) => e.id === r.conversationId)?.unread ?? 0,
    });
  }
  return rows.sort((a, b) => b.at - a.at);
}

/** How many parcels were set aside, by reason; only those opened under `opportunityId`'s key when it is given. */
export function setAsideCounts(data: ReceivedData, opportunityId: OpportunityId | null = null): Record<SetAsideReason, number> {
  const counts = emptyCounts();
  for (const s of data.received.setAside) {
    if (opportunityId !== null && s.opportunityId !== opportunityId) continue;
    counts[s.reason]++;
  }
  return counts;
}

