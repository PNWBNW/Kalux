// Applying to a job, both sides, each as one function over the vault, the letters port and the
// names program. Every change to what the account keeps is one vault transaction: read, decide,
// write. Waiting on Shield happens between transactions, never inside one.
//
// The applicant's side. An application is core's `application` message (which posting, the
// applicant's name, a short note, and the resume facts they chose as a disclosure under their
// resume's root, made from the vault by the resume service), sealed by crypto's application
// exchange to the posting's hybrid hiring key (P-256 and ML-KEM-768; chain's `hiringOffer`), and
// sent through the letters program's signed `hello` function to the account that posted the job,
// under the posting's application lookup id. Shield asks the person to sign it, and the program
// writes their account into the record as its sender. It goes through the messages' letters port,
// which is the wallet's one write path. Before anything is sealed the app refuses: a posting that
// is not open, a business name no longer held by the poster, an application too long for one
// hello record (measured with the disclosure inside, so too many facts are refused here, never
// after Shield signs), and a posting this account has applied to before (core's applied marker, kept in
// the vault's `applications` collection, written when the application is sealed, before Shield is
// asked). Nothing is shown as sent until the chain accepted it. Credentials the applicant keeps go
// in the same body, each a bound presentation made from the vault (credentials.ts), measured in
// bytes with the rest, at most MAX_APPLICATION_CREDENTIALS of them.
//
// The business's side. Every hello record under one of its postings' application lookup ids is
// opened with that posting's hiring key (its P-256 pair and ML-KEM seed); the name in it is looked
// up on the names program: it must be registered to a person's account, and that account must be
// the record's sender. One whose sender does not hold the name it carries is refused. Core's
// applicant list then refuses one it already holds (the same one-time key). A second application
// from the name's account is kept and marked, beside the first. Anything that does not open is
// set aside. An application taken is from the name's account, so the business can reply.
//
// What the chain does NOT stop (rule K-04): the marker is this app's own check, on this account.
// Another app, or this app on a device without this account's applications, can apply to the same
// posting again; the letters program takes any record from anyone. The cost of the signature: the
// business keeps a record that proves which account sent the application, so it cannot be denied.

import {
  type ConversationKeys,
  type LocalId,
  MAX_APPLICATION_CREDENTIALS,
  type Message,
  type MyApplications,
  type MyPosting,
  type Name,
  type PostingId,
  type PostingStatus,
  type ResumeDisclosure,
  type ResumeFact,
  type StoredKeyPair,
  admitAndStart,
  admitApplication,
  applicantsCollection,
  cleanBlock,
  emptyApplicantList,
  hasApplied,
  localIdFrom,
  makeMessage,
  messageIdFrom,
  nameRefusal,
  parseMessage,
  postingIdBytes,
  readCollection,
  recordApplicationSent,
  startApplication,
  takesApplications,
  type ApplicantList,
} from "@kalux/core";
import {
  APPLICATION_OVERHEAD,
  HYBRID_ALG,
  KEM_SEED_BYTES,
  hybridOfferBytes,
  concatBytes,
  MARKER_SECRET_BYTES,
  applicationLookupId,
  appliedMarker,
  fromBase64Url,
  importKeyPair,
  openApplication,
  parseOffer,
  sealApplication,
  sideOf,
  toBase64Url,
  toHex,
  utf8,
} from "@kalux/crypto";
import { HELLO_BYTES, type NameCheck, helloInputs } from "@kalux/chain";
import type { JsonObject } from "@kalux/crypto";
import type { VaultSession, VaultTransaction } from "@kalux/vault";
import { type Book, hasRoom, putConversation, readBook, writeBook } from "../messages/book";
import { isUnreadableRow } from "../messages/book";
import { gather } from "../messages/incoming";
import type { Me, NameLookup } from "../messages/incoming";
import type { LettersPort, SendOutcome, SendStage } from "../messages/letters";
import type { OutboxProblem } from "../messages/outbox";
import { type Kept, type ShowRefusal, EMPTY_KEPT, disclosureForApplication, readKept } from "../resume/service";
import type { HoldLock } from "../locks/hold";
import { type AttachRefusal, type CredentialPick, type KeptToAttach, presentationsFor, readKeptToAttach } from "./credentials";
import { APPLYING_COLLECTION, type Applying, type ApplyingEntry, MAX_APPLYING, entryFor, parseApplying, withEntry, withTitle, withoutEntry, withoutTitle } from "./applying";

export const APPLICATIONS_COLLECTION = "applications";
export const POSTINGS_COLLECTION = "postings";

/** The lock across this browser's tabs (Web Locks, or a lease in the vault where there are none): `../locks/hold.ts`. */
export type { HoldLock };

export type ApplyDeps = {
  readonly session: Pick<VaultSession, "transaction">;
  readonly me: Me;
  readonly letters: LettersPort;
  readonly lookup: NameLookup;
  readonly now: () => number;
  /** Random bytes from the platform's cryptographic source. */
  readonly random: (length: number) => Uint8Array;
  /**
   * The lock that keeps two tabs from sending, or giving up, the same application at once
   * (`../locks/hold.ts`). Without one (some tests) only the check in the transaction that marks the
   * entry "asking" stops a second tab.
   */
  readonly lock?: HoldLock;
  /**
   * Reads the posting again from the chain just before an application is sealed: its status, its
   * business name and its hiring key now. "removed" when it is gone; null when it could not be read.
   * Without one, what the page read when it opened is used.
   */
  readonly recheck?: (poster: string, postingId: PostingId) => Promise<PostingToApply | "removed" | null>;
};

/** What the applicant's side needs to know of a posting, as chain's reader gave it. */
export type PostingToApply = {
  readonly poster: string;
  readonly postingId: PostingId;
  readonly business: string;
  readonly title: string;
  /** The posting's whole hybrid hiring key (crypto's `parseOffer`), from chain's reader. */
  readonly hiringOffer: Uint8Array;
  /** The posting's status at the height it was read (core's `postingStatus`). */
  readonly status: PostingStatus;
  readonly businessName: NameCheck;
};

/**
 * What the applicant chose to send: a short note, resume facts named by their words as the page
 * showed them, and kept credentials with the fields to show. The facts go as a disclosure made
 * from the resume in the vault, the credentials as bound presentations made from the vault; none
 * chosen, none attached.
 */
export type ApplicationChoice = { readonly note: string; readonly facts: readonly ResumeFact[]; readonly credentials?: readonly CredentialPick[] };

/**
 * What a draft is made of: the note, the disclosure of the chosen facts (null for none), and the
 * presentations of the chosen credentials (none when absent or empty).
 */
export type DraftInput = { readonly note: string; readonly disclosure: ResumeDisclosure | null; readonly credentials?: readonly JsonObject[] };

const EMPTY_APPLICATIONS: MyApplications = { v: 1, entries: [], markers: [] };

// ---- The working copy --------------------------------------------------------------------------

type Store = { readonly book: Book; readonly applying: Applying; readonly applications: MyApplications };
type StoreRead = { readonly ok: true; readonly store: Store } | { readonly ok: false; readonly reason: string };

async function readStore(tx: Pick<VaultTransaction, "read">): Promise<StoreRead> {
  const book = await readBook(tx);
  if (!book.ok) return { ok: false, reason: book.reason };
  const applying = parseApplying(await tx.read(APPLYING_COLLECTION));
  if (applying === null) return { ok: false, reason: "applying_damaged" };
  const raw = await tx.read(APPLICATIONS_COLLECTION);
  let applications = EMPTY_APPLICATIONS;
  if (raw !== undefined) {
    const read = readCollection(APPLICATIONS_COLLECTION, raw);
    if (!read.ok || read.value.kind !== "applications") return { ok: false, reason: "applications_damaged" };
    applications = read.value.value;
  }
  return { ok: true, store: { book: book.book, applying, applications } };
}

function writeStore(tx: Pick<VaultTransaction, "write" | "list">, before: Store, after: Store): void {
  writeBook(tx, before.book, after.book);
  if (after.applying !== before.applying) tx.write(APPLYING_COLLECTION, after.applying);
  if (after.applications !== before.applications) tx.write(APPLICATIONS_COLLECTION, after.applications);
}

type Work<T> = { readonly store: Store; readonly value: T } | { readonly refused: string };

async function change<T>(session: ApplyDeps["session"], fn: (store: Store) => Promise<Work<T>>): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
  return session.transaction(async (tx) => {
    const read = await readStore(tx);
    if (!read.ok) return { ok: false as const, reason: read.reason };
    const out = await fn(read.store);
    if ("refused" in out) return { ok: false as const, reason: out.refused };
    writeStore(tx, read.store, out.store);
    return { ok: true as const, value: out.value };
  });
}

/** Everything the application pages show, read once. */
export async function loadApplications(session: ApplyDeps["session"]): Promise<StoreRead> {
  return session.transaction((tx) => readStore(tx));
}

const newLocalId = (deps: Pick<ApplyDeps, "random">): LocalId => {
  for (;;) {
    const id = localIdFrom(deps.random(16));
    if (id.ok) return id.value;
  }
};

const newMessageId = (deps: Pick<ApplyDeps, "random">) => {
  for (;;) {
    const id = messageIdFrom(deps.random(16));
    if (id.ok) return id.value;
  }
};

/** A placeholder id, only for checking a draft: the message sent takes a random one. */
const DRAFT_ID = newMessageId({ random: () => Uint8Array.from({ length: 16 }, (_, i) => i + 1) });

// ---- What will be sent ------------------------------------------------------------------------

export type DraftRefusal =
  | "not_a_worker"
  | "no_name"
  | "own_posting"
  | "closed"
  | "expired"
  | "removed"
  | "name_not_held"
  | "name_unchecked"
  /** The posting's hiring key uses ML-KEM-1024 (alg 2): kalux_jobs_v1 takes it, this app cannot seal to it yet. */
  | "hiring_key_not_supported"
  | "too_long"
  /** More credentials than MAX_APPLICATION_CREDENTIALS: refused even when they would fit. */
  | "too_many_credentials"
  | "bad_note";

/** Why the chosen resume facts could not be attached. Nothing is sealed. */
export type FactsRefusal =
  /** A chosen fact is no longer in the resume (another tab changed it): the page reads it again. */
  | "resume_changed"
  /** The resume or its keys did not read; nothing was written over them. */
  | "resume_damaged"
  /** The resume's root could not be made. */
  | "resume_unrooted";

export type Draft = {
  readonly body: Message<"application">["body"];
  /** The most bytes the sealed parcel can take (before compression, which may shrink it). At most one hello record. */
  readonly largest: number;
  /** How many calls it takes: always one signed hello. */
  readonly calls: number;
};

/** The largest parcel an application seals into: the one-time key, the envelope's overhead, the packing's marker and the JSON. */
export const largestParcel = (message: Message<"application">): number => APPLICATION_OVERHEAD + 1 + utf8(JSON.stringify(message)).length;

/** The body an application carries, cleaned as it will be sent. The credentials list is left out when none are attached. */
const bodyOf = (postingId: PostingId, name: Name, input: DraftInput): Message<"application">["body"] => {
  const body = { postingId, name, note: cleanBlock(input.note), disclosure: input.disclosure === null ? null : { ...input.disclosure } };
  return input.credentials && input.credentials.length > 0 ? { ...body, credentials: [...input.credentials] } : body;
};

/**
 * The largest parcel an application with this note and disclosure seals into, whether or not it
 * fits: what the page measures the room with. Null when the body is not one a reader takes.
 */
export function applicationSize(postingId: PostingId, name: Name, input: DraftInput): number | null {
  const made = makeMessage(DRAFT_ID, "application", bodyOf(postingId, name, input));
  return made.ok ? largestParcel(made.value) : null;
}

/**
 * Exactly what an application to `posting` would carry, or why it may not be sent. Nothing is
 * sealed or kept. The page shows this before the person asks Shield to send it.
 */
export function draftApplication(me: Me, posting: PostingToApply, input: DraftInput): { ok: true; draft: Draft } | { ok: false; reason: DraftRefusal } {
  if (me.kind !== "person") return { ok: false, reason: "not_a_worker" };
  if (!me.name) return { ok: false, reason: "no_name" };
  if (posting.poster === me.address) return { ok: false, reason: "own_posting" };
  if (!takesApplications(posting.status)) return { ok: false, reason: posting.status === "open" ? "closed" : posting.status };
  if (posting.businessName === "not_held") return { ok: false, reason: "name_not_held" };
  if (posting.businessName === "unchecked") return { ok: false, reason: "name_unchecked" };
  // Only ML-KEM-768 hiring keys are sealed to; a posting with an ML-KEM-1024 key is read, never applied to.
  // (A key that is neither is refused later, as bad_hiring_key, before anything is sealed.)
  if (isMlKem1024Offer(posting.hiringOffer)) return { ok: false, reason: "hiring_key_not_supported" };
  // A ceiling, refused even when they would fit; the room in bytes is checked below.
  if ((input.credentials?.length ?? 0) > MAX_APPLICATION_CREDENTIALS) return { ok: false, reason: "too_many_credentials" };
  const body = bodyOf(posting.postingId, me.name, input);
  const made = makeMessage(DRAFT_ID, "application", body);
  if (!made.ok) return { ok: false, reason: made.reason === "too_large" ? "too_long" : "bad_note" };
  const largest = largestParcel(made.value);
  // One signed hello carries it, so it must fit one hello record (7,936 bytes) at its largest.
  if (largest > HELLO_BYTES) return { ok: false, reason: "too_long" };
  return { ok: true, draft: { body: made.value.body, largest, calls: 1 } };
}

/** Whether a whole hiring key is an ML-KEM-1024 one (alg 2, at its length): kalux_jobs_v1 takes it, this app does not seal to it yet. */
export const isMlKem1024Offer = (offer: Uint8Array): boolean =>
  offer[0] === HYBRID_ALG.P256_ML_KEM_1024 && offer.length === hybridOfferBytes(HYBRID_ALG.P256_ML_KEM_1024);

// ---- Applying ---------------------------------------------------------------------------------

export type ApplyRefusal = DraftRefusal | FactsRefusal | AttachRefusal | "already_applied" | "bad_hiring_key" | "full" | "posting_unchecked" | "in_progress" | string;

export type Delivery =
  | { readonly ok: true; readonly outcome: SendOutcome; readonly entry: ApplyingEntry | null }
  | { readonly ok: false; readonly reason: ApplyRefusal };

/** The marker for a posting, from this account's marker secret. */
const markerOf = (secret: string, postingId: PostingId): string | null => {
  const bytes = fromBase64Url(secret);
  if (!bytes || bytes.length !== MARKER_SECRET_BYTES) return null;
  try {
    return toBase64Url(appliedMarker(bytes, postingIdBytes(postingId)));
  } finally {
    bytes.fill(0);
  }
};

/** Whether this account has applied to a posting, or has an application to it on its way. */
export function appliedTo(store: Pick<Store, "book" | "applications" | "applying">, postingId: PostingId): boolean {
  if (store.applications.entries.some((e) => e.postingId === postingId)) return true;
  if (store.applying.entries.some((e) => e.postingId === postingId)) return true;
  const secret = store.book.keys.markerSecret;
  const marker = secret ? markerOf(secret, postingId) : null;
  return marker !== null && hasApplied(store.applications, marker);
}

/** The posting as the chain has it now, when the deps can read it; the one shown otherwise. */
async function postingNow(deps: ApplyDeps, shown: PostingToApply): Promise<PostingToApply | null> {
  if (!deps.recheck) return shown;
  let read: PostingToApply | "removed" | null;
  try {
    read = await deps.recheck(shown.poster, shown.postingId);
  } catch {
    read = null;
  }
  if (read === null) return null;
  if (read === "removed") return { ...shown, status: "removed" };
  if (read.poster !== shown.poster || read.postingId !== shown.postingId) return null;
  return { ...read, title: shown.title };
}

/**
 * Seals an application to `posting`, keeps it (and the applied marker) in the vault, then hands
 * it to Shield. Refused before anything is sealed or asked: a draft refusal, a posting this
 * account has applied to already, an account with no room.
 */
export async function apply(deps: ApplyDeps, shown: PostingToApply, choice: ApplicationChoice, onStage?: (stage: SendStage) => void): Promise<Delivery> {
  // The posting and the note first, before the resume is touched.
  const bare = draftApplication(deps.me, shown, { note: choice.note, disclosure: null });
  if (!bare.ok) return bare;
  if ((choice.credentials?.length ?? 0) > MAX_APPLICATION_CREDENTIALS) return { ok: false, reason: "too_many_credentials" };
  const attached = await attachedFacts(deps, choice.facts);
  if (!attached.ok) return attached;
  const presented = await presentationsFor(deps, choice.credentials ?? []);
  if (!presented.ok) return presented;
  const input: DraftInput = { note: choice.note, disclosure: attached.disclosure, credentials: presented.credentials };
  // Measured with the disclosure and the credentials inside: too many facts, or credentials too
  // long, are refused here, before anything is sealed.
  const first = draftApplication(deps.me, shown, input);
  if (!first.ok) return first;
  // The page may have been open a while: the posting may have closed, ended or changed its key.
  const posting = await postingNow(deps, shown);
  if (posting === null) return { ok: false, reason: "posting_unchecked" };
  const drafted = draftApplication(deps.me, posting, input);
  if (!drafted.ok) return drafted;
  const queued = await change<LocalId>(deps.session, async (store) => {
    if (appliedTo(store, posting.postingId)) return { refused: "already_applied" };
    if (store.applications.entries.length >= 1_000 || store.applications.markers.length >= 1_000) return { refused: "full" };
    if (store.applying.entries.length >= MAX_APPLYING || !hasRoom(store.book)) return { refused: "full" };
    let keys = store.book.keys;
    if (keys.markerSecret === null) keys = { ...keys, markerSecret: toBase64Url(deps.random(MARKER_SECRET_BYTES)) };
    const marker = markerOf(keys.markerSecret as string, posting.postingId);
    if (marker === null) return { refused: "keys_damaged" };
    const message = makeMessage(newMessageId(deps), "application", drafted.draft.body);
    if (!message.ok) return { refused: "bad_note" };
    const idBytes = postingIdBytes(posting.postingId);
    const offer = parseOffer(posting.hiringOffer);
    if (!offer.ok) return { refused: "bad_hiring_key" };
    const sealed = await sealApplication({ postingId: idBytes, hiringKey: posting.hiringOffer, application: message.value as unknown as Record<string, unknown> });
    if (!sealed.ok) return { refused: "bad_hiring_key" };
    const { lookupId, parcel, pairKey, oneTimePublicKey } = sealed.value;
    try {
      const call = helloInputs(posting.poster, lookupId, parcel);
      if (!call.ok) return { refused: call.reason === "too_long" ? "too_long" : call.reason };
      const conversationId = newLocalId(deps);
      const entry: ApplyingEntry = {
        conversationId,
        postingId: posting.postingId,
        poster: posting.poster,
        business: posting.business as Name,
        message: message.value,
        lookupId: toBase64Url(lookupId),
        sealed: toBase64Url(parcel),
        mySide: sideOf(oneTimePublicKey, offer.value.p256),
        done: 0,
        status: "waiting",
        problem: null,
        mayHaveLanded: false,
        at: deps.now(),
      };
      keys = { ...keys, pairs: { ...keys.pairs, [conversationId]: toBase64Url(pairKey) } };
      const applying = withTitle(withEntry(store.applying, entry), posting.postingId, posting.title);
      const applications = { ...store.applications, markers: [...store.applications.markers, marker] };
      return { store: { book: { ...store.book, keys }, applying, applications }, value: conversationId };
    } finally {
      pairKey.fill(0);
    }
  });
  if (!queued.ok) return queued;
  return deliverApplication(deps, queued.value, onStage);
}

const FACTS_REFUSAL: Partial<Record<ShowRefusal, FactsRefusal>> = { damaged: "resume_damaged", no_room: "resume_unrooted", empty: "resume_changed" };

/** The disclosure of the chosen facts, made from the resume in the vault; null when none are chosen. */
async function attachedFacts(deps: ApplyDeps, facts: readonly ResumeFact[]): Promise<{ ok: true; disclosure: ResumeDisclosure | null } | { ok: false; reason: FactsRefusal }> {
  if (facts.length === 0) return { ok: true, disclosure: null };
  const shown = await disclosureForApplication({ session: deps.session, random: deps.random }, facts);
  if (shown.ok) return { ok: true, disclosure: shown.value.disclosure };
  return { ok: false, reason: FACTS_REFUSAL[shown.reason] ?? "resume_changed" };
}

/**
 * Hands an application's calls to the letters port, from the first that has not landed, and
 * records the end. On chain: the conversation is made with the application as its first message,
 * and the application is listed as sent. Otherwise the entry stays with the reason, and may be
 * tried again with the same bytes.
 */
export async function deliverApplication(deps: ApplyDeps, conversationId: LocalId, onStage?: (stage: SendStage) => void): Promise<Delivery> {
  if (!deps.lock) return deliverHeld(deps, conversationId, onStage);
  const held = await deps.lock(lockName(conversationId), () => deliverHeld(deps, conversationId, onStage));
  return held.held ? held.value : { ok: false, reason: "in_progress" };
}

/** The lock an application's sending and giving up hold, named for its conversation. */
export const lockName = (conversationId: LocalId): string => `kalux-apply-${conversationId}`;

/** Whether an entry is still where a try read it: a second tab that marked it "asking" since changed it. */
const sameTry = (a: ApplyingEntry, b: ApplyingEntry) => a.status === b.status && a.problem === b.problem && a.done === b.done && a.mayHaveLanded === b.mayHaveLanded;

async function deliverHeld(deps: ApplyDeps, conversationId: LocalId, onStage?: (stage: SendStage) => void): Promise<Delivery> {
  const first = await loadApplications(deps.session);
  if (!first.ok) return first;
  const seen = entryFor(first.store.applying, conversationId);
  if (!seen) return { ok: false, reason: "no_entry" };
  const ready = await change<ApplyingEntry>(deps.session, async (store) => {
    const entry = entryFor(store.applying, conversationId);
    if (!entry || entry.status === "given_up") return { refused: "no_entry" };
    // Another tab marked it "asking" (or ended a try) after this one read it: that tab is sending it.
    if (!sameTry(entry, seen)) return { refused: "in_progress" };
    // An entry left "asking" was handed to Shield by a page that went away: that try may have landed.
    const asking: ApplyingEntry = { ...entry, status: "asking", problem: null, mayHaveLanded: entry.mayHaveLanded || entry.status === "asking" };
    return { store: { ...store, applying: withEntry(store.applying, asking) }, value: asking };
  });
  if (!ready.ok) return ready;
  const entry = ready.value;
  const lookupId = fromBase64Url(entry.lookupId);
  const sealed = fromBase64Url(entry.sealed);
  if (!lookupId || !sealed) return { ok: false, reason: "damaged" };
  const one = helloInputs(entry.poster, lookupId, sealed);
  if (!one.ok) return { ok: false, reason: one.reason };
  const calls = { value: [one.value] };

  let done = entry.done;
  let outcome: SendOutcome = { kind: "on_chain" };
  for (const call of calls.value.slice(done)) {
    outcome = await deps.letters.send(call, (stage) => {
      try {
        onStage?.(stage);
      } catch {
        // a display callback cannot stop a send
      }
    });
    if (outcome.kind !== "on_chain") break;
    done++;
    if (done < calls.value.length) {
      const landed = done;
      await change(deps.session, async (store) => {
        const now = entryFor(store.applying, conversationId);
        return { store: now ? { ...store, applying: withEntry(store.applying, { ...now, done: Math.max(now.done, landed), mayHaveLanded: true }) } : store, value: null };
      });
    }
  }
  const all = done >= calls.value.length;
  const finished = await change<ApplyingEntry | null>(deps.session, async (store) => {
    const now = entryFor(store.applying, conversationId);
    if (!now) return { store, value: null };
    if (!all) {
      // Once an attempt may have landed, it stays so: a later attempt that surely failed does not undo it.
      const mayHaveLanded = now.mayHaveLanded || outcome.kind === "maybe" || done > 0;
      // Given up meanwhile (another tab, with no lock to stop it): it stays given up.
      if (now.status === "given_up") {
        const kept: ApplyingEntry = { ...now, done: Math.max(now.done, done), mayHaveLanded };
        return { store: { ...store, applying: withEntry(store.applying, kept) }, value: kept };
      }
      const problem: OutboxProblem = outcome.kind === "not_sent" ? outcome.problem : "uncertain";
      const failed: ApplyingEntry = { ...now, done, status: "failed", problem, mayHaveLanded };
      return { store: { ...store, applying: withEntry(store.applying, failed) }, value: failed };
    }
    return { store: recordLanded(store, now, deps.now()), value: null };
  });
  if (!finished.ok) return finished;
  return { ok: true, outcome, entry: finished.value };
}

/** A landed application: the conversation, with the application as its first message, and the sent list. */
function recordLanded(store: Store, entry: ApplyingEntry, now: number): Store {
  const applying = withoutEntry(store.applying, entry.conversationId);
  // It is on chain, so it is listed as sent even if its conversation cannot be made.
  const entries = store.applications.entries.some((e) => e.postingId === entry.postingId)
    ? store.applications.entries
    : [...store.applications.entries, { postingId: entry.postingId, conversationId: entry.conversationId, appliedAt: now }];
  const listed: Store = { ...store, applying, applications: { ...store.applications, entries } };
  const started = startApplication(entry.conversationId, entry.postingId, { name: entry.business, address: entry.poster });
  if (!started.ok) return listed;
  const keys: ConversationKeys = { mySide: entry.mySide, pairKeyRef: entry.conversationId };
  const sent = recordApplicationSent(started.value, entry.message, keys, now);
  if (!sent.ok) return listed;
  return { ...listed, book: putConversation(store.book, sent.value, 0, now) };
}

/**
 * Gives up an application that did not land. One that surely was not sent (Shield declined, or the
 * app or Shield stopped it before anything landed) is taken away with its marker and pair key, so
 * the person may apply again. One that may have landed (Shield's answer is unknown, or some pages
 * are on chain) is kept as given up, with its marker: this app never sends a second one.
 */
export async function giveUpApplication(deps: Pick<ApplyDeps, "session" | "lock">, conversationId: LocalId): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!deps.lock) return giveUpHeld(deps, conversationId);
  const held = await deps.lock(lockName(conversationId), () => giveUpHeld(deps, conversationId));
  return held.held ? held.value : { ok: false, reason: "in_progress" };
}

async function giveUpHeld(deps: Pick<ApplyDeps, "session">, conversationId: LocalId): Promise<{ ok: true } | { ok: false; reason: string }> {
  const done = await change(deps.session, async (store) => {
    const entry = entryFor(store.applying, conversationId);
    if (!entry) return { store, value: null };
    const maybe = entry.mayHaveLanded || entry.problem === "uncertain" || entry.status === "asking" || entry.done > 0;
    if (maybe) return { store: { ...store, applying: withEntry(store.applying, { ...entry, status: "given_up" }) }, value: null };
    const secret = store.book.keys.markerSecret;
    const marker = secret ? markerOf(secret, entry.postingId) : null;
    const pairs = { ...store.book.keys.pairs };
    delete pairs[conversationId];
    const applications = { ...store.applications, markers: store.applications.markers.filter((m) => m !== marker) };
    const applying = withoutTitle(withoutEntry(store.applying, conversationId), entry.postingId);
    return { store: { book: { ...store.book, keys: { ...store.book.keys, pairs } }, applying, applications }, value: null };
  });
  return done.ok ? { ok: true } : done;
}

// ---- The business's side ------------------------------------------------------------------------

export type ReceiveReport = {
  /** Applications added to a posting's list. */
  added: number;
  /** Applications already on the list: the same one-time key, handed in again. */
  duplicates: number;
  /** Of those added, applications under a name already on the posting's list: kept and marked, beside the first. */
  repeats: number;
  /** Hello records under a posting's lookup id that did not open, or opened to something that is not an application for it. */
  ignored: number;
  /** Applications under a name nobody holds, a business's name, a reserved name, or this account's own. */
  refusedNames: number;
  /** Applications whose sender does not hold the name they carry: refused. */
  forged: number;
  /** Applications left for a later read: names not looked up this time, or the names program could not be read. */
  deferred: number;
  /** Postings this account has no hiring key for on this device. */
  noKey: number;
};

export const emptyReceiveReport = (): ReceiveReport => ({ added: 0, duplicates: 0, repeats: 0, ignored: 0, refusedNames: 0, forged: 0, deferred: 0, noKey: 0 });

/** The most names looked up in one read. */
export const MAX_NAMES_PER_READ = 8;

/**
 * What a business's page has dealt with while it is open, kept by the caller in memory for as long
 * as it likes. Parcels (of no use, refused, or already on the list), by the SHA-256 of their bytes,
 * are not opened again. Names found held by nobody, by a business or by this account are not
 * looked up again, and a letter under one does not count toward MAX_NAMES_PER_READ.
 */
export type Known = { readonly parcels: Set<string>; readonly refusedNames: Set<string> };

export const newKnown = (): Known => ({ parcels: new Set(), refusedNames: new Set() });

type Opened = {
  readonly key: string;
  readonly posting: MyPosting;
  readonly name: Name;
  /** The record's sender, as the letters program wrote it. */
  readonly from: string;
  readonly application: Message<"application">;
  readonly pairKey: Uint8Array;
  readonly oneTimePublicKey: Uint8Array;
  readonly hiringPublic: Uint8Array;
};

const bytesKey = async (b: Uint8Array): Promise<string> => toHex(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", new Uint8Array(b))));

async function hiringPair(stored: StoredKeyPair | undefined) {
  if (!stored) return null;
  const publicKey = fromBase64Url(stored.publicKey);
  const scalar = fromBase64Url(stored.scalar);
  if (!publicKey || !scalar) return null;
  try {
    const pair = await importKeyPair({ publicKey, scalar });
    return pair.ok ? pair.value : null;
  } finally {
    scalar.fill(0);
  }
}

function readPostings(raw: unknown): MyPosting[] | null {
  if (raw === undefined) return [];
  const read = readCollection(POSTINGS_COLLECTION, raw);
  return read.ok && read.value.kind === "postings" ? [...read.value.value.entries] : null;
}

/**
 * Reads every letter record the account holds and takes in the applications to its postings.
 * Opening and the name lookups happen before the transaction (a read of the explorer can take
 * longer than a transaction may); the lists are checked and written inside it.
 */
export async function receiveApplications(deps: ApplyDeps, known: Known = newKnown()): Promise<{ ok: true; report: ReceiveReport } | { ok: false; reason: string }> {
  const report = emptyReceiveReport();
  if (deps.me.kind !== "business") return { ok: true, report };
  const read = await deps.letters.records();
  if (!read.ok) return { ok: false, reason: read.reason };
  const first = await deps.session.transaction(async (tx) => ({ book: await readBook(tx), postings: readPostings(await tx.read(POSTINGS_COLLECTION)) }));
  if (!first.book.ok) return { ok: false, reason: first.book.reason };
  if (first.postings === null) return { ok: false, reason: "postings_damaged" };
  const gathered = await gather(read.records, deps.me);
  const opened: Opened[] = [];

  for (const posting of first.postings) {
    const lid = toHex(applicationLookupId(postingIdBytes(posting.postingId)));
    const found = gathered.hellos.get(lid);
    if (!found) continue;
    const hiring = await hiringPair(first.book.book.keys.hiring[posting.postingId]);
    const kemSeed = fromBase64Url(first.book.book.keys.kemHiring[posting.postingId]);
    if (!hiring || !kemSeed || kemSeed.length !== KEM_SEED_BYTES) {
      report.noKey++;
      continue;
    }
    for (const cand of found) {
      const key = await bytesKey(concatBytes(utf8(cand.from), Uint8Array.of(0), cand.bytes));
      if (known.parcels.has(key)) continue;
      const o = await openApplication({ postingId: postingIdBytes(posting.postingId), hiring, kemSeed, parcel: cand.bytes });
      const parsed = o.ok ? parseMessage(o.value.application) : null;
      if (!o.ok || !parsed || !parsed.ok || parsed.value.kind !== "application" || parsed.value.body.postingId !== posting.postingId) {
        if (o.ok) o.value.pairKey.fill(0);
        known.parcels.add(key);
        report.ignored++;
        continue;
      }
      const name = parsed.value.body.name;
      // Refused as setup refuses it (core's nameRefusal): the app's own words, and the names kept
      // for businesses with their impostor forms, which the names program's exact list does not hold.
      if (nameRefusal(name) !== null || name === deps.me.name || known.refusedNames.has(name)) {
        o.value.pairKey.fill(0);
        known.parcels.add(key);
        report.refusedNames++;
        continue;
      }
      opened.push({ key, posting, name, from: cand.from, application: parsed.value as Message<"application">, pairKey: o.value.pairKey, oneTimePublicKey: o.value.oneTimePublicKey, hiringPublic: hiring.publicKey });
    }
    kemSeed.fill(0);
  }

  try {
    // Who holds each name, looked up once each, at most MAX_NAMES_PER_READ in one read, in the
    // order the records came. A name refused before is not here (above), so a run of letters under
    // names nobody holds is dealt with once and cannot keep later applications waiting.
    const owners = new Map<string, Awaited<ReturnType<NameLookup>>>();
    for (const o of opened) {
      if (owners.has(o.name) || owners.size >= MAX_NAMES_PER_READ) continue;
      owners.set(o.name, await deps.lookup(o.name));
    }

    const dealt: string[] = [];
    const refused: string[] = [];
    const done = await deps.session.transaction(async (tx) => {
      const before = await readStore(tx);
      if (!before.ok) return before;
      let book = before.store.book;
      const lists = new Map<LocalId, ApplicantList>();
      const changed = new Set<LocalId>();
      const now = deps.now();
      for (const o of opened) {
        const owner = owners.get(o.name);
        if (owner === undefined || owner === "unreadable") {
          report.deferred++;
          continue;
        }
        if (owner === null || owner.kind !== "person" || owner.address === deps.me.address) {
          report.refusedNames++;
          dealt.push(o.key);
          refused.push(o.name);
          continue;
        }
        if (owner.address !== o.from) {
          // Signed by an account that does not hold the name: refused. The name's own applications are still taken.
          report.forged++;
          dealt.push(o.key);
          continue;
        }
        let list = lists.get(o.posting.ref);
        if (!list) {
          const raw = await tx.read(applicantsCollection(o.posting.ref));
          if (raw === undefined) list = emptyApplicantList(o.posting.postingId);
          else {
            const r = readCollection(applicantsCollection(o.posting.ref), raw);
            // A list that does not read is never written over: its applications wait.
            if (!r.ok || r.value.kind !== "applicants" || r.value.value.postingId !== o.posting.postingId) {
              report.deferred++;
              continue;
            }
            list = r.value.value;
          }
          lists.set(o.posting.ref, list);
        }
        const admission = admitApplication(list, o.oneTimePublicKey, o.name);
        if (admission.kind === "duplicate") {
          dealt.push(o.key);
          report.duplicates++;
          continue;
        }
        // A repeat (a second application from the name's account, already on the list) is kept,
        // marked, beside the first: the person may have sent it from another app or device.
        if ((admission.kind !== "new" && admission.kind !== "repeat") || !hasRoom(book)) {
          report.deferred++;
          continue;
        }
        const id = newLocalId(deps);
        const admitted = admitAndStart(
          list,
          { application: o.application, oneTimePublicKey: o.oneTimePublicKey },
          { id, openedFor: o.posting.postingId, keys: { mySide: sideOf(o.hiringPublic, o.oneTimePublicKey), pairKeyRef: id }, them: { name: o.name, address: owner.address }, at: now },
        );
        if (!admitted.ok) {
          report.ignored++;
          continue;
        }
        lists.set(o.posting.ref, admitted.value.list);
        changed.add(o.posting.ref);
        book = { ...book, keys: { ...book.keys, pairs: { ...book.keys.pairs, [id]: toBase64Url(o.pairKey) } } };
        book = putConversation(book, admitted.value.conversation, 1, now);
        report.added++;
        if (admitted.value.repeatOf !== null) report.repeats++;
        dealt.push(o.key);
      }
      writeStore(tx, before.store, { ...before.store, book });
      for (const ref of changed) tx.write(applicantsCollection(ref), lists.get(ref));
      return { ok: true as const };
    });
    if (!done.ok) return done;
    for (const k of dealt) known.parcels.add(k);
    for (const n of refused) known.refusedNames.add(n);
    return { ok: true, report };
  } finally {
    for (const o of opened) o.pairKey.fill(0);
  }
}


// ---- What the pages read ------------------------------------------------------------------------

export type PageData = {
  readonly book: Book;
  readonly applying: Applying;
  readonly applications: MyApplications;
  /** This account's postings as its vault keeps them (a business's; empty for a person). */
  readonly postings: readonly MyPosting[];
  /** Each posting's applicant list, by posting id. A posting with none received yet has none here. */
  readonly lists: Readonly<Record<string, ApplicantList>>;
  /** The resume this account keeps, with its commitment (null until first shown), to choose facts from when applying. */
  readonly resume: Kept;
  /**
   * The credentials this account keeps, newest first, to attach when applying. Null when the
   * collection does not read: the page says so, and never that none is kept.
   */
  readonly credentials: readonly KeptToAttach[] | null;
};

/** Everything the application pages show, read in one transaction. Nothing is written. */
export async function loadPageData(session: ApplyDeps["session"]): Promise<{ ok: true; data: PageData } | { ok: false; reason: string }> {
  return session.transaction(async (tx) => {
    const read = await readStore(tx);
    if (!read.ok) return read;
    const postings = readPostings(await tx.read(POSTINGS_COLLECTION));
    if (postings === null) return { ok: false as const, reason: "postings_damaged" };
    const lists: Record<string, ApplicantList> = {};
    for (const p of postings) {
      let raw: unknown;
      try {
        raw = await tx.read(applicantsCollection(p.ref));
      } catch (error) {
        // A list whose row will not open is left out, as one of the wrong shape is; any other error still throws.
        if (isUnreadableRow(error)) continue;
        throw error;
      }
      if (raw === undefined) continue;
      const r = readCollection(applicantsCollection(p.ref), raw);
      if (r.ok && r.value.kind === "applicants" && r.value.value.postingId === p.postingId) lists[p.postingId] = r.value.value;
    }
    // A resume that does not read is shown as none: applying then attaches no facts.
    const kept = await readKept(tx);
    const resume = kept.ok ? kept.kept : EMPTY_KEPT;
    // Credentials that do not read can attach none, and the page says they did not read.
    const credentials = await readKeptToAttach(tx);
    return { ok: true as const, data: { ...read.store, postings, lists, resume, credentials } };
  });
}

/** What an applicant reads of a posting, from what chain's reader gave. */
export function toApply(p: { key: { poster: string; id: PostingId }; business: string; posting: { title: string }; hiringOffer: Uint8Array; status: PostingStatus; businessName: NameCheck }): PostingToApply {
  return { poster: p.key.poster, postingId: p.key.id, business: p.business, title: p.posting.title, hiringOffer: p.hiringOffer, status: p.status, businessName: p.businessName };
}
