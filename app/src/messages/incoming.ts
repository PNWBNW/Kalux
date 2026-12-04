// Reading this account's letters into its conversations.
//
// The wallet hands over every letter record the account holds, every time: letters from the
// people it talks to, its own copies of what it sent (the program gives the sender a copy of a
// short letter, never of a page), and anything anyone else chose to send. A record says nothing
// about who sent it, and anyone can send any record to any account, so nothing here trusts a
// record for what it says it is:
//
//   1. Each record is decoded strictly (chain's `decodeLetterRecord`), once per read
//      (`gather`); one owned by another account, or one whose fields lie, is ignored. Pages are
//      grouped by lookup id and joined (chain's `joinPages`) once all are in. An incomplete
//      message waits for the next read; nothing of it is kept.
//   2. Hello letters (whole letters whose bytes start with "{", which no envelope does) are read
//      once per read, newest first, at most MAX_HELLOS_PER_READ of them, skipping those already
//      dealt with (seen.ts). A hello from a name this account has no conversation with is checked
//      against the names program before anything is kept: the name must be registered, to an
//      account of the kind the hello says, and not to this account. At most MAX_NEW_NAMES names
//      are looked up in one read. No hello owns a name until it is confirmed: other hellos under
//      the same name are kept beside it, and an answer names them all (seen.ts says how a
//      conversation is confirmed, hello_letter.ts what the answer tag is).
//   3. For a conversation this side answered or started that still has other hellos under its
//      name, the first slots of each of those hellos' pair keys are looked at. A message there
//      can only come from whoever holds that hello's private key and read this side's answer, so
//      the conversation is rebuilt on that hello.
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
// What a stranger's record costs: no approval and no fee. Each record is decoded once per read,
// and a hello letter is looked at once and then remembered as dealt with. A flood of letters can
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
  recordSent,
  slotsToRead,
  startWithHello,
  theirHello,
} from "@kalux/core";
import { decodeLetterRecord, joinPages, type LetterPiece } from "@kalux/chain";
import { type Slot, fromBase64Url, lookupId, open, otherSide, toHex, utf8 } from "@kalux/crypto";
import { type Book, type PendingPage, hasRoom, pageOutOf, putConversation } from "./book";
import { type HelloLetter, answerTag, decodeHelloLetter } from "./hello_letter";
import { connectKeys, myHelloKey, ownMessage, pairKeyOf, trialPair } from "./keys";
import { withoutEntry } from "./outbox";
import { MAX_OTHERS, type OtherHello, handledKey, isConfirmed, seenOf, withHandled, withSeen } from "./seen";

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
  /** Hellos taken, from strangers and from people this account wrote to, and other hellos under a name kept beside the first. */
  hellos: number;
  /** This account's own messages and hellos read back from its copies. */
  recovered: number;
  /** Slots used up by a record that would not open, or a message the rules refused. */
  dropped: number;
  /** Records that were not for this account, did not decode, or were hellos refused. */
  ignored: number;
  /** Paged messages still missing a page. */
  incomplete: number;
  /** Hellos left for a later read: names not looked up this time (counted once each), and hello letters over one read's limit. */
  deferred: number;
  /** Pages of 200 older messages given up because the vault had no room (book.ts). */
  pagesSplit: number;
};

export const MAX_NEW_NAMES = 8;
/** The most hello letters not yet dealt with that one read looks at. */
export const MAX_HELLOS_PER_READ = 256;
const MAX_ROUNDS = 10_000;
/** Records decoded between two turns of the event loop, so a long read does not freeze the page. */
const DECODES_PER_TURN = 200;
const HELLOS_PER_TURN = 32;
const OPEN_BRACE = 0x7b;

/** Lets the page's other work run. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

type Candidate = { readonly bytes: Uint8Array; readonly letter: boolean };

/** The account's records, decoded once: candidates by lookup id (hex), in the order the wallet gave them. */
export type Gathered = { readonly byId: ReadonlyMap<string, readonly Candidate[]>; readonly ignored: number; readonly incomplete: number };

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The most records whose decoding is remembered in one page's life. */
export const MAX_REMEMBERED = 20_000;

const recordKey = async (text: string): Promise<string> => toHex(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", utf8(text))));

/** What a record decoded to: a whole letter of this account's, or null for one of no use. Pages are not kept. */
export type Remembered = Map<string, LetterPiece | null>;

export type GatherOptions = {
  /** Lookup ids of hello letters already dealt with (seen.ts): such letters are left out. */
  readonly handled?: ReadonlySet<string>;
  /**
   * Records already decoded, by the SHA-256 of their text: not decoded again. The wallet hands
   * over every record on every read, and decoding one costs far more than hashing it. Kept by the
   * caller in memory for as long as it likes (at most MAX_REMEMBERED); filled here.
   */
  readonly remembered?: Remembered;
};

/** Decodes every record once: whole letters, and paged messages once joined. Never throws on what a record holds. */
export async function gather(records: readonly unknown[], me: Pick<Me, "address">, options: GatherOptions = {}): Promise<Gathered> {
  const byId = new Map<string, Candidate[]>();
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
    let piece: LetterPiece | null | undefined = key === null ? undefined : remembered?.get(key);
    if (piece === undefined) {
      const decoded = decodeLetterRecord(raw);
      piece = decoded.ok && decoded.value.owner === me.address ? decoded.value : null;
      if (key !== null && remembered && remembered.size < MAX_REMEMBERED && (piece === null || piece.kind === "letter")) remembered.set(key, piece);
    }
    if (piece === null) {
      ignored++;
      continue;
    }
    const id = toHex(piece.lookupId);
    if (piece.kind === "letter") {
      if (!(piece.bytes[0] === OPEN_BRACE && handled?.has(handledKey(id)))) add(id, { bytes: piece.bytes, letter: true });
    } else pages.set(id, [...(pages.get(id) ?? []), piece]);
  }
  for (const [id, pieces] of pages) {
    const joined = joinPages(pieces);
    if (joined.ok) add(id, { bytes: joined.value, letter: false });
    else if (joined.reason === "missing_page") incomplete++;
    else ignored++;
  }
  return { byId, ignored, incomplete };
}

type ReadHello = { readonly lid: string; readonly letter: HelloLetter };

/**
 * The hello letters to look at in this read: not yet dealt with, newest first, at most
 * MAX_HELLOS_PER_READ, this account's own copies first. Letters that are not hellos are returned
 * as `junk`, to be remembered as dealt with.
 */
async function readHellos(gathered: Gathered, handled: ReadonlySet<string>, me: Me): Promise<{ hellos: ReadHello[]; junk: string[]; over: number }> {
  const hellos: ReadHello[] = [];
  const junk: string[] = [];
  let looked = 0;
  let over = 0;
  const ids = [...gathered.byId.keys()].reverse();
  for (const lid of ids) {
    const shaped = (gathered.byId.get(lid) ?? []).filter((c) => c.letter && c.bytes[0] === OPEN_BRACE);
    if (shaped.length === 0 || handled.has(handledKey(lid))) continue;
    if (looked >= MAX_HELLOS_PER_READ) {
      over++;
      continue;
    }
    looked++;
    if (looked % HELLOS_PER_TURN === 0) await breathe();
    let found = false;
    for (const c of shaped) {
      const letter = decodeHelloLetter(c.bytes);
      if (letter) {
        hellos.push({ lid, letter });
        found = true;
        break;
      }
    }
    if (!found) junk.push(lid);
  }
  const mine = (h: ReadHello) => h.letter.hello.body.name === me.name;
  return { hellos: [...hellos.filter(mine), ...hellos.filter((h) => !mine(h))], junk, over };
}

const conversationNamed = (book: Book, name: Name): Conversation | undefined => [...book.conversations.values()].find((x) => x.them.name === name);

/** Whether a hello needs its name looked up on the names program before anything is kept. */
function needsLookup(book: Book, letter: HelloLetter, me: Me): boolean {
  if (letter.hello.body.name === me.name || letter.to !== me.name) return false;
  const known = conversationNamed(book, letter.hello.body.name);
  return !(known && known.them.address !== null);
}

/**
 * The names a read will need looked up, so they can be read from the explorer before the vault
 * transaction (a read can take longer than a transaction may). At most `max`, newest first.
 */
export async function namesToLookUp(book: Book, gathered: Gathered, me: Me, refused: ReadonlySet<string> = new Set(), max = MAX_NEW_NAMES): Promise<Name[]> {
  const { hellos } = await readHellos(gathered, new Set(book.seen.handled), me);
  const names: Name[] = [];
  for (const { letter } of hellos) {
    const name = letter.hello.body.name;
    if (names.length >= max) break;
    if (!needsLookup(book, letter, me) || refused.has(name) || names.includes(name)) continue;
    names.push(name);
  }
  return names;
}

export type Applied = { readonly book: Book; readonly pages: readonly PendingPage[]; readonly report: ScanReport };

export const emptyReport = (): ScanReport => ({ added: 0, conflicts: 0, hellos: 0, recovered: 0, dropped: 0, ignored: 0, incomplete: 0, deferred: 0, pagesSplit: 0 });

/** This side's own hello in a conversation, as kept. */
const myStoredHello = (c: Conversation) => [...c.messages].reverse().find((m) => m.mine && m.message.kind === "hello");

/**
 * The conversation started again from its first state with this side's hello and `theirs`, in
 * the order given: what it would be had `theirs` been the only hello under the name. Null when
 * the conversation holds anything but hellos (it cannot then be unconfirmed) or the steps refuse.
 */
function rebuild(c: Conversation, theirs: Message<"hello">, from: string, now: number, mineFirst: boolean): Conversation | null {
  const mine = myStoredHello(c);
  if (!mine || c.them.name === null || c.messages.some((m) => m.message.kind !== "hello")) return null;
  const start = startWithHello(c.id, { name: c.them.name, address: from });
  if (!start.ok) return null;
  let x = start.value;
  const sendMine = () => {
    const sent = recordHelloSent(x, mine.message, mine.at);
    if (!sent.ok) return false;
    x = sent.value;
    return true;
  };
  const takeTheirs = () => {
    const r = receiveHello(x, theirs, from, now);
    if (r.outcome.kind !== "added") return false;
    x = r.conversation;
    return true;
  };
  const done = mineFirst ? sendMine() && takeTheirs() : takeTheirs() && sendMine();
  return done ? x : null;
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
    if (made.ok) book = putConversation({ ...book, keys: made.keys }, made.conversation, 0, now);
  }

  /** Marks a conversation confirmed; the other hellos under its name are put aside for good. */
  function confirm(id: LocalId): void {
    const s = seenOf(book.seen, id);
    if (s.confirmed && s.others.length === 0) return;
    for (const o of s.others) markHandled(o.lid);
    book = { ...book, seen: withSeen(book.seen, id, { confirmed: true, others: [] }) };
  }

  /** Puts a conversation rebuilt on another hello in place, with its new pair key, confirmed. */
  async function replaceWith(rebuilt: Conversation): Promise<void> {
    book = putConversation(book, rebuilt, 1, now);
    await connectIfReady(rebuilt.id);
    confirm(rebuilt.id);
  }

  /** Keeps a hello beside the one core holds, while the name is not confirmed. */
  function keepOther(c: Conversation, lid: string, hello: Message<"hello">): void {
    markHandled(lid);
    const s = seenOf(book.seen, c.id);
    const held = theirHello(c);
    const same = (h: Message<"hello">) => h.id === hello.id || h.body.publicKey === hello.body.publicKey;
    if ((held && same(held)) || s.others.some((o) => same(o.hello))) return;
    const others: OtherHello[] = [...s.others, { lid, hello, answered: false }];
    book = { ...book, seen: withSeen(book.seen, c.id, { confirmed: s.confirmed, others: others.slice(Math.max(0, others.length - MAX_OTHERS)) }) };
    book = putConversation(book, c, 1, now);
    report.hellos++;
  }

  /** Their hello for conversation `c`, from the name's registered owner `from`. */
  async function takeHello(c: Conversation, lid: string, letter: HelloLetter, from: string): Promise<void> {
    const hello = letter.hello;
    if (c.link !== "hello" || c.hello.status === "blocked" || (c.hello.status === "connected" && isConfirmed(c, book.seen))) {
      // An application's conversation, a blocked one (it swallows hellos), or one already confirmed.
      markHandled(lid);
      return;
    }
    const myKey = myHelloKey(book.keys, c.id);
    const tag = myKey ? await answerTag(myKey) : null;
    const answersMine = tag !== null && letter.re.includes(tag);
    if (c.hello.status === "requested" && c.hello.by === "me") {
      if (!answersMine) return keepOther(c, lid, hello);
      markHandled(lid);
      const receipt = take(c, (x) => receiveHello(x, hello, from, now));
      if (receipt.outcome.kind !== "added") return;
      book = putConversation(book, receipt.conversation, 1, now);
      await connectIfReady(c.id);
      confirm(c.id);
      report.hellos++;
      return;
    }
    if (c.hello.status === "connected") {
      // This side answered a hello that is not confirmed yet.
      const held = theirHello(c);
      const sameAsHeld = held !== null && held.body.publicKey === hello.body.publicKey;
      if (!answersMine) return sameAsHeld ? markHandled(lid) : keepOther(c, lid, hello);
      markHandled(lid);
      if (sameAsHeld) return confirm(c.id);
      const rebuilt = rebuild(c, hello, from, now, true);
      if (!rebuilt) return;
      await replaceWith(rebuilt);
      report.hellos++;
      return;
    }
    // Strangers, or their hello waits for this side's answer.
    const receipt = take(c, (x) => receiveHello(x, hello, from, now));
    const outcome = receipt.outcome;
    if (outcome.kind === "added") {
      markHandled(lid);
      book = putConversation(book, receipt.conversation, 1, now);
      report.hellos++;
    } else if (outcome.kind === "dropped" && outcome.reason === "key_changed") {
      keepOther(c, lid, hello);
    } else if (outcome.kind !== "needs_page_out" && outcome.kind !== "bad_time") {
      markHandled(lid);
      if (outcome.kind === "dropped") report.ignored++;
    }
  }

  // ---- Hellos -------------------------------------------------------------------------------
  const read = await readHellos(gathered, new Set(start.seen.handled), me);
  for (const lid of read.junk) markHandled(lid);
  report.ignored += read.junk.length;
  report.deferred += read.over;
  for (const { lid, letter } of read.hellos) {
    const hello = letter.hello;
    if (hello.body.name === me.name) {
      // This account's own copy of a hello it sent: recorded when this device had not.
      markHandled(lid);
      if (letter.to === me.name) {
        report.ignored++;
        continue;
      }
      const c = conversationNamed(book, letter.to);
      if (!c || myHelloKey(book.keys, c.id) !== hello.body.publicKey) continue;
      if (!(c.hello.status === "stranger" || (c.hello.status === "requested" && c.hello.by === "them"))) continue;
      const sent = recordHelloSent(c, hello, now);
      if (!sent.ok) continue;
      book = putConversation(book, sent.value, 0, now);
      const waiting = book.outbox.entries.find((e) => e.conversationId === c.id && e.kind === "hello");
      if (waiting) book = { ...book, outbox: withoutEntry(book.outbox, waiting.id) };
      await connectIfReady(c.id);
      report.recovered++;
      continue;
    }
    if (letter.to !== me.name) {
      markHandled(lid);
      report.ignored++;
      continue;
    }
    const name = hello.body.name;
    const known = conversationNamed(book, name);
    if (known && known.them.address !== null) {
      await takeHello(known, lid, letter, known.them.address);
      continue;
    }
    if (refused.has(name)) {
      markHandled(lid);
      report.ignored++;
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
      markHandled(lid);
      report.ignored++;
      continue;
    }
    if (owner.kind !== hello.body.accountKind) {
      // Refused, but the name is not: its owner's own hello is still read.
      markHandled(lid);
      report.ignored++;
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

  // ---- Other hellos under a name: a message under one of their pair keys settles it ---------
  for (const id of [...book.conversations.keys()]) {
    const c = book.conversations.get(id) as Conversation;
    const s = seenOf(book.seen, id);
    const waiting = c.hello.status === "connected" || (c.hello.status === "requested" && c.hello.by === "me");
    if (c.link !== "hello" || !waiting || s.others.length === 0 || isConfirmed(c, book.seen) || c.them.address === null) continue;
    for (const other of s.others) {
      const trial = await trialPair(book.keys, id, other.hello.body.publicKey);
      if (!trial) continue;
      let opened = false;
      try {
        const writer = otherSide(trial.mySide);
        for (let counter = 0; counter < READ_WINDOW && !opened; counter++) {
          const slot: Slot = { writer, counter };
          for (const cand of gathered.byId.get(toHex(lookupId(trial.pairKey, slot))) ?? []) {
            if ((await open(trial.pairKey, slot, cand.bytes)).ok) {
              opened = true;
              break;
            }
          }
        }
      } finally {
        trial.pairKey.fill(0);
      }
      if (!opened) continue;
      const rebuilt = rebuild(c, other.hello, c.them.address, now, c.hello.status === "requested");
      if (rebuilt) await replaceWith(rebuilt);
      break;
    }
  }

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
          const sent = recordSent(book.conversations.get(id) as Conversation, message, counter, now);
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
          // Something opened under the pair key: only the two who agreed it could have sealed it.
          if (opened) confirm(id);
        }
      } finally {
        pairKey.fill(0);
      }
    }
  }

  book = { ...book, seen: withHandled(book.seen, handledNow) };
  return { book, pages, report };
}
