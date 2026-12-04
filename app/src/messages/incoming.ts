// Reading this account's letters into its conversations.
//
// The wallet hands over every letter record the account holds, every time: letters from the
// people it talks to, its own copies of what it sent (the program gives the sender a copy of a
// short letter, never of a page), and anything anyone else chose to send. A record says nothing
// about who sent it, and anyone can send any record to any account, so nothing here trusts a
// record for what it says it is:
//
//   1. Each record is decoded strictly (chain's `decodeLetterRecord`); one owned by another
//      account, or one whose fields lie, is ignored.
//   2. Pages are grouped by lookup id and joined (chain's `joinPages`) once all are in. An
//      incomplete message waits for the next read; nothing of it is kept.
//   3. For each connected conversation, the lookup ids of the other side's next slots (core's
//      window: every gap, and eight counters ahead) are worked out from the pair key. Only a
//      record under one of those ids is opened, under that slot's key, and handed to core's
//      `receive`. A record under an expected id that will not open uses up its slot
//      (`markUnreadable`). The window moves with what arrives, so the pass repeats until nothing
//      more moves.
//   4. This side's own slots are looked at too (before the other side's, in each pass), from the
//      next counter up: a short letter this account sent from another device (or whose landing
//      this device did not see) is opened and recorded as sent, so the history and the next
//      counter follow it.
//   5. A record at no expected id is tried as a hello (hello_letter.ts). A hello from an account
//      this one has no conversation with is checked against the names program before anything
//      is kept: the name must be registered, to an account of the kind the hello says, and not to
//      this account. At most a few new names are looked up in one read, so a flood of hellos costs
//      a bounded number of explorer reads.
//
// What a stranger's record costs the person: nothing that needs their approval or a fee. A record
// that is not a hello and not at an expected id is decoded and dropped. It cannot be at an
// expected id: those are hashes of a pair key only the two parties hold.

import {
  type AccountKind,
  type Conversation,
  type LocalId,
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
} from "@kalux/core";
import { decodeLetterRecord, joinPages, type LetterPiece } from "@kalux/chain";
import { type Slot, lookupId, open, toHex } from "@kalux/crypto";
import { type Book, type PendingPage, hasRoom, pageOutOf, putConversation } from "./book";
import { decodeHelloLetter } from "./hello_letter";
import { connectKeys, myHelloKey, pairKeyOf } from "./keys";
import { withoutEntry } from "./outbox";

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
  /** Names already looked up and refused, so they are not read again. Kept by the caller for as long as it likes. */
  readonly refused?: Set<string>;
  /** The most names of strangers looked up in one read. */
  readonly maxNewNames?: number;
};

export type ScanReport = {
  /** Messages from the other side kept. */
  added: number;
  /** Messages kept that crossed this side's own step. */
  conflicts: number;
  /** Hellos taken, from strangers and from people this account wrote to. */
  hellos: number;
  /** This account's own messages and hellos read back from its copies. */
  recovered: number;
  /** Slots used up by a record that would not open, or a message the rules refused. */
  dropped: number;
  /** Records that were not for this account, did not decode, or were hellos refused. */
  ignored: number;
  /** Paged messages still missing a page. */
  incomplete: number;
  /** Hellos from names not looked up this time (over the limit, or the names program could not be read); read again next time. */
  deferred: number;
  /** Pages of 200 older messages given up because the vault had no room (book.ts). */
  pagesSplit: number;
};

export const MAX_NEW_NAMES = 8;
const MAX_ROUNDS = 10_000;

type Candidate = { readonly bytes: Uint8Array; readonly letter: boolean };

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The records as candidates by lookup id (hex): whole letters, and paged messages once joined. */
function gather(records: readonly unknown[], me: Me, report: ScanReport): Map<string, Candidate[]> {
  const byId = new Map<string, Candidate[]>();
  const add = (id: string, c: Candidate) => {
    const list = byId.get(id) ?? [];
    if (!list.some((x) => x.letter === c.letter && sameBytes(x.bytes, c.bytes))) list.push(c);
    byId.set(id, list);
  };
  const pages = new Map<string, LetterPiece[]>();
  for (const raw of records) {
    const piece = decodeLetterRecord(raw);
    if (!piece.ok || piece.value.owner !== me.address) {
      report.ignored++;
      continue;
    }
    const id = toHex(piece.value.lookupId);
    if (piece.value.kind === "letter") add(id, { bytes: piece.value.bytes, letter: true });
    else pages.set(id, [...(pages.get(id) ?? []), piece.value]);
  }
  for (const [id, pieces] of pages) {
    const joined = joinPages(pieces);
    if (joined.ok) add(id, { bytes: joined.value, letter: false });
    else if (joined.reason === "missing_page") report.incomplete++;
    else report.ignored++;
  }
  return byId;
}

export type Applied = { readonly book: Book; readonly pages: readonly PendingPage[]; readonly report: ScanReport };

export const emptyReport = (): ScanReport => ({ added: 0, conflicts: 0, hellos: 0, recovered: 0, dropped: 0, ignored: 0, incomplete: 0, deferred: 0, pagesSplit: 0 });

/** Applies every record to the book. Never throws on what a record holds. */
export async function applyRecords(start: Book, records: readonly unknown[], deps: ScanDeps): Promise<Applied> {
  const report = emptyReport();
  const { me } = deps;
  const now = deps.now();
  const candidates = gather(records, me, report);
  const used = new Set<string>();
  const pages: PendingPage[] = [];
  const refused = deps.refused ?? new Set<string>();
  const maxNew = deps.maxNewNames ?? MAX_NEW_NAMES;
  let book = start;
  let looked = 0;

  /** Keeps a receipt's conversation, splitting off a page first when it is full. */
  async function take(c: Conversation, run: (c: Conversation) => Receipt): Promise<Receipt> {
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
          const slot: Slot = { writer: mySide, counter };
          const lid = toHex(lookupId(pairKey, slot));
          const found = candidates.get(lid);
          if (!found) continue;
          used.add(lid);
          for (const cand of found) {
            const o = await open(pairKey, slot, cand.bytes);
            if (!o.ok) continue;
            const current = book.conversations.get(id) as Conversation;
            const sent = recordSent(current, o.value, counter, now);
            if (!sent.ok) break;
            book = putConversation(book, sent.value, 0, now);
            const landed = book.outbox.entries.find((e) => e.conversationId === id && e.counter === counter);
            if (landed) book = { ...book, outbox: withoutEntry(book.outbox, landed.id) };
            report.recovered++;
            progress = true;
            break;
          }
        }
        // The other side's slots.
        for (const slot of slotsToRead(book.conversations.get(id) as Conversation)) {
          const lid = toHex(lookupId(pairKey, slot));
          const found = candidates.get(lid);
          if (!found) continue;
          used.add(lid);
          let opened: Record<string, unknown> | null = null;
          for (const cand of found) {
            const o = await open(pairKey, slot, cand.bytes);
            if (o.ok) {
              opened = o.value;
              break;
            }
          }
          const current = book.conversations.get(id) as Conversation;
          const receipt = await take(current, (c) => (opened ? receive(c, slot.counter, opened, now) : markUnreadable(c, slot.counter)));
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

    // Hellos: whatever was at no expected id.
    for (const [lid, found] of candidates) {
      if (used.has(lid)) continue;
      for (const cand of found) {
        if (!cand.letter) continue;
        const letter = decodeHelloLetter(cand.bytes);
        if (!letter) continue;
        const hello = letter.hello;
        const fromMe = hello.body.name === me.name;
        if (fromMe) {
          // This account's own copy of a hello it sent: recorded when this device had not.
          if (letter.to === me.name) continue;
          const c = [...book.conversations.values()].find((x) => x.them.name === letter.to);
          if (!c || myHelloKey(book.keys, c.id) !== hello.body.publicKey) continue;
          if (!(c.hello.status === "stranger" || (c.hello.status === "requested" && c.hello.by === "them"))) continue;
          const sent = recordHelloSent(c, hello, now);
          if (!sent.ok) continue;
          book = putConversation(book, sent.value, 0, now);
          const waiting = book.outbox.entries.find((e) => e.conversationId === c.id && e.kind === "hello");
          if (waiting) book = { ...book, outbox: withoutEntry(book.outbox, waiting.id) };
          await connectIfReady(c.id);
          report.recovered++;
          progress = true;
          continue;
        }
        if (letter.to !== me.name) {
          report.ignored++;
          continue;
        }
        const known = [...book.conversations.values()].find((x) => x.them.name === hello.body.name);
        let c: Conversation;
        let from: string;
        if (known && known.them.address !== null) {
          c = known;
          from = known.them.address;
        } else {
          if (refused.has(hello.body.name)) continue;
          if (looked >= maxNew) {
            report.deferred++;
            continue;
          }
          looked++;
          const owner = await deps.lookup(hello.body.name);
          if (owner === "unreadable") {
            report.deferred++;
            continue;
          }
          if (!owner || owner.kind !== hello.body.accountKind || owner.address === me.address) {
            refused.add(hello.body.name);
            report.ignored++;
            continue;
          }
          from = owner.address;
          if (known) c = { ...known, them: { name: known.them.name, address: owner.address } };
          else {
            if (!hasRoom(book)) {
              report.deferred++;
              continue;
            }
            const made = startWithHello(deps.newId(), { name: hello.body.name, address: owner.address });
            if (!made.ok) continue;
            c = made.value;
          }
        }
        const receipt = await take(c, (x) => receiveHello(x, hello, from, now));
        if (receipt.outcome.kind !== "added") continue;
        book = putConversation(book, receipt.conversation, 1, now);
        await connectIfReady(c.id);
        report.hellos++;
        progress = true;
      }
    }
  }
  return { book, pages, report };
}
