// What a person does with messages, each as one function over the vault, the letters port and the
// names program: start a conversation with a registered name, say hello or answer one, send a
// message, try a failed one again or give it up, decline, block and unblock, and read what has
// arrived. Every change to what the account keeps is one vault transaction: read, decide, write.
// Waiting on Shield happens between transactions, never inside one (a transaction has 30 seconds).
//
// Nothing is shown as sent before the chain says so. A message enters its conversation when its
// letter is in a block and accepted, or when this account's own copy of it is read back.

import {
  type AccountKind,
  type Conversation,
  type LocalId,
  MAX_HELLO_LINE_BYTES,
  type Message,
  type Name,
  canSend,
  changeHello,
  cleanBlock,
  cleanLine,
  localIdFrom,
  makeMessage,
  messageIdFrom,
  normalizeName,
  recordHelloSent,
  reservedMatch,
  startWithHello,
  theirHello,
} from "@kalux/core";
import { fromBase64Url, offerTag, seal, toBase64Url } from "@kalux/crypto";
import { type LettersCall, type LettersInputFailure, helloInputs, messageCalls } from "@kalux/chain";
import type { VaultSession, VaultTransaction } from "@kalux/vault";
import type { HoldLock } from "../locks/hold";
import { type Book, type BookRead, hasRoom, markRead as markBookRead, putConversation, readBook, writeBook } from "./book";
import { type Half, encodeHelloLetter, halfKindOf } from "./hello_letter";
import { type Applied, type Me, type NameLookup, type Remembered, type ScanReport, applyRecords, gather, namesToLookUp, settleOwnOffer } from "./incoming";
import { connectKeys, helloContext, makeAnswer, myHelloKey, myOffer, newHelloKey, ownMessageId, pairKeyOf } from "./keys";
import { answerOf, offerOf, withAnswer, withoutHalves } from "./seen";
import type { LettersPort, SendOutcome, SendStage } from "./letters";
import { MAX_OUTBOX, type OutboxEntry, type OutboxProblem, nextCounter, tidy, withEntry, withoutEntry } from "./outbox";
import { recordOwnSent } from "./own_sent";

export type Deps = {
  readonly session: Pick<VaultSession, "transaction">;
  readonly me: Me;
  readonly letters: LettersPort;
  readonly lookup: NameLookup;
  readonly now: () => number;
  /** Random bytes from the platform's cryptographic source. */
  readonly random: (length: number) => Uint8Array;
  /** Names nobody held when looked up while this page is open. */
  readonly refused?: Set<string>;
  /** Records decoded while this page is open, so they are not decoded again (incoming.ts, `gather`). */
  readonly remembered?: Remembered;
  /**
   * Keeps two tabs from sending, or giving up, the same outbox entry at once (`../locks/hold.ts`).
   * Without one (some tests) only the check in the transaction that marks the entry "asking"
   * stops a second tab.
   */
  readonly lock?: HoldLock;
};

export type BookProblem = Exclude<BookRead, { ok: true }>["reason"];

type Work<T> = { readonly book: Book; readonly value: T; readonly pages?: Applied["pages"] };

/** Reads the book, runs `fn` over it and writes what changed, in one transaction. */
async function change<T>(session: Deps["session"], fn: (book: Book, tx: VaultTransaction) => Promise<Work<T> | { refused: string }>): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
  return session.transaction(async (tx) => {
    const read = await readBook(tx);
    if (!read.ok) return { ok: false as const, reason: read.reason };
    const out = await fn(read.book, tx);
    if ("refused" in out) return { ok: false as const, reason: out.refused };
    writeBook(tx, read.book, out.book, out.pages ?? []);
    return { ok: true as const, value: out.value };
  });
}

/** Everything kept, read once. */
export async function loadBook(session: Deps["session"]): Promise<BookRead> {
  return session.transaction((tx) => readBook(tx));
}

const newLocalId = (deps: Deps): LocalId => {
  for (;;) {
    const id = localIdFrom(deps.random(16));
    if (id.ok) return id.value;
  }
};

const newMessageId = (deps: Deps) => {
  for (;;) {
    const id = messageIdFrom(deps.random(16));
    if (id.ok) return id.value;
  }
};

const nonZero = (deps: Deps, length: number): Uint8Array => {
  for (;;) {
    const b = deps.random(length);
    if (b.some((x) => x !== 0)) return b;
  }
};

// ---- Starting -------------------------------------------------------------------------------

export type StartRefusal = "bad_name" | "own_name" | "reserved" | "not_found" | "unreadable" | "full";

/**
 * A conversation with the account that holds `typed`, read from the names program, or the one
 * this account already has with that name. Nothing is sent: `sayHello` does that.
 */
export async function startConversation(deps: Deps, typed: string): Promise<{ ok: true; id: LocalId; existing: boolean } | { ok: false; reason: StartRefusal | string }> {
  const parsed = normalizeName(typed);
  if (!parsed.ok) return { ok: false, reason: "bad_name" };
  const name = parsed.value;
  if (name === deps.me.name) return { ok: false, reason: "own_name" };
  if (reservedMatch(name) !== null) return { ok: false, reason: "reserved" };
  const owner = await deps.lookup(name);
  if (owner === "unreadable") return { ok: false, reason: "unreadable" };
  if (!owner) return { ok: false, reason: "not_found" };
  if (owner.address === deps.me.address) return { ok: false, reason: "own_name" };
  const done = await change<{ id: LocalId; existing: boolean }>(deps.session, async (book) => {
    const known = [...book.conversations.values()].find((c) => c.them.name === name);
    if (known) return { book, value: { id: known.id, existing: true } };
    if (!hasRoom(book)) return { refused: "full" };
    const made = startWithHello(newLocalId(deps), { name, address: owner.address });
    if (!made.ok) return { refused: "bad_name" };
    return { book: putConversation(book, made.value, 0, deps.now()), value: { id: made.value.id, existing: false } };
  });
  return done.ok ? { ok: true, ...done.value } : done;
}

// ---- Sealing and handing to Shield ------------------------------------------------------------

export type Delivery =
  | { readonly ok: true; readonly outcome: SendOutcome; readonly entry: OutboxEntry | null }
  | { readonly ok: false; readonly reason: string };

/** A hello goes as one call of the signed hello function; a message as one letter or its pages. */
function callsOf(entry: OutboxEntry, lookupId: Uint8Array, sealed: Uint8Array): { ok: true; value: LettersCall[] } | { ok: false; reason: LettersInputFailure } {
  if (entry.kind !== "hello") return messageCalls(entry.to, lookupId, sealed);
  const one = helloInputs(entry.to, lookupId, sealed);
  return one.ok ? { ok: true, value: [one.value] } : one;
}

/**
 * Hands an outbox entry's calls to the letters port, from the first that has not landed, one at a
 * time, and records the end: on chain, the message goes into its conversation and the entry
 * goes; otherwise the entry stays with the reason, and may be tried again with the same bytes.
 */
export async function deliver(deps: Deps, entryId: string, onStage?: (stage: SendStage) => void): Promise<Delivery> {
  if (!deps.lock) return deliverHeld(deps, entryId, onStage);
  const held = await deps.lock(lockName(entryId), () => deliverHeld(deps, entryId, onStage));
  return held.held ? held.value : { ok: false, reason: "in_progress" };
}

/** The lock an outbox entry's sending and giving up hold, named for the entry. */
export const lockName = (entryId: string): string => `kalux-letter-${entryId}`;

/** Whether an entry is still where a try read it: a second tab that marked it "asking", or ended a try, since changed it. */
const sameTry = (a: OutboxEntry, b: OutboxEntry) => a.status === b.status && a.problem === b.problem && a.done === b.done;

async function deliverHeld(deps: Deps, entryId: string, onStage?: (stage: SendStage) => void): Promise<Delivery> {
  const stale = await change<{ stale: boolean; seen: OutboxEntry | null }>(deps.session, async (book) => {
    const entry = book.outbox.entries.find((e) => e.id === entryId);
    // Its conversation's row will not open: the entry stays, and nothing goes out that could not be recorded.
    if (entry && book.damaged.includes(entry.conversationId)) return { refused: "damaged" };
    const c = entry ? book.conversations.get(entry.conversationId) : undefined;
    if (!entry || entry.kind !== "hello" || (c && helloFits(c, halfKindOf(entry.sealed)))) return { book, value: { stale: false, seen: entry ?? null } };
    // A hello made for another state (an offer made while the two were strangers, now that their
    // offer waits, or the reverse): it is not sent, and goes. sayHello makes the half that fits.
    return { book: { ...book, outbox: withoutEntry(book.outbox, entry.id) }, value: { stale: true, seen: null } };
  });
  if (!stale.ok && stale.reason === "damaged") return stale;
  if (stale.ok && stale.value.stale) return { ok: false, reason: "stale_hello" };
  const seen = stale.ok ? stale.value.seen : null;
  const ready = await change<OutboxEntry>(deps.session, async (book) => {
    const entry = book.outbox.entries.find((e) => e.id === entryId);
    if (!entry || entry.status === "given_up") return { refused: "no_entry" };
    // Another tab marked it "asking", or ended a try, after this one read it: that tab is sending it.
    if (seen !== null && !sameTry(entry, seen)) return { refused: "in_progress" };
    const asking: OutboxEntry = { ...entry, status: "asking", problem: null };
    return { book: { ...book, outbox: withEntry(book.outbox, asking) }, value: asking };
  });
  if (!ready.ok) return ready;
  const entry = ready.value;
  const lookupId = fromBase64Url(entry.lookupId);
  const sealed = fromBase64Url(entry.sealed);
  if (!lookupId || !sealed) return { ok: false, reason: "damaged" };
  const calls = callsOf(entry, lookupId, sealed);
  if (!calls.ok) return { ok: false, reason: calls.reason };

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
      await change(deps.session, async (book) => {
        const now = book.outbox.entries.find((e) => e.id === entryId);
        return { book: now ? { ...book, outbox: withEntry(book.outbox, { ...now, done: landed }) } : book, value: null };
      });
    }
  }
  const all = done >= calls.value.length;
  const finished = await change<OutboxEntry | null>(deps.session, async (book) => {
    const now = book.outbox.entries.find((e) => e.id === entryId);
    if (!all) {
      if (!now) return { book, value: null };
      const problem: OutboxProblem = outcome.kind === "not_sent" ? outcome.problem : "uncertain";
      const failed: OutboxEntry = { ...now, done, status: "failed", problem };
      return { book: { ...book, outbox: withEntry(book.outbox, failed) }, value: failed };
    }
    let next: Book = { ...book, outbox: withoutEntry(book.outbox, entryId) };
    const c = book.conversations.get(entry.conversationId);
    if (c && now) next = await recordLanded(next, c, entry, deps.now());
    return { book: next, value: null };
  });
  if (!finished.ok) return finished;
  return { ok: true, outcome, entry: finished.value };
}

/** Whether a hello carrying `half` may go out now: an offer while the two are strangers, an answer while their offer waits. */
function helloFits(c: Conversation, half: Half["kind"] | null): boolean {
  if (half === "offer") return c.hello.status === "stranger";
  return half === "answer" && c.hello.status === "requested" && c.hello.by === "them";
}

/** A landed entry's message in its conversation. A copy the read already recorded is left as it is. */
async function recordLanded(book: Book, c: Conversation, entry: OutboxEntry, now: number): Promise<Book> {
  if (entry.kind === "hello") {
    // This side's offer landed after their offer was taken: the two crossed (incoming.ts).
    if (halfKindOf(entry.sealed) === "offer" && c.hello.status === "requested" && c.hello.by === "them") return settleOwnOffer(book, c, entry.message as Message<"hello">, now);
    const sent = recordHelloSent(c, entry.message, now);
    if (!sent.ok) return book;
    let next = putConversation(book, sent.value, 0, now);
    const made = await connectKeys(next.keys, sent.value);
    if (made.ok && made.conversation !== sent.value) next = putConversation({ ...next, keys: made.keys, seen: withoutHalves(next.seen, c.id) }, made.conversation, 0, now);
    return next;
  }
  const sent = recordOwnSent(c, entry.message, entry.counter as number, now);
  if (!sent.ok) return book;
  const next = putConversation(book, sent.value, 0, now);
  return { ...next, outbox: tidy(next.outbox, c.id, sent.value.nextOut) };
}

// ---- The hello ----------------------------------------------------------------------------------

export type HelloRefusal = "no_conversation" | "not_now" | "line_too_long" | "full" | "too_long" | "bad_offer";

/**
 * Seals nothing (there is no key yet): puts this side's hello for a conversation in the outbox,
 * making the conversation's P-256 key pair if it has none, and hands it to Shield, which signs the
 * letters program's hello function. Allowed while the two are strangers (the hello is an offer,
 * and this side's ML-KEM seed is made and kept with it) and while their offer waits (the hello is
 * the answer, naming their offer: the pair key is made and kept now, before the answer is sent,
 * and an answer sent again is the same answer). It goes to the name's owner, as the names program gave it.
 */
export async function sayHello(deps: Deps, id: LocalId, typedLine = "", onStage?: (stage: SendStage) => void): Promise<Delivery> {
  const line = cleanLine(typedLine);
  const queued = await change<string>(deps.session, async (book) => {
    const c = book.conversations.get(id);
    if (!c || c.them.name === null || c.them.address === null) return { refused: "no_conversation" };
    const status = c.hello;
    const offering = status.status === "stranger";
    const answering = status.status === "requested" && status.by === "them";
    const waiting = book.outbox.entries.find((e) => e.conversationId === id && e.kind === "hello");
    // A hello still waiting is sent again as it is when it fits; one made for another state (an
    // offer made while the two were strangers, now that their offer waits) is replaced.
    if (waiting && helloFits(c, halfKindOf(waiting.sealed))) return { book, value: waiting.id };
    if (waiting) book = { ...book, outbox: withoutEntry(book.outbox, waiting.id) };
    if (!offering && !answering) return { refused: "not_now" };
    if (book.outbox.entries.length >= MAX_OUTBOX) return { refused: "full" };
    let keys = book.keys;
    let seen = book.seen;
    let publicKey = myHelloKey(keys, id);
    if (publicKey === null) {
      const made = await newHelloKey(keys, id);
      keys = made.keys;
      publicKey = made.publicKey;
    }
    let half: Half;
    if (offering) {
      const made = myOffer(keys, id, deps.random);
      if (!made) return { refused: "bad_offer" };
      keys = made.keys;
      half = { kind: "offer", bytes: made.offer };
    } else {
      // The answer names the offer it answers (`re`), so the other side takes it only for that offer.
      const offer = offerOf(seen, id);
      if (!offer) return { refused: "bad_offer" };
      const re = offerTag(offer);
      const kept = answerOf(seen, id);
      if (kept && keys.pairs[id] !== undefined) half = { kind: "answer", bytes: kept, re };
      else {
        const made = await makeAnswer(keys, id, offer, helloContext(c.them.name, deps.me.name));
        if (!made) return { refused: "bad_offer" };
        keys = made.keys;
        seen = withAnswer(seen, id, toBase64Url(made.answer));
        half = { kind: "answer", bytes: made.answer, re };
      }
    }
    const message = makeMessage(newMessageId(deps), "hello", { name: deps.me.name, accountKind: deps.me.kind, publicKey, line });
    if (!message.ok) return { refused: line.length > 0 ? "line_too_long" : "not_now" };
    const letter = encodeHelloLetter(c.them.name, message.value, half);
    if (!letter.ok) return { refused: letter.reason === "too_long" ? "too_long" : "bad_offer" };
    const entry: OutboxEntry = {
      id: message.value.id,
      conversationId: id,
      kind: "hello",
      counter: null,
      message: message.value,
      to: c.them.address,
      lookupId: toBase64Url(nonZero(deps, 32)),
      sealed: toBase64Url(letter.bytes),
      done: 0,
      status: "waiting",
      problem: null,
      at: deps.now(),
    };
    return { book: { ...book, keys, seen, outbox: withEntry(book.outbox, entry) }, value: entry.id };
  });
  if (!queued.ok) return queued;
  return deliver(deps, queued.value, onStage);
}

export { MAX_HELLO_LINE_BYTES };

// ---- Messages ---------------------------------------------------------------------------------

/**
 * Seals a text message at the conversation's next free counter, under the pair key, puts it in
 * the outbox and hands it to Shield. Refused with core's reason when the conversation may not take
 * it (not connected, blocked, too long, empty). The message's id is the one only this side can make for that counter (keys.ts).
 */
export async function sendText(deps: Deps, id: LocalId, typed: string, onStage?: (stage: SendStage) => void): Promise<Delivery> {
  const text = cleanBlock(typed);
  const queued = await change<string>(deps.session, async (book) => {
    const c = book.conversations.get(id);
    if (!c || c.them.address === null) return { refused: "no_conversation" };
    if (book.outbox.entries.length >= MAX_OUTBOX) return { refused: "full" };
    const draft = makeMessage(newMessageId(deps), "text", { text });
    if (!draft.ok) return { refused: draft.reason };
    const allowed = canSend(c, draft.value);
    if (!allowed.ok) return { refused: allowed.reason };
    const pairKey = pairKeyOf(book.keys, c);
    if (!pairKey || !c.keys) return { refused: "no_keys" };
    try {
      const counter = nextCounter(c.nextOut, book.outbox, id);
      const own = await ownMessageId(book.keys, id, counter, "text", draft.value.body);
      const message = own ? makeMessage(own, "text", draft.value.body) : draft;
      if (!message.ok) return { refused: message.reason };
      const sealed = await seal(pairKey, { writer: c.keys.mySide, counter }, message.value as unknown as Record<string, unknown>);
      const entry: OutboxEntry = {
        id: message.value.id,
        conversationId: id,
        kind: "message",
        counter,
        message: message.value as Message,
        to: c.them.address,
        lookupId: toBase64Url(sealed.lookupId),
        sealed: toBase64Url(sealed.envelope),
        done: 0,
        status: "waiting",
        problem: null,
        at: deps.now(),
      };
      return { book: { ...book, outbox: withEntry(book.outbox, entry) }, value: entry.id };
    } finally {
      pairKey.fill(0);
    }
  });
  if (!queued.ok) return queued;
  return deliver(deps, queued.value, onStage);
}

/**
 * Something another folder writes in the same vault transaction as a message it sends: it reads
 * what it needs and answers a refusal (and then writes nothing), or null once it has written. The
 * message is the one that goes, with its final id.
 */
export type Alongside = (tx: VaultTransaction, message: Message) => Promise<string | null>;

/**
 * Seals a message of any kind core lets this side send in a connected conversation, as
 * `sendText` does a text one: at the next free counter, under the id only this side can make for
 * it, kept in the outbox, then handed to Shield. `alongside`, when given, runs in the same vault
 * transaction once the message is made and before the outbox entry is written, so what it keeps
 * and the message waiting to go are written together, or neither is. A `credential` is recorded
 * as a note once it lands (`own_sent.ts`).
 */
export async function sendMessage(deps: Deps, id: LocalId, kind: Message["kind"], body: unknown, alongside?: Alongside, onStage?: (stage: SendStage) => void): Promise<Delivery> {
  const queued = await change<string>(deps.session, async (book, tx) => {
    const c = book.conversations.get(id);
    if (!c || c.them.address === null) return { refused: "no_conversation" };
    if (book.outbox.entries.length >= MAX_OUTBOX) return { refused: "full" };
    const draft = makeMessage(newMessageId(deps), kind, body as never);
    if (!draft.ok) return { refused: draft.reason };
    const allowed = canSend(c, draft.value);
    if (!allowed.ok) return { refused: allowed.reason };
    const pairKey = pairKeyOf(book.keys, c);
    if (!pairKey || !c.keys) return { refused: "no_keys" };
    try {
      const counter = nextCounter(c.nextOut, book.outbox, id);
      const own = await ownMessageId(book.keys, id, counter, kind, draft.value.body);
      const message = own ? makeMessage(own, kind, draft.value.body as never) : draft;
      if (!message.ok) return { refused: message.reason };
      if (alongside) {
        const refused = await alongside(tx, message.value as Message);
        if (refused !== null) return { refused };
      }
      const sealed = await seal(pairKey, { writer: c.keys.mySide, counter }, message.value as unknown as Record<string, unknown>);
      const entry: OutboxEntry = {
        id: message.value.id,
        conversationId: id,
        kind: "message",
        counter,
        message: message.value as Message,
        to: c.them.address,
        lookupId: toBase64Url(sealed.lookupId),
        sealed: toBase64Url(sealed.envelope),
        done: 0,
        status: "waiting",
        problem: null,
        at: deps.now(),
      };
      return { book: { ...book, outbox: withEntry(book.outbox, entry) }, value: entry.id };
    } finally {
      pairKey.fill(0);
    }
  });
  if (!queued.ok) return queued;
  return deliver(deps, queued.value, onStage);
}

/**
 * Gives up an entry that did not land. One that may have landed (Shield's answer is unknown, or
 * some of its pages are on chain) is kept as given up, so its counter is never used again; one
 * that surely did not is dropped. A hello is always dropped: its keys stay, so a hello sent later
 * carries the same offer, or the same answer.
 */
export async function giveUp(deps: Deps, entryId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!deps.lock) return giveUpHeld(deps, entryId);
  const held = await deps.lock(lockName(entryId), () => giveUpHeld(deps, entryId));
  return held.held ? held.value : { ok: false, reason: "in_progress" };
}

async function giveUpHeld(deps: Deps, entryId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const done = await change(deps.session, async (book) => {
    const entry = book.outbox.entries.find((e) => e.id === entryId);
    if (!entry) return { book, value: null };
    const maybe = entry.problem === "uncertain" || entry.status === "asking" || entry.status === "sent" || entry.done > 0;
    const outbox = entry.kind === "message" && maybe ? withEntry(book.outbox, { ...entry, status: "given_up" }) : withoutEntry(book.outbox, entryId);
    return { book: { ...book, outbox }, value: null };
  });
  return done.ok ? { ok: true } : done;
}

// ---- Decline, block, unblock, read ------------------------------------------------------------

export async function moveHello(deps: Deps, id: LocalId, event: "decline" | "block" | "unblock"): Promise<{ ok: true } | { ok: false; reason: string }> {
  const done = await change(deps.session, async (book) => {
    const c = book.conversations.get(id);
    if (!c) return { refused: "no_conversation" };
    const moved = changeHello(c, event);
    if (!moved.ok) return { refused: moved.reason };
    let next = putConversation(book, moved.value, 0, deps.now());
    // Their offer goes with the hello declined; the hello itself stays dealt with, so a re-read does not bring it back.
    if (event === "decline") next = { ...next, seen: withoutHalves(next.seen, id) };
    return { book: next, value: null };
  });
  return done.ok ? { ok: true } : done;
}

export async function markRead(deps: Deps, id: LocalId): Promise<void> {
  await change(deps.session, async (book) => ({ book: markBookRead(book, id), value: null }));
}

// ---- Reading what arrived ----------------------------------------------------------------------

export type Refresh = { readonly ok: true; readonly report: ScanReport } | { readonly ok: false; readonly reason: string };

/**
 * Reads every letter record the account holds and applies them. The records are decoded once.
 * The names of strangers are looked up before the transaction (a read of the explorer can take
 * longer than a transaction may), and the answers are used inside it.
 */
export async function refresh(deps: Deps): Promise<Refresh> {
  const read = await deps.letters.records();
  if (!read.ok) return { ok: false, reason: read.reason };
  const first = await loadBook(deps.session);
  if (!first.ok) return { ok: false, reason: first.reason };
  const gathered = await gather(read.records, deps.me, { handled: new Set(first.book.seen.handled), ...(deps.remembered ? { remembered: deps.remembered } : {}) });
  const answers = new Map<string, Awaited<ReturnType<NameLookup>>>();
  for (const name of await namesToLookUp(first.book, gathered, deps.me, deps.refused)) answers.set(name, await deps.lookup(name));
  const known: NameLookup = async (name) => (answers.has(name) ? (answers.get(name) ?? null) : "unreadable");
  const done = await change(deps.session, async (book) => {
    const applied = await applyRecords(book, gathered, { me: deps.me, now: deps.now, newId: () => newLocalId(deps), lookup: known, ...(deps.refused ? { refused: deps.refused } : {}) });
    return { book: applied.book, value: applied.report, pages: applied.pages };
  });
  return done.ok ? { ok: true, report: done.value } : done;
}

export type { AccountKind, Name };
