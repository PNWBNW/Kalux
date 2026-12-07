// Reading this account's letters into its conversations.
//
// The wallet hands over every letter record the account holds, every time: letters from the
// people it talks to, its own copies of what it sent (the program gives the sender a copy of a
// short letter and of a hello, never of a page), and anything anyone else chose to send. A letter
// or a page says nothing about who sent it, and anyone can send any record to any account, so
// nothing here trusts a record for what it says it is:
//
//   1. Each record is decoded strictly (chain's `decodeLetterRecord`), once per read
//      (`gather`); one owned by another account, or one whose fields lie, is ignored. Pages are
//      grouped by lookup id and joined (chain's `joinPages`) once all are in. An incomplete
//      message waits for the next read; nothing of it is kept. Hello records are kept apart from
//      letters and pages, with the address the program wrote as their sender (`from`).
//   2. Hellos (hello_letter.ts) are read only from hello records, once per read, newest first, at
//      most MAX_HELLOS_PER_READ of them, skipping those already dealt with (seen.ts). A hello is
//      taken as from a name only when the record's `from` is the account the names program gives
//      for that name, and that account is of the kind the hello says and is not this one;
//      otherwise it is refused. The letters program sets `from` to the account that signed the
//      transaction, so nobody can make a hello whose `from` is another account's: a hello under a
//      name that is not the writer's is refused, and leaves the name's owner free to write. At most
//      MAX_NEW_NAMES names are looked up in one read.
//   3. An offer starts a conversation (or waits for this side's answer); an answer completes the
//      pair key from this side's ML-KEM seed (keys.ts), and is taken only when its "re" names the
//      offer this device holds. When the two offer at once (their hellos cross), the offer whose
//      P-256 key is the lower stands: the side that made the other one sets its own aside and
//      answers instead. Both sides see the same two keys, so both choose the same offer. The same
//      rule holds when this side's offer is not on chain yet (still in the outbox, failed or being
//      proved) as their offer arrives: if this side's key is the lower, their offer waits (it is
//      not dealt with) until this side's lands or is given up; otherwise their offer is taken, this
//      side's seed is dropped, a stale offer still waiting in the outbox is removed, and one that
//      lands later is not recorded as this side's hello (`settleOwnOffer`).
//   4. For each connected conversation, the lookup ids of the other side's next slots (core's
//      window: every gap, and eight counters ahead) are worked out from the pair key. Only a
//      record under one of those ids is opened, under that slot's key, and handed to core's
//      `receive`. A record under an expected id that will not open uses up its slot
//      (`markUnreadable`). The window moves with what arrives, so this repeats until nothing
//      more moves.
//   5. This side's own slots are looked at too (before the other side's), from the next counter
//      up. Both sides' slot keys come from the pair key, so the other side can seal a record at
//      this side's slot too. A record there is taken as this account's own only when it is
//      exactly the sealed bytes of the outbox entry for that counter, or, with no entry, when
//      its message id is the one only this side can make (keys.ts, `ownMessageId`). Anything
//      else there is left alone, and an outbox entry is never removed for it.
//
// What a stranger's record costs: no approval and no fee. Each record is decoded once while the
// page is open (`gather`, with `remembered`), a hello record not even that once its lookup id is
// dealt with; a hello is looked at once and then remembered as dealt with. A flood of letters can
// still make a read slower, and pushes a real hello to a later read.

import {
  type AccountKind,
  type Conversation,
  type LocalId,
  type Message,
  type Name,
  READ_WINDOW,
  type Receipt,
  markUnreadable,
  receive,
  receiveHello,
  recordHelloSent,
  slotsToRead,
  startWithHello,
  theirHello,
} from "@kalux/core";
import { decodeLetterRecord, joinPages, type LetterPiece } from "@kalux/chain";
import { type Slot, equalBytes, fromBase64Url, lookupId, offerTag, open, toBase64Url, toHex, utf8 } from "@kalux/crypto";
import { type Book, type PendingPage, hasRoom, pageOutOf, putConversation } from "./book";
import { type HelloLetter, decodeHelloLetter, halfKindOf } from "./hello_letter";
import { connectKeys, helloContext, myHelloKey, myOfferStands, myOfferTag, newHelloKey, ownMessage, pairKeyOf, remakeAnswer, takeAnswer, withoutKemSeed } from "./keys";
import { withoutEntry } from "./outbox";
import { recordOwnSent } from "./own_sent";
import { handledKey, offerOf, withHandled, withOffer, withoutHalves } from "./seen";

/** This account, as the messages know it. */
export type Me = { readonly address: string; readonly name: Name; readonly kind: AccountKind };

export type NameOwner = { readonly address: string; readonly kind: AccountKind };

/** A registered name's owner and kind, from the names program: null when nobody holds it, "unreadable" when it could not be read. */
export type NameLookup = (name: Name) => Promise<NameOwner | null | "unreadable">;

export type ScanDeps = {
  readonly me: Me;
  readonly now: () => number;
  readonly newId: () => LocalId;
  readonly lookup: NameLookup;
  /** Names nobody held when looked up, so they are not read again. Kept by the caller for as long as it likes. */
  readonly refused?: Set<string>;
  /** The most names of strangers looked up in one read. */
  readonly maxNewNames?: number;
};

export type ScanReport = {
  /** Messages from the other side kept. */
  added: number;
  /** Messages kept that crossed this side's own step. */
  conflicts: number;
  /** Hellos taken: offers from strangers, answers to this side's offers, and offers that crossed this side's. */
  hellos: number;
  /** This account's own messages and hellos read back from its copies. */
  recovered: number;
  /** Slots used up by a record that would not open, or a message the rules refused. */
  dropped: number;
  /** Records that were not for this account, did not decode, or were hellos refused. */
  ignored: number;
  /** Of those ignored, hellos under a name whose registered account did not sign them. */
  wrongSender: number;
  /** Paged messages still missing a page. */
  incomplete: number;
  /** Hellos left for a later read: names not looked up this time (counted once each), and hellos over one read's limit. */
  deferred: number;
  /** Pages of 200 older messages given up because the vault had no room (book.ts). */
  pagesSplit: number;
};

export const MAX_NEW_NAMES = 8;
/** The most hellos not yet dealt with that one read looks at. */
export const MAX_HELLOS_PER_READ = 256;
const MAX_ROUNDS = 10_000;
/** Records decoded between two turns of the event loop, so a long read does not freeze the page. */
const DECODES_PER_TURN = 200;
const HELLOS_PER_TURN = 32;
const OPEN_BRACE = 0x7b;

/** Lets the page's other work run. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

type Candidate = { readonly bytes: Uint8Array; readonly letter: boolean };

/** A hello record's bytes and the account the program wrote as its signer. */
export type SignedCandidate = { readonly bytes: Uint8Array; readonly from: string };

/**
 * The account's records, decoded once: letters and joined pages by lookup id (hex), and hello
 * records apart, by lookup id, in the order the wallet gave them.
 */
export type Gathered = {
  readonly byId: ReadonlyMap<string, readonly Candidate[]>;
  readonly hellos: ReadonlyMap<string, readonly SignedCandidate[]>;
  readonly ignored: number;
  readonly incomplete: number;
};

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The most records whose decoding is remembered in one page's life. */
export const MAX_REMEMBERED = 20_000;

const recordKey = async (text: string): Promise<string> => toHex(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", utf8(text))));

/**
 * A hello record already decoded, by its lookup id only (its bytes are not kept): while the id
 * waits to be dealt with the record is decoded again; once the id is dealt with, it is not.
 */
export type HelloMark = { readonly kind: "hello_mark"; readonly lid: string };

/** A hello record whose lookup id was dealt with when it was read: skipped for as long as the page is open. */
const DEALT = "dealt";

/**
 * What a record decoded to: a whole letter of this account's, null for one of no use, a hello
 * record's mark, or DEALT for a hello record dealt with. Pages are not kept.
 */
export type Remembered = Map<string, LetterPiece | null | HelloMark | typeof DEALT>;

export type GatherOptions = {
  /** Lookup ids of hellos already dealt with (seen.ts): such hello records are left out. */
  readonly handled?: ReadonlySet<string>;
  /**
   * Records already decoded, by the SHA-256 of their text: not decoded again. The wallet hands
   * over every record on every read, and decoding one costs far more than hashing it. Kept by the
   * caller in memory for as long as it likes (at most MAX_REMEMBERED); filled here.
   */
  readonly remembered?: Remembered;
};

/** Decodes every record once: whole letters, hellos, and paged messages once joined. Never throws on what a record holds. */
export async function gather(records: readonly unknown[], me: Pick<Me, "address">, options: GatherOptions = {}): Promise<Gathered> {
  const byId = new Map<string, Candidate[]>();
  const hellos = new Map<string, SignedCandidate[]>();
  const { handled, remembered } = options;
  let ignored = 0;
  let incomplete = 0;
  const add = (id: string, c: Candidate) => {
    const list = byId.get(id) ?? [];
    if (!list.some((x) => x.letter === c.letter && sameBytes(x.bytes, c.bytes))) list.push(c);
    byId.set(id, list);
  };
  const pages = new Map<string, LetterPiece[]>();
  for (let i = 0; i < records.length; i++) {
    if (i > 0 && i % DECODES_PER_TURN === 0) await breathe();
    const raw = records[i];
    const key = remembered && typeof raw === "string" ? await recordKey(raw) : null;
    const known = key === null ? undefined : remembered?.get(key);
    if (known === DEALT) continue;
    if (known !== undefined && known !== null && known.kind === "hello_mark" && handled?.has(handledKey(known.lid))) {
      // Dealt with since it was decoded: never decoded again while the page is open, even once
      // its id is forgotten from the dealt-with list (seen.ts keeps the last MAX_HANDLED).
      if (key !== null) remembered?.set(key, DEALT);
      continue;
    }
    let piece: LetterPiece | null | undefined = known === undefined || (known !== null && known.kind === "hello_mark") ? undefined : known;
    if (piece === undefined) {
      const decoded = decodeLetterRecord(raw);
      piece = decoded.ok && decoded.value.owner === me.address ? decoded.value : null;
      if (key !== null && remembered && (known !== undefined || remembered.size < MAX_REMEMBERED)) {
        if (piece === null || piece.kind === "letter") remembered.set(key, piece);
        else if (piece.kind === "signed_hello") remembered.set(key, { kind: "hello_mark", lid: toHex(piece.lookupId) });
      }
    }
    // A letter shaped like a hello is not one: a hello comes only in a hello record, which names its signer.
    if (piece === null || (piece.kind === "letter" && piece.bytes[0] === OPEN_BRACE)) {
      ignored++;
      continue;
    }
    const id = toHex(piece.lookupId);
    if (piece.kind === "letter") add(id, { bytes: piece.bytes, letter: true });
    else if (piece.kind === "signed_hello") {
      if (handled?.has(handledKey(id))) {
        if (key !== null && remembered?.has(key)) remembered.set(key, DEALT);
        continue;
      }
      const list = hellos.get(id) ?? [];
      const { bytes, from } = piece;
      if (!list.some((x) => x.from === from && sameBytes(x.bytes, bytes))) list.push({ bytes, from });
      hellos.set(id, list);
    } else pages.set(id, [...(pages.get(id) ?? []), piece]);
  }
  for (const [id, pieces] of pages) {
    const joined = joinPages(pieces);
    if (joined.ok) add(id, { bytes: joined.value, letter: false });
    else if (joined.reason === "missing_page") incomplete++;
    else ignored++;
  }
  return { byId, hellos, ignored, incomplete };
}

type ReadHello = { readonly lid: string; readonly letter: HelloLetter; readonly from: string };

/**
 * The hellos to look at in this read: not yet dealt with, newest first, at most
 * MAX_HELLOS_PER_READ. Hello records that are not hellos are returned as `junk`, to be remembered
 * as dealt with.
 */
async function readHellos(gathered: Gathered, handled: ReadonlySet<string>): Promise<{ hellos: ReadHello[]; junk: string[]; over: number }> {
  const hellos: ReadHello[] = [];
  const junk: string[] = [];
  let looked = 0;
  let over = 0;
  for (const lid of [...gathered.hellos.keys()].reverse()) {
    if (handled.has(handledKey(lid))) continue;
    if (looked >= MAX_HELLOS_PER_READ) {
      over++;
      continue;
    }
    looked++;
    if (looked % HELLOS_PER_TURN === 0) await breathe();
    let found = false;
    for (const c of gathered.hellos.get(lid) ?? []) {
      const letter = decodeHelloLetter(c.bytes);
      if (letter) {
        hellos.push({ lid, letter, from: c.from });
        found = true;
        break;
      }
    }
    if (!found) junk.push(lid);
  }
  return { hellos, junk, over };
}

const isMine = (h: ReadHello, me: Me): boolean => h.from === me.address;

const conversationNamed = (book: Book, name: Name): Conversation | undefined => [...book.conversations.values()].find((x) => x.them.name === name);

/**
 * Whether a conversation's stored address is trusted for a hello without asking the names program
 * again: only once the two are connected (or it is blocked, which swallows hellos). Before that a
 * name can have changed hands (released, and after its hold registered by another account), so the
 * name is looked up as a stranger's is, and its owner must be the stored address too.
 */
const addressSettled = (c: Conversation): boolean => c.them.address !== null && (c.hello.status === "connected" || c.hello.status === "blocked");

/** Whether a hello needs its name looked up on the names program before anything is kept. */
function needsLookup(book: Book, h: ReadHello, me: Me): boolean {
  const { letter } = h;
  if (isMine(h, me) || letter.hello.body.name === me.name || letter.to !== me.name) return false;
  const known = conversationNamed(book, letter.hello.body.name);
  return !(known && addressSettled(known));
}

/**
 * The names a read will need looked up, so they can be read from the explorer before the vault
 * transaction (a read can take longer than a transaction may). At most `max`, newest first.
 */
export async function namesToLookUp(book: Book, gathered: Gathered, me: Me, refused: ReadonlySet<string> = new Set(), max = MAX_NEW_NAMES): Promise<Name[]> {
  const { hellos } = await readHellos(gathered, new Set(book.seen.handled));
  const names: Name[] = [];
  for (const h of hellos) {
    const name = h.letter.hello.body.name;
    if (names.length >= max) break;
    if (!needsLookup(book, h, me) || refused.has(name) || names.includes(name)) continue;
    names.push(name);
  }
  return names;
}

export type Applied = { readonly book: Book; readonly pages: readonly PendingPage[]; readonly report: ScanReport };

export const emptyReport = (): ScanReport => ({ added: 0, conflicts: 0, hellos: 0, recovered: 0, dropped: 0, ignored: 0, wrongSender: 0, incomplete: 0, deferred: 0, pagesSplit: 0 });

/** The conversation started again from its first state with only `theirs`: their offer stands, and this side will answer it. */
function rebuildOnTheirs(c: Conversation, theirs: Message<"hello">, from: string, now: number): Conversation | null {
  if (c.them.name === null || c.messages.some((m) => m.message.kind !== "hello")) return null;
  const start = startWithHello(c.id, { name: c.them.name, address: from });
  if (!start.ok) return null;
  const r = receiveHello(start.value, theirs, from, now);
  return r.outcome.kind === "added" ? r.conversation : null;
}

/** The conversation started again from its first state with only this side's offer, sent: it stands, and the other side answers it. */
function rebuildOnMine(c: Conversation, mine: Message<"hello">, now: number): Conversation | null {
  if (c.them.name === null || c.them.address === null || c.messages.some((m) => m.message.kind !== "hello")) return null;
  const start = startWithHello(c.id, { name: c.them.name, address: c.them.address });
  if (!start.ok) return null;
  const sent = recordHelloSent(start.value, mine, now);
  return sent.ok ? sent.value : null;
}

/**
 * This side's offer `mine` is on chain (it landed, or its copy was read back) while their offer
 * waits for this side's answer: the two crossed. When this side's P-256 key is the lower, its offer
 * stands: the conversation is rebuilt on it, their offer is dropped, and the seed is kept for their
 * answer. Otherwise their offer stands: the conversation stays as it is, this side's seed is dropped,
 * and `mine` is never recorded as this side's hello. Any other state: the book as it is.
 */
export function settleOwnOffer(book: Book, c: Conversation, mine: Message<"hello">, now: number): Book {
  if (c.hello.status !== "requested" || c.hello.by !== "them") return book;
  const theirs = theirHello(c);
  const stands = theirs ? myOfferStands(book.keys, c.id, theirs.body.publicKey) : null;
  if (stands === true) {
    const rebuilt = rebuildOnMine(c, mine, now);
    if (rebuilt) return putConversation({ ...book, seen: withoutHalves(book.seen, c.id) }, rebuilt, 0, now);
  }
  return { ...book, keys: withoutKemSeed(book.keys, c.id) };
}

/** This side's hello of a conversation still in the outbox (not on chain yet), and the half it carries. */
function pendingHello(book: Book, id: LocalId) {
  const entry = book.outbox.entries.find((e) => e.conversationId === id && e.kind === "hello");
  return entry ? { entry, half: halfKindOf(entry.sealed) } : null;
}

/** Applies every record to the book. Never throws on what a record holds. */
export async function applyRecords(start: Book, gathered: Gathered, deps: ScanDeps): Promise<Applied> {
  const report = emptyReport();
  report.ignored += gathered.ignored;
  report.incomplete += gathered.incomplete;
  const { me } = deps;
  const now = deps.now();
  const pages: PendingPage[] = [];
  const refused = deps.refused ?? new Set<string>();
  const maxNew = deps.maxNewNames ?? MAX_NEW_NAMES;
  const deferredNames = new Set<string>();
  const handledNow: string[] = [];
  let book = start;
  let looked = 0;
  const markHandled = (lid: string): void => {
    handledNow.push(lid);
  };
  const ignore = (lid: string): void => {
    markHandled(lid);
    report.ignored++;
  };

  /** Keeps a receipt's conversation, splitting off a page first when it is full. */
  function take(c: Conversation, run: (c: Conversation) => Receipt): Receipt {
    let receipt = run(c);
    if (receipt.outcome.kind === "needs_page_out") {
      const split = pageOutOf(book, c, now);
      if (split) {
        book = split.book;
        pages.push(split.page);
        receipt = run(book.conversations.get(c.id) as Conversation);
      }
    }
    return receipt;
  }

  async function connectIfReady(id: LocalId): Promise<void> {
    const c = book.conversations.get(id);
    if (!c || c.keys || c.hello.status !== "connected") return;
    const made = await connectKeys(book.keys, c);
    if (made.ok) book = putConversation({ ...book, keys: made.keys, seen: withoutHalves(book.seen, id) }, made.conversation, 0, now);
  }

  /** Their hello for conversation `c`; `from`, the record's signer, is the name's registered owner. */
  async function takeHello(c: Conversation, lid: string, letter: HelloLetter, from: string): Promise<void> {
    const hello = letter.hello;
    if (c.link !== "hello" || c.hello.status === "blocked" || c.hello.status === "connected") {
      // An application's conversation, a blocked one (it swallows hellos), or one already connected:
      // a fresh key in a connected conversation is refused (core's hello.ts).
      return markHandled(lid);
    }
    if (letter.half.kind === "answer") {
      if (c.hello.status !== "requested" || c.hello.by !== "me" || c.them.name === null) return ignore(lid);
      // An answer to the offer this device holds, made again from its seed; an answer to another
      // offer (another device of this account made one) would complete to a key nobody else holds.
      const mine = myOfferTag(book.keys, c.id);
      if (!mine || !equalBytes(mine, letter.half.re)) return ignore(lid);
      // An answer to this side's offer: the pair key from this side's ML-KEM seed.
      const keys = await takeAnswer(book.keys, c.id, letter.half.bytes, helloContext(me.name, c.them.name));
      if (!keys) return ignore(lid);
      const receipt = take(c, (x) => receiveHello(x, hello, from, now));
      const kind = receipt.outcome.kind;
      if (kind === "needs_page_out" || kind === "bad_time") return;
      if (kind !== "added") return ignore(lid);
      markHandled(lid);
      book = putConversation({ ...book, keys }, receipt.conversation, 1, now);
      await connectIfReady(c.id);
      report.hellos++;
      return;
    }
    const offer = toBase64Url(letter.half.bytes);
    if (c.hello.status === "requested" && c.hello.by === "me") {
      // The two hellos crossed: both are offers. The one whose P-256 key is the lower stands.
      markHandled(lid);
      if (myOfferStands(book.keys, c.id, hello.body.publicKey) !== false) return;
      const rebuilt = rebuildOnTheirs(c, hello, from, now);
      if (!rebuilt) return;
      book = putConversation({ ...book, keys: withoutKemSeed(book.keys, c.id), seen: withOffer(book.seen, c.id, offer) }, rebuilt, 1, now);
      report.hellos++;
      return;
    }
    const pending = c.hello.status === "stranger" ? pendingHello(book, c.id) : null;
    if (pending?.half === "offer") {
      // This side's offer is not on chain yet: the same rule as two offers that crossed.
      if (myOfferStands(book.keys, c.id, hello.body.publicKey) !== false) {
        // This side's offer stands: theirs waits, not dealt with, until this side's lands (then it
        // is the crossing above) or is given up (then theirs is taken as any stranger's).
        report.deferred++;
        return;
      }
    }
    // Strangers, or their offer already waits for this side's answer.
    const receipt = take(c, (x) => receiveHello(x, hello, from, now));
    const outcome = receipt.outcome;
    if (outcome.kind === "added") {
      markHandled(lid);
      let next: Book = { ...book, seen: withOffer(book.seen, c.id, offer) };
      if (myHelloKey(next.keys, c.id) === null) {
        // This side's key pair for the conversation is made now, not when it answers: a
        // saved-account file saved from here on holds it and their offer, so another device can
        // make the same answer and pair key again (keys.ts).
        next = { ...next, keys: (await newHelloKey(next.keys, c.id)).keys };
      }
      if (pending?.half === "offer") {
        // Their offer stands over this side's unsent one: the seed goes, and so does the offer
        // unless Shield is being asked for it now (if that lands, it is not recorded: settleOwnOffer).
        next = { ...next, keys: withoutKemSeed(next.keys, c.id) };
        if (pending.entry.status !== "asking") next = { ...next, outbox: withoutEntry(next.outbox, pending.entry.id) };
      }
      book = putConversation(next, receipt.conversation, 1, now);
      report.hellos++;
    } else if (outcome.kind !== "needs_page_out" && outcome.kind !== "bad_time") {
      // A second offer with another key while the first waits: the first is the one answered.
      markHandled(lid);
      if (outcome.kind === "dropped") report.ignored++;
    }
  }

  /** This account's own copy of a hello it sent: recorded when this device had not. */
  async function takeOwn(lid: string, letter: HelloLetter): Promise<void> {
    markHandled(lid);
    const hello = letter.hello;
    if (hello.body.name !== me.name || letter.to === me.name) {
      report.ignored++;
      return;
    }
    const c = conversationNamed(book, letter.to);
    if (!c || c.them.name === null || myHelloKey(book.keys, c.id) !== hello.body.publicKey) return;
    const s = c.hello.status;
    const theirsWaits = s === "requested" && c.hello.by === "them";
    const waiting = book.outbox.entries.find((e) => e.conversationId === c.id && e.kind === "hello" && halfKindOf(e.sealed) === letter.half.kind);
    if (letter.half.kind === "offer" && theirsWaits) {
      // This side's offer, sent from another device, crossed their offer this device took.
      book = settleOwnOffer(book, c, hello, now);
      if (waiting) book = { ...book, outbox: withoutEntry(book.outbox, waiting.id) };
      report.recovered++;
      return;
    }
    let keys = book.keys;
    if (letter.half.kind === "answer") {
      if (!theirsWaits) return;
      // The answer names the offer it answers; it must be the one this device holds.
      const offer = offerOf(book.seen, c.id);
      if (!offer || !equalBytes(offerTag(offer), letter.half.re)) return;
      if (keys.pairs[c.id] === undefined) {
        // Answered on another device: the same key pair and offer make the same answer (keys.ts),
        // so the pair key is made again here, and kept only when the answer is the one on chain.
        const remade = await remakeAnswer(keys, c.id, offer, helloContext(c.them.name, me.name), letter.half.bytes);
        if (remade) keys = remade;
      }
    } else if (s !== "stranger") return;
    const sent = recordHelloSent(c, hello, now);
    if (!sent.ok) return;
    book = putConversation({ ...book, keys }, sent.value, 0, now);
    if (waiting) book = { ...book, outbox: withoutEntry(book.outbox, waiting.id) };
    // An answer read back connects only when this device holds the pair key (keys.ts).
    await connectIfReady(c.id);
    report.recovered++;
  }

  // ---- Hellos -------------------------------------------------------------------------------
  const read = await readHellos(gathered, new Set(start.seen.handled));
  for (const lid of read.junk) markHandled(lid);
  report.ignored += read.junk.length;
  report.deferred += read.over;
  // This account's own offers first, then the other side's hellos, then this account's own
  // answers: an answer of this side's is to an offer that must be in place first.
  const ownOffers = read.hellos.filter((h) => isMine(h, me) && h.letter.half.kind === "offer");
  const ownAnswers = read.hellos.filter((h) => isMine(h, me) && h.letter.half.kind === "answer");
  for (const { lid, letter } of ownOffers) await takeOwn(lid, letter);
  for (const h of read.hellos) {
    if (isMine(h, me)) continue;
    const { lid, letter, from } = h;
    const hello = letter.hello;
    if (letter.to !== me.name || hello.body.name === me.name) {
      ignore(lid);
      continue;
    }
    const name = hello.body.name;
    const known = conversationNamed(book, name);
    if (known && addressSettled(known)) {
      if (from !== known.them.address) {
        // Signed by an account that does not hold the name: refused. The owner's own hello is still read.
        ignore(lid);
        report.wrongSender++;
        continue;
      }
      await takeHello(known, lid, letter, from);
      continue;
    }
    if (refused.has(name)) {
      ignore(lid);
      continue;
    }
    if (looked >= maxNew && !deferredNames.has(name)) {
      deferredNames.add(name);
      continue;
    }
    if (deferredNames.has(name)) continue;
    looked++;
    const owner = await deps.lookup(name);
    if (owner === "unreadable") {
      deferredNames.add(name);
      continue;
    }
    if (!owner || owner.address === me.address) {
      // Nobody holds the name, or it is this account's own: no hello under it is ever kept.
      refused.add(name);
      ignore(lid);
      continue;
    }
    if (owner.address !== from) {
      ignore(lid);
      report.wrongSender++;
      continue;
    }
    if (owner.kind !== hello.body.accountKind) {
      ignore(lid);
      continue;
    }
    if (known && known.them.address !== null && known.them.address !== owner.address) {
      // The name now belongs to another account than the one this conversation is with.
      ignore(lid);
      report.wrongSender++;
      continue;
    }
    let c: Conversation;
    if (known) c = { ...known, them: { name: known.them.name, address: owner.address } };
    else {
      if (!hasRoom(book)) {
        deferredNames.add(name);
        continue;
      }
      const made = startWithHello(deps.newId(), { name, address: owner.address });
      if (!made.ok) continue;
      c = made.value;
    }
    await takeHello(c, lid, letter, owner.address);
  }
  report.deferred += deferredNames.size;
  for (const { lid, letter } of ownAnswers) await takeOwn(lid, letter);

  // ---- Slots --------------------------------------------------------------------------------
  for (let round = 0, progress = true; progress && round < MAX_ROUNDS; round++) {
    progress = false;

    for (const id of [...book.conversations.keys()]) {
      const first = book.conversations.get(id) as Conversation;
      if (!first.keys || first.hello.status !== "connected") continue;
      const pairKey = pairKeyOf(book.keys, first);
      if (!pairKey) continue;
      try {
        // This side's own slots first, from the next counter up: copies of short letters sent from
        // elsewhere. Read before the other side's, so what this side wrote is in place when theirs is weighed.
        const mySide = first.keys.mySide;
        for (let counter = first.nextOut; counter < first.nextOut + READ_WINDOW; counter++) {
          const found = gathered.byId.get(toHex(lookupId(pairKey, { writer: mySide, counter })));
          if (!found) continue;
          const slot: Slot = { writer: mySide, counter };
          const entry = book.outbox.entries.find((e) => e.conversationId === id && e.kind === "message" && e.counter === counter);
          let message: Message | null = null;
          if (entry) {
            // Only the bytes this device sealed: the entry's own message, never what a record opens to.
            const sealed = fromBase64Url(entry.sealed);
            if (sealed && found.some((cand) => cand.letter && sameBytes(cand.bytes, sealed))) message = entry.message;
          } else {
            for (const cand of found) {
              if (!cand.letter) continue;
              const o = await open(pairKey, slot, cand.bytes);
              if (!o.ok) continue;
              message = await ownMessage(book.keys, id, counter, o.value);
              if (message) break;
            }
          }
          if (!message) continue;
          const sent = recordOwnSent(book.conversations.get(id) as Conversation, message, counter, now);
          if (!sent.ok) break;
          book = putConversation(book, sent.value, 0, now);
          if (entry) book = { ...book, outbox: withoutEntry(book.outbox, entry.id) };
          report.recovered++;
          progress = true;
        }
        // The other side's slots.
        for (const slot of slotsToRead(book.conversations.get(id) as Conversation)) {
          const found = gathered.byId.get(toHex(lookupId(pairKey, slot)));
          if (!found) continue;
          let opened: Record<string, unknown> | null = null;
          for (const cand of found) {
            const o = await open(pairKey, slot, cand.bytes);
            if (o.ok) {
              opened = o.value;
              break;
            }
          }
          const current = book.conversations.get(id) as Conversation;
          const receipt = take(current, (c) => (opened ? receive(c, slot.counter, opened, now) : markUnreadable(c, slot.counter)));
          const kind = receipt.outcome.kind;
          if (kind === "added" || kind === "conflict") {
            book = putConversation(book, receipt.conversation, 1, now);
            if (kind === "added") report.added++;
            else report.conflicts++;
            progress = true;
          } else if (kind === "dropped") {
            book = putConversation(book, receipt.conversation, 0, now);
            report.dropped++;
            progress = true;
          }
        }
      } finally {
        pairKey.fill(0);
      }
    }
  }

  book = { ...book, seen: withHandled(book.seen, handledNow) };
  return { book, pages, report };
}
