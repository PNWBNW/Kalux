# Messages

Two accounts writing to each other in private letters. Everything here is logic with no screen;
the pages are in `app/src/components/messages`. Nothing here is live: the letters program and the
names program are not deployed, so on the real build the pages say what opens when they are, and
nothing is sent.

| File | What |
|---|---|
| `service.ts` | What a person does, each as one function: start a conversation by name, say or answer a hello, send, try again, give up, decline, block, unblock, mark read, read what arrived |
| `incoming.ts` | Reading the account's letter records into its conversations |
| `hello_letter.ts` | The hello letter: how a conversation starts before there is a shared key |
| `keys.ts` | Each conversation's key pair and pair key, in the vault's keys collection, and the ids only this side can give its own messages |
| `seen.ts` | What this app keeps about hellos: whether a conversation is confirmed, other hellos under the same name, hello letters already dealt with |
| `book.ts` | Reading and writing the conversations in the vault, in one transaction |
| `outbox.ts` | Sends not yet on chain, with their sealed bytes |
| `letters.ts` | The small port to the chain: send one call, read the records; what a wallet result means |
| `wallet_port.ts` | That port over the wallet package's one write path and record reader |
| `composer.ts` | The byte count as a person types, and whether a message surely fits one letter |
| `view.ts` | What the pages show: list rows, one conversation, what may be done next |
| `test_support.ts` | Tests only: a fake chain and helpers. Nothing shipped imports it |

## The hello

A conversation needs a pair key that only the two accounts hold, and that key needs each side's
public key. The hello carries it.

**What it is.** A short letter (the program's one-letter function, which gives the sender a copy) to the address the names
program gives for the name. Its bytes are not sealed (there is no key yet); they are the UTF-8 of

```
{"v":1,"to":"<recipient's name>","hello":<core's hello message>}
```

and an answer adds `"re":[<answer tag>, ...]`, one tag for each hello under the name it answers
(at most four): the first 16 bytes of SHA-256 of `KALUX::HELLO_ANSWER::v1`, a zero byte and that
hello's public key.

Core's hello message holds the sender's name, kind of account, a P-256 public key and an optional
line of up to 300 bytes. The letter's lookup id is 32 random bytes. A sealed envelope starts with
the byte 0x01 and this starts with `{`, so the two cannot be mistaken for each other.

**A fresh key pair for every conversation**, kept in the vault's keys collection under the
conversation's id. Never one key for the account: anyone who had ever talked to the account would
then know it.

**Receiving.** Hello letters are read once each, newest first, at most 256 not yet dealt with in
one read; each is then remembered as dealt with (by its lookup id, in `seen.ts`). One from a name
this account has no conversation with is checked against the names program before anything is
kept: the name must be registered, to an account of the kind the hello says, and not to this
account. At most eight new names are looked up in one read. A name nobody holds is not looked up
again while the page is open; a hello of the wrong kind is refused without refusing its name, so
it cannot stop the name's owner.

**No hello owns a name.** Records do not name their sender, and anyone can send any record to any
account (`programs/README.md`), so a hello can claim any registered name. Core keeps the first
hello a conversation is given; this app keeps up to three more under the same name beside it
(`seen.ts`), and the person's answer names all of them with their answer tags. The answer goes to
the name's registered owner, and this side's key for the conversation travels only in it. So:

- When this side said hello first, a hello under that name is taken as the answer only when it
  carries the answer tag of this side's key. Only someone who read this side's hello, which went to
  the name's owner, can write it. Any other hello is kept beside it, and if the person answers it
  (two hellos that crossed), the conversation connects once the other side's first message opens.
- When this side answered, the conversation is "waiting for their first message" until a message
  opens under the pair key of one of the hellos it answered. That message needs that hello's private
  key and this side's public key, which only the name's owner received. If it opens under another
  hello's key than the one core holds, the conversation is rebuilt on that hello. Until then this
  side cannot write, and the pages never say the name wrote the hello: they say "a hello that says
  it is from" the name, and how it gets confirmed.

The `to` field is there so a second device can recover the hellos this account sent (its own copy
says whom it went to), and so a hello copied to another account is refused there.
## Messages

A text message is core's message, sealed with crypto's envelope under the pair key at this side's
next counter, and sent under that slot's lookup id: one letter when the envelope fits
(992 bytes), otherwise one page call per page (chain's `messageCalls` picks the function). Every send goes through the
wallet's one write path, with a private fee.

**The outbox.** The sealed bytes are kept in the vault until every call has landed. Trying again
sends the same bytes, never a new seal (chain's `messageCalls` explains why). A message enters its
conversation only when the chain accepted it, or when this account's own copy is read back:
nothing is shown as sent before that. A counter is never used twice: the next message takes a
counter past every entry still waiting, and a message given up while it may have landed keeps its
counter (kept as given up) until the conversation has moved past it.

**Reading.** The wallet hands over every letter record the account holds. Each is decoded
strictly; pages are joined once all are in. For each connected conversation, the lookup ids of the
other side's next slots (core's window: every gap and eight counters ahead) are worked out from the
pair key, and only records under those ids are opened and given to core's `receive`. This side's
own next slots are read too, so a short letter sent from another device is recorded as sent and the
next counter moves past it. The pass repeats until nothing more moves.

**This side's own slots.** Both sides' slot keys come from the pair key, so the other side can seal a
record at this side's slot and send it to this account. A record there is taken as this account's
own only when it is the exact sealed bytes of this device's outbox entry for that counter (then the
entry's own message is recorded), or, with no entry, when its message id is the one only this side
can make: an HMAC under a key hashed from this side's private key for the conversation, over the
counter and the message (`keys.ts`, `ownMessageId`). Every text message takes its id that way.
Anything else at this side's slot is left alone, and never removes an outbox entry.

**Junk.** A record at no expected id that is not a hello is dropped, with no approval, no fee and no
explorer read. Strangers cannot put one at an expected id, since those are hashes of a pair key only
the two parties hold. It still costs time: each record is decoded once per page load (later reads
know it by the SHA-256 of its text), and the reading gives the page a turn every 200 records. Measured
in the tests' fake chain, 10,000 junk hellos made the first read about 11 seconds and later reads
about 1 second, with the page never held for more than about 30 milliseconds at a time.

## What is kept, and where

All in the encrypted vault (K-07), in the collections core describes: `keys` (each conversation's
key pair and pair key), `conversations` (the list: name, last change, unread), `conversation.<id>`
(one conversation), `conversation.<id>.<n>` (pages of older messages), and this app's `outbox`.
Each change is one vault transaction: read, decide, write. Waiting on Shield happens between
transactions, never inside one.

**After a lock**, everything is there when the account is opened again.

**On a second device**, the saved-account file brings the keys and the conversations as they were
when it was saved; reading the chain then brings what arrived since, and this account's own short
letters sent since (from their copies).

## Limits

Stated plainly on the pages that describe messages:

- The conversation key does not rotate yet, and nothing on chain is ever deleted.
- Every transaction shows the program and function called, and its fee. A message pays a private
  fee, which does not name the account that paid it; if Shield pays a fee itself, what that shows is
  Shield's.
- Shield's proving service sees a transaction's private inputs while it proves: the signing account,
  the recipient's address, the sealed bytes, and a hello in plain (both names, the key and the
  line); never the pair key. It could therefore write an answer that carries a hello's answer tag.
- The explorer's operator sees, from the browser's address, every name the page looks up: the name
  typed to start a conversation and the name on each stranger's hello.
- A long message goes as pages, and the program gives no copy of a page to its sender. The other
  side reads it; this account's other devices never see it, and a second device that does not know
  of it can reuse its counter, and the other side then drops the later message as a duplicate.
  Each page is its own approval and fee. The composer says all of this when a message may go as
  pages.
- A conversation started after the saved-account file was saved cannot be opened from that file:
  its key pair is not in it.
- Anyone can write hellos under any registered names, cheaply. Each shows in the list as a hello
  that says it is from that name, with a line the writer chose, until it is declined or blocked;
  nothing marks it as confirmed. A flood of them can fill the list up to the 1,500 conversations an
  account keeps, after which new hellos wait. When the first hello under a name is someone
  else's, three more sent after the real owner's push the owner's out of those kept. A signature by the name's account over the hello
  (Shield can sign a message) would settle who wrote it; that is a decision for later.
- A conversation that started from a hello cannot be started over yet.
- Each conversation keeps up to 50 pages of older messages, and the account up to the total core
  allows (`MAX_TOTAL_PAGES`); past that, a page of older messages is given up when a conversation
  fills.
- There is no reporting or rate limit on chain: the letters program has no public state. Blocking
  is this account's own choice, kept in its vault.

## The sample fixture

`app/src/components/messages/sample.tsx` fills the pages with sample conversations, each page
labelled "Sample", for screenshots. No route of the app imports it (a test in
`messages_pages.test.tsx` checks every source file), so the real build leaves it out: a search of
the real build's `out/` for its names finds nothing. A screenshot run adds three pages of its own
that import it, builds, copies the output elsewhere, deletes those pages and builds again.
